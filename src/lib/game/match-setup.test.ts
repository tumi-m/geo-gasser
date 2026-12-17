import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchSetupLines } from "./match-setup.ts";
import { DEFAULT_SETTINGS } from "./settings.ts";

describe("matchSetupLines", () => {
  it("names the map, then the duel's length, the clock and the movement rule", () => {
    const s = { ...DEFAULT_SETTINGS, difficulty: "hard" as const, matchLength: "escape" as const };
    assert.deepEqual(matchSetupLines(s, "duel"), {
      map: "South Africa × Netherlands",
      detail: "5 rounds · 30s each · Moving",
    });
  });

  it("says a health duel is played to zero, in sentence case", () => {
    const s = { ...DEFAULT_SETTINGS, duelRule: "health" as const, movement: "nmpz" as const };
    assert.equal(matchSetupLines(s, "duel").detail, "Health duel · first to zero · 45s each · NMPZ");
  });

  it("gives a party the places it really plays, not the saved length", () => {
    const s = { ...DEFAULT_SETTINGS, matchLength: "full" as const, difficulty: "easy" as const };
    assert.equal(matchSetupLines(s, "party").detail, "10 places · 60s each · Moving");
    assert.equal(matchSetupLines({ ...s, matchLength: "escape" }, "party").detail, "5 places · 60s each · Moving");
  });

  it("follows the chosen map", () => {
    const s = { ...DEFAULT_SETTINGS, atlas: { preset: "world" as const, nations: [] } };
    assert.equal(matchSetupLines(s, "party").map, "World");
  });
});
