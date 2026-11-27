import { useCallback, useEffect, useRef, useState } from "react";
import { transcriptionHandler, type Caption } from "./transcript";

type Session = {
  issueKey: () => Promise<string>;
  signal: AbortSignal;
  language: string;
  ready: (finish: () => void) => void;
  final: (text: string) => void;
  caption: (caption?: Caption) => void;
  end: (error?: string) => void;
};

async function sonioxSpeech(session: Session) {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined" ||
      !MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
    return session.end("This browser needs a microphone and WebM/Opus recording support. Check your WebView2 installation.");
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  const stopTracks = () => stream.getTracks().forEach((track) => track.stop());
  if (session.signal.aborted) return stopTracks();
  session.signal.addEventListener("abort", stopTracks, { once: true });
  const token = await session.issueKey();
  if (!/^snx_temp_[A-Za-z0-9._~-]{1,2039}$/.test(token)) throw new Error("Could not obtain a temporary transcription key.");
  if (!session.signal.aborted) streamToSoniox(session, stream, token, stopTracks);
}

function streamToSoniox(session: Session, stream: MediaStream, token: string, stopTracks: () => void) {
  const recorder = new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus" });
  const socket = new WebSocket("wss://stt-rt.soniox.com/transcribe-websocket", ["soniox-api-key", token]);
  let deadline = setTimeout(() => session.end("Could not connect to Soniox. Check your network and retry."), 15_000);
  session.signal.addEventListener("abort", () => {
    clearTimeout(deadline);
    if (recorder.state !== "inactive") recorder.stop();
    socket.close();
  }, { once: true });
  recorder.ondataavailable = ({ data }) => {
    if (session.signal.aborted || socket.readyState !== WebSocket.OPEN || !data.size) return;
    if (socket.bufferedAmount > 1024 * 1024) return session.end("The connection is too slow for live dictation.");
    socket.send(data);
  };
  recorder.onerror = () => session.end("Microphone recording failed. Check the selected input device.");
  for (const track of stream.getAudioTracks()) {
    track.onended = () => session.end("The microphone was disconnected. Check your input device.");
  }
  socket.onopen = () => {
    clearTimeout(deadline);
    if (session.signal.aborted) return;
    try {
      socket.send(JSON.stringify({
        model: "stt-rt-v6", audio_format: "auto", language_hints: [session.language.split("-")[0]],
        enable_endpoint_detection: true, max_endpoint_delay_ms: 1000,
      }));
      recorder.start(100);
      session.ready(() => {
        recorder.onstop = () => {
          if (!session.signal.aborted && socket.readyState === WebSocket.OPEN) socket.send("");
        };
        recorder.stop();
        session.signal.removeEventListener("abort", stopTracks);
        stopTracks();
        deadline = setTimeout(() => session.end("Soniox did not confirm the final transcript in time."), 15_000);
      });
    } catch { session.end("Could not start dictation. Check your microphone."); }
  };
  socket.onerror = () => session.end("Could not connect to Soniox. Check your network and start listening again.");
  socket.onclose = () => session.end("Soniox disconnected. Start listening again to reconnect.");
  socket.onmessage = transcriptionHandler(session);
}

export function useSpeech(issueKey: () => Promise<string>, onFinal: (text: string) => void, language: string, onCaption?: Session["caption"]) {
  const callback = useRef(onFinal);
  const captionCallback = useRef(onCaption);
  const active = useRef<AbortController | null>(null);
  const finishRecording = useRef<(() => void) | null>(null);
  const [state, setState] = useState<"idle" | "starting" | "listening" | "finishing">("idle");
  const [error, setError] = useState("");
  useEffect(() => {
    callback.current = onFinal;
    captionCallback.current = onCaption;
  }, [onFinal, onCaption]);
  const cancel = useCallback(() => {
    finishRecording.current = null;
    active.current?.abort();
    active.current = null;
    setState("idle");
    captionCallback.current?.();
  }, []);
  const stop = useCallback(() => {
    if (!finishRecording.current) return cancel();
    const finish = finishRecording.current;
    finishRecording.current = null;
    setState("finishing");
    finish();
  }, [cancel]);
  useEffect(() => () => { finishRecording.current = null; active.current?.abort(); active.current = null; }, []);
  const start = useCallback(() => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setError("");
    setState("starting");
    const session: Session = {
      signal: controller.signal, language, issueKey,
      ready: (finish) => {
        finishRecording.current = finish;
        setState("listening");
      },
      final: (text) => { if (!controller.signal.aborted && text) callback.current(text); },
      caption: (caption) => { if (!controller.signal.aborted) captionCallback.current?.(caption); },
      end: (message) => {
        if (controller.signal.aborted) return;
        cancel();
        if (message) setError(message);
      },
    };
    async function run() {
      try {
        await sonioxSpeech(session);
      } catch (failure) {
        if (typeof failure === "string") return session.end(failure);
        if (failure instanceof DOMException && failure.name === "NotAllowedError") {
          return session.end("Allow microphone access in the app and Windows privacy settings, then start listening again.");
        }
        session.end(failure instanceof Error ? failure.message : "Could not start dictation. Check your microphone and the project API key in Settings.");
      }
    }
    void run();
  }, [language, issueKey, cancel]);
  return { listening: state === "listening", starting: state === "starting", finishing: state === "finishing", start, stop, error };
}
