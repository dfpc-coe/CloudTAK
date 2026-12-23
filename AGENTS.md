# Project Guidelines

This project uses Vue 3 with a Bootstrap Theme called Tabler. The agent must follow strict TypeScript conventions
and always avoid the use of `any` type. The project is structured to promote modularity and maintainability, with
a clear separation of concerns between components, features, and utilities.

## Rules

* Never commit or push code using the `git` command directly. The author will handle git operations unless explicitly requested to do so.
* Avoid excessive comments, keep comments concise and relevant. Use comments to explain "why" something is done, not "what" is done.

## Directories

*   `api/` - Backend API Server
*   `app/` - Contains Frontend Vue3 components
*   `tasks/pmtiles` - Contains PMTiles Server
*   `tasks/events` - Contains Event handling server
*   `tasks/retention` - Contains Retention Process

## Client / Server Compatibility

The frontend in `app/` is also bundled into the mobile (Capacitor) and desktop (Tauri) clients, which update on
their own schedule. An installed client can be older or newer than the API it talks to.

*   API changes must be additive: new optional fields, new routes, new enum values.
*   Do not remove an existing request or response field, or change its type or meaning, without continuing to accept the old form for at least one release.
*   Frontend code must tolerate an older server: treat new response fields as possibly absent and fall back when a new route returns a 404.
*   Call out any unavoidable breaking change in `CHANGELOG.md`.
*   The frontend sends `X-Requested-With: CloudTAK/<version>` on every request. `clientVersion()` and `clientSatisfies()` in `api/stateless/lib/client.ts` read it; a client without the header predates it.
*   Do not add new request headers from the frontend: older servers reject headers outside of their CORS allowlist.

## Commands

*   `npm install` - Install project dependencies.
*   `npm run lint` - Run ESLint checks.
*   `npm run check` - Run TypeScript type checks.

## Testing

The user usually runs a dev server for development and testing, if you are getting 401 errors when trying to run tests,
this is likely due to the dev server running. If this is the case, prompt the user to ensure it is shut down before running tests.
