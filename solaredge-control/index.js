// Default entrypoint: log in and GET the current activation state of the
// configured device. This confirms end-to-end that:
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

const state = await client.getDeviceActivationState(
  SOLAREDGE_SITE_ID,
  SOLAREDGE_DEVICE_ID
);
console.log(
  `Current activation state for site=${SOLAREDGE_SITE_ID} device=${SOLAREDGE_DEVICE_ID} ` +
    `(HTTP ${state.status}):`
);
console.log(JSON.stringify(state.data, null, 2));
