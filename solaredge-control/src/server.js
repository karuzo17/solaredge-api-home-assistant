// Tiny HTTP wrapper around SolarEdgeClient so it can be called from Home
// Assistant via rest_command / rest sensor. Zero dependencies — uses Node's
// built-in http.
//
// Endpoints (writes are POST; reads are GET; GETs may be called frequently
// and are safe):
//
//   GET  /health                       -> 200 {status:"ok"}
//   GET  /status                       -> current device mode/level/power/online
//   GET  /devices                      -> raw site-devices envelope (advanced)
//   POST /auto                         -> mode: AUTO
//   POST /schedule                     -> mode: SCHEDULE
//   POST /off                          -> mode: MANUAL, level: 0,   duration: null
//   POST /on         {duration?}       -> mode: MANUAL, level: 100, duration: <body|null>
//   POST /activation-state
//        {mode, level?, duration?}     -> generic passthrough
//
// Auth: if API_TOKEN is set, every POST must carry either
//         Authorization: Bearer <API_TOKEN>
//       or
//         X-API-Token: <API_TOKEN>
//
// Configuration via env vars:
//   PORT                  (default 8787)
//   HOST                  (default 0.0.0.0)
//   API_TOKEN             (optional but strongly recommended)
//   SOLAREDGE_USERNAME    (required)
//   SOLAREDGE_PASSWORD    (required)
//   SOLAREDGE_SITE_ID     (required)
//   SOLAREDGE_DEVICE_ID   (required — the default device; can be overridden per request)

import http from "node:http";
import { SolarEdgeClient, SolarEdgeAuthError, SolarEdgeApiError } from "./solaredge.js";

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || "0.0.0.0";
const API_TOKEN = process.env.API_TOKEN || "";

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
    console.error(`[fatal] Missing env var ${k}`);
    process.exit(1);
  }
}

if (!API_TOKEN) {
  console.warn(
    "[warn] API_TOKEN is not set — endpoints are UNAUTHENTICATED. " +
      "OK only on trusted networks (e.g. HA add-on internal network)."
  );
}

// ---------------------------------------------------------------------------
// Session with auto-relogin

let client = null;
let loginPromise = null;

async function getClient() {
  if (client && client.loggedIn) return client;
  if (loginPromise) return loginPromise;

  loginPromise = (async () => {
    const c = new SolarEdgeClient();
    await c.login(SOLAREDGE_USERNAME, SOLAREDGE_PASSWORD);
    client = c;
    loginPromise = null;
    console.log(`[auth] login OK at ${new Date().toISOString()}`);
    return c;
  })();

  try {
    return await loginPromise;
  } catch (err) {
    loginPromise = null;
    throw err;
  }
}

function invalidateSession() {
  client = null;
}

// Run a client method, and if it fails with 401/403 re-login once and retry.
async function withAutoRelogin(fn) {
  try {
    return await fn(await getClient());
  } catch (err) {
    const status = err?.status;
    if (status === 401 || status === 403 || err instanceof SolarEdgeAuthError) {
      console.warn("[auth] session rejected, re-logging in and retrying once");
      invalidateSession();
      return fn(await getClient());
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// HTTP plumbing

function sendJson(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data),
  });
  res.end(data);
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 64 * 1024) throw new HttpError(413, "Request body too large");
    chunks.push(chunk);
  }
  if (total === 0) return {};
  const text = Buffer.concat(chunks).toString("utf8");
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    throw new HttpError(400, "Body must be a JSON object");
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, "Invalid JSON body");
  }
}

