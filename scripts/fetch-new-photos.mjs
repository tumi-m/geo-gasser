#!/usr/bin/env node
/**
 * Photos for the places in src/lib/game/new-locations.ts, from Wikimedia
 * Commons. For each place it gathers candidates from the place's Commons
 * category, a Commons search and a geosearch around the coordinates, keeps
 * large landscape photos under free licences (CC BY, CC BY-SA, CC0, public
 * domain), prefers Featured/Quality images, and saves:
 *
 *   public/locations/<id>.jpg           1920 px, the plate a round opens on
 *   public/locations/hires/<id>.jpg     3840 px companion for zooming in
 *   public/locations/views/<id>-2.jpg   up to two more viewpoints (1920 px)
 *
 * then records author and licence in src/lib/game/photo-manifest.ts, which is
 * what switches a place on. Re-runs skip places already in the manifest.
 *
 *   node --experimental-strip-types scripts/fetch-new-photos.mjs [loc_150 …]
 *   node --experimental-strip-types scripts/fetch-new-photos.mjs --views
 *   node --experimental-strip-types scripts/fetch-new-photos.mjs --upgrade
 *   node --experimental-strip-types scripts/fetch-new-photos.mjs --unfit
 *   node scripts/build-hires-manifest.mjs
 *
 * --views gives every existing place up to two more viewpoints (its plate
 * stays); --upgrade replaces existing plates narrower than 1400 px with a
 * sharper photo of the same place; --unfit replaces the plates listed in
 * src/lib/game/photo-review.ts (animal close-ups, plaques, AI images), which
 * puts those places back in the photo pool. All record credits in
 * PHOTO_EXTRAS.
 *
 * Review the photos before shipping: a script cannot tell a fine view from a
 * badly framed one, and a photo must not show the place's name.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { stripMetadata } from "./strip-photo-metadata.mjs";

const { NEW_LOCATIONS, NEW_LOCATION_SOURCES } = await import("../src/lib/game/new-locations.ts");
const { enabledLocations } = await import("../src/lib/game/locations.ts");
const { UNFIT_PHOTOS } = await import("../src/lib/game/photo-review.ts");

const API = "https://commons.wikimedia.org/w/api.php";
const UA = { "User-Agent": "AtlasDuel-photos/1.0 (https://github.com/tumi-m/geo-gasser)" };
const MANIFEST = "src/lib/game/photo-manifest.ts";
const BASE_W = 1920;
const HIRES_W = 3840;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const EXCLUDE =
  /\b(map|plan|logo|diagram|interior|inside|night|aerial|drone|panorama|drawing|painting|sign|plaque|museum|ticket|menu|coat of arms|flag|postcard|engraving|lithograph|sketch|model|detail|closeup|close-up|macro|selfie|portrait|people|guard|soldier|wedding|black and white|monochrome|sepia|infrared|hdr|birds?|gulls?|seagulls?|hornbills?|eagle|owl|heron|pigeon|insect|butterfly|elephant|gazelle|antelope|impala|giraffe|zebra|rhino|lion|leopard|monkey|baboon)\b/i;
const FREE = /^(cc[ -]by(-sa)?([ -][\d.]+)?|cc0|public domain|pd)/i;

async function api(params) {
  const q = new URLSearchParams({ format: "json", formatversion: "2", ...params });
  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt) await sleep(2000 * 2 ** attempt);
    try {
      const res = await fetch(`${API}?${q}`, { headers: UA });
      if (res.status === 429 || res.status >= 500) continue;
      const text = await res.text();
      if (text.startsWith("You are making")) continue;
      return JSON.parse(text);
    } catch {
      /* retry */
    }
  }
  throw new Error(`Commons API failed: ${q.get("generator") ?? q.get("list")}`);
}

const INFO = {
  prop: "imageinfo|categories|coordinates",
  iiprop: "url|size|mime|extmetadata",
  iiurlwidth: String(BASE_W),
  clcategories:
    "Category:Featured pictures on Wikimedia Commons|Category:Quality images|Category:Valued images",
  cllimit: "max",
  colimit: "max",
};

