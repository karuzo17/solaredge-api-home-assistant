# Disclaimer

This project is **not affiliated with, endorsed by, or supported by SolarEdge
Technologies, Inc.** "SolarEdge" and related marks are the property of their
respective owners.

It talks to the private, undocumented portal API at `monitoring.solaredge.com`
that the SolarEdge web UI uses for device-level control. That interface is
**not a public, supported API** and can change or break at any time.

## What you're taking on by using this

- The auth flow, URLs, payload shapes, and cookie handling are **reverse-engineered**. SolarEdge may change them in any release without notice.
- Your SolarEdge credentials are sent to SolarEdge exactly as the web UI sends them. **This project never transmits them anywhere else.** Review `solaredge-control/src/solaredge.js` yourself if you want to verify that.
- If SolarEdge's terms of service prohibit automating the web UI for your account, using this tool may violate them. **Check your own contract before deploying.**
- CAPTCHA or 2FA, if enabled on the account, will break the login flow. There is no workaround.
- **No warranty.** Physical devices are being controlled. If a bug or API change leaves your setup in an unexpected state, the authors are not liable. See `LICENSE`.

If SolarEdge publishes an official home-automation API, please switch to that
and consider this project archived.

If you are a SolarEdge representative and would like this project modified or
taken down, please open a GitHub issue and we'll engage in good faith.
