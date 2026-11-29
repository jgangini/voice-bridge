import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { App, tabFromHash } from "./App";
import { TranscriptHistory } from "./Transcripts";
import { demoSend } from "./bridge.demo";
import type { Devices, Reply, Request, Send, Settings as SavedSettings, TranscriptEntry } from "./bridge";
import { DesktopZoomControls, ZoomControls } from "./ZoomControls";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));

beforeAll(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } },
  });
});
afterAll(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); history.replaceState(null, "", location.pathname); });

test("a busy audio output keeps Start available and shows the reason", async () => {
  const message = "The playback device is already in use. Free the selected audio output or choose another one.";
  render(<ZoomControls live={false} canStart toggle={() => Promise.reject(message)} close={() => {}} changeLanguage={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "Show meeting audio controls" }));
  const start = screen.getByRole("button", { name: "Start meeting audio from the control bar" });
  fireEvent.click(start);
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toBe(message);
  expect(alert.title).toBe(message);
  expect(start).toHaveProperty("disabled", false);
});

test("transcript writing warnings do not make a live meeting appear stopped", () => {
  const warning = "The meeting transcript could not be saved.";
  render(<ZoomControls live canStart={false} transcriptWarning={warning}
    toggle={() => {}} close={() => {}} changeLanguage={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "Show meeting audio controls" }));
  expect(screen.getByRole("status").textContent).toBe("Live");
  expect(screen.getByRole("alert").textContent).toBe(warning);
  expect(screen.getByRole("button", { name: "Stop meeting audio from the control bar" })).toHaveProperty("disabled", false);
});

test("the floating bar shows a failed live session and can start it again", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const ready = { languages: { native: "es", outgoing: "pt", incoming: "es" }, live: false, canStart: true, error: null as string | null };
  const live = { ...ready, live: true, canStart: false };
  const failure = "Meeting audio stopped. Check the virtual cable and headphones, then press Start.";
  let state = ready;
  let finishStart: (value: typeof live) => void = () => {};
  vi.mocked(invoke).mockImplementation(async (_command, args) => {
    const { action } = (args as { request: { action: string } }).request;
    if (action === "start") return new Promise<typeof live>(resolve => { finishStart = resolve; });
    return action === "state" ? state : null;
  });
  render(<DesktopZoomControls />);
  fireEvent.click(screen.getByRole("button", { name: "Show meeting audio controls" }));
  const start = screen.getByRole("button", { name: "Start meeting audio from the control bar" });
  await waitFor(() => expect(start).toHaveProperty("disabled", false));
  fireEvent.click(start);
  expect(screen.getByRole("status").textContent).toBe("Starting…");
  expect(start).toHaveProperty("disabled", true);
  await act(async () => { state = live; finishStart(live); });
  expect(screen.getByRole("status").textContent).toBe("Live");

  state = { ...ready, error: failure };
  expect((await screen.findByRole("alert")).textContent).toBe(failure);
  expect(screen.getByRole("status").textContent).toBe("Stopped");
  expect(start).toHaveProperty("disabled", false);
  fireEvent.click(start);
  expect(screen.queryByRole("alert")).toBeNull();
  await act(async () => { state = live; finishStart(live); });
  expect(screen.getByRole("status").textContent).toBe("Live");
});

