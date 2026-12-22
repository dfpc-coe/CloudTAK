use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager, State, Url};
use tauri_plugin_deep_link::DeepLinkExt;

use crate::{focus, MAIN};

// The server's one-time code is good for two minutes
const FRESH: Duration = Duration::from_mins(2);

// The login the system browser returned with, held until the web app takes it:
// a launch by URL scheme arrives before the page has loaded.
#[derive(Default)]
pub struct Sso(Mutex<Option<(String, Instant)>>);

// The URL scheme is the app identifier
fn is_callback(url: &Url, scheme: &str) -> bool {
    url.scheme() == scheme && url.host_str() == Some("login")
}

// An AppImage or an unbundled build has no installer to register the scheme
#[cfg(target_os = "linux")]
fn installed(app: &AppHandle) -> bool {
    !cfg!(debug_assertions) && app.env().appimage.is_none()
}

#[cfg(not(target_os = "linux"))]
fn installed(_app: &AppHandle) -> bool {
    cfg!(target_os = "macos") || !cfg!(debug_assertions)
}

fn receive(app: &AppHandle, urls: Vec<Url>) {
    let scheme = &app.config().identifier;
    let Some(url) = urls.into_iter().find(|url| is_callback(url, scheme)) else {
        return;
    };

    *app.state::<Sso>().0.lock().unwrap() = Some((url.into(), Instant::now()));

    if let Some(window) = app.get_webview_window(MAIN) {
        focus(&window);
        let _ = window.eval("window.dispatchEvent(new Event('cloudtak:sso'))");
    }
}

pub fn init(app: &AppHandle) {
    let deep_link = app.deep_link();

    if !installed(app) {
        if let Err(err) = deep_link.register_all() {
            eprintln!("failed to register the URL scheme: {err}");
        }
    }

    let handle = app.clone();
    deep_link.on_open_url(move |event| receive(&handle, event.urls()));

    if let Ok(Some(urls)) = deep_link.get_current() {
        receive(app, urls);
    }
}

#[tauri::command]
pub fn sso_take(sso: State<'_, Sso>) -> Option<String> {
    let (url, received) = sso.0.lock().unwrap().take()?;

    (received.elapsed() < FRESH).then_some(url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_the_login_callback() {
        let is = |url: &str| is_callback(&url.parse().unwrap(), "io.cloudtak.app");

        assert!(is("io.cloudtak.app://login?code=abc"));
        assert!(is("io.cloudtak.app://login?sso_error=Denied"));
        assert!(!is("io.cloudtak.app://other?code=abc"));
        assert!(!is("https://login?code=abc"));
    }
}
