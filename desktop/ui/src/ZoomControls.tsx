import { useEffect, useEffectEvent, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Languages } from "./bridge";
import { Picker } from "./controls";
import microphoneIcon from "../../assets/lucide-mic.svg?no-inline";

type LanguageField = "native" | "outgoing";
type DesktopZoomState = { languages: Languages; live: boolean; canStart: boolean };

export function useDemoZoomShortcut(enabled: boolean, toggle: () => void) {
  const onTap = useEffectEvent(toggle);
  useEffect(() => {
    if (!enabled) return;
    let armed = false;
    let leftControl = false;
    const down = (event: KeyboardEvent) => {
      if (event.code === "ControlRight") {
        if (!event.repeat) armed = !leftControl && !event.altKey && !event.metaKey && !event.shiftKey;
      } else {
        if (event.code === "ControlLeft") leftControl = true;
        armed = false;
      }
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === "ControlLeft") leftControl = false;
      if (event.code === "ControlRight" && armed) {
        armed = false;
        onTap();
      }
    };
    const reset = () => { armed = false; leftControl = false; };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", reset);
    };
  }, [enabled]);
}

export function ZoomControls({ toggle, languages, changeLanguage, busy = false, floating = false, live, canStart }: {
  toggle: () => void | Promise<unknown>;
  languages?: Pick<Languages, LanguageField>;
  changeLanguage: (key: LanguageField, value: string) => void | Promise<unknown>;
  busy?: boolean;
  floating?: boolean;
  live: boolean;
  canStart: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [folded, setFolded] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [focusHeld, setFocusHeld] = useState(false);
  const controls = useRef<HTMLElement>(null);

  useEffect(() => {
    const releaseFocus = () => setFocusHeld(false);
    window.addEventListener("blur", releaseFocus);
    return () => window.removeEventListener("blur", releaseFocus);
  }, []);

  useEffect(() => {
    const dismiss = () => {
      setHovered(false);
      setFocusHeld(false);
      setFolded(true);
    };
    if (floating) {
      const subscription = listen("meeting-controls-dismiss", dismiss).catch(() => undefined);
      return () => { void subscription.then(stop => stop?.()); };
    }
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !controls.current?.contains(event.target)) dismiss();
    };
    window.addEventListener("pointerdown", onPointer, true);
    return () => window.removeEventListener("pointerdown", onPointer, true);
  }, [floating]);

  useEffect(() => {
    if (folded || hovered || focusHeld || pending) return;
    const timer = window.setTimeout(() => setFolded(true), 3000);
    return () => window.clearTimeout(timer);
  }, [folded, hovered, focusHeld, pending]);

  useEffect(() => {
    if (!floating) return;
    const delay = folded && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 150 : 0;
    const timer = window.setTimeout(() => {
      void invoke("zoom_control", { request: { action: "set_folded", folded } }).catch(() => {});
    }, delay);
    return () => window.clearTimeout(timer);
  }, [floating, folded]);

  async function act(action: () => void | Promise<unknown>) {
    setPending(true);
    setError("");
    try { await action(); }
    catch (failure) {
      setError(typeof failure === "string" ? failure : failure instanceof Error ? failure.message : "The audio action failed.");
    }
    finally { setPending(false); }
  }

  const locked = busy || pending;
  return <section ref={controls} className={`zoom-controls zoom-controls--${floating ? "window" : "browser"}`}
    aria-label="Meeting audio controls" data-live={live || undefined} data-folded={folded || undefined}
    onPointerEnter={(event) => {
      if (event.pointerType === "touch") return;
      setHovered(true);
      setFolded(false);
    }}
    onPointerLeave={() => setHovered(false)}
    onFocusCapture={(event) => {
      const keepOpen = event.target.matches("select, :focus-visible");
      setFocusHeld(keepOpen);
      if (keepOpen) setFolded(false);
    }}
    onBlurCapture={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setFocusHeld(false);
    }}>
    <button type="button" className="zoom-controls-handle" aria-label="Show meeting audio controls"
      aria-expanded={!folded} aria-controls="zoom-controls-panel"
      onFocus={() => setFolded(false)} onClick={() => setFolded(false)} />
    <div className="zoom-controls-panel" id="zoom-controls-panel">
    {error ? <span className="zoom-controls-status" role="alert" title={error} aria-label={error}>
        {error.includes("already in use") ? "Device busy" : "Try again"}
      </span>
      : <span className="zoom-controls-status" role="status">
        <span aria-hidden="true" className={`status-dot${live ? " status-dot--active" : ""}`} />
        {live ? "Live" : canStart ? "Ready" : "Not ready"}
      </span>}
    <Picker id="zoom-bar-source" label="Your language" language value={languages?.native ?? ""}
      disabled={locked || !languages} onChange={(value) => void act(() => changeLanguage("native", value))} />
    <Picker id="zoom-bar-target" label="Translate to" language value={languages?.outgoing ?? ""}
      disabled={locked || !languages} onChange={(value) => void act(() => changeLanguage("outgoing", value))} />
    <button type="button" className={live ? "zoom-controls-action" : "zoom-controls-action primary"}
      aria-label={live ? "Stop meeting audio from the control bar" : "Start meeting audio from the control bar"}
      disabled={locked || (!live && !canStart)} onClick={() => void act(toggle)}>
      {live ? <span className="stop-icon" aria-hidden="true" /> : <img src={microphoneIcon} alt="" />}
      {live ? "Stop" : "Start"}
    </button>
    </div>
  </section>;
}

export function DesktopZoomControls() {
  const [state, setState] = useState<DesktopZoomState>();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (saving) return;
    let current = true;
    let timer: number;
    async function refresh() {
      try {
        const next = await invoke<DesktopZoomState>("zoom_control", { request: { action: "state" } });
        if (current) setState(next);
      } finally {
        if (current) timer = window.setTimeout(() => void refresh().catch(() => {}), 750);
      }
    }
    void refresh().catch(() => {});
    return () => { current = false; window.clearTimeout(timer); };
  }, [saving]);

  async function changeLanguage(key: LanguageField, language: string) {
    setSaving(true);
    try {
      const action = key === "native" ? "set_spoken_language" : "set_outgoing_language";
      const languages = await invoke<Languages>("zoom_control", { request: { action, language } });
      setState((current) => current && { ...current, languages });
    } finally { setSaving(false); }
  }

  return <ZoomControls floating live={state?.live ?? false} canStart={state?.canStart ?? false}
    busy={saving} languages={state?.languages} changeLanguage={changeLanguage}
    toggle={async () => {
      setSaving(true);
      try {
        const next = await invoke<DesktopZoomState>("zoom_control", { request: { action: state?.live ? "stop" : "start" } });
        setState(next);
      } finally { setSaving(false); }
    }} />;
}
