import { SlidersHorizontal } from "lucide-react";
import { DotGlobe } from "@/components/motion/dot-globe";
import { globeThumbForAtlas } from "@/components/motion/globe-presets";
import { matchSetupLines, sanitizeAtlas, type GameSettings } from "@/lib/game";

/**
 * The game a lobby will play, as one card you can tap: a still globe of the
 * map, the map's name, and the length, clock and movement rule. Tapping it
 * opens Settings on the Game tab. The duel and party lobbies share it, so
 * both can change the setup from where they are.
 */
export function MatchSetupCard({
  settings,
  kind,
  onOpen,
  className,
}: {
  settings: GameSettings;
  kind: "duel" | "party";
  onOpen: () => void;
  className?: string;
}) {
  const { map, detail } = matchSetupLines(settings, kind);
  const preset = sanitizeAtlas(settings.atlas).preset;
  return (
    <button
      type="button"
      className={`duel-mode setup-card ${className ?? ""}`}
      onClick={onOpen}
    >
      <span className="duel-mode-art setup-card-art" aria-hidden="true">
        {/* Keyed by map so a new choice draws its own region at once. */}
        <DotGlobe key={preset} className="setup-card-globe" reducedMotion {...globeThumbForAtlas(preset)} />
      </span>
      <span className="min-w-0 flex-1">
        {/* The name a screen reader hears holds the setup it shows. */}
        <span className="sr-only">Change the game setup: </span>
        <span className="setup-card-map">{map}</span>
        <span className="sr-only">, </span>
        <span className="setup-card-detail">{detail}</span>
      </span>
      <span className="setup-card-change" aria-hidden="true">
        <SlidersHorizontal size={16} />
        <span>Change</span>
      </span>
    </button>
  );
}
