import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getLocation, needsStreetView } from "./locations.ts";
import { canSwapPlace, createLobbyState, reduce } from "./machine.ts";
import { remainingSeconds } from "./timer.ts";
import type { MatchState } from "./types.ts";

const now = 5_000_000;

/**
 * A seed whose Street View solo opens on a Street View-only place. The list
 * of such places shrinks as places get photographs, so search for one
 * rather than pin a seed that may stop opening on one.
 */
function streetViewSeed(): number {
  for (let seed = 1; seed < 500; seed++) {
    const s = reduce(createLobbyState(), { type: "CREATE_SOLO", playerId: "p1", name: "Ada", seed, now, matchLength: "escape", streetView: true });
    if (needsStreetView(getLocation(s.locationIds[0])!)) return seed;
  }
  throw new Error("no seed opens on a Street View-only place");
}

function soloRound(): MatchState {
  const s = reduce(createLobbyState(), { type: "CREATE_SOLO", playerId: "p1", name: "Ada", seed: 3, now });
  return reduce(s, { type: "INTRO_DONE", now: now + 1 });
}

describe("pause", () => {
  it("stops a solo round's clock and gives the time back on resume", () => {
    let s = soloRound();
    const started = s.roundStartedAtMs!;
    const t = started + 10_000;
    s = reduce(s, { type: "PAUSE", now: t });
    assert.equal(s.pausedAtMs, t);
    s = reduce(s, { type: "RESUME", now: t + 120_000 });
    assert.equal(s.pausedAtMs, undefined);
    assert.equal(s.roundStartedAtMs, started + 120_000);
    // Ten seconds have counted, not two minutes and ten.
    assert.equal(
      Math.round(remainingSeconds(s.roundStartedAtMs!, t + 120_000, s.durationSec)),
      s.durationSec - 10,
    );
  });

  it("ignores pins, locks and the timeout while paused", () => {
    let s = soloRound();
    const t = s.roundStartedAtMs! + 5_000;
    s = reduce(s, { type: "PAUSE", now: t });
    const paused = s;
    s = reduce(s, { type: "PLACE_PIN", playerId: "p1", guess: { latitude: 1, longitude: 1 }, now: t + 1 });
    assert.equal(s, paused);
    s = reduce(s, { type: "LOCK", playerId: "p1", now: t + 2 });
    assert.equal(s, paused);
    s = reduce(s, { type: "TIMEOUT", now: t + s.durationSec * 1000 * 3 });
    assert.equal(s, paused);
    assert.equal(s.phase, "round_active");
  });

  it("scores the response time without the pause", () => {
    let s = soloRound();
    const started = s.roundStartedAtMs!;
    s = reduce(s, { type: "PAUSE", now: started + 4_000 });
    s = reduce(s, { type: "RESUME", now: started + 64_000 });
    s = reduce(s, { type: "PLACE_PIN", playerId: "p1", guess: s.truth!, now: started + 66_000 });
    s = reduce(s, { type: "LOCK", playerId: "p1", now: started + 66_000 });
    const me = s.players.find((p) => p.id === "p1")!;
    assert.equal(me.responseMs, 6_000);
  });

  it("never pauses a duel, the intro or a spent clock", () => {
    const duel = reduce(createLobbyState(), {
      type: "CREATE_LOCAL_DUEL",
      seed: 2,
      now,
      seats: [
        { id: "p1", name: "Ada" },
        { id: "bot", name: "Grok", kind: "bot" },
      ],
    });
    assert.equal(reduce(duel, { type: "PAUSE", now: now + 1 }).pausedAtMs, undefined);
    const intro = reduce(createLobbyState(), { type: "CREATE_SOLO", playerId: "p1", name: "Ada", seed: 3, now });
    assert.equal(reduce(intro, { type: "PAUSE", now: now + 1 }).pausedAtMs, undefined);
    const s = soloRound();
    const spent = s.roundStartedAtMs! + s.durationSec * 1000 + 1;
    assert.equal(reduce(s, { type: "PAUSE", now: spent }).pausedAtMs, undefined);
  });

  it("keeps the pause when a Street View place is swapped while paused", () => {
    // A solo round on a Street View-only place, paused (Esc, or the tab hidden).
    const seed = streetViewSeed();
    let s = reduce(createLobbyState(), {
      type: "CREATE_SOLO",
      playerId: "p1",
      name: "Ada",
      seed,
      now,
      matchLength: "escape",
      streetView: true,
    });
    assert.ok(needsStreetView(getLocation(s.locationIds[0])!), `seed ${seed} opens on a Street View-only place`);
    s = reduce(s, { type: "INTRO_DONE", now: now + 8_000 });
    s = reduce(s, { type: "PAUSE", now: now + 9_000 });
    // Its panorama search then finds nothing, and a photo place stands in.
    assert.ok(canSwapPlace(s));
    s = reduce(s, { type: "SWAP_PLACE", now: now + 60_000 });
    assert.equal(s.phase, "round_active");
    assert.equal(needsStreetView(getLocation(s.locationIds[0])!), false);
    assert.equal(s.pausedAtMs, now + 60_000, "the stand-in's clock ran while the player was away");
    assert.equal(reduce(s, { type: "TIMEOUT", now: now + 600_000 }), s);
    // Resume gives the stand-in its whole clock from that moment.
    s = reduce(s, { type: "RESUME", now: now + 300_000 });
    assert.equal(s.pausedAtMs, undefined);
    assert.equal(s.roundStartedAtMs, now + 300_000);
    // A swap with no pause starts the clock at once, as before.
    let live = reduce(createLobbyState(), { type: "CREATE_SOLO", playerId: "p1", name: "Ada", seed, now, matchLength: "escape", streetView: true });
    live = reduce(live, { type: "INTRO_DONE", now: now + 8_000 });
    live = reduce(live, { type: "SWAP_PLACE", now: now + 9_000 });
    assert.equal(live.pausedAtMs, undefined);
    assert.equal(live.roundStartedAtMs, now + 9_000);
  });

  it("clears the pause when the next place begins", () => {
    let s = soloRound();
    s = { ...s, pausedAtMs: s.roundStartedAtMs! + 1 };
    s = reduce(s, { type: "RESUME", now: s.pausedAtMs! + 10 });
    s = reduce(s, { type: "PLACE_PIN", playerId: "p1", guess: s.truth!, now: s.roundStartedAtMs! + 2_000 });
    s = reduce(s, { type: "LOCK", playerId: "p1", now: s.roundStartedAtMs! + 2_000 });
    s = reduce(s, { type: "REVEAL_DONE", now: s.roundStartedAtMs! + 9_000 });
    s = reduce(s, { type: "CONTINUE", now: s.roundStartedAtMs! + 10_000 });
    assert.equal(s.pausedAtMs, undefined);
  });
});
