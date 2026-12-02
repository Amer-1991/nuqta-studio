import React from "react";
import ReactDOM from "react-dom/client";

import App from "./App";
import "./globals.css";
import { registerAgentTools } from "./utils/webmcp";

const container = document.getElementById("root")!;
const app = (
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

if (container.hasChildNodes()) {
  ReactDOM.hydrateRoot(container, app);
} else {
  ReactDOM.createRoot(container).render(app);
}

registerAgentTools();