async function candidates(loc) {
  const article = loc.sourceUrl?.match(/\/wiki\/(.+)$/)?.[1];
  const category =
    NEW_LOCATION_SOURCES[loc.id] ??
    (article ? decodeURIComponent(article).replace(/_/g, " ") : loc.title);
  const queries = [
    {
      generator: "categorymembers",
      gcmtitle: `Category:${category}`,
      gcmtype: "file",
      gcmlimit: "200",
    },
    {
      generator: "search",
      gsrsearch: `${loc.title} ${loc.city ?? ""} filetype:bitmap`,
      gsrnamespace: "6",
      gsrlimit: "60",
    },
    {
      generator: "geosearch",
      ggscoord: `${loc.latitude}|${loc.longitude}`,
      ggsradius: "600",
      ggsnamespace: "6",
      ggslimit: "80",
    },
  ];
  const pages = new Map();
  for (const q of queries) {
    const data = await api({ action: "query", ...q, ...INFO });
    for (const page of data.query?.pages ?? []) pages.set(page.title, page);
    await sleep(400);
  }
  return [...pages.values()];
}

function plain(html = "") {
  return html
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function km(a, b) {
  const R = 6371;
  const toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR;
  const dLon = (b.lon - a.lon) * toR;
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function score(page, loc) {
  const info = page.imageinfo?.[0];
  if (!info || info.mime !== "image/jpeg") return null;
  const { width: w, height: h } = info;
  if (w < 2200 || h < 1200) return null;
  const aspect = w / h;
  if (aspect < 1.25 || aspect > 2.4) return null;
  if (EXCLUDE.test(page.title)) return null;
  const meta = info.extmetadata ?? {};
  const licence = plain(meta.LicenseShortName?.value);
  if (!FREE.test(licence) || /\b(nc|nd)\b/i.test(licence)) return null;
  const camera = page.coordinates?.[0];
  if (
    camera &&
    km({ lat: camera.lat, lon: camera.lon }, { lat: loc.latitude, lon: loc.longitude }) > 4
  )
    return null;
  const cats = (page.categories ?? []).map((c) => c.title);
  let s = Math.log2(w * h);
  if (cats.some((c) => c.includes("Featured"))) s += 4;
  if (cats.some((c) => c.includes("Quality"))) s += 2.5;
  if (cats.some((c) => c.includes("Valued"))) s += 1;
  s -= Math.abs(aspect - 16 / 9) * 2;
  return {
    s,
    page,
    info,
    camera,
    artist: plain(meta.Artist?.value) || "Unknown author",
    licence,
  };
}

async function download(url, path) {
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt) await sleep(3000 * attempt);
    const res = await fetch(url, { headers: UA });
    if (res.ok) {
      // Commons thumbnails keep some EXIF; the game serves none (see the script).
      writeFileSync(path, stripMetadata(Buffer.from(await res.arrayBuffer())));
      return true;
    }
  }
  return false;
}

const thumbAt = (thumbUrl, width) => thumbUrl.replace(/\/\d+px-/, `/${width}px-`);

// ── Manifest in and out ──────────────────────────────────────────────────────
const manifestSrc = readFileSync(MANIFEST, "utf8");
const block = (name) => new RegExp(`${name}: Record<string, [^=]+> = (\\{[\\s\\S]*?\\});`);
const newPhotos = JSON.parse(manifestSrc.match(block("NEW_PHOTOS"))?.[1] ?? "{}");
const extras = JSON.parse(manifestSrc.match(block("PHOTO_EXTRAS"))?.[1] ?? "{}");

function writeManifest() {
  let out = manifestSrc;
  for (const [name, value] of [
    ["NEW_PHOTOS", newPhotos],
    ["PHOTO_EXTRAS", extras],
  ]) {
    out = out.replace(block(name), (m, body) => m.replace(body, JSON.stringify(value, null, 2)));
  }
  writeFileSync(MANIFEST, out);
}

for (const dir of ["public/locations", "public/locations/hires", "public/locations/views"])
  mkdirSync(dir, { recursive: true });

const args = process.argv.slice(2);
const mode = args.includes("--views") ? "views" : args.includes("--upgrade") || args.includes("--unfit") ? "upgrade" : "new";
const only = new Set(args.filter((a) => !a.startsWith("--")));
if (args.includes("--unfit")) for (const id of Object.keys(UNFIT_PHOTOS)) only.add(id);

