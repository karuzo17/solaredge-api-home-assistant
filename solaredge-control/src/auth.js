import { createHash, randomBytes } from "node:crypto";

// Public parameters of the SolarEdge monitoring sign-in application.
const LOGIN = "https://login.solaredge.com";
const CALLBACK = "https://monitoring.solaredge.com/mfe/auth/callback";
const CLIENT = "ugfnsujd3384sshcjehaphlh3";

export class SolarEdgeAuthError extends Error {
  constructor(message, { status } = {}) {
    super(message);
    this.name = "SolarEdgeAuthError";
    this.status = status;
  }
}

function attribute(tag, name) {
  const match = tag?.match(new RegExp(`\\s${name}=(["'])(.*?)\\1`, "i"));
  return match?.[2].replaceAll("&amp;", "&");
}

async function authorize(fetchImpl, username, password) {
  const verifier = randomBytes(32).toString("base64url");
  const state = randomBytes(24).toString("base64url");
  const url = new URL("/login", LOGIN);
  url.search = new URLSearchParams({
    response_type: "code", client_id: CLIENT, redirect_uri: CALLBACK,
    scope: "email openid", lang: "en", state, code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  const page = await fetchImpl(url.href, { redirect: "manual", signal: AbortSignal.timeout(10000) });
  if (!page.ok) throw new SolarEdgeAuthError("SolarEdge sign-in page unavailable.", page);
  const html = await page.text();
  const form = html.match(/<form\b[^>]*>[\s\S]*?<\/form>/gi)?.find(f => /name=["']password["']/i.test(f));
  const action = attribute(form?.split(">")[0], "action");
  const csrf = attribute(form?.match(/<input\b[^>]*\bname=["']csrf["'][^>]*>/i)?.[0], "value");
  const target = new URL(action || "/", LOGIN);
  if (!csrf || target.origin !== LOGIN || target.pathname !== "/login" ||
      target.searchParams.get("client_id") !== CLIENT || target.searchParams.get("redirect_uri") !== CALLBACK) {
    throw new SolarEdgeAuthError("Unrecognized SolarEdge sign-in form. Check the portal for an interactive challenge.");
  }
  const cookie = page.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
  const response = await fetchImpl(target.href, {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(15000),
    headers: { Cookie: cookie, Origin: LOGIN, Referer: url.href },
    body: new URLSearchParams({ csrf, username, password }),
  });
  const location = new URL(response.headers.get("location") || "/", LOGIN);
  if (![302, 303].includes(response.status) || location.origin + location.pathname !== CALLBACK) {
    throw new SolarEdgeAuthError("SolarEdge sign-in did not complete. Check your credentials and any pending MFA or account prompts in the portal.", response);
  }
  const code = location.searchParams.get("code");
  if (!code || location.searchParams.get("state") !== state) {
    throw new SolarEdgeAuthError("Invalid OAuth callback from SolarEdge.");
  }
  return { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: CALLBACK };
}

export async function exchange(fetchImpl, grant) {
  const response = await fetchImpl(LOGIN + "/oauth2/token", {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(12000),
    body: new URLSearchParams({ client_id: CLIENT, ...grant }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.access_token || !(data.expires_in > 0)) {
    const err = new SolarEdgeAuthError("SolarEdge token exchange failed.", response);
    err.invalidGrant = data?.error === "invalid_grant";
    throw err;
  }
  return {
    access: data.access_token, refresh: data.refresh_token || grant.refresh_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
}

export async function signIn(fetchImpl, username, password) {
  if (!username || !password) throw new SolarEdgeAuthError("Username and password are required.");
  return exchange(fetchImpl, await authorize(fetchImpl, username, password));
}
