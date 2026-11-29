import type { Devices, Settings } from "./bridge";
import { namedOptions, Picker, RefreshButton } from "./controls";

const cableEndpoint = (name: string) => /^(CABLE(?:-[A-D])?|Hi-Fi Cable) (Input|Output|In|Out)(?=\s|$)/i.exec(name);
export const isCable = (name: string) => cableEndpoint(name) !== null;
const circuit = (name: string) => cableEndpoint(name)?.[1].toUpperCase();
const DIRECT_MIC = "direct";

function zoomCables(devices: Devices) {
  return devices.outputs.flatMap(({ name: playback }) => {
    if (cableEndpoint(playback)?.[2].toLowerCase() !== "input") return [];
    const inputs = devices.inputs.filter(({ name }) => circuit(name) === circuit(playback));
    return inputs.length === 1 ? [{ playback, recording: inputs[0].name }] : [];
  });
}

export function defaultOutgoingCable(devices: Devices) {
  const cables = zoomCables(devices);
  return (cables.find(({ playback }) => circuit(playback) === "CABLE") ?? cables[0])?.playback ?? "";
}

const physicalDevices = (devices: Devices["inputs"]) => devices.map(({ name }) => name).filter((name) => !isCable(name));

export function zoomRoutesReady({ zoom }: Settings, devices: Devices) {
  const cables = zoomCables(devices).map(({ playback }) => playback);
  const incomingReady = cables.includes(zoom.incoming);
  if (!physicalDevices(devices.outputs).includes(zoom.headphones)) return false;
  if (zoom.outgoing === DIRECT_MIC) return incomingReady;
  return physicalDevices(devices.inputs).includes(zoom.microphone) && cables.includes(zoom.outgoing) &&
    (!zoom.incoming || (incomingReady && circuit(zoom.incoming) !== circuit(zoom.outgoing)));
}

export function ZoomAudioSettings({ settings, devices, change, busy, audioInUse, refresh }: {
  settings: Settings; devices: Devices; change: (update: Partial<Settings>) => void;
  busy: boolean; audioInUse: boolean; refresh: () => void;
}) {
  const { zoom } = settings;
  const locked = busy || audioInUse;
  const cables = zoomCables(devices);
  const selectedIncoming = cables.find(({ playback }) => playback === zoom.incoming);
  return <section className="settings-group" aria-label="Audio devices and meeting routes">
    <div className="fields fields--two meeting-device-fields">
      <Picker id="zoom-microphone" label="Microphone" options={namedOptions(physicalDevices(devices.inputs))} value={zoom.microphone}
        disabled={locked} onChange={(microphone) => change({ zoom: { ...zoom, microphone } })} />
      <div className="field-action">
        <Picker id="zoom-headphones" label="Headphones" options={namedOptions(physicalDevices(devices.outputs))} value={zoom.headphones}
          disabled={locked} onChange={(headphones) => change({ zoom: { ...zoom, headphones } })} />
        <RefreshButton id="zoom-refresh-devices" label="Refresh devices" disabled={locked} onClick={refresh} />
      </div>
      <Picker id="zoom-voice-route" label="Send my voice via"
        options={[[DIRECT_MIC, "Meeting app microphone"], ...namedOptions(cables.map(({ playback }) => playback))]} value={zoom.outgoing}
        disabled={locked} onChange={(outgoing) => change({ zoom: {
          ...zoom, outgoing, incoming: circuit(zoom.incoming) === circuit(outgoing) ? "" : zoom.incoming,
        } })} />
      <Picker id="zoom-meeting-audio" label="Receive meeting audio via" value={zoom.incoming}
        options={[["", "Original audio"], ...cables.map(({ playback, recording }) => [playback, recording] as const)]}
        disabled={locked} onChange={(incoming) => change({ zoom: {
          ...zoom, incoming, outgoing: incoming && circuit(incoming) === circuit(zoom.outgoing) ? DIRECT_MIC : zoom.outgoing,
        } })} />
      {selectedIncoming && <p className="muted">In your meeting app, use {selectedIncoming.playback.split(" (VB-Audio")[0]} as speaker
        {zoom.outgoing === DIRECT_MIC ? " and select your physical mic." : "."}</p>}
    </div>
  </section>;
}
