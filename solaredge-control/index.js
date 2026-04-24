// Default entrypoint: log in and print a normalized status snapshot of the
// configured device. Confirms end-to-end that:
//   - login works
//   - cookies + X-CSRF-TOKEN are being sent correctly
//   - the siteId / deviceId in .env are valid and you have access to them
//
//   npm start

import { SolarEdgeClient } from "./src/solaredge.js";

const {
  SOLAREDGE_USERNAME,
  SOLAREDGE_PASSWORD,
  SOLAREDGE_SITE_ID,
  SOLAREDGE_DEVICE_ID,
} = process.env;

for (const [k, v] of Object.entries({
  SOLAREDGE_USERNAME,
  SOLAREDGE_PASSWORD,
  SOLAREDGE_SITE_ID,
  SOLAREDGE_DEVICE_ID,
})) {
  if (!v) {
    console.error(`Missing ${k}. Copy .env.example to .env and fill it in.`);
    process.exit(1);
  }
}

const client = new SolarEdgeClient();
await client.login(SOLAREDGE_USERNAME, SOLAREDGE_PASSWORD);
console.log("Login OK.\n");

const { data } = await client.getDeviceStatus(SOLAREDGE_SITE_ID, SOLAREDGE_DEVICE_ID);

console.log(`Device:        ${data.name}  (${data.manufacturer} ${data.model})`);
console.log(`Online:        ${data.online}`);
console.log(`Mode:          ${data.mode}`);
console.log(`Level:         ${data.level}%`);
console.log(`Rated power:   ${data.ratedPowerW} W`);
console.log(`Estimated now: ${data.estimatedPowerW} W   (= ratedPower * level/100)`);
if (data.measuredPowerW != null) {
  console.log(`Measured now:  ${data.measuredPowerW} W`);
}
console.log(`Trigger:       ${data.activeTrigger}   (scheduleType=${data.scheduleType})`);
console.log(`Last update:   ${data.lastUpdated}`);
