//! Project tools behind the composer and the project sheet: file search for
//! `@` mentions, images to attach, CLAUDE.md, Claude Code sessions started in
//! a terminal, git and worktrees, and `!` shell commands.
//!
//! Everything except the shell goes through one `tool(cmd, args)` command so
//! the same code also runs from the `nk-dev` helper used by browser tests.

use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::UNIX_EPOCH;
use tauri::ipc::Channel;
use tauri::State;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::Mutex;

fn expand(path: &str) -> PathBuf {
    match (path.strip_prefix("~/"), dirs::home_dir()) {
        (Some(rest), Some(home)) => home.join(rest),
        _ => PathBuf::from(path),
    }
}

fn arg<'a>(args: &'a Value, k: &str) -> Result<&'a str, String> {
    args.get(k).and_then(Value::as_str).ok_or_else(|| format!("missing {k}"))
}

fn dir_arg(args: &Value) -> Result<PathBuf, String> {
    let d = expand(arg(args, "cwd")?);
    if d.is_dir() {
        Ok(d)
    } else {
        Err(format!("Folder not found: {}", d.display()))
    }
}

/// Runs a tool by name. Unknown names are refused.
pub async fn dispatch(cmd: &str, args: Value) -> Result<Value, String> {
    match cmd {
        "project_files" => project_files(&dir_arg(&args)?),
        "read_image" => read_image(&expand(arg(&args, "path")?)),
        "instructions_read" => {
            let p = dir_arg(&args)?.join("CLAUDE.md");
            Ok(std::fs::read_to_string(&p).map(Value::String).unwrap_or(Value::Null))
        }
        "instructions_write" => {
            let p = dir_arg(&args)?.join("CLAUDE.md");
            std::fs::write(&p, arg(&args, "text")?).map_err(|e| e.to_string())?;
            Ok(Value::Null)
        }
        "write_text" => {
            // Only where the user chose in a save dialog (chat exports).
            let p = expand(arg(&args, "path")?);
            std::fs::write(&p, arg(&args, "text")?).map_err(|e| e.to_string())?;
            Ok(Value::Null)
        }
        "sessions_list" => sessions_list(&dir_arg(&args)?),
        "session_read" => session_read(&dir_arg(&args)?, arg(&args, "id")?),
        "git_status" => git_status(&dir_arg(&args)?).await,
        "git_commit" => {
            let d = dir_arg(&args)?;
            git(&d, &["add", "-A"]).await?;
            git(&d, &["commit", "-m", arg(&args, "message")?]).await.map(Value::String)
        }
        "git_push" => {
            let d = dir_arg(&args)?;
            match git(&d, &["push"]).await {
                Ok(o) => Ok(Value::String(o)),
                // First push of a new branch.
                Err(e) if e.contains("no upstream") || e.contains("--set-upstream") => {
                    git(&d, &["push", "-u", "origin", "HEAD"]).await.map(Value::String)
                }
                Err(e) => Err(e),
            }
        }
        "gh_pr" => {
            let d = dir_arg(&args)?;
            run(&d, "gh", &["pr", "create", "--fill"]).await.map(|o| Value::String(o.trim().to_string()))
        }
        "worktree_add" => worktree_add(&dir_arg(&args)?, arg(&args, "name")?).await,
        _ => Err(format!("unknown tool {cmd}")),
    }
}

#[tauri::command]
pub async fn tool(cmd: String, args: Value) -> Result<Value, String> {
    dispatch(&cmd, args).await
}

// ---------- @ mentions ----------

/// Files in the project, honouring .gitignore, relative paths, capped.
fn project_files(root: &Path) -> Result<Value, String> {
    let mut out = Vec::new();
    for entry in ignore::WalkBuilder::new(root).hidden(true).git_ignore(true).parents(true).build().flatten() {
        if entry.file_type().is_some_and(|t| t.is_file()) {
            if let Ok(rel) = entry.path().strip_prefix(root) {
                out.push(rel.to_string_lossy().replace('\\', "/"));
            }
        }
        if out.len() >= 40_000 {
            break;
        }
    }
    out.sort_by(|a, b| a.matches('/').count().cmp(&b.matches('/').count()).then(a.cmp(b)));
    Ok(json!(out))
}

// ---------- Images ----------

fn read_image(path: &Path) -> Result<Value, String> {
    use base64::Engine;
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let media = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        _ => return Err("Not an image Claude can read (PNG, JPEG, GIF or WebP).".into()),
    };
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    if bytes.len() > 20 * 1024 * 1024 {
        return Err("That image is larger than 20 MB.".into());
    }
    Ok(json!({ "mediaType": media, "data": base64::engine::general_purpose::STANDARD.encode(bytes) }))
}

