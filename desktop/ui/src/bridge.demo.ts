import { defaults, type AudioStatus, type Balance, type Languages, type Reply, type Request, type Voice } from "./bridge";
import { readPreviewPreferences } from "./previewPreferences";

const headset = "Razer Barracuda Pro 2.4";
const cable = "CABLE Input (VB-Audio Virtual Cable)";
const meetingCable = "CABLE-A Input (VB-Audio Virtual Cable)";
const balance: Balance = { available: 19.92, used: .08, invoiced: false, exhausted: false };

function sampleTone(): ArrayBuffer {
  const rate = 8000;
  const frames = rate / 2;
  const bytes = new ArrayBuffer(44 + frames * 2);
  const view = new DataView(bytes);
  const header = new Uint8Array(bytes);
  const text = new TextEncoder();
  header.set(text.encode("RIFF"), 0);
  view.setUint32(4, bytes.byteLength - 8, true);
  header.set(text.encode("WAVEfmt "), 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  header.set(text.encode("data"), 36);
  view.setUint32(40, frames * 2, true);
  for (let i = 0; i < frames; i++) {
    const envelope = Math.min(1, i / 160, (frames - i) / 160);
    view.setInt16(44 + 2 * i, Math.sin(2 * Math.PI * 440 * i / rate) * envelope * 1600, true);
  }
  return bytes;
}

export function demoSend(scenario: string | null = null, remember = false) {
  const empty = scenario === "empty";
  const settings = {
    ...defaults,
    projectKey: empty ? null : "snx_proj_demo••••",
    balanceKey: !empty,
    outgoingVoice: empty ? null : "sample",
    preview: { input: headset, output: headset },
    zoom: { microphone: headset, headphones: headset, outgoing: cable, incoming: "" },
    ...(remember ? readPreviewPreferences() : {}),
  };
  let voices: Voice[] = empty ? [] : [{ id: "sample", name: "Joe G", status: "ready" }];
  let status: AudioStatus = { mode: null, message: "Audio stopped" };
  let failNextCatalog = scenario === "error";
  let audio: string | null = null;
  let lastZoomTranslation: string | undefined;

  function saveLanguages(update: Partial<Languages>) {
    const current = settings.languages;
    const next = { ...current, ...update };
    if (update.outgoing !== undefined) {
      if (next.outgoing !== next.native) lastZoomTranslation = next.outgoing;
    } else if (update.native !== undefined && lastZoomTranslation && current.outgoing === current.native) {
      next.outgoing = next.native;
    }
    return settings.languages = next;
  }

  function toggleZoomLanguage() {
    const { native, outgoing } = settings.languages;
    if (status.mode === "preview") return settings.languages;
    if (native !== outgoing) {
      lastZoomTranslation = outgoing;
      return settings.languages = { ...settings.languages, outgoing: native };
    }
    return lastZoomTranslation
      ? settings.languages = { ...settings.languages, outgoing: lastZoomTranslation }
      : settings.languages;
  }

  function apply(request: Request): Reply {
    switch (request.action) {
      case "settings": return structuredClone(settings);
      case "devices": return {
        inputs: [headset, "USB microphone", "CABLE Output", "CABLE-A Output"].map((name) => ({ name })),
        outputs: [headset, "USB headphones", cable, meetingCable].map((name) => ({ name })),
      };
      case "voices":
        if (failNextCatalog) {
          failNextCatalog = false;
          throw new Error("Voice list unavailable. Refresh voices to try again.");
        }
        return [...voices];
      case "balance": return balance;
      case "save_project_key":
        if (!request.value.startsWith("snx_proj_")) throw new Error("Enter a Soniox project API key.");
        return settings.projectKey = "snx_proj_demo••••";
      case "remove_project_key": return settings.projectKey = null;
      case "save_balance_key":
        if (!request.value.startsWith("snx_org_")) throw new Error("Enter an organization API key with Balance permission.");
        settings.balanceKey = true;
        return balance;
      case "save_voice": settings.outgoingVoice = request.id; return null;
      case "save_languages": return saveLanguages(request.languages);
      case "toggle_zoom_language": return toggleZoomLanguage();
      case "start_preview":
        settings.preview = request.selection;
        return status = { mode: "preview", message: "Preview simulation running without audio" };
      case "start_zoom":
        settings.zoom = request.setup;
        return status = { mode: "zoom", message: "Meeting audio running" };
      case "stop_audio": return status = { mode: null, message: "Audio stopped" };
      case "audio_status": return { ...status, languages: { ...settings.languages } };
      case "configure_zoom_controls": return null;
      case "list_transcripts":
      case "read_transcript": return [];
      case "download_transcript": throw new Error("The browser demo has no saved transcripts.");
      case "choose_audio": return audio = "studio-sample.wav";
      case "start_recording": return null;
      case "finish_recording": return audio = "Voice sample recorded";
      case "preview_voice_sample":
        if (audio !== "Voice sample recorded") throw new Error("Record a voice sample before playing it.");
        return sampleTone();
      case "cancel_recording": return null;
      case "clone_voice": {
        if (!audio) throw new Error("Choose or record a sample first.");
        if (voices.some((voice) => voice.name.toLowerCase() === request.name.toLowerCase())) {
          throw new Error("Choose a unique name for this voice.");
        }
        const voice = { id: crypto.randomUUID(), name: request.name, status: "ready" };
        voices = [...voices, voice];
        audio = null;
        return voice;
      }
    }
  }

  return async <R extends Request>(request: R): Promise<Reply<R["action"]>> => {
    return apply(request) as Reply<R["action"]>;
  };
}
