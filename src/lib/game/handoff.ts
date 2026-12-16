import { ROUND_DURATION_SEC } from "./timer.ts";
import type { MatchState } from "./types.ts";

/**
 * What the pass-and-play hand-off says under the next player's name. The
 * phone goes to player two halfway through a place, and back to player one
 * before each new place, when no clock has run yet.
 */
export function handOffNote(state: Pick<MatchState, "roundStartedAtMs" | "durationSec">): string {
  const seconds = state.durationSec || ROUND_DURATION_SEC;
  if (state.roundStartedAtMs == null) return `New place. You go first, with ${seconds} seconds.`;
  return `Same location. Fresh ${seconds} seconds. Don’t peek at the last pin.`;
}
