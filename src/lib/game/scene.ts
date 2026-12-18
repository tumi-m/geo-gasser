import { HIRES_PLATES } from "./hires-plates.ts";
import { PHONE_PLATES } from "./phone-plates.ts";
import type { GeoLocation } from "./types.ts";

const UA = "AtlasDuel/1.0 (https://geo-gasser.vercel.app)";
/**
 * Wikipedia fallback plates fill the viewport and zoom to 2.8x, so they are
 * asked for at least as wide as the bundled plates they stand in for.
 */
const PI_THUMB_SIZE = "2560";

export function wikiTitleFrom(sourceUrl?: string): string | undefined {
  if (!sourceUrl) return undefined;
  try {
    const u = new URL(sourceUrl);
    const marker = "/wiki/";
    const i = u.pathname.indexOf(marker);
    if (i < 0) return undefined;
    return decodeURIComponent(u.pathname.slice(i + marker.length)).replace(/_/g, " ");
  } catch {
    return undefined;
  }
}

export function localScenePath(id: string): string {
  return `/locations/${id}.jpg`;
}

/** Ordered candidates: 360 plate first, then the local still, then stored. */
export function sceneCandidates(loc: Pick<GeoLocation, "id" | "sceneUrl" | "panoUrl">): string[] {
  const url = loc.sceneUrl;
  if (url.startsWith("/generated/")) return [url];
  const urls: string[] = [];
  if (loc.panoUrl) urls.push(loc.panoUrl);
  const local = localScenePath(loc.id);
  if (!urls.includes(local)) urls.push(local);
  if (url && url !== local && !urls.includes(url)) urls.push(url);
  return urls;
}

async function wikiJson(params: Record<string, string>): Promise<Record<string, unknown> | null> {
  const api = new URL("https://en.wikipedia.org/w/api.php");
  api.searchParams.set("action", "query");
  api.searchParams.set("format", "json");
  api.searchParams.set("origin", "*");
  for (const [k, v] of Object.entries(params)) api.searchParams.set(k, v);
  try {
    const res = await fetch(api.toString(), { headers: { "Api-User-Agent": UA } });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function firstThumb(data: Record<string, unknown> | null): string | null {
  const query = data?.query as
    { pages?: Record<string, { thumbnail?: { source?: string } }> } | undefined;
  const pages = query?.pages;
  if (!pages) return null;
  for (const page of Object.values(pages)) {
    if (page.thumbnail?.source) return page.thumbnail.source;
  }
  return null;
}

async function pageImage(page: string): Promise<string | null> {
  const data = await wikiJson({
    redirects: "1",
    prop: "pageimages",
    piprop: "thumbnail",
    pithumbsize: PI_THUMB_SIZE,
    titles: page,
  });
  return firstThumb(data);
}

export async function resolveWikiImage(sourceUrl?: string, title?: string): Promise<string | null> {
  const pages = [...new Set([wikiTitleFrom(sourceUrl), title?.trim()].filter(Boolean) as string[])];
  for (const page of pages) {
    const src = await pageImage(page);
    if (src) return src;
  }
  const search = title?.trim() || wikiTitleFrom(sourceUrl);
  if (!search) return null;
  const data = await wikiJson({
    generator: "search",
    gsrsearch: search,
    gsrlimit: "1",
    prop: "pageimages",
    piprop: "thumbnail",
    pithumbsize: PI_THUMB_SIZE,
  });
  return firstThumb(data);
}

/** The larger companion of a bundled plate, when one ships under hires/. */
export function hiresScenePath(src: string): string | undefined {
  const id = /^\/locations\/([A-Za-z0-9_-]+)\.jpg$/.exec(src)?.[1];
  return id && HIRES_PLATES[id] ? `/locations/hires/${id}.jpg` : undefined;
}

/**
 * How wide a plate is drawn, for the browser's pick from
 * responsiveSceneSrcSet. A phone is told 360 px, a little under the width it
 * really draws the photo at, so that a 3x screen still takes the 1080 px copy
 * (at about 2.8 device pixels per pixel it reads as sharp). The full plate,
 * three to five times the bytes, reached a slow phone 7 to 19 s into a 30 s
 * round. Zooming in still brings the full plate (scene-explorer.tsx).
 */
export const SCENE_SIZES = "(max-width: 640px) 360px, 100vw";

/**
 * Every size a bundled plate ships in: its phone copy, the plate itself and
 * its hires companion, each that exists. Phones take the small copy, large
 * displays may take the original.
 */
export function responsiveSceneSrcSet(src: string): string | undefined {
  const id = /^\/locations\/([A-Za-z0-9_-]+)\.jpg$/.exec(src)?.[1];
  if (!id) return undefined;
  const phone = PHONE_PLATES[id];
  const plate = HIRES_PLATES[id];
  const base = plate?.base ?? phone?.base;
  if (!base) return undefined;
  return [
    phone && `/locations/${id}-${phone.phone}.jpg ${phone.phone}w`,
    `/locations/${id}.jpg ${base}w`,
    plate && `/locations/hires/${id}.jpg ${plate.hires}w`,
  ]
    .filter(Boolean)
    .join(", ");
}
