import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type MouseEvent } from "react";
import { Audio, isCable, type AudioTab } from "./Audio";
import { defaults, type AudioStatus, type Device, type Devices, type Languages, type Send, type Settings as SavedSettings } from "./bridge";
import { Settings } from "./Settings";
import { useDemoZoomShortcut, ZoomControls } from "./ZoomControls";
import { zoomRoutesReady } from "./ZoomAudioSettings";
import previewIcon from "../../assets/lucide-headphones.svg?no-inline";
import meetingsIcon from "../../assets/lucide-video.svg?no-inline";
import settingsIcon from "../../assets/lucide-settings.svg?no-inline";

export type Tab = AudioTab | "settings";
const navigation = {
  preview: { label: "Preview", icon: previewIcon },
  zoom: { label: "Meetings", icon: meetingsIcon },
  settings: { label: "Settings", icon: settingsIcon },
};
const tabs = Object.keys(navigation) as Tab[];
const tabHash = (tab: Tab) => tab === "zoom" ? "#meetings" : `#${tab}`;
export const tabFromHash = (hash: string) => hash === "#zoom" || hash === "#transcription" ? "zoom" :
  tabs.find((item) => hash === tabHash(item)) ?? "preview";

function useNavigation(startTab: Tab) {
  const [tab, setTab] = useState<AudioTab>(startTab === "settings" ? "preview" : startTab);
  const [settingsOpen, setSettingsOpen] = useState(startTab === "settings");
  const [settingsOpened, setSettingsOpened] = useState(startTab === "settings");
  useEffect(() => {
    const navigate = () => {
      const next = tabFromHash(location.hash);
      setSettingsOpen(next === "settings");
      if (next === "settings") setSettingsOpened(true);
      else setTab(next);
    };
    window.addEventListener("popstate", navigate);
    window.addEventListener("hashchange", navigate);
    return () => {
      window.removeEventListener("popstate", navigate);
      window.removeEventListener("hashchange", navigate);
    };
  }, []);

  function open(next: Tab, event?: MouseEvent<HTMLAnchorElement>) {
    if (event?.metaKey || event?.ctrlKey || event?.shiftKey || event?.altKey) return;
    event?.preventDefault();
    setSettingsOpen(next === "settings");
    if (next === "settings") {
      setSettingsOpened(true);
      if (location.hash !== tabHash(next)) history.replaceState(null, "", tabHash(next));
    } else {
      if (location.hash !== tabHash(next)) history.pushState(null, "", tabHash(next));
      setTab(next);
    }
  }

  function closeSettings() {
    setSettingsOpen(false);
    if (location.hash === tabHash("settings")) history.replaceState(null, "", tabHash(tab));
  }

  return { tab, settingsOpen, settingsOpened, open, closeSettings };
}

type SettingsWindow =
  | { kind: "owner"; open(setup: SavedSettings["zoom"]): Promise<void>; onClose(callback: () => void): Promise<() => void> }
  | { kind: "popup"; update(setup: SavedSettings["zoom"]): Promise<void>; close(): Promise<void> };

function useNativeSettings(window: SettingsWindow | undefined, setError: (message: string) => void, setLoading: (value: boolean) => void) {
  const [visible, setVisible] = useState(false);
  const [revision, setRevision] = useState(0);
  const pendingSetup = useRef(Promise.resolve());

  useEffect(() => {
    if (window?.kind !== "owner") return;
    let current = true;
    const unlisten = window.onClose(() => {
      if (!current) return;
      setLoading(true);
      setVisible(false);
      setRevision(value => value + 1);
    }).catch(reason => { if (current) setError(asMessage(reason)); });
    return () => { current = false; void unlisten.then(stop => stop?.()); };
  }, [window, setError, setLoading]);

  function open(setup: SavedSettings["zoom"]) {
    if (window?.kind !== "owner" || visible) return;
    setVisible(true);
    void window.open(setup).catch(reason => { setVisible(false); setError(asMessage(reason)); });
  }

  function update(setup: SavedSettings["zoom"]) {
    if (window?.kind !== "popup") return;
    pendingSetup.current = pendingSetup.current.then(() => window.update(setup))
      .catch(reason => setError(asMessage(reason)));
  }

  function close() {
    if (window?.kind !== "popup") return;
    void pendingSetup.current.then(() => window.close()).catch(reason => setError(asMessage(reason)));
  }

  return { visible, revision, open, update, close };
}

