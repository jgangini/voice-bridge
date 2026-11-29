import { createRoot } from "react-dom/client";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { App, tabFromHash } from "./App";
import { frontend } from "./runtime";
import { TranscriptHistory } from "./Transcripts";
import { DesktopZoomControls } from "./ZoomControls";
import "./style.css";

const root = createRoot(document.getElementById("root")!);
const nativeWindow = isTauri() ? getCurrentWebviewWindow() : undefined;
if (nativeWindow?.label === "zoom-controls") {
  root.render(<DesktopZoomControls />);
} else {
  frontend(window.location)
    .then((options) => {
      if (nativeWindow?.label === "history") {
        root.render(<TranscriptHistory {...options} standalone close={() => nativeWindow.close()} />);
        return;
      }
      root.render(<App {...options} startTab={tabFromHash(location.hash)} windowControls={nativeWindow}
        openNativeHistory={nativeWindow?.label === "main" ? () => invoke("open_history_window") : undefined}
        nativeSettings={nativeWindow?.label === "settings" ? {
          kind: "popup",
          update: setup => invoke("settings_window", { request: { action: "update", setup } }),
          close: () => nativeWindow.close(),
        } : nativeWindow ? {
          kind: "owner",
          open: setup => invoke("settings_window", { request: { action: "open", setup } }),
          onClose: callback => listen("settings-window-closed", callback),
        } : undefined} />);
    })
    .catch((error: Error) => root.render(<main className="primary-pane"><p role="alert">{error.message}</p></main>));
}
