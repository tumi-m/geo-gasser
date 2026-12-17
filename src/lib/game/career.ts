import { START_HEALTH } from "./rules.ts";
import { saveStats, type PlayerStats } from "./stats.ts";
import type { MovementRule } from "./types.ts";

/**
 * The career: experience from every match, levels with titles, and medals
 * for things worth remembering. It lives in the player's stats, on this
 * device, like the records.
 */

/** What a finished match is worth to the career. */
export interface MatchSummary {
  kind: "solo" | "duel" | "streak";
  /** Duels only. Pass and play earns nothing: it shares one device. */
  opponent?: "bot" | "online";
  health?: boolean;
  score: number;
  won: boolean;
  /** Places on Earth played this match. */
  places: number;
  /** Places where the pin was in the right country. */
  rightCountries: number;
  /** Places that scored the full 5,000 for distance. */
  perfect: number;
  closestKm: number | null;
  /** Fastest guess within 5 km, in milliseconds. */
  fastestAccurateMs: number | null;
  /** Country Streak: the run. */
  run?: number;
  /** Health duels: your health at the end. */
  healthLeft?: number;
  /**
   * Party rooms: where you finished, out of how many, and how many finished
   * strictly below you (players level with you share your place and are not
   * beaten; without it, everyone after your place counts).
   */
  party?: { place: number; of: number; beaten?: number };
  movement: MovementRule;
  /** ISO codes of the places played. */
  nations: string[];
}

// ── experience ────────────────────────────────────────────────────────────

export interface XpLine {
  label: string;
  xp: number;
}

/** Party rooms: XP for each player you finish ahead of, and for winning. */
export const PARTY_XP_PER_PLAYER = 12;
export const PARTY_WIN_XP = 60;

/** Harder movement rules pay more. */
export const MOVEMENT_XP_BONUS: Record<MovementRule, number> = { moving: 1, "no-move": 1.1, nmpz: 1.25 };

/**
 * Experience for a match, line by line:
 *  - 10 for each place played;
 *  - 1 for every 100 points (a Country Streak pays 25 for each right country);
 *  - 100 for winning a duel;
 *  - in a party, 12 for each player you finished ahead of and 60 for winning;
 *  - +10% on No move, +25% on NMPZ.
 */
export function matchXp(m: MatchSummary): XpLine[] {
  const lines: XpLine[] = [{ label: m.places === 1 ? "1 place" : `${m.places} places`, xp: m.places * 10 }];
  if (m.kind === "streak") {
    const run = m.run ?? 0;
    if (run > 0) lines.push({ label: run === 1 ? "1 country" : `${run} countries`, xp: run * 25 });
  } else if (m.score > 0) {
    lines.push({ label: "Points", xp: Math.floor(m.score / 100) });
  }
  if (m.party) {
    const beaten = Math.max(0, m.party.beaten ?? m.party.of - m.party.place);
    if (beaten > 0) lines.push({ label: beaten === 1 ? "Beat 1 player" : `Beat ${beaten} players`, xp: beaten * PARTY_XP_PER_PLAYER });
    if (m.won) lines.push({ label: "Party win", xp: PARTY_WIN_XP });
  } else if (m.kind === "duel" && m.won) lines.push({ label: "Win", xp: 100 });
  const bonus = MOVEMENT_XP_BONUS[m.movement] ?? 1;
  if (bonus > 1) {
    const base = lines.reduce((sum, line) => sum + line.xp, 0);
    lines.push({
      label: m.movement === "nmpz" ? "NMPZ" : "No move",
      xp: Math.round(base * (bonus - 1)),
    });
  }
  return lines.filter((line) => line.xp > 0);
}

export function totalXp(lines: XpLine[]): number {
  return lines.reduce((sum, line) => sum + line.xp, 0);
}

// ── levels ────────────────────────────────────────────────────────────────

/** XP from level n to n + 1: 300, then 100 more each level. */
export function xpToNext(level: number): number {
  return 300 + 100 * (level - 1);
}

/** Total XP at which `level` starts (level 1 starts at 0). */
export function xpForLevel(level: number): number {
  const n = Math.max(0, level - 1);
  return n * 300 + (100 * n * (n - 1)) / 2;
}

