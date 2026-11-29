export const languageOptions = [
  ["en", "English"], ["fr", "French"], ["de", "German"],
  ["it", "Italian"], ["pt", "Portuguese"], ["es", "Spanish"],
] as const;
export type Languages = { native: string; outgoing: string; incoming: string };
export type Selection = { input: string; output: string };
export type ZoomSetup = { microphone: string; headphones: string; outgoing: string; incoming: string };
export type Device = { name: string; sample_rate?: number; is_default?: boolean };
export type Devices = { inputs: Device[]; outputs: Device[] };
export type Voice = { id: string; name: string; status: string };
export type Balance = { available: number; used: number; invoiced: boolean; exhausted: boolean };
export type AudioStatus = { mode: "preview" | "zoom" | null; message: string; languages?: Languages; transcript_error?: string };
export type TranscriptSummary = { id: string; modified_ms: number; bytes: number };
export type TranscriptEntry = {
  schema_version: 1;
  session_id: string;
  seq: number;
  segment_id: number;
  at_ms: number;
  timestamp_utc?: string;
  direction: "outgoing" | "incoming";
  kind: "original" | "translation" | "synthesis_complete";
  text?: string;
  speaker?: string;
  language?: string;
  voice?: string;
};
export type Settings = {
  projectKey: string | null;
  balanceKey: boolean;
  outgoingVoice: string | null;
  languages: Languages;
  preview: Selection;
  zoom: ZoomSetup;
  transcriptsAvailable?: boolean;
};

type Contract = {
  settings: [object, Settings];
  devices: [object, Devices];
  voices: [object, Voice[]];
  balance: [object, Balance];
  save_project_key: [{ value: string }, string];
  remove_project_key: [object, null];
  save_balance_key: [{ value: string }, Balance];
  save_voice: [{ id: string | null }, null];
  save_languages: [{ languages: Partial<Languages> }, Languages];
  toggle_zoom_language: [object, Languages];
  start_preview: [{ selection: Selection }, AudioStatus];
  start_zoom: [{ setup: ZoomSetup }, AudioStatus];
  configure_zoom_controls: [{ show: boolean; setup: ZoomSetup | null }, null];
  list_transcripts: [object, TranscriptSummary[]];
  read_transcript: [{ id: string }, TranscriptEntry[]];
  download_transcript: [{ id: string }, string];
  stop_audio: [object, AudioStatus];
  audio_status: [object, AudioStatus];
  choose_audio: [object, string | null];
  start_recording: [{ input: string | null }, null];
  finish_recording: [object, string];
  preview_voice_sample: [object, ArrayBuffer];
  cancel_recording: [object, null];
  clone_voice: [{ name: string }, Voice];
};

export type Action = keyof Contract;
export type Request<K extends Action = Action> = {
  [Name in K]: { action: Name } & Contract[Name][0];
}[K];
export type Reply<K extends Action = Action> = Contract[K][1];
export type Send = <R extends Request>(request: R, signal?: AbortSignal) => Promise<Reply<R["action"]>>;

export const defaults: Settings = {
  projectKey: null, balanceKey: false, outgoingVoice: null,
  languages: { native: "es", outgoing: "en", incoming: "es" },
  preview: { input: "", output: "" },
  zoom: { microphone: "", headphones: "", outgoing: "", incoming: "" },
};
