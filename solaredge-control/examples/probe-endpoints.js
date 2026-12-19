// Read-only diagnostic for the configured device.
import { SolarEdgeClient } from "../src/solaredge.js";

const {
  SOLAREDGE_USERNAME,
  SOLAREDGE_PASSWORD,
  SOLAREDGE_SITE_ID: siteId,
  SOLAREDGE_DEVICE_ID: deviceId,
} = process.env;

if (!SOLAREDGE_USERNAME || !SOLAREDGE_PASSWORD || !siteId || !deviceId) {
  console.error("Missing env vars — fill in .env.");
  process.exit(1);
}

const client = new SolarEdgeClient();
await client.login(SOLAREDGE_USERNAME, SOLAREDGE_PASSWORD);
const { data } = await client.getDeviceStatus(siteId, deviceId);
console.log({
  online: data.online,
  mode: data.mode,
  measuredPowerW: data.measuredPowerW,
  estimatedPowerW: data.estimatedPowerW,
  lastUpdated: data.lastUpdated,
});
