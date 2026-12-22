#!/usr/bin/env node
/**
 * Draws the pictures a shared link shows: public/og.jpg (1200 x 630) and
 * public/x-banner.jpg (1200 x 264). Run it after the look changes, then raise
 * the `?v=` on both in index.html: chat apps keep a picture by its address.
 *
 *   node scripts/build-link-preview.mjs
 *
 * The photo is the home page's first (loc_78, public domain); the land is
 * Natural Earth's (public domain); the colours are Classic's (src/styles.css
 * and src/lib/map/layers.ts).
 */
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const file = (path) => readFileSync(new URL(`../${path}`, import.meta.url));
const data = (path, type) => `data:${type};base64,${file(path).toString("base64")}`;
const world = JSON.parse(file("src/data/world.json").toString());
const photo = data("public/locations/loc_78.jpg", "image/jpeg");
const overpass = data("public/fonts/overpass-latin-wght-normal.woff2", "font/woff2");
const figtree = data("public/fonts/figtree-latin-wght-normal.woff2", "font/woff2");

const AMSTERDAM = [4.9, 52.37];
const CAPE_TOWN = [18.42, -33.92];
const LIT = { "South Africa": "#2f9468", Netherlands: "#e2642a" };

/** A coast that crosses the 180th meridian carries on past it, not back across the map. */
function unwrap(ring) {
  let turn = 0;
  return ring.map(([lng, lat], i) => {
    const step = i ? lng - ring[i - 1][0] : 0;
    if (Math.abs(step) > 180) turn -= Math.sign(step) * 360;
    return [lng + turn, lat];
  });
}

/** The paper map, `k` pixels to the degree, with `centre` in the middle. */
function map({ width, height, k, centre, pin }) {
  const x = (lng) => +(width / 2 + (lng - centre[0]) * k).toFixed(1);
  const y = (lat) => +(height / 2 - (lat - centre[1]) * k).toFixed(1);
  const land = world.features
    .map(({ properties, geometry }) => {
      const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
      const d = polygons
        .flat()
        .map((ring) => `M${unwrap(ring).map(([lng, lat]) => `${x(lng)} ${y(lat)}`).join("L")}Z`)
        .join("");
      return `<path d="${d}" fill="${LIT[properties.n] ?? "#e2d3b0"}"/>`;
    })
    .join("");
  const lines = [];
  for (let lng = -180; lng <= 180; lng += 10) lines.push(`M${x(lng)} 0V${height}`);
  for (let lat = -80; lat <= 80; lat += 10) lines.push(`M0 ${y(lat)}H${width}`);
  const [ax, ay, cx, cy] = [x(AMSTERDAM[0]), y(AMSTERDAM[1]), x(CAPE_TOWN[0]), y(CAPE_TOWN[1])];
  const arc = `M${ax} ${ay}Q${ax - 13 * k} ${(ay + cy) / 2} ${cx} ${cy}`;
  const marker = (px, py) =>
    `<g transform="translate(${px} ${py}) scale(${pin}) translate(-14 -35)"><path d="M14 35C14 35 3 22.6 3 13a11 11 0 0 1 22 0c0 9.6-11 22-11 22Z" fill="#ff6a1f" stroke="#fff8e6" stroke-width="2.5"/><circle cx="14" cy="13" r="4.5" fill="#04181d"/></g>`;
  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="100%" height="100%" fill="#0f4a5a"/>
    <path d="${lines.join("")}" stroke="#bee8ec" stroke-opacity=".14" fill="none"/>
    <g stroke="#8d7a55" stroke-width="1" stroke-linejoin="round" fill-rule="evenodd">${land}</g>
    <path d="${arc}" fill="none" stroke="#04181d" stroke-width="${pin * 5}" stroke-linecap="round"/>
    <path d="${arc}" fill="none" stroke="#ff6a1f" stroke-width="${pin * 2.6}" stroke-linecap="round"/>
    ${marker(ax, ay)}${marker(cx, cy)}
  </svg>`;
}

const page = ({ width, height, mapWidth, slant, copy, css, ...view }) => `<!doctype html><style>
  @font-face{font-family:Overpass;src:url(${overpass});font-weight:100 900}
  @font-face{font-family:Figtree;src:url(${figtree});font-weight:300 900}
  *{box-sizing:border-box;margin:0}
  body{position:relative;width:${width}px;height:${height}px;overflow:hidden;background:#08262e;color:#fbf3df;font-family:Figtree}
  .photo{position:absolute;inset:0;background:url(${photo}) ${view.photoAt};}
  .shade{position:absolute;inset:0;background:linear-gradient(90deg,#08262eeb 0%,#08262ea6 34%,#08262e26 60%),linear-gradient(0deg,#08262ed9,transparent 45%)}
  .edge,.map{position:absolute;top:0;right:0;height:100%;width:${mapWidth}px;clip-path:polygon(${slant}px 0,100% 0,100% 100%,0 100%)}
  .edge{width:${mapWidth + 8}px;background:#fbf3df}
  .map svg{display:block}
  .copy{position:absolute}
  h1{font:900 100px/.84 Overpass;letter-spacing:-.045em}
  h1 b{display:block;color:#ff6a1f;font-weight:inherit}
  p{font-weight:600;line-height:1.3}
  ${css}
</style><div class="photo"></div><div class="shade"></div><div class="edge"></div>
<div class="map">${map({ width: mapWidth, height, ...view })}</div><div class="copy">${copy}</div>`;

const PICTURES = [
  {
    path: "public/og.jpg",
    width: 1200,
    height: 630,
    mapWidth: 560,
    slant: 90,
    k: 5.7,
    centre: [11, 12],
    pin: 2,
    photoAt: "24% 50% / auto 118%",
    copy: "<h1>ATLAS<b>DUEL</b></h1><p>See a real place.<br>Drop your pin on the map.</p>",
    css: ".copy{left:64px;top:128px}h1{font-size:196px}p{margin-top:30px;font-size:38px}",
  },
  {
    path: "public/x-banner.jpg",
    width: 1200,
    height: 264,
    mapWidth: 500,
    slant: 44,
    k: 2.35,
    centre: [18, 15],
    pin: 1.15,
    photoAt: "50% 55% / 110% auto",
    copy: "<h1>ATLAS<b>DUEL</b></h1><p>See a real place.<br>Drop your pin on the map.</p>",
    css: ".copy{left:48px;top:0;height:100%;display:flex;align-items:center;gap:34px}h1{font-size:104px;padding-top:12px}p{font-size:22px}",
  },
];

const browser = await chromium.launch();
for (const picture of PICTURES) {
  const { path, width, height } = picture;
  const tab = await browser.newPage({ viewport: { width, height } });
  await tab.setContent(page(picture));
  await tab.evaluate(() => document.fonts.ready);
  await tab.screenshot({ path: new URL(`../${path}`, import.meta.url).pathname, type: "jpeg", quality: 88 });
  console.log(path);
}
await browser.close();
