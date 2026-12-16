import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nationLabel, nationOf, sanitizeAtlas } from "./atlas.ts";
import { getLocation } from "./locations.ts";
import {
  atlasShortLabel,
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
