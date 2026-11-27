// @vitest-environment node
import { resolveConfig } from "vite";
import { expect, it } from "vitest";
import tauri from "../src-tauri/tauri.conf.json";

it.each(["tauri", "arko-ui"])("restricts transcription connections in %s mode", async mode => {
  const config = await resolveConfig({ mode }, "serve");
  const policy = String(config.server.headers?.["Content-Security-Policy"]);
  const connections = policy.split(";").map(value => value.trim().split(/\s+/))
    .find(([name]) => name === "connect-src");
  expect(connections).toContain("ws://127.0.0.1:5184");
  if (mode === "tauri") {
    expect(policy).toBe(tauri.app.security.devCsp);
    expect(connections).toContain("wss://stt-rt.soniox.com");
  } else {
    expect(connections).not.toContain("wss://stt-rt.soniox.com");
  }
  expect(connections).not.toContain("*");
  expect(connections).not.toContain("wss:");
});
