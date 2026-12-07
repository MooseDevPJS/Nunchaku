//! Reads the active Omarchy theme palette. Empty map on systems without
//! Omarchy (Windows, macOS, other Linux), and the frontend falls back to its
//! built-in palette.

use std::collections::HashMap;
use std::path::PathBuf;

fn theme_file() -> Option<PathBuf> {
    let state = std::env::var_os("XDG_STATE_HOME")
        .map(PathBuf::from)
        .or_else(|| dirs::home_dir().map(|h| h.join(".local/state")))?;
    let candidates = [
        state.join("omarchy/current/theme/colors.toml"),
        dirs::config_dir()?.join("omarchy/current/theme/colors.toml"),
    ];
    candidates.into_iter().find(|p| p.is_file())
}

#[tauri::command]
pub fn omarchy_theme() -> HashMap<String, String> {
    let Some(path) = theme_file() else {
        return HashMap::new();
    };
    let Ok(text) = std::fs::read_to_string(path) else {
        return HashMap::new();
    };
    let Ok(table) = text.parse::<toml::Table>() else {
        return HashMap::new();
    };
    table
        .into_iter()
        .filter_map(|(k, v)| v.as_str().map(|s| (k, s.to_string())))
        .collect()
}