/** The eight titles, lowest first, with the level each starts at. */
export const TITLE_STEPS: readonly { level: number; title: string }[] = [
  { level: 1, title: "Tourist" },
  { level: 3, title: "Backpacker" },
  { level: 6, title: "Explorer" },
  { level: 10, title: "Navigator" },
  { level: 15, title: "Pathfinder" },
  { level: 20, title: "Cartographer" },
  { level: 30, title: "Globetrotter" },
  { level: 40, title: "Atlas" },
];

export function titleFor(level: number): string {
  return [...TITLE_STEPS].reverse().find((step) => level >= step.level)?.title ?? "Tourist";
}

/** The next title up from `level`, or null once the top one is held. */
export function nextTitle(level: number): { level: number; title: string } | null {
  return TITLE_STEPS.find((step) => step.level > level) ?? null;
}

/** The line under the career's title route: the next title and how far it is. */
export function titleRouteLine(level: number): string {
  const next = nextTitle(level);
  if (!next) return "Top title reached";
  const gap = next.level - level;
  return `${next.title} at level ${next.level} · ${gap} ${gap === 1 ? "level" : "levels"} to go`;
}

export interface Level {
  level: number;
  title: string;
  /** XP earned inside this level. */
  into: number;
  /** XP this level takes in all. */
  need: number;
  /** 0–1 through this level. */
  progress: number;
}

export function levelOf(xp: number): Level {
  const total = Math.max(0, Math.floor(xp));
  let level = 1;
  while (total >= xpForLevel(level + 1)) level += 1;
  const into = total - xpForLevel(level);
  const need = xpToNext(level);
  return { level, title: titleFor(level), into, need, progress: into / need };
}

// ── medals ────────────────────────────────────────────────────────────────

/** Icons are named here and drawn by the screens. */
export type MedalIcon =
  | "flag"
  | "crosshair"
  | "target"
  | "check"
  | "trophy"
  | "zap"
  | "bot"
  | "party"
  | "users"
  | "globe"
  | "swords"
  | "heart"
  | "shield"
  | "flame"
  | "rocket"
  | "eye"
  | "home"
  | "waves"
  | "stamp"
  | "plane"
  | "calendar";

export interface Medal {
  id: string;
  name: string;
  /** How to earn it, shown while it is locked and after. */
  hint: string;
  icon: MedalIcon;
  /** Earned by this match, given the stats after it. */
  earned: (m: MatchSummary, s: PlayerStats) => boolean;
  /**
   * For medals that count toward a number: how far the stats have got.
   * Read through `medalProgress`, which holds `have` to `need`.
   */
  progress?: (s: PlayerStats) => MedalProgress;
}

export interface MedalProgress {
  have: number;
  need: number;
}

const points = (m: MatchSummary) => m.kind !== "streak";

