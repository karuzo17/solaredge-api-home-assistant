// Verify sign-in without printing credentials or tokens.
//   npm run login-test

import { SolarEdgeClient, SolarEdgeAuthError } from "../src/solaredge.js";

const { SOLAREDGE_USERNAME, SOLAREDGE_PASSWORD } = process.env;

if (!SOLAREDGE_USERNAME || !SOLAREDGE_PASSWORD) {
  console.error(
    "Missing SOLAREDGE_USERNAME / SOLAREDGE_PASSWORD. Copy .env.example to .env and fill it in."
  );
  process.exit(1);
}

const client = new SolarEdgeClient();

try {
  const result = await client.login(SOLAREDGE_USERNAME, SOLAREDGE_PASSWORD);
  console.log("Login OK. Status:", result.status);
  console.log("Refresh available:", result.refreshable);
} catch (err) {
  if (err instanceof SolarEdgeAuthError) {
    console.error("Auth failed:", err.message);
    process.exit(2);
  }
  throw err;
}
