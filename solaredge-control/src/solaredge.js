// Device control uses the monitoring portal's OAuth access token.
import { signIn, exchange, SolarEdgeAuthError } from "./auth.js";
export { SolarEdgeAuthError };

const DEFAULT_BASE_URL = "https://monitoring.solaredge.com";

export class SolarEdgeApiError extends Error {
  constructor(message, { status, body } = {}) {
    super(message);
    this.name = "SolarEdgeApiError";
    this.status = status;
    this.body = body;
  }
}

export class SolarEdgeClient {
  #tokens;
  #pending;
  #signIn;

  constructor({ baseUrl = DEFAULT_BASE_URL, fetchImpl = globalThis.fetch } = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.fetch = fetchImpl;
  }

  get loggedIn() {
    return !!this.#tokens && Date.now() < this.#tokens.expiresAt;
  }

  async login(username, password) {
    this.#signIn = () => signIn(this.fetch, username, password);
    this.#tokens = undefined;
    await this.#authorize();
    return { status: 200, refreshable: !!this.#tokens.refresh };
  }

  async #renew() {
    if (this.#tokens?.refresh) {
      try {
        return await exchange(this.fetch, {
          grant_type: "refresh_token",
          refresh_token: this.#tokens.refresh,
        });
      } catch (error) {
        if (!error.invalidGrant) throw error;
      }
    }
    return this.#signIn();
  }

  // One renewal for concurrent polls and commands, including late 401s
  // from requests sent before another caller refreshed the token.
  async #authorize(rejected) {
    if (!this.#signIn) throw new SolarEdgeAuthError("Call login() first.");
    if (this.#tokens && this.#tokens !== rejected &&
        this.#tokens.expiresAt > Date.now() + 60000) return this.#tokens;
    if (!this.#pending) {
      this.#pending = this.#renew()
        .then(tokens => (this.#tokens = tokens))
        .finally(() => { this.#pending = undefined; });
    }
    return this.#pending;
  }

  async #request(path, options) {
    const send = tokens => this.fetch(this.baseUrl + path, {
      ...options,
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
      headers: { ...options.headers, Authorization: "Bearer " + tokens.access },
    });
    const tokens = await this.#authorize();
    let response = await send(tokens);
    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel();
      response = await send(await this.#authorize(tokens));
    }
    // Never follow redirects with credentials or treat a login page as success.
    if (response.status === 401 || response.status === 403 ||
        (response.status >= 300 && response.status < 400) ||
        response.headers.get("content-type")?.includes("text/html")) {
      throw new SolarEdgeAuthError("SolarEdge rejected the device request.", response);
    }
    return response;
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

    const result = parseMaybeJson(text, res.status);
    if (result.data?.httpStatus >= 400 || result.data?.errorMessages?.length ||
        result.data?.status === "ERROR" || result.data?.success === false) {
      throw new SolarEdgeApiError("SolarEdge rejected the device command.", {
        status: result.data.httpStatus || res.status,
      });
    }
    return result;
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

    const level = dev.status?.level == null ? null : Number(dev.status.level);
    const ratedPowerW = dev.config?.ratedPower ?? null;
    const measuredPowerW = dev.status?.activePowerMeter ?? null;
    const estimatedPowerW =
      typeof ratedPowerW === "number" && Number.isFinite(level) ? Math.round((ratedPowerW * level) / 100) : null;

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
