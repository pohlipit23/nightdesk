import "./theme/global.css";
import "./theme/fright";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./app/App";
import "./app/door-preload";
import { installSound } from "./sound/use-sound";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");
installSound();
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
