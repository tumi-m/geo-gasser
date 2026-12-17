import assert from "node:assert/strict";
import { test } from "node:test";
import { createLobbyState, reduce, toPublicSnapshot } from "../game/machine.ts";
import type { MatchState } from "../game/types.ts";
import { handleSignaling } from "./signaling.server.ts";
import {
  goodbyeEvent,
  hostLeftNotice,
  hostMissing,
  hostNotice,
  isHostGoodbye,
  yieldsRoomTo,
} from "./room-life.ts";
import { mergeHostSnapshot } from "./sync.ts";

const now = 1_000_000;
const room = (party = false, host = "p-host") =>
  reduce(createLobbyState(), {
    type: "CREATE_DUEL",
    playerId: host,
    name: "Hosty",
    roomCode: "ROOM01",
    seed: 3,
    now,
    matchLength: "escape",
    party,
  });
const join = (s: MatchState, id: string) => reduce(s, { type: "PLAYER_JOIN", playerId: id, name: id, now });
const started = (s: MatchState) => reduce(reduce(s, { type: "START_MATCH", now }), { type: "INTRO_DONE", now });
/** The guest's copy of the host's game, as it arrives over the wire. */
const asGuest = (host: MatchState, guestId: string) =>
  mergeHostSnapshot(createLobbyState(), toPublicSnapshot(host), guestId);
const apply = (s: MatchState, e: ReturnType<typeof goodbyeEvent>) => (e ? reduce(s, e) : s);

test("a host whose empty room lost the relay's lease joins the lease holder's room", () => {
  const alone = room();
  assert.equal(yieldsRoomTo(alone, "p-host", "p-friend"), true);
  // The friend's early hello may have seated it here too: still nothing to keep.
  assert.equal(yieldsRoomTo(join(alone, "p-friend"), "p-host", "p-friend"), true);
  assert.equal(yieldsRoomTo(room(true), "p-host", "p-friend"), true, "a party's empty room too");
});

test("a room with guests, a match under way or a lease of its own keeps its host", () => {
  const alone = room();
  assert.equal(yieldsRoomTo(alone, "p-host", "p-host"), false);
  assert.equal(yieldsRoomTo(alone, "p-host", null), false, "a lapsed lease is nobody's");
  assert.equal(yieldsRoomTo(join(alone, "p-guest"), "p-host", "p-friend"), false, "its guests follow it");
  assert.equal(yieldsRoomTo(started(join(alone, "p-friend")), "p-host", "p-friend"), false);
  assert.equal(yieldsRoomTo(alone, "p-guest", "p-friend"), false, "only a host gives a room up");
  assert.equal(yieldsRoomTo(createLobbyState(), "p-host", "p-friend"), false);
});

test("the relay decides which of two rooms opened under one code survives", async (t) => {
  let clock = 80_000_000;
  t.mock.method(Date, "now", () => clock);
  const code = `atlas-split-${crypto.randomUUID().slice(0, 8)}`;
  const claim = async (peer: string) =>
    (await (await handleSignaling(new Request(`http://localhost/api/rtc?room=${code}&peer=${peer}`))).json()).hostId;
  assert.equal(await claim("p-creator"), "p-creator");
  const creator = room(false, "p-creator");
  // The creator's phone sits in a chat app for over two minutes; then the
  // friend opens the link and is given the room (its own, empty one).
  clock += 125_000;
  assert.equal(await claim("p-friend"), "p-friend");
  const friend = room(false, "p-friend");
  // The creator comes back. Its room yields; the friend's does not.
  const leaseNow = await claim("p-creator");
  assert.equal(leaseNow, "p-friend");
  assert.equal(yieldsRoomTo(creator, "p-creator", leaseNow), true);
  assert.equal(yieldsRoomTo(friend, "p-friend", await claim("p-friend")), false);
  // The creator's hello seats it in the one room left.
  const met = join(friend, "p-creator");
  assert.deepEqual(met.players.map((p) => p.id), ["p-friend", "p-creator"]);
  assert.equal(yieldsRoomTo(met, "p-friend", await claim("p-friend")), false);
});

test("a duel guest who says goodbye in the lobby frees the seat at once: no match against an empty chair", () => {
  const lobby = join(room(), "p-guest");
  const event = goodbyeEvent(lobby, "p-guest", true, now);
  const after = apply(lobby, event);
  assert.deepEqual(after.players.map((p) => p.id), ["p-host"]);
  assert.equal(reduce(after, { type: "START_MATCH", now }).phase, "waiting_for_players");
  // A goodbye from someone without a seat changes nothing.
  assert.equal(goodbyeEvent(lobby, "p-stranger", true, now), null);
});

