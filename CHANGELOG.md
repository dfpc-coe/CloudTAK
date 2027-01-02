t CHANGELOG

## Emoji Cheatsheet
- :pencil2: doc updates
- :bug: when fixing a bug
- :rocket: when making general improvements
- :white_check_mark: when adding tests
- :arrow_up: when upgrading dependencies
- :tada: when adding new features

## Version History

### Deprecation Notices

- `Layer.template` is deprecated and will be removed
- The chat interfaces used by the CloudTAK <= 14.0 web & mobile UI are deprecated and will be removed in v15 - clients must be updated before then
    - The `/api/profile/chatroom` routes - use `/api/chatroom`
    - Sending 1:1 chat as a `chat` WebSocket message - use `POST /api/chatroom/:chatroom/message`, Mission Chat is not affected
    - The `chat` WebSocket event and `chat:receipt` for Chatroom messages - use `chatroom:message` & `chatroom:message:update`

### Beta Notice

- CoreEvents & CoreDevices are in beta and functionality may change in minor releases. Use with caution in production environments.

### Pending Release
- :tada: Time Zone and Clock display settings (`display::time_zone`, `display::clock`): an administrator sets the organisation default under Admin, Config, Display and each user can choose their own under Display Preferences. The zone is the device's, UTC or a named zone, and the clock follows the device, 12 hour or 24 hour
- :rocket: Every time that was shown with `TablerEpoch` now goes through one formatter and says which time zone it is in, for example `2026-12-13 21:24 NZDT`, with the full time and the UTC time in the tooltip
- :white_check_mark: Tests for the time formatter, the `Time` component, and the time zone and clock settings

### v14.26.0 - 2027-01-01

- :tada: Plugin API: `api.feature.actions` adds actions to the radial menu and to the button row and More menu of the CoT, Event, Device and Query views. An action names the subjects it applies to (`cot`, `feature`, `point`, `entity`) and the surfaces it is offered on (`radial`, `toolbar`, `menu`)
- :tada: Plugin API: `api.cot.sections` adds sections to the Details tab of the CoT view, each able to offer itself in the More menu while the property it edits is unset
- :tada: Plugin API: `api.query` adds panels to the Query view
- :rocket: Plugin API: everything a plugin registers other than its routes is removed after `disable()` - menu items, controls, feature actions, CoT sections, Query panels, bottom bar items, floating panes and history popups & styles. Plugins must register in `enable()`, anything registered in `install()` is not restored after the first `disable()`
- :rocket: Radial menu actions, CoT view sections and Query panels are registered by core plugins through the Plugin API, with new `cot`, `sensors` and `query` core plugins. Route names and paths are unchanged
- :rocket: `Navigate` is registered once by the Routes plugin and shown in the CoT, Event, Device and Query views
- :rocket: The `Add ...` entries in the More menu of a CoT follow the order of the sections they add, and `Buffer` uses the same icon there as in the radial menu
- :bug: The radial menu offered `Play` for a CoT with a video block but no URL, which did nothing
- :bug: A radial menu opened on a marker that has since been removed closes instead of offering `Details`
- :arrow_up: Update `@tak-ps/node-tak` to 12.54.1 - the file configuration of TAK Server 5.8-RELEASE105 could not be read, as the server answers `400` rather than `404` on `/Marti/api/files/config` and the fallback to `/files/api/config` never ran - Closes: https://github.com/dfpc-coe/node-tak/issues/55
- :white_check_mark: Add tests for the feature action, CoT section and Query panel registries, the core registrations, the radial menu, the Query view and navigation targets
- :white_check_mark: The import notification test ignores the periodic `status` WebSocket message, which could arrive before the import message

### v14.25.0 - 2026-12-31

- :bug: The accuracy of a user's own position was lost when it was converted to CoT, so TAK Server received `ce` 9999999, and every GPS fix sent over the WebSocket was arbitrated as a manual location - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2157
- :tada: Add a `Share Link` button to the video window, disabled unless the Video Lease is secure, creating a link to watch the stream in a browser without a CloudTAK account. The link expires after a duration chosen when it is created (7 days at most) and stops working when the read credentials of the lease are rotated
- :rocket: A Video Lease lists RTSPS and RTMPS addresses when the Media Server has encryption turned on for them, and each protocol shows whether it is encrypted
- :rocket: UI revamp to make the lease process clearer
- :rocket: Playing a stream from a Video Lease on the CloudTAK Media Server explains an expired, deleted or not yet loaded lease and an offline stream instead of `Media Server Error`
- :bug: Playing a secure Video Lease by its ID did not send the read username & password to the Media Server, which answered `401`
- :bug: KML icons from different URLs with the same file name keep their own picture
- :bug: KML icons from URLs that do not end in a lowercase extension, such as `.PNG` or no extension at all, are shown on their features
- :bug: KML features keep their original icon reference when the Iconset can not be created
- :bug: A KML icon name containing pattern characters, such as `{a,b}` or `*`, is matched as a literal file name - a crafted name could stall the import indefinitely
- :rocket: Remote KML icons are limited to 1MB each and 500 per import, and are given 10 seconds to download
- :rocket: An import that runs for more than 6 hours is stopped and marked as failed

### v14.24.0 - 2026-12-31

- :arrow_up: Enforce TLS 1.3 on ALB termination - ELBSecurityPolicy-TLS13-1-3-FIPS-PQ-2025-09

### v14.23.1 - 2026-12-30

- :bug: Hide Radial Edit button when CoT is machine created
- :bug: Don't cache 404s forever
- :rocket: The internal hub load balancer writes access and connection logs to the VPC's log bucket under the `<stack>-hub` prefix
- :bug: The iOS app now requires iOS 16.4 - the web build does not load on 16.0 to 16.3, where the screen stayed blank - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2251

### v14.23.0 - 2026-12-30

- :tada: A video with MISB 0601 (KLV) metadata now shows the camera's ground footprint on the map while its window is open, and a new `Show on map` button draws the live picture inside it (WebRTC playback only) - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2220
- :tada: The UI/API load balancer is dual-stack and `map.<zone>` has an `AAAA` record, so clients on IPv6 networks connect natively - the VPC's public subnets must have IPv6 CIDR blocks
- :bug: A `null` speed, bearing, altitude, accuracy or time submitted to `/api/profile/location` was turned into 0, so the position was sent as stopped, heading north, at sea level or dated 1970. A position without an altitude is now sent with an unknown `hae` (9999999) - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2246
- :bug: A negative DM or DMS coordinate within one degree of the equator or the prime meridian, such as `51° 30.4439', -0° 7.656'` in London, was read with a positive sign
- :bug: Decimal degrees typed with hemisphere letters and one decimal place, such as `39.7N 104.9W`, were read as degrees and minutes
- :bug: A UTM, MGRS or BNG coordinate was shown about 1 m to the south-west of the one typed, and a DM or DMS coordinate up to 1 m away
- :bug: DMS coordinates on a whole minute could be shown with `-0.01"` of seconds
- :bug: Decimal degrees could be shown one digit low in the last place, or with an exponent within a few centimetres of the equator or the prime meridian
- :bug: A position at 180° of longitude was given the UTM zone 61
- :rocket: A UTM easting or northing outside the grid, an MGRS grid square outside its grid zone and the MGRS grid zones `32X`, `34X` & `36X` are reported as invalid
- :rocket: Coordinates can be typed as degrees, minutes & seconds separated by spaces, with `N`, `S`, `E` & `W` before or after each value and with either value first

### v14.22.5 - 2026-12-30

- :bug: An MGRS coordinate in a grid square that crosses the edge of a latitude band, such as `13T DE` at 40°N, was read as a location about 2,000 km further north
- :white_check_mark: Add MGRS tests that format and parse back positions across the globe, on both sides of every latitude band edge in every zone, and in the widened zones over Norway and Svalbard

### v14.22.4 - 2026-12-29

- :bug: An Outgoing Layer Exclusion Filter query that failed to evaluate on a feature was treated as not matching, so the feature was sent on - the feature is now withheld and the failing query is logged once. Existing filters whose queries fail on some features will stop sending those features - Credit AirDrop Rama - BTY-2026-12-25-Outgoing-Filter-Sends-Features-When-Query-Errors
- :bug: A Data Package sent on to TAK Server was read into memory in full, so a large package could exhaust the memory of the API. Packages are now sent from disk - Credit @tonghuaroot - BTY-2026-12-29-Data-Package-Upload-To-TAK-Server-Held-In-Memory
- :bug: Line breaks in a Data Package name are encoded in the upload sent to TAK Server - Credit @tonghuaroot - BTY-2026-12-29-Upload-File-Name-Line-Breaks-Not-Encoded
- :bug: A character of more than one byte split across two reads from TAK Server is no longer corrupted in the received CoT
- :rocket: Uploads staged on disk, and the key & certificate files written while a P12 is built, are created in a private temporary directory (`0700`, files `0600`)
- :rocket: The password of a P12 built for a Connection is passed to `openssl` through its environment and no longer on the command line
- :arrow_up: Update `@tak-ps/node-tak` to `12.54.0`
- :rocket: Remove the `moment` dependency and the `stream2buffer` helper in favour of Node.js core
- :bug: A Layer token holding only `mission:read` could read a Mission's features, logs and archive through `GET /api/marti/missions/:guid/archive` and `GET /api/marti/missions/:guid?logs=true`. The archive now requires `mission-feature:read` (plus `mission-log:read` and `mission-file:read` for the zip format) and the `logs` option requires `mission-log:read` - Credit Fazar Echi & @beartester34 - BTY-2026-12-26-Layer-Token-Mission-Read-Returns-Features-And-Logs
- :bug: Every Mission route now limits a Layer token to the parts of a Mission it holds the read permission for. A Mission returned by the get, list, create & update routes has its `uids`, `contents`, `mapLayers` and `logs` emptied without `mission-feature:read`, `mission-file:read`, `mission-layer:read` and `mission-log:read`, and Mission Changes describing a feature, file, layer or log are left out the same way. Users are not affected - Credit Fazar Echi - BTY-2026-12-26-Layer-Token-Mission-Read-Returns-Features-And-Logs
- :tada: Add the `mission-file:read` Layer permission - it can be granted once `@tak-ps/etl` is updated to the release that declares it
- :white_check_mark: Add a test that fails when a Mission route is added without declaring its Layer token permissions

### v14.22.3 - 2026-12-29

- :bug: The web app built filter queries by placing a feature's UID, or the text of the Features & Routes search box, between quotes without escaping it - a UID or search text containing a double quote changed the query. Both are now written as quoted strings - Credit Andre - BTY-2026-12-26-Layer-Query-Runs-Code-On-The-Server
- :arrow_up: Basemap titles and Layer Style & Mapping templates are now rendered by `@tak-ps/handlebars` v4.8.0 in place of `handlebars` - a hardened build of the Handlebars library - Credit Andre - BTY-2026-12-27-Basemap-Title-Runs-Code-On-The-Server

### v14.22.2 - 2026-12-28

- :arrow_up: Layer Filter, Style & Mapping queries and client side filters are now evaluated by `@tak-ps/jsonata` v2.5.0 in place of `jsonata` - a hardened build of the JSONata library - Credit Andre - BTY-2026-12-26-Layer-Query-Runs-Code-On-The-Server
- :bug: GPS Panel: long coordinates, such as degrees with minutes and seconds, ran past the edge of the panel. They are now set smaller so that the whole coordinate shows inside it - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2234

### v14.22.1 - 2026-12-26

- :bug: Import Worker: the conversion tools of every import ran as the same unprivileged user in working directories that user could write to, so a tool taken over by an uploaded file could read or replace the files of another user's import, or leave a link for the worker to read a file of its own through. Each concurrent import now runs its tools as its own user in a working directory no other import can enter and in which the tools cannot replace the worker's files, and the worker only reads tool output from regular files, never through a symbolic link
- :bug: Import Worker: a KMZ was extracted into the working directory its tools can write to. It is now extracted into a directory only the worker can write to
- :rocket: Import Worker: KML icons are resized in an unprivileged process instead of in the worker
- :rocket: Import Worker: a conversion tool is stopped after two hours, and any process a tool leaves behind is stopped when its import ends
- :bug: Import Worker: an import whose worker thread crashed stayed `Running` and held its slot in the pool until the service restarted. It is now marked `Fail` and the slot is released
- :rocket: Import Worker: `CHILD_RUN_AS` is now the name or uid of the first of a range of users, one per concurrent import, and no longer accepts `user:group`. The `gdal` user in the Docker image moved to uid `20000` to keep the range clear of other users - an install that sets `CHILD_RUN_AS` itself needs a free range as large as the worker count
- :white_check_mark: Import Worker: the test suite also runs in the Docker image with the conversion tools dropped to `CHILD_RUN_AS` - `npm run test:sandbox`

### v14.22.0 - 2026-12-26

- :bug: Logging out, `Not Me`, a different user signing in or switching servers cleared the device but left downloaded offline map archives behind, which on iOS & Android sit in a folder the device owner can browse. The device wipe now cancels any offline download in progress and deletes every offline archive, including ones left by an earlier logout - Credit Fisher - BTY-2026-12-25-Logout-Leaves-Offline-Map-Files-On-Device
- :bug: A `<style>` block in remarks was kept by the Markdown filter and applied to the whole page, and attachment images were requested with the session token in their address, so a style rule could read the token of anyone who opened an Event and send it out through `GET /api/proxy/image`. Attachment, Mission file, link thumbnail and feature description images are now requested with the token in a header, and the Markdown filter change ships with the next `@tak-ps/vue-tabler` release - Credit @JuanAlfonsus - BTY-2026-12-26-Style-In-Remarks-Leaks-Viewer-Session
- :bug: The Content Security Policy sets `form-action 'self'` and `base-uri 'self'` so HTML in remarks cannot submit a form to another site. Additional sources can be added with `NGINX_CSP_FORM_ACTION` and `NGINX_CSP_BASE_URI`
- :bug: `POST /api/core/form/:form/response` and `PATCH /api/core/form/:form/response/:response` only required being able to see an Event to add a Response to it, so a read-only Channel member, or anyone on an Event whose creator had disabled editing, could add one. Adding a Response to an Event now requires being able to edit the Event. A user who can edit an Event can also complete a Form they cannot otherwise see when it is tied to that Event - it already has a Response to the Form, or the Form is attached to a Column of one of the Event's Boards - Credit arilineline@gmail.com & @jodzskuy - BTY-2026-12-25-Form-Response-Added-To-Locked-Event
- :bug: A Form attached to a Board Column stayed attached after it was unshared from the Board's Channel, and `GET /api/board/column/:column/form` still returned it to members of that Channel. Changing a Form's Channels now detaches it from the Board Columns of Channels it is no longer shared with, the Column only lists Forms shared with its Channel, and a migration removes existing stale attachments - Credit arilineline@gmail.com - BTY-2026-12-25-Unshared-Form-Still-Readable-Through-Board
- :bug: With a manual location set, the mobile app kept sending device GPS fixes to `POST /api/profile/location` while in the background, and they were broadcast as the user's position once the WebSocket went quiet. A Profile with a manual location now always reports that location from this route - Credit muse02367@gmail.com - BTY-2026-12-25-Manual-Location-Replaced-By-Background-GPS
- :bug: Composite, slope and hillshade tiles are cached for every user, but the upstream tile request carried the `Accept-Language` of whichever browser asked first. The header is no longer sent on these requests - Credit AirDrop Rama - BTY-2026-12-25-Composite-Tile-Cache-Ignores-Forwarded-Headers
- :bug: The value of a `token` query parameter was still written to the nginx access log, and to the API log of failed requests, when it arrived in the `Referer` header, which a Mission page opened with `?token=` sends on its requests. It is now replaced in the `Referer` in both logs - Credit Fisher - BTY-2026-12-25-Request-Log-Referer-Mission-Token
- :bug: A WebSocket that only a System Administrator or Agency Administrator may open, such as `connection=admin` or a Connection, stayed open after the role was removed with `PATCH /api/user/:username` or by the external User Provider. Removing either role now closes every WebSocket the user holds other than that of their own Profile - Credit Fisher - BTY-2026-12-25-Admin-Live-Connection-Survives-Demotion
- :bug: A Basemap was treated as hosted on the tile server when the tile server hostname appeared anywhere in its URL, so `POST /tiles/basemap/:basemapid/elevation` sent the caller's session token to an external host whose URL only mentioned that hostname. A Basemap is now hosted only when its URL's hostname is the tile server's, and a hosted tile URL is always built on the configured tile server origin - Credit Haji Pei - BTY-2026-12-25-Lookalike-Basemap-Address-Receives-Login-Token
- :bug: Desktop: Logging out after an SSO login did not end the Identity Provider session, which stayed open in the system browser. The desktop app now opens the logout page in the system browser, as the mobile app does - Credit Fisher - BTY-2026-12-25-Desktop-Logout-Leaves-Single-Sign-On-Session
- :bug: `DELETE /api/connection/:connectionid/layer/:layerid/incoming` did not clear a seconds-level schedule, so the Layer kept being invoked until it was deleted or the service restarted - #2217
- :rocket: The API no longer falls back to a built in `SigningSecret` & refuses to start without one, and `.env.example` no longer ships a placeholder value - `./cloudtak.sh install` & `start` generate one when it is missing or still the old placeholder. A Docker Compose install that was still using the placeholder is signed out & its API tokens stop working once it is replaced. Local development needs `SigningSecret` set in `api/.env` - Credit @Pig-Tail - BTY-2026-08-16-Docker-Compose-Test-Mode-Default-Secret
- :bug: A Connection token could not update or delete a Timeline entry it had written on a Core Entity created by another Connection or a user. Timeline entries now record the Connection that wrote them, and a token may change the entries written by its Connection
- :bug: A read-only Channel member watching a Video Lease with an HLS source had WebRTC tried before HLS
- :rocket: The 24 hour & permanent Video Lease limits are applied in one place for the User & Connection lease routes
- :rocket: Tile Server: upstream tiles are checked once, as the connection is made, instead of also resolving the hostname ahead of each request
- :rocket: Import Worker: hardened the processing of uploaded files against a tool reaching the worker's secrets. GDAL, Tippecanoe & PMTiles are started with only the environment variables they need to find their binaries, libraries & data files; each worker thread is given a user-scoped token that expires instead of `SigningSecret`, which is dropped from the environment once the pool has it; and the conversion tools run as an unprivileged user in the Docker image, which can be changed with `CHILD_RUN_AS` - Credit @JuanAlfonsus, xbyteid & @beartester34 - BTY-2026-12-26-Import-Worker-Secret-Through-Raster-Sidecar
- :bug: A WebRTC stream in the video player showed a play button over the playing video and no controls (pause, mute, fullscreen) - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2218
- :rocket: Settings > Sessions shows what a login session was made with (Android app, iOS app, Web browser or Script) instead of the parsed browser, worked out from the stored user agent, and shows the date before the first address of the forwarded chain so a long address cannot push it out of the row

### v14.21.13 - 2026-12-25

- :bug: With an external User Provider configured, a Passkey login and `POST /api/login/refresh` issued a session with the role stored at the last password or SSO login, so a removed System Administrator role was kept for as long as the session was refreshed or a Passkey was used. Both now read the current role from the User Provider - BTY-2026-12-25-Removed-Admin-Role-Survives-Passkey-And-Refresh
- :bug: A Plugin loaded on a device kept running after the device was wiped for a different user, until the app was next restarted. Wiping the device now unloads every loaded Plugin, and the app reloads after `Not Me` or once a different user signs in - Credit Jodi Patricia - BTY-2026-12-25-Plugin-Keeps-Running-After-User-Switch
- :arrow_up: Update `@tak-ps/node-tak` to v12.48.1, which encodes every identifier placed in the path of a TAK Server request as a single segment and refuses `.`, `..` & empty values - BTY-2026-12-25-Unencoded-Values-In-Request-Paths
- :bug: `PUT /api/ldap/user/:email` placed the `email` parameter into the path of its request to the external User Provider without encoding it, so a logged in user could use `..\` or `../` to have the API request a different path of the Provider with its own credentials, and read the reply out of the error returned. Every value placed in the path of a request to the User Provider, the Media Server, the Hub or an ArcGIS Portal, and of the Import task's requests to the API, is now encoded as a single segment, and `.`, `..` & empty values are refused - Credit Mas Bolo - BTY-2026-12-25-Unencoded-Values-In-Request-Paths
- :rocket: `GET /api/marti/missions/:guid/log?format=csv` wrote Mission Log content to the CSV as written, so an entry starting with `=`, `+`, `-` or `@` was read as a formula by a spreadsheet. Such cells are now prefixed with `'` so they are shown as text - Credit Jodi Patricia - BTY-2026-12-25-Mission-Log-CSV-Formula-Cells
- :bug: `PATCH /api/server` on a server that has not been set up created the System Administrator when the request left out the Admin Certificate, and left the server open to another first setup. A server holding only half of the Admin Certificate & Key accepted changes without a login. First setup now requires the Admin Certificate & Key, half of a pair is refused, and a half configured server requires a System Administrator - Credit Jodi Patricia & @beartester34 - BTY-2026-12-25-First-Setup-Repeatable-Without-Admin-Certificate
- :bug: A CoT whose UID contains a space or a non-ASCII character was never delivered to Outgoing Layers, as SQS does not accept such a Message Group and the rejection was not read. Such groups are now replaced by a digest, and every message SQS rejects is logged - Credit Jodi Patricia - BTY-2026-12-25-Outgoing-Layer-Messages-Dropped-For-Some-UIDs

### v14.21.12 - 2026-12-25

- :bug: `GET /api/connection/:connectionid/data` & `GET /api/data` returned the `mission_token` of each Data Sync, the token CloudTAK holds for its TAK Server Mission, which the single Data Sync routes already left out. It is no longer returned - Credit @ferinode - BTY-2026-12-25-Data-Sync-List-Returns-Mission-Token
- :bug: `GET /api/video/lease` & `GET /api/video/lease/:lease` returned the `proxy` source of a Lease, which for a camera includes any username & password, to a user who can only receive from the Channel the Lease is shared with. Those users are now given the protocol of the source alone (`rtsp:`), as they already were not given the publish login - Credit @ferinode - BTY-2026-12-25-Shared-Lease-Camera-Address-Read-Only-Member
- :bug: A Video Lease `proxy` source with an uppercase protocol (`HTTP://`) or leading whitespace was accepted as written, which the Media Server does not read the same way - it is now refused - BTY-2026-12-25-Uppercase-Source-Scheme-Skips-HLS-Guard
- :bug: Moving a Basemap between Server & User scope with `PATCH /api/basemap/:basemapid` kept its sharing token, so a share link collected while the Basemap was Server scoped kept working after it was made private. A scope change now issues a new sharing token. The `/api/esri` helper routes no longer accept Basemap sharing tokens, or any resource token other than a Layer or Connection token - Credit William Kasadi - BTY-2026-12-24-Basemap-Sharing-Token-Exposed
- :rocket: Add `GET /api/video/proxy` so the Media Server can read the `media::proxy::allow` list and apply it when it connects to a Lease source - requires media-infra v9.19.0 - BTY-2026-12-23-Media-Server-Camera-Redirect-SSRF
- :bug: The ArcGIS Layer import checked the Layer URL once and then let `esri-dump` make its own requests, which followed a redirect to an internal address - a logged in user could have the API or the Tile Server request an internal service and read the Layer name out of a JSON reply. `esri-dump` now makes its requests through `@tak-ps/node-safeurl`, which checks every redirect and the address each connection is opened to - Credit Ahmad Taufiq Nashrulloh - BTY-2026-12-24-Esri-Import-Redirect-SSRF
- :bug: The Tile Server checked the address of a `zxy` or `hosted` Basemap tile and then made its own connection, which looked the hostname up a second time - a logged in user who controlled a domain could answer the two lookups differently and have the Tile Server request an internal service and return its reply (DNS rebinding). Tile requests are now made through the guarded agent of `@tak-ps/node-safeurl`, which checks the address each connection is opened to - Credit Ahmad Taufiq Nashrulloh & @beartester34 - BTY-2026-12-24-DNS-Rebinding-Tile-Server
- :bug: `PUT`, `PATCH` & `DELETE` on `/api/core/entity/:entity/timeline` let a Connection or Layer token with the `timeline` permissions change a Timeline entry written by a user or another Connection, on any Entity it could edit. A token can now only change entries written by a Layer of its own Connection, or any entry of an Entity its Connection created

### v14.21.11 - 2026-12-24

- :bug: The Tile Server read a hosted file directly from storage when a `hosted` Basemap pointing at it was used for a composite, hillshade or slope tile, without checking that the file could be opened by the requester - a logged in user who knew the owner & ID of another user's file could read its tiles. A file is now only read when the Basemap URL carries a token issued for that file - Credit Ahmad Taufiq Nashrulloh - BTY-2026-12-24-Hosted-Basemap-Ownership-Check
- :bug: A GeoChat announcing the deletion of a Chat Group was trusted by the sender UID it carried, allowing a TAK client using the UID of the owner to delete a Group owned by a CloudTAK user. A Group owned by a user of the server is now only deleted through `DELETE /api/chatroom/:chatroom` - Credit Ahmad Taufiq Nashrulloh - BTY-2026-12-24-GeoChat-Group-Delete-Sender-Not-Verified

### v14.21.10 - 2026-12-24

- :bug: `POST /api/connection/:connectionid/video/lease` allowed a Connection or Layer token to create a permanent Video Lease. Permanent Leases are now limited to System Admins, as they already were when editing a Lease - Credit @jodzskuy - BTY-2026-12-24-Connection-Token-Permanent-Video-Lease

### v14.21.9 - 2026-12-24

- :bug: `PATCH /api/marti/package/:uid` allowed any user sharing an active channel with a Data Package to change its keywords, channels & expiration. It is now limited to the submitter of the Data Package or a System Admin, as `DELETE` already was - #1576 - BTY-2026-12-24-Data-Package-Non-Owner-Metadata-Edit
- :bug: The attribution of a Basemap was written to the map as HTML - it is now reduced to text & `http(s)` links - Credit @Pig-Tail - BTY-2026-12-23-Basemap-Attribution-Stored-XSS
- :bug: `GET /api/core/entity/:entity/blob/:blob/raw` returned the `Content-Type` chosen by the uploader, allowing an uploaded file to be loaded as a same-origin script. Anything other than a PNG, JPEG, WebP or GIF image is now returned as `application/octet-stream` - Credit @Pig-Tail - BTY-2026-12-23-Basemap-Attribution-Stored-XSS

### v14.21.8 - 2026-12-24

- :bug: Data Package uploads, and the attachments added when a Data Package or Mission Package is built, were read into memory in full - a logged in user could exhaust the memory of the API with a large file. They are now streamed to disk or directly from storage - Credit @ferinode - BTY-2026-12-23-Upload-Size-Limits
- :bug: The TAK XML upload of `PUT /api/basemap` had no size limit - it is now limited to 1MB
- :rocket: A multipart upload larger than its size limit now returns a `413` instead of a truncated file - Plugin Bundle uploads over the limit return `413` where they returned `400`

### v14.21.7 - 2026-12-24

- :bug: The passwords of a secure Video Lease were 6 characters from `Math.random()` - short enough to guess against the unauthenticated `POST /api/video/auth` for anyone knowing the path & ID of the Lease. They are now 24 characters from a cryptographic source. The credentials of existing Leases are unchanged until rotated - Credit leviabdul03 - BTY-2026-12-23-Secure-Lease-Weak-Credentials

### v14.21.6 - 2026-12-24

- :bug: `GET /api/video/active` returned the `proxy` source of a Video Lease to any logged in user holding its read URL - for a camera source this is the camera address, including any username & password in it, and the user did not have to own the Lease or be a member of its channel. The source is no longer returned, `metadata.proxy` is replaced by `metadata.source_hls`, which the player uses to pick its default protocol - Credit @beartester34 - BTY-2026-12-22-View-Only-Video-Link-Camera-Credentials
- :bug: Remove Board placements of Events that are not shared with the channel of the Board

### v14.21.5 - 2026-12-24

- :bug: The PMTiles task log recorded the full request URL, including the `token` query parameter of tile requests. The value of `token` is no longer written to the log - Credit @takwerx-agent - BTY-2026-11-29-Request-Log-Login-Tokens

### v14.21.4 - 2026-12-24

- :rocket: Index Board placements by Event - updating an Event looks up the Boards it sits on, which scanned the table
- :bug: The API request log and the nginx access log recorded the full request URL, including the `token` query parameter used by the WebSocket, download links & tiles - anyone able to read the container log could reuse a login token until it expired. The value of `token` is no longer written to either log - Credit @takwerx-agent - BTY-2026-11-29-Request-Log-Login-Tokens

### v14.21.3 - 2026-12-24

- :bug: Layer Filter, Style & Mapping queries were evaluated with no limit - an Agency Admin, or a Connection or Layer token for a Connection with an Outgoing Layer, could save a filter that never finishes or a slow regular expression and stop the service evaluating it for every user. Queries are now limited to 100ms, a bounded recursion depth & sequence length, and their regular expressions are matched in linear time. A filter that exceeds a limit is suspended and its features withheld until restart. Regular expressions using lookarounds or backreferences are no longer supported and are rejected on save - Credit @beartester34 - BTY-2026-12-24-Layer-Filter-Query-Hub-Freeze
- :bug: The Mission Log delete and Mission Layer rename routes passed the log ID & layer UID to the TAK Server without encoding them - a Layer token limited to `mission-log:delete` or `mission-layer:update` could use an ID containing `../` to have its Connection send a `DELETE` or `PUT` to another TAK Server mission endpoint, skipping the permission check for that action. Update `@tak-ps/node-tak` to `12.45.0`, which encodes both - Credit @beartester34 - BTY-2026-12-24-Layer-Token-Mission-Path-Traversal
- :bug: The internal address check resolved a hostname once to check it, and the request then resolved it again - a logged in user in control of a hostname that answers with a public address and then a private one (DNS rebinding) could have the server request an internal address through the Image Proxy and the Basemap, ArcGIS, TileJSON & Integration requests. The check is now made against the address each connection is opened to, and the Image Proxy fetches through `@tak-ps/node-safeurl` - Credit @ferinode - BTY-2026-12-24-DNS-Rebinding-Address-Check-Bypass
- :arrow_up: Update `@tak-ps/node-safeurl` to `1.11.0`
- :bug: A WebSocket opened with a Profile or Connection API Token stayed open after the token was deleted or its user was disabled - deleting a token now closes the WebSockets it opened, and disabling a user closes every WebSocket they hold - Credit @beartester34 - BTY-2026-12-23-Live-Connection-Survives-Token-Revocation
- :bug: When an Import was marked as successful, each resulting file was added to the map of the file's owner without checking that the owner created the Import - a user could have a file that another user had shared with them added to that user's map as an Overlay. Overlays are now only created for files owned by the user that created the Import - Credit @beartester34 - BTY-2026-12-23-Import-Result-Foreign-File-Overlay
- :bug: Docker Compose installs run with `StackName=test`, which the API also used to skip its internal address checks for the test suite - a logged in user could have the server request internal addresses through the Basemap import, a Basemap `tilejson` URL, MapServer type detection or a Video Lease `proxy` source. The checks no longer depend on `StackName` and are only disabled by the test harness itself. AWS installs were not affected - Credit @beartester34 - BTY-2026-12-23-Docker-Compose-Test-Mode-SSRF
- :bug: The Basemap feature query (lasso) on a FeatureServer or vector MapServer Basemap did not apply the internal address check used by the rest of the Basemap API - it now applies the same check & response size limit, and a FeatureServer or MapServer URL can no longer contain a query string or fragment - Credit @manus-pi & @beartester34 - BTY-2026-12-23-Basemap-Feature-Query-SSRF
- :bug: The Tile Server's `/tiles/public` routes accepted any token signed by the server, including the short lived state token given to an anonymous visitor when an SSO login begins - they now require a user login token
- :bug: The token in a hosted file's tile URL opened every hosted file of the user it was issued to - it now only opens the file it was issued for
- :bug: `PATCH /api/marti/package/:uid` with an empty `channels` list republished the Data Package to every Channel of the server certificate - at least one Channel is now required
- :bug: `GET /api/video/lease` & `GET /api/video/lease/:lease` returned the publish credentials of a shared secure Lease to users who can only receive from its Channel - they are now only returned to the Lease owner, users who can send to the Channel & System Admins
- :bug: Attaching a Form to a Board Column or detaching it only took read access to the Board's Channel - it now takes write access, as every other Board change does
- :bug: Removing a Channel from a Core Event left the Event on the Boards of that Channel, where its members could still read it - the Event is now removed from those Boards - Credit @beartester34 - BTY-2026-12-22-Unshared-Event-Still-Readable
- :bug: `PUT /api/core/entity/:entity/timeline` let a user overwrite a Timeline entry written by someone else, and become its author, by reusing its `external_id` - a user can now only update entries they wrote, as with `PATCH` & `DELETE`
- :bug: A Profile API Token could create more API Tokens & register a Passkey, so deleting a leaked token did not end its access - both now require a login
- :bug: The Mission Log delete & Mission Layer rename routes passed their log ID & layer UID to TAK Server unencoded, which let a Layer token reach other Mission endpoints - both are now limited to identifier characters

### v14.21.2 - 2026-12-23

- :bug: An initial Server configuration request that was still waiting on the TAK Server when another request finished configuration could complete and create a System Admin - it is now refused once the Server is configured - Credit @beartester34 - BTY-2026-12-23-Stale-Task-Server-Setup-Takeover

### v14.21.1 - 2026-12-23

- :bug: An API task started before the Server was configured accepted the initial Server configuration without a login and created a System Admin - `GET` & `PATCH /api/server` now reload the Server from the database while a task holds an unconfigured record - Credit @beartester34 - BTY-2026-12-23-Stale-Task-Server-Setup-Takeover
- :bug: An Agency Admin could read, edit, take ownership of or delete the private Basemap of any user - a private Basemap is now limited to its owner and System Admins, including its tiles and adding it to a Data Package - Credit @beartester34
- :bug: An Agency Admin could read or delete the private Iconset of any user - a private Iconset is now limited to its owner and System Admins - Credit @beartester34
- :bug: An Overlay could be added for the private Basemap of another user, returning its name, style & attribution - an Overlay can now only use a Basemap its user can read, and existing Overlays that do not are removed - Credit @beartester34 & @Pig-Tail - BTY-2026-12-22-Overlay-Private-Basemap-Disclosure
- :bug: An Iconset created by an Agency Admin without naming who it was for was saved for the whole server - an Iconset or Basemap created by anyone other than a System Admin is now always owned by that user - Credit @beartester34 - BTY-2026-12-22-Agency-Admin-Server-Wide-Iconset
- :bug: The Video Lease list returned Leases assigned to a Channel that were not shared, including their stream credentials - the list now only returns Leases of other users when they are shared with a Channel the user is a member of - Credit @beartester34
- :bug: Editing a Video Lease accepted a `proxy` source that resolves to an internal address - creating & editing a Lease now apply the same check before the source is saved or sent to the Media Server - Credit @beartester34 - BTY-2026-12-23-Video-Lease-Edit-SSRF
- :bug: Sign in with SSO & Renew with SSO show a "Redirecting to SSO..." spinner while the browser waits for the Identity Provider - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2199

### v14.21.0 - 2026-12-23

- :bug: A read-only member of a Channel could change its Event Boards, share Events & Devices with it and edit Events shared with it - changing these now requires being able to send to the Channel - Credit @beartester34
- :bug: Core Forms, Profile Files, Video Leases and Data Package updates accepted any Channel - a Channel can now only be assigned by a member that can send to it - Credit @beartester34 - BTY-2026-12-22-Share-Into-Non-Member-Channel
- :bug: A shared Video Lease can only be changed by members that can send to its Channel
- :bug: Connections can only share Events & Devices with Channels they can send to, including Layer Mapping and submitted Channels
- :bug: A write-only member of a Channel no longer sees the Boards, Events, Devices, Forms and files shared with it
- :rocket: The hub keeps every Channel of a pooled connection, active or not, with `READ`, `WRITE` or `BOTH` access - the hub route is now `/connection/channel`
- :white_check_mark: Tests for read-only, write-only and read-write Channel members

### v14.20.4 - 2026-12-23

- :bug: Every GDAL call on an uploaded file names its input format - Credit @beartester34 - BTY-2026-12-23-GDAL-VRT-File-Read
- :bug: The VRT, network and database drivers are skipped and GDAL URL loading is turned off for every command the worker runs - Credit @beartester34 - BTY-2026-12-23-GDAL-VRT-File-Read
- :bug: KML ground overlay images must sit inside the extracted folder and be PNG, JPEG, GTiff, GIF, BMP or WEBP - Credit @beartester34 - BTY-2026-12-23-GDAL-VRT-File-Read

### v14.20.3 - 2026-12-23

- :bug: A file upload that is cut off before its closing boundary could stop the API - every multipart upload route now reads the request through a shared handler that returns a `400` to the sender - Credit @beartester34
- :bug: Uploading an Attachment with a file name over 255 bytes could stop the API - the temporary file no longer uses the name provided by the client and is removed after every upload - Credit @beartester34

### v14.20.2 - 2026-12-22

- :bug: The image proxy endpoint could be used to craft an HTML response that would be executed by the browser - `POST /api/proxy` now refuses any request with a `Content-Type` not strictly of a supported image type - Credit @beartester34

### v14.20.1 - 2026-12-22

- :bug: A malformed WebSocket frame closes only the socket that sent it and no longer stops the API - https://github.com/dfpc-coe/CloudTAK/security/advisories/GHSA-4hvp-f69q-5w75 - Credit @beartester34 - BTY-2026-12-22-WebSocket-Malformed-Frame-Crash
- :bug: Core Form schemas can no longer crash or stall the API - `$async` schemas are refused and `pattern` keywords are evaluated in linear time with RE2, which does not support lookaround or backreferences - https://github.com/dfpc-coe/CloudTAK/security/advisories/GHSA-rw85-962x-wqc2 - Credit @beartester34 - BTY-2026-12-22-Form-Schema-Async-Crash
- :bug: Sharing a Data Package uses only the file name of each Asset & attachment, so a name containing a path can no longer place the file outside the package - Credit @beartester34 - BTY-2026-12-22-Data-Package-File-Name-Path-Traversal
- :arrow_up: Update `@tak-ps/node-cot@14.66.2` in the API, web app & Events task - Data Packages whose ZIP entries, Manifest or file names point outside of the package are refused, so an uploaded or imported package can no longer read or write files elsewhere on the server - Credit @tonghuaroot & @beartester34
- :arrow_up: Update the Events, PMTiles & Retention tasks to `oxlint@1.99` & `oxlint-tsgolint@7.1`, adding `gcompat` to the Alpine images for the type-aware linter
- :arrow_up: Generate the Plugin API docs with `typedoc-ts7`

### v14.20.0 - 2026-12-22

