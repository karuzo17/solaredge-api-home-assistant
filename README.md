# SolarEdge Add-ons for Home Assistant

An unofficial Home Assistant add-on repository that lets you **control
SolarEdge home-automation devices from HA automations** — the kind of
device-level controls the SolarEdge web UI exposes but the public API does not.

> **Unofficial & unsupported.** This project talks to the private portal API
> at `monitoring.solaredge.com`. It is not affiliated with SolarEdge
> Technologies. Read [NOTICE.md](./NOTICE.md) before you install it.

## What's in this repo

| Add-on | Status | What it does |
| --- | --- | --- |
| **[SolarEdge Device Control](./solaredge-control)** | 0.1.0 | Exposes a tiny authenticated HTTP API (`/off`, `/on`, `/auto`, `/schedule`, `/activation-state`) that drives the `activationState` endpoint, so you can wire SolarEdge devices into HA automations via `rest_command`. |

## Install into Home Assistant (3 minutes)

1. **Add this repository to Home Assistant:**
   - In HA: **Settings → Add-ons → Add-on store → ⋮ (top right) → Repositories**
   - Paste the repo URL:

     ```
     https://github.com/karuzo17/solaredge-api
     ```

   - Close the dialog. After a moment, a new **SolarEdge Add-ons** section
     appears in the store.

2. **Install “SolarEdge Device Control”** from that section.

3. **Configure it** (Configuration tab):

   ```yaml
   solaredge_username: you@example.com
   solaredge_password: your-portal-password
   solaredge_site_id: "4606996"          # from your monitoring.solaredge.com URL
   solaredge_device_id: "921354541019314" # the device you want to control
   api_token: pick-a-long-random-string   # used by HA to call the add-on
   port: 8787
   ```

4. **Start** the add-on, open the **Log** tab, and confirm you see:

   ```
   [ready] solaredge-control listening on http://0.0.0.0:8787 ...
   ```

5. **Call it from HA.** Add to `configuration.yaml`:

   ```yaml
   rest_command:
     solaredge_off:
       url: "http://local-solaredge-control:8787/off"
       method: POST
       headers:
         Authorization: !secret solaredge_api_token_bearer

     solaredge_on:
       url: "http://local-solaredge-control:8787/on"
       method: POST
       content_type: "application/json"
       headers:
         Authorization: !secret solaredge_api_token_bearer
       payload: >-
         {{ {"level": level | default(100), "duration": duration | default(None)} | to_json }}

     solaredge_auto:
       url: "http://local-solaredge-control:8787/auto"
       method: POST
       headers:
         Authorization: !secret solaredge_api_token_bearer

     solaredge_schedule:
       url: "http://local-solaredge-control:8787/schedule"
       method: POST
       headers:
         Authorization: !secret solaredge_api_token_bearer
   ```

   In `secrets.yaml`:

   ```yaml
   solaredge_api_token_bearer: "Bearer pick-a-long-random-string"
   ```

   After a **Developer Tools → YAML → Reload REST commands**, you can call
   `rest_command.solaredge_off` from any automation.

The full technical docs — API reference, local development, CLI, internals of
the auth flow — live inside the add-on folder:
[`solaredge-control/README.md`](./solaredge-control/README.md).

## Example automation

```yaml
automation:
  - alias: "SolarEdge: off at 22:00"
    triggers:
      - trigger: time
        at: "22:00:00"
    actions:
      - action: rest_command.solaredge_off

  - alias: "SolarEdge: boost for 2 hours"
    triggers:
      - trigger: state
        entity_id: input_button.solaredge_boost
    actions:
      - action: rest_command.solaredge_on
        data:
          level: 100
          duration: 7200
```

## How it works (short version)

The add-on packages a small Node.js HTTP server that, on demand:

1. Logs in to `monitoring.solaredge.com` as if it were a browser
   (`POST /solaredge-apigw/api/login` with `j_username` / `j_password`)
2. Collects the session cookies — especially `CSRF-TOKEN`, which it echoes
   back on every subsequent request as an `X-CSRF-TOKEN` header
3. Reuses that session across calls and re-logs-in automatically if it
   expires
4. Forwards `{mode, level, duration}` to the `activationState` PUT endpoint

See [`solaredge-control/src/solaredge.js`](./solaredge-control/src/solaredge.js)
for the full client and [`solaredge-control/README.md`](./solaredge-control/README.md)
for a deeper walk-through.

## Requirements

- Home Assistant with Supervisor (HAOS, HA Supervised, or HA Container +
  Supervisor). HA Core alone cannot install add-ons.
- A SolarEdge monitoring portal account that can log in to
  `monitoring.solaredge.com` and control the device via the web UI. **If the
  account uses 2FA / CAPTCHA, this add-on cannot log in.**

## Development

If you want to hack on the code without installing it as an add-on, the whole
Node project is self-contained under
[`solaredge-control/`](./solaredge-control). See its README for the
zero-dependency CLI and server modes.

## Contributing

Issues and PRs welcome at
<https://github.com/karuzo17/solaredge-api>. If you run into a login failure
after a SolarEdge portal change, open an issue with the add-on log output
(redact cookies and credentials first).

## License

[MIT](./LICENSE) © 2026 karuzo17. See also [NOTICE.md](./NOTICE.md) for the
full unofficial-API disclaimer.
