use std::ptr::NonNull;

use block2::{DynBlock, RcBlock};
use objc2::rc::Retained;
use objc2::runtime::{Bool, NSObjectProtocol, ProtocolObject};
use objc2::{define_class, msg_send, AnyThread};
use objc2_foundation::{NSBundle, NSError, NSObject, NSString, NSUUID};
use objc2_user_notifications::{
    UNAuthorizationOptions, UNAuthorizationStatus, UNMutableNotificationContent, UNNotification,
    UNNotificationPresentationOptions, UNNotificationRequest, UNNotificationSettings, UNNotificationSound,
    UNUserNotificationCenter, UNUserNotificationCenterDelegate,
};
use tauri::async_runtime::{channel, Receiver};
use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

const SETTINGS: &str = "x-apple.systempreferences:com.apple.preference.notifications";

define_class!(
    #[unsafe(super(NSObject))]
    struct Presenter;

    unsafe impl NSObjectProtocol for Presenter {}

    unsafe impl UNUserNotificationCenterDelegate for Presenter {
        // Without this macOS drops notifications posted while the app is focused
        #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
        fn will_present(
            &self,
            _center: &UNUserNotificationCenter,
            _notification: &UNNotification,
            handler: &DynBlock<dyn Fn(UNNotificationPresentationOptions)>,
        ) {
            handler.call((UNNotificationPresentationOptions::Banner
                | UNNotificationPresentationOptions::List
                | UNNotificationPresentationOptions::Sound,));
        }
    }
);

// The notification centre raises an exception outside an app bundle
fn center() -> Option<Retained<UNUserNotificationCenter>> {
    NSBundle::mainBundle().bundleIdentifier()?;
    Some(UNUserNotificationCenter::currentNotificationCenter())
}

pub fn init() {
    let Some(center) = center() else { return };

    let presenter: Retained<Presenter> = unsafe { msg_send![super(Presenter::alloc().set_ivars(())), init] };
    center.setDelegate(Some(ProtocolObject::from_ref(&*presenter)));

    // The centre holds its delegate weakly
    std::mem::forget(presenter);
}

fn query() -> Option<Receiver<&'static str>> {
    let center = center()?;
    let (tx, rx) = channel(1);

    let block = RcBlock::new(move |settings: NonNull<UNNotificationSettings>| {
        let status = unsafe { settings.as_ref() }.authorizationStatus();

        let _ = tx.try_send(if status == UNAuthorizationStatus::NotDetermined {
            "default"
        } else if status == UNAuthorizationStatus::Denied {
            "denied"
        } else {
            "granted"
        });
    });

    center.getNotificationSettingsWithCompletionHandler(&block);
    Some(rx)
}

fn authorize() -> Option<Receiver<bool>> {
    let center = center()?;
    let (tx, rx) = channel(1);

    let block = RcBlock::new(move |granted: Bool, _error: *mut NSError| {
        let _ = tx.try_send(granted.as_bool());
    });

    center.requestAuthorizationWithOptions_completionHandler(
        UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound,
        &block,
    );

    Some(rx)
}

async fn state() -> Option<&'static str> {
    query()?.recv().await
}

#[tauri::command]
pub async fn notification_state() -> &'static str {
    state().await.unwrap_or("denied")
}

// macOS only prompts once, so a denied grant can only be changed in System Settings.
#[tauri::command]
pub async fn notification_request(app: AppHandle) -> &'static str {
    match state().await {
        Some("default") => {}
        Some("denied") => {
            let _ = app.opener().open_url(SETTINGS, None::<&str>);
            return "denied";
        }
        Some(other) => return other,
        None => return "denied",
    }

    let Some(mut granted) = authorize() else { return "denied" };

    if granted.recv().await == Some(true) {
        "granted"
    } else {
        "denied"
    }
}

#[tauri::command]
pub fn notification_show(title: String, body: Option<String>) {
    let Some(center) = center() else { return };

    let content = UNMutableNotificationContent::new();
    content.setTitle(&NSString::from_str(&title));
    if let Some(body) = body {
        content.setBody(&NSString::from_str(&body));
    }
    content.setSound(Some(&UNNotificationSound::defaultSound()));

    let id = NSUUID::UUID().UUIDString();
    let request = UNNotificationRequest::requestWithIdentifier_content_trigger(&id, &content, None);

    center.addNotificationRequest_withCompletionHandler(&request, None);
}
