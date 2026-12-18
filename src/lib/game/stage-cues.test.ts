import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createLobbyState, reduce } from "./machine.ts";
import {
  canStartIntro,
  dockKey,
  INTRO_EXIT_MS,
  INTRO_EXIT_REDUCED_MS,
  introHint,
  KICKOFF_MS,
  introExitMs,
  stageCues,
} from "./stage-cues.ts";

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

describe("the title card's start", () => {
  const room = { online: true, server: false, hosting: false, party: false, partyHost: false };
  it("is offered to whoever runs the round", () => {
    // Solo, a bot duel and pass and play run on this page.
    assert.equal(canStartIntro({ ...room, online: false }), true);
    // Peer to peer, the host's reducer starts the clock.
    assert.equal(canStartIntro({ ...room, hosting: true }), true);
    assert.equal(canStartIntro({ ...room, hosting: true, party: true, partyHost: true }), true);
    // The match server counts either player's card in a duel, and a party host's.
    assert.equal(canStartIntro({ ...room, server: true }), true);
    assert.equal(canStartIntro({ ...room, server: true, party: true, partyHost: true }), true);
  });
  it("is not offered to a guest whose tap would start nothing", () => {
    assert.equal(canStartIntro(room), false);
    assert.equal(canStartIntro({ ...room, party: true }), false);
    // room.ts takes a party's intro from its host alone.
    assert.equal(canStartIntro({ ...room, server: true, party: true }), false);
  });
  it("promises a tap only where a tap starts the round", () => {
    assert.equal(introHint({ canStart: true, waiting: false }), "Tap or press Enter to start");
    assert.equal(introHint({ canStart: true, waiting: true }), "Getting the place ready… or tap to start now");
    for (const waiting of [false, true]) assert.doesNotMatch(introHint({ canStart: false, waiting }), /tap|enter/i);
  });
});

describe("the map docks again", () => {
  const t = 1_000_000;
  it("for the next place and the next match, but not when a paused round resumes", () => {
    let s = reduce(createLobbyState(), { type: "CREATE_SOLO", playerId: "p1", name: "Ada", seed: 7, now: t, matchLength: "escape" });
    s = reduce(s, { type: "INTRO_DONE", now: t + 100 });
    const first = dockKey(s);
    s = reduce(s, { type: "PAUSE", now: t + 2_000 });
    s = reduce(s, { type: "RESUME", now: t + 30_000 });
    assert.notEqual(s.roundStartedAtMs, t + 100, "a resume moves the round's start");
    assert.equal(dockKey(s), first, "a resume must leave the map as the player had it");
    s = reduce(s, { type: "PLACE_PIN", playerId: "p1", guess: s.truth!, now: t + 31_000 });
    s = reduce(s, { type: "LOCK", playerId: "p1", now: t + 31_000 });
    assert.equal(dockKey(s), first, "the reveal is still the same place");
    s = reduce(s, { type: "CONTINUE", now: t + 40_000 });
    assert.notEqual(dockKey(s), first);
    // The next match opens docked even when it starts on the same place number.
    const results = { ...s, phase: "final_reveal" as const };
    assert.notEqual(dockKey(results), dockKey(s));
    assert.notEqual(dockKey({ ...results, phase: "round_intro" }), dockKey(results));
  });
  it("for the next player in pass and play", () => {
    let s = reduce(createLobbyState(), {
      type: "CREATE_LOCAL_DUEL",
      hotseat: true,
      seed: 3,
      now: t,
      matchLength: "escape",
      seats: [
        { id: "a", name: "Alice" },
        { id: "b", name: "Bob" },
      ],
    });
    s = reduce(s, { type: "INTRO_DONE", now: t + 100 });
    const alice = dockKey(s);
    s = reduce(s, { type: "PLACE_PIN", playerId: "a", guess: s.truth!, now: t + 500 });
    s = reduce(s, { type: "LOCK", playerId: "a", now: t + 500 });
    assert.equal(s.activeSeatId, "b");
    assert.notEqual(dockKey(s), alice);
  });
});