const credit = (p) => `${p.artist} (${p.licence})`;
const plateWidth = (id) => {
  try {
    const buf = readFileSync(`public/locations/${id}.jpg`);
    // Walk JPEG markers to the first SOF frame for the width.
    for (let i = 2; i < buf.length;) {
      const marker = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return buf.readUInt16BE(i + 7);
      i += 2 + len;
    }
  } catch {
    /* missing */
  }
  return 0;
};

let todo;
if (mode === "new")
  todo = NEW_LOCATIONS.filter((l) => (only.size ? only.has(l.id) : !newPhotos[l.id]));
else {
  const existing = enabledLocations().filter(
    (l) => !newPhotos[l.id] && l.sceneUrl.startsWith("/locations/"),
  );
  todo = existing.filter((l) =>
    only.size
      ? only.has(l.id)
      : mode === "views"
        ? !extras[l.id]?.views
        : !extras[l.id]?.source && plateWidth(l.id) < 1400,
  );
}
console.log(`${mode}: ${todo.length} places`);

function pickViews(main, rest, n) {
  // Other photographers, or the same one from somewhere else.
  const views = [];
  for (const p of rest) {
    if (views.length === n) break;
    const far =
      main?.camera && p.camera
        ? km(
            { lat: main.camera.lat, lon: main.camera.lon },
            { lat: p.camera.lat, lon: p.camera.lon },
          ) > 0.05
        : true;
    if (!main || p.artist !== main.artist || far) views.push(p);
  }
  return views;
}

async function saveViews(loc, views) {
  const used = [];
  for (const v of views) {
    if (await download(v.info.thumburl, `public/locations/views/${loc.id}-${used.length + 2}.jpg`))
      used.push(v);
    await sleep(300);
  }
  return used;
}

for (const loc of todo) {
  let picks;
  try {
    picks = (await candidates(loc))
      .map((p) => score(p, loc))
      .filter(Boolean)
      .sort((a, b) => b.s - a.s);
  } catch (e) {
    console.log(`${loc.id} ${loc.title}: ${e.message}`);
    continue;
  }
  if (!picks.length) {
    console.log(`${loc.id} ${loc.title}: no usable photo`);
    continue;
  }

  if (mode === "views") {
    // The plate stays; two more angles join it.
    const used = await saveViews(loc, pickViews(null, picks, 2));
    if (!used.length) continue;
    extras[loc.id] = {
      ...extras[loc.id],
      attribution: `${(extras[loc.id]?.attribution ?? loc.attribution).replace(/\s*More views:.*$/, "")} More views: ${used.map(credit).join(" · ")}, Wikimedia Commons.`,
      views: used.length,
    };
    writeManifest();
    console.log(`${loc.id} ${loc.title}: +${used.length} views`);
    await sleep(600);
    continue;
  }

  const [main, ...rest] = picks;
  if (!(await download(main.info.thumburl, `public/locations/${loc.id}.jpg`))) {
    console.log(`${loc.id} ${loc.title}: download failed`);
    continue;
  }
  if (main.info.width >= 3200)
    await download(thumbAt(main.info.thumburl, HIRES_W), `public/locations/hires/${loc.id}.jpg`);
  const used = [main, ...(await saveViews(loc, pickViews(main, rest, 2)))];
  // Every photographer whose picture is shown gets credited.
  const entry = {
    attribution:
      used.length === 1
        ? `Photo: ${main.artist}, Wikimedia Commons, ${main.licence}.`
        : `Photos: ${used.map(credit).join(" · ")}, Wikimedia Commons.`,
    source: main.info.descriptionurl,
    views: used.length - 1,
  };
  if (mode === "new") newPhotos[loc.id] = entry;
  else extras[loc.id] = entry;
  writeManifest();
  console.log(
    `${loc.id} ${loc.title}: ${main.page.title} (${main.info.width}px) + ${used.length - 1} views`,
  );
  await sleep(600);
}

console.log(
  `manifest: ${Object.keys(newPhotos).length} new places, ${Object.keys(extras).length} upgraded`,
);
