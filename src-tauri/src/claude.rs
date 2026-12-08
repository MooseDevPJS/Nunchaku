//! Bridge to the `claude` CLI (Claude Code). Nunchaku never talks to the API
//! itself: each chat runs `claude -p` in stream-json mode, so it runs on
//! whatever account the CLI is signed in to (the user's Claude subscription).

use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use tauri::ipc::Channel;
use tauri::State;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, Command};
use tokio::sync::Mutex;

/// Finds the CLI. A GUI launched from a desktop menu often has a shorter PATH
/// than a terminal, so the usual install locations are checked as well.
fn find_claude(custom: Option<&str>) -> Option<PathBuf> {
    if let Some(p) = custom.filter(|s| !s.trim().is_empty()) {
        let p = PathBuf::from(p.trim());
        return p.is_file().then_some(p);
    }
    let names: &[&str] = if cfg!(windows) { &["claude.exe", "claude.cmd"] } else { &["claude"] };
    if let Some(path) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path) {
            for n in names {
                let c = dir.join(n);
                if c.is_file() {
                    return Some(c);
                }
            }
        }
    }
    let home = dirs::home_dir()?;
    let mut candidates = vec![
        home.join(".local/state/omarchy/agent-accounts/bin/claude"),
        home.join(".local/bin/claude"),
        home.join(".claude/local/claude"),
        home.join(".npm-global/bin/claude"),
        PathBuf::from("/usr/local/bin/claude"),
        PathBuf::from("/opt/homebrew/bin/claude"),
        PathBuf::from("/usr/bin/claude"),
    ];
    if cfg!(windows) {
        candidates.push(home.join(".local\\bin\\claude.exe"));
        candidates.push(home.join("AppData\\Roaming\\npm\\claude.cmd"));
    }
    candidates.into_iter().find(|p| p.is_file())
}

fn command(bin: &Path) -> Command {
    let mut cmd = Command::new(bin);
    #[cfg(windows)]
    {
        // No console window flashing up for every turn.
        cmd.creation_flags(0x0800_0000);
    }
    cmd.kill_on_drop(true);
    cmd
}

fn expand(path: &str) -> PathBuf {
    match (path.strip_prefix("~/"), dirs::home_dir()) {
        (Some(rest), Some(home)) => home.join(rest),
        _ => PathBuf::from(path),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    installed: bool,
    path: Option<String>,
    version: Option<String>,
    logged_in: bool,
    email: Option<String>,
    plan: Option<String>,
    auth_method: Option<String>,
    org_name: Option<String>,
    error: Option<String>,
}

#[tauri::command]
pub async fn claude_status(custom_path: Option<String>) -> Status {
    let Some(bin) = find_claude(custom_path.as_deref()) else {
        return Status {
            installed: false,
            path: None,
            version: None,
            logged_in: false,
            email: None,
            plan: None,
            auth_method: None,
            org_name: None,
            error: None,
        };
    };
    let version = command(&bin)
        .arg("--version")
        .output()
        .await
        .ok()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty());

    let out = command(&bin).args(["auth", "status"]).stdin(Stdio::null()).output().await;
    let (info, error) = match out {
        Ok(o) => match serde_json::from_slice::<Value>(&o.stdout) {
            Ok(v) => (v, None),
            Err(_) => (Value::Null, Some(String::from_utf8_lossy(&o.stderr).trim().to_string()).filter(|s| !s.is_empty())),
        },
        Err(e) => (Value::Null, Some(e.to_string())),
    };
    let s = |k: &str| info.get(k).and_then(Value::as_str).map(String::from);
    Status {
        installed: true,
        path: Some(bin.to_string_lossy().into_owned()),
        version,
        logged_in: info.get("loggedIn").and_then(Value::as_bool).unwrap_or(false),
        email: s("email"),
        plan: s("planTier").or_else(|| s("subscriptionType")),
        auth_method: s("authMethod"),
        org_name: s("orgName"),
        error,
    }
}

/// Sign-in is interactive (browser + code), so it runs in a terminal window.
#[tauri::command]
pub async fn claude_login(custom_path: Option<String>) -> Result<(), String> {
    let bin = find_claude(custom_path.as_deref()).ok_or("Claude Code is not installed")?;
    let bin = bin.to_string_lossy().into_owned();
    open_in_terminal(&[&bin, "auth", "login"])
}