test("the Zoom control bar waits before folding and stays open during selection", () => {
  vi.useFakeTimers();
  try {
    render(<ZoomControls live canStart languages={{ native: "es", outgoing: "pt", incoming: "es" }} toggle={() => {}} close={() => {}} changeLanguage={() => {}} />);
    const bar = screen.getByRole("region", { name: "Meeting audio controls" });
    const handle = within(bar).getByRole("button", { name: "Show meeting audio controls" });
    const expand = () => fireEvent.pointerEnter(bar, { pointerType: "mouse" });
    const leave = () => fireEvent.pointerLeave(bar, { pointerType: "mouse" });
    const advance = (time: number) => act(() => { vi.advanceTimersByTime(time); });
    expect(handle.getAttribute("aria-expanded")).toBe("false");
    expand();
    leave();
    advance(2999);
    expect(handle.getAttribute("aria-expanded")).toBe("true");
    expand();
    advance(1);
    leave();
    advance(2999);
    expect(handle.getAttribute("aria-expanded")).toBe("true");

    const selector = within(bar).getByRole("combobox", { name: "Translate to" });
    fireEvent.focus(selector);
    advance(3000);
    expect(handle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.blur(selector, { relatedTarget: document.body });
    advance(2999);
    expect(handle.getAttribute("aria-expanded")).toBe("true");
    advance(1);
    expect(handle.getAttribute("aria-expanded")).toBe("false");
    expand();
    fireEvent.pointerDown(selector);
    expect(handle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.pointerDown(document.body);
    expect(handle.getAttribute("aria-expanded")).toBe("false");
  } finally {
    vi.useRealTimers();
  }
});

test("the meeting bar stays visible after Stop and only Close brings back the main view", async () => {
  render(<App send={demoSend()} demo startTab="zoom" />);
  const bar = screen.getByRole("region", { name: "Meeting audio controls" });
  const controls = within(bar);
  const handle = controls.getByRole("button", { name: "Show meeting audio controls" });
  expect(handle.getAttribute("aria-expanded")).toBe("false");
  fireEvent.pointerEnter(bar, { pointerType: "mouse" });
  expect(handle.getAttribute("aria-expanded")).toBe("true");
  const start = controls.getByRole<HTMLButtonElement>("button", { name: "Start meeting audio from the control bar" });
  await waitFor(() => expect(start.disabled).toBe(false));
  expect(controls.getByRole("status").textContent).toBe("Ready");
  expect(start.parentElement?.lastElementChild).toBe(start);
  expect(screen.queryByRole("region", { name: "Meeting session" })).toBeNull();
  fireEvent.click(start);
  const stop = await controls.findByRole("button", { name: "Stop meeting audio from the control bar" });
  const live = controls.getByRole("status");
  expect(live.textContent).toBe("Live");
  expect(screen.queryByRole("main")).toBeNull();
  expect(screen.queryByRole("navigation")).toBeNull();
  const close = controls.getByRole("button", { name: "Close meeting controls" });
  expect(close.nextElementSibling).toBe(live);
  expect(stop.parentElement?.lastElementChild).toBe(stop);
  const source = controls.getByRole<HTMLSelectElement>("combobox", { name: "Your language" });
  const target = controls.getByRole<HTMLSelectElement>("combobox", { name: "Translate to" });
  fireEvent.change(source, { target: { value: "pt" } });
  await waitFor(() => expect(source.value).toBe("pt"));
  fireEvent.change(target, { target: { value: "fr" } });
  await waitFor(() => expect(target.value).toBe("fr"));
  const incoming = controls.getByRole<HTMLSelectElement>("combobox", { name: "Hear others in" });
  fireEvent.change(incoming, { target: { value: "de" } });
  await waitFor(() => expect(incoming.value).toBe("de"));
  fireEvent.click(stop);
  await controls.findByText("Ready");
  expect(screen.queryByRole("main")).toBeNull();
  fireEvent.click(controls.getByRole("button", { name: "Start meeting audio from the control bar" }));
  await controls.findByText("Live");
  fireEvent.click(controls.getByRole("button", { name: "Stop meeting audio from the control bar" }));
  await controls.findByText("Ready");
  fireEvent.click(close);
  await screen.findByRole("button", { name: "Start meeting audio" });
  const page = within(screen.getByRole("main"));
  expect(page.getByRole<HTMLSelectElement>("combobox", { name: "I speak" }).value).toBe("pt");
  expect(page.getByRole<HTMLSelectElement>("combobox", { name: "Translate my voice to" }).value).toBe("fr");
  expect(page.getByRole<HTMLSelectElement>("combobox", { name: "Hear others in" }).value).toBe("de");
  expect(screen.queryByRole("region", { name: "Meeting audio controls" })).toBeNull();
});

test("meeting settings can send through VB-CABLE and receive through Hi-Fi Cable", async () => {
  const backend = demoSend();
  const hifiInput = "Hi-Fi Cable Input (VB-Audio Hi-Fi Cable)";
  const hifiOutput = "Hi-Fi Cable Output (VB-Audio Hi-Fi Cable)";
  const requests: Request[] = [];
  const send: Send = async (request) => {
    requests.push(request);
    const reply = await backend(request);
    if (request.action === "settings") (reply as SavedSettings).zoom.outgoing = "";
    if (request.action === "devices") {
      const devices = reply as Devices;
      devices.inputs.unshift({ name: hifiOutput, is_default: true });
      devices.outputs.unshift({ name: hifiInput, is_default: true }, { name: "CABLE In 16ch" });
    }
    return reply;
  };
  render(<App send={send} demo={false} startTab="zoom" />);
  const start = await screen.findByRole<HTMLButtonElement>("button", { name: "Start meeting audio" });
  await waitFor(() => expect(start.disabled).toBe(false));
  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  const microphone = screen.getByRole("combobox", { name: "Microphone" });
  const headphones = screen.getByRole("combobox", { name: "Headphones" });
  expect(within(microphone).queryByRole("option", { name: hifiOutput })).toBeNull();
  expect(within(headphones).queryByRole("option", { name: hifiInput })).toBeNull();
  const outgoing = screen.getByRole<HTMLSelectElement>("combobox", { name: "Send my voice via" });
  expect(outgoing.value).toBe("CABLE Input (VB-Audio Virtual Cable)");
  expect(within(outgoing).queryByRole("option", { name: "CABLE In 16ch" })).toBeNull();
  const incoming = screen.getByRole<HTMLSelectElement>("combobox", { name: "Receive meeting audio via" });
  expect(within(incoming).getByRole<HTMLOptionElement>("option", { name: hifiOutput }).value).toBe(hifiInput);
  fireEvent.change(incoming, { target: { value: hifiInput } });
  expect(screen.getByText("In your meeting app, use Hi-Fi Cable Input as speaker.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Close settings" }));
  fireEvent.click(start);
  await screen.findByRole("button", { name: "Stop meeting audio" });
  expect(requests.find((request) => request.action === "start_zoom")?.setup).toMatchObject({
    outgoing: "CABLE Input (VB-Audio Virtual Cable)", incoming: hifiInput,
  });
});

test("a failed Zoom start leaves the main view visible", async () => {
  const backend = demoSend();
  const message = "Meeting audio. The local engine does not trust the certificate authority on the Soniox connection.";
  const send: Send = async (request) => {
    if (request.action === "start_zoom") throw new Error(message);
    return backend(request);
  };
  render(<App send={send} demo startTab="zoom" />);
  const start = await screen.findByRole<HTMLButtonElement>("button", { name: "Start meeting audio" });
  await waitFor(() => expect(start.disabled).toBe(false));
  fireEvent.click(start);
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toBe(message);
  expect(within(alert).getByTitle(message).textContent).toBe(message);
  expect(screen.getByRole("main")).toBeTruthy();
  expect(start.disabled).toBe(false);
});

test("the desktop panel gives the floating bar the current route and follows audio started there", async () => {
  const backend = demoSend();
  const requests: Request[] = [];
  const send: Send = (request) => { requests.push(request); return backend(request); };
  render(<App send={send} demo={false} startTab="zoom" />);
  expect(screen.queryByRole("combobox", { name: "Send my voice via" })).toBeNull();
  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  const route = await screen.findByRole<HTMLSelectElement>("combobox", { name: "Send my voice via" });
  await waitFor(() => expect(route.disabled).toBe(false));
  const cable = within(route).getByRole<HTMLOptionElement>("option", { name: /^CABLE-A Input/ });
  const incoming = screen.getByRole<HTMLSelectElement>("combobox", { name: "Receive meeting audio via" });
  const originalRoute = route.value;
  const sharedEndpoint = within(incoming).getByRole<HTMLOptionElement>("option", { name: "CABLE Output" });
  expect(sharedEndpoint.value).toBe(originalRoute);
  fireEvent.change(incoming, { target: { value: sharedEndpoint.value } });
  expect(route.value).toBe("direct");
  expect(screen.getByText(/use CABLE Input as speaker and select your physical mic/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Close settings" }));
  const prepared = () => requests.filter((request) => request.action === "configure_zoom_controls").at(-1);
  await waitFor(() => expect(prepared()?.setup).toMatchObject({ outgoing: "direct", incoming: originalRoute }));

  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  fireEvent.change(route, { target: { value: originalRoute } });
  const incomingEndpoint = within(incoming).getByRole<HTMLOptionElement>("option", { name: "CABLE-A Output" });
  expect(incomingEndpoint.value).toBe(cable.value);
  fireEvent.change(incoming, { target: { value: incomingEndpoint.value } });
  expect(incoming.value).toBe(cable.value);
  expect(screen.getByText(/use CABLE-A Input as speaker/)).toBeTruthy();
  fireEvent.change(route, { target: { value: cable.value } });
  expect(incoming.value).toBe("");
  fireEvent.click(screen.getByRole("link", { name: "Meetings" }));
  await waitFor(() => expect(prepared()?.setup?.outgoing).toBe(cable.value));

  const setup = prepared()?.setup;
  if (!setup) throw new Error("Zoom setup was not sent to the control bar");
  await backend({ action: "save_languages", languages: { native: "pt" } });
  await backend({ action: "start_zoom", setup });
  await screen.findByRole("button", { name: "Stop meeting audio" }, { timeout: 2000 });
  expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "I speak" }).value).toBe("pt");

  fireEvent.click(screen.getByRole("link", { name: "Preview" }));
  await waitFor(() => expect(prepared()).toEqual({ action: "configure_zoom_controls", show: false, setup: null }));
  expect(screen.getByRole("button", { name: "Start preview" })).toHaveProperty("disabled", true);
  await backend({ action: "stop_audio" });
  await waitFor(() => expect(screen.getByRole("button", { name: "Start preview" })).toHaveProperty("disabled", false), { timeout: 2000 });
});

