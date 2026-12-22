#!/usr/bin/env node
/**
 * Draws the app's icons from one mark, the compass of the wordmark: the
 * browser tab (favicon.svg), the iPhone home screen (icon-180.png) and
 * installed apps (icon-192.png, icon-512.png, and icon-maskable-512.png with
 * room for Android to cut its own shape).
 *
 *   node scripts/build-icons.mjs
 */
import { writeFileSync } from "node:fs";
import { chromium } from "playwright";

const out = (name) => new URL(`../public/${name}`, import.meta.url);
const SEA = "#08262e";
const PAPER = "#fbf3df";
const ORANGE = "#ff6a1f";

/** The compass on its ground; `size` is the ring's share of the icon, `corner` its rounding. */
const icon = ({ size, corner }) => {
  const s = (64 * size) / 24;
  const at = 32 - 12 * s;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="${corner}" fill="${SEA}"/>
  <g transform="translate(${at.toFixed(2)} ${at.toFixed(2)}) scale(${s.toFixed(4)})">
    <circle cx="12" cy="12" r="10" fill="none" stroke="${PAPER}" stroke-width="2.2"/>
    <path d="M17.2 6.8 14.1 14.1 9.9 9.9Z" fill="${ORANGE}"/>
    <path d="M6.8 17.2 9.9 9.9 14.1 14.1Z" fill="${PAPER}"/>
  </g>
</svg>
`;
};

writeFileSync(out("favicon.svg"), icon({ size: 0.9, corner: 14 }));

const browser = await chromium.launch();
const PICTURES = [
  // iPhones round the corners themselves, so the ground is a full square.
  ["icon-180.png", 180, { size: 0.76, corner: 0 }],
  ["icon-192.png", 192, { size: 0.84, corner: 14 }],
  ["icon-512.png", 512, { size: 0.84, corner: 14 }],
  ["icon-maskable-512.png", 512, { size: 0.62, corner: 0 }],
];
for (const [name, px, look] of PICTURES) {
  const tab = await browser.newPage({ viewport: { width: px, height: px } });
  await tab.setContent(`<style>body{margin:0}svg{display:block;width:${px}px}</style>${icon(look)}`);
  await tab.screenshot({ path: out(name).pathname, omitBackground: true });
  console.log(name);
}
await browser.close();
