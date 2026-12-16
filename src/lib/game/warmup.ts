import { atlasLabel, sanitizeAtlas, type AtlasSpec } from "./atlas.ts";

/**
 * The home page's warm-up: each featured photo is a three-way country guess.
 * The place is named only after the player has answered, so the home page
 * never prints an answer before a guess.
 */
export interface WarmupPlace {
  /** The location's id, so a revealed place can go to the back of the deal. */
  id: string;
  src: string;
  name: string;
  country: string;
  note: string;
  source: string;
  /** Fixed order; the right country is exactly one of them. */
  options: readonly [string, string, string];
  /** The photo's colours as a gradient, shown until the photo has loaded. */
  ph: string;
}

export const WARMUP_PLACES: readonly WarmupPlace[] = [
  {
    id: "loc_78",
    src: "/locations/loc_78.jpg",
    name: "Wilderness",
    country: "South Africa",
    note: "Where the coastline keeps going.",
    source: "https://en.wikipedia.org/wiki/Wilderness,_South_Africa",
    options: ["Portugal", "South Africa", "Australia"],
    ph: "linear-gradient(180deg,#56708c 0%,#2f6474 46%,#8a7a5c 60%,#27351f 100%)",
  },
  {
    id: "loc_118",
    src: "/locations/loc_118.jpg",
    name: "The Matterhorn",
    country: "Switzerland",
    note: "A different kind of high score.",
    source: "https://en.wikipedia.org/wiki/Matterhorn",
    options: ["Switzerland", "New Zealand", "Canada"],
    ph: "linear-gradient(160deg,#2c4a8c 0%,#5b7fc0 45%,#dfe6f2 60%,#1d2f5e 100%)",
  },
  {
    id: "loc_105",
    src: "/locations/loc_105.jpg",
    name: "San Francisco",
    country: "United States",
    note: "Find the familiar. Discover the unexpected.",
    source: "https://en.wikipedia.org/wiki/Golden_Gate_Bridge",
    options: ["Portugal", "Japan", "United States"],
    ph: "linear-gradient(180deg,#6f7f8f 0%,#8a6a55 45%,#3c4a50 100%)",
  },
];

/** Answers so far, by photo index. A photo with no entry is still a question. */
export type WarmupPicks = Readonly<Record<number, string>>;

export function isRightPick(place: Pick<WarmupPlace, "country">, pick: string): boolean {
  return pick === place.country;
}

export function warmupRight(places: readonly Pick<WarmupPlace, "country">[], picks: WarmupPicks): number {
  return places.reduce((n, place, i) => n + (picks[i] !== undefined && isRightPick(place, picks[i]) ? 1 : 0), 0);
}

/** The next photo still to answer after `from`, wrapping round; null once all are answered. */
export function nextUnsolved(picks: WarmupPicks, from: number, total: number): number | null {
  for (let step = 1; step <= total; step++) {
    const i = (from + step) % total;
    if (picks[i] === undefined) return i;
  }
  return null;
}

export function warmupVerdict(place: Pick<WarmupPlace, "country">, pick: string): string {
  return isRightPick(place, pick) ? "Spot on." : "Not quite.";
}

/** What a screen reader hears once a photo is answered. */
export function warmupAnnouncement(place: Pick<WarmupPlace, "name" | "country">, pick: string): string {
  return `${isRightPick(place, pick) ? "Correct" : "Not quite"}: ${place.name}, ${place.country}.`;
}

export function warmupSummary(right: number, total: number): string {
  return `${right} of ${total} right. Ready for a real round?`;
}

/** The map's name, short enough for a chip: the original two-country map gets its initials. */
export function atlasShortLabel(spec: AtlasSpec): string {
  return sanitizeAtlas(spec).preset === "sa-nl" ? "SA × NL" : atlasLabel(spec);
}