test("right Ctrl alternates from the latest translation to the spoken language while live", async () => {
  render(<App send={demoSend()} demo startTab="zoom" />);
  const bar = within(screen.getByRole("region", { name: "Meeting audio controls" }));
  fireEvent.click(bar.getByRole("button", { name: "Show meeting audio controls" }));
  const target = bar.getByRole<HTMLSelectElement>("combobox", { name: "Translate to" });
  const down = (code: string, repeat = false) => fireEvent.keyDown(window, { code, repeat });
  const up = (code: string) => fireEvent.keyUp(window, { code });
  const rightCtrl = () => { down("ControlRight"); up("ControlRight"); };
  await waitFor(() => expect(target.disabled).toBe(false));
  rightCtrl();
  await waitFor(() => expect(target.value).toBe("es"));
  rightCtrl();
  await waitFor(() => expect(target.value).toBe("en"));

  fireEvent.click(bar.getByRole("button", { name: "Start meeting audio from the control bar" }));
  await bar.findByText("Live");
  fireEvent.change(target, { target: { value: "pt" } });
  await waitFor(() => expect(target.value).toBe("pt"));
  down("ControlLeft"); up("ControlLeft");
  down("ControlRight"); down("KeyC"); up("KeyC"); up("ControlRight");
  expect(target.value).toBe("pt");
  down("ControlRight"); down("ControlRight", true);
  expect(target.value).toBe("pt");
  up("ControlRight");
  await waitFor(() => expect(target.value).toBe("es"));
  rightCtrl();
  await waitFor(() => expect(target.value).toBe("pt"));
  expect(bar.getByRole("status").textContent).toBe("Live");
});

