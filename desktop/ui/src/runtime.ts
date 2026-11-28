import { invoke, isTauri } from "@tauri-apps/api/core";
import type { Reply, Request, Send, Settings } from "./bridge";
import { rememberPreviewPreferences } from "./previewPreferences";

const nativeSend: Send = async <R extends Request>(request: R, signal?: AbortSignal): Promise<Reply<R["action"]>> => {
  signal?.throwIfAborted();
  if (request.action === "preview_voice_sample") return invoke("preview_voice_sample");
  return invoke("voice_bridge", { request });
};

function browserRequest(request: Request, signal?: AbortSignal, keepalive = false) {
  return fetch("/__voice_bridge", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify(request),
    signal,
    keepalive,
  });
}

let browserOwnsAudio = false;
let browserOwnsRecording = false;
const browserSend: Send = async <R extends Request>(request: R, signal?: AbortSignal): Promise<Reply<R["action"]>> => {
  const startsAudio = request.action === "start_preview" || request.action === "start_zoom";
  const startsRecording = request.action === "start_recording";
  if (startsAudio) browserOwnsAudio = true;
  if (startsRecording) browserOwnsRecording = true;
  try {
    const response = await browserRequest(request, signal);
    const reply = await response.json();
    if (!response.ok || typeof reply.error === "string") throw new Error(reply.error || "Voice Bridge is unavailable.");
    if (request.action === "stop_audio" || (request.action === "audio_status" && reply.value?.mode === null)) browserOwnsAudio = false;
    if (request.action === "finish_recording" || request.action === "cancel_recording") browserOwnsRecording = false;
    return request.action === "preview_voice_sample"
      ? Uint8Array.from(reply.value).buffer as Reply<R["action"]>
      : reply.value;
  } catch (error) {
    if (startsAudio) browserOwnsAudio = false;
    if (startsRecording) browserOwnsRecording = false;
    throw error;
  }
};

export async function frontend(location: Pick<Location, "search">): Promise<{
  send: Send; demo: boolean;
  rememberSettings?: (update: Partial<Settings>) => void;
}> {
  if (isTauri()) return { send: nativeSend, demo: false };
  if (import.meta.env.DEV && import.meta.env.MODE === "arko-live") {
    window.addEventListener("pagehide", event => {
      if (event.persisted) return;
      if (browserOwnsAudio) void browserRequest({ action: "stop_audio" }, undefined, true).catch(() => {});
      if (browserOwnsRecording) void browserRequest({ action: "cancel_recording" }, undefined, true).catch(() => {});
    });
    return { send: browserSend, demo: false };
  }
  if (import.meta.env.DEV && import.meta.env.MODE === "arko-ui") {
    const { demoSend } = await import("./bridge.demo");
    const query = new URLSearchParams(location.search);
    const scenario = query.get("scenario");
    const remember = !scenario;
    return { send: demoSend(scenario, remember), demo: true, rememberSettings: remember ? rememberPreviewPreferences : undefined };
  }
  throw new Error("Open this UI in the desktop app, or run the Arko UI development mode.");
}
