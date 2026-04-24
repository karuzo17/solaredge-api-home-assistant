// SolarEdge monitoring portal client (UNOFFICIAL / reverse-engineered).
//
// The public SolarEdge API (monitoringapi.solaredge.com) uses API keys but
// does NOT expose the homeautomation / device-level control endpoints. Those
// live under the private portal API at monitoring.solaredge.com and require
// the same session-based login the web UI uses:
//
//   1. POST  /solaredge-apigw/api/login              (j_username, j_password)
//      -> Set-Cookie: CSRF-TOKEN, SPRING_SECURITY_REMEMBER_ME_COOKIE,
//                     SolarEdge_SSO-1.4, JSESSIONID, ...
//   2. For every subsequent request:
//        - send all cookies back  (Cookie: ...)
//        - send X-CSRF-TOKEN header equal to the CSRF-TOKEN cookie value
//
// This module implements exactly that, with a tiny in-memory cookie jar so
// we can stay on Node's native fetch without any extra dependencies.

const DEFAULT_BASE_URL = "https://monitoring.solaredge.com";

// A minimal cookie jar: just { name -> value }. We don't bother tracking
// domain / path / expiry because every request targets the same host.
class CookieJar {
  constructor() {
    this.cookies = new Map();
  }

  ingestSetCookieHeaders(setCookieHeaders) {
    for (const raw of setCookieHeaders) {
      const [pair] = raw.split(";");
      if (!pair) continue;
      const eq = pair.indexOf("=");
      if (eq === -1) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (!name) continue;
      this.cookies.set(name, value);
    }
  }

  get(name) {
    return this.cookies.get(name);
  }

  toHeader() {
    return [...this.cookies.entries()]
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }

  size() {
    return this.cookies.size;
  }
}

export class SolarEdgeAuthError extends Error {
  constructor(message, { status, body } = {}) {
    super(message);
    this.name = "SolarEdgeAuthError";
    this.status = status;
    this.body = body;
  }
}

export class SolarEdgeApiError extends Error {
  constructor(message, { status, body } = {}) {
    super(message);
    this.name = "SolarEdgeApiError";
    this.status = status;
    this.body = body;
  }
}

export class SolarEdgeClient {
  constructor({ baseUrl = DEFAULT_BASE_URL, fetchImpl = globalThis.fetch } = {}) {
    if (!fetchImpl) {
      throw new Error("No fetch implementation available (need Node 18+).");
    }
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.fetch = fetchImpl;
    this.jar = new CookieJar();
    this.loggedIn = false;
  }

