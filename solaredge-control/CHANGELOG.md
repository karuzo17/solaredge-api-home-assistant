# Changelog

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
