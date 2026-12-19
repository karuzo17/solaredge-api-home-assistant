// One-shot: dump the full JSON from the site devices endpoint so we can
// see every field the portal exposes per device.
//
//   npm run inspect-devices

import { SolarEdgeClient } from "../src/solaredge.js";

const {
  SOLAREDGE_USERNAME,
  SOLAREDGE_PASSWORD,
  SOLAREDGE_SITE_ID: siteId,
  SOLAREDGE_DEVICE_ID: deviceId,
} = process.env;

const client = new SolarEdgeClient();
await client.login(SOLAREDGE_USERNAME, SOLAREDGE_PASSWORD);

const { data, status } = await client.listSiteDevices(siteId);

console.log(`HTTP ${status}`);
console.log("Top-level keys:", Object.keys(data));
console.log(`devices: ${data.devices?.length ?? "n/a"}\n`);

if (Array.isArray(data.devices)) {
  for (const dev of data.devices) {
    if (String(dev.reporterId) === String(deviceId)) {
      console.log(`--- device matching SOLAREDGE_DEVICE_ID=${deviceId} ---`);
    } else {
      console.log(`--- other device (reporterId=${dev.reporterId}) ---`);
    }
    console.log(JSON.stringify(dev, null, 2));
    console.log();
  }
}

// Strip out the big devices array so we can see if there's any site-level
// consumption/excess info in the outer envelope.
const { devices: _devices, ...rest } = data;
console.log("--- envelope (without devices array) ---");
console.log(JSON.stringify(rest, null, 2));
