// Prevents an extra console window on Windows in release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

/// An AppImage carries the WebKitGTK and GTK it was built with (an older
/// Ubuntu's). On a desktop that has its own WebKitGTK 4.1, that bundled copy is
/// the weak link: it misses the GPU and compositing fixes below, renders slowly
/// and has crashed on some drivers. So when the system has WebKitGTK, restart
/// once with the system's libraries first, which is exactly how a native build
/// runs. Set NUNCHAKU_BUNDLED_WEBKIT=1 to keep the bundled libraries.
#[cfg(target_os = "linux")]
fn prefer_system_webkit() {
    use std::os::unix::process::CommandExt;
    use std::path::Path;
    let env = |k: &str| std::env::var_os(k);
    if env("APPIMAGE").is_none() || env("NUNCHAKU_BUNDLED_WEBKIT").is_some() || env("NUNCHAKU_SYSTEM_LIBS").is_some() {
        return;
    }
    const DIRS: [&str; 4] = ["/usr/lib/x86_64-linux-gnu", "/usr/lib64", "/usr/lib", "/usr/lib/aarch64-linux-gnu"];
    let dirs: Vec<&str> = DIRS.into_iter().filter(|d| Path::new(d).join("libwebkit2gtk-4.1.so.0").exists()).collect();
    let Ok(exe) = std::env::current_exe() else { return };
    if dirs.is_empty() {
        return;
    }
    let mut cmd = std::process::Command::new(exe);
    cmd.args(std::env::args_os().skip(1)).env("NUNCHAKU_SYSTEM_LIBS", "1");
    // System libraries first; anything the system lacks still comes from the bundle.
    let mut ld = dirs.join(":");
    if let Some(old) = env("LD_LIBRARY_PATH") {
        ld.push(':');
        ld.push_str(&old.to_string_lossy());
    }
    cmd.env("LD_LIBRARY_PATH", ld);
    // The AppImage's GTK hook points GTK at its own modules, schemas and theme,
    // which don't fit the system's GTK.
    for k in [
        "GTK_PATH",
        "GTK_EXE_PREFIX",
        "GTK_DATA_PREFIX",
        "GTK_IM_MODULE_FILE",
        "GTK_THEME",
        "GDK_PIXBUF_MODULE_FILE",
        "GIO_MODULE_DIR",
        "GSETTINGS_SCHEMA_DIR",
        "GI_TYPELIB_PATH",
    ] {
        cmd.env_remove(k);
    }
    if let (Some(appdir), Some(data)) = (env("APPDIR"), env("XDG_DATA_DIRS")) {
        let appdir = appdir.to_string_lossy().trim_end_matches('/').to_string();
        let kept: Vec<String> = std::env::split_paths(&data)
            .map(|p| p.to_string_lossy().into_owned())
            .filter(|p| !p.starts_with(&appdir) && !p.is_empty())
            .collect();
        cmd.env("XDG_DATA_DIRS", if kept.is_empty() { "/usr/local/share:/usr/share".into() } else { kept.join(":") });
    }
    let err = cmd.exec(); // only returns on failure: carry on with the bundled libraries
    eprintln!("[nunchaku] couldn't switch to the system WebKitGTK: {err}");
}

fn main() {
    #[cfg(target_os = "linux")]
    prefer_system_webkit();

    // WebKitGTK 2.54 paints a transparent window only where something changed
    // (hover, caret) when its DMA-BUF renderer is off, and many NVIDIA setups
    // export WEBKIT_DISABLE_DMABUF_RENDERER=1 globally. Keep the renderer on and
    // hand frames over in shared memory instead, which NVIDIA handles fine.
    // Set NUNCHAKU_KEEP_WEBKIT_ENV=1 to leave the environment untouched.
    #[cfg(target_os = "linux")]
    if std::env::var_os("NUNCHAKU_KEEP_WEBKIT_ENV").is_none() {
        // SAFETY: first thing in main, before any other thread exists.
        unsafe {
            std::env::remove_var("WEBKIT_DISABLE_DMABUF_RENDERER");
            std::env::set_var("WEBKIT_DMABUF_RENDERER_FORCE_SHM", "1");
        }
    }
    nunchaku_lib::run()
}
