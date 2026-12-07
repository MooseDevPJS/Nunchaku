//! WebKitGTK workaround for transparent windows on Linux.
//!
//! WebKitGTK 2.54 composites only the damaged regions of each frame. In a
//! transparent window everything outside those regions stays at alpha 0, so
//! most of the UI never shows. Turning off `UseDamagingInformationForCompositing`
//! makes every frame repaint in full. Approach from Rayburst (src-tauri/src/webkit.rs).

#[cfg(target_os = "linux")]
pub fn configure<R: tauri::Runtime>(webview: &tauri::WebviewWindow<R>) {
    let _ = webview.with_webview(|platform| {
        use webkit2gtk::{glib::object::ObjectType, WebViewExt};
        if let Some(settings) = platform.inner().settings() {
            // SAFETY: settings are alive for the call, on the GTK thread that owns them.
            for f in ["UseDamagingInformationForCompositing", "PropagateDamagingInformation", "UnifyDamagedRegions", "PreferPageRenderingUpdatesNear60FPS"] {
                unsafe { features::disable(settings.as_ptr().cast(), f) };
            }

        }
    });
}

#[cfg(not(target_os = "linux"))]
pub fn configure<R: tauri::Runtime>(_webview: &tauri::WebviewWindow<R>) {}

/// WebKitGTK's feature API (2.42+), looked up at run time so older WebKitGTK still starts.
#[cfg(target_os = "linux")]
mod features {
    use std::ffi::{c_char, c_int, c_void, CStr};

    type AllFeatures = unsafe extern "C" fn() -> *mut c_void;
    type ListLength = unsafe extern "C" fn(*mut c_void) -> usize;
    type ListGet = unsafe extern "C" fn(*mut c_void, usize) -> *mut c_void;
    type ListUnref = unsafe extern "C" fn(*mut c_void);
    type Identifier = unsafe extern "C" fn(*mut c_void) -> *const c_char;
    type SetEnabled = unsafe extern "C" fn(*mut c_void, *mut c_void, c_int);

    unsafe fn symbol<T>(name: &CStr) -> Option<T> {
        let address = libc::dlsym(libc::RTLD_DEFAULT, name.as_ptr());
        (!address.is_null()).then(|| std::mem::transmute_copy(&address))
    }

    /// # Safety
    /// `settings` must point to a live `WebKitSettings`.
    pub unsafe fn disable(settings: *mut c_void, identifier: &str) {
        let (Some(all), Some(length), Some(get), Some(unref), Some(id), Some(set)) = (
            symbol::<AllFeatures>(c"webkit_settings_get_all_features"),
            symbol::<ListLength>(c"webkit_feature_list_get_length"),
            symbol::<ListGet>(c"webkit_feature_list_get"),
            symbol::<ListUnref>(c"webkit_feature_list_unref"),
            symbol::<Identifier>(c"webkit_feature_get_identifier"),
            symbol::<SetEnabled>(c"webkit_settings_set_feature_enabled"),
        ) else {
            return;
        };
        let list = all();
        if list.is_null() {
            return;
        }
        let found = (0..length(list)).map(|i| get(list, i)).find(|f| {
            let name = id(*f);
            !name.is_null() && CStr::from_ptr(name).to_bytes() == identifier.as_bytes()
        });
        if let Some(feature) = found {
            set(settings, feature, 0);
            if std::env::var_os("NK_BENCH").is_some() {
                println!("[nunchaku] webkit feature off: {identifier}");
            }
        } else if std::env::var_os("NK_BENCH").is_some() {
            println!("[nunchaku] webkit feature missing: {identifier}");
        }
        unref(list);
    }
}
