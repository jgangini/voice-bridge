import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { App, tabFromHash } from "./App";
import { demoSend } from "./bridge.demo";
import type { Request, Send, Settings as SavedSettings } from "./bridge";
import { ZoomControls } from "./ZoomControls";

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
afterEach(() => { cleanup(); vi.restoreAllMocks(); history.replaceState(null, "", location.pathname); });

test("a busy audio output keeps Start available and shows the reason", async () => {
  const message = "The playback device is already in use. Free the selected audio output or choose another one.";
  render(<ZoomControls live={false} canStart toggle={() => Promise.reject(message)} changeLanguage={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "Show meeting audio controls" }));
  const start = screen.getByRole("button", { name: "Start meeting audio from the control bar" });
  fireEvent.click(start);
  const alert = await screen.findByRole("alert", { name: message });
  expect(alert.textContent).toBe("Device busy");
  expect(start).toHaveProperty("disabled", false);
});

test("the Zoom control bar waits before folding and stays open during selection", () => {
  vi.useFakeTimers();
  try {
    render(<ZoomControls live canStart languages={{ native: "es", outgoing: "pt" }} toggle={() => {}} changeLanguage={() => {}} />);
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

test("starting from the Zoom control bar hides the main demo until Stop", async () => {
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
  expect(stop.parentElement?.firstElementChild).toBe(live);
  expect(stop.parentElement?.lastElementChild).toBe(stop);
  const source = controls.getByRole<HTMLSelectElement>("combobox", { name: "Your language" });
  const target = controls.getByRole<HTMLSelectElement>("combobox", { name: "Translate to" });
  fireEvent.change(source, { target: { value: "pt" } });
  await waitFor(() => expect(source.value).toBe("pt"));
  fireEvent.change(target, { target: { value: "fr" } });
  await waitFor(() => expect(target.value).toBe("fr"));
  fireEvent.click(stop);
  await screen.findByRole("button", { name: "Start meeting audio" });
  const page = within(screen.getByRole("main"));
  expect(page.getByRole<HTMLSelectElement>("combobox", { name: "I speak" }).value).toBe("pt");
  expect(page.getByRole<HTMLSelectElement>("combobox", { name: "Translate my voice to" }).value).toBe("fr");
  expect(controls.getByRole("status").textContent).toBe("Ready");
});

test("a failed Zoom start leaves the main view visible", async () => {
  const backend = demoSend();
  const send: Send = async (request) => {
    if (request.action === "start_zoom") throw new Error("The playback device is already in use.");
    return backend(request);
  };
  render(<App send={send} demo startTab="zoom" />);
  const start = await screen.findByRole<HTMLButtonElement>("button", { name: "Start meeting audio" });
  await waitFor(() => expect(start.disabled).toBe(false));
  fireEvent.click(start);
  expect((await screen.findByRole("alert")).textContent).toBe("The playback device is already in use.");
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
  render(<App send={send} demo />);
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
  expect(screen.getByRole("button", { name: "Start meeting audio" })).toHaveProperty("disabled", true);
  expect(bar().getByRole("button", { name: "Start meeting audio from the control bar" })).toHaveProperty("disabled", true);
  expect(bar().getByText("Not ready")).toBeTruthy();
  fireEvent.click(screen.getByRole("link", { name: "Preview" }));
  fireEvent.click(screen.getByRole("button", { name: "Stop preview" }));
  await screen.findByRole("button", { name: "Start preview" });
  fireEvent.click(screen.getByRole("link", { name: "Meetings" }));
  expect(bar().getByRole<HTMLSelectElement>("combobox", { name: "Your language" }).value).toBe("en");
  expect(bar().getByText("Ready")).toBeTruthy();
  expect(screen.queryByRole("combobox", { name: "Send my voice via" })).toBeNull();
  expect(screen.queryByRole("combobox", { name: "Receive meeting audio via" })).toBeNull();
  const listenLanguage = screen.getByRole<HTMLSelectElement>("combobox", { name: "Hear others in" });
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
  await bar().findByText("Live");
  expect(requests.find(request => request.action === "start_zoom")?.setup).toMatchObject({
    microphone: "USB microphone", headphones: "USB headphones",
  });
  expect(screen.queryByRole("navigation")).toBeNull();
  expect(mic).toHaveProperty("disabled", true);
  fireEvent.click(bar().getByRole("button", { name: "Stop meeting audio from the control bar" }));
  await screen.findByRole("button", { name: "Start meeting audio" });
  expect(bar().getByText("Ready")).toBeTruthy();
});

test("voice navigation exposes Meetings and accepts legacy meeting links", async () => {
  render(<App send={demoSend()} demo startTab="settings" />);
  await screen.findByDisplayValue("snx_proj_demo••••");
  const nav = within(screen.getByRole("navigation"));
  const links = nav.getAllByRole("link");
  expect(links.map(link => link.getAttribute("aria-label"))).toEqual(["Preview", "Meetings", "Settings"]);
  for (const link of links) expect(link.querySelector("img")?.getAttribute("src")).toMatch(/\.svg\b/);
  expect(screen.queryByText(/OpenAI API Key/i)).toBeNull();
  expect(tabFromHash("#transcription")).toBe("zoom");
  expect(tabFromHash("#zoom")).toBe("zoom");
  expect(tabFromHash("#meetings")).toBe("zoom");
  expect(nav.getByRole("link", { name: "Meetings" }).getAttribute("href")).toBe("#meetings");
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
  render(<App send={send} demo={false} nativeSettings={{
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
