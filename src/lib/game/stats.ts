const KEY = "atlas-duel-stats-v1";

/**
 * Version 2: rounds score GeoGuessr's 5,000, not 20,000. Points records set
 * before can't be compared and are set aside; everything else carries over.
 */
export const SCORING_VERSION = 2;

export interface PlayerStats {
  matchesPlayed: number;
  matchesWon: number;
  personalBest: number;
  /** Best score per match length: a Classic outscores a Quick by length alone. */
  bests?: Record<string, number>;
  streak: number;
  bestStreak: number;
  totalDistanceKm: number;
  totalGuesses: number;
  zaGuesses: number;
  zaCountryHits: number;
  nlGuesses: number;
  nlCountryHits: number;
  worldGuesses: number;
  worldCountryHits: number;
  fastestAccurateMs: number | null;
  closestKm: number | null;
  /** Which scoring the points records were set under (SCORING_VERSION). */
  scoring?: number;
  /** Country Streak: the longest run of right countries. */
  bestCountryStreak?: number;
  /** Country Streak: runs played. */
  streakRuns?: number;
  /** Career experience (see career.ts). */
  xp?: number;
  /** Medals earned: id → when. */
  medals?: Record<string, number>;
  /** ISO codes of every country a match has shown. */
  nations?: string[];
  /** Duels won in a row (solo matches leave it alone). */
  duelRun?: number;
}

export const EMPTY_STATS: PlayerStats = {
  matchesPlayed: 0,
  matchesWon: 0,
  personalBest: 0,
  streak: 0,
  bestStreak: 0,
  totalDistanceKm: 0,
  totalGuesses: 0,
  zaGuesses: 0,
  zaCountryHits: 0,
  nlGuesses: 0,
  nlCountryHits: 0,
  worldGuesses: 0,
  worldCountryHits: 0,
  fastestAccurateMs: null,
  closestKm: null,
  scoring: SCORING_VERSION,
};

/**
 * Saved stats with anything of the wrong kind left out. One damaged field
 * (a hand-edited save, an extension) used to take the career page down.
 */
function readable(saved: Partial<PlayerStats>): Partial<PlayerStats> {
  const isNumbers = (v: unknown) =>
    typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every(Number.isFinite);
  return Object.fromEntries(
    Object.entries(saved).filter(([key, v]) => {
      if (key === "bests" || key === "medals") return isNumbers(v);
      if (key === "nations") return Array.isArray(v) && v.every((n) => typeof n === "string");
      return Number.isFinite(v) || (v === null && (key === "closestKm" || key === "fastestAccurateMs"));
    }),
  );
}

/** Stats as saved, brought up to the current scoring. */
export function migrateStats(saved: Partial<PlayerStats>): PlayerStats {
  const stats = { ...EMPTY_STATS, ...readable(saved) };
  if (saved.scoring === SCORING_VERSION) return stats;
  return { ...stats, personalBest: 0, bests: undefined, scoring: SCORING_VERSION };
}

export function loadStats(): PlayerStats {
  if (typeof window === "undefined") return EMPTY_STATS;
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? migrateStats(JSON.parse(raw)) : EMPTY_STATS;
  } catch {
    return EMPTY_STATS;
  }
}

export function saveStats(stats: PlayerStats) {
  if (typeof window === "undefined") return;
  try { localStorage.setItem(KEY, JSON.stringify(stats)); } catch { /* Keep playing when storage is unavailable. */ }
}

/**
 * The record a finished match has to beat for its length, or null when this
 * is the first match of that length (nothing to beat yet).
 */
export function previousBest(stats: PlayerStats, length: string): number | null {
  const best = stats.bests?.[length];
  return best != null && best > 0 ? best : null;
}

/** True when `score` beats an earlier record for the same match length. */
export function isNewBest(stats: PlayerStats, length: string, score: number): boolean {
  const prev = previousBest(stats, length);
  return prev != null && score > prev;
}

export function recordMatch(stats: PlayerStats, input: {
  score: number;
  /** The match length id, so bests compare like with like. */
  length?: string;
  won: boolean;
  distances: number[];
  countryHits: {
    ZA: { n: number; hits: number };
    NL: { n: number; hits: number };
    WORLD?: { n: number; hits: number };
  };
  fastestAccurateMs: number | null;
}): PlayerStats {
  const closest = input.distances.filter((d) => Number.isFinite(d));
  const next: PlayerStats = {
    ...stats,
    matchesPlayed: stats.matchesPlayed + 1,
    matchesWon: stats.matchesWon + (input.won ? 1 : 0),
    // No length means no record (a health duel's points): the home page's
    // best is a record too.
    personalBest: input.length ? Math.max(stats.personalBest, input.score) : stats.personalBest,
    bests: input.length
      ? { ...stats.bests, [input.length]: Math.max(stats.bests?.[input.length] ?? 0, input.score) }
      : stats.bests,
    streak: input.won ? stats.streak + 1 : 0,
    bestStreak: input.won ? Math.max(stats.bestStreak, stats.streak + 1) : stats.bestStreak,
    totalDistanceKm: stats.totalDistanceKm + closest.reduce((a, b) => a + b, 0),
    totalGuesses: stats.totalGuesses + input.distances.length,
    zaGuesses: stats.zaGuesses + input.countryHits.ZA.n,
    zaCountryHits: stats.zaCountryHits + input.countryHits.ZA.hits,
    nlGuesses: stats.nlGuesses + input.countryHits.NL.n,
    nlCountryHits: stats.nlCountryHits + input.countryHits.NL.hits,
    worldGuesses: (stats.worldGuesses ?? 0) + (input.countryHits.WORLD?.n ?? 0),
    worldCountryHits: (stats.worldCountryHits ?? 0) + (input.countryHits.WORLD?.hits ?? 0),
    fastestAccurateMs:
      input.fastestAccurateMs == null
        ? stats.fastestAccurateMs
        : stats.fastestAccurateMs == null
          ? input.fastestAccurateMs
          : Math.min(stats.fastestAccurateMs, input.fastestAccurateMs),
    closestKm:
      closest.length === 0
        ? stats.closestKm
        : stats.closestKm == null
          ? Math.min(...closest)
          : Math.min(stats.closestKm, ...closest),
  };
  saveStats(next);
  return next;
}

/** Country Streak: a finished run of `count` right countries. */
export function recordStreak(stats: PlayerStats, count: number): PlayerStats {
  const next: PlayerStats = {
    ...stats,
    streakRuns: (stats.streakRuns ?? 0) + 1,
    bestCountryStreak: Math.max(stats.bestCountryStreak ?? 0, count),
  };
  saveStats(next);
  return next;
}
