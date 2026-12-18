import type { MatchPhase, MatchState } from "./types.ts";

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

/** Who the title card's tap or Enter would start the round for. */
export interface IntroRoom {
  /** An online duel or party (not solo, a bot or pass and play). */
  online: boolean;
  /** Run by the match server rather than peer to peer. */
  server: boolean;
  /** This page runs a peer-to-peer match (its host). */
  hosting: boolean;
  party: boolean;
  /** This player is the party's host. */
  partyHost: boolean;
}

/**
 * Whether this player's tap or Enter starts the round from its title card.
 * Peer to peer only the host's reducer can start it, so a guest's card waits
 * for the host's clock. The match server counts either player's card in a
 * duel, but takes a party's start from its host alone (room.ts).
 */
export function canStartIntro(room: IntroRoom): boolean {
  if (!room.online) return true;
  if (room.server) return !room.party || room.partyHost;
  return room.hosting;
}

/**
 * The line at the foot of the title card. It offers a tap only to a player
 * whose tap starts the round: a guest was promised "Tap or press Enter to
 * start" and nothing happened.
 */
export function introHint({ canStart, waiting }: { canStart: boolean; waiting: boolean }): string {
  if (!canStart) return waiting ? "Getting the place ready…" : "Starting in a moment…";
  return waiting ? "Getting the place ready… or tap to start now" : "Tap or press Enter to start";
}

/**
 * Changes when a new place, the next player's turn in pass and play, or the
 * next match begins: the map docks again then. A map expanded on the reveal
 * otherwise covered the next photo on a phone while its clock ran. The round's
 * start time is left out on purpose: resuming a paused solo round moves it,
 * and the map stays as the player left it.
 */
export function dockKey(
  state: Pick<MatchState, "questionIndex" | "activeSeatId" | "phase">,
): string {
  const results = state.phase === "final_reveal" || state.phase === "match_complete";
  return `${state.questionIndex}:${state.activeSeatId ?? ""}:${results ? "results" : "play"}`;
}
