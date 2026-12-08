mod claude;
mod library;
mod theme;
pub mod tools;
mod webkit;

use tauri::Manager;

/// Dev/bench helpers: read an env var, print a line to stdout.
#[tauri::command]
fn dev_env(name: String) -> Option<String> {
    name.starts_with("NK_").then(|| std::env::var(name).ok()).flatten()
}
#[tauri::command]
fn dev_log(msg: String) {
    println!("[nunchaku] {msg}");
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_notification::init())
        .manage(claude::Sessions::default())
        .manage(tools::Shells::default())
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                webkit::configure(&window);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            theme::omarchy_theme,
            dev_env,
            dev_log,
            claude::claude_status,
            claude::claude_login,
            claude::claude_logout,
            claude::session_start,
            claude::session_write,
            claude::session_close,
            claude::claude_probe,
            tools::tool,
            tools::shell_run,
            tools::shell_kill,
            library::themes_list,
            library::theme_save,
            library::theme_delete,
            library::library_import,
            library::omarchy_themes,
            library::omarchy_background,
            library::thumbnail,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Nunchaku");
}