function checkAuth(req) {
  if (!API_TOKEN) return;
  const auth = req.headers["authorization"];
  const bearer = typeof auth === "string" && auth.startsWith("Bearer ")
    ? auth.slice(7)
    : null;
  const headerToken = req.headers["x-api-token"];
  const token = bearer || (typeof headerToken === "string" ? headerToken : "");
  if (token !== API_TOKEN) throw new HttpError(401, "Unauthorized");
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---------------------------------------------------------------------------
// Route handlers

async function handleSetState(req, payload) {
  checkAuth(req);
  const body = payload ?? (await readJsonBody(req));

  // Allow the caller to override the device, otherwise use the configured one.
  const siteId = body.siteId || SOLAREDGE_SITE_ID;
  const deviceId = body.deviceId || SOLAREDGE_DEVICE_ID;

  const result = await withAutoRelogin((c) =>
    c.setDeviceActivationState(siteId, deviceId, {
      mode: body.mode,
      level: body.level ?? null,
      duration: body.duration ?? null,
    })
  );

  return { siteId, deviceId, sentAt: new Date().toISOString(), ...result };
}

const routes = [
  {
    method: "GET",
    path: "/health",
    handler: async () => ({ status: "ok", loggedIn: !!client?.loggedIn }),
  },
  {
    method: "GET",
    path: "/status",
    handler: async (req) => {
      checkAuth(req);
      const result = await withAutoRelogin((c) =>
        c.getDeviceStatus(SOLAREDGE_SITE_ID, SOLAREDGE_DEVICE_ID)
      );
      return { fetchedAt: new Date().toISOString(), ...result };
    },
  },
  {
    method: "GET",
    path: "/devices",
    handler: async (req) => {
      checkAuth(req);
      const result = await withAutoRelogin((c) =>
        c.listSiteDevices(SOLAREDGE_SITE_ID)
      );
      return { fetchedAt: new Date().toISOString(), ...result };
    },
  },
  {
    method: "POST",
    path: "/auto",
    handler: (req) => handleSetState(req, { mode: "AUTO", level: null, duration: null }),
  },
  {
    method: "POST",
    path: "/schedule",
    handler: (req) => handleSetState(req, { mode: "SCHEDULE", level: null, duration: null }),
  },
  {
    method: "POST",
    path: "/off",
    handler: (req) => handleSetState(req, { mode: "MANUAL", level: 0, duration: null }),
  },
  {
    method: "POST",
    path: "/on",
    handler: async (req) => {
      checkAuth(req);
      const body = await readJsonBody(req);
      return handleSetState(req, {
        mode: "MANUAL",
        level: body.level ?? 100,
        duration: body.duration ?? null,
      });
    },
  },
  {
    method: "POST",
    path: "/activation-state",
    handler: async (req) => {
      checkAuth(req);
      const body = await readJsonBody(req);
      if (!body.mode) throw new HttpError(400, "'mode' is required");
      return handleSetState(req, body);
    },
  },
];

// ---------------------------------------------------------------------------
// Server

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const match = routes.find((r) => r.method === req.method && r.path === url.pathname);

  if (!match) {
    sendJson(res, 404, { error: "Not found", method: req.method, path: url.pathname });
    return;
  }

  try {
    const result = await match.handler(req);
    sendJson(res, 200, result);
  } catch (err) {
    if (err instanceof HttpError) {
      sendJson(res, err.status, { error: err.message });
      return;
    }
    if (err instanceof SolarEdgeAuthError) {
      sendJson(res, 502, {
        error: "Upstream auth failed",
        detail: err.message,
        upstreamStatus: err.status ?? null,
      });
      return;
    }
    if (err instanceof SolarEdgeApiError) {
      sendJson(res, 502, {
        error: "Upstream API error",
        detail: err.message,
        upstreamStatus: err.status ?? null,
        upstreamBody: err.body ?? null,
      });
      return;
    }
    console.error("[500]", err);
    sendJson(res, 500, { error: "Internal server error", detail: String(err?.message || err) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(
    `[ready] solaredge-control listening on http://${HOST}:${PORT} ` +
      `(site=${SOLAREDGE_SITE_ID}, device=${SOLAREDGE_DEVICE_ID}, auth=${API_TOKEN ? "token" : "off"})`
  );
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    console.log(`[shutdown] received ${sig}`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  });
}
