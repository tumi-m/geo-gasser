import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  levelOf,
  matchXp,
  medalDue,
  medalProgress,
  medalShelf,
  MEDALS,
  nextTitle,
  recordCareer,
  TITLE_STEPS,
  titleFor,
  titleRouteLine,
  totalXp,
  xpForLevel,
  xpToNext,
  type MatchSummary,
} from "./career.ts";
import { START_HEALTH } from "./rules.ts";
import { EMPTY_STATS, type PlayerStats } from "./stats.ts";

const solo = (over: Partial<MatchSummary> = {}): MatchSummary => ({
  kind: "solo",
  score: 12_000,
  won: false,
  places: 5,
  rightCountries: 3,
  perfect: 0,
  closestKm: 40,
  fastestAccurateMs: null,
  movement: "moving",
  nations: ["ZA", "NL"],
  ...over,
});

describe("career experience", () => {
  it("pays 10 a place and 1 per 100 points", () => {
    const lines = matchXp(solo());
    assert.deepEqual(lines, [
      { label: "5 places", xp: 50 },
      { label: "Points", xp: 120 },
    ]);
    assert.equal(totalXp(lines), 170);
  });

  it("pays 100 for a duel win, and nothing extra for a loss", () => {
    assert.equal(totalXp(matchXp(solo({ kind: "duel", opponent: "bot", won: true }))), 270);
    assert.equal(totalXp(matchXp(solo({ kind: "duel", opponent: "bot", won: false }))), 170);
  });

  it("pays a streak per right country, not per point", () => {
    const lines = matchXp(solo({ kind: "streak", places: 8, run: 7, score: 30_000 }));
    assert.deepEqual(lines, [
      { label: "8 places", xp: 80 },
      { label: "7 countries", xp: 175 },
    ]);
  });

  it("adds 10% on No move and 25% on NMPZ", () => {
    assert.deepEqual(matchXp(solo({ movement: "no-move" })).at(-1), { label: "No move", xp: 17 });
    assert.deepEqual(matchXp(solo({ movement: "nmpz" })).at(-1), { label: "NMPZ", xp: 43 });
  });
});

describe("career levels", () => {
  it("takes 300 XP to reach level 2, then 100 more each level", () => {
    assert.equal(xpForLevel(1), 0);
    assert.equal(xpForLevel(2), 300);
    assert.equal(xpForLevel(3), 700);
    assert.equal(xpToNext(3), 500);
    assert.equal(xpForLevel(4) - xpForLevel(3), xpToNext(3));
  });

  it("knows where an XP total sits", () => {
    assert.deepEqual(levelOf(0), { level: 1, title: "Tourist", into: 0, need: 300, progress: 0 });
    const l = levelOf(850);
    assert.equal(l.level, 3);
    assert.equal(l.into, 150);
    assert.equal(l.need, 500);
    assert.equal(levelOf(xpForLevel(10)).level, 10);
    assert.equal(levelOf(xpForLevel(10) - 1).level, 9);
  });

  it("names the levels", () => {
    assert.equal(titleFor(1), "Tourist");
    assert.equal(titleFor(3), "Backpacker");
    assert.equal(titleFor(9), "Explorer");
    assert.equal(titleFor(10), "Navigator");
    assert.equal(titleFor(45), "Atlas");
  });
});

