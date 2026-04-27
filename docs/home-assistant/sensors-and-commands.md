# REST Sensors and Commands

Define this in `secrets.yaml`:

```yaml
solaredge_api_token_bearer: "Bearer pick-a-long-random-string"
```

Replace `HOME_ASSISTANT_IP` in the snippets below with your local HA host.

## REST sensors

```yaml
rest:
  - resource: "http://HOME_ASSISTANT_IP:7070/api/state"
    method: GET
    scan_interval: 10
    timeout: 10
    sensor:
      - name: "EVCC API Debug"
        unique_id: evcc_api_debug
        value_template: "{{ value_json.version | default('no_version') }}"

      - name: "EVCC Vehicle Connected Raw"
        unique_id: evcc_vehicle_connected_raw
        value_template: >-
          {% set lp = value_json.loadpoints | first %}
          {{ lp.connected if lp is defined else false }}

      - name: "EVCC Vehicle Charging Raw"
        unique_id: evcc_vehicle_charging_raw
        value_template: >-
          {% set lp = value_json.loadpoints | first %}
          {{ lp.charging if lp is defined else false }}

      - name: "EVCC Charge Power REST"
        unique_id: evcc_charge_power_rest
        value_template: >-
          {% set lp = value_json.loadpoints | first %}
          {{ lp.chargePower | float(0) | round(0) if lp is defined else 0 }}
        unit_of_measurement: "W"
        device_class: power
        state_class: measurement

  - resource: "http://HOME_ASSISTANT_IP:8787/status"
    method: GET
    scan_interval: 60
    headers:
      Authorization: !secret solaredge_api_token_bearer
    sensor:
      - name: "Boiler measured power"
        unique_id: boiler_measured_power_w
        value_template: "{{ value_json.data.measuredPowerW | float(0) }}"
        unit_of_measurement: "W"
        device_class: power
        state_class: measurement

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

## REST commands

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

  solaredge_device_status:
    url: "http://HOME_ASSISTANT_IP:8787/status"
    method: GET
    headers:
      Authorization: !secret solaredge_api_token_bearer
```
