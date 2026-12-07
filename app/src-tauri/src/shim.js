// Backs standard browser APIs with the desktop shell so the web app needs no
// desktop-specific code: navigator.wakeLock holds an OS display lock and
// navigator.geolocation prefers a serial NMEA receiver while one is reporting.
(() => {
    if (window.__cloudtakShim) return;
    Object.defineProperty(window, '__cloudtakShim', { value: true });

    const invoke = (command, args) => window.__TAURI_INTERNALS__.invoke(command, args);

    const held = new Set();

    class WakeLockSentinel extends EventTarget {
        released = false;
        type = 'screen';
        onrelease = null;

        async release() {
            if (this.released) return;

            this.released = true;
            held.delete(this);
            if (!held.size) await invoke('wake_lock', { enabled: false });

            const event = new Event('release');
            this.dispatchEvent(event);
            if (typeof this.onrelease === 'function') this.onrelease(event);
        }
    }

    Object.defineProperty(navigator, 'wakeLock', {
        configurable: true,
        value: {
            async request() {
                await invoke('wake_lock', { enabled: true });

                const sentinel = new WakeLockSentinel();
                held.add(sentinel);
                return sentinel;
            }
        }
    });

    const SERIAL_FRESH_MS = 15000;

    const native = navigator.geolocation;
    const watchers = new Map();
    let last = null;
    let lost;
    let nextWatch = 1;

    const serialActive = () => last !== null && Date.now() - last.timestamp < SERIAL_FRESH_MS;

    class GeolocationStatus extends EventTarget {
        name = 'geolocation';
        onchange = null;
        inner = null;

        get state() {
            if (serialActive()) return 'granted';
            return this.inner ? this.inner.state : 'prompt';
        }

        changed() {
            const event = new Event('change');
            this.dispatchEvent(event);
            if (typeof this.onchange === 'function') this.onchange(event);
        }
    }

    const status = new GeolocationStatus();

    const deliver = (callback, value) => {
        try {
            callback(value);
        } catch (err) {
            console.error(err);
        }
    };

    Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
            getCurrentPosition(success, error, options) {
                if (serialActive()) {
                    const position = last;
                    queueMicrotask(() => deliver(success, position));
                } else if (native) {
                    native.getCurrentPosition(success, error, options);
                } else if (error) {
                    error({ code: 2, message: 'Position unavailable' });
                }
            },

            watchPosition(success, error, options) {
                const id = nextWatch++;
                const watcher = { success, native: undefined };

                if (native) {
                    watcher.native = native.watchPosition((position) => {
                        if (!serialActive()) success(position);
                    }, (err) => {
                        if (!serialActive() && error) error(err);
                    }, options);
                }

                watchers.set(id, watcher);

                if (serialActive()) {
                    const position = last;
                    queueMicrotask(() => {
                        if (watchers.has(id)) deliver(success, position);
                    });
                }

                return id;
            },

            clearWatch(id) {
                const watcher = watchers.get(id);
                if (!watcher) return;

                watchers.delete(id);
                if (watcher.native !== undefined) native.clearWatch(watcher.native);
            }
        }
    });

    const permissions = navigator.permissions;

    if (permissions && typeof permissions.query === 'function') {
        const query = permissions.query.bind(permissions);

        permissions.query = async (descriptor) => {
            if (!descriptor || descriptor.name !== 'geolocation') return query(descriptor);

            if (!status.inner) {
                try {
                    status.inner = await query(descriptor);
                    status.inner.addEventListener('change', () => status.changed());
                } catch {
                    status.inner = null;
                }
            }

            return status;
        };
    }

    Object.defineProperty(window, '__cloudtakGps', {
        value: (fix) => {
            const wasActive = serialActive();

            last = {
                timestamp: Date.now(),
                coords: {
                    latitude: fix.latitude,
                    longitude: fix.longitude,
                    accuracy: fix.accuracy ?? 10,
                    altitude: fix.altitude ?? null,
                    altitudeAccuracy: null,
                    heading: fix.heading ?? null,
                    speed: fix.speed ?? null
                }
            };

            clearTimeout(lost);
            lost = setTimeout(() => status.changed(), SERIAL_FRESH_MS + 100);

            if (!wasActive) status.changed();

            for (const watcher of watchers.values()) deliver(watcher.success, last);
        }
    });
})();
