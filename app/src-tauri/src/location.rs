use std::cell::RefCell;
use std::sync::OnceLock;

use objc2::rc::Retained;
use objc2::runtime::{NSObjectProtocol, ProtocolObject};
use objc2::{define_class, msg_send, sel, MainThreadMarker, MainThreadOnly};
use objc2_core_location::{CLAuthorizationStatus, CLLocation, CLLocationManager, CLLocationManagerDelegate};
use objc2_foundation::{NSArray, NSError, NSObject};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

const SETTINGS: &str = "x-apple.systempreferences:com.apple.preference.security?Privacy_LocationServices";

static APP: OnceLock<AppHandle> = OnceLock::new();

thread_local! {
    static MANAGER: RefCell<Option<(Retained<CLLocationManager>, Retained<Delegate>)>> = const { RefCell::new(None) };
}

pub fn init(app: AppHandle) {
    let _ = APP.set(app);
}

// The instance property that replaces this is unavailable before macOS 11
#[allow(deprecated)]
fn state() -> &'static str {
    let status = unsafe { CLLocationManager::authorizationStatus_class() };

    if status == CLAuthorizationStatus::NotDetermined {
        "prompt"
    } else if status == CLAuthorizationStatus::AuthorizedAlways || status == CLAuthorizationStatus::AuthorizedWhenInUse {
        "granted"
    } else {
        "denied"
    }
}

fn emit(message: Value) {
    let Some(app) = APP.get() else { return };
    let script = format!("window.__cloudtakSystem&&window.__cloudtakSystem({message})");

    for window in app.webview_windows().values() {
        let _ = window.eval(&script);
    }
}

define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    struct Delegate;

    unsafe impl NSObjectProtocol for Delegate {}

    unsafe impl CLLocationManagerDelegate for Delegate {
        #[unsafe(method(locationManager:didUpdateLocations:))]
        fn did_update_locations(&self, _manager: &CLLocationManager, locations: &NSArray<CLLocation>) {
            let Some(location) = locations.lastObject() else { return };

            let (coordinate, accuracy, altitude, vertical, course, speed) = unsafe {
                (
                    location.coordinate(),
                    location.horizontalAccuracy(),
                    location.altitude(),
                    location.verticalAccuracy(),
                    location.course(),
                    location.speed(),
                )
            };

            // CoreLocation marks an unknown value with a negative number
            if accuracy < 0.0 {
                return;
            }

            emit(json!({
                "fix": {
                    "latitude": coordinate.latitude,
                    "longitude": coordinate.longitude,
                    "accuracy": accuracy,
                    "altitude": (vertical > 0.0).then_some(altitude),
                    "heading": (course >= 0.0).then_some(course),
                    "speed": (speed >= 0.0).then_some(speed),
                }
            }));
        }

        #[unsafe(method(locationManager:didFailWithError:))]
        fn did_fail(&self, _manager: &CLLocationManager, _error: &NSError) {
            emit(json!({ "state": state() }));
        }

        #[unsafe(method(locationManagerDidChangeAuthorization:))]
        fn did_change_authorization(&self, _manager: &CLLocationManager) {
            emit(json!({ "state": state() }));
        }

        #[unsafe(method(locationManager:didChangeAuthorizationStatus:))]
        fn did_change_authorization_status(&self, _manager: &CLLocationManager, _status: CLAuthorizationStatus) {
            emit(json!({ "state": state() }));
        }
    }
);

impl Delegate {
    fn new(mtm: MainThreadMarker) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(());
        unsafe { msg_send![super(this), init] }
    }
}

// Shows the system prompt the first time and is a no-op once updates run.
fn start(mtm: MainThreadMarker) {
    MANAGER.with_borrow_mut(|slot| {
        if slot.is_some() {
            return;
        }

        let manager = unsafe { CLLocationManager::new() };
        let delegate = Delegate::new(mtm);

        unsafe {
            manager.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));

            if manager.respondsToSelector(sel!(requestWhenInUseAuthorization)) {
                manager.requestWhenInUseAuthorization();
            }

            manager.startUpdatingLocation();
        }

        *slot = Some((manager, delegate));
    });
}

#[tauri::command]
pub fn location_state() -> &'static str {
    state()
}

// macOS only prompts once, so a denied grant can only be changed in System Settings.
#[tauri::command]
pub fn location_start(app: AppHandle, prompt: bool) -> &'static str {
    let current = state();

    if current == "denied" {
        if prompt {
            let _ = app.opener().open_url(SETTINGS, None::<&str>);
        }

        return current;
    }

    let _ = app.run_on_main_thread(|| {
        if let Some(mtm) = MainThreadMarker::new() {
            start(mtm);
        }
    });

    current
}
