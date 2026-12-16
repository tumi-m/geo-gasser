import type { MatchPhase } from "./types.ts";

/**
 * The opening of a round as one movement: the title card leaves by flying
 * on into its globe, and the live screen's chrome (clock, pot, buttons, map)
 * arrives under it. Both are keyed off the phase change itself, never off a
 * tap, because a server-run match flips the phase on a socket message.
 */

/** How long the title card stays mounted to play its exit. */
export const INTRO_EXIT_MS = 340;
/** With reduced motion the card only fades, and quicker. */
export const INTRO_EXIT_REDUCED_MS = 160;
/** How long the live screen carries the class that plays its arrival. */
export const KICKOFF_MS = 700;

const LIVE: readonly MatchPhase[] = ["round_active", "player_locked", "waiting_for_opponent"];

export interface StageCues {
  /** The title card plays its exit instead of vanishing. */
  introExit: boolean;
  /** The HUD, the map and the scene's buttons arrive, staggered. */
  kickoff: boolean;
}

/** What a change of phase plays on the match screen. */
export function stageCues(prev: MatchPhase, next: MatchPhase): StageCues {
  if (prev === next) return { introExit: false, kickoff: false };
  return {
    // A guest can join a round already under way (player_locked, waiting):
    // its card still leaves the same way.
    introExit: prev === "round_intro" && LIVE.includes(next),
    // A clock starting: after the title card, or after a pass-the-phone
    // handover on one device (waiting_for_opponent → round_active).
    kickoff: next === "round_active" && (prev === "round_intro" || prev === "waiting_for_opponent"),
  };
}

export function introExitMs(reducedMotion: boolean): number {
  return reducedMotion ? INTRO_EXIT_REDUCED_MS : INTRO_EXIT_MS;
}
