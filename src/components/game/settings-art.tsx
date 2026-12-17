import { Footprints, Heart, Lock, Sparkles, Trophy, ZoomIn } from "lucide-react";

/*
 * Small pictures above the Settings choices, so a choice reads before its
 * words do. All of them are decoration: the button's label names the choice.
 * They draw in currentColor (muted, accent once chosen) except the two Look
 * swatches, which keep fixed colours on purpose: they depict the looks
 * themselves, and tokens would make both swatches the same.
 */

/** How much of the clock a pace gives: a ring that is full for Wander. */
export function PaceDial({ share }: { share: number }) {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
      <circle
        cx="14"
        cy="14"
        r="11"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        opacity=".25"
      />
      <circle
        cx="14"
        cy="14"
        r="11"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        pathLength={100}
        strokeDasharray={`${share * 100} 100`}
        // Starts at twelve o'clock and runs clockwise.
        transform="rotate(-90 14 14)"
      />
    </svg>
  );
}

/** Match length as five rising bars; the long ones add a cosmos sparkle. */
export function LengthBars({ level, cosmos }: { level: number; cosmos?: boolean }) {
  return (
    <>
      <svg width="28" height="24" viewBox="0 0 28 24" aria-hidden="true">
        {[8, 12, 16, 20, 24].map((h, i) => (
          <rect
            key={h}
            x={i * 6}
            y={24 - h}
            width="4"
            height={h}
            rx="1"
            fill="currentColor"
            opacity={i < level ? 1 : 0.25}
          />
        ))}
      </svg>
      {cosmos && <Sparkles size={10} className="settings-art-sparkle" aria-hidden="true" />}
    </>
  );
}

/** Movement: walk, zoom only, or a locked view. */
export function MovementArt({ id }: { id: "moving" | "no-move" | "nmpz" }) {
  const Icon = id === "moving" ? Footprints : id === "no-move" ? ZoomIn : Lock;
  return <Icon size={22} aria-hidden="true" />;
}

/** Duels: the trophy and the heart the duel lobby uses for the two rules. */
export function DuelArt({ rule }: { rule: "points" | "health" }) {
  const Icon = rule === "points" ? Trophy : Heart;
  return <Icon size={22} aria-hidden="true" />;
}

/** A thumbnail of each look, drawn in that look's own colours. */
export function ThemeSwatch({ theme }: { theme: "classic" | "mono" }) {
  return (
    <span className={`settings-swatch is-${theme}`} aria-hidden="true">
      <i />
      <b />
    </span>
  );
}

/** A frame with a photo in it: filling it, or letterboxed inside it. */
export function PhotoFitArt({ fit }: { fit: "cover" | "contain" }) {
  return (
    <span className={`settings-fit is-${fit}`} aria-hidden="true">
      <i />
    </span>
  );
}
