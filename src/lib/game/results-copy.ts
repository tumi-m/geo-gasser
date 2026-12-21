import { levelOf } from "./career.ts";
import { roundStars } from "./round-summary.ts";
import { ROUND_MAX } from "./scoring.ts";
import { QUESTIONS_PER_ROUND } from "./selection.ts";
import { isHealthDuel, START_HEALTH } from "./rules.ts";
import type { MatchState, PlayerState, RoundRecord } from "./types.ts";
import { forfeitNote } from "./verdict.ts";

/**
 * The results screen's words and tallies that carry a rule: the solo rating,
 * the line about your best, the next goal above Rematch and who took each
 * place in a duel. The screen and the tests both call these, so the wording
 * cannot drift from the rule.
 */

/** Solo headlines by stars, none to three. */
export const SOLO_RATING = ["In the books", "Solid run", "Great run", "Outstanding"] as const;

export interface SoloRating {
  /** Stars from the average per place (roundStars): 0 to 3. */
  stars: number;
  text: (typeof SOLO_RATING)[number];
  /** The most this match could have scored. */
  max: number;
  /** 0–1 of `max`. */
  share: number;
}

export function soloRating(total: number, places: number): SoloRating {
  const max = Math.max(0, places) * ROUND_MAX;
  const stars = places > 0 ? roundStars(total / places) : 0;
  const share = max > 0 ? Math.min(1, Math.max(0, total / max)) : 0;
  return { stars, text: SOLO_RATING[stars], max, share };
}

/**
 * The line under the solo dial. `best` is the record for this length from
 * before the match was recorded. A broken record says nothing here: the gold
 * stamp says it.
 */
export function bestLine(total: number, best: number | null | undefined, lengthName: string): string | null {
  if (best == null || best <= 0) {
    return total > 0 ? `First ${lengthName} on record. This is the score to beat.` : null;
  }
  if (total > best) return null;
  if (total === best) return `Level with your best (${best.toLocaleString()})`;
  return `${(best - total).toLocaleString()} short of your best (${best.toLocaleString()})`;
}

export interface NextGoal {
  text: string;
  /** Close enough to be worth a pill and a second line on Rematch. */
  strong: boolean;
}

/**
 * One fact to play for, above Rematch. It states where things stand and
 * never promises that one more match gets there: the next match's XP is not
 * known. In order: a level that is near, a solo best that is near (within
 * 15 %), then the next level however far.
 */
export function nextGoal({
  career,
  best,
  total,
  solo,
}: {
  career?: { after: number; gained: number };
  best?: number | null;
  total: number;
  solo: boolean;
}): NextGoal | null {
  const lv = career ? levelOf(career.after) : null;
  const left = lv ? lv.need - lv.into : 0;
  const toLevel = lv ? `${left.toLocaleString()} XP to Level ${lv.level + 1}` : "";
  if (lv && career && left <= Math.max(career.gained, 60)) return { text: toLevel, strong: true };
  if (solo && best != null && best > 0 && total < best && best - total <= best * 0.15)
    return { text: `${(best - total).toLocaleString()} short of your best`, strong: true };
  if (lv) return { text: toLevel, strong: false };
  return null;
}

export type PlaceWinner = "a" | "b" | "tie";

export interface PlacesWon {
  /** One per place, or per round of ten in longer matches. */
  pips: PlaceWinner[];
  a: number;
  b: number;
  ties: number;
  /** True when each pip is a round of ten places, not one place. */
  perRound: boolean;
}

/**
 * Who took each place of a duel: the higher round score, a tie when level
 * (two blanks included). Matches longer than ten places are told per round
 * of ten, so the row stays short.
 */
export function placesWon(history: readonly RoundRecord[], aId: string, bId: string): PlacesWon {
  const score = (r: RoundRecord, id: string) => r.guesses[id]?.score.roundScore ?? 0;
  const perRound = history.length > 10;
  const groups: RoundRecord[][] = [];
  if (perRound) {
    for (const r of history) {
      const i = Math.floor(r.index / QUESTIONS_PER_ROUND);
      (groups[i] ??= []).push(r);
    }
  } else history.forEach((r) => groups.push([r]));
  const pips = groups
    .filter((g) => g?.length)
    .map((g): PlaceWinner => {
      const a = g.reduce((n, r) => n + score(r, aId), 0);
      const b = g.reduce((n, r) => n + score(r, bId), 0);
      return a > b ? "a" : b > a ? "b" : "tie";
    });
  return {
    pips,
    a: pips.filter((p) => p === "a").length,
    b: pips.filter((p) => p === "b").length,
    ties: pips.filter((p) => p === "tie").length,
    perRound,
  };
}