// ---------- Claude Code sessions from the terminal ----------

fn claude_dir() -> Option<PathBuf> {
    std::env::var_os("CLAUDE_CONFIG_DIR").map(PathBuf::from).or_else(|| dirs::home_dir().map(|h| h.join(".claude")))
}

/// Claude Code keeps a folder's sessions under projects/<path with every
/// non-alphanumeric character turned into '-'>.
fn sessions_dir(cwd: &Path) -> Option<PathBuf> {
    let key: String = cwd.to_string_lossy().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
    Some(claude_dir()?.join("projects").join(key))
}

fn is_real_prompt(e: &Value) -> Option<String> {
    if e.get("type")?.as_str()? != "user" || e.get("isMeta").and_then(Value::as_bool) == Some(true) || e.get("isSidechain").and_then(Value::as_bool) == Some(true) {
        return None;
    }
    let c = &e["message"]["content"];
    let text = match c {
        Value::String(s) => s.clone(),
        Value::Array(a) => a.iter().filter_map(|b| (b["type"] == "text").then(|| b["text"].as_str().unwrap_or("").to_string())).collect::<Vec<_>>().join(" "),
        _ => return None,
    };
    let t = text.trim();
    (!t.is_empty() && !t.starts_with('<')).then(|| t.to_string())
}

fn sessions_list(cwd: &Path) -> Result<Value, String> {
    let Some(dir) = sessions_dir(cwd) else { return Ok(json!([])) };
    let Ok(rd) = std::fs::read_dir(&dir) else { return Ok(json!([])) };
    let mut out = Vec::new();
    for f in rd.flatten() {
        let p = f.path();
        if p.extension().and_then(|e| e.to_str()) != Some("jsonl") {
            continue;
        }
        let Ok(text) = std::fs::read_to_string(&p) else { continue };
        let (mut title, mut prompts) = (None, 0);
        for line in text.lines() {
            let Ok(e) = serde_json::from_str::<Value>(line) else { continue };
            if let Some(t) = is_real_prompt(&e) {
                prompts += 1;
                title.get_or_insert(t);
            }
        }
        let Some(title) = title else { continue };
        let modified = f.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or(0);
        out.push(json!({
            "id": p.file_stem().unwrap_or_default().to_string_lossy(),
            "title": title.chars().take(120).collect::<String>(),
            "prompts": prompts,
            "updatedAt": modified,
        }));
    }
    out.sort_by_key(|v| std::cmp::Reverse(v["updatedAt"].as_u64().unwrap_or(0)));
    Ok(json!(out))
}

/// The session's main-thread entries, for the frontend to rebuild the chat.
fn session_read(cwd: &Path, id: &str) -> Result<Value, String> {
    if id.contains('/') || id.contains('\\') || id.contains("..") {
        return Err("bad session id".into());
    }
    let p = sessions_dir(cwd).ok_or("no Claude folder")?.join(format!("{id}.jsonl"));
    let text = std::fs::read_to_string(&p).map_err(|e| e.to_string())?;
    let entries: Vec<Value> = text
        .lines()
        .filter_map(|l| serde_json::from_str::<Value>(l).ok())
        .filter(|e| matches!(e["type"].as_str(), Some("user" | "assistant" | "system")) && e.get("isSidechain").and_then(Value::as_bool) != Some(true))
        .collect();
    Ok(json!(entries))
}

// ---------- Git ----------

async fn run(dir: &Path, bin: &str, args: &[&str]) -> Result<String, String> {
    let out = Command::new(bin).args(args).current_dir(dir).stdin(Stdio::null()).output().await.map_err(|e| format!("{bin}: {e}"))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).into_owned())
    } else {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let msg = if err.is_empty() { String::from_utf8_lossy(&out.stdout).trim().to_string() } else { err };
        Err(msg)
    }
}

async fn git(dir: &Path, args: &[&str]) -> Result<String, String> {
    run(dir, "git", args).await
}

