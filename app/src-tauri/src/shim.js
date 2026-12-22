// Backs standard browser APIs with the desktop shell so the web app needs no
// desktop-specific code: navigator.wakeLock holds an OS display lock,
// navigator.geolocation prefers a serial NMEA receiver while one is reporting,
// and on macOS location and notifications go through the system frameworks.
(() => {
    if (window.__cloudtakShim) return;
    Object.defineProperty(window, '__cloudtakShim', { value: true });

    const invoke = (command, args) => window.__TAURI_INTERNALS__.invoke(command, args);

    // The login the system browser returned to the app with by its URL scheme;
    // a 'cloudtak:sso' event on window announces each one
    Object.defineProperty(window, '__cloudtakSSO', {
        value: { take: () => invoke('sso_take') }
    });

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

    const deliver = (callback, value) => {
        try {
            callback(value);
        } catch (err) {
            console.error(err);
        }
    };

    class Status extends EventTarget {
        onchange = null;

        constructor(name, read) {
            super();
            this.name = name;
            this.read = read;
        }

        get state() {
            return this.read();
        }

        changed() {
            const event = new Event('change');
            this.dispatchEvent(event);
            if (typeof this.onchange === 'function') this.onchange(event);
        }
    }

    const plugin = (command, args) => invoke(`plugin:macos-permissions|${command}`, args);

    const grant = (status) => {
        if (status === 'notDetermined') return 'prompt';
        return status === 'authorized' || status === 'provisional' ? 'granted' : 'denied';
    };

    // WKWebView never prompts for geolocation and has no Notification API, so
    // on macOS both are backed by CoreLocation and UserNotifications.
    const systemLocation = () => {
        const requests = new Map();
        let state = 'prompt';
        let fix = null;
        let next = 1;

        const status = new Status('geolocation', () => state);

        const fail = (id, code, message) => {
            const request = requests.get(id);
            if (!request) return;

            if (request.once) finish(id);
            if (request.error) deliver(request.error, { code, message, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
        };

        const finish = (id) => {
            const request = requests.get(id);
            if (!request) return;

            clearTimeout(request.timer);
            requests.delete(id);
        };

        const set = (value) => {
            if (value === state) return;

            state = value;
            status.changed();

            if (state === 'denied') {
                fix = null;
                for (const id of [...requests.keys()]) fail(id, 1, 'Location permission denied');
            }
        };

        const refresh = async () => set(grant(await plugin('get_location_permission_status')));

        const authorize = async (prompt) => {
            await refresh();

            if (state === 'denied') {
                if (prompt) await invoke('permission_settings', { kind: 'location' });
                return;
            }

            if (state === 'prompt') await plugin('request_location_permission');
            await invoke('location_start');
        };

        const add = (request, prompt) => {
            const id = next++;
            requests.set(id, request);

            if (fix) {
                const position = fix;
                queueMicrotask(() => {
                    if (!requests.has(id)) return;
                    if (request.once) finish(id);
                    deliver(request.success, position);
                });
            }

            authorize(prompt).then(() => {
                if (state === 'denied') fail(id, 1, 'Location permission denied');
            }, (err) => {
                console.error(err);
                fail(id, 2, 'Position unavailable');
            });

            return id;
        };

        Object.defineProperty(window, '__cloudtakSystem', {
            value: (message) => {
                if (message.authorization) refresh().catch((err) => console.error(err));
                if (!message.fix) return;

                fix = {
                    timestamp: Date.now(),
                    coords: {
                        latitude: message.fix.latitude,
                        longitude: message.fix.longitude,
                        accuracy: message.fix.accuracy,
                        altitude: message.fix.altitude ?? null,
                        altitudeAccuracy: null,
                        heading: message.fix.heading ?? null,
                        speed: message.fix.speed ?? null
                    }
                };

                for (const [id, request] of [...requests]) {
                    if (request.once) finish(id);
                    deliver(request.success, fix);
                }
            }
        });

        return {
            status,
            ready: refresh().catch((err) => console.error(err)),

            getCurrentPosition(success, error, options) {
                const request = { success, error, once: true, timer: undefined };
                const id = add(request, true);

                if (options && Number.isFinite(options.timeout)) {
                    request.timer = setTimeout(() => fail(id, 3, 'Timed out waiting for a position'), options.timeout);
                }
            },

            watchPosition(success, error) {
                return add({ success, error, once: false, timer: undefined }, false);
            },

            clearWatch(id) {
                finish(id);
            }
        };
    };

    const systemNotifications = () => {
        let permission = 'default';

        const status = new Status('notifications', () => permission === 'default' ? 'prompt' : permission);

        const set = (value) => {
            if (value === permission) return;

            permission = value;
            status.changed();
        };

        const read = async () => {
            const value = grant(await plugin('get_notification_permission_status'));
            set(value === 'prompt' ? 'default' : value);
        };

        const refresh = () => read().catch((err) => console.error(err));

        const request = async () => {
            await read();

            if (permission === 'denied') {
                await invoke('permission_settings', { kind: 'notifications' });
            } else if (permission === 'default') {
                await plugin('request_notification_permission', { options: { badge: false } });
                await read();
            }
        };

        class Notification extends EventTarget {
            onclick = null;
            onclose = null;
            onerror = null;
            onshow = null;

            static get permission() {
                return permission;
            }

            static async requestPermission(callback) {
                await request().catch((err) => console.error(err));
                if (typeof callback === 'function') callback(permission);
                return permission;
            }

            constructor(title, options = {}) {
                super();

                this.title = String(title);
                this.body = options.body === undefined ? '' : String(options.body);

                if (permission !== 'granted') return;

                invoke('notification_show', { title: this.title, body: this.body }).catch((err) => console.error(err));
            }

            close() {}
        }

        Object.defineProperty(window, 'Notification', { configurable: true, writable: true, value: Notification });

        // The grant can change in System Settings while the app is open
        window.addEventListener('focus', refresh);
        refresh();

        return { status, refresh };
    };

    const system = window.__cloudtakNative ? systemLocation() : null;
    const notifications = window.__cloudtakNative ? systemNotifications() : null;

    const native = system || navigator.geolocation;
    const watchers = new Map();
    let last = null;
    let lost;
    let nextWatch = 1;
    let inner = null;

    const serialActive = () => last !== null && Date.now() - last.timestamp < SERIAL_FRESH_MS;

    const status = new Status('geolocation', () => {
        if (serialActive()) return 'granted';
        return inner ? inner.state : 'prompt';
    });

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

    const permissions = navigator.permissions ?? {};
    const query = typeof permissions.query === 'function'
        ? permissions.query.bind(permissions)
        : async () => { throw new TypeError('Unsupported permission'); };

    permissions.query = async (descriptor) => {
        if (notifications && descriptor && descriptor.name === 'notifications') {
            await notifications.refresh();
            return notifications.status;
        }

        if (!descriptor || descriptor.name !== 'geolocation') return query(descriptor);

        if (system) await system.ready;

        if (!inner) {
            try {
                inner = system ? system.status : await query(descriptor);
                inner.addEventListener('change', () => status.changed());
            } catch {
                inner = null;
            }
        }

        return status;
    };

    if (!navigator.permissions) {
        Object.defineProperty(navigator, 'permissions', { configurable: true, value: permissions });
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
