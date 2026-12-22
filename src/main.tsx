// First, and not with the map: a style sheet that arrives with the match would
// land after the look's own and undo its map rules.
import "leaflet/dist/leaflet.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app";
import { loadSettings } from "./lib/game/settings";
import { loadRoute } from "./lib/navigation";
import { applyTheme } from "./lib/theme";
import "./styles.css";

const settings = loadSettings();
// On every screen, however it is reached: only the home page and the match
// used to set high contrast, so a link into a lobby lost it.
document.documentElement.classList.toggle("hc", settings.highContrast);
document.documentElement.classList.toggle("reduce-motion", settings.reducedMotion);

// The chosen look's stylesheet goes in before the first paint, so a Mono
// player never sees a flash of Classic.
// The first screen's own file is waited for too: until both are in, the
// opening drawn by index.html stays up. A file that fails is the screen's to
// report (lazy-page.tsx).
void Promise.allSettled([applyTheme(settings.theme), loadRoute(window.location.pathname)]).then(() => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  // The opening index.html drew has been replaced: entrances play as usual.
  setTimeout(() => document.documentElement.classList.remove("from-shell"), 4000);
});
