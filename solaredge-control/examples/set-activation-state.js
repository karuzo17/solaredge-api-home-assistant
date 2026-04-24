// Log in and PUT the device activationState, using values from .env and CLI.
//
// Usage:
//   npm run set-state -- AUTO
//   npm run set-state -- SCHEDULE
//   npm run set-state -- OFF                     # MANUAL, level 0, indefinite
//   npm run set-state -- ON                      # MANUAL, level 100, indefinite
//   npm run set-state -- ON 3600                 # MANUAL, level 100, for 1 hour
//   npm run set-state -- MANUAL 50               # MANUAL, level 50, indefinite
//   npm run set-state -- MANUAL 50 1800          # MANUAL, level 50, for 30 min
//   npm run set-state -- MANUAL 0 null           # explicit indefinite (same as omitting)
//
// Positional args after the script name:
//   mode      (required) AUTO | MANUAL | SCHEDULE | OFF | ON
//   level     (required for MANUAL, ignored otherwise) integer 0..100
//   duration  (optional)  seconds, or "null" for indefinite

import { SolarEdgeClient } from "../src/solaredge.js";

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
    console.error(`Missing ${k}. Fill it in in .env.`);
    process.exit(1);
  }
}

const payload = buildPayload(process.argv.slice(2));

const client = new SolarEdgeClient();

console.log(`Logging in as ${SOLAREDGE_USERNAME}...`);
await client.login(SOLAREDGE_USERNAME, SOLAREDGE_PASSWORD);
console.log("Login OK.");

console.log(
  `PUT activationState on site=${SOLAREDGE_SITE_ID} device=${SOLAREDGE_DEVICE_ID}: ` +
    JSON.stringify(payload)
);

const result = await client.setDeviceActivationState(
  SOLAREDGE_SITE_ID,
  SOLAREDGE_DEVICE_ID,
  payload
);

console.log("Done. HTTP status:", result.status);
console.log("Response:", result.data);

// ---------------------------------------------------------------------------

function buildPayload(argv) {
  const [rawMode, rawLevel, rawDuration] = argv;
  const mode = (rawMode || "AUTO").toUpperCase();

  // Semantic aliases for the two most common MANUAL shapes.
  if (mode === "OFF") {
    return {
      mode: "MANUAL",
      level: 0,
      duration: parseNullable(rawLevel), // first extra arg, if any, is duration
    };
  }
  if (mode === "ON") {
    return {
      mode: "MANUAL",
      level: 100,
      duration: parseNullable(rawLevel),
    };
  }

  if (mode === "AUTO" || mode === "SCHEDULE") {
    if (rawLevel !== undefined || rawDuration !== undefined) {
      console.warn(
        `Note: level/duration are ignored for mode=${mode}; sending nulls.`
      );
    }
    return { mode, level: null, duration: null };
  }

  if (mode === "MANUAL") {
    if (rawLevel === undefined) {
      console.error(
        'MANUAL mode requires a level (0..100). Example: npm run set-state -- MANUAL 0'
      );
      process.exit(1);
    }
    const level = parseNumberArg("level", rawLevel);
    if (level < 0 || level > 100) {
      console.error(`level must be between 0 and 100, got ${level}.`);
      process.exit(1);
    }
    return {
      mode: "MANUAL",
      level,
      duration: parseNullable(rawDuration),
    };
  }

  console.error(
    `Invalid mode "${mode}". Expected AUTO, SCHEDULE, MANUAL, OFF, or ON.`
  );
  process.exit(1);
}

// Treat undefined / "null" / "" as a literal null. Otherwise coerce to number.
function parseNullable(arg) {
  if (arg === undefined || arg === "" || arg.toLowerCase() === "null") {
    return null;
  }
  return parseNumberArg("duration", arg);
}

function parseNumberArg(name, arg) {
  const n = Number(arg);
  if (!Number.isFinite(n)) {
    console.error(`Invalid ${name} "${arg}": expected a number.`);
    process.exit(1);
  }
  return n;
}
