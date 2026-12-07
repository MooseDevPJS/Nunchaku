//! Saved themes, imported background images and fonts, and Omarchy's themes.
//! Everything lives in the app data dir so it survives reinstalls and stays
//! out of the webview's small localStorage.

use serde::Serialize;
use serde_json::Value;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn sub(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    let d = data_dir(app)?.join(name);
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

fn safe_id(id: &str) -> Result<&str, String> {
    if !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        Ok(id)
    } else {
        Err("invalid id".into())
    }
}

#[tauri::command]
pub fn themes_list(app: AppHandle) -> Result<Vec<Value>, String> {
    let dir = sub(&app, "themes")?;
    let mut out = vec![];
    for entry in std::fs::read_dir(dir).map_err(|e| e.to_string())?.flatten() {
        let p = entry.path();
        if p.extension().is_some_and(|e| e == "json") {
            if let Ok(v) = std::fs::read_to_string(&p).map_err(|e| e.to_string()).and_then(|s| serde_json::from_str(&s).map_err(|e| e.to_string())) {
                out.push(v);
            }
        }
    }
    Ok(out)
}

#[tauri::command]
pub fn theme_save(app: AppHandle, theme: Value) -> Result<(), String> {
    let id = theme.get("id").and_then(Value::as_str).ok_or("theme has no id")?;
    let path = sub(&app, "themes")?.join(format!("{}.json", safe_id(id)?));
    std::fs::write(path, serde_json::to_string_pretty(&theme).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn theme_delete(app: AppHandle, id: String) -> Result<(), String> {
    let path = sub(&app, "themes")?.join(format!("{}.json", safe_id(&id)?));
    if path.exists() {
        std::fs::remove_file(path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Copies a user-picked file (image or font) into the app's library and
/// returns the stored path. Same content → same file, so re-imports are free.
#[tauri::command]
pub fn library_import(app: AppHandle, path: String, kind: String) -> Result<String, String> {
    let folder = match kind.as_str() {
        "image" => "backgrounds",
        "font" => "fonts",
        _ => return Err("unknown kind".into()),
    };
    let src = PathBuf::from(&path);
    let bytes = std::fs::read(&src).map_err(|e| format!("Couldn't read {}: {e}", src.display()))?;
    let mut h = DefaultHasher::new();
    bytes.hash(&mut h);
    let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("bin").to_lowercase();
    let dest = sub(&app, folder)?.join(format!("{:016x}.{ext}", h.finish()));
    if !dest.exists() {
        std::fs::write(&dest, bytes).map_err(|e| e.to_string())?;
    }
    Ok(dest.to_string_lossy().into_owned())
}

#[derive(Serialize)]
pub struct OmarchyTheme {
    id: String,
    name: String,
    colors: std::collections::HashMap<String, String>,
    backgrounds: Vec<String>,
    current: bool,
}

fn read_colors(dir: &Path) -> Option<std::collections::HashMap<String, String>> {
    let text = std::fs::read_to_string(dir.join("colors.toml")).ok()?;
    let table = text.parse::<toml::Table>().ok()?;
    Some(table.into_iter().filter_map(|(k, v)| v.as_str().map(|s| (k, s.to_string()))).collect())
}

fn images_in(dir: &Path) -> Vec<String> {
    let mut v: Vec<String> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().and_then(|e| e.to_str()).is_some_and(|e| matches!(e.to_lowercase().as_str(), "jpg" | "jpeg" | "png" | "webp")))
        .map(|p| p.to_string_lossy().into_owned())
        .collect();
    v.sort();
    v
}

/// Every Omarchy theme installed on this machine (empty elsewhere).
#[tauri::command]
pub fn omarchy_themes() -> Vec<OmarchyTheme> {
    let Some(home) = dirs::home_dir() else { return vec![] };
    let state = std::env::var_os("XDG_STATE_HOME").map(PathBuf::from).unwrap_or_else(|| home.join(".local/state"));
    let current = std::fs::read_to_string(state.join("omarchy/current/theme.name")).unwrap_or_default().trim().to_string();
    let roots = [home.join(".config/omarchy/themes"), PathBuf::from("/usr/share/omarchy/themes"), home.join(".local/share/omarchy/themes")];
    let mut seen = std::collections::HashSet::new();
    let mut out = vec![];
    for root in roots {
        let Ok(entries) = std::fs::read_dir(&root) else { continue };
        let mut dirs: Vec<_> = entries.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect();
        dirs.sort();
        for dir in dirs {
            let id = dir.file_name().unwrap().to_string_lossy().into_owned();
            if !seen.insert(id.clone()) {
                continue;
            }
            let Some(colors) = read_colors(&dir) else { continue };
            let mut backgrounds = images_in(&dir.join("backgrounds"));
            backgrounds.extend(images_in(&home.join(".config/omarchy/backgrounds").join(&id)));
            let name = id.split('-').map(|w| {
                let mut c = w.chars();
                c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
            }).collect::<Vec<_>>().join(" ");
            out.push(OmarchyTheme { current: id == current, id, name, colors, backgrounds });
        }
    }
    out
}

/// The wallpaper currently on the Omarchy desktop, if any.
#[tauri::command]
pub fn omarchy_background() -> Option<String> {
    let home = dirs::home_dir()?;
    let state = std::env::var_os("XDG_STATE_HOME").map(PathBuf::from).unwrap_or_else(|| home.join(".local/state"));
    let link = state.join("omarchy/current/background");
    std::fs::canonicalize(link).ok().map(|p| p.to_string_lossy().into_owned())
}

/// A small JPEG preview of an image, cached by path + size + mtime, so theme
/// galleries never decode 5K wallpapers on the UI thread.
#[tauri::command]
pub async fn thumbnail(app: AppHandle, path: String, width: u32) -> Result<String, String> {
    let src = PathBuf::from(&path);
    let meta = std::fs::metadata(&src).map_err(|e| e.to_string())?;
    let mtime = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
    let mut h = DefaultHasher::new();
    (path.as_str(), width, mtime, meta.len()).hash(&mut h);
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("thumbs");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let dest = dir.join(format!("{:016x}.jpg", h.finish()));
    if dest.exists() {
        return Ok(dest.to_string_lossy().into_owned());
    }
    let out = dest.clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let img = image::open(&src).map_err(|e| e.to_string())?;
        let w = width.max(16);
        let h = (img.height() as f64 * w as f64 / img.width().max(1) as f64).round() as u32;
        let small = img.thumbnail(w, h.max(1)).to_rgb8();
        small.save_with_format(&out, image::ImageFormat::Jpeg).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(dest.to_string_lossy().into_owned())
}