/** Your share of the points two players scored between them (half each at nil–nil). */
export function headToHeadShare(you: number, rival: number): number {
  const sum = Math.max(0, you) + Math.max(0, rival);
  return sum > 0 ? Math.max(0, you) / sum : 0.5;
}

export interface FanfareFacts {
  /** A duel or party with one winner (the winner wears the crown). */
  crowned: boolean;
  youWin: boolean;
  /** Pass and play: every player sits at this device, so any win is cheered. */
  hotseat: boolean;
  /** The best this match beat, if it set a new one. */
  beatBest: number | null | undefined;
  reducedMotion: boolean;
}

/**
 * Whether the results screen throws confetti: a win, or a new best. A duel or
 * party you lost gets none, new best or not, because confetti in the winner's
 * colour over "Defeat" reads as their celebration.
 */
export function resultFanfare({ crowned, youWin, hotseat, beatBest, reducedMotion }: FanfareFacts): boolean {
  if (reducedMotion) return false;
  if (crowned && !youWin && !hotseat) return false;
  return (crowned && (youWin || hotseat)) || beatBest != null;
}

/**
 * The line under a duel's result, on the results screen and the share
 * picture alike. What decided the match decides the words: a rival who left
 * hands it over whatever the points say; a health duel is won on health; a
 * points duel by its margin, and when the points are level, by the closer
 * guesses and then the quicker ones (as rankPlayers ranks them). A health
 * duel that ends level on health is settled the same way (finalWinners), and
 * says so. Nothing for a shared win.
 */
export function duelOutcomeLine(
  state: Pick<MatchState, "players" | "winnerIds" | "roundHistory"> &
    Partial<Pick<MatchState, "forfeitBy" | "forfeitCause" | "duelRule" | "mode">>,
): string | null {
  const forfeit = forfeitNote({
    forfeitBy: state.forfeitBy,
    forfeitCause: state.forfeitCause,
    players: state.players,
    winnerIds: state.winnerIds,
    roundHistory: state.roundHistory,
  });
  if (forfeit) return forfeit;
  if (state.winnerIds.length !== 1) return null;
  const winner = state.players.find((p) => p.id === state.winnerIds[0]);
  const other = state.players.find((p) => p.id !== state.winnerIds[0]);
  if (!winner || !other) return null;
  if (isHealthDuel({ mode: state.mode ?? "duel", duelRule: state.duelRule })) {
    const health = winner.health ?? START_HEALTH;
    // Level on health: health did not decide it, so the line must not say so.
    if (health === (other.health ?? START_HEALTH)) return tieBreakLine(winner, other, "health");
    const left = health.toLocaleString();
    const knockedOut = state.players.some((p) => (p.health ?? START_HEALTH) <= 0);
    return knockedOut
      ? `${winner.name} won with ${left} health left, in ${state.roundHistory.length} rounds`
      : `${winner.name} won on health: ${left} left when the places ran out`;
  }
  return tieBreakLine(winner, other);
}

/**
 * How rankPlayers split two players: the points, then the closer guesses,
 * then the quicker ones. `level` names what was already level before the
 * points (a health duel's health).
 */
function tieBreakLine(
  winner: Pick<PlayerState, "name" | "totalScore" | "totalDistanceKm">,
  other: Pick<PlayerState, "totalScore" | "totalDistanceKm">,
  level?: string,
): string {
  const delta = winner.totalScore - other.totalScore;
  if (delta > 0) {
    const margin = `${winner.name} won by ${delta.toLocaleString()} ${delta === 1 ? "point" : "points"}`;
    return level ? `Level on ${level} · ${margin}` : margin;
  }
  const even = level ? `Level on ${level} and points` : "Level on points";
  return winner.totalDistanceKm !== other.totalDistanceKm
    ? `${even} · ${winner.name}’s guesses were closer`
    : `${even} · ${winner.name} was quicker`;
}