export const MEDALS: Medal[] = [
  { id: "first-steps", name: "First steps", hint: "Finish a match.", icon: "flag", earned: () => true },
  {
    id: "sharpshooter",
    name: "Sharpshooter",
    hint: "Land a guess within 1 km.",
    icon: "crosshair",
    earned: (m) => m.closestKm != null && m.closestKm <= 1,
  },
  {
    id: "perfect-read",
    name: "Perfect read",
    hint: "Score the full 5,000 for distance on a place.",
    icon: "target",
    earned: (m) => m.perfect > 0,
  },
  {
    id: "clean-sweep",
    name: "Clean sweep",
    hint: "Name the right country on every place of a match of five or more.",
    icon: "check",
    earned: (m) => points(m) && m.places >= 5 && m.rightCountries === m.places,
  },
  {
    id: "twenty-thousand",
    name: "Twenty thousand",
    hint: "Score 20,000 points in one match.",
    icon: "trophy",
    earned: (m) => points(m) && m.score >= 20000,
    // Bests leave out pass and play and health duels, which earn no medal,
    // so a full bar here was earned by a match that could award it.
    progress: (s) => ({ have: Math.max(0, ...Object.values(s.bests ?? {})), need: 20000 }),
  },
  {
    id: "quick-draw",
    name: "Quick draw",
    hint: "Guess within 5 km in under 10 seconds.",
    icon: "zap",
    earned: (m) => m.fastestAccurateMs != null && m.fastestAccurateMs <= 10000,
  },
  {
    id: "beat-grok",
    name: "Grok who?",
    hint: "Beat Grok in a duel.",
    icon: "bot",
    earned: (m) => m.kind === "duel" && m.opponent === "bot" && m.won,
  },
  {
    id: "head-to-head",
    name: "Head to head",
    hint: "Win an online duel.",
    icon: "globe",
    earned: (m) => m.kind === "duel" && m.opponent === "online" && m.won && !m.party,
  },
  {
    id: "life-of-the-party",
    name: "Life of the party",
    hint: "Win a party of four or more.",
    icon: "party",
    earned: (m) => Boolean(m.party && m.party.of >= 4 && m.won),
  },
  {
    id: "full-house",
    name: "Full house",
    hint: "Finish a party of ten or more.",
    icon: "users",
    earned: (m) => Boolean(m.party && m.party.of >= 10),
  },
  {
    id: "hat-trick",
    name: "Hat-trick",
    hint: "Win three duels in a row.",
    icon: "swords",
    earned: (_m, s) => (s.duelRun ?? 0) >= 3,
    progress: (s) => ({ have: s.duelRun ?? 0, need: 3 }),
  },
  {
    id: "knockout",
    name: "Knockout",
    hint: "Win a health duel.",
    icon: "heart",
    earned: (m) => m.kind === "duel" && Boolean(m.health) && m.won,
  },
  {
    id: "untouched",
    name: "Untouched",
    hint: "Win a health duel without losing any health.",
    icon: "shield",
    earned: (m) => m.kind === "duel" && Boolean(m.health) && m.won && m.healthLeft === START_HEALTH,
  },
  {
    id: "on-a-roll",
    name: "On a roll",
    hint: "Name 5 countries in a row in Country Streak.",
    icon: "flame",
    earned: (m) => m.kind === "streak" && (m.run ?? 0) >= 5,
    progress: (s) => ({ have: s.bestCountryStreak ?? 0, need: 5 }),
  },
  {
    id: "unstoppable",
    name: "Unstoppable",
    hint: "Name 15 countries in a row in Country Streak.",
    icon: "rocket",
    earned: (m) => m.kind === "streak" && (m.run ?? 0) >= 15,
    progress: (s) => ({ have: s.bestCountryStreak ?? 0, need: 15 }),
  },
  {
    id: "purist",
    name: "Purist",
    hint: "Finish a match on NMPZ: no move, no pan, no zoom.",
    icon: "eye",
    earned: (m) => m.movement === "nmpz",
  },
  {
    id: "home-ground",
    name: "Home ground",
    hint: "Name South Africa right on 10 places.",
    icon: "home",
    earned: (_m, s) => s.zaCountryHits >= 10,
    progress: (s) => ({ have: s.zaCountryHits, need: 10 }),
  },
  {
    id: "lowlands",
    name: "Lowlands",
    hint: "Name the Netherlands right on 10 places.",
    icon: "waves",
    earned: (_m, s) => s.nlCountryHits >= 10,
    progress: (s) => ({ have: s.nlCountryHits, need: 10 }),
  },
  {
    id: "stamped",
    name: "Stamped",
    hint: "See places in 10 countries.",
    icon: "stamp",
    earned: (_m, s) => (s.nations?.length ?? 0) >= 10,
    progress: (s) => ({ have: s.nations?.length ?? 0, need: 10 }),
  },
  {
    id: "well-travelled",
    name: "Well travelled",
    hint: "See places in 25 countries.",
    icon: "plane",
    earned: (_m, s) => (s.nations?.length ?? 0) >= 25,
    progress: (s) => ({ have: s.nations?.length ?? 0, need: 25 }),
  },
  {
    id: "regular",
    name: "Regular",
    hint: "Finish 25 matches.",
    icon: "calendar",
    earned: (_m, s) => s.matchesPlayed + (s.streakRuns ?? 0) >= 25,
    progress: (s) => ({ have: s.matchesPlayed + (s.streakRuns ?? 0), need: 25 }),
  },
];

