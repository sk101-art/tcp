import { createRoot } from "react-dom/client";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter-tight/500.css";
import "@fontsource/inter-tight/600.css";
import "@fontsource/inter-tight/700.css";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/600.css";
import "./styles/tokens.css";
import "./index.css";
import App from "./App";

async function boot() {
  const params = new URLSearchParams(window.location.search);
  if (import.meta.env.VITE_SHOWCASE === "1") {
    // Public showcase (GitHub Pages): replay a recorded real session.
    const { installPlayer } = await import("./showcase/tape");
    const { mountShowcaseChrome } = await import("./showcase/ShowcaseChrome");
    const player = await installPlayer(`${import.meta.env.BASE_URL}showcase/tape.json`);
    mountShowcaseChrome(player);
  } else if (params.get("record") === "1") {
    // Localhost: record this real session into a replayable tape.
    const { installRecorder } = await import("./showcase/tape");
    installRecorder();
  }
  createRoot(document.getElementById("root")!).render(<App />);
}

void boot();
