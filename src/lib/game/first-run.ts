import { levelOf } from "./career.ts";
import type { GameSettings } from "./settings.ts";
import type { PlayerStats } from "./stats.ts";

/**
 * What the home page knows about a player's first steps: someone who has
 * never finished a match is shown how the game works (and How to play before
 * their first solo game); everyone else gets their career at a glance.
 */

type FirstRunStats = Pick<PlayerStats, "matchesPlayed" | "streakRuns">;

/** No finished match and no Country Streak run on this device yet. */
export function isNewPlayer(stats: FirstRunStats): boolean {
  return stats.matchesPlayed === 0 && !stats.streakRuns;
}

/** Open the first solo game with How to play: once, and only for a new player. */
export function offerTutorial(settings: Pick<GameSettings, "tutorialSeen">, stats: FirstRunStats): boolean {
  return !settings.tutorialSeen && isNewPlayer(stats);
}

export interface CareerChip {
  kind: "best" | "streak" | "played";
  text: string;
}

export interface CareerBrief {
  level: number;
  title: string;
  /** Share of the way to the next level, 0 to 1. */
  progress: number;
  /** "1,234 XP to level 10" */
  toNext: string;
  chips: CareerChip[];
}

const n = (value: number) => value.toLocaleString("en-US");

/** The returning player's strip: level, progress and the records worth showing. */
export function careerBrief(
  stats: Pick<PlayerStats, "xp" | "personalBest" | "bestCountryStreak" | "matchesPlayed">,
): CareerBrief {
  const lv = levelOf(stats.xp ?? 0);
  const left = Math.max(0, lv.need - lv.into);
  const chips: CareerChip[] = [];
  if (stats.personalBest > 0) chips.push({ kind: "best", text: `Best ${n(stats.personalBest)}` });
  if ((stats.bestCountryStreak ?? 0) > 0) chips.push({ kind: "streak", text: `Streak ${n(stats.bestCountryStreak ?? 0)}` });
  chips.push({ kind: "played", text: `${n(stats.matchesPlayed)} played` });
  return {
    level: lv.level,
    title: lv.title,
    progress: Math.min(1, Math.max(0, lv.progress)),
    toNext: `${n(left)} XP to level ${lv.level + 1}`,
    chips,
  };
}
