import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  chipTone,
  duelTone,
  matchTrail,
  soloTone,
  starTone,
  streakTone,
  toneCelebrates,
  trailLabel,
} from "./round-tone.ts";

const score = (roundScore: number, accuracyPoints = roundScore, distanceKm = 10) => ({
  roundScore,
  accuracyPoints,
  distanceKm,
});

describe("round tone", () => {
  it("grades a solo round: perfect, then by stars", () => {
    assert.equal(soloTone(score(5000, 5000, 0.01)), "perfect");
    // Full distance marks are perfect even when the clock kept less.
    assert.equal(soloTone(score(4000, 5000, 0.01)), "perfect");
    assert.equal(soloTone(score(4148)), "great");
    assert.equal(soloTone(score(3000)), "good");
    assert.equal(soloTone(score(1800)), "fair");
    assert.equal(soloTone(score(301)), "miss");
    assert.equal(soloTone(score(0, 0, Number.POSITIVE_INFINITY)), "miss");
  });

  it("grades a solo round summary by its stars", () => {
    assert.deepEqual([3, 2, 1, 0].map(starTone), ["great", "good", "fair", "miss"]);
  });

  it("never celebrates a round the rival took from you", () => {
    assert.equal(duelTone({ winnerId: "b", selfId: "a", markSelf: true }), "loss");
    assert.equal(toneCelebrates("loss"), false);
    assert.equal(duelTone({ winnerId: "a", selfId: "a", markSelf: true }), "great");
    assert.equal(
      duelTone({ winnerId: "a", selfId: "a", markSelf: true, winnerScore: score(5000, 5000, 0.01) }),
      "perfect",
    );
    assert.equal(duelTone({ winnerId: null, selfId: "a", markSelf: true }), "even");
  });

  it("celebrates either winner in pass and play", () => {
    assert.equal(duelTone({ winnerId: "b", selfId: "a", markSelf: false }), "great");
  });

  it("dresses Country Streak and the reveal chip", () => {
    assert.equal(streakTone(true), "good");
    assert.equal(streakTone(true, true), "great");
    assert.equal(streakTone(false, true), "miss");
    assert.equal(chipTone(score(5000, 5000, 0.01)), "perfect");
    assert.equal(chipTone(score(3900)), "great");
    assert.equal(chipTone(score(2100)), "good");
    assert.equal(chipTone(score(301)), "fair");
    assert.equal(chipTone(score(0, 0, Number.POSITIVE_INFINITY)), "miss");
  });

  it("only perfect and great rounds set off the confetti", () => {
    assert.deepEqual(
      (["perfect", "great", "good", "fair", "miss", "loss", "even"] as const).filter(toneCelebrates),
      ["perfect", "great"],
    );
  });
});

describe("match trail", () => {
  it("has one stop per place, played ones by tier", () => {
    const t = matchTrail([4000, 0, 2500], 5);
    assert.deepEqual(t.stops, ["great", "miss", "good", null, null]);
    assert.equal(t.current, 2);
    assert.equal(t.from, 1);
    assert.equal(trailLabel(t), "Places so far: great, miss, good");
  });

  it("shows the ten places that hold the current one in a long match", () => {
    const scores = Array.from({ length: 13 }, () => 5000);
    const t = matchTrail(scores, 40);
    assert.equal(t.stops.length, 10);
    assert.equal(t.from, 11);
    assert.equal(t.current, 2);
    assert.deepEqual(t.stops.slice(0, 4), ["great", "great", "great", null]);
  });

  it("stops at the match's end and copes with an empty history", () => {
    const end = matchTrail(Array.from({ length: 22 }, () => 100), 22);
    assert.equal(end.stops.length, 2);
    assert.equal(end.current, 1);
    const none = matchTrail([], 5);
    assert.equal(none.current, -1);
    assert.equal(none.stops.length, 5);
    assert.equal(trailLabel(none), "No places played yet");
  });

  it("reads a place with no score as a miss", () => {
    assert.deepEqual(matchTrail([undefined, 3000], 2).stops, ["miss", "good"]);
  });
});