describe("career medals", () => {
  it("has unique ids and a hint for each", () => {
    assert.equal(new Set(MEDALS.map((m) => m.id)).size, MEDALS.length);
    assert.ok(MEDALS.every((m) => m.hint.endsWith(".")));
  });

  it("gives First steps for the first match, once", () => {
    const first = recordCareer(EMPTY_STATS, solo(), 1);
    assert.deepEqual(
      first.award.medals.map((m) => m.id),
      ["first-steps"],
    );
    assert.equal(first.stats.medals?.["first-steps"], 1);
    const second = recordCareer(first.stats, solo(), 2);
    assert.deepEqual(second.award.medals, []);
    assert.equal(second.stats.medals?.["first-steps"], 1);
  });

  it("gives match medals from what the match did", () => {
    const { award } = recordCareer(
      EMPTY_STATS,
      solo({ score: 21_000, perfect: 1, closestKm: 0.4, rightCountries: 5, fastestAccurateMs: 8000, movement: "nmpz" }),
    );
    const ids = award.medals.map((m) => m.id);
    for (const id of ["sharpshooter", "perfect-read", "clean-sweep", "twenty-thousand", "quick-draw", "purist"])
      assert.ok(ids.includes(id), id);
  });

  it("knows a health duel won untouched", () => {
    const won = solo({ kind: "duel", opponent: "bot", health: true, won: true, healthLeft: START_HEALTH });
    const ids = recordCareer(EMPTY_STATS, won).award.medals.map((m) => m.id);
    assert.ok(ids.includes("knockout") && ids.includes("untouched") && ids.includes("beat-grok"));
    const scraped = recordCareer(EMPTY_STATS, { ...won, healthLeft: 1200 }).award.medals.map((m) => m.id);
    assert.ok(scraped.includes("knockout") && !scraped.includes("untouched"));
  });

  it("counts duels won in a row, ignoring solo matches between", () => {
    let stats: PlayerStats = EMPTY_STATS;
    const win = solo({ kind: "duel", opponent: "online", won: true });
    stats = recordCareer(stats, win).stats;
    stats = recordCareer(stats, solo()).stats;
    stats = recordCareer(stats, win).stats;
    const third = recordCareer(stats, win);
    assert.equal(third.stats.duelRun, 3);
    assert.ok(third.award.medals.some((m) => m.id === "hat-trick"));
    assert.equal(recordCareer(third.stats, { ...win, won: false }).stats.duelRun, 0);
  });

  it("collects countries seen without repeats", () => {
    let stats: PlayerStats = EMPTY_STATS;
    stats = recordCareer(stats, solo({ nations: ["za", "NL", "FR"] })).stats;
    stats = recordCareer(stats, solo({ nations: ["FR", "JP"] })).stats;
    assert.deepEqual(stats.nations, ["FR", "JP", "NL", "ZA"]);
    const many = recordCareer(stats, solo({ nations: ["A1", "A2", "A3", "A4", "A5", "A6"] }));
    assert.ok(many.award.medals.some((m) => m.id === "stamped"));
  });

  it("reports levels gained", () => {
    const { award } = recordCareer({ ...EMPTY_STATS, xp: 290 }, solo());
    assert.equal(award.before, 290);
    assert.equal(award.after, 460);
    assert.equal(award.levelsUp, 1);
  });
});

describe("career in a party", () => {
  const party = (place: number, of: number, over: Partial<MatchSummary> = {}): MatchSummary =>
    solo({ kind: "duel", opponent: "online", party: { place, of }, won: place === 1, ...over });

  it("pays for each player beaten, and for winning", () => {
    assert.deepEqual(matchXp(party(1, 8)).slice(2), [
      { label: "Beat 7 players", xp: 84 },
      { label: "Party win", xp: 60 },
    ]);
    assert.deepEqual(matchXp(party(7, 8)).slice(2), [{ label: "Beat 1 player", xp: 12 }]);
    assert.equal(matchXp(party(8, 8)).length, 2, "last place earns the places and points only");
    // Two players level in last place of three share 2nd and beat nobody.
    assert.equal(matchXp(party(2, 3, { party: { place: 2, of: 3, beaten: 0 } })).length, 2);
    assert.deepEqual(matchXp(party(1, 3, { party: { place: 1, of: 3, beaten: 2 } }))[2], { label: "Beat 2 players", xp: 24 });
  });

  it("has its own medals and leaves duel ones alone", () => {
    const win = recordCareer(EMPTY_STATS, party(1, 12)).award.medals.map((m) => m.id);
    assert.ok(win.includes("life-of-the-party") && win.includes("full-house"));
    assert.ok(!win.includes("head-to-head"));
    const small = recordCareer(EMPTY_STATS, party(1, 3)).award.medals.map((m) => m.id);
    assert.ok(!small.includes("life-of-the-party") && !small.includes("full-house"));
    assert.equal(recordCareer({ ...EMPTY_STATS, duelRun: 2 }, party(1, 5)).stats.duelRun, 2);
  });
});

describe("career title route", () => {
  it("lists the eight titles in order, and titleFor agrees with it", () => {
    assert.deepEqual(
      TITLE_STEPS.map((t) => t.title),
      ["Tourist", "Backpacker", "Explorer", "Navigator", "Pathfinder", "Cartographer", "Globetrotter", "Atlas"],
    );
    for (const step of TITLE_STEPS) assert.equal(titleFor(step.level), step.title);
  });

  it("names the next title and the levels left to it", () => {
    assert.deepEqual(nextTitle(8), { level: 10, title: "Navigator" });
    assert.equal(titleRouteLine(8), "Navigator at level 10 · 2 levels to go");
    assert.equal(titleRouteLine(9), "Navigator at level 10 · 1 level to go");
    assert.equal(titleRouteLine(10), "Pathfinder at level 15 · 5 levels to go");
  });

  it("says when the top title is held", () => {
    assert.equal(nextTitle(40), null);
    assert.equal(titleRouteLine(52), "Top title reached");
  });
});

