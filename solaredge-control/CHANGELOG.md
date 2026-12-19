# Changelog

## 0.3.0

- Replace the retired portal login (HTTP 410) with OAuth authorization code and PKCE.
- Refresh access tokens automatically and share renewals across concurrent requests.
- Keep existing Home Assistant options, local API authentication and device commands.
- Reject unexpected redirects and HTML sign-in responses. The probe example now
  checks only the configured device via the existing device status API.

## 0.2.0

- **New:** `GET /status` endpoint returns a normalized snapshot of the
  configured device — mode, level, online status, rated power, estimated
  current wattage (`ratedPower × level/100`), active trigger, last update.
- **New:** `GET /devices` returns the raw site-devices envelope for
  advanced/automation use.
- **New:** `SolarEdgeClient.listSiteDevices(siteId)` and
  `SolarEdgeClient.getDeviceStatus(siteId, deviceId)` — the corresponding
  library methods.
- `npm start` now prints a human-readable status snapshot instead of
  attempting the 405-returning GET on the activationState path.
- Removed the dead `getDeviceActivationState` method (the upstream endpoint
  is write-only; it always returned 405).
- Docs: added HA `rest:` platform config to expose the boiler as a set of
  HA sensors (`sensor.boiler_power`, `sensor.boiler_level`, `sensor.boiler_mode`,
  `sensor.boiler_trigger`, `binary_sensor.boiler_online`).

### Note on "measured" power

SolarEdge level-control relays (SMRT-HOT-WTR etc.) do **not** include a
power meter — the upstream `activePowerMeter` field is `null`. The
`estimatedPowerW` exposed by this add-on is the same calculation the
SolarEdge app itself displays: `ratedPower × level / 100`. If you own a
device with an actual meter, `measuredPowerW` will be populated too.

## 0.1.0

- Initial release.
- Reverse-engineered login flow against `monitoring.solaredge.com`
  (`j_username`/`j_password` form POST, CSRF cookie harvesting across 302
  redirects, `X-CSRF-TOKEN` header on every subsequent call).
- `SolarEdgeClient` library (`src/solaredge.js`) with `login()` and
  `setDeviceActivationState()`.
- CLI examples: `login-test`, `set-state` with `AUTO` / `SCHEDULE` / `OFF` /
  `ON` / explicit `MANUAL <level> [duration]` shortcuts.
- HTTP server (`src/server.js`) with bearer-token auth, session reuse, and
  automatic re-login on upstream 401/403.
- Home Assistant add-on wrapper with options UI, host port 8787, and
  multi-arch base images (amd64, aarch64, armv7).