test("a duel host who leaves mid-match hands the guest the duel by forfeit, on the guest's own screen", () => {
  const live = started(join(room(), "p-guest"));
  const mine = asGuest(live, "p-guest");
  assert.equal(isHostGoodbye(mine, "p-host", false), true);
  const after = apply(mine, goodbyeEvent(mine, "p-host", false, now));
  assert.equal(after.phase, "match_complete");
  assert.deepEqual(after.winnerIds, ["p-guest"]);
  // Only the host's goodbye counts, and only to a guest.
  assert.equal(isHostGoodbye(mine, "p-other", false), false);
  assert.equal(goodbyeEvent(mine, "p-other", false, now), null);
  // A guest's goodbye to the host is the host's forfeit win, as before.
  const hostSide = apply(live, goodbyeEvent(live, "p-guest", true, now));
  assert.equal(hostSide.phase, "match_complete");
  assert.deepEqual(hostSide.winnerIds, ["p-host"]);
});

test("a host's goodbye outside a match, or in a party, is news but changes no result", () => {
  const waiting = asGuest(join(room(), "p-guest"), "p-guest");
  assert.equal(isHostGoodbye(waiting, "p-host", false), true);
  assert.equal(goodbyeEvent(waiting, "p-host", false, now), null);
  const party = asGuest(started(join(join(room(true), "p-g1"), "p-g2")), "p-g1");
  assert.equal(isHostGoodbye(party, "p-host", false), true);
  assert.equal(goodbyeEvent(party, "p-host", false, now), null, "a party ends with its host");
});

test("a duel guest notices a host gone from the roster mid-match; a party guest waits for its host", () => {
  const live = asGuest(started(join(room(), "p-guest")), "p-guest");
  assert.equal(hostMissing(live, "p-guest", ["p-guest"]), true);
  assert.equal(hostMissing(live, "p-guest", ["p-host", "p-guest"]), false);
  assert.equal(hostMissing(live, "p-host", []), false, "the host is not its own guest");
  assert.equal(hostMissing(asGuest(join(room(), "p-guest"), "p-guest"), "p-guest", []), false, "a lobby waits");
  const party = asGuest(started(join(room(true), "p-g1")), "p-g1");
  assert.equal(hostMissing(party, "p-g1", []), false);
});

test("a guest is told who left, in the words of its room", () => {
  assert.equal(hostLeftNotice("Hosty", false), "Hosty left the duel.");
  assert.equal(hostLeftNotice("Hosty", true), "Hosty ended the party.");
  assert.equal(hostLeftNotice(undefined, true), "The host ended the party.");
  assert.equal(hostLeftNotice(undefined, false), "Your rival left the duel.");
});

test("a duel host away past the wait is shown as gone, but the match stays the host's to finish", () => {
  assert.deepEqual(hostNotice("away", "Hosty", false), { text: "Hosty left the duel.", final: true });
  assert.deepEqual(hostNotice("gone", "Hosty", false), { text: "Hosty left the duel.", final: true });
  assert.deepEqual(hostNotice("gone", "Hosty", true), { text: "Hosty ended the party.", final: true });
  assert.deepEqual(hostNotice("silent", "Hosty", false), {
    text: "Lost touch with Hosty. Waiting for them to come back…",
    final: false,
  });
  assert.equal(hostNotice("heard", "Hosty", false), null);
  // The host's phone slept past the wait and wakes up: its next snapshot
  // carries the guest's copy on, which nothing settled meanwhile.
  const live = started(join(room(), "p-guest"));
  const mine = asGuest(live, "p-guest");
  const later = reduce(live, { type: "PLACE_PIN", playerId: "p-host", guess: { latitude: 1, longitude: 2 }, now });
  const resumed = mergeHostSnapshot(mine, toPublicSnapshot(later), "p-guest");
  assert.equal(resumed.phase, later.phase);
  assert.equal(resumed.seq, later.seq);
  assert.deepEqual(resumed.winnerIds, []);
});

test("a host's goodbye that outlives its room means nothing to a page that follows nobody", () => {
  // The relay keeps a leaver's goodbye to the whole room for a minute; the
  // next visitor to the code reads it before it has a room of its own.
  const fresh = createLobbyState();
  assert.equal(isHostGoodbye(fresh, "p-old-host", false), false);
  assert.equal(goodbyeEvent(fresh, "p-old-host", false, now), null);
  // Nor to the visitor once it hosts a room of its own.
  assert.equal(goodbyeEvent(room(false, "p-visitor"), "p-old-host", true, now), null);
});
