import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App, makeDashboard } from "./app";
import "./index.css";

const dashboard = makeDashboard();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App {...dashboard} />
  </StrictMode>,
);
