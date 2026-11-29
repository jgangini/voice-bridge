import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { languageOptions, type Send, type TranscriptEntry, type TranscriptSummary } from "./bridge";
import transcriptIcon from "../../assets/lucide-file-text.svg?no-inline";

export function DocumentsMenu({ trigger, showHistory }: { trigger: RefObject<HTMLElement | null>; showHistory: () => void }) {
  const menu = useRef<HTMLDetailsElement>(null);
  return <details className="documents-menu" ref={menu} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
  }} onKeyDown={event => {
    if (event.key === "Escape" && event.currentTarget.open) {
      event.preventDefault();
      event.currentTarget.open = false;
      trigger.current?.focus();
    }
  }}>
    <summary ref={trigger}><img src={transcriptIcon} alt="" />Documents</summary>
    <div className="documents-dropdown">
      <button type="button" aria-haspopup="dialog" onClick={() => {
        if (menu.current) menu.current.open = false;
        showHistory();
      }}>History</button>
    </div>
  </details>;
}

const eventLabels: Record<TranscriptEntry["kind"], string> = {
  original: "Original",
  translation: "Translation sent to synthesis",
  synthesis_complete: "Synthesis complete",
};

function localTimestamp(ms: number) {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, "0");
  const day = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join("-");
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join(":");
  return `${day} ${time}`;
}

function readError(error: unknown) {
  return error instanceof Error ? error.message : typeof error === "string" ? error : "Could not load transcripts.";
}

function transcriptBlocks(entries: TranscriptEntry[]) {
  const blocks = new Map<number, TranscriptEntry[]>();
  for (const entry of entries) {
    const block = blocks.get(entry.segment_id);
    if (block) block.push(entry);
    else blocks.set(entry.segment_id, [entry]);
  }
  return Array.from(blocks);
}

function TranscriptRow({ entry, voiceNumber }: { entry: TranscriptEntry; voiceNumber?: number }) {
  const speaker = entry.direction === "outgoing" ? "You" : voiceNumber ? `Voice ${voiceNumber}` : "Meeting audio";
  const language = languageOptions.find(([code]) => code === entry.language)?.[1] ?? entry.language;
  return <div className="transcript-row" data-kind={entry.kind}>
    <div className="transcript-entry-meta">
      <time dateTime={new Date(entry.at_ms).toISOString()}>{localTimestamp(entry.at_ms)}</time>
      {entry.language && <abbr className="transcript-tag transcript-language" title={language}>{entry.language.toUpperCase()}</abbr>}
      <strong className="transcript-tag">{speaker}</strong>
    </div>
    {entry.text
      ? <p className="transcript-speech" title={eventLabels[entry.kind]}>{entry.text}</p>
      : <span className="transcript-event" title={entry.voice}>{eventLabels[entry.kind]}</span>}
  </div>;
}

function TranscriptLog({ send, id }: { send: Send; id: string }) {
  const [entries, setEntries] = useState<TranscriptEntry[]>();
  const [error, setError] = useState("");

  useEffect(() => {
    const request = new AbortController();
    void send({ action: "read_transcript", id }, request.signal).then(items => {
      if (!request.signal.aborted) setEntries(items.filter(entry => entry.kind !== "synthesis_complete"));
    }).catch(failure => {
      if (!request.signal.aborted) setError(readError(failure));
    });
    return () => request.abort();
  }, [send, id]);

  if (error) return <p className="error" role="alert">{error}</p>;
  if (!entries) return <p className="muted" role="status">Loading transcript…</p>;
  if (!entries.length) return <p className="muted">This transcript has no entries yet.</p>;

  const voices = new Map<string, number>();
  for (const { direction, speaker } of entries) {
    if (direction === "incoming" && speaker && !voices.has(speaker)) voices.set(speaker, voices.size + 1);
  }

  return <ol className="transcript-log" aria-label="Transcript entries">
    {transcriptBlocks(entries).map(([segmentId, block]) => <li key={segmentId} className="transcript-entry">
      {block.map(entry => <TranscriptRow key={entry.seq} entry={entry}
        voiceNumber={entry.speaker ? voices.get(entry.speaker) : undefined} />)}
    </li>)}
  </ol>;
}

