# CloudTAK Web UI

The CloudTAK front end. The same build runs in the browser, in the Android
and iOS apps (Capacitor), and in the desktop app (Tauri).

## Getting started

```sh
npm install
npm run serve
```

`npm run serve` starts a hot-reloading dev server on
<http://localhost:8080>. It expects the CloudTAK API to be running locally on
port 5001.

## Commands

| Command | What it does |
| --- | --- |
| `npm run serve` | Dev server with hot reload on port 8080 |
| `npm run build` | Production build into `dist/` |
| `npm run check` | Type-check with `vue-tsc` |
| `npm run lint` | Lint with ESLint |
| `npm test` | Run the unit tests |
| `npm run coverage` | Run the unit tests with a coverage report |
| `npm run typegen` | Regenerate the API TypeScript definitions |
| `npm run doc` | Generate the Plugin API docs |
| `npm run desktop:dev` | Run the desktop app against the dev server |
| `npm run desktop:build` | Build the desktop installers |

### API type definitions

The TypeScript definitions for the API are generated from the server's
Swagger output. With the API running locally on port 5001:

```sh
npm run typegen
```

### Plugin API docs

```sh
npm run doc
```

This writes TypeDoc HTML for the plugin API exported from `plugin.ts` to
`dist/typedoc/`. Tagged releases publish it to GitHub Pages.

## Desktop app

`src-tauri/` wraps the `dist/` build in a [Tauri 2](https://tauri.app)
desktop shell. As on mobile, the first run shows the Setup page, and the
server URL you choose is stored on the computer.

### Requirements

- A Rust toolchain
- The [Tauri system prerequisites](https://tauri.app/start/prerequisites/)
  (on Linux, `libwebkit2gtk-4.1-dev` and related packages)

### Run and build

```sh
npm run desktop:dev     # desktop window backed by the dev server
npm run desktop:build   # installers in src-tauri/target/release/bundle
```

### What the desktop shell adds

The web app contains no desktop-specific code. The shell provides these
through standard browser APIs and the File menu:

- **Change Server URL** (File menu) clears all stored data and returns to the
  Setup page.
- **Extra windows.** Links that open an app page in a new window (Video Wall,
  admin, forms) open a second desktop window. External links open in the
  system browser.
- **Wake lock.** The Display → Wake Lock setting keeps the screen on.
- **Location Source** (File menu) chooses where the app gets its position:
  the operating system's location service, or a USB or Bluetooth GPS receiver
  that sends NMEA. On Linux, add yourself to the `dialout` group to use a
  receiver.
