mod gps;
#[cfg(target_os = "macos")]
mod location;
mod nmea;
#[cfg(target_os = "macos")]
mod notify;
mod sso;
mod wake;

use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use serde_json::json;
use tauri::http::{header::CONTENT_TYPE, Request, Response, StatusCode};
use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::webview::{
    DownloadEvent, NewWindowFeatures, NewWindowResponse, PageLoadEvent, PermissionKind, PermissionResponse,
};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_opener::OpenerExt;

use gps::{Gps, Source};
use sso::Sso;
use wake::Wake;

const MAIN: &str = "main";
const LOCATION: &str = "location";
const LOCATION_PAGE: &str = include_str!("location.html");
const SHIM: &str = include_str!("shim.js");
#[cfg(target_os = "macos")]
const NATIVE: &str = "Object.defineProperty(window,'__cloudtakNative',{value:true});";

static POPOUT: AtomicUsize = AtomicUsize::new(0);

struct Shell {
    gps: Arc<Gps>,
    zoom: Mutex<HashMap<String, f64>>,
}

fn settings_path(app: &AppHandle) -> Option<std::path::PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("desktop.json"))
}

fn load_source(app: &AppHandle) -> Source {
    settings_path(app)
        .and_then(|path| std::fs::read(path).ok())
        .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
        .and_then(|settings| Source::parse(settings["location_source"].as_str()?))
        .unwrap_or(Source::System)
}

fn save_source(app: &AppHandle, source: &Source) {
    let Some(path) = settings_path(app) else { return };

    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }

    if let Err(err) = std::fs::write(&path, json!({ "location_source": source.id() }).to_string()) {
        eprintln!("failed to save {}: {err}", path.display());
    }
}

// Serves the Location Source window and the two endpoints it polls; the
// scheme only ever loads in that window.
fn shell_protocol(app: &AppHandle, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let respond = |status: StatusCode, kind: &str, body: Vec<u8>| {
        Response::builder()
            .status(status)
            .header(CONTENT_TYPE, kind)
            .body(body)
            .unwrap()
    };

    let gps = &app.state::<Shell>().gps;

    match request.uri().path() {
        "/location.html" => respond(StatusCode::OK, "text/html; charset=utf-8", LOCATION_PAGE.into()),
        "/sources" => respond(StatusCode::OK, "application/json", gps.describe().to_string().into()),
        "/select" => {
            let source = Url::parse(&request.uri().to_string())
                .ok()
                .and_then(|url| {
                    url.query_pairs()
                        .find(|(key, _)| key == "source")
                        .map(|(_, value)| value.into_owned())
                })
                .and_then(|value| Source::parse(&value));

            match source {
                Some(source) => {
                    save_source(app, &source);
                    gps.select(source);
                    respond(StatusCode::NO_CONTENT, "text/plain", Vec::new())
                }
                None => respond(StatusCode::BAD_REQUEST, "text/plain", b"unknown source".to_vec()),
            }
        }
        _ => respond(StatusCode::NOT_FOUND, "text/plain", Vec::new()),
    }
}

fn is_shell_url(url: &Url) -> bool {
    url.scheme() == "shell" || url.host_str() == Some("shell.localhost")
}

fn focus(window: &WebviewWindow) {
    let _ = window.unminimize();
    let _ = window.set_focus();
}

// Calls a function the init script defines, in each window that has it
fn broadcast(app: &AppHandle, function: &str, message: &serde_json::Value) {
    let script = format!("window.{function}&&window.{function}({message})");

    for window in app.webview_windows().values() {
        let _ = window.eval(&script);
    }
}

fn open_location_source(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(LOCATION) {
        focus(&window);
        return;
    }

    let url = WebviewUrl::CustomProtocol("shell://localhost/location.html".parse().unwrap());

    let built = WebviewWindowBuilder::new(app, LOCATION, url)
        .title("Location Source")
        .inner_size(460.0, 560.0)
        .min_inner_size(360.0, 320.0)
        .minimizable(false)
        .maximizable(false)
        .on_navigation(is_shell_url)
        .on_new_window(|_url, _features| NewWindowResponse::Deny)
        .build();

    match built {
        Ok(window) => {
            let _ = window.remove_menu();
        }
        Err(err) => eprintln!("failed to open Location Source: {err}"),
    }
}

fn is_app_url(url: &Url) -> bool {
    match url.scheme() {
        "tauri" | "about" | "blob" | "data" => true,
        "http" | "https" => {
            matches!(url.host_str(), Some("tauri.localhost"))
                || (cfg!(dev) && matches!(url.host_str(), Some("localhost")))
        }
        _ => false,
    }
}

