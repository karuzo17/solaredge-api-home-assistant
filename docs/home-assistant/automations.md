# Automations (EV Priority)

Add this to `automations.yaml`:

```yaml
- alias: "Pause boiler when EV has priority"
  triggers:
    - trigger: state
      entity_id: binary_sensor.boiler_should_pause
      from: "off"
      to: "on"
  actions:
    - action: rest_command.solaredge_off
    - action: input_boolean.turn_on
      target:
        entity_id: input_boolean.boiler_paused_by_ev_priority
  mode: restart

- alias: "Resume boiler after EV priority"
  triggers:
    - trigger: state
      entity_id: binary_sensor.evcc_vehicle_connected
      from: "on"
      to: "off"
    - trigger: state
      entity_id: binary_sensor.boiler_should_pause
      from: "on"
      to: "off"
      for: "00:10:00"
  conditions:
    - condition: state
      entity_id: input_boolean.boiler_paused_by_ev_priority
      state: "on"
  actions:
    - action: rest_command.solaredge_auto
    - action: input_boolean.turn_off
      target:
        entity_id: input_boolean.boiler_paused_by_ev_priority
  mode: restart

- alias: "Update boiler status when EV connects"
  triggers:
    - trigger: state
      entity_id: binary_sensor.evcc_vehicle_connected
      from: "off"
      to: "on"
  actions:
    - action: homeassistant.update_entity
      target:
        entity_id: sensor.boiler_measured_power
    - delay: "00:00:05"
    - action: homeassistant.update_entity
      target:
        entity_id: sensor.boiler_measured_power
    - delay: "00:00:15"
    - action: homeassistant.update_entity
      target:
        entity_id: sensor.boiler_measured_power
  mode: restart
```

This setup uses `input_boolean.boiler_paused_by_ev_priority` to avoid sending
an unwanted `solaredge_auto` when the boiler was not paused by EV-priority
logic.