async fn git_status(dir: &Path) -> Result<Value, String> {
    // symbolic-ref also works in a repository with no commits yet.
    let branch = match git(dir, &["symbolic-ref", "--short", "HEAD"]).await {
        Ok(b) => b,
        Err(_) => match git(dir, &["rev-parse", "--short", "HEAD"]).await {
            Ok(sha) => format!("detached at {}", sha.trim()),
            Err(_) => return Ok(Value::Null),
        },
    };
    let porcelain = git(dir, &["status", "--porcelain=v1", "-b", "--untracked-files=all"]).await.unwrap_or_default();
    let mut files = Vec::new();
    let (mut ahead, mut behind, mut upstream) = (0, 0, false);
    for line in porcelain.lines() {
        if let Some(head) = line.strip_prefix("## ") {
            upstream = head.contains("...");
            let num = |k: &str| head.split(k).nth(1).and_then(|r| r.trim_start().split(|c: char| !c.is_ascii_digit()).next()).and_then(|n| n.parse::<u32>().ok()).unwrap_or(0);
            ahead = num("ahead");
            behind = num("behind");
            continue;
        }
        if line.len() > 3 {
            files.push(json!({ "status": line[..2].trim(), "path": line[3..].trim_matches('"') }));
        }
    }
    let gh = which("gh");
    Ok(json!({ "branch": branch.trim(), "files": files, "ahead": ahead, "behind": behind, "upstream": upstream, "gh": gh }))
}

fn which(bin: &str) -> bool {
    std::env::var_os("PATH").is_some_and(|p| std::env::split_paths(&p).any(|d| d.join(bin).is_file()))
}

/// A worktree per chat under .claude/worktrees/<name>, on branch nunchaku/<name>,
/// so parallel chats don't step on each other.
async fn worktree_add(repo: &Path, name: &str) -> Result<Value, String> {
    let name: String = name.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect();
    if name.is_empty() {
        return Err("bad name".into());
    }
    let top = PathBuf::from(git(repo, &["rev-parse", "--show-toplevel"]).await.map_err(|_| "This project isn't a git repository.")?.trim());
    let path = top.join(".claude").join("worktrees").join(&name);
    let branch = format!("nunchaku/{name}");
    git(&top, &["worktree", "add", "-b", &branch, &path.to_string_lossy(), "HEAD"]).await?;
    // Keep the worktrees out of the main checkout's status.
    if let Ok(common) = git(&top, &["rev-parse", "--git-common-dir"]).await {
        let exclude = top.join(common.trim()).join("info").join("exclude");
        let cur = std::fs::read_to_string(&exclude).unwrap_or_default();
        if !cur.lines().any(|l| l.trim() == ".claude/worktrees/") {
            let _ = std::fs::create_dir_all(exclude.parent().unwrap_or(&top));
            let _ = std::fs::write(&exclude, format!("{cur}{}.claude/worktrees/\n", if cur.is_empty() || cur.ends_with('\n') { "" } else { "\n" }));
        }
    }
    Ok(json!({ "path": path.to_string_lossy(), "branch": branch }))
}

// ---------- `!` shell commands ----------

#[derive(Default)]
pub struct Shells(Arc<Mutex<HashMap<String, Child>>>);

/// Runs a command in the project and streams its output as
/// `{"stream":"out"|"err","text"}` lines, then `{"exit":code}`.
#[tauri::command]
pub async fn shell_run(id: String, cwd: String, command: String, on_event: Channel<Value>, shells: State<'_, Shells>) -> Result<(), String> {
    let dir = expand(&cwd);
    let mut cmd = if cfg!(windows) {
        let mut c = Command::new("cmd");
        c.args(["/C", &command]);
        c
    } else {
        let mut c = Command::new(std::env::var("SHELL").unwrap_or_else(|_| "sh".into()));
        c.args(["-lc", &command]);
        c
    };
    cmd.current_dir(&dir).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
    cmd.env("TERM", "xterm-256color").env("CLICOLOR_FORCE", "1").env("FORCE_COLOR", "1");
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    let out = child.stdout.take().ok_or("no stdout")?;
    let err = child.stderr.take().ok_or("no stderr")?;
    shells.0.lock().await.insert(id.clone(), child);

    let ch = on_event.clone();
    let err_task = tokio::spawn(async move {
        let mut lines = BufReader::new(err).lines();
        while let Ok(Some(l)) = lines.next_line().await {
            let _ = ch.send(json!({ "stream": "err", "text": l }));
        }
    });
    let mut lines = BufReader::new(out).lines();
    while let Ok(Some(l)) = lines.next_line().await {
        let _ = on_event.send(json!({ "stream": "out", "text": l }));
    }
    let _ = err_task.await;
    let child = shells.0.lock().await.remove(&id);
    let code = match child {
        Some(mut c) => c.wait().await.ok().and_then(|s| s.code()),
        None => None,
    };
    let _ = on_event.send(json!({ "exit": code }));
    Ok(())
}

#[tauri::command]
pub async fn shell_kill(id: String, shells: State<'_, Shells>) -> Result<(), String> {
    if let Some(mut c) = shells.0.lock().await.remove(&id) {
        let _ = c.kill().await;
    }
    Ok(())
}