fn open_external(app: &AppHandle, url: &Url) {
    if !matches!(url.scheme(), "http" | "https" | "mailto" | "tel") {
        return;
    }

    if let Err(err) = app.opener().open_url(url.as_str(), None::<&str>) {
        eprintln!("failed to open {url}: {err}");
    }
}

// macOS only prompts once, so a denied grant can only be changed in System Settings.
#[cfg(target_os = "macos")]
#[tauri::command]
fn permission_settings(app: AppHandle, kind: String) {
    let url = match kind.as_str() {
        "location" => "x-apple.systempreferences:com.apple.preference.security?Privacy_LocationServices",
        "notifications" => "x-apple.systempreferences:com.apple.preference.notifications",
        _ => return,
    };

    if let Err(err) = app.opener().open_url(url, None::<&str>) {
        eprintln!("failed to open {url}: {err}");
    }
}

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(MAIN)
}

fn active_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.webview_windows()
        .into_values()
        .find(|window| window.label() != LOCATION && window.is_focused().unwrap_or(false))
        .or_else(|| main_window(app))
}

fn window_builder<'a>(
    app: &'a AppHandle,
    label: &str,
    url: WebviewUrl,
) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    let nav_handle = app.clone();
    let open_handle = app.clone();

    let builder = WebviewWindowBuilder::new(app, label, url)
        .title("CloudTAK")
        .inner_size(1200.0, 800.0)
        .min_inner_size(480.0, 480.0);

    #[cfg(target_os = "macos")]
    let builder = builder.initialization_script(NATIVE);

    builder
        .initialization_script(SHIM)
        .on_navigation(move |url| {
            if is_app_url(url) {
                return true;
            }

            open_external(&nav_handle, url);
            false
        })
        .on_new_window(move |url, features| open_popout(&open_handle, &url, features))
        .on_page_load(|window, payload| {
            // A reloaded page has lost the sentinels that held its wake lock
            if payload.event() == PageLoadEvent::Started {
                let _ = window.state::<Wake>().set(window.label(), false);
            }
        })
        .on_permission_request(|_webview, kind| match kind {
            PermissionKind::Geolocation
            | PermissionKind::Notifications
            | PermissionKind::Camera
            | PermissionKind::Microphone => PermissionResponse::Allow,
            _ => PermissionResponse::Default,
        })
        .on_download(|webview, event| {
            if let DownloadEvent::Requested { destination, .. } = event {
                let name = destination.file_name().map(ToOwned::to_owned);
                if let (Ok(dir), Some(name)) = (webview.path().download_dir(), name) {
                    *destination = dir.join(name);
                }
            }

            true
        })
}

fn open_popout(app: &AppHandle, url: &Url, features: NewWindowFeatures) -> NewWindowResponse<tauri::Wry> {
    if !is_app_url(url) {
        open_external(app, url);
        return NewWindowResponse::Deny;
    }

    let label = format!("popout-{}", POPOUT.fetch_add(1, Ordering::Relaxed));
    let blank = WebviewUrl::External("about:blank".parse().unwrap());

    let built = window_builder(app, &label, blank)
        .window_features(features)
        .on_document_title_changed(|window, title| {
            let _ = window.set_title(&title);
        })
        .build();

    match built {
        Ok(window) => {
            tune_webview(&window);
            NewWindowResponse::Create { window }
        }
        Err(err) => {
            eprintln!("failed to open {url}: {err}");
            NewWindowResponse::Deny
        }
    }
}

// Dropping all site data forgets the stored server URL and session, so the
// reloaded app lands back on the Setup page.
fn change_server(app: &AppHandle) {
    let Some(window) = main_window(app) else { return };

    for (label, popout) in app.webview_windows() {
        if label != MAIN && label != LOCATION {
            let _ = popout.close();
        }
    }

    if let Err(err) = window.clear_all_browsing_data() {
        eprintln!("failed to clear browsing data: {err}");
    }

    let _ = window.eval("window.location.replace('/setup.html')");
}

// WebKitGTK has no setting for pinch-to-zoom, so its zoom gesture is detached.
// It also blocks window.open() once the click that led to it has gone stale,
// which the Video Wall's open-after-probe would otherwise trip.
#[cfg(target_os = "linux")]
fn tune_webview(window: &WebviewWindow) {
    use gtk::glib::{gobject_ffi, ObjectExt};
    use webkit2gtk::{SettingsExt, WebViewExt};

    let _ = window.with_webview(|webview| unsafe {
        let webview = webview.inner();

        if let Some(settings) = WebViewExt::settings(&webview) {
            settings.set_javascript_can_open_windows_automatically(true);
        }

        if let Some(gesture) = webview.data::<gtk::GestureZoom>("wk-view-zoom-gesture") {
            gobject_ffi::g_signal_handlers_destroy(gesture.as_ptr().cast());
        }
    });
}