#[tauri::command]
pub async fn claude_logout(custom_path: Option<String>) -> Result<(), String> {
    let bin = find_claude(custom_path.as_deref()).ok_or("Claude Code is not installed")?;
    let out = command(&bin).args(["auth", "logout"]).stdin(Stdio::null()).output().await.map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

fn open_in_terminal(args: &[&str]) -> Result<(), String> {
    use std::process::Command as Std;
    #[cfg(target_os = "linux")]
    {
        let attempts: [(&str, &[&str]); 4] = [
            ("xdg-terminal-exec", &[]),
            ("x-terminal-emulator", &["-e"]),
            ("alacritty", &["-e"]),
            ("kitty", &[]),
        ];
        for (term, pre) in attempts {
            if Std::new(term).args(pre).args(args).spawn().is_ok() {
                return Ok(());
            }
        }
        Err("No terminal found. Run `claude auth login` in a terminal.".into())
    }
    #[cfg(target_os = "macos")]
    {
        let script = format!("tell application \"Terminal\" to do script \"{}\"", args.join(" ").replace('"', "\\\""));
        Std::new("osascript").args(["-e", &script, "-e", "tell application \"Terminal\" to activate"]).spawn().map(|_| ()).map_err(|e| e.to_string())
    }
    #[cfg(windows)]
    {
        Std::new("cmd").args(["/c", "start", "", "cmd", "/k"]).args(args).spawn().map(|_| ()).map_err(|e| e.to_string())
    }
}

// ---------------------------------------------------------------------------
// Live sessions
//
// Each open chat keeps one `claude -p` process alive, talking JSON lines both
// ways (`--input-format stream-json`). That is what lets Nunchaku answer
// permission prompts, interrupt without losing the session, queue messages
// while Claude works, rewind files and read context usage.
// ---------------------------------------------------------------------------

struct Live {
    gen: u64,
    stdin: ChildStdin,
    child: Child,
}

#[derive(Default)]
pub struct Sessions {
    map: Arc<Mutex<HashMap<String, Live>>>,
    gen: AtomicU64,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartArgs {
    chat_id: String,
    cwd: String,
    model: String,
    permission_mode: String,
    effort: Option<String>,
    session_id: Option<String>,
    /// Continue a copy of the session from this message (rewind).
    fork_at: Option<String>,
    custom_path: Option<String>,
}

fn base_args(cmd: &mut Command) {
    cmd.args(["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"])
        .args(["--include-partial-messages", "--replay-user-messages", "--permission-prompt-tool", "stdio"])
        // Sub-agents' replies show inside their Agent row.
        .arg("--forward-subagent-text")
        // Lets `rewind_files` restore files to how they were before a message.
        .env("CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING", "true")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
}

/// Starts (or restarts) the process for a chat and streams every JSON line
/// from it. Returns as soon as it runs; the stream ends with
/// `{"type":"nunchaku_exit", code, stderr}` (code is null when closed on purpose).
#[tauri::command]
pub async fn session_start(args: StartArgs, on_event: Channel<Value>, sessions: State<'_, Sessions>) -> Result<(), String> {
    let bin = find_claude(args.custom_path.as_deref()).ok_or("Claude Code is not installed")?;
    let cwd = expand(&args.cwd);
    if !cwd.is_dir() {
        return Err(format!("Folder not found: {}", cwd.display()));
    }
    let mut cmd = command(&bin);
    cmd.current_dir(&cwd);
    base_args(&mut cmd);
    cmd.args(["--model", &args.model, "--permission-mode", &args.permission_mode]);
    if let Some(e) = args.effort.as_deref().filter(|e| matches!(*e, "low" | "medium" | "high" | "xhigh" | "max")) {
        cmd.args(["--effort", e]);
    }
    if let Some(sid) = args.session_id.as_deref().filter(|s| !s.is_empty()) {
        cmd.args(["--resume", sid]);
        if let Some(at) = args.fork_at.as_deref().filter(|s| !s.is_empty()) {
            cmd.args(["--fork-session", "--resume-session-at", at]);
        }
    }

    let mut child = cmd.spawn().map_err(|e| format!("Could not start Claude Code: {e}"))?;
    let stdin = child.stdin.take().ok_or("no stdin")?;
    let stdout = child.stdout.take().ok_or("no stdout")?;
    let mut stderr = child.stderr.take().ok_or("no stderr")?;

    let gen = sessions.gen.fetch_add(1, Ordering::Relaxed);
    let old = sessions.map.lock().await.insert(args.chat_id.clone(), Live { gen, stdin, child });
    if let Some(mut old) = old {
        let _ = old.child.kill().await;
    }

    let map = sessions.map.clone();
    let chat_id = args.chat_id;
    tokio::spawn(async move {
        let err_task = tokio::spawn(async move {
            let mut s = String::new();
            let _ = stderr.read_to_string(&mut s).await;
            s
        });
        let mut lines = BufReader::new(stdout).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            if line.trim().is_empty() {
                continue;
            }
            let value = serde_json::from_str::<Value>(&line).unwrap_or_else(|_| json!({ "type": "nunchaku_raw", "text": line }));
            if on_event.send(value).is_err() {
                break;
            }
        }
        let live = {
            let mut m = map.lock().await;
            if m.get(&chat_id).map(|l| l.gen) == Some(gen) {
                m.remove(&chat_id)
            } else {
                None // closed or replaced on purpose
            }
        };
        let code = match live {
            Some(mut l) => l.child.wait().await.ok().and_then(|s| s.code()),
            None => None,
        };
        let stderr = err_task.await.unwrap_or_default();
        let _ = on_event.send(json!({ "type": "nunchaku_exit", "code": code, "stderr": stderr.trim() }));
    });
    Ok(())
}

/// Writes one JSON message (a user turn or a control message) to the chat's process.
#[tauri::command]
pub async fn session_write(chat_id: String, message: Value, sessions: State<'_, Sessions>) -> Result<(), String> {
    let mut map = sessions.map.lock().await;
    let live = map.get_mut(&chat_id).ok_or("Session is not running")?;
    let mut line = serde_json::to_string(&message).map_err(|e| e.to_string())?;
    line.push('\n');
    live.stdin.write_all(line.as_bytes()).await.map_err(|e| e.to_string())?;
    live.stdin.flush().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn session_close(chat_id: String, sessions: State<'_, Sessions>) -> Result<(), String> {
    if let Some(mut live) = sessions.map.lock().await.remove(&chat_id) {
        let _ = live.child.kill().await;
    }
    Ok(())
}

/// One short-lived process that answers `initialize` (slash commands, skills,
/// account) and `get_usage` (plan limits) without sending anything to the
/// model, so it costs no usage. Used before a chat has its own session.
#[tauri::command]
pub async fn claude_probe(cwd: Option<String>, custom_path: Option<String>, extra: Option<Vec<Value>>) -> Result<Value, String> {
    let bin = find_claude(custom_path.as_deref()).ok_or("Claude Code is not installed")?;
    let dir = cwd.map(|c| expand(&c)).filter(|p| p.is_dir()).or_else(dirs::home_dir).ok_or("no folder")?;
    let mut cmd = command(&bin);
    cmd.current_dir(&dir);
    base_args(&mut cmd);
    let mut child = cmd.spawn().map_err(|e| format!("Could not start Claude Code: {e}"))?;
    let mut stdin = child.stdin.take().ok_or("no stdin")?;
    let stdout = child.stdout.take().ok_or("no stdout")?;
    // Always initialize and read usage; callers can add more ({id, request}),
    // e.g. MCP server status or toggling a server.
    let mut requests = vec![
        json!({ "id": "init", "request": { "subtype": "initialize" } }),
        json!({ "id": "usage", "request": { "subtype": "get_usage" } }),
    ];
    requests.extend(extra.unwrap_or_default());
    let total = requests.len();
    for r in &requests {
        let msg = json!({ "type": "control_request", "request_id": r["id"], "request": r["request"] });
        stdin.write_all(format!("{msg}\n").as_bytes()).await.map_err(|e| e.to_string())?;
    }
    stdin.flush().await.map_err(|e| e.to_string())?;

    let mut out = serde_json::Map::new();
    let read = async {
        let mut lines = BufReader::new(stdout).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let Ok(v) = serde_json::from_str::<Value>(&line) else { continue };
            if v.get("type").and_then(Value::as_str) != Some("control_response") {
                continue;
            }
            let r = &v["response"];
            if let Some(id) = r.get("request_id").and_then(Value::as_str) {
                out.insert(id.to_string(), r.get("response").cloned().unwrap_or(json!({ "error": r.get("error") })));
            }
            if out.len() == total {
                break;
            }
        }
    };
    let _ = tokio::time::timeout(std::time::Duration::from_secs(25), read).await;
    drop(stdin);
    let _ = child.kill().await;
    Ok(Value::Object(out))
}
