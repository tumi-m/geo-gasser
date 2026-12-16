import { roundStars } from "./round-summary.ts";
import { ACCURACY_MAX } from "./scoring.ts";
import { scoreTier, type ScoreTier } from "./share-card.ts";
import type { RoundScore } from "./types.ts";

/**
 * How a round went, as one word the reveal can dress: a perfect round gets
 * gold and rings, a miss a grey thud, a round lost to the rival the rival's
 * colour and no party. The splash, the reveal card's chip and the match
 * trail all read from here so they never disagree about the same round.
 */
export type RoundTone = "perfect" | "great" | "good" | "fair" | "miss" | "loss" | "even";

type ToneScore = Pick<RoundScore, "accuracyPoints" | "roundScore" | "distanceKm">;

const perfect = (score: ToneScore) =>
  Number.isFinite(score.distanceKm) && score.accuracyPoints >= ACCURACY_MAX;

/** Stars to a tone: three are great, two good, one fair, none a miss. */
export function starTone(stars: number): RoundTone {
  return stars >= 3 ? "great" : stars === 2 ? "good" : stars === 1 ? "fair" : "miss";
}

/** Solo splash: full marks are perfect, otherwise the stars decide. */
export function soloTone(score: ToneScore): RoundTone {
  if (!Number.isFinite(score.distanceKm)) return "miss";
  if (perfect(score)) return "perfect";
  return starTone(roundStars(score.roundScore));
}

/**
 * Duel splash, from the viewer's side. Pass and play shares one screen, so
 * whoever wins is celebrated; online and against the bot, a round the rival
 * takes is a loss and gets no confetti.
 */
export function duelTone(opts: {
  winnerId: string | null;
  selfId: string;
  /** False in pass and play. */
  markSelf: boolean;
  /** The winner's distance score, to spot a perfect round. */
  winnerScore?: ToneScore;
}): RoundTone {
  if (!opts.winnerId) return "even";
  if (opts.winnerId !== opts.selfId && opts.markSelf) return "loss";
  return opts.winnerScore && perfect(opts.winnerScore) ? "perfect" : "great";
}

/** Country Streak: a right country is good news, a milestone more so. */
export function streakTone(correct: boolean, milestone = false): RoundTone {
  if (!correct) return "miss";
  return milestone ? "great" : "good";
}

/** The reveal card's chip: the results map's tiers, with perfect on top. */
export function chipTone(score: ToneScore): "perfect" | ScoreTier {
  if (perfect(score)) return "perfect";
  return scoreTier(score.roundScore);
}

/** Whether a tone sets off the confetti and the shake. */
export function toneCelebrates(tone: RoundTone): boolean {
  return tone === "perfect" || tone === "great";
}

export interface MatchTrail {
  /** One entry per place shown: its tier once played, null while to come. */
  stops: (ScoreTier | null)[];
  /** The place just revealed, as an index into `stops` (-1 when none). */
  current: number;
  /** The place number the first stop stands for (1-based). */
  from: number;
}

/**
 * The solo reveal's trail: one segment per place of the match, coloured by
 * result. A match longer than ten shows the ten that hold the current place.
 * `scores` are your points for each place revealed so far, in order.
 */
export function matchTrail(scores: readonly (number | undefined)[], places: number, max = 10): MatchTrail {
  const played = scores.length;
  const total = Math.max(places, played, 1);
  const start = played > 0 ? Math.floor((played - 1) / max) * max : 0;
  const count = Math.min(max, total - start);
  const stops = Array.from({ length: count }, (_, i) =>
    start + i < played ? scoreTier(scores[start + i]) : null,
  );
  return { stops, current: played > 0 ? played - 1 - start : -1, from: start + 1 };
}

/** The trail read aloud: "Places so far: great, miss, good". */
export function trailLabel(trail: MatchTrail): string {
  const done = trail.stops.filter((s): s is ScoreTier => s !== null);
  return done.length ? `Places so far: ${done.join(", ")}` : "No places played yet";
}
