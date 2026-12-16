import assert from "node:assert/strict";
import { test } from "node:test";
import { createLobbyState, reduce, toPublicSnapshot } from "./machine.ts";
import { anyPlacePlayed, firstRecordOf, matchRecordKey } from "./match-record.ts";
import type { MatchState } from "./types.ts";
import { mergeHostSnapshot } from "../multiplayer/sync.ts";

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
  };
}

/** A duel played to its results by the game's own reducer. */
function finished(seed: number, avoid: string[] = []): MatchState {
  let t = 1_000;
  let s = reduce(createLobbyState(), {
    type: "CREATE_DUEL",
    playerId: "p-host",
    name: "Hosty",
    roomCode: "ROOM01",
    seed,
    now: t,
    matchLength: "escape",
    avoidLocationIds: avoid,
  });
  s = reduce(s, { type: "PLAYER_JOIN", playerId: "p-guest", name: "Guesty", now: ++t });
  s = reduce(s, { type: "START_MATCH", now: ++t });
  for (let q = 0; q < 40 && s.phase !== "final_reveal" && s.phase !== "match_complete"; q++) {
    if (s.phase === "round_intro") s = reduce(s, { type: "INTRO_DONE", now: (t += 100) });
    for (const id of ["p-host", "p-guest"]) {
      s = reduce(s, { type: "PLACE_PIN", playerId: id, guess: s.truth!, now: (t += 500) });
      s = reduce(s, { type: "LOCK", playerId: id, now: (t += 10) });
    }
    s = reduce(s, { type: "CONTINUE", now: (t += 500) });
  }
  return s;
}

test("a finished match is recorded once however often the page reloads, by host and guest alike", () => {
  const match = finished(11);
  assert.ok(match.phase === "final_reveal" || match.phase === "match_complete");
  // The host's reload restores the saved room; the guest's gets the host's snapshot.
  const guestCopy = mergeHostSnapshot(createLobbyState(), toPublicSnapshot(match), "p-guest");
  assert.equal(matchRecordKey(guestCopy), matchRecordKey(match), "host and guest name the match alike");
  const hostTab = memoryStorage();
  const guestTab = memoryStorage();
  assert.equal(firstRecordOf(hostTab, matchRecordKey(match)), true);
  assert.equal(firstRecordOf(hostTab, matchRecordKey(match)), false);
  assert.equal(firstRecordOf(hostTab, matchRecordKey(match)), false);
  assert.equal(firstRecordOf(guestTab, matchRecordKey(guestCopy)), true);
  assert.equal(firstRecordOf(guestTab, matchRecordKey(guestCopy)), false);
});

test("a rematch in the same room is a new match", () => {
  const first = finished(11);
  const second = finished(12, first.locationIds);
  assert.notEqual(matchRecordKey(first), matchRecordKey(second));
  const tab = memoryStorage();
  assert.equal(firstRecordOf(tab, matchRecordKey(first)), true);
  assert.equal(firstRecordOf(tab, matchRecordKey(second)), true);
});

test("the tab keeps the last twenty matches, and storage trouble never blocks a record", () => {
  const tab = memoryStorage();
  for (let i = 0; i < 25; i++) assert.equal(firstRecordOf(tab, `m${i}`), true);
  assert.equal(firstRecordOf(tab, "m24"), false);
  assert.equal(firstRecordOf(tab, "m0"), true, "long gone from the list");
  assert.equal(firstRecordOf(undefined, "m1"), true);
  tab.setItem("atlas-recorded-matches", "{oops");
  assert.equal(firstRecordOf(tab, "m2"), true);
  const full = {
    getItem: () => null,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };
  assert.equal(firstRecordOf(full, "m3"), true);
});

test("a duel forfeited before the first place was played has no result to record", () => {
  let s = reduce(createLobbyState(), {
    type: "CREATE_DUEL",
    playerId: "p-host",
    name: "Hosty",
    roomCode: "ROOM01",
    seed: 4,
    now: 1,
  });
  s = reduce(s, { type: "PLAYER_JOIN", playerId: "p-guest", name: "Guesty", now: 2 });
  s = reduce(s, { type: "START_MATCH", now: 3 });
  s = reduce(s, { type: "PLAYER_LEAVE", playerId: "p-guest", now: 4 });
  assert.equal(s.phase, "match_complete");
  assert.deepEqual(s.winnerIds, ["p-host"], "the reducer still names a winner");
  assert.equal(anyPlacePlayed(s), false);
  assert.equal(anyPlacePlayed(finished(11)), true);
});
