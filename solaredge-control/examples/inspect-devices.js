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

const cookieHeader = [...client.jar.cookies.entries()]
  .map(([k, v]) => `${k}=${v}`)
  .join("; ");
const csrf = client.jar.get("CSRF-TOKEN");

const url = `https://monitoring.solaredge.com/services/m/api/homeautomation/v1.0/sites/${siteId}/devices`;
const res = await fetch(url, {
  headers: {
    Cookie: cookieHeader,
    "X-CSRF-TOKEN": csrf,
    Accept: "application/json",
  },
});
const data = await res.json();

console.log(`HTTP ${res.status}`);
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
