import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { SolarEdgeClient, SolarEdgeAuthError, SolarEdgeApiError } from "../src/solaredge.js";

function fixture({ badState, foreignAction, mfa, invalidGrant, ttl = 3600, device } = {}) {
  const calls = [];
  let loginUrl;
  let token = 0;
  let lastRefresh;
  const client = new SolarEdgeClient({ fetchImpl: async (url, opts) => {
    const u = new URL(url);
    const body = opts.body;
    assert.equal(opts.redirect, "manual");
    if (u.origin === "https://login.solaredge.com") {
      assert.equal(opts.headers?.Authorization, undefined);
      if (u.pathname === "/login" && !body) {
        calls.push("form");
        loginUrl = u;
        const action = (foreignAction ? "https://example.org" : "") + "/login" + u.search.replaceAll("&", "&amp;");
        const headers = new Headers();
        headers.append("set-cookie", "cognito=test; HttpOnly");
        headers.append("set-cookie", "lang=en; Secure");
        return new Response(`<form action="${action}"><input name="csrf" value="check"><input name="username"><input name="password"></form>`, {headers});
      }
      if (u.pathname === "/login") {
        calls.push("signin");
        assert.equal(body.get("csrf"), "check");
        assert.equal(body.get("password"), "dummy");
        assert.equal(opts.headers.Cookie, "cognito=test; lang=en");
        const cb = new URL(loginUrl.searchParams.get("redirect_uri"));
        cb.searchParams.set("code", "testCode");
        cb.searchParams.set("state", badState ? "wrong" : u.searchParams.get("state"));
        return Response.redirect(mfa ? "https://login.solaredge.com/mfa" : cb, 302);
      }
      assert.equal(u.pathname, "/oauth2/token");
      const grant = body.get("grant_type");
      calls.push(grant);
      assert.equal(body.get("client_id"), loginUrl.searchParams.get("client_id"));
      if (grant === "authorization_code") {
        assert.equal(body.get("code"), "testCode");
        assert.equal(createHash("sha256").update(body.get("code_verifier")).digest("base64url"),
          loginUrl.searchParams.get("code_challenge"));
      } else {
        assert.equal(body.get("refresh_token"), lastRefresh);
        if (invalidGrant) return Response.json({error:"invalid_grant"}, {status:400});
      }
      token++;
      const data = { access_token: "access" + token, expires_in: ttl };
      if (token !== 2) data.refresh_token = lastRefresh = "refresh" + token;
      return Response.json(data);
    }
    assert.equal(u.origin, "https://monitoring.solaredge.com");
    assert.equal(opts.headers.Cookie, undefined);
    assert.equal(opts.headers.Authorization, "Bearer access" + token);
    calls.push(opts.method);
    return device?.(opts, token, u) ?? Response.json({devices: [{
      reporterId: 7, communicationStatus: "ACTIVE", activationMode: "AUTO",
      config:{ratedPower:3000}, status:{level:40,activePowerMeter:null},
    }]});
  }});
  return {client, calls, login: () => client.login("user", "dummy")};
}

test("login with PKCE and read device status without inventing measured power", async () => {
  const f = fixture();
  assert.deepEqual(await f.login(), {status:200,refreshable:true});
  const {data} = await f.client.getDeviceStatus(1,7);
  assert.equal(data.estimatedPowerW,1200);
  assert.equal(data.measuredPowerW,null);
  assert.equal(data.mode,"AUTO");
  assert.equal(data.online,true);
});

test("reject an untrusted form before posting credentials", async () => {
  const f = fixture({foreignAction:true});
  await assert.rejects(f.login(), SolarEdgeAuthError);
  assert.deepEqual(f.calls, ["form"]);
});

for (const condition of ["badState","mfa"]) {
  test("stop before token exchange on " + condition, async () => {
    const f = fixture({[condition]:true});
    await assert.rejects(f.login(), SolarEdgeAuthError);
    assert.deepEqual(f.calls,["form","signin"]);
  });
}

test("refresh early, preserving and rotating refresh tokens", async () => {
  const f = fixture({ttl:30});
  await f.login();
  for(let i=0;i<3;i++) await f.client.listSiteDevices(1);
  assert.deepEqual(f.calls.slice(3),["refresh_token","GET","refresh_token","GET","refresh_token","GET"]);
});

test("concurrent 401 responses share one refresh and retry once", async () => {
  const f = fixture({device:(_,n) => n===1 ? new Response(null,{status:401}) : undefined});
  await f.login();
  await Promise.all([f.client.listSiteDevices(1),f.client.listSiteDevices(1)]);
  assert.deepEqual(f.calls.slice(3),["GET","GET","refresh_token","GET","GET"]);
});

test("expired refresh token triggers one new login", async () => {
  const f = fixture({ttl:20,invalidGrant:true});
  await f.login();
  await f.client.listSiteDevices(1);
  assert.deepEqual(f.calls.slice(3),["refresh_token","form","signin","authorization_code","GET"]);
});

test("OFF and AUTO preserve payload and target after authentication", async () => {
  const seen=[];
  const f = fixture({device:(opts,n,u) => {
    assert.equal(opts.method,"PUT");
    assert.equal(u.pathname,"/services/m/api/homeautomation/v1.0/1/devices/7/activationState");
    seen.push(JSON.parse(opts.body));
    return new Response(null,{status:204});
  }});
  await f.login();
  await f.client.setDeviceActivationState(1,7,{mode:"MANUAL",level:0});
  await f.client.setDeviceActivationState(1,7,{mode:"AUTO"});
  assert.deepEqual(seen,[{mode:"MANUAL",level:0,duration:null},{mode:"AUTO",level:null,duration:null}]);
});

for (const status of [200,302,403,502]) {
  test("no false success or unbounded replay on " + status, async () => {
    const f = fixture({device:()=>status===200
      ? new Response("<html>",{headers:{"Content-Type":"text/html"}})
      : new Response(null,{status})});
    await f.login();
    await assert.rejects(f.client.setDeviceActivationState(1,7,{mode:"AUTO"}),
      status===502 ? SolarEdgeApiError : SolarEdgeAuthError);
    assert.equal(f.calls.filter(c=>c==="PUT").length,status===403 ? 2 : 1);
  });
}

test("an HTTP 200 response carrying a device error still fails", async () => {
  const f = fixture({device:()=>Response.json({status:"ERROR",errorMessages:["Failed"]})});
  await f.login();
  await assert.rejects(f.client.setDeviceActivationState(1,7,{mode:"AUTO"}), SolarEdgeApiError);
});

test("unknown output level is never reported as zero consumption", async () => {
  const f = fixture({device:()=>Response.json({devices:[{reporterId:7,config:{ratedPower:3000}}]})});
  await f.login();
  assert.equal((await f.client.getDeviceStatus(1,7)).data.estimatedPowerW,null);
});
