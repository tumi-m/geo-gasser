import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { levelOf } from "./career.ts";
import { careerBrief, isNewPlayer, offerTutorial } from "./first-run.ts";
import { EMPTY_STATS } from "./stats.ts";

describe("first run", () => {
  it("treats a device with no finished match or streak run as new", () => {
    assert.equal(isNewPlayer(EMPTY_STATS), true);
    assert.equal(isNewPlayer({ ...EMPTY_STATS, matchesPlayed: 1 }), false);
    assert.equal(isNewPlayer({ ...EMPTY_STATS, streakRuns: 1 }), false);
  });

  it("offers How to play once, before a new player's first solo game", () => {
    assert.equal(offerTutorial({ tutorialSeen: false }, EMPTY_STATS), true);
    assert.equal(offerTutorial({ tutorialSeen: true }, EMPTY_STATS), false);
    // Players from before the flag existed have played: no tutorial for them.
    assert.equal(offerTutorial({ tutorialSeen: false }, { ...EMPTY_STATS, matchesPlayed: 37 }), false);
  });
});

describe("career strip", () => {
  const returning = { ...EMPTY_STATS, matchesPlayed: 37, personalBest: 21_430, xp: 18_400, bestCountryStreak: 12 };

  it("says how far the next level is, from the career's own levels", () => {
    const brief = careerBrief(returning);
    const lv = levelOf(18_400);
    assert.equal(brief.level, lv.level);
    assert.equal(brief.title, lv.title);
    assert.equal(brief.toNext, `${(lv.need - lv.into).toLocaleString("en-US")} XP to level ${lv.level + 1}`);
    assert.ok(brief.progress > 0 && brief.progress < 1);
  });

  it("shows best, streak and matches played, and skips records not yet set", () => {
    assert.deepEqual(
      careerBrief(returning).chips.map((c) => c.text),
      ["Best 21,430", "Streak 12", "37 played"],
    );
    assert.deepEqual(
      careerBrief({ ...EMPTY_STATS, matchesPlayed: 1 }).chips.map((c) => c.kind),
      ["played"],
    );
  });

  it("starts a fresh career at level 1 with an empty bar", () => {
    const brief = careerBrief(EMPTY_STATS);
    assert.equal(brief.level, 1);
    assert.equal(brief.progress, 0);
  });
});