export function medalById(id: string): Medal | undefined {
  return MEDALS.find((m) => m.id === id);
}

/**
 * How far a countable medal has got, never more than it needs (a record can
 * pass the mark before a match awards the medal). Null for medals that are
 * won in one go.
 */
export function medalProgress(medal: Medal, s: PlayerStats): MedalProgress | null {
  if (!medal.progress) return null;
  const { have, need } = medal.progress(s);
  return { have: Math.max(0, Math.min(need, Math.floor(have || 0))), need };
}

/** A match that did nothing: what the stats alone would award at a match's end. */
const NO_MATCH: MatchSummary = {
  kind: "solo",
  score: 0,
  won: false,
  places: 0,
  rightCountries: 0,
  perfect: 0,
  closestKm: null,
  fastestAccurateMs: null,
  movement: "moving",
  nations: [],
};

/**
 * True for a locked medal the stats already meet, so the end of the next
 * match (any match that counts) will award it: a full bar that is not yet a
 * medal says so instead of looking stuck.
 */
export function medalDue(medal: Medal, s: PlayerStats): boolean {
  return !s.medals?.[medal.id] && medal.earned(NO_MATCH, s);
}

export interface MedalShelf {
  /** Earned, newest first. */
  earned: Medal[];
  /** The three locked medals closest to being earned. */
  next: Medal[];
  /** Every other locked medal, in the list's own order. */
  rest: Medal[];
}

/**
 * The career's medals in three groups. "Next up" is the locked medals with
 * the most of their count done; ties (and a new player, with nothing done)
 * keep the list's own order, so the first ones to aim for come first.
 */
export function medalShelf(s: PlayerStats): MedalShelf {
  const owned = s.medals ?? {};
  const earned = MEDALS.filter((m) => owned[m.id]).sort((a, b) => owned[b.id] - owned[a.id]);
  const share = (m: Medal) => {
    const p = medalProgress(m, s);
    return p && p.need > 0 ? p.have / p.need : 0;
  };
  const locked = MEDALS.filter((m) => !owned[m.id]);
  // Array sort is stable, so equal shares stay in the list's order.
  const next = [...locked].sort((a, b) => share(b) - share(a)).slice(0, 3);
  const rest = locked.filter((m) => !next.includes(m));
  return { earned, next, rest };
}

// ── recording ─────────────────────────────────────────────────────────────

export interface CareerAward {
  xp: XpLine[];
  gained: number;
  before: number;
  after: number;
  /** Levels gained by this match (0 most of the time). */
  levelsUp: number;
  medals: Medal[];
}

/**
 * Adds a finished match to the career: experience, countries seen, the
 * duel run and any medals newly earned. Call it after the match's stats are
 * recorded (medals read those totals). Saves and returns the new stats.
 */
export function recordCareer(
  stats: PlayerStats,
  m: MatchSummary,
  now = Date.now(),
): { stats: PlayerStats; award: CareerAward } {
  const xp = matchXp(m);
  const gained = totalXp(xp);
  const before = stats.xp ?? 0;
  const after = before + gained;
  const nations = [...new Set([...(stats.nations ?? []), ...m.nations.map((n) => n.toUpperCase())])].sort();
  // A party is not a duel: it leaves the run of duel wins alone.
  const duelRun =
    m.kind === "duel" && !m.party ? (m.won ? (stats.duelRun ?? 0) + 1 : 0) : (stats.duelRun ?? 0);
  const next: PlayerStats = { ...stats, xp: after, nations, duelRun };
  const owned = stats.medals ?? {};
  const fresh = MEDALS.filter((medal) => !owned[medal.id] && medal.earned(m, next));
  if (fresh.length) next.medals = { ...owned, ...Object.fromEntries(fresh.map((medal) => [medal.id, now])) };
  saveStats(next);
  return {
    stats: next,
    award: {
      xp,
      gained,
      before,
      after,
      levelsUp: levelOf(after).level - levelOf(before).level,
      medals: fresh,
    },
  };
}
