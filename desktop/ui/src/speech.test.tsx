import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useSpeech } from "./speech";
afterEach(() => { vi.unstubAllGlobals(); });

it("reports a project-key error and releases the microphone when issuing a session fails", async () => {
  const stop = vi.fn();
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop }] }) } });
  vi.stubGlobal("MediaRecorder", { isTypeSupported: () => true });
  const { result } = renderHook(() => useSpeech(async () => { throw new Error("Save a valid project API key in Settings."); }, vi.fn(), "en"));
  await act(async () => result.current.start());
  expect(result.current.error).toMatch(/project API key in Settings/);
  expect(stop).toHaveBeenCalledOnce();
  expect(result.current.listening).toBe(false);
});
it.each(["finish", "cancel"] as const)("keeps final speech on Stop and cancels immediately on unmount (%s)", async mode => {
  const stopTrack = vi.fn();
  const track = { stop: stopTrack };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const mic = vi.fn().mockResolvedValue(stream);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: mic } });
  let recorder!: Recorder;
  class Recorder {
    constructor() { recorder = this; }
    ondataavailable = (_event: {data: Blob}) => {};
    onstop = () => {};
    static isTypeSupported = () => true;
    state = "inactive";
    start() { this.state = "recording"; }
    stop() { this.state = "inactive"; }
  }
  vi.stubGlobal("MediaRecorder", Recorder);
  let socket!: Socket;
  class Socket {
    static OPEN = 1;
    readyState = Socket.OPEN;
    send = vi.fn();
    close = vi.fn();
    onmessage = (_event: {data: string}) => {};
    onopen = () => {};
    constructor(readonly url: string, readonly protocols: string[]) { socket = this; }
  }
  vi.stubGlobal("WebSocket", Socket);
  const fetchKey = vi.fn().mockResolvedValue("snx_temp_example");
  const onFinal = vi.fn();
  const onCaption = vi.fn();
  const { result, unmount } = renderHook(() => useSpeech(fetchKey, onFinal, "es-PE", onCaption));
  await act(async () => result.current.start());
  expect(mic).toHaveBeenCalledWith({ audio: true, video: false });
  expect(socket.protocols).toEqual(["soniox-api-key", "snx_temp_example"]);
  act(() => socket.onopen());
  const config = JSON.parse(socket.send.mock.calls[0][0]);
  expect(config).toMatchObject({ enable_endpoint_detection: true, language_hints: ["es"] });
  expect(config).not.toHaveProperty("api_key");
  const frame = (...tokens: {text: string; is_final: boolean}[]) =>
    socket.onmessage({ data: JSON.stringify({ tokens }) });
  act(() => frame({ text: "draft", is_final: false }));
  act(() => frame());
  expect(onCaption).toHaveBeenLastCalledWith(undefined);
  expect(onFinal).not.toHaveBeenCalled();
  act(() => frame({ text: "dibuja", is_final: true }, { text: " uno", is_final: false }));
  expect(onCaption).toHaveBeenLastCalledWith({ text: "dibuja uno", final: false });
  act(() => frame({ text: " un círculo", is_final: false }, { text: "<end>", is_final: false }));
  expect(onCaption).toHaveBeenLastCalledWith({ text: "dibuja un círculo", final: false });
  expect(onFinal).not.toHaveBeenCalled();
  act(() => frame({ text: " un círculo", is_final: true }, { text: "<end>", is_final: true }));
  expect(onFinal.mock.calls).toEqual([["dibuja un círculo"]]);
  expect(onCaption).toHaveBeenLastCalledWith({ text: "dibuja un círculo", final: true });
  act(() => frame({ text: "y un cuadrado", is_final: true }, { text: "<fin>", is_final: true }));
  expect(onFinal).toHaveBeenLastCalledWith("y un cuadrado");
  expect(onCaption).toHaveBeenLastCalledWith({ text: "y un cuadrado", final: true });
  onCaption.mockClear();
  act(() => frame());
  expect(onCaption).not.toHaveBeenCalled();
  act(() => frame({ text: "y un cuadrado", is_final: true }, { text: "<end>", is_final: true }));
  expect(onCaption).toHaveBeenCalledExactlyOnceWith({ text: "y un cuadrado", final: true });
  act(() => frame({ text: "last phra", is_final: false }));
  if (mode === "cancel") {
    unmount();
    expect(stopTrack).toHaveBeenCalledOnce();
    expect(socket.close).toHaveBeenCalledOnce();
    expect(socket.send).not.toHaveBeenCalledWith("");
    act(() => frame({ text: "late data", is_final: true }, { text: "<end>", is_final: true }));
    expect(onFinal).toHaveBeenCalledTimes(3);
    return;
  }
  act(() => result.current.stop());
  expect(result.current.finishing).toBe(true);
  expect(stopTrack).toHaveBeenCalledOnce();
  expect(socket.close).not.toHaveBeenCalled();
  const audio = new Blob(["final audio"]);
  recorder.ondataavailable({ data: audio });
  recorder.onstop();
  expect(socket.send.mock.calls.slice(-2)).toEqual([[audio], [""]]);
  act(() => socket.onmessage({ data: JSON.stringify({ finished: true, tokens: [{ text: "last phrase", is_final: true }] }) }));
  expect(onFinal).toHaveBeenLastCalledWith("last phrase");
  act(() => result.current.stop());
  expect(onCaption.mock.lastCall).toEqual([]);
  act(() => frame({ text: "stale", is_final: true }, { text: "<end>", is_final: true }));
  expect(onCaption.mock.lastCall).toEqual([]);
  expect(onFinal).toHaveBeenCalledTimes(4);
  unmount();
  expect(socket.close).toHaveBeenCalledOnce();
  expect(stopTrack).toHaveBeenCalledOnce();
});