function SettingsSurface({ panel, error, standalone, open, close, recording }: {
  panel: ComponentProps<typeof Settings>; error: string; standalone: boolean;
  open: boolean; close: () => void; recording: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (standalone) {
      heading.current?.focus({ preventScroll: true });
    } else if (open && dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      heading.current?.focus({ preventScroll: true });
    } else if (!open && dialog.current?.open) {
      dialog.current.close();
    }
  }, [open, standalone]);
  const contents = <>
    <header className="settings-dialog-header" data-tauri-drag-region={standalone ? "" : undefined}>
      <h2 id="settings-title" ref={heading} tabIndex={-1}
        data-tauri-drag-region={standalone ? "" : undefined}>Settings</h2>
      <button type="button" className="chrome-button" aria-label="Close settings" title="Close settings"
        disabled={standalone && recording} onClick={close}><span className="close-mark" aria-hidden="true" /></button>
    </header>
    <div className="settings-dialog-body">
      {error && <p className="error settings-dialog-error" role="alert">{error}</p>}
      <Settings {...panel} />
    </div>
  </>;
  if (standalone) return <main className="settings-window" aria-labelledby="settings-title" onKeyDown={event => {
    if (event.key === "Escape" && !event.defaultPrevented && !(event.target as HTMLElement).closest("dialog")) {
      event.preventDefault();
      close();
    }
  }}>{contents}</main>;

  return <dialog ref={dialog} className="settings-dialog" aria-labelledby="settings-title" onCancel={event => {
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    close();
  }}>{contents}</dialog>;
}

