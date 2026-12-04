# TAK-PS-Stats Web UI

## Project setup
```
npm install
```

### Compiles and hot-reloads for development
```
npm run serve
```

### Compiles and minifies for production
```
npm run build
```

### Lints and fixes files
```
npm run lint
```

### Generated TypeScript Definiton File

The WebUI TypeScript definitions are built directly from the Swagger output of the server.
With the server running locally on port 5001, run the following

```
npm run typegen
```

### Generate Plugin API docs

Generate TypeDoc output for the exported plugin API in `plugin.ts` with:

```
npm run doc
```

The generated HTML documentation is written to `dist/typedoc/`.
On tagged releases, the release workflow also deploys this output to GitHub Pages.

### Desktop app (Tauri demo)

`src-tauri/` wraps the same `dist/` bundle that Capacitor ships on Android and
iOS in a [Tauri 2](https://tauri.app) desktop shell. As on mobile, the first
run shows the Setup page and the chosen server URL is stored on the device.

Requires a Rust toolchain plus the
[Tauri system prerequisites](https://tauri.app/start/prerequisites/)
(`libwebkit2gtk-4.1-dev` and friends on Linux).

```
npm run desktop:dev     # Vite dev server inside the desktop window
npm run desktop:build   # installers under src-tauri/target/release/bundle
```

`File → Change Server URL` clears all stored data and returns to Setup.

The shell backs standard browser APIs so the web app carries no desktop code:

- `window.open()` of an app URL (Video Wall, admin, forms) opens a second
  desktop window; external links go to the system browser.
- `navigator.wakeLock` holds an OS display lock, driven by the existing
  Display → Wake Lock setting.
- `File → Location Source…` lists System Location, Automatic and each GPS
  receiver with its USB details and live fix. A receiver feeds
  `navigator.geolocation`, falling back to system location whenever it is
  silent for 15 seconds. Serial NMEA receivers (including the Garmin GPS 18x
  PC, LVC and 5Hz) and Garmin USB receivers (GPS 18x USB, binary protocol)
  are supported.

Garmin USB receivers are opened directly over USB. On Linux the `.deb`
installs `src-tauri/udev/70-cloudtak-garmin.rules` to grant access; copy it
to `/etc/udev/rules.d/` for the AppImage or `desktop:dev`. On Windows the
receiver must use the WinUSB driver rather than Garmin's own.

### Customize configuration

See [Configuration Reference](https://cli.vuejs.org/config/).
