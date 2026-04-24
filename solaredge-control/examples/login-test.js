// Quick sanity check: try to log in with the credentials from .env and print
// which session cookies came back. If you see CSRF-TOKEN and SolarEdge_SSO-1.4,
// the reverse-engineered auth flow is working.
//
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
  console.log("Cookies received:", result.cookies);
} catch (err) {
  if (err instanceof SolarEdgeAuthError) {
    console.error("Auth failed:", err.message);
    if (err.body) {
      console.error("\nResponse body (first 500 chars):");
      console.error(String(err.body).slice(0, 500));
    }
    process.exit(2);
  }
  throw err;
}