#[cfg(not(target_os = "linux"))]
fn tune_webview(_window: &WebviewWindow) {}

fn build_menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    let file = SubmenuBuilder::new(app, "File")
        .item(&MenuItemBuilder::with_id("change-server", "Change Server URL").build(app)?)
        .item(&MenuItemBuilder::with_id("location-source", "Location Source\u{2026}").build(app)?)
        .separator()
        .item(
            &MenuItemBuilder::with_id("quit", "Quit")
                .accelerator("CmdOrCtrl+Q")
                .build(app)?,
        )
        .build()?;

    let edit = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;

    let view = SubmenuBuilder::new(app, "View").item(
        &MenuItemBuilder::with_id("reload", "Reload")
            .accelerator("CmdOrCtrl+R")
            .build(app)?,
    );

    #[cfg(any(debug_assertions, feature = "devtools"))]
    let view = view.item(
        &MenuItemBuilder::with_id("devtools", "Toggle Developer Tools")
            .accelerator("CmdOrCtrl+Shift+I")
            .build(app)?,
    );

    let view = view
        .separator()
        .item(
            &MenuItemBuilder::with_id("zoom-reset", "Actual Size")
                .accelerator("CmdOrCtrl+0")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("zoom-in", "Zoom In")
                .accelerator("CmdOrCtrl+=")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("zoom-out", "Zoom Out")
                .accelerator("CmdOrCtrl+-")
                .build(app)?,
        )
        .separator()
        .item(&PredefinedMenuItem::fullscreen(app, None)?)
        .build()?;

    MenuBuilder::new(app).items(&[&file, &edit, &view]).build()
}

fn on_menu(app: &AppHandle, id: &str) {
    if id == "location-source" {
        open_location_source(app);
        return;
    }

    let Some(window) = active_window(app) else { return };
    let shell = app.state::<Shell>();

    let set_zoom = |change: fn(f64) -> f64| {
        let mut zoom = shell.zoom.lock().unwrap();
        let level = zoom.entry(window.label().to_owned()).or_insert(1.0);
        *level = change(*level).clamp(0.5, 3.0);
        let _ = window.set_zoom(*level);
    };

    match id {
        "change-server" => change_server(app),
        "quit" => app.exit(0),
        "reload" => {
            let _ = window.eval("window.location.reload()");
        }
        #[cfg(any(debug_assertions, feature = "devtools"))]
        "devtools" => {
            if window.is_devtools_open() {
                window.close_devtools();
            } else {
                window.open_devtools();
            }
        }
        "zoom-reset" => set_zoom(|_| 1.0),
        "zoom-in" => set_zoom(|level| level + 0.1),
        "zoom-out" => set_zoom(|level| level - 0.1),
        _ => {}
    }
}

pub fn run() {
    let builder = tauri::Builder::default();

    // A URL scheme launch starts a second process here, which hands its URL to the first
    #[cfg(any(target_os = "linux", windows))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        if let Some(window) = main_window(app) {
            focus(&window);
        }
    }));

    builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_macos_permissions::init())
        .manage(Sso::default())
        .invoke_handler(tauri::generate_handler![
            wake::wake_lock,
            sso::sso_take,
            #[cfg(target_os = "macos")]
            permission_settings,
            #[cfg(target_os = "macos")]
            location::location_start,
            #[cfg(target_os = "macos")]
            notify::notification_show,
        ])
        .register_uri_scheme_protocol("shell", |ctx, request| shell_protocol(ctx.app_handle(), &request))
        .on_menu_event(|app, event| on_menu(app, event.id().as_ref()))
        .on_window_event(|window, event| {
            if matches!(event, WindowEvent::Destroyed) {
                let _ = window.state::<Wake>().set(window.label(), false);
            }
        })
        .setup(|app| {
            let handle = app.handle().clone();
            let gps = Gps::new(load_source(&handle));

            app.manage(Wake::new(app.config().identifier.clone()));
            app.manage(Shell {
                gps: gps.clone(),
                zoom: Mutex::new(HashMap::new()),
            });
            app.set_menu(build_menu(&handle)?)?;

            gps.spawn(handle.clone());

            #[cfg(target_os = "macos")]
            notify::init();

            let window = window_builder(&handle, MAIN, WebviewUrl::App("index.html".into())).build()?;

            tune_webview(&window);

            sso::init(&handle);

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running CloudTAK");
}
