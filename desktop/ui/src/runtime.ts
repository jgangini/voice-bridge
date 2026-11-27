import { invoke, isTauri } from "@tauri-apps/api/core";
import type { Reply, Request, Send, Settings } from "./bridge";
import { rememberPreviewPreferences } from "./previewPreferences";

const nativeSend: Send = async <R extends Request>(request: R, signal?: AbortSignal): Promise<Reply<R["action"]>> => {
  signal?.throwIfAborted();
  if (request.action === "preview_voice_sample") return invoke("preview_voice_sample");
  return invoke("voice_bridge", { request });
};

export async function frontend(location: Pick<Location, "search">): Promise<{
  send: Send; demo: boolean;
  rememberSettings?: (update: Partial<Settings>) => void;
}> {
  if (isTauri()) return { send: nativeSend, demo: false };
  if (import.meta.env.DEV && import.meta.env.MODE === "arko-ui") {
    const { demoSend } = await import("./bridge.demo");
    const query = new URLSearchParams(location.search);
    const scenario = query.get("scenario");
    const remember = !scenario;
    return { send: demoSend(scenario, remember), demo: true, rememberSettings: remember ? rememberPreviewPreferences : undefined };
  }
  throw new Error("Open this UI in the desktop app, or run the Arko UI development mode.");
}
