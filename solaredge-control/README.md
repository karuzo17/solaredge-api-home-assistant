# solaredge-control

The Node.js code and Home Assistant add-on that drive SolarEdge's
`activationState` endpoint. Looking to install this in Home Assistant? Start
at the [root README](../README.md) — this document covers the internals, the
CLI, and local development.

```
PUT https://monitoring.solaredge.com/services/m/api/homeautomation/v1.0/{siteId}/devices/{deviceId}/activationState
{
  "mode": "AUTO",
  "level": null,
  "duration": null
}
```

This is the private/internal portal API that the SolarEdge web UI uses — **not**
the public `monitoringapi.solaredge.com` REST API (which uses an `api_key` and
does not support home-automation device control).

> Unofficial and unsupported. See [`../NOTICE.md`](../NOTICE.md).

## How the auth flow works

The client requests the SolarEdge sign-in form at `login.solaredge.com`, checks
the form destination, and submits the configured credentials with the form's
CSRF field. It checks the callback URL and OAuth state before exchanging the
authorization code with PKCE. The monitoring API receives a bearer access token.

The client refreshes access tokens one minute before expiry on demand.
Concurrent requests share one refresh. An expired refresh grant triggers a new
sign-in. An API request rejected with 401 or 403 is retried once after renewal.
Other errors and redirects never cause an automatic replay of a device command.
Tokens stay in memory and disappear when the add-on stops.

An interactive MFA, CAPTCHA or account prompt stops automatic login. Review
the sign-in requirements in the SolarEdge portal if this occurs.

Run `npm test` for offline tests. Run `npm start` with a configured `.env`
to check the live device status without changing the device mode.

## Requirements (for local dev)

- Node.js **20+** (uses native `fetch`, `headers.getSetCookie()`, and the `--env-file` flag)
- A working SolarEdge monitoring portal account with permission to control the device

## Local setup

```bash
cd solaredge-control
cp .env.example .env
# then edit .env and fill in your real credentials + site/device ids
```

`.env` values:

| Variable              | Description                                                         |
| --------------------- | ------------------------------------------------------------------- |
| `SOLAREDGE_USERNAME`  | Your monitoring.solaredge.com login email                           |
| `SOLAREDGE_PASSWORD`  | Your monitoring.solaredge.com password                              |
| `SOLAREDGE_SITE_ID`   | Numeric site id (e.g. `4606996`) — visible in the portal URL        |
| `SOLAREDGE_DEVICE_ID` | The device/reporter id you want to control (e.g. `921354541019314`) |

`.env` is gitignored. Don't commit it.

No `npm install` is required — there are zero runtime dependencies.

## CLI usage

### 1. Verify login works

```bash
npm run login-test
```

The check reports the sign-in status and whether refresh is available.
If you don't, check credentials and whether CAPTCHA is being shown on the web UI.

### 2. Get the current device activation state

```bash
npm start
```

This does a `GET` on the configured device's `activationState`. Handy to
confirm the session works end-to-end.

### 3. Set the device activation state

```bash
# Automatic (device decides) — matches {"mode":"AUTO","level":null,"duration":null}
npm run set-state -- AUTO

# Follow the configured schedule
npm run set-state -- SCHEDULE

# Manual OFF, indefinite — matches {"mode":"MANUAL","level":0,"duration":null}
npm run set-state -- OFF

# Manual ON at 100%, indefinite
npm run set-state -- ON

# Manual ON at 100%, for 1 hour (3600 seconds)
npm run set-state -- ON 3600

# Full explicit form: MANUAL <level 0..100> [duration seconds | "null"]
npm run set-state -- MANUAL 50
npm run set-state -- MANUAL 50 1800
npm run set-state -- MANUAL 0 null
```

Payload shapes sent to the API:

| CLI                            | JSON body                                                    |
| ------------------------------ | ------------------------------------------------------------ |
| `AUTO`                         | `{"mode":"AUTO","level":null,"duration":null}`               |
| `SCHEDULE`                     | `{"mode":"SCHEDULE","level":null,"duration":null}`           |
| `OFF`                          | `{"mode":"MANUAL","level":0,"duration":null}`                |
| `ON`                           | `{"mode":"MANUAL","level":100,"duration":null}`              |
| `ON 3600`                      | `{"mode":"MANUAL","level":100,"duration":3600}`              |
| `MANUAL 50 1800`               | `{"mode":"MANUAL","level":50,"duration":1800}`               |

## HTTP server mode

`src/server.js` is a thin HTTP wrapper around the client — one session,
reused across requests, with automatic re-login on 401/403. It's what the HA
add-on actually runs.

```bash
API_TOKEN=pick-a-long-random-string npm run serve
# listens on http://0.0.0.0:8787
```

Endpoints (POSTs require the token if `API_TOKEN` is set):

| Method + path         | Body                                            | Effect                                                  |
| --------------------- | ----------------------------------------------- | ------------------------------------------------------- |
| `GET /health`         | —                                               | `{status:"ok", loggedIn:<bool>}`                        |
| `POST /auto`          | —                                               | `{mode:"AUTO", level:null, duration:null}`              |
| `POST /schedule`      | —                                               | `{mode:"SCHEDULE", level:null, duration:null}`          |
| `POST /off`           | —                                               | `{mode:"MANUAL", level:0, duration:null}`               |
| `POST /on`            | `{duration?, level?}` (optional)                | `{mode:"MANUAL", level:<level\|100>, duration:<...>}`   |
| `POST /activation-state` | `{mode, level?, duration?, siteId?, deviceId?}` | Generic passthrough                                     |

Auth header (choose one):

```
Authorization: Bearer <API_TOKEN>
X-API-Token: <API_TOKEN>
```

## Using it as a library

```js
import { SolarEdgeClient } from "./src/solaredge.js";

const client = new SolarEdgeClient();
await client.login(process.env.SOLAREDGE_USERNAME, process.env.SOLAREDGE_PASSWORD);

await client.setDeviceActivationState(
  process.env.SOLAREDGE_SITE_ID,
  process.env.SOLAREDGE_DEVICE_ID,
  { mode: "AUTO", level: null, duration: null }
);
```

## Running inside Home Assistant

The files in this folder also double as a Home Assistant local add-on — this
is how `rest_command` wiring in the root README hooks up. Relevant pieces:

```
solaredge-control/
├── config.yaml     # HA add-on manifest (options schema, port map, arch list)
├── build.yaml      # per-arch base images for the Supervisor to build from
├── Dockerfile      # Alpine + Node + this source
└── run.sh          # reads /data/options.json and starts `node src/server.js`
```

For end-user install instructions, see the [root README](../README.md).

## Project layout

```
solaredge-control/
├── config.yaml, build.yaml, Dockerfile, run.sh   # Home Assistant add-on wiring
├── package.json                                  # local dev scripts (zero deps)
├── index.js                                      # `npm start` — login + GET current state
├── src/
│   ├── solaredge.js                              # SolarEdgeClient (device requests and token renewal)
│   ├── auth.js                                   # SolarEdge sign-in and PKCE
│   └── server.js                                 # HTTP wrapper (`npm run serve`)
├── examples/
│   ├── login-test.js                             # `npm run login-test`
│   └── set-activation-state.js                   # `npm run set-state`
└── .env.example                                  # copy to .env for local dev
```
