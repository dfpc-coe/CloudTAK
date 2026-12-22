use std::cell::RefCell;

use objc2::rc::Retained;
use objc2::runtime::{NSObjectProtocol, ProtocolObject};
use objc2::{define_class, msg_send, DefinedClass, MainThreadMarker, MainThreadOnly};
use objc2_core_location::{CLAuthorizationStatus, CLLocation, CLLocationManager, CLLocationManagerDelegate};
use objc2_foundation::{NSArray, NSError, NSObject};
use serde_json::{json, Value};
use tauri::AppHandle;

thread_local! {
    static MANAGER: RefCell<Option<(Retained<CLLocationManager>, Retained<Delegate>)>> = const { RefCell::new(None) };
}

define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = AppHandle]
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

            self.emit(&json!({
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
            self.emit(&json!({ "authorization": true }));
        }

        #[unsafe(method(locationManagerDidChangeAuthorization:))]
        fn did_change_authorization(&self, _manager: &CLLocationManager) {
            self.emit(&json!({ "authorization": true }));
        }

        #[unsafe(method(locationManager:didChangeAuthorizationStatus:))]
        fn did_change_authorization_status(&self, _manager: &CLLocationManager, _status: CLAuthorizationStatus) {
            self.emit(&json!({ "authorization": true }));
        }
    }
);

impl Delegate {
    fn new(mtm: MainThreadMarker, app: AppHandle) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(app);
        unsafe { msg_send![super(this), init] }
    }

    fn emit(&self, message: &Value) {
        crate::broadcast(self.ivars(), "__cloudtakSystem", message);
    }
}

fn start(mtm: MainThreadMarker, app: AppHandle) {
    MANAGER.with_borrow_mut(|slot| {
        if slot.is_some() {
            return;
        }

        let manager = unsafe { CLLocationManager::new() };
        let delegate = Delegate::new(mtm, app);

        unsafe {
            manager.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
            manager.startUpdatingLocation();
        }

        *slot = Some((manager, delegate));
    });
}

#[tauri::command]
pub fn location_start(app: AppHandle) -> Result<(), String> {
    let handle = app.clone();

    app.run_on_main_thread(move || {
        if let Some(mtm) = MainThreadMarker::new() {
            start(mtm, handle);
        }
    })
    .map_err(|err| err.to_string())
}
