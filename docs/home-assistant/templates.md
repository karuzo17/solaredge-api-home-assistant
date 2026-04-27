# Template Sensors

Add this to `configuration.yaml`:

```yaml
template:
  - binary_sensor:
      - name: "EVCC Vehicle Connected"
        unique_id: evcc_vehicle_connected
        state: >-
          {{ states('sensor.evcc_vehicle_connected_raw') | lower in ['true', 'on', '1'] }}

      - name: "EVCC Vehicle Charging"
        unique_id: evcc_vehicle_charging
        state: >-
          {{ states('sensor.evcc_vehicle_charging_raw') | lower in ['true', 'on', '1'] }}

      - name: "Boiler should pause"
        unique_id: boiler_should_pause
        state: >-
          {% set boiler = states('sensor.boiler_measured_power') | float(0) %}
          {% set grid = states('sensor.evcc_grid_power') | float(0) %}
          {% set potential_surplus = boiler - grid %}
          {{
            is_state('binary_sensor.evcc_vehicle_connected', 'on')
            and boiler > 100
            and potential_surplus > 1600
          }}
        delay_on: "00:01:00"
        delay_off: "00:05:00"
```

`boiler_should_pause` is the single decision signal used by automations.