test("Settings loads the cloned voice and exposes stable Browser targets", async () => {
  render(<App send={demoSend()} demo startTab="settings" />);
  const picker = await screen.findByRole("combobox", { name: "Soniox outgoing voice" });
  await within(picker).findByRole("option", { name: "Joe G" });
  expect(picker.getAttribute("data-ui")).toBe("outgoing-voice");
  expect((picker as HTMLSelectElement).value).toBe("sample");
  fireEvent.change(picker, { target: { value: "" } });
  const useVoice = screen.getByRole("button", { name: "Use voice" });
  const voiceField = picker.closest("label");
  expect(voiceField?.textContent).toContain("Soniox outgoing voice");
  expect(voiceField?.nextElementSibling).toBe(useVoice);
  expect(useVoice.nextElementSibling).toBe(screen.getByRole("button", { name: "Refresh voices" }));
  fireEvent.click(useVoice);
  await waitFor(() => expect(screen.queryByRole("button", { name: "Use voice" })).toBeNull());
  const settings = screen.getByRole("dialog", { name: "Settings" });
  for (const label of ["Soniox Project API", "Soniox Organization API Key"]) {
    const field = within(settings).getByRole("textbox", { name: label });
    expect(field.closest("label")?.querySelector("span")?.textContent).toBe(label);
  }
  const openClone = within(settings).getByRole("button", { name: "Open clone voice" });
  expect(screen.getByRole("button", { name: "Refresh voices" }).nextElementSibling).toBe(openClone);
  expect(screen.queryByRole("dialog", { name: "Clone voice" })).toBeNull();
  fireEvent.click(openClone);
  const clone = screen.getByRole("dialog", { name: "Clone voice" });
  const name = within(clone).getByRole("textbox", { name: "New voice name" });
  expect(name.getAttribute("data-ui")).toBe("voice-name");
  expect(name.closest("label")?.querySelector("span")?.textContent).toBe("New voice name");
  fireEvent(clone, new Event("cancel", { cancelable: true, bubbles: true }));
  expect(clone).toHaveProperty("open", false);
  expect(settings).toHaveProperty("open", true);
  expect(screen.queryByText("ready · In use")).toBeNull();
});

test("the red project-key action cancels or removes only the saved Soniox project key", async () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  render(<App send={demoSend()} demo startTab="settings" />);
  const row = within(screen.getByRole("region", { name: "Soniox Project API" }));
  const remove = await row.findByRole("button", { name: "Remove project API key" });
  expect(remove.textContent).toBe("");
  expect(remove.classList.contains("remove-key")).toBe(true);
  expect(remove.previousElementSibling?.textContent).toBe("Change API Key");
  fireEvent.click(remove);
  expect(row.getByDisplayValue("snx_proj_demo••••").classList.contains("key-status-positive")).toBe(true);
  fireEvent.click(remove);
  expect((await row.findByDisplayValue("No key saved")).classList.contains("key-status-positive")).toBe(false);
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(row.queryByRole("button", { name: "Remove project API key" })).toBeNull();
});

