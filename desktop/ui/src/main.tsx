import { createRoot } from "react-dom/client";
import { App, tabFromHash } from "./App";
import { frontend } from "./runtime";
import "./style.css";

const root = createRoot(document.getElementById("root")!);
frontend(window.location)
  .then((options) => root.render(<App {...options} startTab={tabFromHash(location.hash)} />))
  .catch((error: Error) => root.render(<main className="primary-pane"><p role="alert">{error.message}</p></main>));
