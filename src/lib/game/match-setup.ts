import { atlasLabel } from "./atlas.ts";
import { duelRuleLine, MOVEMENT_NAME, partyLength } from "./rules.ts";
import type { GameSettings } from "./settings.ts";
import { DIFFICULTY_SECONDS, MATCH_LENGTH } from "./timer.ts";

/**
 * What the lobbies' setup card says about the match the settings make: the
 * map on one line, and the length, the clock and the movement rule on the
 * next. A party is always five places or ten, whatever length is saved, so
 * the words come from the same rules the room plays by.
 */
export interface MatchSetupLines {
  map: string;
  detail: string;
}

export function matchSetupLines(
  settings: Pick<GameSettings, "atlas" | "difficulty" | "matchLength" | "movement" | "duelRule">,
  kind: "duel" | "party",
): MatchSetupLines {
  const seconds = `${DIFFICULTY_SECONDS[settings.difficulty]}s each`;
  const movement = MOVEMENT_NAME[settings.movement];
  let length: string;
  if (kind === "party") {
    length = `${MATCH_LENGTH[partyLength(settings.matchLength)].totalQuestions} places`;
  } else {
    const l = MATCH_LENGTH[settings.matchLength];
    length = duelRuleLine(settings.duelRule, l.totalRounds, l.totalQuestions);
  }
  // Sentence case: the duel's rule line starts in lower case mid-sentence.
  length = length.charAt(0).toUpperCase() + length.slice(1);
  return { map: atlasLabel(settings.atlas), detail: [length, seconds, movement].join(" · ") };
}