export function App({ send, demo, startTab = "preview", rememberSettings, windowControls, nativeSettings }: {
  send: Send; demo: boolean; startTab?: Tab;
  rememberSettings?: (update: Partial<SavedSettings>) => void;
  windowControls?: { minimize(): Promise<void>; close(): Promise<void> };
  nativeSettings?: SettingsWindow;
}) {
  const { tab, settingsOpen, settingsOpened, open, closeSettings } = useNavigation(startTab);
  const standaloneSettings = nativeSettings?.kind === "popup";
  const [settings, setSettings] = useState(defaults);
  const [devices, setDevices] = useState<Devices>({ inputs: [], outputs: [] });
  const [session, setSession] = useState<AudioStatus>({ mode: null, message: "Audio stopped" });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const nativePopup = useNativeSettings(nativeSettings, setError, setLoading);
  const zoomControlsUpdate = useRef(Promise.resolve());

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await task(); }
    catch (failure) { setError(asMessage(failure)); }
    finally { setBusy(false); setStatus(""); }
  }
  const change = (update: Partial<SavedSettings>) => {
    setSettings((current) => ({ ...current, ...update }));
    rememberSettings?.(update);
    if (update.zoom) nativePopup.update(update.zoom);
  };

  function navigate(tab: Tab, event?: MouseEvent<HTMLAnchorElement>) {
    if (tab !== "settings" || nativeSettings?.kind !== "owner") {
      open(tab, event);
      return;
    }
    event?.preventDefault();
    if (!loading) nativePopup.open(settings.zoom);
  }

  const revision = nativePopup.revision;
  useEffect(() => {
    let current = true;
    const restoreSession = !demo && send({ action: "audio_status" }).then((active) => {
        if (current) setSession(active);
      }).catch((failure: unknown) => {
        if (current) setError(asMessage(failure));
      });
    const restoreSettings = send({ action: "settings" }).then(async (saved) => {
      if (!current) return;
      setSettings(saved);
      const listed = await send({ action: "devices" });
      if (!current) return;
      setDevices(listed);
      setSettings((state) => applyDevices(state, listed));
    }).catch((failure: unknown) => {
      if (current) setError(asMessage(failure));
    });
    void Promise.all([restoreSession, restoreSettings]).then(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [send, demo, revision]);

  useAudioPolling(demo, loading || busy, send, setSession, setSettings, setError);

  const zoomOpen = tab === "zoom" && !settingsOpen && !nativePopup.visible;
  const zoomLive = session.mode === "zoom";
  const zoomReady = !loading && !recording && Boolean(settings.projectKey) && zoomRoutesReady(settings, devices);
  const zoomSetup = zoomOpen && zoomReady ? settings.zoom : null;
  useEffect(() => {
    if (demo || loading || standaloneSettings) return;
    let current = true;
    zoomControlsUpdate.current = zoomControlsUpdate.current.then(async () => {
      if (!current) return;
      try { await send({ action: "configure_zoom_controls", show: zoomOpen, setup: zoomSetup }); }
      catch (failure) { if (current) setError(asMessage(failure)); }
    });
    return () => { current = false; };
  }, [demo, loading, send, standaloneSettings, zoomOpen, zoomSetup]);

  function refresh() {
    setStatus("Looking for audio devices…");
    void run(async () => {
      const listed = await send({ action: "devices" });
      setDevices(listed);
      setSettings((state) => applyDevices(state, listed));
    });
  }
  function saveLanguages(languages: Partial<Languages>) {
    return run(async () => {
      change({ languages: await send({ action: "save_languages", languages }) });
    });
  }
  function toggle(audioTab: AudioTab) {
    const stopping = session.mode === audioTab;
    setStatus(stopping ? "Stopping audio…" : audioTab === "preview" ? "Starting preview…" : "Starting meeting audio…");
    return run(async () => {
      if (stopping) setSession(await send({ action: "stop_audio" }));
      else if (audioTab === "preview") {
        const { microphone, headphones } = settings.zoom;
        setSession(await send({ action: "start_preview", selection: { input: microphone, output: headphones } }));
      }
      else setSession(await send({ action: "start_zoom", setup: settings.zoom }));
    });
  }

  const audioBusy = loading || busy || recording;
  const hideMain = demo && zoomLive;
  useDemoZoomShortcut(demo && (zoomOpen || zoomLive), () => {
    if (audioBusy || session.mode === "preview") return;
    void run(async () => {
      change({ languages: await send({ action: "toggle_zoom_language" }) });
    });
  });

  function dismissSettings() {
    if (nativeSettings?.kind === "popup") {
      if (!recording) nativePopup.close();
    } else {
      closeSettings();
    }
  }

  const settingsPanel = <SettingsSurface standalone={standaloneSettings} open={settingsOpen}
    close={dismissSettings} error={error} recording={recording}
    panel={{
      send, settings, change, visible: standaloneSettings || settingsOpen, demo,
      devices, busy: audioBusy, refresh, audioInUse: session.mode !== null || busy,
      onRecording: setRecording,
    }} />;

  if (standaloneSettings) return settingsPanel;

  return <>
    <header className="app-header" hidden={hideMain}>
      <div className="window-title" data-tauri-drag-region={windowControls ? "" : undefined}>
        Voice Bridge
      </div>
      <nav className="tab-bar" aria-label="Voice Bridge">
        {tabs.map((item) => <a key={item} href={tabHash(item)} data-ui={`tab-${item}`}
          aria-label={navigation[item].label} title={navigation[item].label}
          aria-current={tab === item ? "page" : undefined}
          aria-haspopup={item === "settings" ? "dialog" : undefined}
          onClick={(event) => navigate(item, event)}><img src={navigation[item].icon} alt="" /></a>)}
      </nav>
      {windowControls && <div className="window-actions" role="group" aria-label="Window controls">
        <button type="button" className="chrome-button" aria-label="Minimize window" title="Minimize"
          onClick={() => void windowControls.minimize().catch(reason => setError(asMessage(reason)))}>
          <span className="minimize-mark" aria-hidden="true" />
        </button>
        <button type="button" className="chrome-button window-close" aria-label="Close window" title="Close"
          onClick={() => void windowControls.close().catch(reason => setError(asMessage(reason)))}>
          <span className="close-mark" aria-hidden="true" />
        </button>
      </div>}
    </header>
    {demo && (zoomOpen || zoomLive) && <ZoomControls busy={audioBusy} live={zoomLive} canStart={zoomReady && session.mode === null}
      languages={settings.languages} changeLanguage={(key, value) => saveLanguages({ [key]: value })}
      toggle={() => toggle("zoom")} />}
    <main id="app-content" data-desktop={windowControls ? "" : undefined} hidden={hideMain}>
      <Audio tab={tab} demo={demo} settings={settings} devices={devices} session={session}
        busy={audioBusy} saveLanguages={saveLanguages}
        toggle={() => toggle(tab)} configure={() => navigate("settings")} />
    </main>
    <AppFooter session={session} error={error} recording={recording} loading={loading} status={status} hidden={hideMain} />
    {settingsOpened && settingsPanel}
  </>;
}

function useAudioPolling(demo: boolean, busy: boolean, send: Send,
  setSession: React.Dispatch<React.SetStateAction<AudioStatus>>, setSettings: React.Dispatch<React.SetStateAction<SavedSettings>>,
  setError: (message: string) => void) {
  useEffect(() => {
    if (demo || busy) return;
    let current = true;
    let polling = false;
    const timer = window.setInterval(() => {
      if (!current || polling) return;
      polling = true;
      void send({ action: "audio_status" }).then((next) => {
        if (!current) return;
        if (next.message) setSession((current) => current.mode === next.mode && current.message === next.message ? current : next);
        const languages = next.languages;
        if (languages) setSettings((settings) =>
          settings.languages.native === languages.native && settings.languages.outgoing === languages.outgoing &&
          settings.languages.incoming === languages.incoming ? settings : { ...settings, languages });
      }).catch((failure: unknown) => {
        if (current) setError(asMessage(failure));
      }).finally(() => { polling = false; });
    }, 750);
    return () => { current = false; window.clearInterval(timer); };
  }, [send, demo, busy, setSession, setSettings, setError]);
}

function AppFooter({ session, error, recording, loading, status, hidden }: {
  session: AudioStatus; error: string; recording: boolean; loading: boolean; status: string; hidden: boolean;
}) {
  const message = recording ? "Recording a voice sample" : loading ? "Loading audio settings…" : status || session.message;
  return <footer className="status-bar" hidden={hidden}>
    <span className={`status-item${error ? " status-bar--error" : ""}`} data-ui="audio-status" role={error ? "alert" : "status"}>
      <span className={`status-dot${session.mode || recording ? " status-dot--active" : ""}`} aria-hidden="true" />
      {error || message}
    </span>
    <p className="status-credit">Made with <span className="status-credit-heart" role="img" aria-label="love">♥</span> at{" "}
      <a href="https://cloudtechnext.net/" target="_blank" rel="noreferrer">AI Cloud Tech Next</a>
      {" · "}Developed by <a href="https://github.com/jgangini" target="_blank" rel="noreferrer">Joel Gangini</a></p>
  </footer>;
}

function asMessage(error: unknown) {
  return error instanceof Error ? error.message : typeof error === "string" ? error : "The operation failed. Try again.";
}

function defaultDevice(devices: Device[], value: string) {
  if (value) return value;
  const eligible = devices.filter(({ name }) => !isCable(name));
  return eligible.find((device) => device.is_default)?.name ?? eligible[0]?.name ?? "";
}

function applyDevices(settings: SavedSettings, devices: Devices): SavedSettings {
  const { preview, zoom } = settings;
  return {
    ...settings,
    zoom: {
      ...zoom,
      microphone: defaultDevice(devices.inputs, zoom.microphone || (isCable(preview.input) ? "" : preview.input)),
      headphones: defaultDevice(devices.outputs, zoom.headphones || (isCable(preview.output) ? "" : preview.output)),
      outgoing: zoom.outgoing || devices.outputs.find(({ name }) => isCable(name) && name.split(" ")[1] === "Input")?.name || "",
    },
  };
}
