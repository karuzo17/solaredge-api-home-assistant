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

## Featured example: pause the hot-water boiler while the EV is charging on PV surplus (EVCC)

The scenario:

- A SolarEdge-controlled **hot water boiler** (the device this add-on turns
  on/off) that normally consumes PV surplus.
- An **[EVCC](https://evcc.io)** wallbox charging the car, also from PV
  surplus.
- When the car is plugged in **and** there's more than **1.4 kW** of PV
  surplus, the EV should get the power — so we **disable the boiler**
  (`MANUAL 0`).
- As soon as the car is **unplugged** *or* the surplus **drops below
  1.4 kW**, we hand control back to SolarEdge (`AUTO`) so the boiler can
  use whatever surplus is still available (or its own schedule).

### 1. A binary flag: "boiler should pause"

The clean pattern is to compute the decision once in a **template binary
sensor**, debounce it to prevent flapping, then have two trivial automations
watch its state transitions.

EVCC's HA integration exposes:

- `binary_sensor.evcc_loadpoint_1_vehicle_connected` — `on` when the car is plugged in
- `sensor.evcc_grid_power` — grid power in W; **negative when exporting** (= PV surplus)

So "PV Überschuss > 1.4 kW" is `sensor.evcc_grid_power < -1400`. Put this in
`configuration.yaml`:

```yaml
template:
  - binary_sensor:
      - name: "Boiler should pause"
        unique_id: boiler_should_pause
        # True when: EV is plugged in AND we are exporting > 1.4 kW to the grid.
        state: >-
          {{
            is_state('binary_sensor.evcc_loadpoint_1_vehicle_connected', 'on')
            and (states('sensor.evcc_grid_power') | float(0) < -1400)
          }}
        delay_on: "00:02:00"      # condition must hold for 2 min before we act
        delay_off: "00:05:00"     # condition must stop holding for 5 min before we act
```

Tweaks you'll likely want to make:

- **Loadpoint entity id** — depending on EVCC version and config, yours may
  be `binary_sensor.evcc_loadpoint1_vehicle_connected`,
  `..._loadpoint_1_plugged`, or similar. Check **Developer Tools → States**
  and filter by `evcc`.
- **Surplus source** — if you already have a dedicated surplus/export
  sensor (e.g. from the SolarEdge HA integration, an OpenWB sensor, a smart
  meter, or your own template), replace the `sensor.evcc_grid_power` check
  with `states('sensor.your_pv_surplus') | float(0) > 1400` and invert the
  comparison.
- **`delay_on` / `delay_off`** — these are the key anti-flap guards. PV
  surplus fluctuates second-to-second (clouds, inverter MPPT), and you don't
  want the boiler cycling every time the number wobbles across 1400 W.

### 2. Two automations that flip the boiler

```yaml
# automations.yaml
- alias: "Boiler: pause while EV charges from PV"
  description: >
    If the car is plugged in and we have > 1.4 kW of PV surplus, stop the
    SolarEdge-controlled hot water boiler so the surplus goes to the car.
  mode: single
  triggers:
    - trigger: state
      entity_id: binary_sensor.boiler_should_pause
      to: "on"
  actions:
    - action: rest_command.solaredge_off

- alias: "Boiler: resume when EV unplugs or surplus drops"
  description: >
    Give boiler control back to SolarEdge as soon as either condition no
    longer holds (car unplugged OR surplus < 1.4 kW for 5 minutes).
  mode: single
  triggers:
    - trigger: state
      entity_id: binary_sensor.boiler_should_pause
      to: "off"
  actions:
    - action: rest_command.solaredge_auto
```

### How it behaves in practice

| Situation                                   | `boiler_should_pause` | Boiler state sent |
| ------------------------------------------- | --------------------- | ----------------- |
| No car plugged in, sun out                  | off                   | `AUTO` (boiler runs on surplus) |
| Car plugged in, surplus 2 kW for 2 min      | on                    | `MANUAL 0` (off; EV takes power) |
| Car still plugged, cloud drops surplus to 0.8 kW for 5 min | off      | `AUTO`            |
| Car unplugs                                 | off                   | `AUTO`            |

Because the two automations only fire on **state changes** of the binary
sensor, and the binary sensor debounces with `delay_on` / `delay_off`, the
SolarEdge API gets called at most a couple of times per day — well within
the "don't hammer the portal" etiquette in [`NOTICE.md`](./NOTICE.md).

### Variations

- **Different threshold:** change the `1400` in the binary sensor template.
- **Time-of-day guard:** add `and (now().hour in range(8, 20))` to the
  template state so it only pauses the boiler during daylight.
- **Explicit duration instead of AUTO:** call `rest_command.solaredge_on`
  with `duration: 1800` in the "resume" action if you want the boiler to
  run for a fixed 30 min before returning to schedule.

## More trigger ideas

```yaml
automation:
  - alias: "SolarEdge: off at 22:00"
    triggers:
      - trigger: time
        at: "22:00:00"
    actions:
      - action: rest_command.solaredge_off

  - alias: "SolarEdge: boost button"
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
<https://github.com/karuzo17/solaredge-api-home-assistant>. If you run into a login failure
after a SolarEdge portal change, open an issue with the add-on log output
(redact cookies and credentials first).

## License

[MIT](./LICENSE) © 2026 karuzo17. See also [NOTICE.md](./NOTICE.md) for the
full unofficial-API disclaimer.
