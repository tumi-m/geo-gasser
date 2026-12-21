import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import { nationLabel, nationOf, sanitizeAtlas } from "./atlas.ts";
import { getLocation } from "./locations.ts";
import {
  atlasShortLabel,
  HERO_SIZES,
  heroSrcSet,
  isRightPick,
  nextUnsolved,
  warmupAnnouncement,
  warmupRight,
  warmupSummary,
  warmupVerdict,
  WARMUP_PLACES,
} from "./warmup.ts";

describe("home warm-up guess", () => {
  it("asks about real places, with the right country among three", () => {
    for (const place of WARMUP_PLACES) {
      const loc = getLocation(place.id);
      assert.ok(loc, `${place.id} is a known place`);
      assert.equal(nationLabel(nationOf(loc)), place.country, `${place.id} is in ${place.country}`);
      assert.equal(place.options.length, 3);
      assert.equal(new Set(place.options).size, 3, "no repeated options");
      assert.equal(place.options.filter((o) => o === place.country).length, 1);
      assert.equal(place.src, `/locations/${place.id}.jpg`);
    }
  });

  it("ships the phone crop, the laptop copy and the thumbnail of every photo", () => {
    const pub = new URL("../../../public", import.meta.url);
    for (const place of WARMUP_PLACES) {
      for (const file of [place.src, place.phoneSrc, place.midSrc, place.thumbSrc]) {
        assert.ok(existsSync(new URL(`.${file}`, `${pub.href}/`)), `${file} is in public/`);
      }
      assert.equal(place.phoneSrc, `/locations/${place.id}-phone.jpg`);
      assert.equal(place.midSrc, `/locations/${place.id}-1280.jpg`);
      assert.equal(place.thumbSrc, `/locations/${place.id}-thumb.jpg`);
    }
  });

  it("preloads the first photo with the hero's own sources, so it is fetched once", () => {
    const html = readFileSync(new URL("../../../index.html", import.meta.url), "utf8");
    const [first] = WARMUP_PLACES;
    const links = [...html.matchAll(/<link\s[^>]*rel="preload"[^>]*as="image"[^>]*>/g)].map((m) => m[0]);
    const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
    const phone = links.find((l) => attr(l, "media") === "(max-width: 640px)");
    const wide = links.find((l) => attr(l, "media") === "(min-width: 641px)");
    assert.equal(phone && attr(phone, "href"), first.phoneSrc);
    assert.equal(wide && attr(wide, "imagesrcset"), heroSrcSet(first));
    assert.equal(wide && attr(wide, "imagesizes"), HERO_SIZES);
  });

  it("preloads the hero's photo on the home page only", () => {
    const html = readFileSync(new URL("../../../index.html", import.meta.url), "utf8");
    // In a template the links fetch nothing until a script adds them.
    const template = html.match(/<template id="hero-preload">([\s\S]*?)<\/template>/)?.[1] ?? "";
    assert.equal([...template.matchAll(/rel="preload"/g)].length, 2);
    assert.equal([...html.replace(template, "").matchAll(/rel="preload"[^>]*as="image"/g)].length, 0);
    const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("hero-preload"));
    assert.ok(script);
    const added = (pathname: string) => {
      const head: unknown[] = [];
      runInNewContext(script, {
        location: { pathname },
        document: {
          getElementById: (id: string) => (id === "hero-preload" ? { content: { cloneNode: () => "links" } } : null),
          head: { appendChild: (node: unknown) => head.push(node) },
        },
      });
      return head.length;
    };
    assert.equal(added("/"), 1);
    for (const path of ["/party/K7QW3N", "/duel/K7QW3N", "/play", "/duel", "/career"]) assert.equal(added(path), 0, path);
  });

  it("marks a pick right only when it is the photo's country", () => {
    const [wilderness] = WARMUP_PLACES;
    assert.equal(isRightPick(wilderness, "South Africa"), true);
    assert.equal(isRightPick(wilderness, "Australia"), false);
    assert.equal(warmupVerdict(wilderness, "South Africa"), "Spot on.");
    assert.equal(warmupVerdict(wilderness, "Portugal"), "Not quite.");
  });

  it("announces the answer either way", () => {
    const [wilderness] = WARMUP_PLACES;
    assert.equal(warmupAnnouncement(wilderness, "South Africa"), "Correct: Wilderness, South Africa.");
    assert.equal(warmupAnnouncement(wilderness, "Australia"), "Not quite: Wilderness, South Africa.");
  });

  it("goes on to the next photo still to answer, wrapping round", () => {
    assert.equal(nextUnsolved({}, 0, 3), 1);
    assert.equal(nextUnsolved({ 1: "x" }, 0, 3), 2);
    assert.equal(nextUnsolved({ 2: "x" }, 1, 3), 0);
    assert.equal(nextUnsolved({ 0: "x", 2: "x" }, 2, 3), 1);
    assert.equal(nextUnsolved({ 0: "x", 1: "x", 2: "x" }, 1, 3), null);
  });

  it("counts right answers and sums them up", () => {
    const picks = { 0: "South Africa", 1: "Canada", 2: "United States" };
    assert.equal(warmupRight(WARMUP_PLACES, picks), 2);
    assert.equal(warmupRight(WARMUP_PLACES, {}), 0);
    assert.equal(warmupSummary(2, 3), "2 of 3 right. Ready for a real round?");
  });

  it("shortens only the two-country map's name", () => {
    assert.equal(atlasShortLabel(sanitizeAtlas({ preset: "sa-nl" })), "SA × NL");
    assert.equal(atlasShortLabel(sanitizeAtlas({ preset: "world" })), "World");
    assert.equal(atlasShortLabel(sanitizeAtlas({ preset: "za" })), "South Africa");
  });
});
