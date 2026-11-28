// @vitest-environment node
import { resolveConfig } from "vite";
import { expect, it } from "vitest";
import tauri from "../src-tauri/tauri.conf.json";
import { allowsBrowserRequest } from "../browserBridge";

it("leaves the floating controls' border and corners to the app", () => {
  const floating = tauri.app.windows.find(window => window.label === "zoom-controls");
  expect(floating).toMatchObject({ decorations: false, shadow: false, transparent: true, height: 8 });
  expect(floating).not.toHaveProperty("backgroundColor");
});

it.each(["tauri", "arko-ui", "arko-live"])("restricts browser connections to local services in %s mode", async mode => {
  const config = await resolveConfig({ mode }, "serve");
  const policy = String(config.server.headers?.["Content-Security-Policy"]);
  const connections = policy.split(";").map(value => value.trim().split(/\s+/))
    .find(([name]) => name === "connect-src");
  expect(connections).toContain("ws://127.0.0.1:5184");
  if (mode === "tauri") {
    expect(policy).toBe(tauri.app.security.devCsp);
  }
  expect(connections).not.toContain("wss://stt-rt.soniox.com");
  expect(connections).not.toContain("*");
  expect(connections).not.toContain("wss:");
  expect(config.plugins.some(plugin => plugin.name === "voice-bridge-browser-development")).toBe(mode === "arko-live");
});

it("rejects browser commands from other sites or hostnames", () => {
  const headers = {
    host: "127.0.0.1:5184", origin: "http://127.0.0.1:5184",
    "sec-fetch-site": "same-origin", "content-type": "application/json",
  };
  expect(allowsBrowserRequest("POST", headers)).toBe(true);
  expect(allowsBrowserRequest("GET", headers)).toBe(false);
  expect(allowsBrowserRequest("POST", { ...headers, host: "localhost:5184" })).toBe(false);
  expect(allowsBrowserRequest("POST", { ...headers, origin: "http://127.0.0.1:5185" })).toBe(false);
  expect(allowsBrowserRequest("POST", { ...headers, "sec-fetch-site": "cross-site" })).toBe(false);
  expect(allowsBrowserRequest("POST", { ...headers, "content-type": "text/plain" })).toBe(false);
});