  // Core request helper that keeps the cookie jar fed and automatically
  // attaches Cookie + X-CSRF-TOKEN headers. Redirects are followed manually
  // so we can harvest Set-Cookie on every hop (fetch's built-in
  // redirect: "follow" hides intermediate responses).
  async #request(
    path,
    { method = "GET", headers = {}, body, attachCsrf = true, followRedirects = true, maxRedirects = 5 } = {}
  ) {
    let url = path.startsWith("http") ? path : `${this.baseUrl}${path}`;
    let currentMethod = method;
    let currentBody = body;
    let currentHeaders = { ...headers };

    for (let hop = 0; hop <= maxRedirects; hop++) {
      const finalHeaders = { ...currentHeaders };
      if (this.jar.size() > 0) {
        finalHeaders["Cookie"] = this.jar.toHeader();
      }
      if (attachCsrf) {
        const csrf = this.jar.get("CSRF-TOKEN");
        if (csrf) finalHeaders["X-CSRF-TOKEN"] = csrf;
      }

      const res = await this.fetch(url, {
        method: currentMethod,
        headers: finalHeaders,
        body: currentBody,
        redirect: "manual",
      });

      // Harvest Set-Cookie from every hop, including redirects and errors.
      const setCookies =
        typeof res.headers.getSetCookie === "function"
          ? res.headers.getSetCookie()
          : [];
      if (setCookies.length) this.jar.ingestSetCookieHeaders(setCookies);

      if (!followRedirects) return res;

      const isRedirect = res.status >= 300 && res.status < 400 && res.headers.has("location");
      if (!isRedirect) return res;

      const location = res.headers.get("location");
      url = new URL(location, url).toString();

      // Per RFC 7231: 301/302/303 on a POST should become a GET without a body.
      // 307/308 must preserve method + body.
      if (res.status === 301 || res.status === 302 || res.status === 303) {
        currentMethod = "GET";
        currentBody = undefined;
        // Drop body-specific request headers on method change.
        delete currentHeaders["Content-Type"];
        delete currentHeaders["Content-Length"];
      }
    }

    throw new Error(`Too many redirects while requesting ${path}`);
  }

  async login(username, password) {
    if (!username || !password) {
      throw new SolarEdgeAuthError("Username and password are required.");
    }

    const body = new URLSearchParams({
      j_username: username,
      j_password: password,
    }).toString();

    const res = await this.#request("/solaredge-apigw/api/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Accept": "*/*",
      },
      body,
      // No CSRF cookie exists yet on the very first call.
      attachCsrf: false,
    });

    // A successful portal login returns either 200 or a 302 redirect and sets
    // the CSRF-TOKEN and SolarEdge_SSO-1.4 cookies. A failure typically keeps
    // you on the login page (no SSO cookie) or returns 401/403.
    const hasCsrf = !!this.jar.get("CSRF-TOKEN");
    const hasSso =
      !!this.jar.get("SolarEdge_SSO-1.4") ||
      !!this.jar.get("SPRING_SECURITY_REMEMBER_ME_COOKIE");

    if (res.status >= 400 || !hasCsrf || !hasSso) {
      const text = await safeText(res);
      throw new SolarEdgeAuthError(
        `Login failed (status ${res.status}). ` +
          `CSRF cookie present: ${hasCsrf}, SSO cookie present: ${hasSso}. ` +
          `The portal may require CAPTCHA/2FA, or credentials are wrong.`,
        { status: res.status, body: text }
      );
    }

    this.loggedIn = true;
    return { status: res.status, cookies: [...this.jar.cookies.keys()] };
  }

  /**
   * PUT the device activation state.
   *
   *   PUT /services/m/api/homeautomation/v1.0/{siteId}/devices/{deviceId}/activationState
   *   Body: { mode: "AUTO" | "MANUAL" | "SCHEDULE", level: number|null, duration: number|null }
   *
   * `mode` is the only always-required field; `level` and `duration` are
   * typically only meaningful in MANUAL mode.
   */
  async setDeviceActivationState(siteId, deviceId, { mode, level = null, duration = null }) {
    this.#assertLoggedIn();
    if (!siteId) throw new Error("siteId is required");
    if (!deviceId) throw new Error("deviceId is required");
    if (!mode) throw new Error("mode is required");

    const path = `/services/m/api/homeautomation/v1.0/${encodeURIComponent(
      siteId
    )}/devices/${encodeURIComponent(deviceId)}/activationState`;

    const res = await this.#request(path, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json, text/plain, */*",
      },
      body: JSON.stringify({ mode, level, duration }),
    });

    const text = await safeText(res);
    if (res.status >= 400) {
      throw new SolarEdgeApiError(
        `setDeviceActivationState failed (status ${res.status}).`,
        { status: res.status, body: text }
      );
    }

    return parseMaybeJson(text, res.status);
  }

  /**
   * GET the raw site-devices list. Returns the full upstream envelope:
   *   { devices: [...], devicesByType, gridProgram, ... }
   *
   *   GET /services/m/api/homeautomation/v1.0/sites/{siteId}/devices
   *
   * (Note the plural `sites/` — `.../v1.0/{siteId}/devices` returns 404.)
   */
  async listSiteDevices(siteId) {
    this.#assertLoggedIn();
    if (!siteId) throw new Error("siteId is required");

    const path = `/services/m/api/homeautomation/v1.0/sites/${encodeURIComponent(
      siteId
    )}/devices`;

    const res = await this.#request(path, {
      method: "GET",
      headers: { "Accept": "application/json, text/plain, */*" },
    });
    const text = await safeText(res);
    if (res.status >= 400) {
      throw new SolarEdgeApiError(
        `listSiteDevices failed (status ${res.status}).`,
        { status: res.status, body: text }
      );
    }
    return parseMaybeJson(text, res.status);
  }

  /**
   * Get a normalized view of one device's current status. Returns a plain
   * object shaped for automation use:
   *
   *   {
   *     deviceId, siteId,
   *     name, model, manufacturer,
   *     online: boolean,                   // communicationStatus === "ACTIVE"
   *     mode: "AUTO" | "MANUAL" | "SCHEDULE",
   *     level: 0..100,                     // current output level %
   *     ratedPowerW: number | null,        // device's rated max wattage
   *     estimatedPowerW: number,           // ratedPowerW * level / 100
   *     activeTrigger: string | null,      // e.g. "SCHEDULED", "MANUAL", "EXCESS_PV"
   *     scheduleType: string | null,
   *     measuredPowerW: number | null,     // populated iff the device has a power meter
   *     lastUpdated: ISO string | null,
   *     raw: <the full upstream device object>,
   *   }
   *
   * Throws SolarEdgeApiError if the device isn't found on the site.
   *
   * NOTE on "measured" vs "estimated" power: most SolarEdge home-automation
   * devices (like the SMRT-HOT-WTR relay) do NOT include a power meter. The
   * upstream `activePowerMeter` field is null for those, and the SolarEdge
   * app itself displays `ratedPower × level/100` as "current power". That's
   * what `estimatedPowerW` here gives you.
   */
  async getDeviceStatus(siteId, deviceId) {
    const envelope = await this.listSiteDevices(siteId);
    const devices = envelope?.data?.devices ?? envelope?.devices ?? [];
    const dev =
      devices.find((d) => String(d.reporterId) === String(deviceId)) ||
      devices.find((d) => String(d.serialNumber) === String(deviceId));

    if (!dev) {
      throw new SolarEdgeApiError(
        `Device ${deviceId} not found on site ${siteId}. ` +
          `Seen device ids: ${devices.map((d) => d.reporterId).join(", ") || "(none)"}.`,
        { status: 404 }
      );
    }

    const level = Number(dev.status?.level ?? 0);
    const ratedPowerW = dev.config?.ratedPower ?? null;
    const measuredPowerW = dev.status?.activePowerMeter ?? null;
    const estimatedPowerW =
      typeof ratedPowerW === "number" ? Math.round((ratedPowerW * level) / 100) : null;

    return {
      status: 200,
      data: {
        deviceId: String(dev.reporterId ?? deviceId),
        siteId: String(siteId),
        name: dev.name ?? null,
        model: dev.model ?? null,
        manufacturer: dev.manufacturer ?? null,
        online: dev.communicationStatus === "ACTIVE",
        mode: dev.activationMode ?? null,
        level,
        ratedPowerW,
        estimatedPowerW,
        measuredPowerW,
        activeTrigger: dev.status?.activeTrigger ?? null,
        scheduleType: dev.status?.scheduleType ?? null,
        lastUpdated: dev.lastUpdated
          ? new Date(dev.lastUpdated).toISOString()
          : null,
        raw: dev,
      },
    };
  }

  #assertLoggedIn() {
    if (!this.loggedIn) {
      throw new SolarEdgeAuthError(
        "Not logged in. Call client.login(username, password) first."
      );
    }
  }
}

async function safeText(res) {
  try {
    return await res.text();
  } catch {
    return "";
  }
}

function parseMaybeJson(text, status) {
  if (!text) return { status, data: null };
  try {
    return { status, data: JSON.parse(text) };
  } catch {
    return { status, data: text };
  }
}
