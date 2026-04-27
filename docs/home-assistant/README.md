# Home Assistant Setup

This folder contains copy/paste-ready Home Assistant configuration for using
SolarEdge DeviceControl with EVCC priority logic.

## Start here

1. [REST sensors and commands](./sensors-and-commands.md)
2. [Template sensors](./templates.md)
3. [Automations](./automations.md)

## Goal

- Control SolarEdge `DeviceControl` without hardware modifications.
- Prioritize EV charging when plugged in and PV surplus is available.

Replace `HOME_ASSISTANT_IP` in all snippets with your local HA host
(example: `192.168.178.40`).
