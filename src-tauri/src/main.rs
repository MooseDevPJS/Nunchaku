// Prevents an extra console window on Windows in release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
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
