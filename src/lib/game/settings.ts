import { DEFAULT_ATLAS, sanitizeAtlas, type AtlasSpec } from "./atlas.ts";
import { isDuelRule, isMovementRule } from "./rules.ts";
import type { DuelRule, MovementRule } from "./types.ts";
import {
  isMatchLengthId,
  isTimeDifficulty,
  type MatchLengthId,
  type TimeDifficulty,
} from "./timer.ts";

const KEY = "atlas-duel-settings-v3";

/** The app's two looks: Classic (default) and Mono (src/themes/). */
export type ThemeId = "classic" | "mono";

export function isThemeId(value: unknown): value is ThemeId {
  return value === "classic" || value === "mono";
}

export interface GameSettings {
  displayName: string;
  avatarId: string;
  master: number;
  music: number;
  sfx: number;
  muted: boolean;
  reducedMotion: boolean;
  cameraShake: boolean;
  highContrast: boolean;
  theme: ThemeId;
  /** How much you may move in a scene: Moving, No move or NMPZ. */
  movement: MovementRule;
  /** How a duel is won: highest total, or the last one with health left. */
  duelRule: DuelRule;
  photoFit: "cover" | "contain";
  /**
   * Set once the player picks a fit themselves. Before that the photo fills
   * the frame (drag to look around): the old default showed the whole photo
   * small with bars, and cannot be told apart from a deliberate choice.
   */
  photoFitChosen?: boolean;
  showHints: boolean;
  difficulty: TimeDifficulty;
  matchLength: MatchLengthId;
  atlas: AtlasSpec;
  /** The first-play "what should we call you?" prompt has been answered or skipped. */
  namePrompted: boolean;
  /** How to play has been shown (or skipped) once; the first solo game no longer opens with it. */
  tutorialSeen: boolean;
}

export const DEFAULT_SETTINGS: GameSettings = {
  displayName: "Traveler",
  avatarId: "atlas",
  master: 0.8,
  music: 0.35,
  sfx: 0.8,
  muted: false,
  reducedMotion: false,
  cameraShake: true,
  highContrast: false,
  theme: "classic",
  movement: "moving",
  duelRule: "points",
  photoFit: "cover",
  showHints: true,
  difficulty: "medium",
  matchLength: "escape",
  atlas: DEFAULT_ATLAS,
  namePrompted: false,
  tutorialSeen: false,
};

export function loadSettings(): GameSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw =
      localStorage.getItem(KEY) ??
      localStorage.getItem("atlas-duel-settings-v2") ??
      localStorage.getItem("atlas-duel-settings-v1");
    if (!raw) {
      const prefers = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      return { ...DEFAULT_SETTINGS, reducedMotion: !!prefers, cameraShake: !prefers };
    }
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return {
      ...DEFAULT_SETTINGS,
      // Only fields of the kind this version expects: a volume saved as text
      // or a name saved as a number would break the screen that reads it.
      ...Object.fromEntries(
        Object.entries(parsed).filter(([key, value]) => {
          const usual = DEFAULT_SETTINGS[key as keyof GameSettings];
          return usual === undefined || typeof value === typeof usual;
        }),
      ),
      photoFit: parsed.photoFitChosen && parsed.photoFit === "contain" ? "contain" : "cover",
      showHints: typeof parsed.showHints === "boolean" ? parsed.showHints : true,
      theme: isThemeId(parsed.theme) ? parsed.theme : DEFAULT_SETTINGS.theme,
      movement: isMovementRule(parsed.movement) ? parsed.movement : DEFAULT_SETTINGS.movement,
      duelRule: isDuelRule(parsed.duelRule) ? parsed.duelRule : DEFAULT_SETTINGS.duelRule,
      difficulty: isTimeDifficulty(parsed.difficulty)
        ? parsed.difficulty
        : DEFAULT_SETTINGS.difficulty,
      matchLength: isMatchLengthId(parsed.matchLength)
        ? parsed.matchLength
        : DEFAULT_SETTINGS.matchLength,
      atlas: sanitizeAtlas(parsed.atlas),
      namePrompted:
        parsed.namePrompted === true ||
        (typeof parsed.displayName === "string" && parsed.displayName !== DEFAULT_SETTINGS.displayName),
      tutorialSeen: parsed.tutorialSeen === true,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: GameSettings) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* Private browsing can disable storage. */
  }
}