test("Voice catalog errors can be retried from the same Settings section", async () => {
  render(<App send={demoSend("error")} demo startTab="settings" />);
  expect((await screen.findByRole("alert")).textContent).toContain("Voice list unavailable");
  fireEvent.click(screen.getByRole("button", { name: "Refresh voices" }));
  expect(await screen.findByRole("option", { name: "Joe G" })).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("Recording requires a valid short name and keeps the reading sample visible", async () => {
  render(<App send={demoSend()} demo startTab="settings" />);
  await screen.findByRole("option", { name: "Joe G" });
  fireEvent.click(screen.getByRole("button", { name: "Open clone voice" }));
  const name = screen.getByRole<HTMLInputElement>("textbox", { name: "New voice name" });
  const record = screen.getByRole<HTMLButtonElement>("button", { name: "Record sample" });
  expect(record.disabled).toBe(true);
  fireEvent.change(name, { target: { value: " 123! " } });
  expect(record.disabled).toBe(true);
  fireEvent.change(name, { target: { value: "Joé9 #García Pérez" } });
  expect(name.value).toBe("Joé García");
  expect(record.disabled).toBe(false);
  expect(screen.getByText(/Hoy salí temprano/)).toBeTruthy();
  fireEvent.click(record);
  fireEvent.click(await screen.findByRole("button", { name: "Stop recording" }));
  expect(await screen.findByText("Voice sample recorded")).toBeTruthy();
  expect(screen.getByText(/Hoy salí temprano/)).toBeTruthy();
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  const playSample = screen.getByRole<HTMLButtonElement>("button", { name: "Play recorded sample" });
  expect(playSample.disabled).toBe(false);
  fireEvent.click(playSample);
  await waitFor(() => expect(play).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole("button", { name: "Stop sample playback" }));
  expect(pause).toHaveBeenCalledTimes(1);
});

test("Browser Preview and Zoom share languages and demo session controls", async () => {
  const backend = demoSend();
  const requests: Request[] = [];
  const send: Send = (request) => { requests.push(request); return backend(request); };
  render(<App send={send} demo startTab="preview" />);
  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  const audioDevices = within(await screen.findByRole("region", { name: "Audio devices and meeting routes" }));
  const previewMic = audioDevices.getByRole("combobox", { name: /^Microphone$/ });
  await within(previewMic).findByRole("option", { name: "USB microphone" });
  fireEvent.change(previewMic, { target: { value: "USB microphone" } });
  fireEvent.change(audioDevices.getByRole("combobox", { name: /^Headphones$/ }), { target: { value: "USB headphones" } });
  expect(screen.getAllByRole("combobox", { name: /^Microphone$/ })).toHaveLength(1);
  expect(screen.getAllByRole("combobox", { name: /^Headphones$/ })).toHaveLength(1);
  fireEvent.click(screen.getByRole("link", { name: "Preview" }));
  const start = await screen.findByRole("button", { name: "Start preview" });
  expect(screen.queryByRole("complementary")).toBeNull();
  expect(screen.getByText(/This browser demo is silent/)).toBeTruthy();
  const language = screen.getByRole<HTMLSelectElement>("combobox", { name: "I speak" });
  fireEvent.change(language, { target: { value: "en" } });
  await waitFor(() => {
    expect(language.value).toBe("en");
    expect((start as HTMLButtonElement).disabled).toBe(false);
  });
  fireEvent.click(start);
  await screen.findByRole("button", { name: "Stop preview" });
  expect(requests.find(request => request.action === "start_preview")?.selection).toEqual({
    input: "USB microphone", output: "USB headphones",
  });
  expect(screen.getByRole("status").textContent).toContain("Preview simulation running without audio");
  fireEvent.click(screen.getByRole("link", { name: "Meetings" }));
  expect(screen.queryByRole("complementary")).toBeNull();
  const bar = () => within(screen.getByRole("region", { name: "Meeting audio controls" }));
  const expandBar = () => fireEvent.click(bar().getByRole("button", { name: "Show meeting audio controls" }));
  expandBar();
  expect(screen.getByRole("button", { name: "Start meeting audio" })).toHaveProperty("disabled", true);
  expect(bar().getByRole("button", { name: "Start meeting audio from the control bar" })).toHaveProperty("disabled", true);
  expect(bar().getByText("Not ready")).toBeTruthy();
  fireEvent.click(screen.getByRole("link", { name: "Preview" }));
  fireEvent.click(screen.getByRole("button", { name: "Stop preview" }));
  await screen.findByRole("button", { name: "Start preview" });
  fireEvent.click(screen.getByRole("link", { name: "Meetings" }));
  expandBar();
  expect(bar().getByRole<HTMLSelectElement>("combobox", { name: "Your language" }).value).toBe("en");
  expect(bar().getByText("Ready")).toBeTruthy();
  expect(screen.queryByRole("combobox", { name: "Send my voice via" })).toBeNull();
  expect(screen.queryByRole("combobox", { name: "Receive meeting audio via" })).toBeNull();
  const listenLanguage = within(screen.getByRole("main")).getByRole<HTMLSelectElement>("combobox", { name: "Hear others in" });
  fireEvent.change(listenLanguage, { target: { value: "pt" } });
  await waitFor(() => expect(listenLanguage.value).toBe("pt"));
  expect(requests).toContainEqual({ action: "save_languages", languages: { incoming: "pt" } });
  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  expect(within(screen.getByRole("dialog", { name: "Settings" }))
    .queryByRole("combobox", { name: "Hear others in" })).toBeNull();
  const mic = screen.getByRole("combobox", { name: /^Microphone$/ });
  expect(mic.compareDocumentPosition(screen.getByRole("textbox", { name: "Soniox Project API" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.change(mic, { target: { value: "USB microphone" } });
  expect(screen.getByRole("combobox", { name: "Send my voice via" })).toHaveProperty("disabled", false);
  expect(screen.getByRole("combobox", { name: "Receive meeting audio via" })).toBeTruthy();
  fireEvent.click(screen.getByRole("link", { name: "Meetings" }));
  fireEvent.click(screen.getByRole("button", { name: "Start meeting audio" }));
  expandBar();
  await bar().findByText("Live");
  expect(requests.find(request => request.action === "start_zoom")?.setup).toMatchObject({
    microphone: "USB microphone", headphones: "USB headphones",
  });
  expect(screen.queryByRole("navigation")).toBeNull();
  expect(mic).toHaveProperty("disabled", true);
  fireEvent.click(bar().getByRole("button", { name: "Stop meeting audio from the control bar" }));
  await bar().findByText("Ready");
  expect(screen.queryByRole("main")).toBeNull();
  fireEvent.click(bar().getByRole("button", { name: "Close meeting controls" }));
  await screen.findByRole("button", { name: "Start meeting audio" });
});

test("voice navigation exposes Meetings and accepts legacy meeting links", async () => {
  render(<App send={demoSend()} demo startTab="settings" />);
  await screen.findByDisplayValue("snx_proj_demo••••");
  const nav = within(screen.getByRole("navigation"));
  const links = nav.getAllByRole("link");
  expect(links.map(link => link.getAttribute("aria-label"))).toEqual(["Meetings", "Preview", "Settings"]);
  for (const link of links) expect(link.querySelector("img")?.getAttribute("src")).toMatch(/\.svg\b/);
  expect(screen.queryByText(/OpenAI API Key/i)).toBeNull();
  expect(tabFromHash("#transcription")).toBe("zoom");
  expect(tabFromHash("#zoom")).toBe("zoom");
  expect(tabFromHash("#meetings")).toBe("zoom");
  expect(tabFromHash("")).toBe("zoom");
  expect(tabFromHash("#preview")).toBe("preview");
  expect(tabFromHash("#transcripts")).toBe("transcripts");
  expect(nav.getByRole("link", { name: "Meetings" }).getAttribute("href")).toBe("#meetings");
});

test("meeting start leaves transcript capture to the native engine", async () => {
  const backend = demoSend();
  const requests: Request[] = [];
  const send: Send = async (request) => {
    requests.push(request);
    const reply = await backend(request);
    if (request.action === "settings") (reply as SavedSettings).transcriptsAvailable = true;
    return reply;
  };
  render(<App send={send} demo={false} startTab="zoom" />);
  const start = await screen.findByRole<HTMLButtonElement>("button", { name: "Start meeting audio" });
  await waitFor(() => expect(start.disabled).toBe(false));
  expect(screen.queryByRole("checkbox", { name: "Save transcript" })).toBeNull();
  const dockConfig = () => requests.filter(request => request.action === "configure_zoom_controls").at(-1);
  await waitFor(() => expect(dockConfig()?.setup).toBeTruthy());
  const setup = dockConfig()?.setup;
  expect(dockConfig()).toStrictEqual({ action: "configure_zoom_controls", show: true, setup });

  fireEvent.click(start);
  await screen.findByRole("button", { name: "Stop meeting audio" });
  expect(requests.find(request => request.action === "start_zoom")).toStrictEqual({ action: "start_zoom", setup });
  fireEvent.click(screen.getByText("Documents", { selector: "summary" }));
  fireEvent.click(screen.getByRole("button", { name: "History" }));
  expect(await screen.findByText("Saved transcripts appear here after your meetings.")).toBeTruthy();
});

test("Documents history lists and reads saved meetings in the same dialog", async () => {
  const backend = demoSend();
  const reads: string[] = [];
  const downloads: string[] = [];
  const objectUrl = vi.fn(() => "blob:transcript-test");
  vi.stubGlobal("URL", Object.assign(class extends URL {}, {
    createObjectURL: objectUrl,
    revokeObjectURL: vi.fn(),
  }));
  const clicked = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const timestamp = new Date(2026, 10, 29, 9, 8, 7).getTime();
  const olderId = `${timestamp - 60_000}-1-0`;
  const latestId = `${timestamp}-1-0`;
  const turns: Omit<TranscriptEntry, "schema_version" | "session_id" | "seq">[] = [
    { at_ms: timestamp, direction: "outgoing", segment_id: 1, kind: "original", text: "Buenos días", language: "es" },
    { at_ms: timestamp + 1000, direction: "incoming", segment_id: 2, kind: "original", text: "Olá", language: "pt", speaker: "1" },
    { at_ms: timestamp + 2000, direction: "outgoing", segment_id: 1, kind: "translation", text: "Bom dia", language: "pt", voice: "Joe" },
    { at_ms: timestamp + 3000, direction: "outgoing", segment_id: 1, kind: "synthesis_complete", voice: "Joe" },
    { at_ms: timestamp + 4000, direction: "incoming", segment_id: 3, kind: "translation", text: "Otro hablante", language: "es", speaker: "2" },
    { at_ms: timestamp + 5000, direction: "incoming", segment_id: 4, kind: "translation", text: "Segmento distinto", language: "es", speaker: "1" },
  ];
  const entries: TranscriptEntry[] = turns.map((turn, index) => ({
    ...turn, schema_version: 1, session_id: latestId, seq: index + 1,
  }));
  const raw = entries.map(entry => JSON.stringify(entry) + "\n").join("");
  const send: Send = async <R extends Request>(request: R) => {
    if (request.action === "list_transcripts") return [
      { id: latestId, modified_ms: timestamp, bytes: 930 },
      { id: olderId, modified_ms: timestamp - 60_000, bytes: 0 },
    ] as Reply<R["action"]>;
    if (request.action === "read_transcript") {
      reads.push(request.id);
      return (request.id === latestId ? entries : []) as Reply<R["action"]>;
    }
    if (request.action === "download_transcript") {
      downloads.push(request.id);
      return raw as Reply<R["action"]>;
    }
    return backend(request);
  };
  render(<App send={send} demo startTab="zoom" />);
  const documents = screen.getByText("Documents", { selector: "summary" });
  fireEvent.click(documents);
  fireEvent.click(screen.getByRole("button", { name: "History" }));
  expect(location.hash).toBe("#transcripts");
  const dialog = screen.getByRole("dialog", { name: "History" });
  const historyView = within(dialog);
  const saved = within(await historyView.findByRole("list", { name: "Saved meetings" }));
  expect(saved.getAllByRole("button").map(item => item.textContent)).toEqual([
    "2026-11-29 09:08:07", "2026-11-29 09:07:07",
  ]);
  expect(reads).toEqual([]);
  expect(historyView.queryByRole("searchbox")).toBeNull();
  fireEvent.click(saved.getByRole("button", { name: "2026-11-29 09:08:07" }));
  const log = within(await historyView.findByRole("list", { name: "Transcript entries" }));
  for (const text of ["Buenos días", "Bom dia", "2026-11-29 09:08:09"]) {
    expect(log.getByText(text)).toBeTruthy();
  }
  const blocks = log.getAllByRole("listitem");
  expect(log.queryByText("Synthesis complete")).toBeNull();
  expect(blocks).toHaveLength(4);
  expect(blocks[0].textContent).toMatch(/09:08:07ESYouBuenos días.*09:08:09PTYouBom dia/);
  expect(within(blocks[1]).getByText("Voice 1")).toBeTruthy();
  expect(within(blocks[2]).getByText("Voice 2")).toBeTruthy();
  expect(blocks[1].textContent).toContain("Olá");
  expect(blocks[2].textContent).toContain("Otro hablante");
  expect(blocks[3].textContent).toContain("Segmento distinto");
  expect(screen.getByRole("dialog", { name: "Transcript" })).toBe(dialog);
  fireEvent.click(historyView.getByRole("button", { name: "Download transcript" }));
  await waitFor(() => expect(clicked).toHaveBeenCalledOnce());
  expect(downloads).toEqual([latestId]);
  expect(clicked.mock.instances[0]).toHaveProperty("download", `${latestId}.jsonl`);
  expect(objectUrl.mock.calls).toEqual([[expect.objectContaining({ size: new Blob([raw]).size })]]);
  expect(historyView.queryByRole("searchbox")).toBeNull();
  fireEvent.click(historyView.getByRole("button", { name: "Back to history" }));
  expect(screen.getByRole("dialog", { name: "History" })).toBe(dialog);
  fireEvent.click(historyView.getByRole("button", { name: "2026-11-29 09:07:07" }));
  expect(await historyView.findByText("This transcript has no entries yet.")).toBeTruthy();
  expect(reads).toEqual([latestId, olderId]);

  fireEvent.click(historyView.getByRole("button", { name: "Close transcript history" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(location.hash).toBe("#meetings");
  expect(document.activeElement).toBe(documents);
  expect(screen.getByRole("heading", { name: "Meeting audio" })).toBeTruthy();
});

test("a direct transcript history link opens the dialog over Meetings", async () => {
  history.replaceState(null, "", "#transcripts");
  render(<App send={demoSend()} demo startTab={tabFromHash(location.hash)} />);
  const dialog = screen.getByRole("dialog", { name: "History" });
  expect(await within(dialog).findByText("The browser demo has no saved transcripts.")).toBeTruthy();
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(location.hash).toBe("#meetings");
});

test("the desktop Documents menu opens a separate history window", async () => {
  const openNativeHistory = vi.fn(async () => {});
  render(<App send={demoSend()} demo={false} openNativeHistory={openNativeHistory} />);
  fireEvent.click(screen.getByText("Documents", { selector: "summary" }));
  fireEvent.click(screen.getByRole("button", { name: "History" }));
  expect(openNativeHistory).toHaveBeenCalledOnce();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("heading", { name: "Meeting audio" })).toBeTruthy();
  expect(location.hash).toBe("");
});

test("the standalone history loads only transcript data and closes with Escape", async () => {
  const backend = demoSend();
  const requests: string[] = [];
  const send: Send = async request => { requests.push(request.action); return backend(request); };
  const close = vi.fn(async () => {});
  render(<TranscriptHistory send={send} demo={false} standalone close={close} />);
  const window = screen.getByRole("main", { name: "History" });
  await within(window).findByText("Saved transcripts appear here after your meetings.");
  expect(requests).toEqual(["list_transcripts"]);
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(close).toHaveBeenCalledOnce();
});

test("Settings opens as a dialog above Meetings and dismisses back to it", async () => {
  const minimize = vi.fn(async () => {});
  const close = vi.fn(async () => {});
  render(<App send={demoSend()} demo startTab="zoom" windowControls={{ minimize, close }} />);
  await screen.findByRole("button", { name: "Start meeting audio" });
  const settings = screen.getByRole("link", { name: "Settings" });
  expect(settings.getAttribute("aria-haspopup")).toBe("dialog");
  fireEvent.click(settings);
  const dialog = screen.getByRole("dialog", { name: "Settings" });
  expect(dialog).toHaveProperty("open", true);
  expect(document.activeElement).toBe(within(dialog).getByRole("heading", { name: "Settings" }));
  expect(screen.getByRole("heading", { name: "Meeting audio" })).toBeTruthy();
  expect(location.hash).toBe("#settings");
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(dialog).toHaveProperty("open", false);
  expect(location.hash).toBe("#meetings");
  fireEvent.click(settings);
  fireEvent.click(within(dialog).getByRole("button", { name: "Close settings" }));
  expect(dialog).toHaveProperty("open", false);
  const controls = within(screen.getByRole("group", { name: "Window controls" }));
  fireEvent.click(controls.getByRole("button", { name: "Minimize window" }));
  fireEvent.click(controls.getByRole("button", { name: "Close window" }));
  expect(minimize).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
});

test("the desktop header opens an independent Settings window and refreshes on close", async () => {
  const backend = demoSend();
  let route: string | undefined;
  let onClose: (() => void) | undefined;
  const send: Send = async (request) => {
    const reply = await backend(request);
    if (request.action === "settings" && route) {
      const { zoom } = reply as SavedSettings;
      zoom.headphones = route;
    }
    return reply;
  };
  const open = vi.fn(async () => {});
  render(<App send={send} demo={false} startTab="preview" nativeSettings={{
    kind: "owner", open, onClose: async callback => { onClose = callback; return () => {}; },
  }} />);
  const preview = await screen.findByRole<HTMLButtonElement>("button", { name: "Start preview" });
  await waitFor(() => expect(preview.disabled).toBe(false));
  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  expect(open).toHaveBeenCalledOnce();
  expect(screen.queryByRole("dialog", { name: "Settings" })).toBeNull();
  route = "USB headphones";
  act(() => onClose?.());
  await waitFor(() => expect(preview.disabled).toBe(false));
  fireEvent.click(preview);
  expect(await screen.findByRole("button", { name: "Stop preview" })).toBeTruthy();
  expect((await backend({ action: "settings" })).preview.output).toBe(route);
});

test("the native Settings window updates the owner's draft and closes from its heading", async () => {
  const update = vi.fn(async () => {});
  const close = vi.fn(async () => {});
  render(<App send={demoSend()} demo={false} nativeSettings={{ kind: "popup", update, close }} />);
  const heading = screen.getByRole("heading", { name: "Settings" });
  expect(document.activeElement).toBe(heading);
  expect(screen.queryByRole("navigation")).toBeNull();
  const headphones = screen.getByRole<HTMLSelectElement>("combobox", { name: "Headphones" });
  await waitFor(() => expect(headphones.disabled).toBe(false));
  fireEvent.change(headphones, { target: { value: "USB headphones" } });
  fireEvent.keyDown(heading, { key: "Escape" });
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ headphones: "USB headphones" }));
});
