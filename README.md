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
| **[SolarEdge Device Control](./solaredge-control)** | 0.2.0 | Exposes a tiny authenticated HTTP API (`/off`, `/on`, `/auto`, `/schedule`, `/status`, `/activation-state`) that drives the `activationState` endpoint and provides device state snapshots, so you can wire SolarEdge devices into HA automations via `rest_command` and `rest` sensors. |

## Install into Home Assistant (3 minutes)

1. **Add this repository to Home Assistant:**
   - In HA: **Settings → Add-ons → Add-on store → ⋮ (top right) → Repositories**
   - Paste the repo URL:

     ```
     https://github.com/karuzo17/solaredge-api-home-assistant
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
       url: "http://HOME_ASSISTANT_IP:8787/off"
       method: POST
       headers:
         Authorization: !secret solaredge_api_token_bearer

     solaredge_on:
       url: "http://HOME_ASSISTANT_IP:8787/on"
       method: POST
       content_type: "application/json"
       headers:
         Authorization: !secret solaredge_api_token_bearer
       payload: >-
         {{ {"level": level | default(100), "duration": duration | default(None)} | to_json }}

     solaredge_auto:
       url: "http://HOME_ASSISTANT_IP:8787/auto"
       method: POST
       headers:
         Authorization: !secret solaredge_api_token_bearer

     solaredge_schedule:
       url: "http://HOME_ASSISTANT_IP:8787/schedule"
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

## Project purpose

This project exists for two practical goals:

1. Control SolarEdge `DeviceControl` from Home Assistant, without hardware modifications.
2. Integrate PV surplus logic with EVCC and DeviceControl so the EV is prioritized when plugged in.

## Home Assistant docs (split by topic)

To keep this README short, all HA configuration now lives in dedicated docs:

- [`docs/home-assistant/README.md`](./docs/home-assistant/README.md)
- [`docs/home-assistant/sensors-and-commands.md`](./docs/home-assistant/sensors-and-commands.md)
- [`docs/home-assistant/templates.md`](./docs/home-assistant/templates.md)
- [`docs/home-assistant/automations.md`](./docs/home-assistant/automations.md)

Use `HOME_ASSISTANT_IP` as a placeholder in those snippets and replace it with
your local host (for example `192.168.178.40`).

## Read the boiler's current state into HA sensors

The add-on also exposes a `GET /status` endpoint that returns a normalized
snapshot of the device:

```json
{
  "deviceId": "921354541019314",
  "online": true,
  "mode": "AUTO",
  "level": 0,
  "ratedPowerW": 3000,
  "estimatedPowerW": 0,
  "measuredPowerW": null,
  "activeTrigger": "SCHEDULED",
  "scheduleType": "EXCESS_PV",
  "lastUpdated": "2026-04-24T18:40:47.226Z"
}
```

A word on power: **SolarEdge level-control relays (like the SMRT-HOT-WTR) do
not have a built-in power meter.** The portal's own app shows
`ratedPower × level / 100` as "current power" for these devices. That's what
`estimatedPowerW` gives you. If you ever own a SolarEdge device that does
have a meter, `measuredPowerW` will be populated from upstream's
`activePowerMeter` field instead.

Wire it into HA via the [`rest` platform](https://www.home-assistant.io/integrations/rest/)
— one HTTP call, several sensors from the same JSON:

```yaml
# configuration.yaml
rest:
  - resource: "http://HOME_ASSISTANT_IP:8787/status"
    scan_interval: 60          # seconds between polls
    method: GET
    headers:
      Authorization: !secret solaredge_api_token_bearer
    sensor:
      - name: "Boiler power"
        unique_id: boiler_power_w
        value_template: "{{ value_json.data.estimatedPowerW }}"
        unit_of_measurement: "W"
        device_class: power
        state_class: measurement

      - name: "Boiler level"
        unique_id: boiler_level_pct
        value_template: "{{ value_json.data.level }}"
        unit_of_measurement: "%"
        state_class: measurement

      - name: "Boiler mode"
        unique_id: boiler_mode
        value_template: "{{ value_json.data.mode }}"

      - name: "Boiler trigger"
        unique_id: boiler_active_trigger
        value_template: "{{ value_json.data.activeTrigger }}"

    binary_sensor:
      - name: "Boiler online"
        unique_id: boiler_online
        value_template: "{{ value_json.data.online }}"
        device_class: connectivity
```

After **Developer Tools → YAML → Reload REST entities** you'll get:

- `sensor.boiler_power` — current estimated wattage (graphable in Energy / History)
- `sensor.boiler_level` — 0-100 %
- `sensor.boiler_mode` — `AUTO` / `MANUAL` / `SCHEDULE`
- `sensor.boiler_trigger` — `SCHEDULED` / `MANUAL` / `EXCESS_PV`
- `binary_sensor.boiler_online` — communication state

### Tune the poll interval

`scan_interval: 60` is a safe default. The SolarEdge portal itself refreshes
at roughly 3-second granularity (see `updateRefreshRate` in the envelope),
but polling every 3 s would be impolite and gains you nothing in practice
for a relay. Reasonable values:

| scan_interval | When to use |
| --- | --- |
| `300` (5 min) | Default-safe; graphs are smooth enough |
| `60`  (1 min) | Dashboard shows "fresh" numbers; good for most automations |
| `15`          | You're debugging; tighten briefly then dial back |

The add-on reuses one session across all polls, so polling more frequently
costs SolarEdge very little — just don't hammer the login endpoint by
restarting the add-on repeatedly.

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
<https://github.com/karuzo17/solaredge-api-home-assistant>. If you run into a login failure
after a SolarEdge portal change, open an issue with the add-on log output
(redact cookies and credentials first).

## License

[MIT](./LICENSE) © 2026 karuzo17. See also [NOTICE.md](./NOTICE.md) for the
full unofficial-API disclaimer.