describe("career medal progress", () => {
  const stats = (over: Partial<PlayerStats> = {}): PlayerStats => ({ ...EMPTY_STATS, ...over });

  it("counts toward the countable medals, never past the mark", () => {
    const s = stats({ nations: ["ZA", "NL", "FR", "JP", "BR", "US", "KE", "IT", "AU", "NO", "PE", "IN"] });
    const well = MEDALS.find((m) => m.id === "well-travelled")!;
    assert.deepEqual(medalProgress(well, s), { have: 12, need: 25 });
    const stamped = MEDALS.find((m) => m.id === "stamped")!;
    assert.deepEqual(medalProgress(stamped, s), { have: 10, need: 10 });
    const sharp = MEDALS.find((m) => m.id === "sharpshooter")!;
    assert.equal(medalProgress(sharp, s), null);
  });

  it("never claims a stat-only medal is done when its own rule says it is not", () => {
    // Medals earned from the stats alone (no match condition): a full bar
    // must mean the rule holds, for stats either side of each mark.
    const statOnly = ["hat-trick", "home-ground", "lowlands", "stamped", "well-travelled", "regular"];
    const nations = (n: number) => Array.from({ length: n }, (_, i) => `N${i}`);
    for (const n of [0, 2, 3, 9, 10, 11, 24, 25, 26]) {
      const s = stats({
        duelRun: n,
        zaCountryHits: n,
        nlCountryHits: n,
        nations: nations(n),
        matchesPlayed: Math.max(0, n - 1),
        streakRuns: n ? 1 : 0,
      });
      for (const id of statOnly) {
        const medal = MEDALS.find((m) => m.id === id)!;
        const p = medalProgress(medal, s)!;
        assert.ok(p.have <= p.need, `${id} at ${n}`);
        const full = p.have >= p.need;
        assert.equal(full, medal.earned(solo(), s), `${id} at ${n}`);
      }
    }
  });

  it("only counts toward match medals from records that would have earned them", () => {
    // A best of 20,000 or a run of 15 could only come from a match that met
    // the medal's own rule, so a full bar never promises more than it.
    const s = stats({ personalBest: 20000, bests: { escape: 20000 }, bestCountryStreak: 15 });
    for (const id of ["twenty-thousand", "on-a-roll", "unstoppable"]) {
      const p = medalProgress(MEDALS.find((m) => m.id === id)!, s)!;
      assert.equal(p.have, p.need, id);
    }
    assert.ok(MEDALS.find((m) => m.id === "twenty-thousand")!.earned(solo({ score: 20000 }), s));
    assert.ok(MEDALS.find((m) => m.id === "unstoppable")!.earned(solo({ kind: "streak", run: 15 }), s));
  });
});

describe("career medal shelf", () => {
  it("gives a new player the first three medals to aim for", () => {
    const shelf = medalShelf(EMPTY_STATS);
    assert.deepEqual(shelf.earned, []);
    assert.deepEqual(
      shelf.next.map((m) => m.id),
      MEDALS.slice(0, 3).map((m) => m.id),
    );
    assert.equal(shelf.rest.length, MEDALS.length - 3);
  });

  it("puts earned medals first, newest first, and the closest locked ones next", () => {
    const shelf = medalShelf({
      ...EMPTY_STATS,
      medals: { "first-steps": 1, purist: 5 },
      nations: Array.from({ length: 12 }, (_, i) => `N${i}`),
      matchesPlayed: 20,
      zaCountryHits: 3,
    });
    assert.deepEqual(
      shelf.earned.map((m) => m.id),
      ["purist", "first-steps"],
    );
    // 10/10 stamped (not yet awarded), 20/25 regular, 12/25 well travelled.
    assert.deepEqual(
      shelf.next.map((m) => m.id),
      ["stamped", "regular", "well-travelled"],
    );
    const all = [...shelf.earned, ...shelf.next, ...shelf.rest].map((m) => m.id).sort();
    assert.deepEqual(all, MEDALS.map((m) => m.id).sort());
  });
});

describe("career medals due", () => {
  it("knows a stat-only medal whose mark is met will come with the next match", () => {
    const s = { ...EMPTY_STATS, zaCountryHits: 12, nations: Array.from({ length: 10 }, (_, i) => `N${i}`) };
    const due = MEDALS.filter((m) => m.progress && medalDue(m, s)).map((m) => m.id);
    assert.deepEqual(due, ["home-ground", "stamped"]);
    // Once it is earned it is no longer due.
    assert.equal(medalDue(MEDALS.find((m) => m.id === "stamped")!, { ...s, medals: { stamped: 1 } }), false);
  });

  it("never promises a medal that needs the match itself to do something", () => {
    const s = { ...EMPTY_STATS, bests: { escape: 21000 }, personalBest: 21000, bestCountryStreak: 20 };
    for (const id of ["twenty-thousand", "on-a-roll", "unstoppable"])
      assert.equal(medalDue(MEDALS.find((m) => m.id === id)!, s), false, id);
  });

  it("counts twenty thousand from the bests, which leave out pass and play", () => {
    const tt = MEDALS.find((m) => m.id === "twenty-thousand")!;
    assert.deepEqual(medalProgress(tt, { ...EMPTY_STATS, personalBest: 25000 }), { have: 0, need: 20000 });
    assert.deepEqual(medalProgress(tt, { ...EMPTY_STATS, bests: { escape: 12000, quick: 18000 } }), { have: 18000, need: 20000 });
  });
});
