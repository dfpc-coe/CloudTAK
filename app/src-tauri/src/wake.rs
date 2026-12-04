use std::collections::HashSet;
use std::sync::Mutex;

use keepawake::KeepAwake;
use tauri::{State, WebviewWindow};

#[derive(Default)]
struct Inner {
    holders: HashSet<String>,
    lock: Option<KeepAwake>,
}

// The display stays awake while any window holds a lock
#[derive(Default)]
pub struct Wake(Mutex<Inner>);

impl Wake {
    pub fn set(&self, label: &str, enabled: bool) -> Result<(), String> {
        let mut inner = self.0.lock().unwrap();

        if enabled {
            inner.holders.insert(label.to_owned());
        } else {
            inner.holders.remove(label);
        }

        if inner.holders.is_empty() {
            inner.lock = None;
        } else if inner.lock.is_none() {
            let lock = keepawake::Builder::default()
                .display(true)
                .reason("CloudTAK display wake lock")
                .app_name("CloudTAK")
                .app_reverse_domain("io.cloudtak.app")
                .create()
                .map_err(|err| {
                    inner.holders.remove(label);
                    err.to_string()
                })?;

            inner.lock = Some(lock);
        }

        Ok(())
    }
}

#[tauri::command]
pub fn wake_lock(window: WebviewWindow, wake: State<'_, Wake>, enabled: bool) -> Result<(), String> {
    wake.set(window.label(), enabled)
}
