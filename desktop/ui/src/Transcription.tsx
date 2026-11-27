import { useCallback, useState } from "react";
import type { Send } from "./bridge";
import { useSpeech } from "./speech";
import type { Caption } from "./transcript";

export function Transcription({ send, language, configured, disabled, demo }: {
  send: Send; language: string; configured: boolean; disabled: boolean; demo: boolean;
}) {
  const [phrases, setPhrases] = useState<string[]>([]);
  const [caption, setCaption] = useState<Caption>();
  const issueKey = useCallback(() => send({ action: "speech_key" }), [send]);
  const { listening, starting, finishing, start, stop, error } = useSpeech(issueKey,
    phrase => setPhrases(current => [...current, phrase]), language, setCaption);
  const active = starting || listening;
  return <section className="primary-pane" aria-labelledby="transcription-title">
    <header className="panel-header"><div>
      <h1 id="transcription-title">Live transcription</h1>
      <p className="muted">{demo ? "Open the desktop app to transcribe real audio." :
        !configured ? "Add a Soniox project key in Settings." :
        disabled ? "Stop the current audio session before starting transcription." :
        "Transcribe your default microphone. Leaving this tab stops dictation and clears the text."}</p>
    </div></header>
    <div className="actions">
      <button className="primary" onClick={active ? stop : start} disabled={finishing || (!active && (demo || disabled || !configured))}>
        {finishing ? "Finishing…" : active ? "Stop transcription" : "Start transcription"}
      </button>
      <span role="status">{starting ? "Connecting…" : listening ? "Listening…" : ""}</span>
    </div>
    {error && <p role="alert" className="error">{error}</p>}
    <div className="transcript" role="log" aria-label="Transcript">
      {phrases.map((phrase, index) => <p key={index}>{phrase}</p>)}
    </div>
    {caption && !caption.final && <p className="muted">{caption.text}</p>}
  </section>;
}
