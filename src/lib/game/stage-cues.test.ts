import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { INTRO_EXIT_MS, INTRO_EXIT_REDUCED_MS, KICKOFF_MS, introExitMs, stageCues } from "./stage-cues.ts";

describe("stage cues", () => {
  it("plays the card's exit and the kick-off when a round's clock starts", () => {
    assert.deepEqual(stageCues("round_intro", "round_active"), { introExit: true, kickoff: true });
  });
  it("lets the card leave into any live phase a guest may land in", () => {
    assert.equal(stageCues("round_intro", "player_locked").introExit, true);
    assert.equal(stageCues("round_intro", "waiting_for_opponent").introExit, true);
    // No clock starts for them: the chrome is already where it belongs.
    assert.equal(stageCues("round_intro", "player_locked").kickoff, false);
  });
  it("kicks off again after a pass-the-phone handover", () => {
    assert.deepEqual(stageCues("waiting_for_opponent", "round_active"), { introExit: false, kickoff: true });
  });
  it("plays nothing when the phase stays or moves elsewhere", () => {
    assert.deepEqual(stageCues("round_active", "round_active"), { introExit: false, kickoff: false });
    assert.deepEqual(stageCues("round_active", "player_locked"), { introExit: false, kickoff: false });
    assert.deepEqual(stageCues("round_reveal", "round_intro"), { introExit: false, kickoff: false });
    // A match that ends on the card (a rival left) has no round to open onto.
    assert.deepEqual(stageCues("round_intro", "final_reveal"), { introExit: false, kickoff: false });
    // A reload mid-round starts in round_active with nothing before it.
    assert.deepEqual(stageCues("lobby", "round_active"), { introExit: false, kickoff: false });
  });
  it("keeps the exit short, and shorter with reduced motion", () => {
    assert.equal(introExitMs(false), INTRO_EXIT_MS);
    assert.equal(introExitMs(true), INTRO_EXIT_REDUCED_MS);
    assert.ok(INTRO_EXIT_REDUCED_MS < INTRO_EXIT_MS && INTRO_EXIT_MS < KICKOFF_MS);
  });
});
