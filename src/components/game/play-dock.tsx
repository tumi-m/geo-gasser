import { ArrowRight, Globe2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * A Play bar that follows the player down the home page once the hero's own
 * buttons are out of sight, so a map picked further down is one tap from a
 * game. Hidden, it is inert: keyboard and screen-reader users never meet a
 * second Play button while the hero's is on screen.
 */
export function PlayDock({
  docked,
  mapLabel,
  mapShort,
  places,
  seconds,
  onChangeMap,
  onPlay,
}: {
  docked: boolean;
  mapLabel: string;
  /** The map's name as the setup chip shows it, for narrow phones. */
  mapShort: string;
  places: string;
  seconds: number;
  onChangeMap: () => void;
  onPlay: () => void;
}) {
  return (
    <div className="play-dock" data-on={docked || undefined} inert={!docked}>
      <button
        type="button"
        className="play-dock-setup"
        aria-label={`Map: ${mapLabel}. Change map`}
        onClick={onChangeMap}
      >
        <Globe2 size={16} aria-hidden />
        <span className="play-dock-text">
          {/* Keyed by the map, so a new pick rises in. A long name gives way
              to the short one on narrow phones rather than being cut off. */}
          <strong key={mapLabel} className="journey-swap">
            <span className={mapShort !== mapLabel ? "play-dock-long" : undefined}>{mapLabel}</span>
            {mapShort !== mapLabel && <span className="play-dock-short">{mapShort}</span>}
          </strong>
          <small>
            {places} · {seconds}s<span className="play-dock-unit"> per guess</span>
          </small>
        </span>
      </button>
      {/* Keyed by the map too: Play rings once when the map changes. */}
      <Button key={mapLabel} className="play-dock-go" onClick={onPlay}>
        Play <ArrowRight size={17} aria-hidden />
      </Button>
    </div>
  );
}