- :tada: Sign in with an OIDC Identity Provider (SSO) - the Authorization Code flow is implemented behind the existing `oidc::*` settings, where the `Sign in with SSO` button previously returned a 404 - https://github.com/dfpc-coe/CloudTAK/issues/661
- :tada: An SSO login enrolls the user's TAK certificate with their Identity Provider access token, so SSO users need no TAK Server password - the TAK Server must be configured to trust the Identity Provider
- :tada: SSO in the mobile app through the system browser, returning to the app by the `io.cloudtak.app://` URL scheme - requires the v14.20.0 native build, older builds continue to offer password login only
- :tada: Users who signed in with SSO renew an expiring or revoked TAK certificate by signing in to the Identity Provider again instead of entering a password
- :tada: Logout ends the Identity Provider session when the provider advertises an end session endpoint
- :tada: Add `EnableOIDC` parameter (default `false`) which configures OIDC SSO on every start from the `cloudtak-oidc` secret of the `tak-authentik` stack
- :rocket: Users are linked to their Identity Provider subject on their first SSO login and are matched by it from then on, so a changed email address no longer creates a second user - adds the `profile.oidc_sub` column
- :rocket: Administrators can unlink the SSO identity of a user from the Admin User page, for a user that was recreated at the Identity Provider
- :rocket: When SSO is enforced, System Administrators can still sign in with a username & password at `/login?local=true` - previously password login was disabled for everyone
- :rocket: The SSO login never puts the session in a URL - the browser is returned with a one-time code that only the device that began the login can exchange
- :white_check_mark: Add tests for the OIDC login, callback & exchange routes

### v14.19.2 - 2026-12-21

- :bug: Fix a bug where untyped polygon/linestrings in the ETL system would be assigned an `a-f-G` type
- :bug: Switch COTAK logo to CloudTAK logo in Tauri App Build

### v14.19.1 - 2026-12-21

- :rocket: Store icons & sprites as bytes instead of Blobs in the browser database - WebKit slows every overwrite & delete in a database that contains Blobs, so saving features on iOS is significantly faster - https://github.com/dfpc-coe/CloudTAK/pull/2190
- :rocket: Convert icons already stored as Blobs in the background after the icons are loaded
- :bug: Opening the Features menu after the app sat idle no longer locks the map for several seconds - MilSym, SVG iconset & fallback icons are added to the map as ImageData, avoiding a synchronous GPU readback

### v14.19.0 - 2026-12-20

- :tada: Markers with an altitude are drawn at their height above the 3D terrain, with a line down to a marker on the ground below them - https://github.com/dfpc-coe/CloudTAK/pull/1704
- :rocket: The radial menu opens on a marker at its drawn height instead of on the ground beneath it
- :bug: The radial menu no longer opens at the clicked point and then jumps to the marker
- :bug: Markers no longer disappear between zoom 9 and 11 when 3D terrain is on - a MapLibre 6.23.0 regression, fixed in the `@tak-ps/maplibre-gl` fork until it lands upstream
- :arrow_up: Update `@tak-ps/xml-js@3` in the events task - a truncated KML or GPX file now fails the import instead of importing the part that parsed
- :arrow_up: Update `@tak-ps/serverless-http@4` in the PMTiles task

### v14.18.1 - 2026-12-20

- :rocket: Add cache/freshness values for all base interfaces which can short circuit a network call - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2179
- :rocket: Use the Browser Lock (I just learned about this!) to lock calls to sprites to avoid duplicates - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2180
- :arrow_up: Update to additional Cap9 dependencies
- :rocket: Add Fog support in MapLibre
- :bug: A Data Sync opened from its stored copy is refreshed from TAK Server in the background and `Subscription.fetch()` stores what it fetched, so fields added since the copy was saved (ie: `defaultRole`) no longer stay empty - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2011

### v14.18.0 - 2026-12-18

- :bug: ATAK no longer warns that CloudTAK users run "an older version of the TAK platform" when their role is changed - ATAK decides this from the `takv` platform string, so CloudTAK announces `ATAK-CloudTAK`, and the `t-x-m-r` message TAK Server sends when an owner changes your role refreshes the role of the Data Sync - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2006
- :tada: Add CoreBlobs - files & pictures associated with a CoreEvent or CoreDevice, stored on S3 - via `/api/core/entity/:entity/blob`
- :tada: Add Files tab to the CoreEvent & CoreDevice sidebars
- :rocket: Add `blob` retention task to remove files left behind by deleted CoreEvents & CoreDevices
- :tada: Prompt signed in users to renew an expiring, expired or revoked TAK certificate from a modal without leaving the map
- :tada: Add `GET /api/login/certificate` & `POST /api/login/certificate` to check & renew the TAK certificate of the current login session
- :rocket: Move the login form into a standalone `LoginBox` component shared by the login page & the certificate renewal modal
- :rocket: Match the login box & startup loading screen to the surface of the map loading modal & menu sidebars
- :bug: Reconnect every open client of a user after their certificate is regenerated
- :rocket: Show the active streaming protocol, WebRTC or HLS, as a badge on the video player
- :rocket: Redesign the radial menu to match the sidebar theme with labeled actions, keyboard navigation & a Transform submenu (previously Geometry) that opens as an outer arc, or replaces the ring on mobile
- :rocket: Keep the radial menu on screen when opened near the edge of the map
- :rocket: Match the width of the multiple feature select menu to the radial menu
- :bug: Limit the height of the multiple feature select menu & scroll additional features to prevent it running off the screen
- :bug: Fix scrolling changing the selected radial menu action
- :bug: Fix radial menu closing when right-clicking a new location while it is already open

### v14.17.4 - 2026-12-16

- :bug: Ensure applied iconset is displayed in CoreEvent sidebar

### v14.17.3 - 2026-12-15

- :bug: Fix overlay re-ordering failing on databases where `profile_overlays.id` is a `bigint`

### v14.17.2 - 2026-12-14

- :bug: Fix package-lock sync issue

### v14.17.1 - 2026-12-14

- :rocket: Add Preliminary support for signed OSX binaries for submission to App Store Connect

### v14.17.0 - 2026-12-12

- :rocket: Return the Profile `uuid` from the `/api/profile` & `/api/user` routes
- :rocket: Right align the Certificate & Channels badges in the Admin User view
- :white_check_mark: Assert the Profile `uuid` in the Profile & User API tests
- :rocket: Allow editing layer permissions separately from a version bump - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2150
- :tada: Add Agency provisioning to SCIM - the members of a Group named `<prefix><Agency ID>` become the members of that Agency, stored in the new `profile_agency` table. Agency Admin access is not changed. Off by default, the prefix defaults to `agency_`
- :tada: Add TAK Server Group provisioning to SCIM - a Group named `<prefix><TAK Server Group>` is stored with its members in the new `scim_group` & `scim_group_member` tables and addressed by a stable ID, a `_READ` or `_WRITE` suffix limits it to that direction. Off by default, the prefix defaults to `tak_`
- :tada: `UI` Add Agency & TAK Server Group provisioning to the SCIM Admin Config, a change that replaces the stored Groups has to be confirmed with a second save
- :rocket: Replace the `channel` table with `scim_group` - every 5 minutes it mirrors the TAK Server Groups, or while TAK Server Group provisioning is enabled, sets the bitpos, type & description the TAK Server reports on the provisioned Groups of the same name
- :rocket: Groups mirrored from the TAK Server and Groups of the Identity Provider are never mixed - enabling or disabling TAK Server Group provisioning, or changing its prefix, removes the Groups of the other and syncs immediately
- :rocket: SCIM Group names, prefixes & the `_READ`/`_WRITE` suffix are case sensitive, matching the TAK Server - member usernames remain case insensitive
- :rocket: Creating a SCIM Group that already exists returns the existing Group instead of a `409`, concurrent creates of the same Group return a single Group
- :rocket: `scim::agency::prefix` & `scim::group::prefix` can no longer be saved empty

### v14.16.0 - 2026-12-11

> [!WARNING]
> Usernames are case insensitive as of this release. The database migration lowercases every username and merges
> accounts that differed only by case - this cannot be undone, back up your database before updating.
>
> After updating, run the one-off script in `migrations/v14.16.0/` to move user uploads in S3 to their lowercase
> `profile/<username>/` prefix - until it has run, users whose username contained a capital letter cannot open their files.
>
> Users whose username contained a capital letter are given a new TAK UID (`ANDROID-CloudTAK-<username>`).

- :rocket: Usernames are case insensitive - logins, the `/api/user/:username` routes & SCIM resolve any casing to a single lowercase account
- :rocket: Profiles have a stable `uuid` and store the SCIM `externalId` of the Identity Provider that provisioned them, `externalId eq` filters match on it
- :bug: Data Package ownership is compared case insensitively against the TAK Server submitter
- :bug: Only run `patch-package` on install inside the CloudTAK repo - Plugins that depend on `@tak-ps/cloudtak` failed to `npm ci` with `patch-package: not found`
- :bug: Fix CSV escaping issues when importing environment data into a layer
- :rocket: Remove the legacy `std()` API handler and fully migrate to the strongly typed `server()` calls
- :rocket: Return human readable network errors instead of parse errors when there is a network call failure that is displayed to the user

### v14.15.1 - 2026-12-11

- :tada: Each Form Response has its own shareable URL, `/forms/:form/responses/:response`, with a Copy Link button
- :tada: Layer Environment inputs hinted with `'@widget': 'icon'` are edited with the Icon picker, including inside table rows

### v14.15.0 - 2026-12-10

- :tada: Installed Plugins are checked against the server on start & each time the app returns to the foreground - a Plugin the server has removed or disabled is unloaded and an updated bundle is downloaded to run on the next start
- :tada: The Plugins settings menu shows a `Restart to update` button when a new version of a running Plugin has been downloaded, or `Update unavailable` when the new version requires a different CloudTAK version
- :rocket: Installed Plugins are recorded in the local database with bundles stored by hash - existing installs are migrated automatically
- :rocket: Loading installed Plugins no longer blocks app start
- :rocket: Clearing local app data now also removes downloaded Plugin bundles
- :rocket: Remove `api_version` from the Plugin manifest, the `plugin` table & the `/api/plugin` responses - compatibility is declared by the `cloudtak` semver range alone
- :tada: The Forms page now has shareable URLs: `/forms`, `/forms/new`, `/forms/:form/responses` & `/forms/:form/edit`
- :bug: Keep the main menu clear of the bottom map inset & the right safe area
- :bug: Read the previous route from `window.history.state` for back button handling
- :arrow_up: Update Core & Cloud dependencies

### v14.14.0 - 2026-12-09

- :rocket: A CoT delivered to many connected users is parsed, converted to GeoJSON & serialized once by the stateful task instead of once per user
- :rocket: The stateful task logs a once-a-minute `stats` line: connections, WebSocket clients, CoTs received, parse cache hit rate & event loop delay
- :bug: Probe the TAK server with the admin cert (which should always return) to see if the certificate is invalid or if the TAK server is down
- :tada: Selecting a Form on the Forms page now lists its Responses, with the ability to view, edit & delete them
- :tada: Add a `Fill In` button to each Form on the Forms page & a `New Response` button to the Response list to submit a Response without an associated Event
- :rocket: Use the `TablerTableHeader` & `TablerTableFooter` components from `@tak-ps/vue-tabler` in place of local copies
- :rocket: Make the `POST /api/proxy` response size limit and timeout configurable via `proxy::max_response_bytes` & `proxy::timeout_ms`, editable from the Plugin Proxy admin config
- :rocket: `proxy::whitelist` entries are now objects (`{ origin, max_response_bytes?, timeout_ms? }`) that can override either limit per origin - existing whitelists are migrated automatically. Clients that set `proxy::whitelist` via `/api/config` must now send objects instead of strings
- :rocket: `POST /api/proxy` now returns a `504` when the upstream does not respond within the configured timeout
- :rocket: Redesign the Admin config pages with a consistent card layout

### v14.13.1 - 2026-12-08

- :bug: Allow Octet-Stream tiles in PMTiles Task

### v14.13.0 - 2026-12-08

- :tada: Introduce Core Event retention policy - closed Events are removed a configurable number of days after they end, open Events are never removed
- :tada: Introduce StyleJSON import - Closes https://github.com/dfpc-coe/CloudTAK/issues/676
- :tada: Automatically add Cloud Optimized imported files to the map as Overlays - Closes https://github.com/dfpc-coe/CloudTAK/issues/581
- :rocket: Introduce `<sensor>` support when the user is livestreaming and device hardware allows it
- :bug: Single Service Worker Version Check - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1670
- :bug: Fix bug in vue-tabler that would result in menu icons not being clickable in the PWA
- :bug: Ensure `missionpackage` keyword is retained when changing keywords

### v14.12.1 - 2026-12-08

- :bug: Keyboard would occasionally cover content after Cap9 upgrade

### v14.12.0 - 2026-12-07

- :tada: Send a push notification to a user's mobile devices when they receive a Chat message, unless they have muted the Chatroom
- :rocket: Push notification devices are now registered on the Login Session via `PATCH /api/user/:username/session/:session` and are removed when the session ends
- :rocket: `GET /api/user/:username/session` now returns `push` to indicate which sessions receive push notifications
- :rocket: `push` is no longer a Paging Source type on `/api/profile/paging` - existing push registrations are removed by a migration and devices re-register on next launch
- :white_check_mark: Add tests for Chat push notifications and Login Session device registration

### v14.11.5 - 2026-12-07

- :bug: The introduction of tile cache controls resulted in an unreliable refresh policy - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1624

### v14.11.4 - 2026-12-07

- :rocket: Create Android Notification Channels on launch

### v14.11.3 - 2026-12-07

- :rocket: Pin XCode build to 27

### v14.11.2 - 2026-12-07

- :rocket: Add Notes to CapGo build output

### v14.11.1 - 2026-12-07

- :rocket: Update CapGo Builder to use AWS stored app secrets

### v14.11.0 - 2026-12-07

- :tada: Implement a Share To target when sharing files on mobile
- :rocket: Add support for SVG Iconset Imports
- :rocket: Use the Icon name as the default callsign instead of "New Feature" if a point is being dropped w/ an icon
- :tada: Desktop: Add `File → Location Source…` to choose between System Location, Automatic, or a specific USB/Bluetooth NMEA GPS receiver, with live fix status
- :tada: Desktop: Feed `navigator.geolocation` from a serial NMEA GPS receiver, falling back to System Location when the receiver is silent for 15 seconds
- :tada: Desktop: Support the Garmin GPS 18x USB, including a udev rule in the `.deb` so it can be opened without the `dialout` group
- :tada: Desktop: Open app pages (Video Wall, admin, forms) in a second desktop window; external links open in the system browser
- :tada: Desktop: Honour the Display → Wake Lock setting with an OS display lock
- :rocket: Desktop: Show the reason in the Location Source dialog when a GPS receiver cannot be opened
- :rocket: Desktop: Track zoom level per window
- :pencil2: Rewrite the `app/` README

### v14.10.0 - 2026-12-05

- :rocket: Add Point Snapping Support
- :rocket: Add Undo/Repo Support
- :bug: Fix bug where radial menu would open after dropping a point if a clickable overlay was present

### v14.9.0 - 2026-12-04

- :arrow_up: Update to Capacitor 9 - mobile builds now require iOS 16+ & Android 8.0+ (API 26), and target Android 17 (API 37)

### v14.8.2 - 2026-12-04

- :rocket: introduce true north angle to destination when navigating as the crow flies
- :rocket: Add NavTo buttons on CoreEvent & CoreDevice
- :rocket: Support GPX import in events processor

### v14.8.1 - 2026-12-04

- :bug: Stack updates no longer reset the API & Events services to their starting task count: `DesiredCount` is left to autoscaling and `ApiDesiredCount` is the autoscaling minimum
- :rocket: API ELB health check tolerates a busy task: 10s timeout, 5 consecutive failures before a task is replaced

### v14.8.0 - 2026-12-04

- :tada: Importing an ArcGIS FeatureServer or MapServer layer as a basemap returns the images its style draws with as an Iconset, and the style's `icon-image` & `fill-pattern` reference them as `<iconset uid>:<icon name>`
- :tada: `POST /api/basemap` accepts an Iconset with its Icons in `iconset` and creates it alongside a Vector basemap, removing it again if the basemap cannot be created
- :tada: The basemap editor previews the icons that will be imported with a basemap
- :tada: The feature view shows the Overlay or Basemap a feature was rendered from and links to it
- :rocket: `/menu/overlays?overlay=<id>` opens the Overlays menu with that overlay expanded
- :rocket: Icons shown in the UI are outlined so that white or black icons stay visible in both the light & dark themes
- :rocket: Responses from external services (ArcGIS, TileJSON, Integration READMEs) are size limited and are fetched through `@tak-ps/node-safeurl`
- :rocket: The ArcGIS token is only sent to image URLs on the same origin as the service
- :rocket: API limits are collected in `api/stateless/lib/constants.ts`, renamed from `limits.ts`
- :rocket: GeoPDF imports render the page once at a DPI matched to a web mercator zoom level and store tiles as WebP
- :white_check_mark: Add tests for ESRI Iconset generation, basemap Iconset creation and ESRI auth header scoping
- :arrow_up: Update `@tak-ps/node-safeurl` to `1.10.0`

### v14.7.0 - 2026-12-03

- :arrow_up: Update MediaMTX to latest version
- :rocket: Add `cloudtak` SemVer field to allow plugins to specify their required CloudTAK Client UI version
- :rocket: Per Plugin server side settings storage, exposed to bundles as `api.settings` - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2096
- :rocket: Share `maplibre-gl` with runtime plugin bundles so they can register custom protocols - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2084

### v14.6.1 - 2026-12-01

- :bug: remove video element after stream ends - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2098
- :rocket: Better video resume if the app is backgrounded and restored
- :rocket: Use status bar css variable to pad modals - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2095
- :arrow_up: Update NodeTAK to write fully formed video config to the legacy API - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1347 Closes: github.com/dfpc-coe/CloudTAK/issues/373

### v14.6.0 - 2026-11-30

- :tada: Support child/parent relationships on profile overlays in the API & Database
- :tada: Allow a user to create a personal live stream to quickly get a video feed populating on the map from an EUD
- :rocket: Tweak Fav/Star UX for icon selection - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2092
- :tada: A live stream is attached to the user's own position report, so anyone who can see the user on the map can open their camera, and is withdrawn when the stream stops
- :tada: A red `LIVE` map control is shown for as long as the device is streaming and returns to the stream menu
- :rocket: `POST /api/video/lease` returns the stream & read credentials issued for a `secure` lease instead of the lease as it was before they were generated
- :rocket: Live stream failures report why the media server could not be reached, refused the stream or timed out instead of a generic connection error
- :rocket: The iOS & Android apps request microphone access for live stream audio
- :rocket: The icon picker marks favorite icons with a star in place of a per-icon toggle button
- :rocket: The Events task uses Node's built in `fs.glob` & `fs.rm` in place of `glob` & `rimraf`, and the Retention task is built with `tsc` in place of `tsup`
- :arrow_up: Update `@openaddresses/batch-schema` to `10.32.0`

### v14.5.2 - 2026-11-30

- :rocket: If the user is in sticky mode, IE location following, when the user leaves the app, jump back to an updated user location when the user returns. If the user is not in sticky mode, IE they panned to a custom location, jump back to the custom location when the user returns.

### v14.5.1 - 2026-11-29

- :tada: Add a `controls` Plugin API for adding buttons, in shared or separate groups, to the map control column - CloudTAK's own controls now use it

### v14.5.0 - 2026-11-29

- :rocket: Expand the Menu API to allow all options that native menu options use
- :tada: Add support for automatically converting ESRI Style documents to MapLibre Styles

### v14.4.2 - 2026-11-27

- :rocket: Don't default to compass on when the app first launches
- :rocket: Allow shared files to access iconsets associated with them automatically

### v14.4.1 - 2026-11-27

- :bug: Logging out always returns to the login page: the device wipe now runs once, behind a `Signing out…` screen, instead of racing a second wipe triggered by the server's session revocation and stranding the user on an unauthenticated map - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2064 Closes: https://github.com/dfpc-coe/CloudTAK/issues/1970 Closes: https://github.com/dfpc-coe/CloudTAK/issues/1889 Closes: https://github.com/dfpc-coe/CloudTAK/issues/1774
- :bug: An expired or revoked session no longer shows `Maximum call stack size exceeded` on the login page: the Atlas worker handle is kept out of reactive state so tearing down the map cannot recurse - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2014 Closes: https://github.com/dfpc-coe/CloudTAK/issues/1649

### v14.4.0 - 2026-11-26

- :tada: Only one session of a user broadcasts their location - the server picks the browser, iOS or Android session with the best position, so the marker no longer jumps between devices. The GPS panel shows which device is sharing and offers `Take over` - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2051 Closes: https://github.com/dfpc-coe/CloudTAK/issues/1883
- :tada: A user's other sessions stay on the map as plain markers named after the device they are running on - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1775
- :tada: The map centres on the user's location on launch and on return to the foreground, then follows it while it stays near the centre of the view. Panning away releases the follow and the locate button restores it - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1434
- :rocket: The follow rotates the map to the device compass when one is available, and the rotation now glides between compass readings instead of stepping
- :rocket: A session without a GPS fix or manual location still registers with the TAK Server at `0,0`, but no longer overrides a position reported by another of the user's sessions
- :bug: Allow the public `login::*` config keys to be read without credentials so custom login page branding is applied again - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2063
- :bug: Numeric inputs for sensor range & azimuth, basemap update frequency and composite layer opacity no longer store an empty or non-numeric value
- :arrow_up: Update `@tak-ps/vue-tabler` to `6.0.0`

### v14.3.0 - 2026-11-26

- :tada: Introduce Tauri Beta which will replace the original CloudTAK-Native for desktop use
- :rocket: Add 3rd state to show that the app is connecting

### v14.2.0 - 2026-11-25

- :tada: Plugins can now be loaded at runtime, including on iOS & Android, instead of being compiled into the web build. Plugins are in beta and the plugin API may change between releases
- :tada: Add a `Plugins` page under `Settings` where a user chooses which enabled plugins to load. A loaded plugin is stored on the device after a confirmation prompt, is loaded again on every start, including offline, and is removed if an administrator disables or deletes it
- :tada: Administrators upload a plugin as a single `.tar.gz` containing `manifest.json` & `index.js` via `POST /api/plugin/bundle`, which creates the plugin named in the manifest or replaces its current version. The manifest carries the name, version, `sha256` of `index.js` and optional description, author, license, homepage & logo
- :rocket: `POST /api/plugin` and `POST /api/plugin/:plugin/bundle` are removed in favour of `POST /api/plugin/bundle`, and `PATCH /api/plugin/:plugin` now only enables or disables a plugin
- :rocket: Plugin names must now be unique - existing duplicates have their id appended by the migration
- :rocket: Allow `blob:` in the `script-src` Content Security Policy so stored plugin bundles can be imported
- :tada: Menus on mobile can be dragged down by their header to any height and dismissed with a swipe. A flick carries the menu to half height or back to full, the map behind a shortened menu stays interactive, and the menu fades out as it is swiped closed
- :arrow_up: Update `@tak-ps/vue-tabler` to `5.14.0` for swipeable modals

### v14.1.1 - 2026-11-24

- :rocket: Allow plugins to style breadcrumb history points
- :bug: Add `key` to LayerTaskUpdateModal to ensure mass updates succeed - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2068
- :bug: Ensure styles array is reset on any basemap change - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2066

### v14.1.0 - 2026-11-24

- :tada: Chatrooms are now stored by CloudTAK and shared by their members instead of mirrored per user from GeoChat - users of the same server message each other directly, everyone else is reached through GeoChat on the TAK Server - Ref: https://github.com/dfpc-coe/CloudTAK/issues/1147
- :tada: Create Groups, manage their members, mute Chatrooms, reply to, edit, delete, react to & search messages and page through history
- :rocket: Chat is sent over `POST /api/chatroom/:chatroom/message` and received as `chatroom:message` & `chatroom:message:update` WebSocket events - the `/api/chatroom` routes replace `/api/profile/chatroom`
- :rocket: The `/api/profile/chatroom` routes, 1:1 chat sent over the WebSocket and the `chat` & `chat:receipt` WebSocket events keep working for clients on the CloudTAK <= 14.0 UI - deprecated, to be removed in v15
- :bug: The sender of a GeoChat is resolved from its remarks source & event UID as ATAK does, a 1:1 chat addressed to its own sender (TAK Aware) is no longer filed as a group and group members are read from `chatgrp` when the hierarchy lists none
- :arrow_up: Update `@tak-ps/node-cot` to `14.61.0`

### v14.0.1 - 2026-11-23

- :bug: Fix issue where Data Sync add content would race the content itself, resulting in data sync content potentially being added to the personal feature store - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1813 Closes: https://github.com/dfpc-coe/CloudTAK/issues/1882
- :rocket: UI Improvements for point dropper - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2061
- :rocket: Allow PATCHing admin incoming/outgoing config - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2042

### v14.0.0 - 2026-11-22

> [!WARNING]
> This release requires ETLs to be on ETL-Base v11 or higher
> Minio Docker must be migrated to garage before upgrading to v14

- :rocket: **Breaking** Remove the `GET /api/search/reverse/:long/:lat` endpoint - use the per-type `GET /api/search/reverse/:long/:lat/<sun|magnetic|weather|reverse|elevation>` endpoints
- :rocket: **Breaking** Remove the `GET /api/fonts/:fontstack/:start-:end.pbf` glyph endpoint and the bundled API glyph files - the web app draws labels from bundled font files via the style `font-faces` property and no longer caches glyphs in the service worker
- :rocket: **Breaking** Remove the `GET /api/basemap/:basemapid/tiles` and `GET /api/basemap/:basemapid/tiles/:z/:x/:y` proxy routes along with the API side tile proxying code - basemap TileJSON and tiles are served by the PMTiles tile server at `/tiles/basemap/:basemapid/tiles[/:z/:x/:y]`, the web app resolves `/api/basemap/:id/tiles` overlay URLs against the tile server
- :rocket: **Breaking** Remove the deprecated `external_id` string from CoreEvent & CoreDevice requests & responses - send `external_id: { system, value }` and read `external_ids`; Layer Maps saved with the pre-system bare string `external_id` form are no longer accepted
- :rocket: **Breaking** Task Capabilities must declare Named Output schemas - a Task returning a single unnamed Output schema is rejected with a 400
- :rocket: **Breaking** Remove the legacy MinIO store - the `minio-legacy` & `migrate` Docker Compose services and `./cloudtak.sh migrate-store` are gone, `start` & `update` refuse to run while `.docker-store` exists until it is migrated with a v13 checkout

### v13.128.0 - 2026-11-22

