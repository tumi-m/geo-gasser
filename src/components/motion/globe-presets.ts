import type { AtlasSpec } from "@/lib/game";
import type { GlobePlace } from "./dot-globe";

/**
 * What the dotted globe shows for an atlas: where it turns, which countries
 * glow, and the arcs it flies. Built from the atlas alone, never a question.
 */
const ZA: GlobePlace = { lat: -29, lon: 24.7, color: "#4fbf8b", halo: 9 };
const NL: GlobePlace = { lat: 52.2, lon: 5.3, color: "#e07a43", halo: 3.2 };
const HUBS: GlobePlace[] = [
  { lat: 51.5, lon: -0.1, color: "#ff5500" },
  { lat: 40.7, lon: -74, color: "#ff5500" },
  { lat: -22.9, lon: -43.2, color: "#ff5500" },
  { lat: 35.7, lon: 139.7, color: "#ff5500" },
  { lat: -33.9, lon: 151.2, color: "#ff5500" },
  { lat: 30, lon: 31.2, color: "#ff5500" },
];

export function globeForAtlas(spec: AtlasSpec | undefined): {
  focus?: { lat: number; lon: number };
  places: GlobePlace[];
  arcs: [number, number][];
} {
  const preset = spec?.preset ?? "sa-nl";
  if (preset === "za")
    return {
      focus: { lat: -29, lon: 24.7 },
      places: [
        ZA,
        { lat: -33.9, lon: 18.4, color: "#ff5500" },
        { lat: -26.2, lon: 28, color: "#ff5500" },
        { lat: -29.9, lon: 31, color: "#ff5500" },
      ],
      arcs: [
        [1, 2],
        [2, 3],
        [3, 1],
      ],
    };
  if (preset === "nl") return { focus: { lat: 52.2, lon: 5.3 }, places: [NL], arcs: [] };
  if (preset === "sa-nl")
    return {
      focus: { lat: 12, lon: 15 },
      places: [ZA, NL],
      arcs: [
        [0, 1],
        [1, 0],
      ],
    };
  if (preset === "mix")
    return {
      places: [ZA, NL, ...HUBS],
      arcs: [
        [0, 1],
        [1, 3],
        [0, 5],
        [1, 4],
        [0, 2],
        [1, 6],
      ],
    };
  return {
    places: HUBS,
    arcs: [
      [0, 1],
      [1, 2],
      [2, 5],
      [5, 3],
      [3, 4],
      [4, 0],
    ],
  };
}

/**
 * A map card's thumbnail. A single country is seen up close (South Africa
 * at 2.2x, the Netherlands at 3x) with only its own glow, since city markers
 * would cover it at 48px; the Netherlands glows a little wider so its few
 * dots read. Mix turns to the Atlantic, so it shows more than SA x NL does.
 * Countries (custom) is the world; the card adds its own plus badge.
 */
export function globeThumbForAtlas(preset: AtlasSpec["preset"]): ReturnType<typeof globeForAtlas> & {
  zoom: number;
  markerScale: number;
} {
  if (preset === "za") return { focus: { lat: ZA.lat, lon: ZA.lon }, places: [ZA], arcs: [], zoom: 2.2, markerScale: 0.6 };
  if (preset === "nl")
    return { focus: { lat: NL.lat, lon: NL.lon }, places: [{ ...NL, halo: 5 }], arcs: [], zoom: 3, markerScale: 0.6 };
  const globe = globeForAtlas({ preset, nations: [] });
  if (preset === "mix") return { ...globe, focus: { lat: 18, lon: -22 }, zoom: 1, markerScale: 0.5 };
  return { ...globe, zoom: 1, markerScale: 0.5 };
}
