import type { CSSProperties } from "react";
import { avatarSeed } from "@/lib/game";

/**
 * How a country's passport stamp is inked: its own slight tilt and, in
 * Classic, one of five inks, both from a hash of the code so a country looks
 * the same on the results and in the career. Mono prints every stamp in the
 * page's one ink (styles), with a slighter tilt.
 */
const INKS = ["#ffd166", "#4fbf8b", "#e07a43", "#8fb4ff", "#f0a6c8"];

export function stampStyle(code: string, mono: boolean, i = 0): CSSProperties {
  const seed = avatarSeed(`stamp:${code}`);
  return {
    "--i": i,
    "--tilt": `${((seed - 0.5) * (mono ? 5 : 18)).toFixed(1)}deg`,
    "--ink": mono ? undefined : INKS[Math.floor(seed * INKS.length) % INKS.length],
  } as CSSProperties;
}