- :tada: Add a `variant` query parameter to the `GET /api/iconset/:iconset?format=zip` export: `tak` (default) converts every icon to PNG for TAK clients, `cloudtak` keeps the original files including SVGs
- :tada: Iconset download button is now a dropdown offering "TAK Compatible" or "Full CloudTAK" exports
- :bug: Iconset zip exports are no longer truncated at 1,000 icons
- :bug: Icons referenced with an `.svg` extension now resolve from the offline icon cache instead of relying on a network fallback
- :rocket: Consolidate icon key normalisation, icon API calls, built-in sprite caching and iconset resync behind the `Icon`, `Sprite` and `IconManager` modules
- :rocket: Share iconset and icon listing between the icon pickers via a `useIconsetIcons` composable
- :white_check_mark: Add tests for the full CloudTAK iconset export and icon key normalisation
- :bug: Fix the Data Sync Invite QR Code showing a broken image for password protected Data Syncs (#2032)
- :bug: Fix a newly created Data Sync occasionally reporting "Overlay was created but could not be loaded"
- :rocket: Move Data Sync creation from a modal to a `New Data Sync` menu sidebar
- :rocket: Allow retrying the map load of a newly created Data Sync without creating it a second time
- :rocket: The login token is no longer included in the Invite QR Code image URL
- :rocket: Migrate the PMTiles, Events & Retention tasks from ESLint to OXLint to match the API
- :arrow_up: Update PMTiles `@maplibre/geojson-vt` to v7

### v13.127.0 - 2026-11-21

- :tada: Redesign Iconset List UX to be combined into a single searchable menu instead of two seperate tabs
- :tada: Redesigned iconset view that supports folder editing
- :tada: Allow dropping multiple points via the native point dropper tool
- :tada: Allow setting an icon from the point dropper
- :tada: Support dropping a point from a single icon menu page

### v13.126.0 - 2026-11-21

- :tada: Introduce Initial Plugin Management APIs for future stand-alone plugins
- :rocket: Redesign Admin Overview page to allow linking to a specific CloudTAK server setting section

### v13.125.0 - 2026-11-17

- :rocket: Add background downloading on iOS and Android w/ Download Notifications
- :rocket: Add British National Grid to supported coordinates
- :rocket: Restrict database ingress to the API & Stateful services and export the database Security Group
- :rocket: Retain database backups for 14 days, export PostgreSQL logs & snapshot on delete/replace
- :rocket: Pin ELB HTTPS listener to a TLS 1.2+ policy and drop invalid header fields
- :rocket: Scope API Task Role & ETL Role IAM permissions to Layer resources
- :rocket: Remove unused Secrets Manager & KMS permissions from the Events & Retention Task Roles
- :rocket: Mail: require TLS, drop mail failing both SPF & DKIM, publish SPF & `p=reject` DMARC records

### v13.124.0 - 2026-11-17

- :arrow_up: Migrate to TS7 for blazing build times - `tsc` is TypeScript 7.0 via `@typescript/native`, tools that need the compiler API (ESLint, `vue-tsc`, TypeDoc) stay on the TypeScript 6 API
- :arrow_up: Migrate the API off ESLint onto OXLint for blazing lint times
- :bug: Fix numerous small bugs in the codebase surfaced by OXLint
- :bug: Paging verification codes are accepted for one 30 second period either side of the current one - the tolerance was never applied, so a code expired at the end of the period it was sent in

### v13.123.2 - 2026-11-17

- :bug: Generate Links that are valid in ATAK

### v13.123.1 - 2026-11-16

- :rocket: Consolidate Permissions
- :bug: Rectify Mission Changes API call body against TAK Server generated schema

### v13.123.0 - 2026-11-16

- :tada: `API` Core Devices accept a `stale` number of seconds - the Device is no longer broadcast to TAK clients once that long has passed since it was last updated, until its next update. The value is stored on the Core Entity so other kinds can adopt it
- :rocket: `API` A Core Device without a `stale` is broadcast with a 30 second stale time in place of 30 minutes, so a Device that loses its location or is deleted drops from TAK clients promptly
- :rocket: `API` Route `security` declarations are now enforced by `@openaddresses/batch-schema` before a request body is parsed or validated - a route without a declaration accepts users only, and every route that accepts Layer, Connection or other resource tokens, a `token` query parameter, or requires a System Administrator declares it via `Auth.security()`
- :rocket: `API` The token of a request is parsed once and shared by every `Auth` call of a route handler
- :rocket: `API` An unauthenticated request now receives its `401` before any validation error, with a `WWW-Authenticate` header

### v13.122.8 - 2026-11-10

- :rocket: Display and allow filtering by Layer ID

### v13.122.7 - 2026-11-10

- :rocket: Include Auth Information for failing requests

### v13.122.6 - 2026-11-10

- :bug: HTTP Clients were reused and would then have a potential request killed if it was cutoff by the 60s ALB timeout for the hub
- :bug: Add 8 sec timeouts to Tile Lambda internal timeouts
- :bug: Cache empty feature collections

### v13.122.5 - 2026-11-09

- :rocket: Allow users to configure desired notifications.

### v13.122.4 - 2026-11-09

- :rocket: Add support for ephemeral PolyLines via node-cot

### v13.122.3 - 2026-11-09

- :bug: Ensure enter submits the password when joining a password protected Data Sync - Closes: https://github.com/dfpc-coe/CloudTAK/issues/2026

### v13.122.2 - 2026-11-08

- :bug: Ensure app can't be built with plugins

### v13.122.1 - 2026-11-08

- :arrow_up: Update etl-base & node-cot to latest versions

### v13.122.0 - 2026-11-08

- :rocket: Refactor lower tabs into top level tabs for better visibility and discoverability of features
- :rocket: Redesign Links & Data Syncs property panels to be more visually consistent
- :tada: Introduce Core Event Timeline APIs for storing timelined events related to an Entity

### v13.121.1 - 2026-11-07

- :rocket: Migrate PMTile Tile utilities into the `@tak-ps/node-tiles` library for better unit testing and common usage across the API and ETL tasks
- :arrow_up: Update all Lambda runtimes to Node 26

### v13.121.0 - 2026-11-05

- :tada: Introduce Slope & Composite Raster Layers
- :bug: Data Sync names are trimmed on creation and existing names are trimmed by migration - TAK Server stores mission names trimmed but matches `<dest mission>` exactly, so a padded name left every Layer CoT brokered outside the Mission
- :rocket: Layer CoTs submitted to a Data Sync are addressed by Mission GUID (`<dest mission-guid>`) rather than name, falling back to the trimmed name for Data Syncs without a stored GUID

### v13.120.0 - 2026-11-05

- :bug: Data Sync chat input is hidden unless the user is subscribed with `MISSION_WRITE` - TAK Server silently drops mission chat from read-only subscribers
- :rocket: Subscribing to a Data Sync fetches the caller's role once instead of three times - `Subscription.load` skips the role refresh it just performed and `Subscription.update` adopts the stored role when another instance already applied the same subscription change
- :tada: `PATCH /api/marti/missions/:guid` accepts `defaultRole` and a `password` (a string sets or replaces it, `null` removes it); the Mission response includes `defaultRole` (#2008)
- :tada: Data Sync info screen shows the default subscriber role & password state with Set/Change/Remove controls for users with `MISSION_SET_ROLE` / `MISSION_SET_PASSWORD` (#2008)
- :bug: Data Sync "Remove User" now removes the target subscriber (via a role-less TAK Server `PUT .../role`) instead of silently unsubscribing only the caller's own session; the button is gated on `MISSION_SET_ROLE` and failures are shown in the Users list (#2010)

### v13.119.0 - 2026-11-03

- :tada: Introduce new Appearance Menu
- :rocket: Circle mode now snaps the center point to nearby feature vertices using the Terra-Draw 1.39.0 circle snapping options
- :bug: Data Sync invite list hides current subscribers and pending invitees, re-inviting shows the server error instead of failing silently (#2009)

### v13.118.1 - 2026-11-02

- :rocket: Add additional Filter options when nominating an Event to a board

### v13.118.0 - 2026-11-02

- :tada: Unify the `Your Features` and `Devices` menus into a single `Features` menu with `Features`, `Events` & `Devices` tabs - `/menu/devices` redirects to `/menu/features/devices`

### v13.117.2 - 2026-11-02

- :rocket: Improve rendering performance on iOS by introduing a Feature Queue to avoid bottlenecking on indexDB

### v13.117.1 - 2026-11-01

- :bug: Pass `API_URL` to the Docker Compose `tiles` service so the PMTiles server can resolve basemap config (#1993)

### v13.117.0 - 2026-10-31

- :tada: Import WMTS capabilities URLs as basemaps (RESTful tile templates and KVP GetTile, Web Mercator tile matrix sets, `?layer=` selection)
- :bug: Return a 400 with a clear message instead of a 500 when a basemap import URL returns XML, HTML or malformed JSON (#1989)
- :rocket: `GET /api/basemap/:basemapid` accepts basemap sharing tokens so tile servers can resolve basemap config with the token they are handed
- :tada: PMTiles tile server serves CloudTAK basemap TileJSON and tiles at `/tiles/basemap/:basemapid/tiles[/:z/:x/:y]`, mirroring the API routes: bearer or `?token=` auth, sharing tokens, owner/admin scoping, ESRI metadata merge, hosted upstream TileJSON, bounds short-circuit and zxy/hosted/MapServer/ImageServer/FeatureServer tile proxying, with basemap config cached in memory per container
- :rocket: Expose `tilejson` on Basemap responses so tile servers can resolve hosted upstream TileJSON
- :bug: Apply the SSRF URL check to ESRI layer metadata lookups, which previously bypassed it via esri-dump
- :rocket: Add PMTiles API Gateway HTTP status widget to the ELB CloudWatch dashboard
- :rocket: Basemap TileJSON and ATAK share URLs advertise tiles on the PMTiles tile server instead of the API - basemap edits and sharing revocations take up to 60 seconds to reach warm tile server containers
- :rocket: PMTiles Lambda runs with 1536 MB, a 30 second timeout matching the API Gateway cap, a reserved concurrency ceiling (`PMTilesReservedConcurrency`) and a `live` alias with provisioned concurrency (`PMTilesProvisionedConcurrency`) so the first tile after idle is not a cold start
- :rocket: PMTiles tile server returns 413 for proxied or rendered tiles over the 6 MiB Lambda response limit instead of failing the invocation
- :bug: Archive 2D line and polygon CoTs to `connection_features` by padding a Z coordinate, dedupe repeated UIDs within a batch, and persist `enabled_geofence` from the CoT instead of resetting it on every archive

### v13.116.1 - 2026-10-30

- :rocket: Improvements to Rendering Performance
- :bug: Fix double unit conversion in terrain elevation display

### v13.116.0 - 2026-10-27

- :bug: Improve History Performance
- :tada: Add `profile` Plugin API to pulling user preferences

### v13.115.1 - 2026-10-27

- :bug: The Mission Archive API doesn't support GUIDs which would result in the download silently failing - Closes: Mission *Download Archive* returns an empty file #1977

### v13.115.0 - 2026-10-27

- :tada: `API` Add `GET /api/marti/cot` to list every CoT event visible to the user within a time window of at most 24 hours (`start`/`end` or `secago`), optionally restricted to a `bbox` - backed by the TAK Server `/Marti/api/cot/sa` query
- :tada: `UI` Breadcrumb trails are now built from a local `feature_history` table of discrete timestamped points - hovering a point shows who/when, clicking it opens the properties that CoT reported at that moment; the dashed trail line is derived from the same points
- :tada: `UI` The History menu can load every CoT's history for a time window (optionally only the current map view) alongside the existing per-CoT history loader in the CoT view
- :tada: `PluginAPI` Add `cot.historyAll()` plus `breadcrumb.history.{load,loadAll,list,stream,clear}` and a `breadcrumb.history.popup` renderer registry so plugins can surface their own properties on hovered history points - existing `cot.history()` and `breadcrumb.live.*` are unchanged
- :arrow_up: `API` Update `@tak-ps/node-tak` to `^12.32.0` for the `Query.saFeats` Situational Awareness client

### v13.114.2 - 2026-10-26

- :tada: Clicking on the name of the mission zooms to the mission extent
- :rocket: Show labels next to Data Sync tabs when the sidebar is wide enough to avoid truncation, and show the tab icon only when the sidebar is narrow
- :rocket: Only load the last 7 days of changes by default in the Mission Timeline view
- :tada: `API` CoreEvent & CoreDevice `links` accept `tel:` URLs alongside `https://` so a marker can carry a tappable phone number - ATAK opens the `r-u` link in the dialer, which no longer carries a `text/html` mime (#1954)
- :rocket: `UI` Core Entity `tel:` links show a phone icon and open in the current window

### v13.114.1 - 2026-10-26

- :rocket: Remove need to Glyphs API entirely

### v13.114.0 - 2026-10-26

- :bug: `API` Mission file uploads (`POST /api/marti/missions/:guid/upload`) of text, XML, JSON & `application/octet-stream` files reached TAK Server as empty bodies and were rejected - the global body parsers consumed the raw request stream before it could be forwarded
- :rocket: `API` `POST /api/marti/missions/:guid/upload` now accepts a `multipart/form-data` upload like every other file route - the file is staged on disk so TAK Server receives the required `Content-Length`; the `name` query param is now an optional override of the form file name
- :rocket: `UI` Mission file uploads use the standard multipart upload flow
- :bug: `UI` Failed Mission file uploads show the API error message instead of the bare HTTP status text
- :rocket: `UI` Map labels are drawn from a bundled Open Sans Bold font via the style `font-faces` property instead of glyph ranges fetched from `/api/fonts`, so labels never wait on the network
- :rocket: `UI` Background location now has its own prominent disclosure, shown immediately after the foreground location grant and again before every settings hand-off from Settings > Permissions, to satisfy the Google Play User Data policy - the shared `LocationDisclosure` component names background use ("even when the app is closed or not in use") and requires an explicit `Agree and continue`
- :bug: `UI` On Android, Settings > Permissions showed no action for Background Location until it had been denied once, leaving users who chose "While using the app" with no way to upgrade from inside the app

### v13.113.0 - 2026-10-22

- :rocket: Core Events & Devices are broadcast as CoT at most once every 10s per Entity - a create or update is still sent immediately unless that Entity was broadcast within the last 10s, in which case the next scheduled sweep carries it
- :rocket: `POST /api/core/device` mirrors `POST /api/core/event` - `channels` is required for users and a Connection or Layer token that omits it shares the Device with the active Channels of its Connection, so machine-created Devices are broadcast to the map instead of sitting unshared
- :rocket: `PATCH /api/core/device/:device` mirrors the Event API - `channels` can no longer be cleared, and a Device of a Connection that has no Channels inherits the active Channels of its Connection on its next PATCH so previously unshared Devices reach the map
- :rocket: `PATCH /api/core/event/:event` fills in the active Channels of the Connection for an Event of a Connection that has none, the same as Devices
- :rocket: Connection & Layer tokens can read a Device shared with an active Channel of their Connection, the same rule Events already followed - editing still requires the creator
- :rocket: Access control and Channel sharing for Core Events & Devices is shared through one `EntityControl` instead of separate Event & Device control classes

### v13.112.3 - 2026-10-21

- :Bug: Centralize read/write operations to avoid overlay positional drift between Dexie and MapLibre

### v13.112.2 - 2026-10-21

- :tada: Certificate metadata returned by the Server, Connection & User APIs now includes `channels` - whether TAK Server signed the certificate with the channels Extended Key Usage (OID `1.2.840.113549.1.9.7`); certificates without it have their channel selection ignored by TAK Server. The Connection card, Server settings, Admin Overview, Admin User page, and the Admin Users list show the state as a `Channels` / `No Channels` badge
- :white_check_mark: Queue mock TAK Server writes for streaming connections still completing their TLS handshake so chat and reconnect tests no longer race the server-side `secureConnection` event under Node 26.12.1
- :bug: Install `gdal-driver-all` in the events task image - Alpine splits GDAL drivers into subpackages and the Parquet and PDF drivers the task uses were missing
- :rocket: Install Node.js in the API image from the official `node:26-alpine3.24` image instead of Alpine's `nodejs-current` package so security releases (October 2026: Brotli RCE, TLS hostname bypass) ship as soon as upstream publishes them
- :rocket: Build the events task on `node:26-alpine3.24` with GDAL 3.13.3 from Alpine 3.24 packages instead of the `osgeo/gdal` Alpine 3.23 image
- :bug: `PATCH /api/basemap/:basemapid` no longer defaults `scope` to `user` or `tilesize` to `256` when omitted, so editing a single field of a Server scoped basemap keeps it Server scoped (#1947)

### v13.112.1 - 2026-10-21

- :bug: Send `Cache-Control: no-store` from the nginx SPA fallback so browsers never heuristically cache `index.html` under a misrouted path (#1949)
- :bug: The mobile app is only able to show the SPA at this time and navigation events to other pages result in an ugly reload. Hide all nav elements that nav to other parts of the web app - IE Board/Video/Admin etc when on mobile

### v13.112.0 - 2026-10-21

- :tada: Add a Devices menu listing Core Devices from the Device API, falling back to the Device markers already on the map when offline
- :tada: Add a Core Device sidebar for viewing and editing a Device, reached from a Device marker the same way Events are
- :rocket: Open the Core Device a marker was generated from when clicking a Device CoT, with the same offline fallback Events have, and sync dragged Device markers back to the Device API
- :rocket: Broadcast Core Devices with a `p` Link of type `core-device` carrying the Device UUID so clients can open the Device a marker was generated from

### v13.111.3 - 2026-10-20

- :rocket: Allow global search to search through remarks field

### v13.111.2 - 2026-10-20

- :bug: FeatureServer basemap tiles derive the Esri quantization tolerance from the tile zoom (one unit per 4096th of the tile width) instead of a fixed 0.001 degrees - the fixed value snapped geometry to a ~100m grid and collapsed most parcels once tiles were requested as Esri JSON, which honours quantization where `f=geojson` ignored it
- :bug: Badges that relied on the default white badge text (Layer & Token permissions, basemap type selector, settings permissions, etc.) now use the theme body color so they are legible in light mode
- :tada: Links section shows `r-u` links to images (by mime or URL extension) as thumbnails loaded through the `/api/proxy/image` API

### v13.111.1 - 2026-10-18

- :arrow_up: Update `@tak-ps/maplibre-gl` to 6.15.0 (upstream MapLibre 6.15.0 with the worker restart fork)
- :rocket: Mouse drag rotate & pitch now turn the map around the point under the pointer (`dragRotate: { around: 'pointer' }`) instead of the map center
- :tada: Layer environment inputs carrying an `@widget: type` hint are edited with the MIL-STD-2525E type picker (requires the pending vue-tabler `TablerSchema` widget slot)
- :rocket: User rows in feature lists (Search Box, Mission Layers, etc.) use the same `FeatureRow` layout and height as other features, with the team puck in the icon slot and team/role as the subtitle
- :bug: FeatureServer basemaps now request Esri JSON and nest polygon holes themselves - ArcGIS `f=geojson` flattened multipart holes into standalone polygons, which rendered as double-filled shapes instead of cutouts

### v13.111.0 - 2026-10-16

- :rocket: Surface Overlays in Search Box
- :rocket: Surface Feature Type (and cache it in local client) in FeatureRow
- :tada: UX overhaul of Search Box

### v13.110.2 - 2026-10-15

- :tada: `POST /api/core/event` - `channels` is now optional for Connection & Layer tokens, which share the Event with the Channels of their Connection when it is omitted, matching the Layer Mapping submit path

### v13.110.1 - 2026-10-15

- :bug: Allow Coordinate component to place label to the left or on top - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1931
- :arrow_up: Migrate the video player from video.js 8 to Video.js 10 (`@videojs/html` live-video web components); WebRTC (WHEP) & HLS playback engines and stream recovery are unchanged

### v13.110.0 - 2026-10-14

- :tada: Permissions modal now shows a location disclosure with explicit consent before the system location prompt (or settings hand-off) on every platform; the location row describes background use on native, and the footer is `Skip for now` / `Refresh` / `Done` with `Done` enabled once required permissions are satisfied
- :tada: The Admin Connection now broadcasts located Core Devices as CoT alongside Core Events - one stream over `core_entity` joins both side tables, and Device create/update/submit trigger an immediate broadcast like Events do (`hub.coreEntitySubmit`); Device specific CoT details are future work
- :rocket: Rename Event-specific `core-entity` files & `CoreEntity*` identifiers to `core-event` / `CoreEvent*` (routes, lib, tests, Board/Assignment/Effect/Response tables & models, enums, TypeBox types, `hub.coreEventSubmit`) - the name predated the CoreEntity inheritance model; DB table names & API paths are unchanged
- :tada: `DELETE /api/core/event/:event` & `DELETE /api/core/device/:device` accept Layer & Connection tokens holding the `event:delete` / `device:delete` permission - a token can only delete records of its own Connection

### v13.109.2 - 2026-10-14

- :rocket: change AGOL text to be `API Key` instead of Legacy Key as the new API Keys are submitted the same way just with a max 1 year lifespan

### v13.109.1 - 2026-10-12

- :bug: Allow Schema UI to represent & edit Array<primitive>
- :tada: Add `attachment:create` & `attachment:read` scopes so Layer & Connection tokens can upload, list & download Attachments

### v13.109.0 - 2026-10-12

- :rocket: Visual Redesign of CoT Sidebar

### v13.108.3 - 2026-10-09

- :bug: If the user's certificate is invalidated and regenerated by a new CloudTAK Login, if the old certificate was active in the pool it would attempt to reconnect and never receive the new certificate. The end result is the client would never get new data with the new certificate until their client was disconnected for > 60s

### v13.108.2 - 2026-10-09

- :rocket: Migrate Draw tools to be floating panes
- :bug: Open Floating Panes as modals on mobile - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1815 Closes: https://github.com/dfpc-co

### v13.108.1 - 2026-10-08

- :tada: Add a `schema` column to `layers` recording the static Capabilities document `version` of the Task (`1.0` when the Task declares none) - it is read from the ECR image manifest when a Layer is created and again whenever the Layer's task version changes
- :rocket: Hide the Layer Incoming `Legacy Styling` tab and editor for Layers whose Task declares Capabilities `version: "1.1"` - these Layers are styled through Field Mapping only

### v13.108.0 - 2026-10-08

- :tada: Core Event view gains an Assignments panel for listing, adding, editing & removing the people managing an Event by name, role & optional Profile username

### v13.107.0 - 2026-10-07

- :rocket: Introduce Quick Pic Support in the Draw Menu

### v13.106.0 - 2026-10-07

- :tada: CoreEvents & CoreDevices now carry multiple external IDs keyed by system (ie: `{ "active911": "1234", "caltopo": "B42325" }`) in a new `core_entity_external` table, returned as `external_ids`
- :rocket: `POST` & `PATCH /api/core/event` & `/api/core/device` take a single `external_id: { system, value }` which is merged into the record's external IDs - an empty value removes the system - a bare string is still accepted as the `default` system and echoed on the deprecated `external_id` response field
- :rocket: The CoreEvent & CoreDevice Layer Mappings map the External ID as a `system` & `value` pair - the value defaults to the Feature ID and the system to `default`, which is where existing external IDs are migrated to - Mappings saved with the bare string form are migrated & still accepted
- :rocket: Layer submissions UPSERT on the external ID within the Connection, kind & system, serialised by an advisory lock
- :white_check_mark: Add API & Mapping tests for multi-system external IDs

### v13.105.1 - 2026-10-07

- :rocket: Use internally cached active group list for faster API responses as we can avoid a TAK Server Request

### v13.105.0 - 2026-10-06

- :tada: Introduce GeoParquet output for imported vector layers to power future offline search

### v13.104.0 - 2026-10-06

- :tada: Add `Layer.vpc` - System Admins can attach a Layer's Lambda to the private VPC subnets so it egresses from the static NAT addresses and can reach internal resources; the addresses to allowlist are shown under Layer > Deployment > Infrastructure
- :tada: Add `cloudformation/sms.template.js` provisioning AWS End User Messaging SMS resources (opt-out list, protect configuration, configuration set with CloudWatch event logging, phone number, pool, optional two-way SNS topic and send policy) for outbound SMS from CloudTAK in commercial and GovCloud partitions
- :rocket: **Breaking** Core Devices are now `core_entity` rows of kind `CoreDevice` with a `core_entity_device` side table, matching Core Events - the `core_device` & `core_device_channel` tables are dropped, Device payloads gain `editable`, `links`, `style` & a nullable `geometry` and lose `event`, the `event` query of `GET /api/core/device` & `event_external_id` of the CoreDevice ETL schema are removed - a Device's Event assignment is expressed through Effects, existing assignments are migrated to an active `assigned` Effect
- :rocket: **Internal** Replace `GET /api/config/webhooks` & `GET /api/config/email` with a single `GET /api/config/layer` returning webhook, email & VPC settings

### v13.103.5 - 2026-10-06

- :rocket: Allow navigating to non-cot Point Features from imported overlays
- :rocket: Require explicit confirmation when updating a single Layer's Task version, only Admin "Update All" skips the prompt

### v13.103.4 - 2026-10-05

- :rocket: Allow permanently dismissing Initial Permissions Modal on Desktop clients

### v13.103.3 - 2026-10-05

- :bug: Ensure all localStorage properties are wiped on logout
- :bug: `PUT/POST /api/profile/location` reported the user's Default Point Type (a 2525 SIDC) as the self CoT type, rendering CloudTAK users in ATAK as a MIL-STD friendly unit square instead of a team skittle - the self type is now always `a-f-G-E-V-C` as the web client sends

### v13.103.2 - 2026-10-05

- :rocket: TAK Server API clients are now built through a shared `TAKServerControl` (`asUser`, `asServer`, `asConnection`) and the CloudTAK client UID through `profileUid`, replacing ~90 inline `TAKAPI.init` calls and 11 inline UID strings
- :rocket: Profile Overlay rules (unique per url, single basemap, single active mission, mission subscribe/unsubscribe, existence pruning, default basemap & terrain provisioning) now live in a shared `ProfileOverlayControl` used by the overlay, iconset, package & user erase paths and the stateful connection pool
- :rocket: `POST /api/profile/overlay` is now idempotent - posting an overlay whose URL already exists for the user patches the existing overlay with the supplied fields and returns it instead of failing with a duplicate error

### v13.103.1 - 2026-10-05

- :bug: Ensure File Share Notification CoTs don't end up rendered on the map

### v13.103.0 - 2026-10-02

- :rocket: **Breaking** Replace the Core Event `mission_guid` column with a `missions` array of `{ name, guid }` objects on the `core_entity_event` side table - existing associations are migrated with the GUID as a placeholder name, `POST` & `PATCH /api/core/event` take `missions` in place of `mission_guid`
- :tada: Core Events can now be associated with multiple TAK Server Missions - the Event Mission panel lists, links to & removes each associated Mission, and hides already associated Missions from the selection list
- :rocket: Move the Imports entry out of the main menu & into a card at the top of the Files menu - saved menu orders have the `imports` entry removed

### v13.102.0 - 2026-10-02

> [!WARNING]
> This release migrates from Minio to Garage as the object store. If you are using Docker Compose, you must run `./cloudtak.sh migrate-store`
> to copy existing files out of the MinIO volume before updating to this release.
>
> BEFORE RUNNING THE MIGRATION ENSURE YOU BACKUP YOUR MINIO VOLUMN!
>
> If you are using CloudFormation, the migration is not relevant as CloudTAK uses S3 natively.

- :rocket: Docker Compose deployments now use [Garage](https://garagehq.deuxfleurs.fr/) as the object store instead of MinIO, whose community images & binaries are no longer published - `./cloudtak.sh migrate-store` (run automatically by `./cloudtak.sh update`) copies existing files out of the MinIO volume, `AWS_S3_Endpoint` moves to `http://store:3900` & a `GARAGE_RPC_SECRET` is added to `.env`
- :bug: S3 clients only calculate & validate request/response checksums when required so multipart objects served by non-AWS S3 endpoints download correctly
- :bug: Fix HTML vs Markdown Detection Parser
- :tada: Add a `type` Field Mapping widget (`@widget: 'type'` on `common/core-schema.ts` properties) using the MIL-STD-2525E symbol picker from the CoT sidebar to select a fixed Type, or a template
- :rocket: Move the Event specific `started`, `ended`, `priority` & `location` columns of `core_entity` into a `core_entity_event` side table sharing its primary key - payloads are unchanged, `GET /api/core/event` no longer accepts those columns as `sort`

### v13.101.1 - 2026-09-30

- :rocket: Add a `kind` column to `core_entity` (defaults to `CoreEvent`) and rename the `core_entity_channel.event` column to `entity` - no API change

### v13.101.0 - 2026-09-30

- :rocket: Rename `CoreEvent` to `CoreEntity` throughout the database, server, and web app - API routes, payloads, and the `CoreEvent` Layer Mapping destination are unchanged

### v13.100.4 - 2026-09-30

- :bug: Fix Buffer/Range distance input freezing the page when typing 3+ digits in yards or miles due to a unit conversion feedback loop

### v13.100.3 - 2026-09-30

- :rocket: Reverse order of overlays (basemap on bottom) in MenuOverlays based on user feedback
- :bug: Fix overlays without layers from corrupting internal maplibre layer order - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1809

### v13.100.2 - 2026-09-29

- :rocket: Add `Area Unit` display preference, defaulting Polygon Area to acres instead of square feet [#1853](https://github.com/dfpc-coe/CloudTAK/issues/1853)

### v13.100.1 - 2026-09-28

- :bug: Fix permissions required to invoke a layer by email

### v13.100.0 - 2026-09-28

- :tada: ETL Layers can be invoked by email alongside schedules & webhooks - enabling Email Delivery in the Layer Config gives the Layer the address `<layer uuid>@mail.map.<domain>` and each email it receives is delivered to the task. Tasks must be built with `@tak-ps/etl` v10.22.0 or later & list the `Email` invocation
- :tada: Add Allowed Senders to the Layer Config - a list of addresses or `@domains`, matched against the `From` header, that may email the Layer. An empty list accepts email from any sender
- :tada: Creating a Layer seeds Email Delivery & its Allowed Senders from `invocations.incoming.email.default` of the task's Capabilities document
- :tada: Add `email` & `email_senders` to the incoming config accepted by `POST /connection/:connectionid/layer` and `POST/PATCH /connection/:connectionid/layer/:layerid/incoming`
- :tada: Add `GET /api/config/email` returning the domain Layer email is addressed to - it defaults to `mail.<API host>` & can be set with the `MAIL_DOMAIN` environment variable
- :rocket: The `mail` CloudFormation stack writes received email to an S3 bucket, expired after `MailExpirationDays`, and routes it to the Layer it is addressed to - the stack must be deployed or updated before Email Delivery is enabled on a Layer & now requires the main CloudTAK stack to exist
- :bug: `PATCH /connection/:connectionid/layer/:layerid/incoming` deployed the Layer with the config as it was before the update, so a changed schedule or webhooks setting did not take effect until a later deploy
- :bug: `PATCH /connection/:connectionid/layer/:layerid/incoming` redeployed the Layer whenever `cron` or `webhooks` was in the request, even if the value had not changed

### v13.99.1 - 2026-09-28

- :bug: Refresh search/route manager to ensure most recent config

### v13.99.0 - 2026-09-27

- :tada: Add OpenStreetMap (Photon) search provider supporting forward, suggest & reverse geocoding - enable it & set the Photon URL from the Search Providers section of CloudTAK Settings (`osm::enabled` & `osm::url`)
- :rocket: Group the ArcGIS Online & OpenStreetMap settings under a single Search Providers section in CloudTAK Settings, showing which providers are active & what they support
- :rocket: Add a Routing Providers section to CloudTAK Settings - search & routing are now configured independently, each with its own ArcGIS Online credentials (`search::agol::*` & `routing::agol::*`). Existing `agol::*` settings are migrated to both providers on upgrade & each provider now honours its Enabled toggle
- :rocket: Add a filter to CloudTAK Settings to find a section by its name or the settings it contains & an icon beside each section title
- :rocket: Add a normalized `type` to search suggest, forward & reverse results (address, street, poi, trailhead, parking, hospital, police, park, peak, locality, region, postal) and show a matching icon in the search dropdown
- :tada: Add an Admin Overview as the default `/admin` view showing TAK Server status, the configuration state of the Video Server, SCIM, GeoFence Server, Search & Routing providers, and totals for the main admin sections

### v13.98.1 - 2026-09-25

- :bug: Fix bug related to public vs private iconset creation
- :bug: Fix bug where FeatureIcon display would differ from the actual map icon display when colors were used

### v13.98.0 - 2026-09-25

- :rocket: Rename the `tasks` table & `/api/task` routes to Integrations - `GET/POST /api/integration`, `GET/PATCH/DELETE /api/integration/:integrationid`, `GET /api/integration/:integrationid/readme` & `/api/integration/raw/:prefix[/version/:version]` - the Admin UI now lives at `/admin/integrations`
- :rocket: `layers.task` is now a foreign key to `integrations.id` with the version stored in a new `layers.version` column - the Layer API still accepts & returns `task` as `<prefix>-v<version>` and additionally returns `version` & `integration: { name, icon }`; creating or updating a Layer now requires its Integration to be registered & deleting an Integration with active Layers is rejected

### v13.97.0 - 2026-09-25

- :bug: Pin `@tabler/core` to 1.5.1 - 1.6.0 rewrote its color system & swapped the bundled dark palette from cool gray to neutral, which read as brownish
- :rocket: Mission Layers panel now uses the shared search/sort control with Newest → Oldest (default), Oldest → Newest & Alphabetical sort options applied to both folder contents & search results

### v13.96.0 - 2026-09-25

- :tada: Login tokens now last 8 days by default & `POST /login`, `POST /login/passkey/authenticate` return a `refresh` token which `POST /login/refresh` exchanges for a new token pair - the web client refreshes on every launch & each refresh extends the session by 30 days of inactivity, refresh tokens are single use, stored hashed & a replayed token revokes its session
- :tada: `login::token::expiry` & `login::refresh::expiry` admin config values (hours) control the login token & session lifetimes
- :tada: `DELETE /user/:username/session/:session` terminates a login session, revoking its login & refresh tokens - the web client calls it on logout & from the sessions list
- :rocket: Session tokens derive their access level & disabled state from the Profile on every request rather than from the token claim
- :rocket: Terminating a session (logout, admin termination, user disable or refresh token reuse) sends a `logout` message to its open WebSocket clients & closes them - the web client wipes local state & returns to login
- :bug: Editing a Connection that has no channel memberships no longer disables the Save button, which blocked saving a regenerated certificate

### v13.95.0 - 2026-09-23

- :rocket: `POST /core/event` & `PATCH /core/event/:event` require at least one Channel - an Event can no longer be created or left without being shared with a Channel
- :tada: Core Events gain Assignments (people managing the Event in a role - ie: IC, JAG) & Effects (Devices acting on the Event - ie: loiter) under `/core/event/:event/assignment` & `/core/event/:event/effect` - tokens need the Event scope plus the new `assignment` or `effect` scope, which `GET /scope` now lists
- :bug: `PUT /connection/:connectionid/layer/:layerid/outgoing/ephemeral` rejected its own response when a stored value was not a string, matching the incoming route & the JSONB column by allowing any JSON value
- :rocket: Deleting a Core Event now delivers a `board:event:delete` ETL Event for each Board it was placed on, as the deletion removes it from those Boards

### v13.94.4 - 2026-09-23

- :tada: Core Events mirror CoT times with `started` & `ended` - a future `ended` keeps the Event active until then so a feed can push it out like a stale time, Layer Mappings can give `ended` as a number of seconds from submission & `active` is now derived from `ended` rather than stored

### v13.94.3 - 2026-09-23

- :rocket: Automatically refresh the CAD board every 30 seconds
- :rocket: Remove custom `contextmenu` implementation now that MapLibre supports it natively

### v13.94.2 - 2026-09-23

- :bug: Disable Main Menu autofocus in native apps - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1782

### v13.94.1 - 2026-09-22

- :arrow_up: Update Aurora Postgres @ 18.6

### v13.94.0 - 2026-09-22

- :bug: Allow Connection & Layer tokens to read and update a CoreEvent shared with a channel their Connection has active, matching the rule Outgoing Layers receive it under
- :rocket: Declare the Android app as satellite-data optimized so it can use T-Satellite and other constrained satellite networks

### v13.93.3 - 2026-09-22

- :bug: Only deliver streaming CoT features to Outgoing Layers subscribed to `feature:*`
- :rocket: Cache the Outgoing Layers receiving streaming CoT per Connection in the stateful process instead of querying per CoT batch

### v13.93.2 - 2026-09-21

- :bug: Fix Environment tab on outgoing ETLs with no incoming environment

### v13.93.1 - 2026-09-21

- :tada: `PUT /api/profile/feature` accepts `submit=true` to write the feature to the TAK Server on the user's connection & `archive=false` to skip the database save, allowing live features (ie: UAS positions from CloudTAK-DJI) to be streamed as the user without being persisted

### v13.93.0 - 2026-09-20

- :tada: Add `DELETE /api/user/:username` & an `Erase User Data` action on the Admin User page to honour data subject erasure requests - everything the user owns is deleted (settings, credentials, files & their stored objects, chats, features, overlays, video leases, imports, basemaps, iconsets, forms, form responses, events & devices), followed by the user itself. Connections, Layers & Data Syncs created by the user are retained with their author cleared. The action is never triggered by SCIM, requires the username to be repeated as confirmation and an Administrator cannot erase their own account - Ref: https://github.com/dfpc-coe/CloudTAK/issues/1799
- :pencil2: Erasure is limited to CloudTAK - the user's TAK Server certificate, mission content & CoT history, database backups and request logs that include the username are outside of its reach and persist until they are removed or age out under the operator's own retention policy
- :tada: System Administrators can disable or re-enable a user from the Admin User page without a SCIM connected Identity Provider - `PATCH /api/user/:username` accepts `disabled`, disabling removes all of the user's login sessions and an Administrator cannot disable their own account
- :rocket: Avoid surfacing IndexDB errors to mobile users

### v13.92.0 - 2026-09-20

- :rocket: Add sync state tracking to Data Sync Frontend
- :bug: Fix bug related to incorrect layer ordering on basemaps - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1810

### v13.91.1 - 2026-09-19

- :rocket: UX improvements to draw tools on mobile

### v13.91.0 - 2026-09-19

- :tada: Add a `Connection Channels` section to the Connection edit page for Connections backed by a Machine User - channels can be added, removed or have their access type changed and are submitted when the Connection is saved
- :tada: Add `GET` & `PATCH /api/connection/:connectionid/channel` for listing and updating the channels of the Machine User backing a Connection - a channel in both `attach` and `detach` has its access type changed and the Machine User must remain a member of at least one channel
- :tada: CoT & CoreEvent Remarks render block level Markdown - tables, lists & headings - line breaks were previously flattened into a single paragraph which broke any multi-line Markdown. Plain text line breaks are preserved, text indented by a template literal is no longer treated as a code block and existing Markdown links are no longer double linked
- :tada: Edit CoT & CoreEvent Remarks with the WYSIWYG `TablerMarkdownEditor` - the editor shares the stylesheet of the rendered Remarks, is only downloaded when Remarks are first edited and is opt in per `CopyField` via the `markdown` prop as text fields are also used to edit JSON
- :tada: The `Create Event` modal writes Remarks with the WYSIWYG `TablerMarkdownEditor` so a new CoreEvent is authored the same way its Remarks are later edited & rendered - `Ctrl/Cmd + Enter` in the editor creates the Event once it has a Name & Type

### v13.90.1 - 2026-09-17

- :bug: `POST /api/connection/:connectionid/submit` directs a Feature to the single destination of the Mapping it matches - a Feature mapped to a `CoreEvent` or `CoreDevice` is no longer also delivered as CoT, queries are matched across destinations in creation order and the first Default Query is the fallback

### v13.90.0 - 2026-09-17

- :rocket: Rename the Layer Incoming `Styling` tab to `Legacy Styling` - the existing `Layer.styles` object and `/api/layer/:layerid/cot` submission behaviour are unchanged
- :tada: Add the `layer_mapping` table - each row ties a Layer to a named Output schema and a `destination` (`CoreFeature`, `CoreEvent` or `CoreDevice`) with an optional JSONata `query` and a `mapping` object
- :tada: Add a `Field Mapping` section to Layer Incoming listing the Task's named Output schemas - mapped schemas are shown first with a solid border and unmapped schemas follow with a dashed border, selecting a schema lists its fields
- :tada: Add `GET`, `POST`, `GET/:mappingid`, `PATCH/:mappingid` & `DELETE/:mappingid` under `/api/connection/:connectionid/layer/:layerid/incoming/mapping` for managing Layer Maps - JSONata `query` values are validated on write
- :tada: Field Mapping queries can now be created, edited & deleted from the UI - the mapping object is built by a `CoreFeature`, `CoreEvent` or `CoreDevice` form matching the query's destination and JSONata queries are validated as they are typed
- :tada: Add `POST /api/connection/:connectionid/submit` accepting a GeoJSON-like FeatureCollection with a named `schema` - Features with a geometry are delivered as CoT and archived, Features without a geometry are accepted and returned as `skipped`. Accepts user, Connection token or Layer token auth
- :tada: Add `common/mapping.ts`, a data-driven fork of the legacy style library - each Map destination is described by a list of fields (key, kind & target) that the engine walks for the Map matching a Feature, rendering templates against `properties.metadata`. `/api/layer/:layerid/cot` and the legacy `Style` class are unchanged
- :tada: `POST /api/connection/:connectionid/submit` applies the Layer Maps for the named `schema` when submitted with a Layer token - `CoreFeature` Maps style the CoT, `CoreEvent` Maps create or update Core Events (matched by `external_id`, defaulting to the Feature ID, with a Point derived from LineString & Polygon Features) and `CoreDevice` Maps create or update Core Devices. The response now carries `events` & `devices` counts and per-Feature `errors`
- :rocket: Mapping objects are validated against the fields of their destination when a Map is created or updated - templates, enums, booleans, numbers & zoom levels
- :rocket: The mapping engine and the Field Mapping `CoreEvent` & `CoreDevice` forms are both generated from the `common/core-schema.ts` JSON Schemas
- :rocket: Field Mapping queries are mutually exclusive rather than additive like Legacy Styling - per destination a record is converted by the first query it matches in insertion order, the default (null query) Mapping only applies when no query matched
- :rocket: `POST /api/connection/:connectionid/submit` UPSERTs Core Events & Core Devices on `external_id` - a partial unique index on `(connection, external_id)` is added to `core_event` & `core_device`, existing rows sharing an `external_id` on a Connection have it cleared on all but the most recently updated row. Creating or updating an Event or Device with an `external_id` already used by the Connection now returns a `400`
- :tada: `CoreEvent` Mappings can set `channels`, `active`, `style` (icon, marker colour & opacity) & `links`, `CoreDevice` Mappings can set `channels` and assign the Device to a Core Event of the Connection by its `external_id` (`event_external_id`) - every Event of a submission is persisted before the first Device so a Device can be assigned to an Event of the same submission
- :rocket: Mapping enums & booleans accept a Handlebars template in place of a fixed value - ie: `priority: '{{severity}}'`, values that do not render to an option or boolean are left unset
- :rocket: The mapping engine & Field Mapping form support nested objects, arrays of objects and an `@widget` hint (`channels`, `icon`, `color`) on `common/core-schema.ts` properties
- :tada: A Mapping field can be given as `{ value, update }` - `update: false` only applies the field when the CoreEvent or CoreDevice is first created so later edits by users survive resubmission. Object columns such as `style` are merged into the existing value rather than replaced
- :rocket: CoreEvents & CoreDevices submitted through a Mapping that defines no `channels` inherit the active Channels of the Connection - applied when the record is created or has no Channels, records that are already shared are left alone
- :rocket: `POST /api/connection/:connectionid/submit` requires a Layer token to hold the `event:create` & `event:update` permissions when the schema has `CoreEvent` Mappings and `device:create` & `device:update` when it has `CoreDevice` Mappings
- :bug: `POST /api/connection/:connectionid/submit` to a paused Connection no longer creates or updates Core Events & Core Devices
- :rocket: Only a single default (null query) Mapping can exist per Layer, schema & destination - enforced by a partial unique index on `layer_mapping`, existing duplicates are removed keeping the first created which was the one applied
- :bug: Duplicate items of a Mapping array such as `channels` are removed when the Mapping is rendered
- :bug: Changing the Destination of a Field Mapping query resets the mapping object rather than carrying the fields of the previous destination over
- :rocket: Move the handlebars helpers shared by styling & mapping to `common/handlebars.ts`
- :rocket: Move the legacy style editor to `ETL/Layer/Mapping/CoreFeature.vue`

### v13.89.0 - 2026-09-17

- :tada: Add `GET /api/core/schema` & `GET /api/core/schema/:id` listing the record types supported by the Server (`CoreFeature`, `CoreEvent` & `CoreDevice`) as JSON Schemas defined in `common/core-schema.ts`. Properties carry an `@icon` hint naming the Tabler icon shown next to the property in a form & an optional `@widget` hint (`channels`, `icon`, `color`)
- :rocket: `CoreEventResponse` & `CoreDeviceResponse` are composed from the `common/core-schema.ts` JSON Schemas
- :rocket: Speed up ECR builds with a persistent BuildKit cache, a single build pushed to every environment per account, and cache friendlier layer ordering in the API Dockerfile

### v13.88.3 - 2026-09-15

- :bug: Allow non-admin users to list their own login sessions from the Settings menu, `GET /api/user/:username/session` now permits a user to view their own sessions while still requiring System Administrator to view other users' sessions

### v13.88.2 - 2026-09-15

- :rocket: Introduce parity in CloudWatch Alarms between stateless and stateful API

### v13.88.1 - 2026-09-15

- :rocket: Replace the custom Layer Environment schema form with the generic `TablerSchema` component, gaining multi-select and primitive array support

### v13.88.0 - 2026-09-14

- :tada: Introduce API & UI support for named ETL Schemas allowing multiple data shapes from ETLs
- :rocket: Update Android App to drop 30s reload to match iOS behavior

### v13.87.2 - 2026-09-14

- :rocket: Show `read-only` state in the CoTView UI if the CoT is part of a READONLY mission
- :rocket: Performance improvements to Maplibre CoT Rendering pipeline

### v13.87.1 - 2026-09-14

- :bug: Clear our user pucks from the ProfileFeature database
- :rocket: Stronger protections to ensure user pucks can't be saved to the ProfileFeature store on the backend and UI
- :rocket: Performance improvements to CoT rendering pipeline by caching Display Stale Time

### v13.87.0 - 2026-09-13

- :rocket: Switch to temporary MapLibre fork that supports refreshing workers for iOS background=>foreground transitions
- :tada: Introduce new Data Sync feature PUT API
- :tada: Add `GET /api/proxy/image` to stream remote images from any SSRF-safe public origin & route remote images in the Feature sidebar through it so they are permitted by the CSP

### v13.86.1 - 2026-09-12

- :bug: Stop recreating the iOS WebView after a long background - the WebKit networking-process crash it targeted recovers in place, and every swap leaked the previous WebView (still connected, still writing to IndexedDB) through Capacitor plugin retain cycles
- :bug: Declare the `remote-notification` background mode on iOS so silent pushes reach the app in the background

### v13.86.0 - 2026-09-12

- :rocket: Redesign the Outgoing Sinks model as `ETLEvents` - streaming CoT Features are now delivered as typed `feature` messages
- :tada: Deliver `event:create`, `event:update` & `event:delete` ETL Events for Core Event changes to subscribed Outgoing Layers whose Connection shares a Channel with the Event
- :rocket: Rename the `--no-sinks` CLI flag to `--no-etl-events`
- :tada: Deliver `board:*`, `board:column:*` & `board:event:*` ETL Events for Board, Column & Event placement changes to subscribed Outgoing Layers whose Connection has the Board's Channel active

### v13.85.0 - 2026-09-11

- :bug: Keep the map usable after a background to foreground transition on mobile - iOS kills the WebView storage process while backgrounded and any IndexedDB request in flight wedged the page for good, stalling boot at "Initializing worker" even after a reload
- :rocket: Suspend IndexedDB on both threads while backgrounded, pause the refresh & self CoT timers, keep features arriving over the WebSocket in memory & persist them on resume with a mission resync
- :rocket: Hand the Atlas worker its server URL over `Worker.name` so module evaluation never touches storage & drop the IndexedDB mirror of the URL from boot
- :rocket: Bound every boot stage & probe storage in the worker so a storage wedge surfaces in seconds, reloading once per background on a stall
- :rocket: On foreground after 30s load the app into a fresh WKWebView with its own WKProcessPool instead of reloading in place; Android reloads & recreates the WebView on a lost render process
- :rocket: Remove the in-place resume recovery whose storage probe & reopen were themselves in-flight requests at the worst moment
- :tada: Enable Safari Web Inspector for the iOS app on TestFlight builds
- :rocket: Adopt the UIKit scene-based life cycle on iOS (required to launch when built with the iOS 27 SDK)

### v13.84.2 - 2026-09-11

- :bug: Take status bar height into account when routing component is shown

### v13.84.1 - 2026-09-11

- :rocket: On mobile present a unified top bar
- :bug: Ensure long mission names don't cause overlap over the notification bell
- :bug: Ensure GPS Component doesn't infinitely expand based on callsign name by truncating long callsigns
- :rocket: Change Data Sync icon based on COTAK user feedback

### v13.84.0 - 2026-09-11

- :tada: Add incoming SCIM 2.0 user provisioning at `/api/scim/v2` - an Identity Provider can list, create, update, deactivate & deprovision CloudTAK users with the `userName`, `name`, `displayName` & `active` attributes
- :tada: Accept SCIM 2.0 Groups at `/api/scim/v2/Groups` so Identity Providers that always sync groups (authentik) complete without errors - Groups are not stored, the id encodes the group name
- :tada: Add a SCIM User Provisioning section to the Admin Config page to enable SCIM and set the Bearer Token an Identity Provider must present (`scim::enabled`, `scim::token`)
- :rocket: Add a `disabled` flag to Profiles - a deprovisioned user has their sessions revoked and cannot log in via password, passkey or API token until reactivated
- :rocket: `Profile.auth` is now nullable - a `null` auth marks a user that was provisioned (SCIM) but has never logged in, the TAK certificate is issued on their first password login

### v13.83.1 - 2026-09-10

- :rocket: Add `parent` field to profile overlay for overlay hierarchy and inheritance

### v13.83.0 - 2026-09-10

- :tada: Add a standalone Forms page (`/forms`) for creating, editing & deleting the Core Forms used by Events and Boards, reachable from the Application Switcher
- :rocket: Wrap the Advanced section of the Error popup in the Copy field so long error bodies wrap and can be copied for debugging
- :tada: Complete any Form shared with one of an Event's Channels from the Forms section of the Event view - the Response is linked to the Event
- :rocket: Rebroadcast the Event CoT when an Event is nominated to, moved between or removed from Board Columns - the Map Event view refetches the Event on the new broadcast so its Column status stays current

### v13.82.0 - 2026-09-09

- :arrow_up: Update `@tak-ps/etl` to v10.17.0 for the `group` permission
- :arrow_up: Update `@simplewebauthn/server` to v14 - adds ML-DSA passkey algorithms, existing passkeys are unaffected
- :tada: Add the `group:read` & `group:update` permissions - Connection & Layer tokens must hold them to list & update channels via `/api/marti/group`
- :rocket: Remove `GET /api/connection/:connectionid/channel` in favour of `GET /api/marti/group` - Connection & Layer tokens infer the Connection from the token, User tokens may pass `?connection=<id>` (`0` for the server certificate)

### v13.81.1 - 2026-09-09

- :bug: Ensure Draw Tools is shown instead of GPS component

### v13.81.0 - 2026-09-09

- :tada: Populate Outgoing Layer `subscriptions` from the task Capabilities manifest when a Layer or Outgoing config is created and when the task version changes
- :tada: Show read-only Outgoing subscriptions in the Layer Outgoing Config panel and only offer Exclusion Filters when a `feature` type is subscribed
- :bug: `api/context` now exits with an error when the dump or database load fails instead of starting the dev server on a stale database

### v13.80.0 - 2026-09-09

- :rocket: Update WarnConfiguration component to also ensure base permissions are assigned and be compliant with Google Play store requirements

### v13.79.3 - 2026-09-08

- :bug: Fix white text in light theme

### v13.79.2 - 2026-09-08

- :arrow_up: Update BackgroundGeolocation

### v13.79.1 - 2026-09-07

- :bug: More resilient location reporting after background resume on iOS

### v13.79.0 - 2026-09-07

- :tada: Prelim offline file support
- :tada: Navigation now supports Point features - the `Navigate` button appears on Point CoTs and the routing control draws a straight line from the user's location to the destination, updated as the location changes. The `Reverse Direction` control is hidden in point mode
- :tada: Add `Navigate` buttons to `FeatView` (Overlay/Basemap features) and `QueryView` (Query Mode coordinates) for straight-line navigation to non-CoT locations

### v13.78.2 - 2026-09-03

- :white_check_mark: Increase Test Speed
- :rocket: Add App icon
- :tada: Allow Lasso Select to choose a Data Sync in the Layer Selection dropdown and select its features

### v13.78.1 - 2026-09-03

- :bug: Fix CoT w/ Attachment sharing to Data Sync
- :bug: Map Icon didn't reflect CoT 2525E type if a new type was selected
- :bug: UI tweaks to attachment pane

### v13.78.0 - 2026-09-02

- :tada: Migrate the CloudTAK video player to video.js with WebRTC (WHEP) playback via media-infra as the default for RTSP/RTMP/SRT leases, falling back to HLS. Proxied HLS sources retain HLS as their default
- :rocket: Populate read/write credentials in the WebRTC protocol URL of a lease, consistent with HLS
- :bug: Pause HLS playback while the buffering overlay is shown instead of letting it run the buffer dry, and leave user initiated pauses alone
- :rocket: Detect stalled WebRTC streams via the decoded frame counter & track mute state, falling back to HLS immediately when WebRTC never connects
- :rocket: `API` Return the lease `proxy` source from `/api/video/active` so the player can choose the correct default protocol
- :bug: Always show the Read/Publish selector in the Video Lease modal - SRT URLs differ by mode even when read/write security is disabled

### v13.77.1 - 2026-08-31

- :tada: Introduce fully native background location reporting

### v13.77.0 - 2026-08-31

- :tada: Introduce Offline TileJSON cache

### v13.76.0 - 2026-08-30

- :rocket: Move Attribution into Profile Overlay to further reduce needed API calls on startup
- :rocket: TimeZone corrections for SunCalc - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1686
- :rocket: Use Mission GUID internally when possible
- :arrow_up: Update to latest node-tak which increases the number of native GUID APIs
- :bug: `API` Resolve stored Mission tokens by `mode_id` (GUID) instead of the Mission display name when looking up a user's Data Sync subscription - the web client has passed GUIDs to these endpoints since the route migration so the name lookup never matched
- :rocket: `API` Subscribe user connections to Data Syncs by GUID on connect
- :rocket: `API` Store the TAK Server Mission GUID on Data Syncs (`data.mission_guid`, populated on create & backfilled on next sync) and address the Mission by GUID for all Data Sync, Layer & Asset calls

### v13.75.1 - 2026-08-28

- :rocket: Add Touch Support for Lasso Mode

### v13.75.0 - 2026-08-27

- :tada: Introduce Task Specific UI for ETL Version & Permissions Management

### v13.74.2 - 2026-08-27

- :bug: The user's token should never be saved in the tile URL when creating an overlay from a hosted tileset - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1683

### v13.74.1 - 2026-08-27

- :rocket: Keep profile WS online across brief drops
- :rocket: Add POST location updates to profile service

### v13.74.0 - 2026-08-26

> [!WARNING]
> If Using Connection API Tokens, the PR introduces the first version of API scopes
> Layer ETLs are excempted from this change but connection tokens will need to be updated
> with relevant scopes to continue working

- :rocket: Introduce API Scopes to allow layer API Tokens to make calls to non-layer APIs
- :rocket: Switch to Scalar API Docs which better surface authentication requirements than the earlier swagger UI

### v13.73.1 - 2026-08-26

- :bug: Don't display out of bounds or unknown alt - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1707

### v13.73.0 - 2026-08-26

- :rocket: Introduce consistent puck colours with ATAK

### v13.72.7 - 2026-08-26

- :tada: Introduce Shapefile support for the Events Task

### v13.72.6 - 2026-08-25

- :rocket: Add Admin Hover effect to open Admin Menu
- :rocket: Add Search Bar to Admin Integrations Page
- :rocket: Make Overlays IndexDB backed so they immediately receive updates after an AtlasSync

### v13.72.5 - 2026-08-25

- :rocket: Add database support for outgoing subscription types

### v13.72.4 - 2026-08-25

- :bug: Call `.wrap()` on MapLibre coordinates to ensure +/-180 longitude values are handled correctly along the antimeridian

### v13.72.3 - 2026-08-24

- :rocket: Tie into Certificate.validate in node-tak for certificate validation

### v13.72.2 - 2026-08-24

- :bug: TAK Server HTML error pages (Tomcat "Exception Report" documents) are no longer surfaced verbatim as the error message - the API now returns the human readable `Message` from the page and passes the full plain-text breakdown (status, description & exception trace) through as an optional `details` field on `StandardResponse` which the UI shows in the error modal's "Advanced" dropdown. Requires `@tak-ps/node-tak` with `TAKServerError` support

### v13.72.1 - 2026-08-24

- :bug: Fix Injector Deletion - Closes dfpc-coe/CloudTAK#1687

### v13.72.0 - 2026-08-24

- :tada: Add certificate information to User APIs

### v13.71.0 - 2026-08-24

- :tada: Introduce concept of Forms & requirements on an Event Board column

### v13.70.0 - 2026-08-19

- :tada: Allow a server admin to specify Basemap Favourites
- :rocket: Attempt to refresh config keys once every 24 hours
- :rocket: Additional styling improvements for dark/light modes on mobile

### v13.69.2 - 2026-08-19

- :bug: Reduce time to which maplibre would be refreshed

### v13.69.1 - 2026-08-18

- :rocket: Consistent Modal Colours
- :bug: Consistent GPS fix
- :rocket: Consistent Dropdown Colours

### v13.69.0 - 2026-08-15

- :tada: Allow specifying a feature as a line vs a route on ETL layers - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1666

### v13.68.2 - 2026-08-14

- :bug: Ensure connection permissions are checked when accessing mari endpoints with `?connectmartiion` param
- :bug: Ensure deleted Profile API Tokens can't be used after deletion

### v13.68.1 - 2026-08-13

- :bug: Lock layer.template to false

### v13.68.0 - 2026-08-13

- :tada: Add shared `ScheduleInput` component with Rate/Cron modes, presets, live human-readable descriptions & inline validation - used by Layer Creation & Layer Incoming Config in place of free-text cron inputs
- :rocket: Merge the Layer Creation capabilities form into the `LayerStaticCapabilities` component behind a `disabled` prop - Layer Creation & the Admin Integrations version view now share one component
- :bug: Layer Incoming Config no longer seeds a bare cron expression (`0/15 * * * ? *`) that the API's schedule validation rejects - toggling Scheduled Runs on now seeds `rate(5 minutes)`
- :bug: Fix render error in the Multiple Feature Map Popup when clicking overlapping KML/imported overlay features - icon derivation no longer assumes a CoT `type` property is present
- :tada: Layer Creation UI now surfaces the Task Capabilities document, allowing Compute, Permissions, Schedule, Webhook & Outgoing settings to be applied at creation time
- :tada: `POST /connection/:connectionid/layer` now accepts optional `incoming` & `outgoing` config so the initial deploy includes them
- :tada: Admin Layers can now be created directly via `POST /connection/0/layer` & the `/connection/0/layer/new` UI
- :rocket: Remove the ETL Layer Template concept from the UI & API - `GET/POST /api/template` endpoints, the `layers.template` column & Templated Creation UI are removed
- :white_check_mark: Add Layer creation tests covering incoming/outgoing config, invalid cron rejection & Admin Layer creation

### v13.67.2 - 2026-08-12

- :rocket: Cleanup Web Base Interfaces

### v13.67.1 - 2026-08-11

- :bug: Introduce per-feature parsing when calling Mission Layers API to avoid a single malformed feature from preventing the entire layer from being returned

### v13.67.0 - 2026-08-11

- :tada: Introduce basic PlayWright tests
- :tada: Introduce Permissions storage on layer table
- :rocket: Consistent `6px` border radius on UI components
- :rocket: Update MultiSelect component to use new floating pane style

### v13.66.1 - 2026-08-10

- :bug: Fix 2525E display in Data Sync Missions
- :rocket: Allow deleting features from the Mission Layers Menu
- :rocket: Allow viewing info from the Mission Layers Menu

### v13.66.0 - 2026-08-10

- :tada: Allow ECR layers to register a static capabilites document as part of the OCI manifest

### v13.65.3 - 2026-08-10

- :bug: Avoid duplicate location watcher to prevent overheating on mobile devices

### v13.65.2 - 2026-08-10

- :bug: Ensure a single poisoned icon can't break server launch - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1623
- :bug: Fix underlying non-conformant PNG files in CloudTAK-Data

### v13.65.1 - 2026-08-09

- :bug: Ensure style properties aren't submitted for self CoT - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1643
- :Rocket: Migrate to FMP4 & surface error messages - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1641

### v13.65.0 - 2026-08-09

- :tada: Introduce spreadsheet view in Event Board

### v13.64.0 - 2026-08-09

- :rocket: Introduce concept of constrained network environments via CapAwesome plugin

### v13.63.0 - 2026-08-07

- :tada: Introduce concept of CoreDevice to augment CoreEvent data structure
- :bug: Fix feature display with use of `maxzoom` limitation - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1642

### v13.62.0 - 2026-08-05

- :tada: Introduce Event Board

### v13.61.0 - 2026-08-04

- :bug: Perform a full map re-render when app is foregrounded

### v13.60.1 - 2026-08-04

- :rocket: Sync Versions

### v13.60.0 - 2026-08-04

- :rocket: Consistent Menu Styling

### v13.59.2 - 2026-08-03

- :rocket: Consistent Menu Styling

### v13.59.1 - 2026-08-02

- :bug: Reintroduce schedule based Mission rendering checks as a fallback

### v13.59.0 - 2026-08-02

- :tada: Introduce Core Event data types

### v13.58.0 - 2026-08-01

- :rocket: Use the Admin Cert to sync upstream group/channel information into new Group/Channels

### v13.57.4 - 2026-08-01

- :arrow_up: Update all Capacitor Dependencies

### v13.57.3 - 2026-07-31

- :bug: Fix WebSocket Disconnection Bug

### v13.57.2 - 2026-07-29

- :bug: Replenish the `VideoPlayer` retry budget after sustained playback, so a long running Video Wall tile is no longer permanently retired by a few unrelated stream errors spread across a session

### v13.57.1 - 2026-07-29

- :arrow_up: Update DockerCompose MediaInfra image

### v13.57.0 - 2026-07-28

- :tada: Introduce Admin support for Core Events
- :rocket: Remove unused `core_incident` table
- :rocket: Fix bug where large number of feature insertions would cause postgres to reject insert by inserting in batches

### v13.56.2 - 2026-07-27

- :bug: Fix Mission Token handling in `Subscription.update` - tokens were written to the user JWT field instead of `missiontoken`, never persisted, and never propagated to the Log/Change/Contents/Feature/Layer sub-stores, causing persistent 401s on password-protected Data Syncs
- :bug: Fix Active Mission hijacking feature filing - updates to features belonging to other subscribed missions were refiled (and re-published to the TAK Server if authored) into the Active Mission; the feature's own mission now takes precedence
- :bug: Fix Mission file uploads sending the CloudTAK JWT as the `MissionAuthorization` header instead of the Mission Token, breaking uploads to protected missions

### v13.56.1 - 2026-07-27

- :bug: Fix Mission Contents schema for API

### v13.56.0 - 2026-07-25

- :tada: Introduce Mission/Data-Sync layer editing
- :rocket: Add Routing persistence so reloads don't stop routing
- :bug: Allow Routing on Mission/Data Sync routes
- :rocket: Include Battery Info in Self-SA Message

### v13.55.0 - 2026-07-25

- :arrow_up: Update MediaInfra@9.8

### v13.54.3 - 2026-07-25

- :rocket: Migrate the feature sidebar from a custom div to MenuTemplate for consistent mobile UI

### v13.54.2 - 2026-07-24

- :bug: Fix lints and checks

### v13.54.1 - 2026-07-24

- :bug: Fix bug in nginx tests

### v13.54.0 - 2026-07-24

- :rocket: Allow changing CSP behavior in nginx via `NGINX_CSP_<directive>` environment variables
- :bug: Improved iOS resume behavior

### v13.53.2 - 2026-07-24

= :bug: TileJSON@3 supports a 3rd zoom value in the `center` field

### v13.53.1 - 2026-07-24

- :arrow_up: Update Alpine to 3.24

### v13.53.0 - 2026-07-24

- :tada: Introduce Battery Charging State
- :rocket: Introduce Profile Config option for Wake Lock - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1600
- :tada: Add support for copying features to the clipboard in GeoJSON format
- :tada: Add support for pasting features from clipboard onto the map in GeoJSON format
- :rocket: Allow changing Min/Max Desired count for Stateless API Service
- :rocket: Merge Unit Status into 2525E PropertyType for better visibility and filtering of Unit Status in the Feature Type Editor

### v13.52.1 - 2026-07-23

- :bug: Ensure draw modes are reactive for consistent Draw Tools popup
- :rocket: Update iOS XCode version on new CloudTAK release

### v13.52.0 - 2026-07-23

- :tada: Add `GET /api/type/2525e` endpoint exposing the MIL-STD-2525E Symbol Sets & Symbols via the `milstandard-e` package
- :tada: Add `GET /api/type/2525e/:sidc` endpoint returning metadata (name, remarks, symbolset) for a given numeric SIDC
- :tada: Add a 2525B/2525E standard toggle to the Feature Type editor - 2525E symbols are selected by numeric SIDC & rendered via `milsymbol`
- :tada: 2525E symbols are browsed as a drill-down tree (Symbol Set => Entity => Entity Type => Entity Subtype) with breadcrumb navigation - typing a filter switches to a flat search across all Symbol Sets
- :rocket: `GET /api/type/2525e` is hierarchy-aware - a `parent` Entity Code query param lists children & items carry `children` counts and a leaf `title`
- :rocket: Hide the 2525B tab in the Feature Type editor once a Feature carries a 2525E type
- :tada: Treat 2525D/2525E numeric SIDCs on the Feature `type` property as first-class - `node-cot@14.47` maps them to a basic CoT type + `__milicon` detail at the CoT boundary
- :tada: Surface the `milicon` SIDC of augmented CoTs as the Feature `type` in the Profile WebSocket feed & the Web Map
- :tada: Render SIDC-typed Features as military symbols on the map & show Unit Information for them (replaces the previous numeric `milsym` rendering path)
- :tada: Default point creation (Draw Point, Coordinate Entry, Default Point Type setting) to 2525E Land Unit SIDCs where possible - `u-d-p` Custom Points & Spotted Map Items retain their traditional CoT types
- :rocket: Augment CoTs flowing through TAK Connections with a 2525D `__milicon` detail derived from their CoT type
- :bug: Fix the Feature Type editor panel rendering with its top cut off under the type label - an autofocused filter input scrolled the collapsed slidedown content
- :bug: Keep the Feature Type editor open when a type is selected - it was remounting (and collapsing) on every type change as it was keyed on the type property
- :arrow_up: Update `@tak-ps/node-cot` to `^14.47.0`
- :arrow_up: Update `@tak-ps/vue-tabler` to `^5.1.0` - the Feature Type editor slidedown now only collapses explicitly; other `clickAnywhereExpand` slidedowns opt into `clickAnywhereCollapse` to retain their previous toggle behavior

### v13.51.0 - 2026-07-18

- :tada: Implement the Video Wall - a full-page grid of a user's saved video streams with drag & drop re-ordering, dynamic resizing & removal
- :tada: Add a "Push to Video Wall" button to the Floating Video Pane which saves the stream to the wall & opens (or notifies) the Video Wall tab
- :tada: Persist Video Wall placement in the `profile_videos` table via a new `position` column & `PATCH /api/profile/video/:id` endpoint
- :tada: `POST /api/profile/video` now accepts a raw stream `url` - resolving it to an existing Video Lease or creating a user-owned proxy lease
- :rocket: Extract a unified `VideoPlayer` component (hls.js) shared by the Floating Video Pane & the Video Wall
- :white_check_mark: Add tests covering Profile Video creation from leases & URLs, placement updates & deletion

### v13.50.0 - 2026-07-17

- :bug: Delete Connection Features related to a layer if the layer is deleted - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1594
- :bug: Increase event worker memory to handle PDF imports reliably
- :bug: Surface OOM errors in shell calls more reliably
- :bug: Fix other instances of DELETE endpoints throwing 5xx errors due to database relations

### v13.49.0 - 2026-07-16

- :rocket: Switch to using Filter Logs endpoint which allows displaying logs across log streams

### v13.48.0 - 2026-07-16

- :rocket: Avoid calling features API on every reload
- :rocket: Immediatey render all local data on reload

### v13.47.2 - 2026-07-16

- :rocket: Ensure floating pane position doesn't overlap other UI components by default

### v13.47.1 - 2026-07-15

- :bug: Fix password protected Data Sync password input

### v13.47.0 - 2026-07-15

- :tada: Ability to change Mission Sync role
- :tada: Allow Connection/Layers to create Core Events
- :rocket: Rename `--no-<type>` flags for consistently
- :tada: Add `--no-connections` dev flag to disable connecting TAK with ETL connections
- :rocket: Throw human readable name on unique constraint in connection name - Closes: https://github.com/dfpc-coe/CloudTAK/issues/619
- :rocket: Custom Task Type dropdown that supports search

### v13.46.0 - 2026-07-14

- :rocket: Remove Mission Feature listing from overlay menu in favour of a single source of truth in the mission features menu
- :rocket: Improve speed of adding large number of features by skipping rendering until all features have been added
- :rocket: Use white text on incoming chat messages regardless of theme
- :rocket: Add Search Input to Draw Tools dropdown menu and migrate it to be programatically scaffolded from an array of values to support search
- :tada: Introduce new CoreEvent table and assoc.
- :bug: Fix vertical line in TablerInput when using a pre or post icon which was visually intrusive
- :rocket: Add ability to Filter by Active or Inactive channel in MenuChannels
- :arrow_up: Update to Pinia v4

### v13.45.1 - 2026-07-14

- :rocket: Add loading states to the Map Loading screen

### v13.45.0 - 2026-07-13

- :tada: Split server into `stateful` (hub) and `stateless` (api) modes to support independent ECS service deployment
- :tada: Route all stateful interactions through a `HubClient` interface, decoupling stateless routes from direct connection state
- :rocket: Split `Config` into separate `ConfigStateful` and `ConfigStateless` classes
- :rocket: Wire up stateful RPC endpoints to `batch-schema` framework
- :rocket: Harden stateful service CloudFormation stack
- :rocket: Replace internal `sleep` utility with native `node:timers/promises` `setTimeout`

### v13.44.0 - 2026-07-13

- :rocket: Migrate away from async style missinge event and to icon missing callback with async support

### v13.43.0 - 2026-07-13

- :tada: Introduce MapLibre global state so that styles can react to Application State
- :rocket: Make shared panel class for more visually appealing FloatingPanes

### v13.42.0 - 2026-07-10

- :rocket: Reduce stateful internals in favour of using stateless or cloudTAK database backed calls

### v13.41.1 - 2026-07-10

- :bug: Fix map loading regression which would prevent plugin loading
- :bug: Fix broken HTML in remarks/description content - Fixes: https://github.com/dfpc-coe/CloudTAK/issues/1565

### v13.41.0 - 2026-07-10

- :rocket: Send Phone Number in CoT message if set - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1568

### v13.40.0 - 2026-07-10

- :bug: Tie loading state to end on `load` event instead of `idle` as immediate features can prevent `idle` state
- :rocket: Immediately show local Data Sync features (and then request a refresh) if they are available locally
- :rocket: Remove "Your Features" tree from the overlay menu now that it is surfaced via MenuFeatures

### v13.39.0 - 2026-07-08

- :rocket: Replace the `@openaddresses/batch-alarms` dependency with in-repo `cloudformation/lib/alarms.ts` & `cloudformation/lib/dashboard.ts`
- :tada: Show a red threshold line on the CPU & Memory dashboard widgets indicating the value the utilization alarms are set to

### v13.38.0 - 2026-07-08

- :bug: Ensure Icons change is CoTView uid changes
- :rocket: Consolidate Palettes into a single feature list on the Mission Template for future introduction as "suggested features" when in a data sync context with an assigned mission template
- :rocket: Continue to extend FCM support

### v13.37.0 - 2026-07-07

- :bug: Reject the WebSocket upgrade with an HTTP 401 during the handshake when the connection token is invalid or expired, instead of accepting then closing - the client previously fired its `open` handler (and a full data resync) against a dead session
- :bug: Fix `AtlasConnection.reconnect()` racing its own `close` handler into opening two concurrent WebSockets
- :bug: Apply linear backoff (5s increments, capped at 30s) to Atlas WebSocket reconnect attempts instead of reconnecting immediately in a tight loop
- :bug: Stop reconnecting the Atlas WebSocket once the server rejects the client's auth token, and propagate the failure to the main thread so the user's dead session is cleared and they are routed to `/login` (local database is preserved)
- :tada: Warn the user ~30 minutes before their session token expires, with a banner to sign back in before it lapses
- :white_check_mark: Add `websocket-auth.srv.test.ts` covering WebSocket upgrade rejection/acceptance based on token validity

### v13.36.2 - 2026-07-07

- :white_check_mark: Use non-standard ports for API server when running tests so they can run when alongside a dev server
- :white_check_mark: Use non-standard ports for Mock TAK Server when running tests so they can run when alongside a dev server
- :white_check_mark: Cache PKI certs to avoid OpenSSL overhead when running tests
- :white_check_mark: TRUNCATE instead of DROP postgres tables in test runner

### v13.36.1 - 2026-07-07

- :bug: Fix TS enum compilation in Events Task

### v13.36.0 - 2026-07-07

- :bug: detect and throw an error if the user attempts to download a file and the tak server 404's
- :bug: Detect invalid Zip files within a Data Package in the events task
- :bug: Create new togeojson library using @tak-ps/xml-js for more lenient XML parsing

### v13.35.0 - 2026-07-06

- :rocket: Introduce `parent` field on basemap

### v13.34.2 - 2026-07-06

- :white_check_mark: Update Batch Schema and Batch Generic for 1.6x API perf increase

### v13.34.1 - 2026-07-06

- :white_check_mark: Add complete CodeCov coverage upload

### v13.34.0 - 2026-07-05

- :rocket: Move initial default basemap creation from the frontend map load to backend user provisioning - new users get a Basemap ProfileOverlay (from `map::basemap` config if set and existing, otherwise the first visible server raster basemap) before login succeeds
- :rocket: `PUT /api/config` now rejects a `map::basemap` value that references a non-existent Basemap or one that is not a visible, non-overlay Server Basemap
- :white_check_mark: Add `profile-default-basemap.srv.test.ts` covering configured, fallback, and validation flows

### v13.33.1 - 2026-07-05

- :rocket: update internal type defs
- :arrow_up: Update Maplibre to 6.0-rel20
- :arrow_up: Update CapGo Background Geolocation

### v13.33.0 - 2026-07-05

- :tada: Add support for Chat Receipt CoTs (`b-t-f-d` Delivery, `b-t-f-r` Read, `b-t-f-p` Pending, `b-t-f-s` Delivery Failure) received via the Connection Pool - receipts now update the delivery status of the original message
- :bug: Chat Receipts no longer overwrite the original message with an empty string
- :tada: Chat UI now shows message delivery status (Sending, Sent to Server, Delivered, Read, Pending, Failed) on sent messages in both Direct Chat & Data Sync Chat
- :bug: Chat messages are now reliably ordered oldest to most recent - mixed Postgres/ISO 8601 timestamp formats previously caused out-of-order messages
- :bug: Data Sync Chat messages sent from CloudTAK are no longer duplicated when they are re-fetched from the Mission
- :white_check_mark: Add Chat Receipt E2E tests

### v13.32.0 - 2026-07-02

- :rocket: Improve Server Selection resilience on first boot which would sometimes hang
- :rocket: Fix Chat Message UI to ensure input is locked to bottom of pane

### v13.31.0 - 2026-07-02

- :tada: Introduce internal client synchronization
- :rocket: Introduce Multi Select -> radial Clicks - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1498

### v13.30.1 - 2026-07-02

- :rocket: Enable additional debug information when node-cot receives an unparsable XML document
- :rocket: Loading improvements to Admin Layer Management

### v13.30.0 - 2026-07-02

- :rocket: Simplify the Service Worker Handling
- :bug: Ensure service worker is still loaded if the window#load event has already fired

### v13.29.0 - 2026-07-01

- :rocket: Migrate Menu & Admin to use StandardItem Import
- :tada: Allow admins to view import failure reasons & outputs
- :rocket: Create StandardItem Error for more compact error viewing in the new Admin Health Tab

### v13.28.2 - 2026-07-01

- :bug: A bug in a critical `xml-js` library used for serializing and deserializing XML did not encode attribute values other than `"`

### v13.28.1 - 2026-07-01

- :bug: Output Worker Assets to vite manifest to ensure they are cached by the ServiceWorker

### v13.28.0 - 2026-07-01

- :bug: Fix video lease `POST` failing with `403 Unsafe URL: hostname resolves to blocked IP` when proxying a video source on a private network. Added a `media::proxy::allow` admin config of trusted proxy source hostnames/origins that are concatenated into the SSRF allow-list, editable from the Media Server admin config
- :tada: Add turn-by-route navigation: a new `lib/routing` MapLibre control snaps the user's location to a TAK Route (`b-m-r`) with Turf `nearestPointOnLine`, drawing a connector to the line and highlighting the remaining segment to the destination
- :tada: Add a `Navigate` button to Route features in `CoTView` and a `Navigating` banner showing current speed, distance/ETA and the ability to reverse the navigation direction
- :tada: Add a `Convert to Route` transform to `CoTView` that converts a LineString feature into a TAK Route (`b-m-r`)

### v13.27.0 - 2026-06-30

- :rocket: Move Web Plugin installation logic into `api/bin/plugin.ts`, run within the self-contained Docker build
- :rocket: Sync `<plugin>/public/` static assets into the CloudTAK Vite `public/` directory without allowing core assets to be overwritten

### v13.26.2 - 2026-06-30

- :bug: Video Property wasn't in use in the CoTView component
- :bug: Don't allow the user to accidently submit mutiple basemaps (as basemaps can't be deleted)
- :bug: Automatically remove extra basemaps via a database migration
- :bug: Ensure the notification panel doesn't overflow the browser
- :bug: Ensure user's connections can't connect twice

### v13.26.1 - 2026-06-30

- :bug: Ensure changing servers resets the current branding/app store
- :bug: Ensure the Passkey button is hidden on mobile as it is not yet supported

### v13.26.0 - 2026-06-30

- :tada: Internal Error reporting API and UI for administrators to view and manage user device error reports
- :rocket: Associate error reports with the originating login session and support deleting errors by individual log, session, username, or all
- :rocket: Convert login session identifiers to UUIDs

### v13.25.5 - 2026-06-30

- :rocket: Introduce CapGo Live Update support on mobile

### v13.25.4 - 2026-06-29

- :rocket: Improve internal DexieDB database transaction handling

### v13.25.3 - 2026-06-29

- :rocket: Improve internal DexieDB database transaction handling

### v13.25.2 - 2026-06-29

- :rocket: Hide the accuracy ring if the user is using Preset Location mode
- :rocket: Ensure the user can't select the user menu

### v13.25.1 - 2026-06-28

- :bug: Fix release actions

### v13.25.0 - 2026-06-28

- :bug: Allow configured VideoURL in SafeURL exception list
- :tada: Redesigned geolocate control with real-time compass readings
- :rocket: Migrate Session IDs to UUIDs for use as deviceIDs
- :rocket visual changes to map controls

### v13.24.0 - 2026-06-26

- :tada: Permissions prompt for Firebase Notifications
- :rocket: Hide style related properties - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1489

### v13.23.1 - 2026-06-26

- :bug: Ensure non-CloudTAK assets don't result in a cache invalidation

### v13.23.0 - 2026-06-26

- :bug: Remove UTF Control Characters when parsing KML input
- :tada: Add local CLI for debugging import files

### v13.22.2 - 2026-06-25

- :bug: Styled features are geojson features and should not have XML escaped characters in their human readable properties. This lead to a bug where CloudTAK would detect a mission change as the escaped XML did not match the unescaped XML returned by TAK server, resulting in a constant barrage of change messages.

### v13.22.1 - 2026-06-25

- :arrow_up: Update node-ssrf@1.5

### v13.22.0 - 2026-06-25

- :rocket: Allow an admin to puase the Admin Server Connection

### v13.21.1 - 2026-06-24

- :bug: Ensure DNS entries in the allow list are resolved to also allow their IPs
- :bug: Ensure Data Sync list errors are cleared if the user refreshes

### v13.21.0 - 2026-06-24

- :bug: Ensure Welcome Banner can be set and closed

### v13.20.0 - 2026-06-23

- :tada: Allow Admin Connections to utilize connection APIs and have associated layers
- :tada: Add UI and backend routes for supporting paging notification settings
- :rocket: Update Capacitor Network
- :rocket: Allow editing Mission Log keywords

### v13.19.1 - 2026-06-22

- :bug: Fix `vector_layers` field not being proxied for PMTiles Layers

### v13.19.0 - 2026-06-21

- :tada: Introduce Deleted Features retention policy
- :rocket: Introduce database support for Overlay Parent relationships
- :rocket: Rewrite Data Sync Log Keyword Component for more intuitive keyword additional and removal
- :rocket: Use SearchSortFilter component for displaying Data Syncs and Logs
- :rocket: Introduce AWS Mail Manager for outgoing email

### v13.18.1 - 2026-06-17

- :bug: Ensure folder feature delete works correctly - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1499
- :bug: Fix track loading error - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1503

### v13.18.0 - 2026-06-16

- :rocket: Migrate to use liveQuery for Mission Features - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1495
- :rocket: Introduce high level subscription_layers database
- :rocket: Migrate Mission List to generic PathBrowser

### v13.17.0 - 2026-06-15

- :tada: First pass at unified feature API that inherits BaseInterface
- :rocket: Rewrite to session handling to avoid nuking the database unless the user explicitly logs out.

### v13.16.1 - 2026-06-14

- :rocket: Hide cursor coordinates on mobile

### v13.16.0 - 2026-06-14

- :rocket: Redesign Menu System so that MenuTemplate owns the entire styling system including Modal creation. This leads to more compact menus when on mobile
- :bug: Ensure scroll within menu can see all components - Ref: https://github.com/dfpc-coe/CloudTAK/issues/1491
- :bug: Move Coordinate Copy into dropdown on mobile to ensure it can be clicked if on a phone with aggresive corner cutouts

### v13.15.0 - 2026-06-13

- :rocket: Add altitude accuracy, speed, bearing to Background Location API
- :rocket: Seperate out reverse APIs to allow responses to return as they finish on the server instead of a single response type holding up then entire payload
- :rocket: Add support for Rad Dose selection in the UI
- :rocket: Redesign Callsign & Device Preferences and Display Preferences menus to use StandardItem and support auto-save

### v13.14.1 - 2026-06-13

- :bug: Fix consistent version updates - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1479
- :bug: Fix parsing of some ATAK created data objects - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1485

### v13.14.0 - 2026-06-12

- :tada: Add support for visualizing Radiation Data on CoT Features
- :tada: Add support for visualizing Chemical Data on CoT Features
- :tada: Add support for visualizing Bio Data on CoT Features

### v13.13.0 - 2026-06-12

- :rocket: Consolidate TileJSON Type to a single Type Definition
- :rocket: Remove unused Connection Data TileJSON support (the service hasn't returned actual tiles in > 1yr)
- :rocket: proxy tilejson calls to enure they work on mobile

### v13.12.0 - 2026-06-10

- :tada: Make an Admin Connection to the TAK Server for future configuration-free ETLs
- :bug: Fix edge case where initial loading would hang when in iOS mode
- :bug: Dynamic Origin in CORS for iOS apps to be able to load overlays
- :rocket: Continue migrating from std() to server()

### v13.11.4 - 2026-06-09

- :bug: The move to use teleport broke some implicit size rules on dropdowns - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1477
- :bug: Ensure Dropdowns don't close if they require multiple click events before a submission step

### v13.11.3 - 2026-06-08

- :rocket: Allow Mobile CORS

### v13.11.2 - 2026-06-08

- :rocket: Continue to migrate the Web project to use server instead of std for stronger type safety
- :rocket: Set Iconset updated value when a child icon is mutated
- :rocket: Add high level stats to "Tasked Personnel" Section

### v13.11.1 - 2026-06-08

- :bug: Allow a string or number server version when adding ESRI overlays - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1474

### v13.11.0 - 2026-06-08

- :rocket: Ensure the user is prompted to allow background location updates
- :rocket: Simplify use of background location reporting API to avoid need for IndexDB calls
- :bug: Fixes dropdowns getting places behind GPU Canvas for maplibre by using the same teleport style for dropdiowns as is already used for modals - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1473
- :bug: Continued improvements to Data Sync handling when they are deleted or access is removed upstream

### v13.10.1 - 2026-06-08

- :bug: Fix failing PMTiles Test

### v13.10.0 - 2026-06-07

- :tada: Allow users to see their Login Sessions

### v13.9.0 - 2026-06-07

- :tada: Use customer provided logo for generating PWA logos

### v13.7.0 - 2026-06-07

- :rocket: Allow downloading PMTiles files from the Profile Files pane
- :bug: Fix issue where an MBTiles would be generated instead of a PMTiles output
- :rocket: Migrate Data Sync Subscription manager to be type safe
- :rocket: Support `any` orientation when running as a PWA - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1469

### v13.6.0 - 2026-06-05

- :bug: More strictly parse incoming URLs to further protect against an SSRF attack
- :bug: Hardcode Client CoT Type

### v13.5.0 - 2026-06-02

- :tada: Add Background Location support when running in an iOS context
- :rocket: Add Feature sorting in Menu Features - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1465
- :rocket: Add Raster/Vector parsing for MapServer Sources - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1466

### v13.5.0 - 2026-06-01

- :rocket: Add sticky menu to deleted features - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1452
- :tada: Add FCM token storage and Firebase Messaging support for the iOS app
- :tada: Add overlay base classes and ProfileOverlay storage, and migrate overlay sync/removal flows onto the new model
- :rocket: Centralize iconset operations with delete, download, live list, and runtime token handling
- :rocket: Improve compact menu behavior with sticky controls, reduced overflow, and cleaner layout handling
- :rocket: Clean up native device permissions and Capacitor API calls
- :rocket: Simplify Atlas icon handling and remove unused Atlas icon code
- :rocket: Migrate geospatial task Dockerfiles to OSGeo GDAL base images
- :bug: Restore snapping behavior and fix visibility eye controls
- :white_check_mark: Update event worker tests
- :arrow_up: Update core dependencies and ESLint rules

### v13.4.0 - 2026-05-26

- :tada: Add initial capacitor project for iOS
- :tada: Implement new serverURL handling to allow the Web UI to point at a CloudTAK server that is not on it's origin
- :rocket: Migrate a significant amount of `std()` API calls to use `server()` for strong typing

### v13.3.0 - 2026-05-22

- :rocket: Allow an API user to set contentHashes or entryUid - Closes: https://github.com/dfpc-coe/CloudTAK/pull/1441

### v13.2.0 - 2026-05-22

- :rocket: Hide Copy button on Cursor Coordinates - Closes: #1450
- :rocket: Add Style Lints for all backend components

### v13.1.1 - 2026-05-21

- :bug: CSP rules prevented `blob:` loaded images

### v13.1.0 - 2026-05-21

- :tada: Update CoTView to use a new Offline native Icon Selection component
- :rocket: Update MenuIconsets to be fully offline
- :rocket: Add inline error message if an icon cannot be found
- :bug: Fix 2525C icons displaying in the UI

### v13.0.2 - 2026-05-20

- :bug: Ensure Derived-Types is present in PMTiles Dockerfile Context

### v13.0.1 - 2026-05-20

- :bug: Add `application-autoscaling.amazonaws.com` Service Role as it is not included in the AWS GovCloud Partition

### v13.0.0 - 2026-05-20

> [!WARNING]
> If running CloudTAK in an AWS environment with supplied CloudFormation Templates,
> the deploy must be conducted in two steps due to the migration of API Gateway from
> V1 to V2
>
> Comment out the PMTiles object in `cloudformation/CloudTAK.template.js`
> Deploy with deploy update <stackname>
> Uncomment the PMTiles object in `cloudformation/CloudTAK.template.js`
> Deploy with deploy update <stackname>
>
> Note all ETLs that use `etl-base` must be updated to `>= 10.6.0`
>
> Breaking Changes:
> - `v12.85.0` Moved the Layer Incoming `groups` property to the Style Object for increased flexibility in desination management
>   This array has been retained but in the next major release it will be removed
> - `v12.115.0` Added the ability to set Basemap Protocol with the default being zxy. This will be a required field in v13
> - `v12.126.0` Migrate to the base `/api/config` -> `/api/config/group` will be retired in the next major version


- :rocket: Bind internal dockerfile services to localhost
- :tada: Add initial elevation API Endpoints in the PMTiles Service
- :tada: Move Palette options to exist under the Mission Template section
- :tada: Add support for storing `encoding` in a Basemap Terrain entry
- :rocket: Surface custom tileSize when parsing from a remote TileJSON
- :bug: Fix generation of Maroon Contact Colour - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1442
- :rocket: Allow Admins to delete any Video Lease - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1438
- :tada: Allow Admins to choose a default terrain source
- :rocket: Improve consistency of BasemapSelect component

### v12.138.2 - 2026-05-03

- :arrow_up: Update TerraDraw and Core Deps
- :rocket: Reset Basemap Visibility on change - Closes: #1433

### v12.138.1 - 2026-04-29

- :bug: Fix `name` field of iconsets imported via old importer

### v12.138.0 - 2026-04-29

- :rocket: Add automatic events scaling in AWS environments
- :rocket: More tightly scope S3 Access permissions

### v12.137.0 - 2026-04-28

- :rocket: Allow modifying circles by parametric editing of the radius and center point for better mobile support
- :bug: Add `cloudformation:ListStacks` for ETL Dashboard

### v12.136.0 - 2026-04-28

- :bug: AWS released an incompatible xm-builder version: Ref: https://github.com/aws/aws-sdk-js-v3/issues/7967

### v12.135.0 - 2026-04-28

- :tada: Introduce CapacitorJS to allow for native mobile builds of CloudTAK
- :arrow_up: Remove `showdown` in VueTabler in favor of marked for better performance and security
- :arrow_up: Remove `moment` in favour of native `Date` and `Intl` APIs for better performance and smaller bundle size
- :rocket: Show an expiry and near expiry badge on the Admin Connections page
- :rocket: Migrate numerous `std()` calls to `server()` for stronger typed network IO
- :rocket: Compute `enable_geofence` option in database for more efficient geofence lookup
- :rocket: Sync Geofences with Tile38 Server if it is connected

### v12.134.0 - 2026-04-24

- :tada: Allow editing group membership for Data Packages
- :rocket: Use consistent Inline* components for editing common properties
- :bug: Ensure Content-Type is set on private file shares - Closes: https://github.com/dfpc-coe/CloudTAK/pull/1423 Closes: https://github.com/dfpc-coe/CloudTAK/issues/1421

### v12.133.0 - 2026-04-24

- :rocket: Fix bugs in spritesheet loading
- :rocket: Allow editing keywords in a Mission
- :bug: Fix bug related to importing XML documents
- :tada: Allow changing channels on a mission sync

### v12.132.0 - 2026-04-23

- :bug: Fix Service Worker Upgrade notification persisting after upgrade until hard refresh
- :tada: Rewrite the Admin tasks API to combine hosted versions and deployment info as well as ETL config
- :rocket: Allow downloading ETL Config to a JSON file
- :rocket: Allow uploading ETL Config from a JSON file

### v12.131.0 - 2026-04-23

- :bug: Fix bug where service worker could become corrupted and prevent an update
- :bug: Fix bug where default icons could fail to load

### v12.130.0 - 2026-04-22

- :rocket: Store Icons offline for 2-3x faster reload time

### v12.129.0 - 2026-04-21

- :rocket: Load Data Sync asynchronously when loading main map
- :bug: Fix task selection when creating an ETL Layer

### v12.128.0 - 2026-04-21

- :rocket: Add ability to edit Data Package keywords and hash
- :tada: Add ability to share profile files with other users
- :rocket: Improve Folder Management of Features Menu
- :tada: Add Folder Management of Files Menu
- :rocket: Add Generic Folder Management Component
- :bug: Improve large file handling support
- :bug: Fix Service Worker Update message on Admin Console

### v12.127.3 - 2026-04-19

- :rocket: Fix version mismatch

### v12.127.2 - 2026-04-19

- :rocket: Increase supported filesize to 5gb.
- :rocket: Fix MaxZoom support in MBTiles output

### v12.127.1 - 2026-04-19

- :rocket: Predetermine input resolution before creating MBTiles to prevent over-resolution errors
- :rocket: Increase protection from path traversal attacks in the events server

### v12.127.0 - 2026-04-18

- :tada: Add GPS coordinate source toggle to bottom bar coordinate display
- :rocket: Migrate badges across menus to TablerBadge component
- :rocket: Improve icon thumbnail styling consistency across Icon views
- :bug: Improve large file upload reliability with extended proxy timeouts and error handling

### v12.126.0 - 2026-04-17

- :bug: Fix flashing icon that occurred if an archived feature had a custom icon
- :rocket: Fix badges in overlay menu that were not readable in light mode
- :rocket: Reduce size of resize handle for Main Menu and style dynamically based on light/dark mode
- :rocket: Add Check Icon to finish drawing for better UX with new users

### v12.125.0 - 2026-04-15

- :tada: Sketch out initial Geofence Connection Manager
- :bug: fix white on white text in new light mode

### v12.124.1 - 2026-04-15

- :bug: Update Color in initial Modal to match color scheme

### v12.124.0 - 2026-04-14

- :arrow_up: Update core deps to reduce dependency use
- :rocket: Add additional Events permissions in CloudFormation
- :rocket: Add Stack Deployment status to Admin Layer panel
- :bug: Fix CoTView Overflow in UI

### v12.123.0 - 2026-04-13

- :tada: Allow signing in with Passkeys
- :rocket: Support session Management
- :tada: Allow setting a chat message retention schedule - Closes https://github.com/dfpc-coe/CloudTAK/issues/978
- :tada: Allow setting an import retention scedule
- :tada: Add initial support for session management

### v12.122.0 - 2026-04-10

- :rocket: Update to consistently use the new TablerPillButton to ensure unique ID usage
- :rocket: Continue to migrate components to pure typescript

### v12.121.0 - 2026-04-09

- :tada: Introduce unified Layer Update Management Tool

### v12.120.0 - 2026-04-08

- :rocket: Continue to improve Server Worker Replacement Behavior
- :tada: Allow administrators to set External Application URLs

### v12.119.1 - 2026-04-07

- :bug: Fix missing icon
- :bug: The use of the CSS invert combined with the Modal which relocates the div to the top level App.vue resulted in a full UI inversion

### v12.119.0 - 2026-04-07

- :bug: Ensure that downloaded attachments are not only displayed correctly but downloaded via the download manager and not just opened in a new tab - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1391
- :bug: Don't infinitely create alerts when a user activates the alert functionality
- :bug: Don't infinitely show toasts when a user activates the alert functionality
- :rocket: Show a nice pulsing alert icon when an alert is present in the notifications list

### v12.118.0 - 2026-04-07

- :tada: Allow saving preferred coordinate system
- :rocket: Optimize bottom bar for mobile experience
- :rocket: Allow rapidly changing coordinate system via Cursor Coordinate Menu
- :rocket: Show location accuracy in bottom bar
- :rocket: Allow entering coordinates in systems other than `DD` - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1386
- :rocket: Update Dropdown UI to be more visually consistent with overall app
- :rocket: Allow Plugin API to create Bottom Bar components
- :tada: Preliminary support for Light vs Dark mode

### v12.117.1 - 2026-04-02

- :bug: ESRI Server versions ~12 failed to pass versions checks
- :bug: Enterprise server 12 doesn't return version information on `/rest` add a fallback for `/rest/services`

### v12.117.0 - 2026-04-02

- :rocket: Create Standard Basemap UI Component
- :rocket: Create Standard Folder Component
- :rocket: Add support for folders in Overlay UI
- :rocket: Add support for folders in Admin UI

### v12.116.3 - 2026-04-01

- :bug: Ensure Render Creates with pending Render removals are short circuited and not added
- :bug: Ensure CoTs that call `add()` with stale times in the past are not added to the rendering stack if they would not product a visible result per the user's stale rules

### v12.116.2 - 2026-04-01

- :bug: Allow MultiSelect panel to show both CoT and Overlay Features

### v12.116.1 - 2026-04-01

- :bug: Fix context in Github Release process

### v12.116.0 - 2026-04-01

- :tada: Introduce Basemap Protocol to explicity set the protocol for better management vs the current URL based sniffing
- :rocket: Refactor TileJSON generation for ESRI sources to use the new ESRI-Dump TileJSON utility
- :rocket: Refactor Basemap Protocols into their own classes to allow for more flexible management and addition of new protocols in the future
- :tada: `UI` Significant UI rewrite to Basemap Management
- :tada: `UI` Add the ability to cut a feature from an ESRI source from the radial menu
- :tada: `UI` Create a `HandleForm` utility for visually representing HandleBar templates and prompting the user to fill a given template
- :rocket: `UI` FeatView now uses the optional `Basemap.title` property to set the Title of a feature
- :rocket: Basemap Feature endpoint now set the `title` property on features if the Basemap has a `title` property which is a handlebar template that can reference feature properties to allow dynamic titling of features based on their properties
- :rocket: `UI` Unifiy Basemap Management UI between Map View and Admin Config
- :bug: `UI` Fix rendering bug where features that were in the update & delete queue at the same time would not be properly removed from the map
- :bug: `UI` Fix rendering bug where the pendingUpdate queue was not being cleared

### v12.114.0 - 2026-03-27

- :bug: PropertySensor resulted in a recursive loop that would eventually take down chrome or lock up firefox
- :tada: Add the ability to add/edit/delete External Links

### v12.113.0 - 2026-03-26

- :rocket: Change password field autocomplete to avoid incorrect google chrome password suggestions
- :arrow_up: Update nodeCoT to support more flexible normalization of Boolean values

### v12.112.0 - 2026-03-26

- :rocket: Migrate all initialization actions into Pinia Store

### v12.111.2 - 2026-03-25

- :rocket: Avoid returning Internal Iconsets in list endpoint to improve load performance

### v12.111.1 - 2026-03-25

- :rocket: Improve Overlay List Performance
- :white_check_mark: Add tests for Overlay List performance

### v12.111.0 - 2026-03-25

- :rocket: Remove stale features from connection-features

### v12.110.0 - 2026-03-24

- :rocket: Migrate current `json` column use to `jsonb` for more compact storage and faster querying

### v12.109.0 - 2026-03-23

- :tada: Introduce Retention Task for automated deletion of old data objects

### v12.108.0 - 2026-03-20

- :rocket: Add an interstitial for selecting the type of basemap when adding a new basemap via the Map View
- :rocket: Consistent verbage around Hosted Tilesets

### v12.107.0 - 2026-03-19

- :tada: Allow administrators to upload new Hosted Tilesets
- :arrow_up: Migrate from `busboy` => `@fastify/busboy`

### v12.106.1 - 2026-03-19

- :bug: Strip `image/` prefix in MOBAC XML Image Format fields

### v12.106.0 - 2026-03-19

- :tada: Add new Permissions Menu
- :bug: Ensure list of invitable clients in Data Sync match users in the same channels as the Data sync

### v12.105.2 - 2026-03-18

- :rocket: Flow stripping when resubmitting back to a Data Sync

### v12.105.1 - 2026-03-18

- :rocket: Simplify ECS Service Name in CloudFormation Templates

### v12.105.0 - 2026-03-17

- :pencil2: Publish Plugin Docs to GH Pages on release
- :rocket: Update Buffer Transform component to use standard PropertyDistance
- :rocket: Allow geometry transforms from CoTView menu
- :rocket: Update all GH Action runners

### v12.104.2 - 2026-03-17

- :bug: Use Docker.compose version of `pmtiles` task in GHCR

### v12.104.1 - 2026-03-17

- :bug: Log actual provided AWS Region and not a hardcoded value

### v12.104.0 - 2026-03-16

- :tada: Allow plugins to bypass CSP via a whitelisted proxy mode

### v12.103.2 - 2026-03-16

- :tada: Introduce Github Container Repository builds on Tagged Releases (@layertwo)

### v12.103.1 - 2026-03-16

- :bug: Fix TablerPager now showing relative pages on last page

### v12.103.0 - 2026-03-14

- :rocket: Improve Buffer behavior in Video Pane
- :rocket: Ensure Recently Deleted features button is shown even if there are no features at all (maybe because they were recently deleted)
- :rocket: When a breadcrumb feature is deleted, disable live breadcrumbs
- :bug: If a CoT is deleted, remove it from the underlying store.

### v12.102.3 - 2026-03-14

- :arrow_up: Update Core Deps

### v12.102.2 - 2026-03-14

- :bug: More aggressive deletion of underlying WebWorker

### v12.102.1 - 2026-03-14

- :rocket: Fix package.json for npm releases

### v12.102.0 - 2026-03-14

- :rocket: Update components to Typescript

### v12.101.0 - 2026-03-13

- :tada: Surface initial breadcrumb functionality in the PluginAPI
- :rocket: Create Generic Bottom Pane to allow better interactions on mobile vs desktop

### v12.100.1 - 2026-03-13

- :rocket: Use `body` for POST request in OAuth Password Grant

### v12.100.0 - 2026-03-13

- :arrow_up: Update Vite@8
- :tada: Introduce Line Split & Buffer geometry operations
- :rocket: Allow Selecting a Start/End Coordinate for a route by clicking on the map
- :bug: Pin MapLibre@5.19 as features were not updating properly

### v12.99.1 - 2026-03-12

- :bug: Fix bug in sending Data Sync Chat messages

### v12.99.0 - 2026-03-11

- :rocket: Don't hardcode 256 size DEM tiles (@lucaswoj)
- :rocket: Add an escape hatch to nuke service worker if loading takes > 20s

### v12.98.0 - 2026-03-10

- :tada: Track Course & Heading information via Device Orientation API
- :rocket: Migrate AdminConfig components to TypeScript
- :bug: Hide duplicate attempts to update Service Worker

### v12.97.0 - 2026-03-09

- :bug: Ensure MessageID is used for delete as dynamic chat messages will not have the DB id - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1313
- :white_check_mark: Add integration tests to ensure this doesn't regress

### v12.96.1 - 2026-03-08

- :bug: Ensure Overlay order in UI matches mapStore order

### v12.96.0 - 2026-03-08

- :rocket: Add visual indicator that you are not at most recent chat: Closes: https://github.com/dfpc-coe/CloudTAK/issues/1317
- :bug: Ensure long chats aren't cut off by TablerInput for sending message
- :bug: Filtering by chatroom was broken during the dexie transition, restored chatroom search function
- :rocket: Calculate an `updated` value based on the last message sent and show the user when the last message was sent in the chat list, update this value dynamically on the frontend as messages are received.
- :tada: Introduce an unread badge and dynamic counts via a dexie LiveQuery in both the main menu and on the specific conversion in the chat list. Mark as read if a given chatroom is opened.
- :rocket: Show sender Callsign - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1315

### v12.95.2 - 2026-03-08

- :bug: Fallback to single kml if doc.kml isn't present
- :rocket: Migrate a ton of components from `std` to `server` which has strong typing

### v12.95.1 - 2026-03-07

- :bug: Allow Agency Admins to Manage Connections

### v12.95.0 - 2026-03-07

- :rocket: Allow `FloatingPane` access via CloudTAK Plugin API
- :rocket: Range Rings creation now respects user's preferred distance unit
- :rocket: Check for existing Overlays before creating File Overlays to avoid error

### v12.94.0 - 2026-03-07

> [!WARNING]
> If running CloudTAK in an AWS environment with supplied CloudFormation Templates,
> Deploy: https://github.com/dfpc-coe/vpc/releases/tag/v2.11.0 before updating to this version

- :rocket: Allow IPV6 Internal RDS Ingress
- :rocket: Automatically associate attachments added to a MissionCoT with the Mission

### v12.93.0 - 2026-03-06

- :tada: Add support for adding phone numbers or handlebar templates referencing a phone number field to the ETL system - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1302
- :bug: Ensure channels are present before comparison in marti-subscription.
- :rocket: Improve Layer Schema display to show the contents of `object` fields if present

### v12.92.0 - 2026-03-06

- :rocket: Track current channel membership on pool object to make channel based object responses cheap as they won't have to hit TAK server to get a current list of active channels
- :rocket: Make `/api/feature` call in frontend optional so not to prevent the map from loading if it fails
- :rocket: Surface online/offline tracking in mapStore
- :rocket: Default to overlays being added under CoT layer - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1294

### v12.91.1 - 2026-03-04

- :rocket: Breadcrumbs inherit their parent color
- :rocket: Add ability to skip archiving in ETL Submission

### v12.91.0 - 2026-03-04

- :bug: Treat null values as strings in Basemap Editor during editing context
- :tada: Allow showing the full feature JSON in the ETL Connection Feature UI
- :rocket: Show callsign field in the full feature JSON in the ETL Connection Feature UI
- :rocket: Add an optional ConnectionFeature.layer & associated API Params to allow getting features provided by a certain layer

### v12.90.1 - 2026-03-03

- :rocket: Increase support for KML NetworkLinks to include remote KMZ files in addition to the existing KML support

### v12.90.0 - 2026-03-03

- :tada: Render NetworkLinks when processing KML files
- :rocket: Show tiffs in Mission Syncs as importable files Closes: https://github.com/dfpc-coe/CloudTAK/issues/1289

### v12.89.1

- :bug: Fix version check in ServiceWorker

### v12.89.0

- :tada: Rewrite Login component to support display of OIDC options
- :rocket: Add `oidc::enforced` toggle to AdminConfig
- :rocket: Disable login endpoints if OIDC is enforced
- :bug: Fix uppercase extension matching in S3 Profile Asset calls
- :rocket: `Internal` Add stronger typing and coercion to the `config` object in the API to prevent bugs and ensure type safety

### v12.88.0

- :tada: Channel Change Notification
- :white_check_mark: `.JSON` in `.zip` Unit test in events runner

### v12.87.4

- :bug: A fix for a memory leak issue caused reconnection bugs when the TAK server was unexpectedly restarted, this handles reconnects gracefully.
- :bug: Width of PropertyGeofence was larger than header

### v12.87.3 - 2026-03-02

- :rocket: Move SW Upgrade header to App.vue so it can be shown across the entire application

### v12.87.2 - 2026-02-27

- :white_check_mark: Deterministic WebSocket Tests

### v12.87.1 - 2026-02-27

- :arrow_up: Migrate to vite@8 for blazing fast builds

### v12.87.0 - 2026-02-27

- :rocket: Allow Updating the service worker from the login page
- :tada: Add the ability to set a protected status on ETL Layers, preventing them from being deleted
- :bug: Reset breadcrumb modal state on new CoT in view
- :rocket: Allow Layer Auth tokens to call ConnectionFeature APIs

### v12.86.0 - 2026-02-27

- :rocket: Protect against Cache Poisoning with a refresh strategy

### v12.85.0 - 2026-02-27

- :rocket: Migrate ETL Layer Group Selection to the Styling Component for increased flexibility

### v12.84.0 - 2026-02-26

- :rocket: Improvements to route snapping mode, allowing you to snap back into the route network
- :arrow_up: Update AWS PMTiles disk cleaner to node@24
- :arrow_up: Update to latest GeoJSONVT Version
- :rocket: Automatically open the drawn feature's CoTView after it is drawn
- :tada: (MVP) Add the ability to live track any Point Cursor on Target Feature
- :tada: Add the ability to add a geofence to any polygon feature
- :rocket: Rewrite Geofence component to match other property styles

### v12.83.0 - 2026-02-26

- Empty Release

### v12.82.2 - 2026-02-23

- :bug: Reconnect on `close` event of TAK Server connection
- :tada: Add a reconnect all button on the Admin Connection UI
- :rocket: Beta: surface OIDC settings in Config UI

### v12.81.2 - 2026-02-23

- :bug: Consistent TablerNone labels

### v12.81.1 - 2026-02-23

- :bug: Fix Connection Tracking in Pool as the `destroyed` boolean is now used for close status and not user intent

### v12.81.0 - 2026-02-21

- :tada: Allow removing files from a Mission
- :rocket: Migrate to a generic Floating Store class to centralize float operations and then update each existing floating store to simply provide content
- :bug: Use original ext to download file on import processing in events task

### v12.80.0 - 2026-02-20

- :rocket: Dynamic updates of Data Sync contents pane
- :rocket: Update node-cot types to support file change notifications
- :rocket: Improved content-type detection in FloatingAttachment pane
- :rocket: Show nice preview not available message in FloatingAttachment pane
- :rocket: Retain aspect ratio in displayed images
- :bug: Use lowercase extension matching in events handler
- :tada: Add a notification toast when a file is added

### v12.79.0 - 2026-02-19

- :rocket: Consistent use of single channel regardless of "Directions" in frontend UI
- :bug: Update Type Defs in node-cot to support Mission Content Changes
- :Rocket: Continue consolidating offline functionality into base classes

### v12.78.0 - 2026-02-19

- :tada: Basic Connection Feature Support in the UI
- :rocket: Complete implementation of the Group Cache Manager in DexieDB
- :rocket: Complete implementation of the Contacts Cache Manager in DexieDB
- :rocket: Signican increases in refresh speed when logged in by avoiding sync calls to the backend and instead relying on the DexieDB cache for Contacts and Groups

### v12.77.3 - 2026-02-18

- :bug: Use the constructed URL in the TileJSON

### v12.77.2 - 2026-02-18

- :bug: Use User's token in Basemap Tile requests to avoid 400 errors

### v12.77.1 - 2026-02-17

- :bug: Potentially fix bug where a race condition could result in snapping not being available despite it being configured
- :bug: Ensure snapping MapLibre layer is removed if user turns off snapping
- :rocket: Add draw support to creating circles for use on touch screens

### v12.77.0 - 2026-02-16

- :rocket: Upgrade PMTiles Task to TileJSON@3 to support full OpenMapTiles spec

### v12.76.2 - 2026-02-16

- :bug: Ensure `id`, `name` and `ownership` are copied if PATCHing an existing Basemap  and changing the mode

### v12.76.1 - 2026-02-16

- :bug: Fix bug where users switching from vector to raster basemap would have an error due to the styles object not getting reset

### v12.76.0 - 2026-02-16

- :rocket: Rewrite Basemap API to allow for more flexible basemap management in the future, while maintaining backwards compatibility with existing basemap keys and structures
- :rocket: Allow setting a TileJSON URL that can be used for retrieving basemap metadata and tiles for basemaps that support it
- :bug: Fix public tiles list API in non-AWS environments

### v12.75.5 - 2026-02-14

- :bug: Include legacy style properties to avoid color issues in iTAK

### v12.75.4 - 2026-02-13

- :bug: Fix Circle Colour Parsing

### v12.75.3 - 2026-02-13

- :bug: Fix Circle Generation when using the Circle Tool

### v12.75.2 - 2026-02-12

- :bug: non-admin users would not be able to access the config API and result in a failed login

### v12.75.1 - 2026-02-11

- :bug: Use `login::logo` in Main Menu

### v12.75.0 - 2026-02-11

- :rocket: Rewrite config APIs to allow for more flexible configuration management and retrieval in the future, while maintaining backwards compatibility with existing config keys and structures
- :rocket: Frontend now caches config values to avoid unnecessary API calls and improve performance
- :bug: Fix bug where contacts list would refresh indefinitely

### v12.74.0 - 2026-02-10

- :rocket: Add support for filtering by groups in Data Sync List API

### v12.73.1 - 2026-02-09

- :rocket: Improve Login Service Worker UI
- :bug: CloudTAK API Token would replace Mission API Token if a PATCH request was made to the Dexie Database
- :bug: When unsubscribing from a Password Protected Mission, return to Data Sync list as you no longer have a token to view the mission which resulted in a frontend error
- :bug: Avoid posting `template:null` to missions with no templates

### v12.73.0 - 2026-02-08

- :rocket: Implement an "Escape Hatch" to delete the Service Worker from the login page via a UI entry @LizDepew
- :tada: Show unread Mission Log in the UI via a badge system

### v12.72.1 - 2026-02-08

- :rocket: Show Date/Time on Chat Messages

### v12.72.0 - 2026-02-08

- :bug: When a Data Sync Subscription is refreshed, trigger a re-render event
- :tada: Implement SubscriptionChange table and allow liveQuery Menus
- :tada: Revant "Active Mission" UI to allow quicker access to active mission contents
- :tada: Revant Mission Files Pane to allow viewing photos inline and standarding file components

### v12.71.1 - 2026-02-07

- :bug: Fix data type that resulted in Missions not being able to invite new users
- :bug: Fix bug that prevented display of "New Folder" button in the Mission Features tab

### v12.71.0 - 2026-02-06

- :bug: Fix critical bug where a new Basemap could potentially fail, causing the user not to be able to login

### v12.70.0 - 2026-02-04

- :tada: Allow hiding a Basemap or Overlay
- :rocket: Only allow snapping for public tilesets hosted on S3
- :tada: Allow specifying a snapping layer when drawing a line if a snapping layer exists
- :tada: Allow snapping to a given overlay

### v12.69.1 - 2026-02-03

- :bug: stricter kmz parsing to ensure zipped kmls can still be imported

### v12.69.0 - 2026-02-03

- :rocket: `UI` Update section menus in AdminConfig UI
- :tada: Allow config API to specify a default basemap
- :rocket: Update `/api/config/map` to return the default basemap ID
- :rocket: Strongly type /api/config response objects
- :white_check_mark: Add checks to ensure integrity of default basemap

### v12.68.1 - 2026-02-03

- :arrow_up: Update NodeCoT to support `<uid/>` without droid property

### v12.68.0 - 2026-02-02

- :tada: Mimick LongPress events to open Context Radial on Touch Devices

### v12.67.3 - 2026-02-02

- :rocket: Change default Mission List order to newest => oldest

### v12.67.2 - 2026-02-02

- :bug: Ensure Content-Encoding in API Gateway context is always set correctly by sniffing the actual contents of the buffer returned by the PMTiles Class

### v12.67.1 - 2026-02-02

- :bug: Internally create a slice to avoid an unimplemented error

### v12.67.0 - 2026-02-02

- :rocket: Standardize `/tiles` endpoint for retrieving per-tile data
- :rocket: Fixes to binary/gzip parsing of tiles in the PMTiles context

### v12.66.0 - 2026-01-31

- :tada: Allow setting menu visibility per user profile

### v12.65.0 - 2026-01-31

- :tada: Show an Import Result list in the Admin Imports page

### v12.64.0 - 2026-01-31

- :tada: Introduce an Import Result Type
- :tada: Add Import Results as they are created in the import flow

### v12.63.0 - 2026-01-28

- :bug: Fix bug where if a GeoChat was sent to a Data Sync the entire change API would become corrupted due to a server schema mismatch
- :tada: Add an IconMessage for GeoChat DataSync changes
- :rocket: Update `batch-schema` to dump outgoing objects to the log if they fail the outgoing schema

### v12.62.1 - 2026-01-28

- :bug: Fix bugs related to KMZ icons with `.`
- :bug: Fix bug in sprite loading in UI

### v12.62.0 - 2026-01-27

- :rocket: Add `snapping` to overlay features API response
- :rocket: Reduce log verbosity when deployed in AWS Lambda for PMTiles calls
- :rocket: Allow direct Connection Feature PUT requests outside of the submit
- :white_check_mark: Add Connection Feature Tests

### v12.61.1 - 2026-01-24

- :rocket: Show ESRI Geometry Type in Server Explorer

### v12.61.0 - 2026-01-24

- :rocket: Migrate to ProfileConfig model for storing user profile settings.
- :tada: Add frontend ability to reorder profile sections via drag-and-drop.
- :rocket: Migrate FeatView to use Menu model for better navigation. Closes: https://github.com/dfpc-coe/CloudTAK/issues/1128 https://github.com/dfpc-coe/CloudTAK/issues/880
- :bug: Fix MainMenu resize on a touch screen.
- :rocket: Use ServiceWorker version as displayed version with fallback to package.json version
- :rocket: Remove LoginModal - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1178

### v12.60.0 - 2026-01-21

- :rocket: Allow the import system to import Basemaps

### v12.59.1 - 2026-01-20

- :rocket: Enable KMS Rotation & Explicit Bucket Encryption on S3 Buckets

### v12.59.0 - 2026-01-18

- :tada: Presence of the lower left logo is configurable (default, custom, disabled)
- :tada: Logo itself is customizable
- :tada: "Username" text can be configured - IE "Callsign" in the above or "Username/Email", "Email" etc Closes: https://github.com/dfpc-coe/CloudTAK/issues/1201
- :tada: Background color is configurable, note there is a fade animation as the CSS baked into the page is loaded several seconds before the API calls complete to actually load up the custom stuff
- :bug: Check VueRouter on login redirect and fallback to window.location if not using VueRouter

### v12.58.0 - 2026-01-16

- :tada: Additional Consolidaton of COTAK API Calls
- :rocket: Add Icon for "Type" (Delete vs Style) of Query in ETL Style Editor
- :rocket: Visual Improvements to ETL Style Editor

### v12.57.0 - 2026-01-15

- :tada: Internal Implementaton of Route Snapping (Not yet exposed in UI)
- :rocket: Allow preset Keywords in Mission Template
- :rocket: Alow preset Keywords in Mission Template Log

### v12.56.0 - 2026-01-14

- :tada: Implement Mission Template Log UI in Data Sync

### v12.55.1 - 2026-01-13

- :rocket: Surface Recent Missions first by default
- :white_check_mark: Add Mission List tests

### v12.55.0 - 2026-01-12

- :rocket: Output Web Types as an npm package for use in CloudTAK Plugins
- :rocket: Update `std` calls to instead use `server` for stronger type security

### v12.54.0 - 2026-01-09

- :tada: Add `type` and `multi` parameters for choosing shape of data returned by PMTiles Feature APIs

### v12.53.1 - 2026-01-09

- :arrow_up: Update TerraDraw

### v12.53.0 - 2026-01-09

- :bug: Ensure updates that are PATCHed to server also are updated in the UI when toggling back to read-only view
- :tada: Include an optional `name` field in filter to describe/retain intent
- :tada: Introduce new QueryInput for validating JSONata queries on the frontend
- :rocket: Update Style & Filter UIs to use new unified QueryInput
- :bug: Fix issue where logs would continue to be loaded outside of the Deploy tab
- :rocket: Show Outgoing config by default if an outgoing config is present but no incoming config.

### v12.52.0 - 2026-01-08

- :rocket: Strongly Validate Connection Key Pair

### v12.51.2 - 2026-01-08

- :arrow_up: Update VueTabler to allow breadcrumbs to route accross PWA Router Boundaries

### v12.51.1 - 2026-01-08

- :bug: Don't return an iconset object in transform worker if there are no iconset
- :bug: Don't create iconset object via API if iconset object doesn't exist or if the size is 0
- :bug: Ensure iconset loading failure doesn't prevent overlay loading

### v12.51.0 - 2026-01-08

> [!WARNING]
> TAK Server has a bug that prevent Data Sync invites from working.
> For new Data Sync invite features to function, TAK Server must be updated
> to 5.6-RELEASE-8 or newer.

- :tada: `API` Introduce Pending Invites list in Data Sync API
- :rocket: `UI` Show Pending Invites UI in Data Sync List and allow accepting or rejecting them
- :rocket: `UI` Support the Mission Invite CoT message and show a modal to accept/reject invites when received over CoT

### v12.50.0 - 2026-01-06

- :rocket: Allow editing MenuFeature folder names
- :rocket: Allow creating new folders in MenuFeature
- :rocket: Improve usability of dropping features
- :rocket: Wrap instead of truncating feature names
- :bug: Parallel Overlay creation could result in the final visual layers being out of order, causing rendering issues in the final output.
- :bug: Fix Draw Popup not displaying

### v12.49.0 - 2026-01-06

- :rocket: `UI` Add `feature` and `map` APIs for Plugin use

### v12.48.0 - 2026-01-05

- :rocket: `UI` Store CoT features in DexieDB on update call for future full migration out of memory into Dexie
- :rocket: `UI` Load Overlays in Parallel for faster map initialization
- :rocket: `API` Refactor `External` class into a generic `interface-user` for future implementations that reference other user providers: Ref: https://github.com/dfpc-coe/CloudTAK/issues/1180
- :rocket: `API` Refactor Weather class into a generic `interface-weather` for future implementations that reference other weather providers, maintaining the current hardcoded NOAA => OpenMeteo fallback

### v12.47.2 - 2026-01-04

- :bug: Add Partition Parameter to allow non-commercial AWS regions to deploy CloudTAK

### v12.47.1 - 2026-01-04

- :rocket: Add `DependsOn` sections to CloudFormation to ensure consistent deploy order
- :rocket: Add badge to show number of online users per subgroup in MenuContacts

### v12.47.0 - 2026-01-04

- :tada: `api`  Introduce MissionTemplateLog APIs for managing Log Templates
- :tada: `UI`  Introduce Admin Interface to a UI driven approach to generating Log Templates
- :tada: `infra` Introduce EFS file system for PMTiles Library
- :tada: Introduce automated deletion polcy via lambda task for 7 day retention of files in EFS FS
- :tada: Introduce Menu & Router APIs in frontend plugin system

### v12.46.0 - 2026-01-03

- :tada: Introduce Mission Template Logs in API
- :rocket: Standardize Connection Card in UI
- :rocket: Introduce `menu` operations to PluginAPI

### v12.45.0 - 2026-01-02

- :arrow_up: Update NodeCoT

### v12.44.1 - 2026-01-01

- :arrow_up: Update TerraDraw

### v12.44.0 - 2026-01-01

- :tada: KML HTML Description Support

### v12.43.0 - 2026-01-01

- :bug: SVG icons in an Iconset would result in an invalid iconset.zip being generated
- :bug: Iconset.zip would have the raw data URL instead of just the PNG buffer
- :white_check_mark: Add strong unit testing to iconset.zip generation to ensure functionality
- :rocket: Automate populate of API URL env vars in cloudtak.sh install manager

### v12.42.0 - 2025-12-31

> ![WARNING]
> This Version of CloudTAK requires updating to `vpc@2.10.0` or above if using the provided CloudFormation templates.
>
> If using the provided templates, ETLs must be updated to point at the per-stack ECR provided by the new VPC module.

- :rocket: Update ECR Repo structure

### v12.41.0 - 2025-12-31

- :tada: MVP support for Iconsets created during Imports
- :bug: Fix Basemap Menu appearing below Basemap List
- :rocket: More aggressive warning message and requirements to delete Data Sync
- :rocket: Support `.json` and `.geojson` extension in Import Task
- :rocket: Support Line Delimited AND Standard GeoJSON in Import Task

### v12.40.0 - 2025-12-30

- :rocket: Setup ETL Builder in bin/build
- :bug: Move from `docker down` to `docker stop` in cloudtak.sh

### v12.39.0 - 2025-12-26

- :rocket: Make Chatroom List Live
- :rocket: Make Chats List Live
- :rocket: Update Chat delete call to use message_id instead of Database ID
- :arrow_up: Update VueTabler@4 to use typescript based components

### v12.38.0 - 2025-12-24

- :bug: Fix issue where icons with Folders would fail to be fetched
- :rocket: Implement LockOn functionality from CoTView - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1136

### v12.37.0 - 2025-12-23

- :bug: Ensure Readable Stream is passed to Data Package and not File Path
- :white_check_mark: Add Unit Tests

### v12.36.0 - 2025-12-23

> [!WARNING]
> This Version of CloudTAK requires updating to `vpc@2.9.0` or above if using the provided CloudFormation templates.
> Docker Compose or custom deployments do not require any action.
>

- :rocket: Update to use per-environment ECR repositories for improved security and isolation
- :rocket: Update to use CloudFormation managed ACM Certificates for improved security and easier management

### v12.35.0 - 2025-12-22

- :white_check_mark: Remove `tape` in favour of `node:test`

### v12.34.0 - 2025-12-22

- :rocket: Migrate to unified Package Listing Endpoint
- :rocket: Allow use of Server Certificate via `impersonate` query param
- :rocket: Update ServerPackage UI to allow filtering
- :rocket: Update ServerPackage UI to allow downloading packages

### v12.33.2 - 2025-12-19

- :rocket: Add a cleanup section to remove danging Docker Images after an update

### v12.33.1 - 2025-12-17

- :bug: Fix a bug where a DataPackage would fail to import due to mismatched extensions

### v12.33.0 - 2025-12-16

- :tada: Significant Revamp of the Query Endpoints

### v12.32.0 - 2025-12-16

- :rocket: Initial Implementation of TAK Server Sharing

### v12.31.0 - 2025-12-15

- :bug: RadialMenu could error when using a VectorTile encoded GeoJSON Centroid
- :bug: Continue to improve Video Player error handling

### v12.30.0 - 2025-12-15

- :rocket: Migrate RadialMenu to Popup

### v12.29.0 - 2025-12-15

- :arrow_up: Update Dockerfiles to use Alpine@23
- :arrow_up: Update NodeJS requirements to use NodeJS@24

### v12.28.0 - 2025-12-15

- :rocket: Migrate UI Items to use StandardItem Component
- :rocket: Use MapLibre-GL-JS Popups for MultipleSelect to allow map actions without losing context
- :rocket: Store `format` seperately from name for Icons to allow the map layer to consistently request `png` regardless of original upload format
- :rocket: Add Breadcrumb support to BaseMap Menu
- :tada: Significant improvements to UI For Global Search

### v12.27.2 - 2025-12-12

- :rocket: Merge Video Error Handling into single block
- :rocket: Avoid requesting the same time in the stream that caused an error

### v12.27.1 - 2025-12-12

- :rocket: Add ability to recover from Buffer Error

### v12.27.0 - 2025-12-12

- :rocket: UI Improvements to CoT View

### v12.26.0 - 2025-12-10

- :rocket: Version Fix

### v12.25.0 - 2025-12-10

- :tada: Show assigned personnel in CoT section

### v12.24.1 - 2025-12-10

- :arrow_up: Update MediaInfra Container

### v12.24.0 - 2025-12-09

- :bug: Don't allow editing Mission Description unless subscribed
- :rocket: Avoid reloading MenuContacts on refresh message (@CoryFoy)
- :rocket: Avoid clearing MenuContacts on refresh as it flashes a TablerNone component (@CoryFoy)

### v12.23.2 - 2025-12-06

- :arrow_up: Add Support for Links in NodeCoT

### v12.23.1 - 2025-12-06

- :rocket: Improve FeatureCollection extraction performance on PMTiles API

### v12.23.0 - 2025-12-06

- :tada: Introduce FeatureCollection extration on PMTiles API

### v12.22.0 - 2025-12-05

- :rocket: Improvments to NGINX config to ensure JS files are returned with the proper MIME type
- :rocket: Improvments to Service Worker to log caching issues
- :bug: Fix redirect on HTML files to invalid port

### v12.21.0 - 2025-12-05

- :tada: introduce placeholder Robots.txt

### v12.22.0 - 2025-12-04

- :tada: Introduce Notification Filtering of active notifications by type

### v12.21.0 - 2025-12-04

- :rocket: Check for SW updates on Login Page
- :tada: Allow editing Missions

### v12.20.0 - 2025-12-03

- :bug: Fix group selection bug in underlying node-tak library
- :tada: Implement MissionTemplate selection in Data Sync creation flow
- :rocket: Standardize use of Keywords Array

### v12.19.0 - 2025-12-02

- :tada: Introduce MissionTemplate Admin UI for creating Data Sync Templates
- :bug: Fix nginx loading of admin.html & connection.html in single page app mode
- :rocket: Remove Service Worker in Admin and Connection UIs to avoid caching issues

### v12.18.0 - 2025-12-01

- :rocket: Catch and display codec errors in Video Player

### v12.17.1 - 2025-12-01

- :rocket: Continue to iterate on automated Service Worker Updates

### v12.17.0 - 2025-12-01

- :rocket: To reduce the chunk sizes and flow complexity, this PR moves the following route sets to their own SPAs
    - All routes prefixed with `/admin`
    - All routes prefixed with `/connection`
- :bug: Ensure 4xx error from PATCH Layer Incoming Config is thrown -- @adrienhoff

### v12.16.0 - 2025-12-01

- :rocket: Remove fixed platform tag

### v12.15.5 - 2025-11-30

- :bug: Ensure file/src exists in SW

### v12.15.4 - 2025-11-30

- :bug: Update Self Invocation

### v12.15.3 - 2025-11-30

- :bug: Update Self Invocation

### v12.15.2 - 2025-11-30

- :bug: Force a refresh on service worker update to avoid caching issues

### v12.15.1 - 2025-11-30

- :bug: Stronger avoidance of bad HTML caching in SW

### v12.15.0 - 2025-11-30

- :tada: Allow exporting Mission Logs as CSV

### v12.14.0 - 2025-11-30

- :tada: Allow editing Mission Log DTG values after posting
- :rocket: Migrate MissionLog to it's own component for encapsulation

### v12.13.0 - 2025-11-29

- :bug: Fix service worker install due to caching unnecessary files

### v12.12.1 - 2025-11-26

- :rocket: Additional permissions checks for viewing Leased Streams:

### v12.12.0 - 2025-11-26

- :rocket: Merge Icon editing into single sidebar component
- :rocket: Migrate API from using name as primary key to icon ID to allow renaming icons
- :rocket: Stronger Validation checks on Icon POST/PATCH
- :rocket: Store Icon Buffers as Base64 encoded Data URL
- :tada: Allow uploading SVG icons

### v12.11.5 - 2025-11-25

- :rocket: Update MediaInfra Container

### v12.11.4 - 2025-11-25

- :rocket: Continue to refine VideoLease permission parameters

### v12.11.3 - 2025-11-25

- :white_check_mark: Add Video Lease Creation Test

### v12.11.2 - 2025-11-24

- :rocket: Small permission changes to VideoActive endpoint

### v12.11.1 - 2025-11-24

- :rocket: Fix Changelog version

### v12.11.0 - 2025-11-24

- :tada: Reimplement Iconsets Menu for visual consistency
- :rocket: Allowing CloudTAK specific icon overrides, while visually pleasant violated the Common in COP and was never implemented in operational use as it resulted in a large visual deviation from TAK EUD clients.
- :rocket: Icon Menu updates for visual consistency
- :rocket: Load Iconset Database into memory
- :rocket: Migrate NotificationType from String to Enum

### v12.10.0 - 2025-11-24

- :rocket: Unsubscribe Mission make inactive - Closes: https://github.com/dfpc-coe/CloudTAK/issues/944
- :tada: Store current active state in the DB to ensure it is retained across restarts

### v12.9.0 - 2025-11-23

- :tada: Intercept CTRL+F and open Search Box

### v12.8.0 - 2025-11-23

- :tada: Allow setting style properties on Range Ring Creation
- :rocket: Update Basemap Menu to new Item Style
- :rocket: Update Route Menu to new Item Style

### v12.7.0 - 2025-11-21

- :rocket: Fix some padding issues in menu
- :rocket: Better Settings Menu Style
- :rocket: Better Chats Menu Style
- :rocket: Better API Token Menu Style
- :rocket: Avoid Caching CrossOrigin ServiceWorker requests

### v12.6.0 - 2025-11-20

- :tada: Complete rewrite of Service Worker to completely cache map frontend
- :tada: Custom Build/Version support for ServiceWorker Updates
- :tada: 5sec `status` updates on WebSocket that include version numbers so service worker can be updated if underlying version changes
- :tada: Group Data Packages with the same UID as they are "revisions"
- :rocket: Allow filtering by Data Package Name
- :rocket: Fix bugs related to UID vs Hash and remove the need for a ?hash parameter in the frontend routes
- :rocket: Allow CloudTAK Admins to delete all Data Packages, regardless of ownership
- :tada: Rewrite Mission Info Pane in a similiar style to DataPackage.vue

### v12.5.1 - 2025-11-18

- :rocket: Remove smaller DB sizes that aren't compatible with Aurora Postgres

### v12.5.0 - 2025-11-18

- :rocket: Refine Mobile Detection to match Bootstrap 5
- :tada: Use TablerModal when in mobile mode
- :rocket: Add Preserve History option for Outgoing ArcGIS Layers

### v12.4.1 - 2025-11-18

- :arrow_up: Update MediaServer@7.1.0

### v12.4.0 - 2025-11-17

- :rocket: Add support for Spotted CoTs
- :rocket: Ensure an Overlay can't be added twice from Overlay Explorer
- :bug: Don't allow XML Download is Basemap Sharing is disabled

### v12.3.2 - 2025-11-17

- :white_check_mark: Add Basemap ArcGIS FeatureServer Tests

### v12.3.1 - 2025-11-17

- :white_check_mark: Add Basemap ArcGIS Tests

### v12.3.0 - 2025-11-17

- :rocket: Improve UI of Overlays Menu
- :rocket: Improve UI of Overlays Explorer Menu
- :rocket: Improve UI of Data Syncs

### v12.2.2 - 2025-11-14

- :rocket: Increase PMTiles Timeout

### v12.2.1 - 2025-11-14

- :white_check_mark: Add Attachment Integration Tests

### v12.2.0 - 2025-11-14

- :tada: Update Menu Styling and allow choosing between list and menu view
- :bug: Fix bug in MissionLog DTG generation
- :rocket: Update styling of DataPackage view

### v12.1.0 - 2025-11-14

- :rocket: Detect if coordinates are entered in SearchBox and allow selection

### v12.0.3 - 2025-11-13

> [!WARNING]
> If using the provided CloudFormation templates, update to 12.0.2 first and follow the deploy
> notes there before updating to 12.0.3
>
- :tada: Remove old single instance RDS instance - note you will have to remove delete projection and remove manually from console, a snapshot is recommended before deletion.

### v12.0.2 - 2025-11-13

> [!WARNING]
> This release updates the underlying database to AWS Aurora-Postgres
> It automatically updates the POSTGRES endpoints to use the new cluster endpoints
> but does not replace/remove the old RDS instances. The next versioned release
> will remove the old RDS instances.
>
> A manual database migration is required if using our provided CloudFormation templates
> https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/AuroraPostgreSQL.Migrating.html

- :tada: Migrate to AWS Aurora-Postgres for improved performance and scalability

### v12.0.1 - 2025-11-13

- :bug: Fix interconnected service loop that could occur, resulting in slow API responses

### v12.0.0 - 2025-11-13

> [!WARNING]
> If using the CloudTAK Media-Infra, you must update to v7.0.0 or above to ensure compatibility with this release.
> If you are not using Media-Infra, no action is required.

- :tada: Greatly improved performance in HLS Media Proxying

### v11.53.1 - 2025-11-05

- :bug: Pin Swagger Dist to avoid react error

### v11.53.0 - 2025-11-04

- :tada: Allow adding Basemap Imagery as an overlay

### v11.52.0 - 2025-11-04

- :tada: Add WebSocket update for Import Success/Failure
- :white_check_mark: Add Integration Tests for Import WebSocket updates
- :rocket: Improve Notifcation Toast by making it clickable
- :rocket: Dismiss Toast if clicked or closed

### v11.51.0 - 2025-11-04

- :tada: Add support for notifications being able to register themselves as Toasts
- :rocket: Migrate entire Notification system out of memory and into IndexDB

### v11.50.0 - 2025-11-03

- :rocket: Remove Layer Alerts which is a feature that hasn't been used in over 2 years
- :rocket: Closes: https://github.com/dfpc-coe/CloudTAK/issues/1059
- :rocket: Closes: https://github.com/dfpc-coe/CloudTAK/issues/1060
- :rocket: Continue to improve and iterate on Layer Template support

### v11.49.0 - 2025-10-31

- :rocket: Automatically generate a SigningSecret & MediaSecret when using CloudTAK Install script
- :bug: Fix ECR Task List Permissions

### v11.48.0 - 2025-10-30

- :tada: A complete rewrite of how Data Syncs are managed under the hood by using IndexDB as storage
- :rocket: Data Sync Logs are now "live" due to the above change
- :rocket: Improve performance of Data Syncs with large numbers of features
- :tada: Add the ability to specify a refresh requency for overlays
- :bug: Fix file names in downloaded Data Sync Files

### v11.47.0 - 2025-10-21

- :rocket: Internally update all GET Layer operations to Layer Control class for consistency in checks
- :rocket: Make Environment/Schema/Style UI Panes on Outgoing ETLs resilient to partial Capability Failures

### v11.46.0 - 2025-10-21

- :rocket: Perform a Regex pattern match on Layer Tasks on creation
- :rocket: Ensure the Task image exists in the ECR before deploying

### v11.45.0 - 2025-10-20

> [!CAUTION]
> ETLs should be updated to use `@tak-ps/etl@9.22.0` or above. Failure to update this dependency will cause the ETL Layer Get operations to fail with a schema error.

- :rocket: Remove `stale` value from LayersIncoming and place it where it belongs in the `styles` layer
- :bug: Allow previewing attached images with capital letters as the extension - IE `.JPG`
- :tada: Implement `minzoom` & `maxzoom` properties in the Style Editor

### v11.44.0 - 2025-10-17

- :rocket: Update all filter expressions to the modern syntax
- :rocket: Add the ability for features to control their display via a min/max zoom property

### v11.43.0 - 2025-10-17

- :rocket: Limit height of notification pane and allow scroll if notificatons overflow
- :rocket: Simplify entry of configure options in the UI (Underlying API is unchanged)

### v11.42.3 - 2025-10-17

- :bug: `UI` Enforce a truststore password

### v11.42.2 - 2025-10-17

- :rocket: `UI` Support Line Style on Polygon Edges

### v11.42.1 - 2025-10-16

- :bug: `API` Filter out undefined header values

### v11.42.0 - 2025-10-16

- :rocket: `UI` Add generic image in Imports list as a fallback
- :rocket: `UI` Show Share toggle for Basemaps
- :rocket: `UI` Hide sharing button if sharing has been disaabled for a Basemap
- :tada: `UI` Automatically proxy shared basemap URLs if they are not supported by the majority of clients - IE ESRI Image/Map/Feature Servers
- :white_check_mark Add Basemap Sharing Integration Tests

### v11.41.0 - 2025-10-13

- :rocket: Add KMS export & Geofence Secrets
- :bug: `UI` Fix display of agency information in Connection UI
- :tada: `API` Move Font serving to an API operation to facillitate graceful fallback when requested font glyphs are unavailable.

### v11.40.0 - 2025-10-10

- :rocket: Remove unused ProfileMission Table
- :tada: Add ability to share to Data Sync Mission
- :rocket: `UI` Truncate Mission Content values
- :tada: Implement Server Package List
- :arrow_up: Update node-cot to add additional optional fields

### v11.39.0 - 2025-10-07

- :rocket: Wrap Mission Logs to ensure they are fully visible - Closes: https://github.com/dfpc-coe/CloudTAK/issues/1022
- :tada: Allow editing Mission Logs
- :rocket: Add `deletable` prop in CopyField.vue
- :bug: Fix PATCH Mission Log API, the underlying API Call in node-tak didn't include the log ID

### v11.38.0 - 2025-10-07

- :tada: Introduce a Bash Script for managing Docker Compose based deployments

### v11.37.0 - 2025-10-07

- :bug: Fix an issue & add unit tests for a case when an uploaded DataPackage would be treated as a file within a data package instead of an existing one
- :bug: Short circuit on ConnectionFeature insertion if there are no features to insert

### v11.36.0 - 2025-10-06

- :rocket: Internally buffer Connection Features

### v11.35.0 - 2025-10-02

- :bug: Handle Zipped Zips as a KMZ can be inside a DataPackage or the DataPackage can BE the KMZ

### v11.34.0 - 2025-10-02

- :bug: When Sharing to a mission the `skip_network` flag would prevent the CoT from actually being added to the mission over the network, resulting in the CoT being lost when the user refreshed their page. This version fixes this issue by setting the authored flag to true when adding to a mission.
- :rocket: `UI` Show a `clear` button when text is entered into a search box
- :rocket: `UI` Allow the user to show their password in plaintext with an `eye` button on password fields.

### v11.33.5 - 2025-10-02

- :rocket: Require a password on exported TrustStores & Certs

### v11.33.4 - 2025-10-01

- :bug: Modify OpenSSL Commands for Truststore

### v11.33.3 - 2025-10-01

- :bug: Fix call to generate TrustStore p12 file

### v11.33.2 - 2025-10-01

- :bug: Fix call to generate TrustStore p12 file

### v11.33.1 - 2025-10-01

- :rocket: Cleaner Admin Imports Menu

### v11.33.0 - 2025-10-01

- :tada: Support Cursor-On-Target Line Styles
- :rocket: Allow downloading truststore on External Connections
- :bug: Allow including CA chain when PATCHing a connection

### v11.32.0 - 2025-10-01

- :rocket: `UI` Use Network icon to show External Connections vs Paused Cloud Connections
- :tada: Allow downloading the generated TrustStore

### v11.31.0 - 2025-09-30

- :rocket: Fix serious issue with management of user features - Closes: #664
- :tada: Add the ability to recover deleted Archived Features

### v11.30.0 - 2025-09-29

- :rocket: Adds debounce to CoT Remarks & name updates to avoid Mission/API updates on each character change
- :tada: Moves CoTs to mission instead of Copy in ShareToMission component
- :bug: Hides the scrollbar to prevent mini icons in side menu in Chromium based browsers

### v11.29.0 - 2025-09-29

> [!WARNING]
> Alternate deploy tools will need to update to use the now consistent `PMTILES_URL`  env var instead of `APIROOT`

- :rocket: Use consistent Env Var names between services

### v11.28.4 - 2025-09-29

- :bug: Ensure Attachment images don't overflow their div

### v11.28.3 - 2025-09-29

- :bug: Filter by Data Package `uid` and `hash` to ensure updated data packages are retried correctly
- :bug: Migrate to Mission Creation POST to ensure  mission  names don't cause issues and follow REST principals more closely
- :bug: Fix JPEG import as attachment UI
- :bug: Don't attempt to PUT mission content if there is no mission content to PUT

### v11.28.2 - 2025-09-29

- :bug: Fix Display of `.jpeg` file extensions in CoT Viewer

### v11.28.1 - 2025-09-29

- :bug: Fix Data Package import by Hash instead of UID

### v11.28.0 - 2025-09-26

- :rocket: Add additional administrative management support for user Imports

### v11.27.4 - 2025-09-24

- :bug: Ensure the UI doesn't throw errors when looking at a CoT if no iconsets are loaded

### v11.27.3 - 2025-09-23

- :bug: When deleting an Iconset, navigate back to Iconsets list instead of 404ing @AdventureSeeker423
- :bug: When uploading an Iconset, don't double parse the resultant JSON @AdventureSeeker423

### v11.27.2 - 2025-09-22

- :bug: Ensure cert & integrationId are set in Create Machine User UI

### v11.27.1 - 2025-09-19

- :bug: PUT Requests to Machine User API wouldn't return CA Chain

### v11.27.0 - 2025-09-19

- :rocket: Use slidedown for Files Menu
- :rocket Add Search Bar for Files Menu
- :rocket: Add Number of Selected Users and/or Channels to Share Modal
- :tada: Add the ability to add a Profile File into a Data Sync

### v11.26.0 - 2025-09-19

- :tada: API To allow deleting one or more Chatrooms
- :tada: API to allow deleting one or more Chats
- :rocket: GroupSelect Vue3 Component to allow actions to be performed on an arbitrary list of components (IE chats & Chatrooms)

### v11.25.0 - 2025-09-18

- :rocket: Return P12 with Full cert chain when using Connection with External Integration

### v11.24.0 - 2025-09-18

- :rocket: Store the CA chain in the database when calling SignCertificate

### v11.23.0 - 2025-09-17

- :rocket: Simplify Data Sync Layer Creation and only allow the creation of Groups (IE Folders) from the UI
- :bug: Fix bug where username containing integer would result in no WebSocket connection
- :bug: Fix MultiSelect on Data Sync CoTs by ensuring `.properties.id` is always populated on new CoTs
- :bug: Fix padding issue in Settings Menu when selecting `type` property

### v11.22.0 - 2025-09-15

- :rocket: Move Data Sync submission to explicitly use the `authored` flag instead of using Pending Queues
- :bug: Fix another recursive Data Sync bug where an EUD editing a feature would result in a loop

### v11.21.0 - 2025-09-15

- :arrow_up: Update Tabler Core
- :rocket: Reset Color Property when switching from `u-d-p` to `a-*`

### v11.20.0 - 2025-09-14

- :tada: Significant Updates to CoT Selection

### v11.19.0 - 2025-09-12

- :arrow_up: Circle Opacity Support

### v11.18.3 - 2025-09-12

- :arrow_up: Update NodeCoT

### v11.18.2 - 2025-09-12

- :arrow_up: Update NodeCoT

### v11.18.1 - 2025-09-11

- :arrow_up: Update NodeCoT

### v11.18.0 - 2025-09-11

- :rocket: Avoid throwing errors and handle gracefully Connection Creation in a non-COTAK context

### v11.17.2 - 2025-09-11

- :rocket: Migrate Vue3 Components to Composition API

### v11.17.1 - 2025-09-11

- :bug: Fix Click Feature Types

### v11.17.0 - 2025-09-11

- :tada: Allow specifying Query or QueryTopFeatures in ArcGIS ETls

### v11.16.0 - 2025-09-11

- :tada: Allow exporting a Mission Sync as GeoJSON or KML

### v11.15.3 - 2025-09-11

- :rocket: Add rounding to Polygon Area Component

### v11.15.2 - 2025-09-11

- :bug: Ensure all propertes are present for "Multi" Select modal to show contact group

### v11.15.1 - 2025-09-11

- :rocket: Alphabetical order of Basemaps

### v11.15.0 - 2025-09-10

- :rocket: Rename Lost Person Behavior to "Range Rings"
- :bug: Fix distance calculation bug when distance unit was changed
- :tada: Allow adding any number of range rings
- :rocket: Remove Lost Person behavior hardcoded % names

### v11.14.1 - 2025-09-10

- :rocket: Hide self in Contacts List

### v11.14.0 - 2025-09-10

- :rocket: Expands the type query parameter to allow querying for multiple types in a single query
- :rocket: Only queries for raster and vector in basemap UI

### v11.13.3 - 2025-09-10

- :bug: Fix Snapping Coordinate Validity Check

### v11.13.2 - 2025-09-10

- :rocket: Migrate to RDS Graviton Instances

### v11.13.1 - 2025-09-08

- :tada: Allow specifing Cpu/Mem in Parameters to allow rightsizing of staging infra

### v11.13.0 - 2025-09-08

- :tada: Allow specifying Groups when Data Packages are created or Uploaded
- :rocket: Unified Data Package creation modal
- :tada: Allow specifying Hashtags when Data Packages are created or Uploaded

### v11.12.2 - 2025-09-08

- :bug: Remove revoked npm packages

### v11.12.1 - 2025-09-08

- :bug: Fix issue where adding features to Data Sync could end up in a recursive addition loop

### v11.12.0 - 2025-09-08

- :tada: Allow renaming Profile Files

### v11.11.4 - 2025-09-08

- :rocket: Add header to Range & Bearing to allow it to be closed

### v11.11.3 - 2025-09-08

- :tada: Show currently selected basemap in Basemap Menu

### v11.11.2 - 2025-09-08

- :bug: Fix course indicator on CoT style

### v11.11.1 - 2025-09-08

- :bug: Ensure Search provider failures don't prevent server startup
- :bug: Relax Type Check on AGOL OAuth responses

### v11.11.0 - 2025-09-06

- :bug: Fix bug where geometry editing was broken for features in Data Syncs
- :bug: Fix bug where edited geometries wouldn't be saved back to Data Sync

### v11.10.0 - 2025-09-05

- :rocket: Add initial state loading to Video Wall

### v11.9.1 - 2025-09-05

- :arrow_up: Update Core Deploy Dependencies

### v11.9.0 - 2025-09-05

- :tada: Allow Importing GeoJSON from Overlay which support QUERY action via Lasso Tool
- :rocket: Import Basemap Features via the unified GeoJSONInput component

### v11.8.1 - 2025-09-05

- :bug: Fix Sort/Order in Admin Connection UI

### v11.8.0 - 2025-09-05

- :tada: Rewrite to routing and search interface to support pluggable search providers
- :rocket: OpenMeteo weather fallback outside of CONUS
- :rocket: Support for Provider Selection in Routing Interface
- :rocket: Support for Route Mode in Routing Interface
- :rocket: Human Readable Route Callsigns

### v11.7.0 - 2025-09-04

- :bug: Version Sync

### v11.6.0 - 2025-09-04

- :bug: Fix critical Map Rendering Bug

### v11.5.0 - 2025-09-03

- :tada: Move Alarms to top level Layer Object
- :rocket: Add UI for visualizing alarm settings and make High Urgency alarms clearer

### v11.4.0 - 2025-09-02

- :bug: `UI` Use consistent Integer Hash for tiled features
- :bug: `UI` Consistently use `feat.properties.id` where present

### v11.3.0 - 2025-09-02

- :bug: Wire up the Impersonation feature in the Imports API
- :bug: Fix recursion bug where deleting a CoT from a Mission would result in a Change Task which would then make an API call to delete the CoT from the mission, etc, etc, etc.

### v11.2.4 - 2025-09-02

- :rocket: Mirror 256mb Layer Default from DB to API Schema

### v11.2.3 - 2025-09-02

- :rocket: Move to a more intuitive icon for 3d

### v11.2.2 - 2025-09-02

- :rocket: Always surface Video Lease & Video Stream Creation buttons

### v11.2.1 - 2025-09-02

- :rocket: Add text to Video Menu Mode Selector Buttons

### v11.2.0 - 2025-09-02

- :rocket: Use centralized S3 Client generator for Docker Context

### v11.1.1 - 2025-09-01

- :rocket: Fix cursor management when ending draw mode

### v11.1.0 - 2025-09-01

- :rocket: Allow user to select icon rotation preferences

### v11.0.2 - 2025-08-31

- :bug: Lowercase Comparison in v11 migration script

### v11.0.1 - 2025-08-31

- :rocket: Pass the host url as a fn param in the v11 migration script

### v11.0.0 - 2025-08-31

Note: The v11.0.0 migration script must be run after deploying and the resultant migration.sql file applied to the database

- :tada: Entirely rewrite Events Manager to be a server service that handles file conversion of all file types via polling
- :rocket: Remove unused `auto_transform` options from Connection Data Syncs
- :tada: Migrate Profile File storage to be managed in the database and reference an S3 object by UUID
- :rocket: Add Role Admin indicators to Main Menu

### v10.51.2 - 2025-08-27

- :arrow_up Update node-tak

### v10.51.1 - 2025-08-27

- :arrow_up Update node-tak

### v10.51.0 - 2025-08-24

- :bug: Always report SA location to TAK Server to ensure inclusion in contacts list
- :rocket: Add altitude tracking to SA location updates
- :bug: Fix GPS Accuracy tag on SA location updates

### v10.50.0 - 2025-08-22

- :rocket: DEPLOY NOTE: API_URL env vars must now be valid URLs, not just the hostname
- :rocket: NGINX Configuration in HTTP environments

### v10.49.0 - 2025-08-22

- :rocket: Enhanced Location Handling with Manual Override

### v10.48.0 - 2025-08-20

- :rocket: Add addition UI Area Units

### v10.47.1 - 2025-08-19

- :bug: Fix manual sharing of MapLibre Icon URLs

### v10.47.0 - 2025-08-19

- :rocket: Reset Color Property when assigning an icon so that the icon is uncoloured by default.
- :rocket: Set primary color to green if dropping a `u-d-p` or white/uncoloured if dropped an `a-*` CoT type so ATAK doesn't try to recolour the icon.

### v10.46.0 - 2025-08-19

- :rocket: Hide Raster-Dem in basemap list
- :tada: Add scale bar w/ custom styling
- :rocket: Add basic attribtion support

### v10.45.2 - 2025-08-19

- :bug: Fix Iconset Download Bug

### v10.45.1 - 2025-08-12

- :rocket: Update StatusDot for Admin Users to be in dark mode

### v10.45.0 - 2025-08-12

- :rocket: Rewrite Share pane as a Modal for more consistent UI
- :tada: Add the ability to share COTs to all users in a given channel
- :bug: iTAK doesn't support DNS based FileShare - as such lookup the IP address of the FileShare server

### v10.44.1 - 2025-08-11

- :bug: Truncate Sink MessageGroupID to 128 characters

### v10.44.0 - 2025-08-11

- :tada: Per user request add "Feet" and "Yard" units to Distance & Line Length Components
- :rocket: Inline error in Admin Video Service manager if an external media server hasn't yet been integrated
- :bug: Fix sort types in VideoLease list as they were using the Token keys

### v10.43.0 - 2025-08-11

- :rocket: Allow selecting a given target layer for the Lasso Tool

### v10.42.0 - 2025-08-11

- :rocket: Improve performance of JIT Vector Tile generation

### v10.41.0 - 2025-08-10

- :tada: REQUIRES Media-Infra v5.0.0
- :tada: Allow manually setting `proxy` source when configuring a Video Lease
- :rocket: Cleaner Admin Video Service UI

### v10.40.0 - 2025-08-10

- :tada: REQUIRES Media-Infra v5.0.0

### v10.39.0 - 2025-08-08

- :tada: Implement FFMPEG `runOnDemand` function when using MediaMTX in Proxy Mode
- :rocket: Navigate to uploaded Data Package when upload completes instead of the List View
- :rocket: Show the Proxy URL in the Video Lease Modal if in proxy mode
- :rocket: Allow setting the Proxy URL in the Video Lease Modal
- :rocket: Add Cancel button when in editing mode in Video Lease Modal

### v10.38.1 - 2025-08-08

- :rocket: Pass through CacheControl headers for Tiles

### v10.38.0 - 2025-08-08

- :tada: Automatically colour icons with their associated marker-color property if present

### v10.37.0 - 2025-08-07

- :tada: Add the ability to create Routes via the new directions API
- :bug: Attachments would be added but not immediately shown, now they are!
- :rocket: Add input validation to Admin Config page
- :rocket: Some minor DRY improvements to the codebase

### v10.36.1 - 2025-08-04

- :rocket: Increase default point size to match Iconset Size (@chriselsen)

### v10.36.0 - 2025-08-04

- :rocket: Resiliency improvements to the Floating Video Player (@chriselsen)

### v10.35.1 - 2025-08-04 - :tada: @chriselsen

- :bug: Fix White Card Background

### v10.35.0 - 2025-07-14

- :rocket: Finally get `/docs` working as expected

### v10.34.0 - 2025-07-14

- :rocket: Allow deleting all features from profile

### v10.33.1 - 2025-07-14

- :rocket: Disable `Make Active` if WRITE permissions are not present

### v10.33.0 - 2025-07-14

- :rocket: Implement Folder Deletion Ops in My Features Pane
- :bug: Fix styling on some normalized GeoJSON features

### v10.32.1 - 2025-07-14

- :rocket: Truncate coordinates used for snapping

### v10.32.0 - 2025-07-14

- :rocket: Use Vue3 Teleport for modals to fix a couple bugs where modals weren't taking over the full page and instead being crammed inside a small div
- :rocket: Move Theme state to HTML element for better thematic support throughout the app
- :rocket: Make `hover` generic based on theme, replacing hardcoded `hover-dark` and `hover-light`
- :rocket: Remove instances of `bg-white` and let the theme do it's magic

### v10.31.0 - 2025-07-13

- :tada: Support importing arbitrary GeoJSON files

### v10.30.0 - 2025-07-12

- :tada: Support the Data Sync QR Code

### v10.29.0 - 2025-07-12

- :tada: Add new unified Data Package Creation Modal
- :tada: Allow creating Data Packages from user file uploads
- :bug: Fix bug where Mission CoTs weren't properly obtained when creating a Data Package from a Mission
- :rocket: Update SelectFeatures to use new unified Data Package creator

### v10.28.0 - 2025-07-12

- :tada: Respect Mission Context and when in an active mission automatically add new CoTs to the mission
- :rocket: Introduce `render` function to handle all map refresh requests in a single unified interface
- :bug: Mission Syncs were not always getting refreshed when a subscription was dirty

### v10.27.0 - 2025-07-11

- :rocket: Add HandleBar Slice functionality

### v10.26.1 - 2025-07-11

- :bug: Fix source layer removal

### v10.26.0 - 2025-07-11

- :tada: Add new option for Server Admins to set the default units for new users

### v10.25.0 - 2025-07-11

- :tada: Support updating the proxy source for a Video Lease

### v10.24.0 - 2025-07-11

- :tada: Remove single video server deploy options. This would typically be a major release but this feature hasn't been used by anyone other than COTAK and has been retired for > 1 year

### v10.23.0 - 2025-07-11

- :rocket: Allow specifying `tilesize` in Basemaps to ensure MapLibre uses the correct tile size for raster layers
- :rocket: Allow specifying `attribution` in Basemap and import the field from TileJSON if present
- :bug: Add `raster-dem` option on the Admin Basemap management editor

### v10.22.1 - 2025-07-10 - :tada: @chriselsen

- :rocket: Improve Docker efficency & size and allow for custom CloudTAK Data path

### v10.22.0 - 2025-07-09

- :rocket: Pregenerate and store spritesheets alongside the Iconset in the database

### v10.21.1 - 2025-07-07

- :bug: Update MissionSync response schema due to 4xx schema errors seen in the field

### v10.21.0 - 2025-07-07

- :bug: Alarms were only being wired to SNS on incoming layers

### v10.20.1 - 2025-07-07 - :tada: @chriselsen

- :bug: Fix HREF for CloudTAK Logo if no Brand Logo is set

### v10.20.0 - 2025-07-07

- :arrow_up: Update Batch-Alarms to ensure CloudWatch dashboards links remain clickable

### v10.19.0 - 2025-07-03

- :rocket: Migrate DrawTools to it's own component to clean up Map.vue
- :tada: Introduce initial Lost Person Input for generating range rings
- :rocket: Optimize style by not rendering polygon interiors if fill-opacity = 0
- :rocket: Optimuze label placement by rendering Polygon labels with fill-opacity = 0 as line labels

### v10.18.0 - 2025-07-03

- :rocket: Support `emergency` section on CoT type
- :bug: Attempt to fix HLS issue in chrome - Ref: https://github.com/video-dev/hls.js/issues/737

### v10.17.0 - 2025-07-03

- :rocket: Allow ECR repositories to be configured via Env Vars

### v10.16.0 - 2025-07-02

- :rocket: Add Layer Schema support for `number` and `integer`
- :rocket: Add default application support for `number` and `integer`

### v10.15.0 - 2025-07-02

- :rocket: Move Layer Invoke button to incoming config where it applied
- :rocket: Allow downloading a Layer Config file

### v10.14.0 - 2025-07-01

- :rocket: Return 404 on tiles outside of TileJSON bounds

### v10.13.0 - 2025-07-01

- :rocket: Migrate to Vue Page for Docs & update OpenAPI Defs

### v10.12.0 - 2025-06-30

- :rocket: Attempt to determine delimiter type in CSV Import

### v10.11.0 - 2025-06-30

- :rocket: Include OpenAPI Prefix & Security Document

### v10.10.0 - 2025-06-27

- :rocket: Explicitly set `archived: true` on CoTs added to Mission Sync
- :arrow_up: Update batch-generic to throw 4xx errors for unqiue constraint violations
- :rocket: Minor labelling improvements to style editor

### v10.9.0 - 2025-06-26

- :rocket: Allow Main CloudTAK Menu to be resizable

### v10.8.0 - 2025-06-26

- :arrow_up: Update node-cot@13

### v10.7.0 - 2025-06-24

- :bug: Ensure Connection Video Lease deletions are limited to scope of the connection
- :rocket: Add search box for items in all Connection Panes

### v10.6.0 - 2025-06-24

- :rocket: Start to sketch out Admin Layers UI
- :bug: Fix returned lease on password rotate
- :rocket: Migrate Admin Layers List to TS

### v10.5.0 - 2025-06-21

- :rocket: Allow adding a logo to an ETL Task
- :rocket: Allow adding a favorite to an ETL Task
- :rocket: Redesign Task Selection UI to be more visual
- :rocket: Make Initial Author in Admin Footers look a little nicer

### v10.4.0 - 2025-06-20

- :rocket: Provide UI for uploading a Server Logo

### v10.3.0 - 2025-06-20

- :rocket: Notification support for CASEVACs
- :rocket: Notification support for Alerts
- :tada: ReadOnly connections to support external integrations

### v10.2.2 - 2025-06-18

- :rocket: Reduce logging for known WebSocket Errors

### v10.2.1 - 2025-06-17

- :rocket: Update Web Types

### v10.2.0 - 2025-06-17

- :bug: Fix a bug where CloudFormation Parameters in Layers weren't updating properly
- :bug: Fix a bug where Connection Video Leases didn't get their connection
- :rocket: Automatically infer a `VideoLease.layer` where possible

### v10.1.0 - 2025-06-17

- :tada: Include Route53 Domain in CloudFormation Template -- Note you will have to delete Route53 Domains before deploying this version so they are controlled by IaC

### v10.0.1 - 2025-06-13

- :bug: Need to investigate root casue further but somehow a CloudFormation `ref` worked on CloudFormation template update despite being null but not on a fresh deployment

### v10.0.0 - 2025-06-12

- :rocket: Migrate to VPC 2.0
- This will require significant devops work to migrate without downtime - contact nicholas.ingalls@state.co.us to discuss steps

### v9.4.2 - 2025-06-12

- :rocket: Include Sensor Type & Model in Sidebar

### v9.4.1 - 2025-06-11

- :bug: Remove Debug call to COTAK resource
- :bug: Add `token` query param to Connection Assets

### v9.4.0 - 2025-06-11

- :tada: Introduces UI to add outgoing COT Filters - Closes: https://github.com/dfpc-coe/CloudTAK/issues/671
- :rocket: Add ability to include a Content-Dispo on Connection Assets

### v9.3.0 - 2025-06-10

- :tada: Add support for Public Tilesets
- :rocket: Allow for changin between Vector and Raster basemaps

### v9.2.0 - 2025-06-09

- :tada: Support for "Cutting" features from an external GIS system into COT Markers

### v9.1.0 - 2025-06-06

- :rocket: Consistent Title bars for COT Properties

### v9.0.0 - 2025-06-06

- :rocket: Remove Layer Template table in favour of reimplementation via existing Layer Table so they stay in sync
- :tada: Add preliminary support for 2525D MilSym Icons
- :rocket: Show readonly Unit Status in CoT sidebar if present via MilSym tag
- :rocket: Show readonly GeoFence information in shared Geofences

### v8.45.2 - 2025-06-05

- :bug: Add scoped CSS For Status Style as it was breaking animated status elsewhere in the app

### v8.45.1 - 2025-06-05

- :bug: Fix bug which prevents new layer creation

### v8.45.0 - 2025-06-04

- :rocket: Registered Task Definitions can now be deleted
- :rocket: Remove GroupSelectModal as it is no longer used
- :rocket: Use GroupSelect for Data Sync Creation
- :rocket: Create LayerTaskSelect for ETL Task selection and don't use modal in new Layer Creation flow
- :rocket: Migrate a few Admin/Layer components to Vue Setup as a pre-req to converting them to TS.

### v8.44.0 - 2025-06-03

- :bug: Fix Iconset Menu auth checks
- :rocket: Slightly nicer Icon Select Dropdown

### v8.43.1 - 2025-06-03

- :bug: Fix location of UAS tool wizard button

### v8.43.0 - 2025-06-03

- :rocket: Add GOTO Home Logo
- :rocket: Continue to iterate on merging of data and events codebase
- :rocket: Automatically add archived tags to routes
- :bug: Fix double tooltip
- :bug: Remove a bunch of console.error calls
- :bug: Fix time calc for breadcrumb loading

### v8.42.0 - 2025-05-31

- :rocket: Remove unused Public Bucket **Note** You will need to empty the bucket before deploying

### v8.41.0 - 2025-05-30

- :tada: Begin to sketch out Mission Mode include wiring up `Make Active` Mission Button
- :rocket: Move around zoom buttons to make room for Active Mission Mode
- :tada: Allow server admins to specify default map mode

### v8.40.0 - 2025-05-30

- :tada: Add pitch reset icon to Map view

### v8.39.0 - 2025-05-30

- :tada: Initial Range & Bearing support

### v8.38.0 - 2025-05-29

- :rocket: Improvements to plain text output of HTML Strip function in handlebar templates
- :rocket: Calculate stale value from current time if not explicitly set

### v8.37.0 - 2025-05-27

- :tada: Allow stripping HTML in template defs

### v8.36.0 - 2025-05-23

- :rocket: Make Feature in Feature Menu Draggable
- :rocket: Hovering on Folder should open it after a short timeout
- :rocket: Dropping Feature in folder should append the path and save it
- :rocket: Dragging Feature out of folder should remove path
- :rocket: Improvements to logo customization
- :rocket: Store creator in Connection/Layer/Data objects when possible

### v8.35.1 - 2025-05-20

- :bug: Fix Vue3 related bug on COT Reactivity

### v8.35.0 - 2025-05-20

- :bug: Fix bugs related to MissionToken use in Password Protected Missions

### v8.34.0 - 2025-05-20

- :tada: Add the ability to set personal COT type

### v8.34.0 - 2025-05-20

- :tada: Add the ability to set personal COT type

### v8.33.0 - 2025-05-20

- :rocket: Add the beginnings of integration tests for Connection Managed Video Leases
- :rocket: Perform Mission Name Validation to avoid potential 5xx Error from TAK Server

### v8.32.4 - 2025-05-03

- :bug: Handle edge case of using named network location for media server in Docker Compose not being valid in browser context

### v8.32.3 - 2025-05-03

- :bug: Fix CloudTAK API URL in Docker Compose setup

### v8.32.2 - 2025-05-03

- :bug: Don't notify on your own connection

### v8.32.1 - 2025-05-02

- :bug: Ensure patch Video Lease requests don't reset expiration
- :rocket: Include supported Basemap Actions in TileJSON

### v8.32.0 - 2025-05-02

- :rocket: `API` Support deleting Mission CoTs
- :rocket: Hide edit buttons in CoT view if the user can't edit a COT
- :rocket: Rewrite Notifications pane to be much nicer
- :rocket: Support Mission Creation Notifications

### v8.31.3 - 2025-04-30

- :bug: `API` Publish & Recording should be optional

### v8.31.2 - 2025-04-30

- :bug: `API` Permanent should be an optional field

### v8.31.1 - 2025-04-30

- :bug: `API` Fix URL Encoding

### v8.31.0 - 2025-04-30

- :rocket: `API` Add RTSP Username/Password Template

### v8.30.0 - 2025-04-30

- :rocket: `API` Add Types API for search COT Types
- :rocket: `UI` Add Types Component for searching COT Types
- :bug: Treat Profile API Tokens as User Actions

### v8.29.0 - 2025-04-29

- :bug: Ensure polgon is unhidden if editing is manually stopped
- :tada: Notify on new users popping online
- :bug: Fix Chat Notification message between worker & main thread

### v8.28.0 - 2025-04-29

- :tada: Complete Injector Management UI
- :bug: Update Media Docker image to 3.3.4 to remove some env var requirements

### v8.27.1 - 2025-04-29

- :bug: Small fixes to import system from node-tak

### v8.27.0 - 2025-04-29

- :rocket: Initial support for Repeater Listing & Deleting in Admin UI

### v8.26.0 - 2025-04-28

- :rocket: Sketch out support for UIs for TAK Server operations relevant to CloudTAK

### v8.25.0 - 2025-04-28

- :rocket: Migrate fully to `@tak-ps/node-tak` for TAK Server API Operations

### v8.24.0 - 2025-04-28

- :rocket: Move drawing tools into a submodule of mapStore for significantly cleaner code and future expansion

### v8.23.0 - 2025-04-25

- :bug: Fix a bug where the COT View Component couldn't add new properties due to Vue conflicting with the internal use of a custom Proxy

### v8.22.0 - 2025-04-25

- :rocket: Migrate Icon component to Setup
- :bug: Fix paging update on Data Imports Menu

### v8.21.0 - 2025-04-24

- :tada: Send new `environment:<direction>` Lambda Event on an Environment change in a Layer

### v8.20.0 - 2025-04-24

- :arrow_up: Update to latest node-cot library
- :tada: Support displaying `creator` tags
- :tada: Automatically add `creator` tags on created features

### v8.19.1 - 2025-04-24

- :bug: KML download should download a KML, not GeoJSON

### v8.19.0 - 2025-04-23

- :rocket: Allow exporting Profile Features as GeoJSON or KML

### v8.18.0 - 2025-04-23

- :tada: Allow uploading file from MenuFiles
- :rocket: Migrate MenuTiles to Typescript

### v8.17.0 - 2025-04-23

- :rocket: Show Connection name in Admin Layer List
- :rocket: Show incoming/outgoing/bidirectional status in Admin Layer List
- :rocket: Remove `cron` header by default in Admin Layer List as that is specific to incoming layers
- :bug: Fix filtering bug when JSONata query is set to delete data
- :rocket: Migrate AdminConnection Component to `setup`
- :rocket: Migrate AdminLayer Component to `setup`

### v8.16.0 - 2025-04-22

- :tada: Return TileJSON Actions on ProfileOverlays
- :tada: Introduce Feature API for Basemaps

### v8.15.0 - 2025-04-22

- :tada: Update TileJSON output to v3.0.0
- :rocket: Remove connection wizard as it hasn't gotten any use and significantly increases code base complexity.
- :bug: Fix style overlay update in Admin Overlay editor
- :bug: Fix query style display in Layer Incoming Style Component
- :rocket: Migrate Style Single to `setup`
- :tada: Add the ability to delete features matching a query

### v8.14.0 - 2025-04-21

- :rocket: Expose Public PMTile Endpoints

### v8.13.0 - 2025-04-21

- :rocket: Abstract PMTile operations into class
- :rocket: Update Profile Tile routes to use new shared class
- :rocket: Add TileJSON support for public PMTiles files

### v8.12.0 - 2025-04-20

- :bug: Handle Basemap.collection being null in Basemap UI
- :bug: Allow ZXY Tiles hosted by ESRI MapServer by tightening MapServer matching
- :rocket: Allow parsing `image/<type>` formats in PUT Basemap endpoint

### v8.11.0 - 2025-04-19

- :bug: Migrate RadialMenu to Vue Setup

### v8.10.1 - 2025-04-18

- :bug: Fix path error when editing Lease

### v8.10.0 - 2025-04-18

- :bug: Fix count stats when updating or deleting a DataSync managed via a Connection
- :rocket: `UI` Migrate DataGroups & DataLayers comp to setup
- :rocket: `UI` Migrate WarnChannels component to setup & ts

### v8.9.2 - 2025-04-17

- :arrow_up: Update `@tak-ps/node-cot` to latest version
- :rocket: Increase number of supported rendered features in FeatureIcon component

### v8.9.1 - 2025-04-17

- :arrow_up: Update to `@tak-ps/serverless-http` in PMTiles Task for better express@5 compat.t

### v8.9.0 - 2025-04-17

- :bug: Fix UI Build step due to getOverlayById
- :bug: Fix Stale check on COTs
- :arrow_up: Update Node-CoT

### v8.8.0 - 2025-04-16

- :rocket: Allow opening attachments in a Floating Pane

### v8.7.0 - 2025-04-15

- :rocket: Add username/password support for HLS Streams
- :bug: Fix bug related to authentication payloads from MediaMTX read/write seperated streams
- :rocket: Migrate Refresh buttons to new `TablerRefreshButton` component
- :rocket: Migrate CoordInput component to `setup lang='ts'`
- :bug: Fix Coordinate creation due to proxy error

### v8.6.0 - 2025-04-14

- :rocket: Begin process of merging data and events tasks
- :bug: Fix permanent lease loss if re-saving a permanent lease
- :bug: Show all leases, including expired in admin page
- :rocket: `UI` Add RefreshButton component as a cleaner indication of reloading
- :tada: Show active status in returned User Response

### v8.5.0 - 2025-04-14

- :rocket: Migrate PMTiles Service to routes directory in anticipation of setting up public tiles endpoints

### v8.4.0 - 2025-04-14

- :bug: Ensure Atlas worker isn't constructed more than once by moving shared class into it's own helper file
- :bug: Create new BroadcastChannel for each COT in a remote context
- :rocket: Add `instance` ID to each COT created to greatly assist in debugging

### v8.3.3 - 2025-04-11

- :bug: Allow Null value in CreatorUID in Package List API

### v8.3.2 - 2025-04-10

- :bug: Update DockerCompose with new EnvVars for MediaServer

### v8.3.1 - 2025-04-10

- :bug: Include permanent leases when `expired=false` on VideoLease API

### v8.3.0 - 2025-04-10

- :rocket: Add AllBoolean to expired query param on VideoLease
- :rocket: Implement `lease` AuthResource type on API tokens

### v8.2.0 - 2025-04-10

- :rocket: Add AllBoolean to ephemeral query param on VideoLease

### v8.1.0 - 2025-04-10

- :tada: Handle MediaMTX Auth requests on `/api/video/auth` when `authMethod: internal` is set in MediaMTX

### v8.0.0 - 2025-04-09

- :rocket: Remove Connection Sinks in favor of outgoing layers
- :rocket: Note: Sinks must be migrated manually to etl-arcgis outgoing layer

### v7.33.1 - 2025-04-09

- :bug: Ensure Open Connection status is set in UI on initial load
- :bug: Ensure Atlas Init cannot be called twice

### v7.33.0 - 2025-04-09

- :tada: Allow COTAK API to update password for Connection Cert reissuance
- :tada: `UI` Sketch out AtlasTeam manager
- :bug: Fix TAK Server Connection not getting properly closed when a connection is refreshed

### v7.32.0 - 2025-04-04

- :bug: Fix KML import failure if KMZ included jpg icons

### v7.31.0 - 2025-04-04

- :tada: Add prelim circle mode
- :bug: Fix Video Lease creation in Video Modal if the lease wasn't already "owned" by the CloudTAK server
- :bug: Ensure manual location updates persist to the UI Backend

### v7.30.2 - 2025-04-03

- :rocket: Autocommit version bump

### v7.30.1 - 2025-04-03

- :bug: Ensure ARCGIS_URL is set on new Outgoing Layers

### v7.30.0 - 2025-04-03

- :tada: Show LineString length in CoT sidebar
- :rocket: Show `Circle` for default Overlay Styles

### v7.29.0 - 2025-04-03

- :tada: Show FeatureIcon in CoT Sidebar

### v7.28.0 - 2025-04-02

- :tada: Immediately add COTs to Atlas.Database.cots & introduce `pendingCreate` & `pendingUpdate` queues
- :tada: Add search container for Feature Menu

### v7.27.0 - 2025-04-02

- :bug: Fix scroll on Feature Sidebar

### v7.26.0 - 2025-04-02

- :arrow_up: Update to Express@5

### v7.25.1 - 2025-04-02

- :bug: Allow updating `lambda:UpdateEventSourceMapping`

### v7.25.0 - 2025-04-02

- :rocket: Allow editing directly from the CoT View

### v7.24.0 - 2025-04-01

- :bug: Ensure snapping works without moving the map to refresh snap coordinates in draw mode
- :tada: Introduce Palette support on the backend

### v7.23.0 - 2025-03-28

- :tada: Allow looking up a lease to avoid having to use the Media Server twice
- :tada: Allow setting up recording on a stream
- :rocket: Ensure height/width of Video Player are retained when dragging
- :rocket: Rewrite dragging to avoid file icon while dragging
- :rocket: Video player now fills all available space in div avoiding a mind-the-gap situation

### v7.22.0 - 2025-03-26

- :arrow_up: Update all Core Deps
- :arrow_up: Pin min required NodeJS version to v22 in all Package Files
- :tada: Rewrite of Contacts pane to be more awesome and show what colours are what teams
- :rocket: Allow searching contacts in Contacts Menu
- :white_check_mark: Start to sketch out what testing Connections looks like

### v7.21.0 - 2025-03-21

- :tada: Expose Video Lease API to connection/layers

### v7.20.2 - 2025-03-20

- :bug: Ensure `skipSave` is respected in Atlas Database Worker `add()`
- :bug: Ensure `VideoLease.source_type` & `VideoLease.source_model` are used on creation

### v7.20.1 - 2025-03-20

- :bug: Remove empty SG policy to ensure CloudFormation Drift errors don't alarm

### v7.20.0 - 2025-03-20

- :rocket: `UI` Improvements to Video Lease Manager
- :bug: `UI` Fix `Notififcation` check in Safari

### v7.19.0 - 2025-03-20

- :tada: `UI` Support Path Trees in Feature View Menu

### v7.18.2 - 2025-03-19

- :bug: Video Lease Modal in Admin Page Broken: #547

### v7.18.1 - 2025-03-19

- :bug: Apply SQS Write Permissions to layer-* for outgoing COTs

### v7.18.0 - 2025-03-18

- :rocket: Use Structured Clone on UI BroadcastChannel messages

### v7.17.0 - 2025-03-18

- :bug: Update Lasso mode to expect a Set

### v7.16.0 - 2025-03-18

- :rocket: Move default iconset loading into initial Map Config Payload

### v7.15.0 - 2025-03-18

- :tada: Introduce initial Features menu for more intuitive personal features management
- :rocket: Rewrite COT Tree explorer to use async background calls

### v7.14.0 - 2025-03-17

- :rocket: Show CloudTAK Logo instead of COTAK on configure page

### v7.13.0 - 2025-03-17

- :tada: Rewrite of frontend to use WebWorker

### v7.12.0 - 2025-03-14

- :bug: Improved Environment editing fallback when Capabilities isn't populated
- :rocket: Validate JSON before saving on env editor
- :rocket: Apply defaults to Env in frontend

### v7.11.0 - 2025-03-13

- :rocket: Add debug menu for searching historic COT data

### v7.10.0 - 2025-03-12

- :bug: Fix DataSync limitation checks on LayerIncoming API
- :tada: Add supoort for Duplex/Read/Write channels during Machine User creation when using COTAK API
- :rocket: Rewrite AgenctySelect & Machine User Creation in TS

### v7.9.0 - 2025-03-11

- :bug: Invalidate Layer Ephemeral Cache when making changes to Layer Environment
- :rocket: Add ephemeral Layer Outgoing API endpoints to match Layer Incoming

### v7.8.0 - 2025-03-10

- :rocket: @chriselsen Update outputs related to PMTiles API

### v7.7.0 - 2025-03-10

- :rocket: @chriselsen Fix verbage on login page
- :rocket: Add ability to specify a custom signup URL on login page
- :rocket: Add ability to specify a custom reset password URL on login page
- :rocket: Add ability to specify a custom logo on login page

### v7.6.1 - 2025-03-10

- :rocket: @chriselsen Update License information in CloudTAK Footer

### v7.6.0 - 2025-03-07

- :tada: Introduce file storage at the connection level

### v7.5.0 - 2025-03-07

- :rocket: Introduce a backup editing path to Layer Env if the capabilities object fails to populate

### v7.4.0 - 2025-03-06

- :rocket: Introduce paging on the Video Lease Menu to surface leases that exceed the default limit

### v7.3.0 - 2025-03-05

- :tada: Encode path in ProfileFeature database
- :white_check_mark: Sketch out ProfileFeatures tests
- :white_check_mark: Initial sketching out of NYC coverage

### v7.2.0 - 2025-03-04

- :tada: Implement a check when a file is uploaded via the DataPackage context to see if the upload is already in the DataPackage format and if so just pass it through instead of "double zipping" it
- :rocket: If the upload is not a DataPackage, fall back to creating a new DataPackage in which this upload will be added as a file
- :bug: Fix proper closing of the Zip reader Node-COT Library
- :rocket: Automatically remove the source zip when the DataPackage is parsed.

### v7.1.0 - 2025-02-27

- :bug: Fix issue in ESRI Version Parsing
- :arrow_up: Update DrizzleORM
- :white_check_mark: Add basic ESRI test framework

### v7.0.0 - 2025-02-26

- :rocket: Remove custom AWS CloudWatch metrics as Connection Stability is fairly battletested at this point and costs were significant

### v6.13.0 - 2025-02-26

- :tada: Allow CRUD operations for managing TAK Server Video Connections

### v6.12.1 - 2025-02-25

- :rocket: Include version number in ESRI Errors

### v6.12.0 - 2025-02-25

- :bug: Fix issue where new outgoing layers and sinks couldn't live together

### v6.11.0 - 2025-02-24

- :rocket: Improvements to docker based hosting

### v6.10.0 - 2025-02-12

- :rocket: Add TileJSON generation support for ESRI Feature/Image/Map Services

### v6.9.1 - 2025-02-12

- :bug: Fix ArcGIS Geocoding API Suggest Endpoint

### v6.9.0 - 2025-02-11

- :rocket: Add `hover` feature state to clickable vector layers automatically
- :arrow_up: Update Pinia@3

### v6.8.2 - 2025-02-09

- :bug: Allow creation of Lambda Event Sources

### v6.8.1 - 2025-02-09

- :bug: Allow removal of Lambda Event Sources

### v6.8.0 - 2025-02-09

- :tada: Implement final step in feeding new Outgoing Layers

### v6.7.1 - 2025-02-07

- :bug: Ensure `management` user is retained

### v6.7.0 - 2025-02-07

- :tada: Add support for User auth on MediaMTX Endpoints
- :bug: Fix User filtering on Admin Page

### v6.6.0 - 2025-02-05

- :tada: Add support for ESRI ImageServer in Basemap Editor
- :bug: Fix bug related to setting scope where scope would reset to User
- :tada: Complete support for `collections`

### v6.5.0 - 2025-02-03

- :tada: Add the ability to export a MissionSync archive

### v6.4.0 - 2025-02-03

- :rocket: Call CloudWatch update when incoming/outgoing config are deleted
- :rocket: Add additional permissions for EventSourceMapping
- :rocket: Add ability to delete config from UI

### v6.3.0 - 2025-01-31

- :tada: Add Outgoing APIs

### v6.2.0 - 2025-01-30

- :tada: Sketch out outgoing Config

### v6.1.0 - 2025-01-30

- :rocket: Cacher no longer returns `any` type

### v6.0.1 - 2025-01-30

- :bug: Delete LayerIncoming if it exists when a layer is deleted

### v6.0.0 - 2025-01-30

Note that while the frontend & database have no breaking changes and will be migrated automatically, ALL ETLs LAYERS MUST BE UPDATED!

- :information_source: ETLs must be updated to handle the new flow direction parameter on the `schema()` function
- :rocket: Ephemeral API is now prefixed with `/incoming`
- :rocket: Layer APIs return `incoming: { config }` which is optional
- :rocket: Incoming config is now configured via the `/:layerid/incoming*` API Endpoints
- :rocket: Database migration is performed automatically and no data loss will occur, the user must only ensure that layers are updated to `@tak-ps/etl@8.0.2` or higher
- :bug: Add `alarms=false` default to all layers endpoint
- :rocket Add graceful fallback if AWS Alarms API call fails

### v5.48.2 - 2025-01-28

- :bug: `API` Fix issue where Breadcrumb wouldn't load due to missing callsign

### v5.48.1 - 2025-01-28

- :bug: `API` Parsing errors can be dropped if there are no CoTs to submit to the TAK Server

### v5.48.0 - 2025-01-28

- :bug: `UI` Fix status of Layer Cron if no cron is specified
- :bug: `UI` Turn off loading indicator if layer save fails

### v5.47.0 - 2025-01-24

- :bug: `UI` Fix feat/CoT side bar switcher
- :rocket: Add Secure Username/Pass to VideoLease table
- :bug: Fix webhook role name for creating SubStacks that use webhooks

### v5.46.0 - 2025-01-21

- :bug: `DevOps` Update `python3.8` Lambda as it is being sunset
- :rocket: Add support for full suite of Profile Interest Areas
- :rocket: Add initial Sensor Fusion Support
- :tada: Significant refactor to AdminUser pane
- :bug: Fix search in Data Package list

### v5.45.0 - 2025-01-16

- :tada: `UI` Allow Editing Coordinates
- :bug: `UI` Fix bug in UTM calculations
- :tada: `UI` Show Polygon Area when possible
- :tada` `API` Add Fusion Tables

### v5.44.0 - 2025-01-15

- :rocket: Update Postgres to 17.2

### v5.43.2 - 2025-01-09

- :bug: Fix Connection filtering in CloudTAK Menu

### v5.43.1 - 2025-01-09

- :bug: Fix a bug where lease renewal wouldn't take place

### v5.43.0 - 2025-01-08

- :tada: Allow creating `keywords` on Mission Logs

### v5.42.0 - 2025-01-05

- :bug: Fix coordinate precision when editing features

### v5.41.0 - 2025-01-05

- :tada: Allow editing your own CoT's remarks
- :rocket: Treat one's own location as a typical CoT

### v5.40.0 - 2025-01-03

- :bug: If a custom TAK Group name is not set the group:: prefix is shown to the user when it shouldn't be and is correctly rejected if selected by the PATCH Profile API

### v5.39.0 - 2025-01-03

- :bug: Allow non-email usernames as provided by a TAK Server

### v5.38.0 - 2025-01-02

- :rocket: Rewrite Connection Pane in TS
- :rocket: Use `menu` & `menuitem` for accessibility
- :rocket: Rewrite MissionContents in TS and remove a ton of unused cruft and fix a bunch of bugs around showing imports related to that mission
- :tada: Update to latest node-cot which supports `strict:false` mode for automatically converting an invalid DataPackage into a valid one
- :tada: Use the new `strict: false` mode for automatically importing default Iconsets on a newly provisioned server
- :rocket: Move all the initial loading code to the `Bulldozer` class which runs on server startup

### v5.37.0 - 2024-12-30

- :tada: Add snapping feature when drawing Lines & Polys (thanks to adding the custom function hook @JamesLMilner with [TerraDraw](https://github.com/JamesLMilner/terra-draw/)
- :bug: Fix display of layers on a given connection

### v5.36.0 - 2024-12-29

- :tada: `UI` Implement User Select dropdown
- :rocket: `UI/API`Allow assigning System/Private scope to basemaps via Admin Basemaps console
- :rocket: `UI` Allow assigning Username to Private Basemaps

### v5.35.0 - 2024-12-29

- :rocket: `UI` Migrate AdminServer to TS
- :rocket: `UI` Better responsive behavior

### v5.34.0 - 2024-12-27

- :rocket: Fix style defaults in UI
- :bug: Fix adding layers in UI
- :tada: Add `title` field for Overlays

### v5.33.0 - 2024-12-26

- Move COTAK API Integration into optional config instead of on the Server Page

### v5.32.0 - 2024-12-25

- Converting a ton of the UI To typescript
- Renaming `Basemap.group` => `Basemap.collection` and adding new `BasemapCollection` Table
- Merge ETL Task & Registered task Admin UI into single Admin Page
- Separate admin tabs out by type5

### v5.31.0 - 2024-12-22

- :rocket: Set groundwork for Basemap groups
- :bug: Improved editing behavior

### v5.30.0 - 2024-12-20

- :tada: Globe projection is now surfaced as default map view
- :rocket: Allow switching to mercator projection in display settings

### v5.29.0 - 2024-12-18

- :rocket: Page through AWS Alarms to support layers > AWS default page size
- :bug: Allow multiple alarms for a given layer to influcence alarm state

### v5.28.0 - 2024-12-18

- :tada: Surface shared VideoLeases in API & UI

### v5.27.0 - 2024-12-18

- :rocket: Update Callsign Settings component to TS
- :rocket: Move interval timers and current location to profile store
- :rocket: Add `tak_loc_freq` field to UI and API

### v5.26.0 - 2024-12-17

- :bug: `API` Ensure `channel` is retained in VideoLease POST if set
- :bug: `UI` Show lease expiration/permanence in VideoLease List & Modal

### v5.25.0 - 2024-12-17

- :tada: `API` Rewrite PMTiles in `express/batch-schema` to squash bugs, massively improve readability, and open the door to the ability to run it locally

### v5.24.0 - 2024-12-13

- :tada: `DevOps` Allow DockerCompose mode to use minio configured store

### v5.23.0 - 2024-12-13

- :rocket: `UI/API` Update ManagementURL in COTAK API (if configured) with Connection ID

### v5.22.0 - 2024-12-11

- :tada: `UI/API` Allow System Administrators to manage Video Leases
- :rocket: `UI` Migrate Admin Video pages to TS

### v5.21.0 - 2024-12-11

- :bug: `UI` Allow editing Video Lease fields when creating a new lease
- :bug: `UI` Fix duplicate locked entries being added to Locked Array
- :tata: `UI` Add Breadcrumb Dropdown to select duration of breadcrumb to load

### v5.20.0 - 2024-12-11

- :rocket: `UI` Allow locking the map view to a CoT via the Radial Menu

### v5.19.1 - 2024-12-10

- :rocket: `UI` Ensure switching to Admin Component doesn't throw an error

### v5.19.0 - 2024-12-10

- :rocket: `UI` Update Main Map to TS

### v5.18.4 - 2024-12-09

- :bug: CoT property updates were being rendered but not updated in the underlying store

### v5.18.3 - 2024-12-09

- :bug: Return a 404 Response if CoT history endpoint returns nothing for a given UID

### v5.18.2 - 2024-12-09

- :bug: Fix issue with Row Editor Modal in Layer Environment
- :rocket: Make Loading text white on Connection/Layer/Data

### v5.18.1 - 2024-12-09

- :bug: Fix bug where Connection wasn't cleaned up after the WebSocket was closed
- :bug: Fix bug where path would result in `<dest/>` tag wasn't added

### v5.18.0 - 2024-12-08

- :tada: Allow setting CloudTAK Config values via Config

### v5.17.2 - 2024-12-08

- :bug: Fix `color` not being required in mission layer

### v5.17.1 - 2024-12-06

- :bug: Fix disablement of cron job from web UI

### v5.17.0 - 2024-12-06

- :tada: `UI` Add ability to query BreadCrumb for last hour for a given active user
- :tada: `UI` Only show Edit fns on Radial for CoTs from Mission with edit role
- :tada: `UI/API` Update Layer to support Webhooks & Cron style of deploys
- :rocket: `UI` Migrate LayerConfig to TS
- :rocket: `API` Add `VideoLease.channel` column for future use for channel management of leases
- :rocket: `UI` Migrate Channel Menu to TS
- :rocket: `UI` Add ability to turn all channels on/off from single button
- :rocket: `API` Add `webhooks` field to Layer Template
- :bug: `UI` Remove UI for Layer Query as the backend was removed
- :bug: `API` Fix broken tests
- :tada: `API` Add CoT history endpoints to profile & layer API base paths
- :arrow_up: Update Drizzle to latest versions

### v5.16.0 - 2024-12-02

- :tada: `UI` Add filter support for Share Component

### v5.15.0 - 2024-12-02

- :tada: Update Overlay to use MissionLayerTree for displaying CoTs
- :rocket: Update CoT Class to expose `flyTo` fn
- :rocket: Update MissionLayer to TS

### v5.14.0 - 2024-12-01

- :rocket: Editing Fields for CoTView

### v5.13.0 - 2024-12-01

- :bug: Accidently versioned twice

### v5.12.0 - 2024-12-01

- :tada: `UI` Show Icon if available in `Feature.vue`

### v5.11.0 - 2024-11-27

- :rocket: `UI` Fully migrate Data Package Menu to TypeScript
- :bug: `UI` Fix 404 when Data Package Hash differed from Data Package UID
- :bug: `UI` Fix Package type definition to use Package instead of similiar (and current) Content

### v5.10.0 - 2024-11-27

- :rocket: `UI` Consistent CoT saving for archived CoTs

### v5.9.0 - 2024-11-26

- :rocket: `UI` Allow CoT Marker to update itself via Proxy implementation
- :rocket: `UI` Introduce new click to edit functionality & use for callsign to start

### v5.8.0 - 2024-11-25

- :rocket: `UI` Migrate `Package.vue` to TS
- :rocket: `UI` Migrate `Packages.vue` to TS
- :rocket: `UI` Migrate `Imports.vue` to TS
- :rocket: `UI` Migrate `Import.vue` to TS
- :rocket: `UI` Show Data Sync icon next to Syncs in Overlay Pane
- :rocket: `UI` Allow zooming to bounds of Data Sync in Overlay Panel
- :rocket: `UI` Migrate `Overlays.vue` to TS
- :rocket: `UI` Migrate `CoTView.vue` to TS
- :rocket: `UI` Share origin of CoT in COT type
- :rocket: `UI` Show Data Sync origin in CoTView

### v5.7.0 - 2024-11-23

- :rocket: `UI` Migrate `Feature.vue` to TS
- :bug: `UI` Remove need for `mission` prop of `Feature.vue` in favour of unified `cotStore.get(uid)`
- :rocket: `UI` Add Video Icon support in `Feature.vue`
- :rocket `API` Add Vide Connection Manager V2 APIs
- :rocket `UI` List Video Connection Manager Connections in Video List
- :rocket: `UI` Use `Feature.vue` in Video List Menu
- :rocket:` `UI` Allow opening Video Connection Manager Videos in Video Player

### v5.6.0 - 2024-11-20

- :rocket: `API` Move Font Serving to API for faster website builds
- :bug: `API` Add SRT URL building support
- :rocket` `API` Don't sent expired CoTs to connection if stale < now

### v5.5.0 - 2024-11-19

- :bug: `API` Fix issue with on-server scheduling resulting in massive rate limiting
- :rocket: `DevOps` Start to sketch out S3 Bucket for UI hosting

### v5.4.0 - 2024-11-18

- :tada: `UI/API` Add support for permanent leases

### v5.3.0 - 2024-11-18

- :rocket: `UI` Show play button in Radial
- :tada: `UI` Show video in popout player
- :rocket: `UI` Allow resizing of Video
- :rocket: `UI` Allow dragging of video

### v5.2.0 - 2024-11-15

- :bug: Fix Media CSP in Chrome which uses `blob:` for display
- :rocket: Add support for showing Text styles in Overlay Vector Pane
- :rocket: Add support for serving tiles directly from an ESRI Feature Server

### v5.1.0 - 2024-11-14

- :rocket: Show soft error if output schema could not be determined in LayerEnvironment component

### v5.0.2 - 2024-11-13

- :bug: Don't delete container layer if empty

### v5.0.1 - 2024-11-13

- :rocket: More granular check for Notification variable

### v5.0.0 - 2024-11-13

- :rocket: `API` Remove DynamoDB backend for feature store as it is no longer used and suffered from a massive memory leak & assoc. layer features APIs
- :rocket: Migrate MissionLayerTree & MissionUsers to TS
- :rocket: Add support for recursive/nested folders in Mission Sync layers UI
- :rocket: Add support for automatically creating/deleting folders via `path` attributes from ETLs when using Data Sync

### v4.37.0 - 2024-11-12

- :bug: Fix issue where if the WebTAK API wasn't hosted on `443` then CloudTAK Could not be configured

### v4.36.0 - 2024-11-08

- :rocket: `DevOps` Restrict all ECS Task Traffic as coming from the ALB

### v4.35.0 - 2024-11-08

- :bug: `DevOps` Tighten up Media Task SG ingress to only needed ports. Note: You will have to deploy this by manually setting the ingress ports to [] and then setting them to the ports in this version

### v4.34.0 - 2024-11-07

- :bug: Fix subscription bug where an unsubscribe wouldn't clean up the cotstore.subscription
- :tada: Allow subscribed missions to be exported as Data Packages
- :rocket: Migrate Mission menu to TS
- :rocket: Migrate Menu to TS
- :rocket: Increase non-admin lease time to 24 hours

### v4.33.0 - 2024-11-06

- :tada: Allow creating a Public DataPackage from a selection of CoTs
- :bug: Fix CSP Policy Issue when a ROOT_URL needs to be replaced (formerly done in ./start, now done in nginx.conf.js)
- :bug: Remove all Public Access to RDS Instances

### v4.32.1 - 2024-11-04

- :arrow_up: Update to latest node-cot

### v4.32.0 - 2024-11-04

- :rocket: Migrate Missions List to TS
- :rocket: Automatically subscribe to a mission if you create it
- :data: Add ability to share a list of CoTs with a mission if subscribed
- :bug: Fix issue where Mission Data wouldn't populate after subscribe
- :bug: Creating Mission with password results in error due to call to /role with undefined
- :bug: Attempting to subscribe to a mission with a password results in an error
- :bug: Battery Status not shown on CoT View

### v4.31.2 - 2024-11-03

- :bug: `UI` Fix Initial Basemap Load

### v4.31.1 - 2024-11-02

- :bug: `API/UI` Fix Mission Sync Subscription

### v4.31.0 - 2024-11-01

- :rocket: `API/UI` Allow Sharing Basemaps

### v4.30.0 - 2024-10-31

- :rocket: `API` Ensure Media Server is resynced on VideoLease Patch call

### v4.29.0 - 2024-10-31

- :bug: `UI` More generic location error handling in the CloudTAK UI
- :bug: `UI` Ensure `Notification` api object is present

### v4.28.0 - 2024-10-29

- :rocket: `API` Strongly type Mission Subscription Roles API
- :rocket: `UI` Cleaner Share Menu
- :rocket: `UI` Add ability to delete multiple selected markers
- :tada: `DevOps` Add ability to optionally exec into container
- :bug: `UI` Fix error when clicking on find my location button if no location can be found
- :rocket: `UI` Migrate `Select` modal to use `Feature` component for CoT listing
- :rocket: `UI` Show Colour and Geometry type in `Feature` component
- :tada: Add 0 Invocation Alarms to ETL Layers

### v4.27.0 - 2024-10-26

- :rocket: `DevOps` Generate nginx config from NodeJS script to disable CSP in docker compose
- :rocket: `API` Update Core Deps
- :tada: `API` Load CloudTAK-Data repo in Docker image
- :tada: `API` Load Basemaps when no basemaps have been configured in CloudTAK from CloudTAK-Data repo to avoid blank map in first login of new server

### v4.26.0 - 2024-10-25

- :bug: `API` Add support for `%` decoding in PMTiles URL Validity Check
- :rocket: `UI` Use `TablerIconButton` for buttons in Overlay manager to improve accessibility
- :rocket: `UI` Fix Delete Icon size in Overlay Manager
- :rocket: `UI` Add CloudTAK Gradient to backend

### v4.25.0 - 2024-10-25

- :rocket: `DevOps` After analyzing our traffic for the past 60 days we didn't have a PMTiles invocation above 100mb. Reduced Lambda Memory to 256mb

### v4.23.0 - 2024-10-25

- :rocket: `PMTiles` Standardize Error Format

### v4.22.0 - 2024-10-24

- :rocket: `DevOps` Add KMS Key Alias

### v4.21.0 - 2024-10-23

- :rocket: `UI` Snazz up the login page
- :rocket: `UI` Rewrite AdminUser.vue in TS
- :rocket: `UI` Add support for JS Notification API

### v4.21.0 - 2024-10-17

- :bug: Fix Iconset Filter in UI
- :tada: Add `data_alt` field to show a different icon in CloudTAK than the Iconset Default
- :bug: Automatically resize to a width of 32px on all spritesheets
- :bug: Fix a bug where CoT messages that didn 't need to be updated in a Data Sync were injected into the channel

### v4.20.0 - 2024-10-17

- :tada: `UI` Add ability to renew lease & show if lease is expired
- :rocket: `UI` Show expired leases in Lease List
- :rocket: `API` Add ability to PATCH duration
- :rocket: Migrate VideoLeaseModal to TS

### v4.19.2 - 2024-10-17

- :arrow-up: Update to `@types/express@5`

### v4.19.1 - 2024-10-16

- :rocket: Match actual `status` to status returned in body

### v4.19.0 - 2024-10-16

- :rocket: Show Mission Sync password errors inline
- :bug: Fix `ownerRole` response types which had resulted in error on Mission Create
- :tada: Allow for tolerant GeoJSON parsing and return failed features & reason in response
- :rocket: Start to use `TablerIconButton` for standard accessibility features
- :rocket: Use `TablerDelete` when deleting Mission Sync Logs

### v4.18.1 - 2024-10-15

- :rocket: Delete leases when possible

### v4.18.0 - 2024-10-15

- :tada: Add a modal if the Profile hasn't been configured

### v4.17.0 - 2024-10-15

- :tada: Add the ability to set custom group names in the TAK_Group dropdown

### v4.16.0 - 2024-10-15

- :rocket: Add `group::` config
- :rocket: `UI` Show None state if no logs are present
- :tada: `UI` Sketch out Mission Container Class
- :rocket: Log updates from another device in subscribed mission will now automatically show up
- :rocket: Migrate MissionLog pane to TS
- :rocket: `UI` Show keywords array
- :rocket: `API` Strongly Type MissionLog keywords

### v4.15.1 - 2024-10-14

- :bug: `UI/API` Disallow name changes to Data Syncs

### v4.15.0 - 2024-10-14

- :bug: `UI` Fix bug where a refresh wouldn't add Data Sync layer back on map state
- :rocket: `UI` Strongly Type the MissionLog Menu
- :rocket: `UI` Avoid a full mission refresh when a log is added or deleted

### v4.14.0 - 2024-10-14

- :rocket: `API` Add List Logs endpoint

### v4.13.0 - 2024-10-10

- :tada: `UI/API` Add support for storing TAK Derived LineStrings & Polygons to an ESRI Sink
- :rocket: `UI` Add a bunch more `role=button` & `tabindex=0` for accessibility
- :rocket: Migrate `DevOps` from old `AWS_DEFAULT_REGION` => `AWS_REGION` end var

### v4.12.0 - 2024-10-10

- :rocket: `UI` Show Log Creation by default if MISSION_WRITE permission is present

### v4.11.0 - 2024-10-10

- :rocket: `UI` Add Chat button from CoTView context to create a new chat
- :rocket: `UI` Fix header of individual chat pane by using MenuTemplate component

### v4.10.0 - 2024-10-10

- :rocket: `UI` Enable Mission_Diff mode by default
- :bug: `API` Ensure connection subscription is created on initial DataSync creation

### v4.9.0 - 2024-10-09

- :rocket: `DevOps` Add top level build script for pushing ECR Images to given AWS account
- :rocket: `DevOps` Switch GH Actions to use new build pipeline

### v4.8.0 - 2024-10-09

- :rocket: `UI` Hide CoTView properties with no values
- :rocket: `UI` Allow adding properties such as Video/Sensor/Attachment via a 3 dot button
- :tada: `UI` Support editing Sensor values in CoTView (Still not viewable on map)

### v4.7.0 - 2024-10-07

- :rocket: `UI/API` Add initial configuration mode
- :rocket: Rename `task-{{sha}}` to `data-{{sha}}` to match folder names

### v4.6.0 - 2024-10-03

- :rocket: `UI` Add Sector Drawing Mode

### v4.5.1 - 2024-10-02

- :rocket: `UI` Use colour to show terrain enablement state
- :rocket: `UI` Allow toggling 3D terrain on and off

### v4.5.0 - 2024-10-02

- :tada: `UI` Show a 3D Terrain button if 3D Terrain is enabled

### v4.4.2 - 2024-10-02

- :rocket: `API` Start to make improvements to caching behavior on initial load

### v4.4.1 - 2024-10-01

- :bug: `API` Set `useCache=true` when making Group List calls

### v4.4.0 - 2024-10-01

- :rocket: `UI` Use geolocation.watchPosition API instead of individual getLocation calls

### v4.3.0 - 2024-10-01

- :tada: Add the ability to see what channels a user has active (limited to channels you have access to)

### v4.2.0 - 2024-09-30

- :white_check_mark: Add initial Basemap Tests
- :white_check_mark: Add initial Server Config Tests
- :rocket: Add initial Certificate expiry API for admin cert

### v4.1.1 - 2024-09-26

- :bug: `API` Fix const assignment

### v4.1.0 - 2024-09-26

- :rocket: `API` Support `{$q}` variable for Basemaps (Quadkeys)

### v4.0.0 - 2024-09-25

- :rocket: `UI/API` Consolidate Server Overlays & Basemaps into a single Table with an `overlay: true` differentiation

### v3.38.2 - 2024-09-25

- :rocket: `UI` Support dual icon formats in IconSelect component

### v3.38.1 - 2024-09-25

- :rocket: `UI` Dedupe features at top of click event to avoid MultipleFeats opening with a single Feature

### v3.38.0 - 2024-09-25

- :rocket: `UI` Implement Lasso Select
- :rocket: `UI` Fix duplicate MultipleFeats component entries
- :bug: `API` Relax phone number requirements for System Admins

### v3.37.0 - 2024-09-25

- :rocket: `UI` Add course indicator for Skittle dots
- :rocket: `API` Add Video API Support

### v3.36.0 - 2024-09-24

- :rocket: Mirror sent headers on Overlay and Basemap

### v3.35.1 - 2024-09-24

- :bug: Fix clickable layer regression now that layer styles are saved to the database

### v3.35.0 - 2024-09-24

- :tada: Add a `{{fallback key1 key2 etc}}` helper for Handlebar templates

### v3.34.0 - 2024-09-24

- :rocket: Add cache of default Font Glyphs
- :rocket: Add support for increased number of MapLibre layer types
- :rocket: Add shared MapLibre Style Layers component
- :rocket: Allow raw editing of MapLibre styles

### v3.33.0 - 2024-09-20

- :bug: `UI` Fix BaseMap Menu `Create` Button
- :bug: `UI` Fix listing server overlays in CloudTAK Menu
- :rocket: `API/UI` Add support for setting min/max zoom
- :rocket:  `API` Migrate `styles` columns to Unknown array type
- :bug: `API` Fix Maplibre GL Style Validation which to date hasn't been used
- :rocket: Add Server Overlay `/tiles` and ZXY endpoints
- :rocket: Save Styles to database for given layers
- :rocket: `UI` Dynamically regenerate source and layer IDs from provided styles
- :tada: Write TileJSON proxy which speeds up tile passthrough by roughly 8x


### v3.32.0 - 2024-09-18

- :bug: Fix CSP headers to allow Video Server access
- :rocket: Add `ephemeral` flag to Video Lease for temporarily proxy leases
- :rocket: Switch Basemap Format to dropdown element instead of free-text
- :bug: Fix lease generation UI bug where an ID wasn't properly populated upon creation
- :rocket: Update node-cot to support parsing CoTs with present (but empty) video tags
- :rocket: Gracefully catch errors and display inline for Video Player

### v3.31.0 - 2024-09-17

- :rocket: Basemap parsing and typing improvements

### v3.30.0 - 2024-09-16

- :rocket: Allow editing settings of Video Service from CloudTAK
- :rocket: Allow setting up temporary leases from CloudTAK
- :rocket: View information about a given path
- :rocket: Show Ports associated with given Video Protocol
- :rocket: Add built-in video player to CoT View

### v3.29.0 - 2024-09-11

- :bug: `UI` Fix search box offset - https://github.com/dfpc-coe/CloudTAK/issues/330
- :rocket: `UI` Disabled Text Selection on Multiple Feature Component - https://github.com/dfpc-coe/CloudTAK/issues/331
- :rocket: `UI` Multiple feature component now uses `Feature` component for rendering list
- :rocket: `UI` Show icon for Import Type - https://github.com/dfpc-coe/CloudTAK/issues/329
- :rocket: `UI` Show attachment images that are png or jpg inline - https://github.com/dfpc-coe/CloudTAK/issues/259

### v3.28.0 - 2024-09-11

- :tada: `DevOps` CF Parameter `HostedURL` must omit protocol - ie: map.cotak.gov not https://map.cotak.gov
- :tada: `DevOps` CF Parameter SSL Certificate must support two wildcards - ie `*.map.cotak.gov` and `*.cotak.gov` to ensure PMTiles Task traffic is over https
- :rocket: `DevOps` Disable HTTP PMTiles API
- :bug: `UI` Fix Settings Icon in Menu

### v3.27.0 - 2024-09-10

- :rocket: `DevOps` Add additional security headers

### v3.26.1 - 2024-09-10

- :rocket: `DevOps` Remove `forever` in favour of new ECS Restart Policy

### v3.25.1 - 2024-09-09

- :bug: `UI` Fix logo size in login/loading
- :rocket: `API` Add additional security headers

### v3.25.0 - 2024-09-06

- :rocket: `API` Initial support for routes

### v3.24.0 - 2024-09-06

- :rocket: `UI` Add Phone Component

### v3.23.0 - 2024-09-05

- :rocket: Automatically add archived tag to ProfileFeature objects as it is implied when they are saved
- :tada: Add relative time to CoT View panel and basic switcher from relative <=> absolute
- :rocket: Convert timediff to TS and add support for future relativity, doesn't that sound fancier than it is.

### v3.22.0 - 2024-09-05

- :arrow_up: Update to node-cot@12 to fix type coercion - https://github.com/dfpc-coe/node-CoT/issues/36
- :rocket: Tighten up accuracy requirements for live location updates

### v3.21.1 - 2024-09-05

- :bug: `UI` More lenient permission check for location denied

### v3.21.0 - 2024-09-04

- :bug: `UI` Fix Coordinate Input error due to lack of ID generation
- :rocket: Add type selection in Coordinate Input Modal

### v3.20.3 - 2024-09-04

- :bug: `UI` Fix Point Icon Selection

### v3.20.2 - 2024-09-04

- :bug: `UI` Fix warning about use of THead

### v3.20.1 - 2024-09-04

- :bug: `UI` Use computed property on Task List

### v3.20.0 - 2024-09-04

- :tada: `UI` Add the ability to filter by Layer Task type in Admin UI

### v3.19.0 - 2024-09-04

- :tada: Add ephemeral column to Layer table

### v3.18.0 - 2024-09-03

- Remove use of `MartiAPI` env var in favour of database value
- Move login call to TAK API wrapper
- Add `minio` Docker package for alternate S3 API
- Remove `--local` option
- Allow accessing Password Protected Missions - Closes: https://github.com/dfpc-coe/CloudTAK/issues/289

### v3.17.0 - 2024-08-30

- :tada: Enable live location updates for mobile users

### v3.16.2 - 2024-08-30

- :arrow_up: Update task/pmtiles dependencies
- :bug: `API` Fix bug in CoT submission

### v3.16.1 - 2024-08-30

- :arrow_up: Update task/hook dependencies

### v3.16.0 - 2024-08-30

- :rocket: `UI` Remove DataUser menu in favour of unified Files Menu
- :rocket: `UI` Truncate File Name in File Menu - Closes #302
- :rocket: `UI` Add a file to overlay from File Menu - Closes: #291
- :arrow_up: Update to latest drizzle versions
- :tada: Enable TS `strict: true` mode

### v3.15.0 - 2024-08-28

- :tada: `UI` Use new TerraDraw Angled Rectangle Mode thanks to @JamesLMilner

### v3.14.1 - 2024-08-28

- :bug: `UI` Fix trim call on non-existant callsign field

### v3.14.0 - 2024-08-28

- :tada: `API` Add preliminary support for importing KMLs

### v3.13.1 - 2024-08-28

- :bug: `UI` Map Load as manual promise to avoid unstyled icons/mission updates

### v3.13.0 - 2024-08-27

- :rocket: `UI` Store Mission Metadata for actively subscribed missions
- :tada: `UI` Create first Vue/Typescript file in the frontend

### v3.12.0 - 2024-08-26

- :rocket: `UI` Use CoTView for Mission API COTs
- :bug: `API` Fix bug in MissionLayer GUID lookup

### v3.11.2 - 2024-08-26

- :rocket: `API` Migrate remaining endpoints where possible to allow GUID lookup for missions

### v3.11.1 - 2024-08-26

- :bug: `API` Mission#latestFeats API would return empty array if only a single Feature were in a MissionSync

### v3.11.0 - 2024-08-26

- :tada: `UI/API` Add ability to view stream locations in Lease Panel

### v3.10.1 - 2024-08-26

- :bug: `UI` Fix thrown error on expired/invalid token when already at the login page

### v3.10.0 - 2024-08-25

- :tada: `API/UI` Fully merge file imports into CloudTAK UI
- :rocket: `UI` Fully remove Profile section of UI

### v3.9.1 - 2024-08-23

- :bug: `API` Fix login bug on invalid token

### v3.9.0 - 2024-08-23

- :rocket: `UI` Add Copy functionality to CoTView

### v3.8.0 - 2024-08-22

- :rocket: `API` Add MediaMTX Path Creation
- :rocket: `API` Add MediaMTX Path Deletion
- :Rocket: `API` Wire up delete/create from Video Lease API via VideoControl

### v3.7.0 - 2024-08-22

- :rocket: Expose Video Service Config Options
- :rocket: Move Video Lease UI to CloudTAK Menu
- :rocket: Allow deleting Video Lease
- :rocket: Add Video Service Management UI Section in Admin Dashboard
- :rocket: Add Authentication to Video Server

### v3.6.0 - 2024-08-21

- :rocket: `API/UI` Enforce at least 1 channel on Machine User creation

### v3.5.0 - 2024-08-21

- :bug: `API` Roll back to detachContents call for MissionSync until TAK Server supports this in 5.3

### v3.4.0 - 2024-08-12

- :bug: `UI` Fix bug in ArcGIS UI When portal wasn't set
- :rocket: Switch to direct GUID calls when possible in Mission.js API
- :tada: Add editing support for Server Overlays

### v3.3.0 - 2024-08-12

- :arrow_up: node-tak & node-cot to latest versions
- :bug: `UI` Fix date bug in asset list

### v3.2.0 - 2024-08-12

- :rocket: Increase FiFo Sink Throughput

### v3.1.0 - 2024-08-12

- :tada: Use CoT submission for DataSync delete

### v3.0.1 - 2024-08-12

- :bug: For an unknown reason CloudFormation needs the list permission now, reasonable but not sure what changed

### v3.0.0 - 2024-08-12

- :rocket: **Breaking** Create Mission Syncs with POST request, simplifying the internal code
- :rocket: Padding above filter boxes in menu
- :bug: Fix scrolling in CoTView raw mode
- :rocket: Fix margins/padding in Mission Sync logs
- :rocket: Use unified GroupSelect, adding search/filtering
- :rocket: Show subscribed missions at top of Missions Menu

### v2.99.0 - 2024-08-10

- :rocket: `UI` PWA now supports live location while on the move

### v2.98.0 - 2024-08-09

- :rocket: `UI` Use fitBounds where appropriate

### v2.97.0 - 2024-08-09

- :rocket: `UI` Show COT Type as a human readable value
- :rocket: `UI` Show X button instead of back on menus that will close to the map

### v2.96.0 - 2024-08-09

- :rocket: `UI` Add a Mission Tree to Overlay panel

### v2.95.1 - 2024-08-08

- :rocket: `UI` Get rid of `moment` entirely

### v2.95.0 - 2024-08-08

- :bug: `UI` Significant perf improvement in rendering large number of features by dropping moment in favour of native dates

### v2.94.0 - 2024-08-08

- :bug: `UI` Route `feat` vs `cot` messages property from Multiple Select Comp.
- :rocket: add COT container for incoming COTs to serve as a class for functions on a COT
- :rocket: update the container on COT messages with same UID instead of replacing feature
- :tada: Add `as_rendered` function to only encode the core properties required for map rendering

### v2.93.0 - 2024-08-07

- :tada: `API` Add flow log tags to CloudTAK Layer data
- :tada: `UI` Use Lng/Lat in Coordinate boxes
- :rocket: `UI` Add PWA logo and safari settings
- :rocket: Start adding alt text and roles to buttons

### v2.92.1 - 2024-08-07

- :bug: `UI` Fix scrolling on backend

### v2.92.0 - 2024-08-06

- :bug: `UI` Re-introduce CoT reset on channel change which was dropped when the menu router was introduced
- :rocket: `UI` Remove a CoT from the cot store on delete intead of retaining unrendered features
- :tada: Automatically attach attachments in DataPackage when a CoT is shared

### v2.91.0 - 2024-08-06

- :tada: `API/UI` Add ability to attach Attachments to a CoT

### v2.90.0 - 2024-08-06

- :tada: `UI` Add initial PWA basics

### v2.89.0 - 2024-08-05

- :rocket: `UI` Add attachments section
- :tada: `API` Process attachments that come in via DataPackages

### v2.88.0 - 2024-08-04

- :rocket: `UI` Add `Elevation` component where relevant in CoTView

### v2.87.2 - 2024-08-01

- :bug: `UI` Fix Unmount behavior on CloudTAK Map Page

### v2.87.1 - 2024-07-31

- :bug: `API` Fix Global ID validation bug

### v2.87.0 - 2024-07-31

- :rocket: `API/UI` Allow ID overrides in Style Editor
- :data: `UI` Add enabled toggles for Global Overrides
- :bug: `UI` Fix opacity slider which wouldn't save

### v2.86.0 - 2024-07-31

- :bug: `API/UI` Allow specifying Alarm Options

### v2.85.3 - 2024-07-31

- :bug: `UI` Make Delete ProfileFeature call after removing from map

### v2.85.2 - 2024-07-31

- :bug: `API` New deployments had `opacity` as an integer => change to float

### v2.85.1 - 2024-07-31

- :bug: `API` Return empty features array on empty DataSync

### v2.85.0 - 2024-07-31

- :rocket: `UI` Move API Tokens under CloudTAK Settings

### v2.84.0 - 2024-07-30

- :rocket: `API` Switch to static XML parsing for Mission Sync Contents for :racehorse:

### v2.83.1 - 2024-07-30

- :rocket: `API` Add Access Logs

### v2.83.0 - 2024-07-30

- :rocket: `API` Add Alarm columns to Layer/LayerTemplate for future use in AWS CF gen for ETLs
- :rocket: `API` Send ELB logs to elb-logs bucket

### v2.82.0 - 2024-07-29

- :rocket: `API` Remove use of `check-geojson` in favour of `InputFeature` schema definition from node-cot
- :rocket: `API` Introduction of a cache system for reusing compiled handlebar templates within a single feature collection payload

### v2.81.0 - 2024-07-29

- :rocket: `UI` Point Type Selection

### v2.80.3 - 2024-07-29

- :bug: `API` More persistant retry on connection fail
- :rocket: `API` Retry Mission Subscription on ECONNREFUSED

### v2.80.2 - 2024-07-29

- :bug: `UI` Ensure basemap creation on initial account creation doesn't error

### v2.80.1 - 2024-07-26

- :bug: `API` Ensure emails are always lowercased

### v2.80.0 - 2024-07-26

- :rocket: `UI` Allow deleting CoTs or Groups of CoTs from TreeCoT Overlay view

### v2.79.0 - 2024-07-25

- :rocket: `UI` Parallel init & hide map interactions until map is loaded

### v2.78.0 - 2024-07-25

- :rocket: `UI` Parallel init & hide map interactions until map is loaded

### v2.77.2 - 2024-07-25

- :rocket: `UI` Fix ID Strategy bug with TerraDraw

### v2.77.1 - 2024-07-24

- :rocket: `UI` Add ability to delete Import

### v2.77.0 - 2024-07-24

- :rocket: `UI` Slightly more comprehensive version of CoT Trees in overlay viewer
- :bug: `UI` Fix recursive bug in Coordinate Entry
- :bug: `API` Make CreatorUID optional in Data Package API as it was 400ing for certain users

### v2.76.0 - 2024-07-23

- :bug: `UI` Fix bug in initial load of MissionData
- :rocket: `API` Wire up import manager => Asset Transform (this still needs UX work but it does work)
- :tada: Add initial Import Delete API

### v2.75.1 - 2024-07-22

- :bug: `API` Limit imports listing

### v2.75.0 - 2024-07-22

- :rocket: `UI` Fix drag-and-drop upload in CloudTAK Map view
- :rocket: `UI` Add manual import button in Imports Menu
- :rocket: `UI` Show Import not found inline in import menu

### v2.74.0 - 2024-07-22

- :rocket: `UI` Complete rewrite of Overlay management
- :rocket: `UI` Support saving Basemaps to ProfileOverlay

### v2.73.1 - 2024-07-19

- :rocket: `UI` round coordinates in Point Input
- :rocket: `UI` Only show point input, close underlying menu

### v2.73.0 - 2024-07-19

- :rocket: `UI` Implment user suggestions for "clickable" contacts vs a seperate zoomTo button
- :rocket: `UI` Divide contacts into active and recently offline

### v2.72.0 - 2024-07-18

- :rocket: `UI` Map incoming CoTs from Missions to their correct layer

### v2.71.0 - 2024-07-17

- :bug: `UI` Release the Integration Wizard - a new workflow for quickly creating Layers from Templates

### v2.70.3 - 2024-07-16

- :bug: `UI` Fix login Component redirecting to login component - resulting in stalled loading pane

### v2.70.2 - 2024-07-16

- :rocket: `UI` Update vue-tabler

### v2.70.1 - 2024-07-16

- :rocket: `UI` Add `required` & `description` to Layer Env editor

### v2.70.0 - 2024-07-16

- :rocket: `UI` Add Search boxes to admin sub-pages

### v2.69.0 - 2024-07-16

- :rocket: `API` Add suggest/forward API endpoints
- :rocket: `UI` Add mainpage support for forward geocoding

### v2.68.0 - 2024-07-15

- :rocket: `UI` Add ability to create/manage/delete Layer Templates
- :rocket: `UI` Add ability to use a layer template from the Layer Creation component
- :rocket: `API` Backend/DB changes to support Layer Templates
- :rocket: `UI` Move CoT overlay tree view to it's own component to keep the overlay component clean

### v2.67.2 - 2024-07-15

- :rocket: `UI` Distinction between refresh and connection cycle

### v2.67.1 - 2024-07-15

- :bug: `API` Fix mission data count

### v2.67.0 - 2024-07-15

- :rocket: `UI` Show Tree based filtering view for Teams
- :bug: `API` Ensure ESRI API Response is returned on errors

### v2.66.0 - 2024-07-11

- :rocket: `UI` Show Panel menu in collapsed state by default
- :rocket: `UI` Show tooltips for all menu items in default panel
- :rocket: `UI` Add alt text for login page
- :rocket: `API` Destory TLS connection for ephemeral connections if there are no more active WS connections

### v2.65.1 - 2024-07-10

- :rocket: `UI` Smarten up Share Panel

### v2.65.0 - 2024-07-10

- :rocket: Avoid small buttons with widly different functionality
- :rocket: Move 4 different creation options into human readable mode-switch buttons
- :rocket: Switch modal behavior to cards based on state of mode-switcher
- :rocket: Add ability to dynamically create Machine User (list Channels & Create User)
- :rocket: Move Agency Selection to inline
- :rocket: Add ability to delete mission data packages
- :rocket: Add ability to share mission data packages
- :rocket: Add ability to create mission data packages

### v2.64.0 - 2024-07-03

- :rocket: Add prelim support for QuickPics

### v2.63.0 - 2024-07-02

- :rocket: Automatically broadcast imported DataPackage CoTs

### v2.62.0 - 2024-07-02

- :arrow_up: Update to node-tak@9.0 to include `ackrequest`
- :bug: Fix layer redeploy endpoint

### v2.61.2 - 2024-07-02

- :arrow_up: Update to node-tak@9.8 to include Point, Poly, LineString shape support & basic styling

### v2.61.1 - 2024-07-02

- :arrow_up: Update to node-tak@9.6 to truncate coordinates to something reasonable

### v2.61.0 - 2024-07-01

- :arrow_up: Update to node-tak@9.5 to support Circles

### v2.60.0 - 2024-07-01

- :rocket: `UI` Fix stroke size in CloudTAK/Draw Rectangle
- :arrow_up: Update to node-tak@9.4 to support target cursor

### v2.59.1 - 2024-06-29

- :rocket: `UI` Fix stroke size in Layer Pane

### v2.59.0 - 2024-06-29

- :rocket: `UI` Add Video Lease Creation

### v2.58.0 - 2024-06-29

- :rocket: `API` Add basic Video Lease APIs & UI
- :rocket: `UI` Allow setting Overlay position

### v2.57.0 - 2024-06-24

- :rocket: `API` JWTs are now set to expire after 16 hours by default

### v2.56.0 - 2024-06-24

- :rocket: `API` Make a API call to ensure certificate is valid GET login

### v2.55.0 - 2024-06-24

- :rocket: `API` Make a API call to ensure certificate is valid POST login

### v2.54.0 - 2024-06-24

- :bug: `UI` Add search and paging to Task Selection

### v2.53.1 - 2024-06-24

- :bug: `UI` Fix Task Version Check

### v2.53.0 - 2024-06-24

- :rocket: `UI/API` Add Registered Tasks with READMEs

### v2.52.0 - 2024-06-21

- :rocket: `UI` Show CoTs in their appropriate layers (if any)

### v2.51.0 - 2024-06-21

- :rocket: Helper functions to get single Layer from Mission Sync Layers
- :rocket: Helper function to get `latestFeats` from single Layer
- :rocket: Perform Mission Diff on Layers

### v2.50.0 - 2024-06-20

- :rocket: `API` Add GeoFence (de)serializing support for CoTs

### v2.49.0 - 2024-06-20

- :rocket: `UI` Save redirect state when login is required
- :rocket: `UI` Add delete button to CoTView
- :rocket: `UI` Show video URL as a stopgap until RTSP streams can be viewed

### v2.48.0 - 2024-06-20

- :rocket: `UI` Allow Renaming Data Sync Layers
- :bug: `API` Add `uids` array when not present in MissionLayers API

### v2.47.2 - 2024-06-20

- :bug: `API` Add UIDs array to all UID layers

### v2.47.1 - 2024-06-20

- :bug: `UI` Fix Web Lints

### v2.47.0 - 2024-06-20

- :rocket: `UI` Add Admin page for listing Data Syncs
- :rocket: `UI` Add "Create Connection" Button in Admin Connection List

### v2.46.0 - 2024-06-20

- :bug: `API` Guidance from ARA to switch to `UID` as Data Sync type
- :rocket: `API` Support changing types automatically on a connection managed Data Sync
- :rocket: `API` Add `path` to push data to a Data Sync automatically
- :rocket: `UI` Show number of features in a UID type Data Sync UID Layer

### v2.45.0 - 2024-06-18

- :rocket: More comprehensive `rate()` parsing

### v2.44.0 - 2024-06-17

- :bug: Surface AGOL errors for addFeatures & updateFeatures
- :rocket: Batch Hook Queue submissions where possible

### v2.43.0 - 2024-06-17

- :rocket: `UI` Global Callsign now only shows as a single TextInput as newlines aren't respected
- :rocket: `API` `node-(cot|tak)` updated to latest version which uses GeoJSON simple style spec 0-1 opacity values
- :rocket: `UI/API` Update all Style Specs to use new 0-1 values
- :rocket: `UI` Add Point entry for `marker-opacity`

### v2.42.0 - 2024-06-13

- :rocket: `UI` Mission CoT updates will be posted to the correct Mission Layer

### v2.41.0 - 2024-06-13

- :rocket: `UI` Update UI to support point color and opacity
- :arrow_up: `API` Update node-cot for GeoJSON Point Styling

### v2.40.0 - 2024-06-13

- :rocket: `API` Ensure `mission_groups` is set if `All Groups` function is used when creating Data Sync
- :rocket: `UI` Disable Mission Role and set value to READONLY

### v2.39.0 - 2024-06-13

- :rocket: `API` Add indexes to Iconsets & Basemaps for user based lookup
- :rocket: `API` Update base image to Alpine 19
- :white_check_mark: `API` Updated lint globs as some files were being missed
- :bug: `await` on Hook Queue submission as errors were nuking the server
- :bug: Support mission subscriptions based on certificate subject when no SA CoT is ever sent
- :rocket: Avoid use of `attachContents` now that `<dest/>` tags are working as expected
- :rocket: Remove mission from Profile Overlay if it no longer exists

### v2.38.0 - 2024-06-11

- :rocket: Add Favicon for UI
- :rocket: Add basic Mission Sync to GROUP
- :bug: Fix bug in node-cot which resulted in only a single feature loaded from Missions

### v2.37.7 - 2024-06-07

- :rocket: `UI` Update Web Lints

### v2.37.6 - 2024-06-07

- :rocket: `UI` Small notification to let user's know packages & missions require their parent channel
- :bug: `UI` Small UI improvements in Menu headers

### v2.37.5 - 2024-06-07

- :rocket: `API/UI` Support `remarks` field of CoT with newline characters

### v2.37.4 - 2024-06-07

- :rocket: `UI` Show Layers that push to data syncs in Connection Layer list

### v2.37.3 - 2024-06-07

- :bug: `UI` Close CoT viewer if active CoT is deleted via radial menu

### v2.37.2 - 2024-06-07

- :bug: `API` Check for DataSyncs on Connection Delete to avoid 5xx error

### v2.37.1 - 2024-06-06

- :bug: `API` `GeometryZ` Column type does not automatically add `Z` coordinates and throw an error, as such manually add default values

### v2.37.0 - 2024-06-06

- :rocket: `API/UI` Switch to seconds to Layer Stale
- :rocket: `UI` Scaling of Icons/Text based on Zoom Level
- :rocket: `API` Human Readable Bad Username/Pass when trying to generate TAK Cert
- :bug: `UI` Fix preceding whitespace in remarks causing poor markdown display

### v2.36.1 - 2024-06-05

- :bug: Fix hook logging bug

### v2.36.0 - 2024-06-05

- :tada: Add `Package` Import type & auto import CoTs
- :rocket: Wire up Video Menu but note refresh is not automatic
- :rocket: `UI` Add paging for Iconsets, and set default limit to 20
- :rocket: Increase logging in ArcGIS Hook

### v2.35.0 - 2024-06-04

- :tada: `UI` Show Directional status of Groups/Channels
- :pencil2: Add external links to TAK Docs for Mission class
- :rocket: `UI` Use Mission Role for showing write functionality
- :tada: `API` Add Role/Subscription Mission APIs

### v2.34.0 - 2024-06-04

- :rocket: Store MissionToken for ProfileOverlays in new `token` column
- :rocket: Use MissionToken when it is present for all Profile based Mission API calls
- :tada: Add support for Creating & Deleting Mission Sync Layers
- :bug: Much better behavior for showing and updated subscribed state in Mission UI

### v2.33.0 - 2024-06-03

- :bug: Respect `visibility` property from ProfileOverlay on initial load
- :rocket: Add preliminary support for Mission CreateLayer
- :bug: Fix connection rename caused by mandatory `auth` that shouldn't be mandatory
- :arrow_up: Update Drizzle to latest versions
- :arrow_up: Update to bi-directional DataPackage library

### v2.32.0 - 2024-05-31

- :rocket: `API` Add sensible API limits to common fields

### v2.31.1 - 2024-05-30

- :rocket: `API` Update timeout value to allow TAK Exports

### v2.31.0 - 2024-05-30

- :rocket: `API` Run Hooks posts concurrently for increased throughput

### v2.30.0 - 2024-05-29

- :rocket: `UI` Basic support for editing CoT geometries

### v2.29.1 - 2024-05-28

- :rocket: `API` Include additional details on ESRI Server Errors

### v2.29.0 - 2024-05-28

- :rocket: `API` Add the ability for a Server Admin to export KML/KMZs

### v2.28.0 - 2024-05-23

- :rocket: `API` Add support for listing Mission Layers

### v2.27.3 - 2024-05-23

- :bug: `API` Ensure Hook failure doesn't result in API restart

### v2.27.2 - 2024-05-23

- :bug: `UI` Fix Config Page style

### v2.27.1 - 2024-05-23

- :bug: `API` Check for undefined in AGOL Token/Enabled

### v2.27.1 - 2024-05-23

- :bug: `API` Check for undefined in AGOL Token/Enabled

### v2.27.0 - 2024-05-23

- :rocket: `UI` Support entry of MultiLine Remarks fields

### v2.26.0 - 2024-05-23

- :rocket: `UI` Add support for reverse geocoding in Query Panel

### v2.25.0 - 2024-05-23

- :rocket: `UI` Mission Subscriptions are now shown immediately

### v2.24.0 - 2024-05-23

- :rocket: `API` Preliminary introduction of MissionLayers API

### v2.23.1 - 2024-05-23

- :rocket: `UI` When a mission is deleted send the user back to the Mission List page

### v2.23.0 - 2024-05-22

- :rocket: `UI` Show server connection status

### v2.22.0 - 2024-05-22

- :rocket: Significant improvements to Mission View modal => Menu

### v2.21.0 - 2024-05-20

- :rocket: Add support for validating handlebar templates

### v2.20.0 - 2024-05-20

- :rocket: `UI` Allow adding and removing Data Syncs from a given Layer
- :rocket: `UI` Remove ability to change layer connection in UI as the backend will reject these changes
- :bug: `API` Ensure Data Sync rules when `mission_diff` mode is enabled are followed by Layer Patch

### v2.19.0 - 2024-05-17

- :rocket: `UI` Significant improvements to ESRI Environment Editor
- :rocket: `API` Relaxed token requirements when working with unauthenticated ESRI Layer

### v2.18.2 - 2024-05-17

- :rocket: `UI` Make query pane reactive to re-query

### v2.18.1 - 2024-05-17

- :arrow_up: Update Depoy Deps

### v2.18.0 - 2024-05-16

- :rocket: `API` Return 400 errors for invalid CoT Features
- :rocket: `API` Allow Numbers for Speed/Course/Slope

### v2.17.6 - 2024-05-16

- :arrow_up: `API` Update node-cot to ensure proto files are included in distribution

### v2.17.5 - 2024-05-16

- :arrow_up: `API` Update node-cot to ensure proto files are included in distribution

### v2.17.4 - 2024-05-16

- :arrow_up: `API` Project wide dep update

### v2.17.3 - 2024-05-16

- :rocket: `API/UI` Ensure JSON Schemas are valid when the default DB value is used

### v2.17.2 - 2024-05-16

- :rocket: `UI` Add Import Button and redirect to Import UI for Data Package
- :rocket: `API` Add `Package` type to Import API

### v2.17.1 - 2024-05-16

- :rocket: `UI` Background Imagery changes should always stay at bottom of stack

### v2.17.0 - 2024-05-15

- :rocket: `UI` Update to latest TerraDraw which fixes required use of ts-ignore

### v2.16.0 - 2024-05-08

- :rocket: `UI` Use URL Params for CoT & Query Panel

### v2.15.0 - 2024-05-08

- :rocket: `UI` Add basic Video list in the CloudTAK Settings Panel
- :rocket: `UI` Add private/public differentiation on basemaps list

### v2.14.0 - 2024-05-08

- :bug: `API` Upgrade `node-cot` to use stricter Feature type

### v2.13.1 - 2024-05-08

- :bug: `UI` Fix externally saved vector tiles that require a `source-layer`

### v2.13.0 - 2024-05-08

- :rocket: `UI` Compliant TypeScript Definitions for pinia stores

### v2.12.0 - 2024-05-07

- :rocket: `UI` Ensure a refresh of the Mission List clears previous errors, if any
- :rocket: `API` Use consistent Mission List input types

### v2.11.0 - 2024-05-06

- :rocket: `UI` Include Map Hash in URL

### v2.10.0 - 2024-05-06

- :bug: `UI` `RadialMenu` Component was preventing backspace after use in text inputs

### v2.9.0 - 2024-05-06

- :rocket: `UI` Avoid hash in Component to reduce number of 404 on request after deploy due to cachine

### v2.8.2 - 2024-05-06

- :bug: `API` Geometry specific styles were being misapplied

### v2.8.1 - 2024-05-06

- :bug: `UI` fix use of `===` when resetting RadialMenu

### v2.8.0 - 2024-05-06

- :rocket: `API` Improved geometry parsing in ProfileFeature
- :rocket: `API` Less stringent expectations on `phone` property

### v2.7.3 - 2024-05-06

- :bug: `UI` Update `DataLayer` component to use new Layer URL Location

### v2.7.2 - 2024-05-06

- :bug: `UI` Update `data` vs `connection` dest differentiation in Layer Config

### v2.7.1 - 2024-05-06

- :bug: `UI` Ensure non-clickable underlying vector layers don't fire click events
- :bug: `UI` Fix interaction between Locked State & Radial Menu
- :bug: `UI` Fix Query Panel error on use of v-bing on Coordinates component
- :bug: `UI` Fix Query Panel error when weather could not be retrieved
- :rocket: `UI` Simplify props for MultipleSelect by using store

### v2.7.0 - 2024-05-05

- :rocket: `UI` Preliminary support for a Feature Select Modal when clicking on overlapping features
- :bug: `UI` Very rough initial fix for CoTView running off screen on smaller displays

### v2.6.1 - 2024-05-05

- :rocket: Remove `AuthGroup` CF Parameter

### v2.6.0 - 2024-05-05

- :tada: Archived features are now stored in the database and not localstorage

### v2.5.0 - 2024-05-04

- :rocket: Remove `AuthGroup` restriction allowing any TAK User to access the map page
- :tada: Add ProfileFeature database type for future archive storage

### v2.4.0 - 2024-05-03

- :rocket: `API` Complete migration by adding `NOT NULL` Constraint on `layer.connection`

### v2.3.0 - 2024-05-03

- :rocket: `UI` Display Layer & Connection status information in Admin UI

### v2.2.1 - 2024-05-03

- :bug: `UI` Ensure Admin console adds connection prefix

### v2.2.0 - 2024-05-03

- :rocket: `UI` Update UI to follow API path paradigm

### v2.1.0 - 2024-05-03

- :bug: Continue to allow System Admins to access Layer List

### v2.0.0 - 2024-05-03

- :rocket: Move Layers into their connection parent, allowing Agency level auth

### v1.29.0 - 2024-05-03

- :rocket: Automatically infer table view for Layer Environments
- :bug: Set Backup window to ensure it doesn't conflict with maintenance window

### v1.28.0 - 2024-05-03

- :rocket: Include Preferred DB Maintenance Perdiod

### v1.28.0 - 2024-05-01

- :rocket: `UI` Allow Icons to take affect when selected via CotStyle Component
- :rocket: `UI` Add unified `cot.style` method for universally handling feature properties on add or update

### v1.27.0 - 2024-05-01

- :rocket: `UI` Add ability to remove Icon from Feature
- :bug: Make iconset selection dark to avoid being a common icon colour (white)

### v1.26.1 - 2024-05-01

- :arrow_up: `API` Update node-cot to support `sensor` and `video` tags

### v1.26.0 - 2024-04-30

- :rocket: `API/UI` Add ability to spin up Video Servers

### v1.25.1 - 2024-04-30

- :rocket: `UI` Redirect to Media Server List on 404
- :rocket: `API` Handle invalid Media Server ID with 400
- :rocket: `API` Handle not foudn Media Server ID with 404

### v1.25.0 - 2024-04-30

- :rocket: Allow Deleting Media Management Servers

### v1.24.0 - 2024-04-30

- :tada: Basic support of a Media Management Server System

### v1.23.2 - 2024-04-30

- :rocket: Move release script to inline GH Action

### v1.23.1 - 2024-04-30

- :bug: `UI` Force a re-render of CoT view if a new cot is clicked

### v1.23.0 - 2024-04-29

- :bug: `UI` Fix patch updating GeoJSON sources as the wrong format was being used for updates
- :tada: `UI` Style features in place and avoid using additional layers for styling

### v1.22.3 - 2024-04-29

- :bug: `API` Fix bug where generated object wouldn't be returned

### v1.22.2 - 2024-04-28

- :bug: `UI` Fix CoTs being moved to active Map upon render

### v1.22.1 - 2024-04-28

- :bug: `UI` Fix config being written by value of single key

### v1.22.0 - 2024-04-28

- :rocket: `UI` Allow storing pre-defined key/values to power the Config API

### v1.21.1 - 2024-04-28

- :bug: `UI` Retain FeatureCollection generation for non-default CoT store

### v1.21.0 - 2024-04-28

- :rocket: `UI` Support for partial updates (or no updates) to map, resulting in a faster map experience

### v1.20.1 - 2024-04-26

- :rocket: Continue working on reducing drift

### v1.20.0 - 2024-04-26

- :rocket: `API` Lock Connections to System or Agency Admins
- :rocket: `API` Lock Connections Data Sync Resources to System or Agency Admins
- :rocket: `UI` Add paging to ConnectionToken page to be consistent with other pages
- :bug: `UI` Avoid styling `group` CoT Markers to avoid green circle under group indicator

### v1.19.1 - 2024-04-25

- :bug: `API` Fix Connection name filtering

### v1.19.0 - 2024-04-23

- :rocket: `API` Make DataSync Delete fault tolerant to TAK Server Errors

### v1.18.0 - 2024-04-23

- :rocket: `UI` Menu Coverage Effects
- :rocket: `API` SystemAdmin shows all connections on server
- :rocket: `API` AgencyAdmin shows only connections they are admin of
- :rocket: `API` User shows no connections

### v1.17.4 - 2024-04-23

- :bug: Fix version numbers in this file

### v1.17.3 - 2024-04-23

- :bug: `ui` Style Queries wouldn't update after initial create

### v1.17.2 - 2024-04-23

- :bug: `ui` Fix bug in underlying Input library that prevented event firing on select => delete

### v1.17.1 - 2024-04-23

- :bug: `api` Avoid deleting style properties as style object is reused

### v1.17.0 - 2024-04-22

- :bug: `Hooks` If a `remarks` field isn't present, post an empty string
- :tada: `UI` Add Adgency/Server badge for connections
- :tada: `UI` Add `AgencySelect` component for adding/removing agencies
- :rocket: `API` Allow updating/removing agencies on a connection

### v1.16.0 - 2024-04-22

- :bug: `API` Fix Style Overrides

### v1.15.1 - 2024-04-21

- :bug: `UI` Fix icon stretch in CoT Pane

### v1.15.0 - 2024-04-21

- :tada: `API` Connection now has an optional `agency` column with auth checks
- :tada: `API` Initial API Scoping for new `/agency` route
- :tada: `UI` Add `start`, `stale`, `time` in CoT view by default

### v1.14.0 - 2024-04-20

- :tada: Add Manual Coordinate Entry box and Drawing button improvementst

### v1.13.0 - 2024-04-19

- :tada: `UI` Support HTTP Links in the CoTViewer
- :tada: `UI` Support Dynamically generating HTTP Links in Style Editor

### v1.12.1 - 2024-04-19

- :bug: `UI` Remove style properties in request when `enabled` is not checked

### v1.12.0 - 2024-04-19

- :tada: `UI` Significant changes to Layer Style Editor
    - Allow Global Callsign Remarks
    - Allow Global Styling
    - Query styles are optionally applied after global styling
    - If a query is not successful it is gracefully passed over
- :rocket: `API` Update Style schema to support global styles
- :rocket: `API` Improve behavior if underlying LogStream isn't created or is missing
- :rocket: `UI` Remove Create Layer buttons from non-connection page

### v1.11.0 - 2024-04-18

- :rocket: `API` Add support for parsing `ackrequest` in CoT messages

### v1.10.0 - 2024-04-18

- :rocket: `API` Add `remarks` field as default column in ESRI Sink
- :rocket` `API` Significant refactor of `ESRI.addLayer` function to support new layer builder for future dynamic layers
- :bug: Gracefully handle invalid jsonata query by returning 4xx instead of 5xx

### v1.9.0 - 2024-04-18

- :rocket: `UI` Automatically convert http(s) URLs to clickable links in remarks field

### v1.8.0 - 2024-04-18

- :rocket: `UI` Error check Style Queries in browser and display as TablerInput Error
- :bug: `UI` Ensure editing a query doesn't result in a duplicate being created

### v1.7.0 - 2024-04-18

- :bug: `UI` Small papercut fixes to ESRI viewer
- :rocket: `API` Continue to handle a wider variety of ESRI Server Configurations

### v1.6.1 - 2024-04-18

- :rocket: `UI` Surface ESRI Type (MapServer/FeatureServer/etc) in ESRI Server List UI
- :rocket: `UI` Fix text spacing in Connection Tables

### v1.6.0 - 2024-04-17

- :rocket: `UI` Push to overlays menu upon adding a new overlay
- :rocket: `API` Allow admins to flip iconsets between public/private
- :rocket: `UI` Differentiate between Private & Public Iconsets in UI
- :tada: `API` Add preliminary support for server-wide default overlays
- :tada: `API` Add preliminary support for setting server config that are used internally such as Search API Tokens
- :rocket: `UI` Add tooltips to nav panel in upper right hand corner of CloudTAK
- :bug: `UI` Remove one last instance of `window.std` vs imported `std` call
- :rocket: `UI` Add server config section of Admin Panel
- :rocket: `Events` Generate temporary token for imports with scope defined by `username`

### v1.5.0 - 2024-04-17

- :bug: `API` More generic fallbacks for parsing ESRI Enterprise Server URLs
- :arrow_up: `Events` Update all deps
- :rocket: `Events` Update to Flat ESLint Config and lint api calls

### v1.4.2 - 2024-04-17

- :bug: `UI` When uploading an Iconset Zip, redirect to correct import page

### v1.4.1 - 2024-04-17

- :bug: `UI` Avoid CloudTAK Init error if no basemap is configured

### v1.4.0 - 2024-04-16

- :rocket: `UI` Remove ARCGIS_TIMEZONE option now that config.timezone does the same thing generically

### v1.3.3 - 2024-04-16

- :rocket: Attempt to get GH Actions releaser to include CHANGESET entries

### v1.3.2 - 2024-04-16

- :rocket: Attempt to get GH Actions releaser to include CHANGESET entries

### v1.3.1 - 2024-04-16

- :rocket: Attempt to get GH Actions releaser to include CHANGESET entries

### v1.3.0 - 2024-04-16

- :rocket: `API` Data Sync CoTs are now diffed with existing CoTs to avoid duplicate pushes
- :bug: `API` Fix saving Profile information when location is not set
- :bug: `API` Gracefully handle when a weather API request fails
- :bug: `API` `UI` Fix creation of ESRI Sinks
- :rocket: `UI` Menus now scroll in place (overflow)
- :rocket: `UI` `API` Add support for sending CoT Data Packages
- :rocket: `UI` Updated Overlays panel

### v1.2.0

- :rocket: `DevOps` Update Build system to output to `dist/` instead of parallel for cleaner building
- :rocket: `API` Add Reverse Search service with Weather
- :rocket: `UI` Add Reverse Search context menu function
- :rocket: `UI` Add support for Query Pane w/ initial weather pane
- :bug: Fix Enum loading in Layer Environment
- :rocket: `API` Add backend support for `archived` tag
- :rocket: `UI` Move all Basemap Components to CloudTAK & add scope
- :rocket: `API` Automatic Schema Updates on layer change

### v1.1.0

- :rocket: `UI`: Add Notifications handler in Profile Store
- :rocket: `UI`: Move all Icon/Iconset Components to CloudTAK
- :rcoket: `API` Add scope: SERVER/USER differentiation in Iconsets and assoc. auth restrictions