export function TranscriptHistory({ send, available, demo, close, standalone = false }: {
  send: Send; available?: boolean; demo: boolean; close: () => void | Promise<void>; standalone?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const [list, setList] = useState<TranscriptSummary[]>();
  const [selected, setSelected] = useState<TranscriptSummary>();
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<{ id: string; message: string }>();
  const [closeError, setCloseError] = useState("");

  useLayoutEffect(() => {
    const surface = dialog.current;
    surface?.showModal();
    heading.current?.focus();
    return () => { if (surface?.open) surface.close(); };
  }, []);

  useEffect(() => {
    if (available === false) return;
    const request = new AbortController();
    void send({ action: "list_transcripts" }, request.signal).then(items => {
      if (request.signal.aborted) return;
      setList(items);
    }).catch(failure => {
      if (!request.signal.aborted) setError(readError(failure));
    });
    return () => request.abort();
  }, [send, available, revision]);

  useLayoutEffect(() => {
    if (selected) back.current?.focus();
  }, [selected]);

  function refresh() {
    setList(undefined);
    setError("");
    setRevision(current => current + 1);
  }

  function dismiss() {
    dialog.current?.close();
    void Promise.resolve(close()).catch(reason => setCloseError(readError(reason)));
  }

  async function download(id: string) {
    setDownloading(true);
    setDownloadError(undefined);
    try {
      const content = await send({ action: "download_transcript", id });
      const url = URL.createObjectURL(new Blob([content], { type: "application/jsonl" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `${id}.jsonl`;
      link.click();
      window.setTimeout(URL.revokeObjectURL.bind(URL, url), 1000);
    } catch (failure) {
      setDownloadError({ id, message: readError(failure) });
    } finally {
      setDownloading(false);
    }
  }

  const content = <>
    <header className="settings-dialog-header" data-tauri-drag-region={standalone ? "" : undefined}>
      {selected && <div className="transcript-header-actions">
        <button ref={back} type="button" className="chrome-button" aria-label="Back to history" title="Back to history"
          onClick={() => { setSelected(undefined); heading.current?.focus(); }}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m12 19-7-7 7-7M19 12H5" />
          </svg>
        </button>
        <button type="button" className="chrome-button" aria-label="Download transcript" title="Download transcript (.jsonl)"
          disabled={downloading} onClick={() => void download(selected.id)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 15V3M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4m4-5 5 5 5-5" />
          </svg>
        </button>
      </div>}
      <h2 ref={heading} id="transcripts-title" tabIndex={-1}
        data-tauri-drag-region={standalone ? "" : undefined}>{selected ? "Transcript" : "History"}</h2>
      <button type="button" className="chrome-button" aria-label="Close transcript history" onClick={dismiss}>
        <span className="close-mark" aria-hidden="true" />
      </button>
    </header>
    {closeError && <p className="error settings-dialog-error" role="alert">{closeError}</p>}
    {selected ?
      <div className="settings-dialog-body transcript-body" key={selected.id}>
        {downloadError?.id === selected.id && <p className="error" role="alert">{downloadError.message}</p>}
        <TranscriptLog send={send} id={selected.id} />
      </div>
    :
      <div className="settings-dialog-body transcript-body">
        {available === false ? <p className="muted">Transcript history requires the local Windows engine.</p>
          : error ? <><p className="error" role="alert">{error}</p><button type="button" onClick={refresh}>Retry</button></>
          : !list ? <p className="muted" role="status">Loading transcripts…</p>
          : !list.length ? <p className="muted">
            {demo ? "The browser demo has no saved transcripts." : "Saved transcripts appear here after your meetings."}
          </p>
          : <ul className="transcript-list" aria-label="Saved meetings">
            {list.map(item => <li key={item.id}>
              <button type="button" onClick={() => setSelected(item)}>
                <img src={transcriptIcon} alt="" />
                <time dateTime={new Date(item.modified_ms).toISOString()}>{localTimestamp(item.modified_ms)}</time>
                <span className="transcript-chevron" aria-hidden="true" />
              </button>
            </li>)}
          </ul>}
      </div>
    }
  </>;
  if (standalone) return <main className="settings-window" aria-labelledby="transcripts-title" onKeyDown={event => {
    if (event.key === "Escape") {
      event.preventDefault();
      dismiss();
    }
  }}>{content}</main>;
  return <dialog ref={dialog} className="settings-dialog transcript-history" aria-labelledby="transcripts-title"
    onCancel={event => { event.preventDefault(); dismiss(); }}>{content}</dialog>;
}
