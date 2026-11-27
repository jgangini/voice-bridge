import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { App } from "./App";
import { demoSend } from "./bridge.demo";

afterEach(() => { cleanup(); vi.restoreAllMocks(); history.replaceState(null, "", location.pathname); });

test("Settings loads the cloned voice and exposes stable Browser targets", async () => {
  render(<App send={demoSend()} demo startTab="settings" />);
  const picker = await screen.findByRole("combobox", { name: "Soniox outgoing voice" });
  await within(picker).findByRole("option", { name: "Joe G" });
  expect(picker.getAttribute("data-ui")).toBe("outgoing-voice");
  expect((picker as HTMLSelectElement).value).toBe("sample");
  fireEvent.change(picker, { target: { value: "" } });
  const useVoice = screen.getByRole("button", { name: "Use voice" });
  expect(picker.nextElementSibling).toBe(useVoice);
  expect(useVoice.nextElementSibling).toBe(screen.getByRole("button", { name: "Refresh voices" }));
  fireEvent.click(useVoice);
  await waitFor(() => expect(screen.queryByRole("button", { name: "Use voice" })).toBeNull());
  expect(screen.getByRole("textbox", { name: "New voice name" }).getAttribute("data-ui")).toBe("voice-name");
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

test("Browser Preview and Zoom share languages and can start and stop sample audio", async () => {
  render(<App send={demoSend()} demo />);
  const start = await screen.findByRole("button", { name: "Start preview" });
  const language = screen.getByRole<HTMLSelectElement>("combobox", { name: "I speak" });
  fireEvent.change(language, { target: { value: "en" } });
  await waitFor(() => {
    expect(language.value).toBe("en");
    expect((start as HTMLButtonElement).disabled).toBe(false);
  });
  fireEvent.click(start);
  await screen.findByRole("button", { name: "Stop preview" });
  fireEvent.click(screen.getByRole("link", { name: "Zoom" }));
  expect(screen.getByRole("button", { name: "Start Zoom" })).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("link", { name: "Preview" }));
  fireEvent.click(screen.getByRole("button", { name: "Stop preview" }));
  await screen.findByRole("button", { name: "Start preview" });
  fireEvent.click(screen.getByRole("link", { name: "Zoom" }));
  expect((screen.getByRole("combobox", { name: "I speak" }) as HTMLSelectElement).value).toBe("en");
  expect(screen.queryByRole("combobox", { name: "Meeting audio" })).toBeNull();
  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  const mic = screen.getByRole("combobox", { name: "Zoom Microphone" });
  expect(mic.compareDocumentPosition(screen.getByRole("heading", { name: "Soniox Project API" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.change(mic, { target: { value: "USB microphone" } });
  expect(screen.getByRole("combobox", { name: "Meeting audio" })).toBeTruthy();
  fireEvent.click(screen.getByRole("link", { name: "Zoom" }));
  fireEvent.click(screen.getByRole("button", { name: "Start Zoom" }));
  await screen.findByRole("button", { name: "Stop Zoom audio" });
  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  expect(mic).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("link", { name: "Zoom" }));
  fireEvent.click(screen.getByRole("button", { name: "Stop Zoom audio" }));
  await screen.findByRole("button", { name: "Start Zoom" });
});

test("voice navigation and credentials are scoped to audio and transcription", async () => {
  render(<App send={demoSend()} demo startTab="settings" />);
  await screen.findByDisplayValue("snx_proj_demo••••");
  const nav = within(screen.getByRole("navigation"));
  expect(nav.getAllByRole("link").map(link => link.textContent)).toEqual(["Preview", "Zoom", "Transcription", "Settings"]);
  expect(screen.queryByText(/OpenAI API Key/i)).toBeNull();
  fireEvent.click(nav.getByRole("link", { name: "Transcription" }));
  expect(screen.getByRole("heading", { name: "Live transcription" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Start transcription" })).toHaveProperty("disabled", true);
});
