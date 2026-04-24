// Probe a list of candidate SolarEdge portal endpoints to discover which ones
// expose device power / status data for a home-automation device.
//
// Safe: only issues GETs (no state changes). Uses the same session as the
// CLI. Prints status + a short body preview for everything except 404s.
//
//   npm run probe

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

const candidates = [
  // ---- device-scoped (home-automation API) ---------------------------------
  `/services/m/api/homeautomation/v1.0/${siteId}/devices/${deviceId}`,
  `/services/m/api/homeautomation/v1.0/${siteId}/devices/${deviceId}/status`,
  `/services/m/api/homeautomation/v1.0/${siteId}/devices/${deviceId}/details`,
  `/services/m/api/homeautomation/v1.0/${siteId}/devices/${deviceId}/info`,
  `/services/m/api/homeautomation/v1.0/${siteId}/devices/${deviceId}/power`,
  `/services/m/api/homeautomation/v1.0/${siteId}/devices/${deviceId}/currentPower`,
  `/services/m/api/homeautomation/v1.0/${siteId}/devices/${deviceId}/consumption`,
  `/services/m/api/homeautomation/v1.0/${siteId}/devices/${deviceId}/measurements`,
  `/services/m/api/homeautomation/v1.0/${siteId}/devices/${deviceId}/energy`,

  // ---- site-scoped (home-automation API) -----------------------------------
  `/services/m/api/homeautomation/v1.0/${siteId}`,
  `/services/m/api/homeautomation/v1.0/${siteId}/status`,
  `/services/m/api/homeautomation/v1.0/${siteId}/devices`,
  `/services/m/api/homeautomation/v1.0/${siteId}/smartDevices`,
  `/services/m/api/homeautomation/v1.0/${siteId}/homeAutomationDevicesList`,
  `/services/m/api/homeautomation/v1.0/sites/${siteId}/devices`,

  // ---- legacy/adjacent portal endpoints that have shown device data --------
  `/services/m/so/homeAutomation/v1.0/site/${siteId}/devices`,
  `/services/m/so/homeAutomation/v1.0/site/${siteId}/devices/${deviceId}`,
  `/services/m/so/dashboard/v1.0/site/${siteId}/currentPowerFlow`,
  `/solaredge-web/p/site/${siteId}/homeAutomationDevices`,
  `/solaredge-web/p/site/${siteId}/homeAutomationDevices/${deviceId}`,
  `/solaredge-web/p/systemData?reporterId=${deviceId}&fieldId=${siteId}&type=panel`,
];

const client = new SolarEdgeClient();
console.log("Logging in...");
await client.login(SOLAREDGE_USERNAME, SOLAREDGE_PASSWORD);
console.log("OK.\n");

// Reach into the client for a raw authenticated GET. The #request method is
// private, so we go through a small adapter: plain fetch + the cookie jar.
// We re-use the client by calling fetch through Node's fetch with the cookies
// the client harvested.

const baseUrl = "https://monitoring.solaredge.com";
const cookieHeader = [...client.jar.cookies.entries()]
  .map(([k, v]) => `${k}=${v}`)
  .join("; ");
const csrf = client.jar.get("CSRF-TOKEN");

async function probe(path) {
  try {
    const res = await fetch(baseUrl + path, {
      method: "GET",
      headers: {
        Cookie: cookieHeader,
        "X-CSRF-TOKEN": csrf,
        Accept: "application/json, text/plain, */*",
      },
      redirect: "manual",
    });
    const text = await res.text();
    return { status: res.status, text, ctype: res.headers.get("content-type") || "" };
  } catch (err) {
    return { error: err.message };
  }
}

function preview(text, n = 240) {
  const cleaned = text.replace(/\s+/g, " ").trim();
  return cleaned.length <= n ? cleaned : cleaned.slice(0, n) + "…";
}

console.log(`Probing ${candidates.length} endpoints...\n`);

const results = [];
for (const path of candidates) {
  const r = await probe(path);
  results.push({ path, ...r });
  if (r.error) {
    console.log(`  ERR  ${path}  — ${r.error}`);
  } else if (r.status === 404) {
    console.log(`  404  ${path}`);
  } else {
    console.log(`  ${r.status}  ${path}  [${r.ctype}]`);
    if (r.status < 400 || r.status === 405) {
      console.log(`       ${preview(r.text)}`);
    }
  }
}

console.log("\n--- interesting (non-404) results ---\n");
for (const r of results) {
  if (r.error || r.status === 404) continue;
  console.log(`${r.status}  ${r.path}`);
  console.log(`       ${preview(r.text, 500)}\n`);
}
