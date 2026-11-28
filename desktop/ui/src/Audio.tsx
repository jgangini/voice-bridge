import type { AudioStatus, Devices, Languages, Settings } from "./bridge";
import { Picker } from "./controls";
import { zoomRoutesReady } from "./ZoomAudioSettings";
import playIcon from "../../assets/lucide-play.svg?no-inline";

export type AudioTab = "preview" | "zoom";
export { isCable } from "./ZoomAudioSettings";

export function Audio({ tab, demo, settings, devices, session, busy, saveLanguages, toggle, configure }: {
  tab: AudioTab;
  demo: boolean;
  settings: Settings;
  devices: Devices;
  session: AudioStatus;
  busy: boolean;
  saveLanguages: (languages: Partial<Languages>) => void;
  toggle: () => void;
  configure: () => void;
}) {
  const preview = tab === "preview";
  const previewDescription = demo
    ? "This browser demo is silent. Open the desktop app to hear your translated voice."
    : "Hear your translated voice in your headphones.";
  const ownSession = session.mode === tab;
  const sessionLabel = preview ? "preview" : "meeting audio";
  const actionLabel = `${ownSession ? "Stop" : "Start"} ${sessionLabel}`;
  const devicesLocked = busy || session.mode !== null;
  const { languages } = settings;
  const inputs = devices.inputs.map(({ name }) => name);
  const outputs = devices.outputs.map(({ name }) => name);
  const routesReady = preview ? inputs.includes(settings.zoom.microphone) && outputs.includes(settings.zoom.headphones)
    : zoomRoutesReady(settings, devices);

  const changeLanguage = (key: keyof Languages, value: string) => saveLanguages({ [key]: value });
  const languageFields = <>
    <Picker id={`${tab}-source-language`} label="I speak" language value={languages.native}
      disabled={busy} onChange={(value) => changeLanguage("native", value)} />
    <Picker id={`${tab}-target-language`} label="Translate my voice to" language value={languages.outgoing}
      disabled={busy} onChange={(value) => changeLanguage("outgoing", value)} />
  </>;

  return (
    <div className={`frame--${tab}`} data-ui={`${tab}-screen`}>
      <section className="primary-pane" aria-labelledby="audio-title">
        <header className="panel-header">
          <div>
            <h1 id="audio-title">{preview ? "Voice preview" : "Meeting audio"}</h1>
            <p className="muted">{preview ? previewDescription : "Set up voice and meeting audio."}</p>
          </div>
        </header>
        <div className={`fields audio-session-fields${preview ? "" : " audio-session-fields--meeting"}`}>
          {languageFields}
          {!preview && <Picker id="zoom-listening-language" label="Hear others in" language value={languages.incoming}
            disabled={busy} onChange={(incoming) => changeLanguage("incoming", incoming)} />}
          {settings.projectKey || ownSession ? (
            <button className="primary icon-button audio-session-button" data-ui={`${tab}-start-stop`}
              aria-label={actionLabel} title={actionLabel}
              disabled={busy || (!ownSession && (!routesReady || devicesLocked))} onClick={toggle}>
              {ownSession
                ? <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor" /></svg>
                : <img src={playIcon} alt="" />}
            </button>
          ) : <button className="primary" data-ui={`${tab}-open-settings`} disabled={busy}
            onClick={configure}>Set API key in Settings</button>}
        </div>
        {settings.projectKey && !routesReady && !devicesLocked &&
          <p className="muted">{preview ? "Choose a connected microphone and headphones in Settings." : "Choose your meeting audio devices and at least one translation route in Settings."}</p>}
      </section>
    </div>
  );
}
