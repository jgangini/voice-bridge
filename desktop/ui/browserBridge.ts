import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { IncomingHttpHeaders } from "node:http";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const host = "127.0.0.1:5184";
const path = "/__voice_bridge";
const maxRequest = 64 * 1024;

export function allowsBrowserRequest(method: string | undefined, headers: IncomingHttpHeaders) {
  return method === "POST" && headers.host === host && headers.origin === `http://${host}`
    && headers["sec-fetch-site"] === "same-origin"
    && headers["content-type"] === "application/json";
}

export function browserBridge(): Plugin {
  let child: ChildProcessWithoutNullStreams | undefined;
  let id = 0;
  const pending = new Map<number, (reply: unknown) => void>();

  function worker() {
    if (child) return child;
    const executable = fileURLToPath(new URL("./src-tauri/target/debug/soniox-voice-bridge-ui.exe", import.meta.url));
    const process = spawn(executable, ["--browser-development"], { windowsHide: true });
    child = process;
    process.stdin.on("error", () => process.kill());
    process.stderr.resume();
    process.on("error", () => {});
    process.on("close", () => {
      if (child !== process) return;
      child = undefined;
      for (const resolve of pending.values()) resolve({ error: "The local Voice Bridge worker stopped. Retry or restart the development server." });
      pending.clear();
    });
    createInterface({ input: process.stdout }).on("line", line => {
      try {
        const reply = JSON.parse(line);
        pending.get(reply.id)?.(reply);
      } catch {
        process.kill();
      }
    });
    return process;
  }

  return {
    name: "voice-bridge-browser-development",
    configureServer(server) {
      server.httpServer?.once("close", () => child?.stdin.end());
      server.middlewares.use(async (request, response, next) => {
        if (request.url !== path) return next();
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("Content-Type", "application/json");
        if (!allowsBrowserRequest(request.method, request.headers)) {
          response.statusCode = 403;
          return response.end(JSON.stringify({ error: "This endpoint only accepts requests from the local Voice Bridge page." }));
        }
        if (pending.size >= 16) {
          response.statusCode = 429;
          return response.end(JSON.stringify({ error: "Voice Bridge is busy. Try again." }));
        }
        try {
          let size = 0;
          const chunks: Buffer[] = [];
          for await (const chunk of request.iterator({ destroyOnReturn: false })) {
            size += chunk.length;
            if (size > maxRequest) {
              response.statusCode = 413;
              return response.end(JSON.stringify({ error: "Voice Bridge request is too large." }));
            }
            chunks.push(chunk);
          }
          const payload: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          const messageId = ++id;
          const process = worker();
          const reply = await new Promise(resolve => {
            const timer = setTimeout(() => {
              pending.delete(messageId);
              resolve({ error: "Voice Bridge did not finish this request in time." });
            }, 60_000);
            pending.set(messageId, reply => {
              clearTimeout(timer);
              pending.delete(messageId);
              resolve(reply);
            });
            process.stdin.write(JSON.stringify({ id: messageId, request: payload }) + "\n");
          });
          response.end(JSON.stringify(reply));
        } catch {
          response.statusCode = 400;
          response.end(JSON.stringify({ error: "Could not process the Voice Bridge request." }));
        }
      });
    },
  };
}
