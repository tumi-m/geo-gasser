import assert from "node:assert/strict";
import { test } from "node:test";
import { handleSignaling } from "./signaling.server.ts";
import { createLobbyState, reduce, toPublicSnapshot } from "../game/machine.ts";
import { mergeHostSnapshot } from "./sync.ts";

const poll = async (room: string, peer: string, since = 0) => {
  const response = await handleSignaling(
    new Request(`http://localhost/api/rtc?room=${room}&peer=${peer}&since=${since}`),
  );
  assert.equal(response.status, 200);
  return response.json();
};
const post = async (body: object) => {
  const response = await handleSignaling(
    new Request("http://localhost/api/rtc", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  assert.equal(response.status, 200);
};

test("two invite-only players elect one host and exchange a playable match without router state", async () => {
  const room = `test-${crypto.randomUUID()}`;
  const [a, b] = await Promise.all([poll(room, "a"), poll(room, "b")]);
  assert.equal(a.hostId, b.hostId);
  const host = a.hostId;
  const guest = host === "a" ? "b" : "a";
  let state = reduce(createLobbyState(), {
    type: "CREATE_DUEL",
    playerId: host,
    name: "Host",
    roomCode: room,
    seed: 9,
    now: 1,
  });
  await post({
    op: "mail",
    room,
    from: guest,
    to: host,
    payload: { t: "hello", peerId: guest, name: "Guest" },
  });
  const hello = (await poll(room, host)).mail[0].payload;
  state = reduce(state, { type: "PLAYER_JOIN", playerId: hello.peerId, name: hello.name, now: 2 });
  assert.equal(state.players.length, 2);
  state = reduce(state, { type: "START_MATCH", now: 3 });
  state = reduce(state, { type: "INTRO_DONE", now: 4 });
  await post({
    op: "mail",
    room,
    from: host,
    to: guest,
    payload: { t: "snapshot", state: toPublicSnapshot(state), sentAt: 4 },
  });
  const snapshot = (await poll(room, guest)).mail[0].payload.state;
  const guestState = mergeHostSnapshot(createLobbyState(), snapshot, guest);
  assert.equal(guestState.phase, "round_active");
  assert.equal(guestState.hostId, host);
  assert.equal(guestState.players.length, 2);
});

test("a deliberate goodbye drops the mail waiting for the leaver; a refresh keeps it", async () => {
  const room = `test-${crypto.randomUUID()}`;
  await poll(room, "host");
  await poll(room, "guest");
  const hello = { t: "hello", peerId: "guest", name: "Guest" };
  // A refresh: the reloaded page still gets what was sent while it was away.
  await post({ op: "mail", room, from: "guest", to: "host", payload: hello });
  await post({ op: "leave", room, peer: "host" });
  assert.equal((await poll(room, "host")).mail.length, 1);
  // A host who ended the party and comes back starts clean.
  await post({ op: "mail", room, from: "guest", to: "host", payload: hello });
  await post({ op: "leave", room, peer: "host", drop: true });
  assert.equal((await poll(room, "host")).mail.length, 0);
  // Its goodbye to someone else is left alone.
  await post({ op: "mail", room, from: "host", to: "guest", payload: { t: "bye" } });
  await post({ op: "leave", room, peer: "host", drop: true });
  assert.equal((await poll(room, "guest")).mail.length, 1);
});

test("refresh keeps host ownership while a guest polls between leave and rejoin", async () => {
  const room = `test-${crypto.randomUUID()}`;
  await poll(room, "host");
  await post({ op: "leave", room, peer: "host" });
  assert.equal((await poll(room, "guest")).hostId, "host");
  assert.equal((await poll(room, "host")).hostId, "host");
});

test("guest polling cannot keep an abandoned host lease alive forever", async (t) => {
  const room = `test-${crypto.randomUUID()}`;
  let now = 1_000_000;
  t.mock.method(Date, "now", () => now);
  await poll(room, "old-host");
  now += 119_000;
  assert.equal((await poll(room, "guest")).hostId, "old-host");
  now += 1_001;
  assert.equal((await poll(room, "guest")).hostId, "guest");
  assert.equal((await poll(room, "old-host")).hostId, "guest");
});

test("active hosts retain their lease across many refresh windows", async (t) => {
  const room = `test-${crypto.randomUUID()}`;
  let now = 2_000_000;
  t.mock.method(Date, "now", () => now);
  for (let i = 0; i < 5; i++) {
    assert.equal((await poll(room, "host")).hostId, "host");
    now += 60_000;
    assert.equal((await poll(room, "guest")).hostId, "host");
  }
});

test("Vercel without shared storage fails explicitly instead of splitting players into memory rooms", async () => {
  const saved = {
    VERCEL: process.env.VERCEL,
    DATABASE_URL: process.env.DATABASE_URL,
    POSTGRES_URL: process.env.POSTGRES_URL,
  };
  try {
    process.env.VERCEL = "1";
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_URL;
    const response = await handleSignaling(
      new Request("https://example.com/api/rtc?room=DEPLOY&peer=test"),
    );
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "ROOM_STORAGE_UNAVAILABLE" });
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("twenty players in one room share one host and all appear on the roster", async () => {
  const room = `party-${crypto.randomUUID()}`;
  const ids = Array.from({ length: 20 }, (_, i) => `player-${String(i).padStart(2, "0")}`);
  const first = await poll(room, ids[0]);
  const rest = await Promise.all(ids.slice(1).map((id) => poll(room, id)));
  assert.ok(rest.every((r) => r.hostId === first.hostId));
  const again = await poll(room, ids[19]);
  assert.equal(again.peers.length, 20);
  assert.ok(again.peers.some((p: { id: string }) => p.id === first.hostId));
  // A guest's mail to the host reaches the host and no one else.
  await post({ op: "mail", room, from: ids[5], to: first.hostId, payload: { t: "hello" } });
  const hostMail = await poll(room, first.hostId);
  assert.equal(hostMail.mail.length, 1);
  const otherMail = await poll(room, ids[7]);
  assert.equal(otherMail.mail.length, 0);
});

test("a peer that follows a host is never handed the room, and the host takes it back on return", async (t) => {
  let now = 50_000_000;
  t.mock.method(Date, "now", () => now);
  const room = `lease-${crypto.randomUUID()}`;
  const asGuest = async (peer: string) =>
    (await handleSignaling(new Request(`http://localhost/api/rtc?room=${room}&peer=${peer}&guest=1`))).json();
  assert.equal((await poll(room, "p-host")).hostId, "p-host");
  assert.equal((await asGuest("p-guest")).hostId, "p-host");
  // The host's phone sleeps for over two minutes; the guest keeps polling.
  for (let i = 0; i < 26; i++) {
    now += 5_000;
    const seen = await asGuest("p-guest");
    assert.notEqual(seen.hostId, "p-guest", "a guest must not inherit a room it cannot run");
  }
  // Nobody holds the room now: the guest is told so, not given it.
  assert.equal((await asGuest("p-guest")).hostId, undefined);
  // The host wakes up and has its room back at the first poll.
  assert.equal((await poll(room, "p-host")).hostId, "p-host");
  assert.equal((await asGuest("p-guest")).hostId, "p-host");
});

test("a host who leaves for good gives the room up at once; a refresh keeps it", async (t) => {
  let now = 70_000_000;
  t.mock.method(Date, "now", () => now);
  const room = `ended-${crypto.randomUUID()}`;
  await poll(room, "p-host");
  // A refresh: off the roster for a moment, still the room's host.
  await post({ op: "leave", room, peer: "p-host" });
  now += 2_000;
  assert.equal((await poll(room, "p-other")).hostId, "p-host");
  // Leave for good: the next arrival opens a room of its own straight away.
  await poll(room, "p-host");
  await post({ op: "leave", room, peer: "p-host", drop: true });
  now += 2_000;
  assert.equal((await poll(room, "p-late")).hostId, "p-late");
  // A guest's goodbye never frees someone else's room.
  await post({ op: "leave", room, peer: "p-other", drop: true });
  assert.equal((await poll(room, "p-third")).hostId, "p-late");
});

test("a host's goodbye takes everything else it said with it, to the whole room or to anyone", async () => {
  const room = `test-${crypto.randomUUID()}`;
  await poll(room, "host");
  // Alone in its room, the host's heartbeat goes to nobody in particular.
  await post({ op: "mail", room, from: "host", to: "*", payload: { t: "snapshot" } });
  // With no direct link, the match goes to the guest by mail.
  await post({ op: "mail", room, from: "host", to: "guest", payload: { t: "snapshot", state: { seq: 20 } } });
  await post({ op: "signal", room, from: "host", to: "guest", kind: "ice", payload: { candidate: "" } });
  await post({ op: "mail", room, from: "host", to: "guest", payload: { t: "bye" } });
  await post({ op: "mail", room, from: "guest", to: "*", payload: { t: "hello" } });
  await post({ op: "leave", room, peer: "host", drop: true });
  // A newcomer no longer reads the departed host's room and waits in it.
  const late = await poll(room, "late");
  assert.deepEqual(
    late.mail.map((m: { from: string }) => m.from),
    ["guest"],
  );
  // The guest it was meant for hears the goodbye, and nothing of the old
  // match: a host back at the same code would otherwise be followed into
  // the old match's last round.
  const guest = await poll(room, "guest");
  assert.deepEqual(
    guest.mail.map((m: { payload: { t: string } }) => m.payload.t),
    ["bye"],
  );
  assert.deepEqual(guest.signals, []);
});

test("a page's first poll skips old snapshots; a goodbye, the rest of its mail and fresh news still reach it", async (t) => {
  let now = 140_000_000;
  t.mock.method(Date, "now", () => now);
  const room = `first-${crypto.randomUUID()}`;
  await poll(room, "host");
  // The host alone in its room, saying where it stands to nobody in particular.
  await post({ op: "mail", room, from: "host", to: "*", payload: { t: "snapshot", state: { seq: 1 } } });
  await post({ op: "mail", room, from: "host", to: "*", payload: { t: "beat", seq: 1 } });
  await post({ op: "mail", room, from: "old-guest", to: "*", payload: { t: "bye" } });
  // The answer to this guest's first hello, read before the guest reloaded.
  await post({ op: "mail", room, from: "host", to: "guest", payload: { t: "snapshot", state: { seq: 2 } } });
  // A guest's lock, sent while the host was reloading.
  await post({ op: "mail", room, from: "guest", to: "host", payload: { t: "lock" } });
  now += 20_000;
  await post({ op: "mail", room, from: "host", to: "*", payload: { t: "snapshot", state: { seq: 3 } } });
  await post({ op: "mail", room, from: "host", to: "guest", payload: { t: "snapshot", state: { seq: 4 } } });
  now += 4_000;
  const said = (r: { mail: Array<{ payload: { t: string; seq?: number; state?: { seq: number } } }> }) =>
    r.mail.map((m) => `${m.payload.t}${m.payload.state?.seq ?? m.payload.seq ?? ""}`);
  // A fresh page reads the room as it is, not as it was twenty seconds ago.
  assert.deepEqual(said(await poll(room, "late")), ["beat1", "bye", "snapshot3"]);
  assert.deepEqual(said(await poll(room, "guest")), ["beat1", "bye", "snapshot3", "snapshot4"]);
  // A refresh still gets what was sent while it was away.
  assert.deepEqual(said(await poll(room, "host")), ["bye", "lock"]);
  // A page that has polled before reads everything after its cursor, in order.
  const first = (await poll(room, "watcher", 1)) as Parameters<typeof said>[0];
  assert.deepEqual(said(first), ["snapshot1", "beat1", "bye", "snapshot3"]);
  // Five seconds on, the newest snapshot is old news to a fresh page too.
  now += 2_000;
  assert.deepEqual(said(await poll(room, "later")), ["beat1", "bye"]);
});

test("a page's next poll starts after the old snapshots its first poll skipped", async (t) => {
  let now = 145_000_000;
  t.mock.method(Date, "now", () => now);
  const room = `cursor-${crypto.randomUUID()}`;
  await poll(room, "host");
  // Older mail that still counts, then the old match, all before the reload.
  await post({ op: "mail", room, from: "host", to: "guest", payload: { t: "beat", seq: 50 } });
  await post({ op: "mail", room, from: "host", to: "guest", payload: { t: "snapshot", state: { seq: 50 } } });
  await post({ op: "mail", room, from: "host", to: "guest", payload: { t: "snapshot", state: { seq: 51 } } });
  now += 20_000;
  const first = await poll(room, "guest");
  assert.deepEqual(
    first.mail.map((m: { payload: { t: string } }) => m.payload.t),
    ["beat"],
  );
  assert.ok(first.cursor > first.mail[0].id, "the cursor is past the skipped snapshots");
  // From the cursor on, the old match never arrives; what comes next does.
  await post({ op: "mail", room, from: "host", to: "guest", payload: { t: "snapshot", state: { seq: 52 } } });
  const next = await poll(room, "guest", first.cursor);
  assert.deepEqual(
    next.mail.map((m: { payload: { state: { seq: number } } }) => m.payload.state.seq),
    [52],
  );
  // Nothing skipped, nothing to move past: the cursor is the last row handed over.
  assert.equal(next.cursor, next.mail[0].id);
});

test("a leaver's goodbye to the whole room outlives its Leave; the rest of its room-wide mail does not", async () => {
  const room = `test-${crypto.randomUUID()}`;
  await poll(room, "host");
  await poll(room, "guest");
  // The guest's phone sleeps: the host has no pair left, so all it says goes
  // to the whole room, its goodbye included. Then it leaves for good.
  await post({ op: "mail", room, from: "host", to: "*", payload: { t: "snapshot" } });
  await post({ op: "mail", room, from: "host", to: "*", payload: { t: "bye" } });
  await post({ op: "leave", room, peer: "host", drop: true });
  // The guest wakes within the minute and is told.
  const guest = await poll(room, "guest");
  assert.deepEqual(
    guest.mail.map((m: { from: string; payload: { t: string } }) => [m.from, m.payload.t]),
    [["host", "bye"]],
  );
});

/** A page's own requests carry its secret beside its peer id (peer-key.ts). */
const KEY_HEADER = "x-peer-key";
const pollAs = (room: string, peer: string, key?: string, extra = "") =>
  handleSignaling(
    new Request(`http://localhost/api/rtc?room=${room}&peer=${peer}${extra}`, {
      headers: key ? { [KEY_HEADER]: key } : {},
    }),
  );
const postAs = (body: object, key?: string) =>
  handleSignaling(
    new Request("http://localhost/api/rtc", {
      method: "POST",
      headers: { "content-type": "application/json", ...(key ? { [KEY_HEADER]: key } : {}) },
      body: JSON.stringify(body),
    }),
  );
const HOST_KEY = "k-host-0123456789abcdef";
const GUEST_KEY = "k-guest-0123456789abcdef";
const THIEF_KEY = "k-thief-0123456789abcdef";

test("a peer id answers only to the page that first polled with it: forged mail, signals, polls and goodbyes are refused", async () => {
  const room = `auth-${crypto.randomUUID()}`;
  assert.equal((await pollAs(room, "p-host", HOST_KEY)).status, 200);
  assert.equal((await pollAs(room, "p-guest", GUEST_KEY)).status, 200);
  // The outsider knows only the room code, and one poll lists both ids.
  const seen = await (await pollAs(room, "p-outsider", THIEF_KEY, "&guest=1")).json();
  assert.equal(seen.hostId, "p-host");
  const forged = {
    op: "mail",
    room,
    from: "p-host",
    to: "p-guest",
    payload: { t: "snapshot", state: { seq: 1_000_000, phase: "match_complete" } },
  };
  const offer = { op: "signal", room, from: "p-host", to: "p-guest", kind: "offer", payload: { type: "offer" } };
  // With a key of its own, or with none (as a page from before keys sends).
  for (const key of [THIEF_KEY, undefined]) {
    assert.equal((await postAs(forged, key)).status, 403, "mail in the host's name");
    assert.equal((await postAs({ ...forged, to: "*" }, key)).status, 403, "a broadcast in the host's name");
    assert.equal((await postAs(offer, key)).status, 403, "an offer in the host's name");
    assert.equal((await postAs({ op: "leave", room, peer: "p-guest", drop: true }, key)).status, 403, "the guest's goodbye");
    assert.equal((await postAs({ op: "leave", room, peer: "p-host" }, key)).status, 403, "the host's refresh");
    assert.equal((await pollAs(room, "p-host", key)).status, 403, "a poll as the host");
  }
  // The guest heard nothing in the host's name, and nobody was taken off the roster.
  const guest = await (await pollAs(room, "p-guest", GUEST_KEY)).json();
  assert.deepEqual(guest.mail, []);
  assert.deepEqual(guest.signals, []);
  assert.deepEqual(
    guest.peers.map((p: { id: string }) => p.id),
    ["p-guest", "p-host", "p-outsider"],
  );
  assert.equal(guest.hostId, "p-host");
  // The real pages still speak for themselves.
  assert.equal((await postAs({ ...forged, payload: { t: "beat", seq: 1 } }, HOST_KEY)).status, 200);
  assert.equal((await postAs({ op: "mail", room, from: "p-guest", to: "p-host", payload: { t: "lock" } }, GUEST_KEY)).status, 200);
  assert.deepEqual(
    (await (await pollAs(room, "p-guest", GUEST_KEY)).json()).mail.map((m: { from: string; payload: { t: string } }) => [m.from, m.payload.t]),
    [["p-host", "beat"]],
  );
  assert.deepEqual(
    (await (await pollAs(room, "p-host", HOST_KEY)).json()).mail.map((m: { from: string }) => m.from),
    ["p-guest"],
  );
  // A key that is not one is turned away before anything else.
  assert.equal((await pollAs(room, "p-new", "short")).status, 400);
});

test("pages from before keys keep playing, and a reload onto the keyed page takes its id for good", async () => {
  const room = `legacy-${crypto.randomUUID()}`;
  // Two pages loaded before the relay asked for keys: nothing they send has one.
  assert.equal((await pollAs(room, "p-host")).status, 200);
  assert.equal((await pollAs(room, "p-guest")).status, 200);
  const hello = { op: "mail", room, from: "p-guest", to: "p-host", payload: { t: "hello" } };
  assert.equal((await postAs(hello)).status, 200);
  // The host reloads onto the new version: the same id, now with a key.
  assert.equal((await pollAs(room, "p-host", HOST_KEY)).status, 200);
  // From then on nobody speaks for the host without that key.
  assert.equal((await pollAs(room, "p-host")).status, 403);
  assert.equal((await postAs({ op: "mail", room, from: "p-host", to: "p-guest", payload: { t: "bye" } })).status, 403);
  assert.equal((await pollAs(room, "p-host", THIEF_KEY)).status, 403);
  // The guest, still on the old page, plays on with the reloaded host.
  assert.equal((await postAs(hello)).status, 200);
  assert.equal((await postAs({ op: "mail", room, from: "p-host", to: "p-guest", payload: { t: "snapshot" } }, HOST_KEY)).status, 200);
  const guest = await (await pollAs(room, "p-guest")).json();
  assert.deepEqual(guest.mail.map((m: { payload: { t: string } }) => m.payload.t), ["snapshot"]);
  assert.equal((await (await pollAs(room, "p-host", HOST_KEY)).json()).mail.length, 2);
});

test("an id's key outlives its place on the roster: a host asleep or refreshing is never taken over", async (t) => {
  let now = 120_000_000;
  t.mock.method(Date, "now", () => now);
  const room = `asleep-${crypto.randomUUID()}`;
  assert.equal((await (await pollAs(room, "p-host", HOST_KEY)).json()).hostId, "p-host");
  // A refresh takes the host off the roster for a moment.
  assert.equal((await postAs({ op: "leave", room, peer: "p-host" }, HOST_KEY)).status, 200);
  assert.equal((await pollAs(room, "p-host", THIEF_KEY)).status, 403);
  // The host's phone sleeps for ten minutes: off the roster, lease lapsed.
  now += 10 * 60_000;
  assert.equal((await pollAs(room, "p-host", THIEF_KEY)).status, 403);
  assert.equal((await postAs({ op: "mail", room, from: "p-host", to: "*", payload: { t: "snapshot" } }, THIEF_KEY)).status, 403);
  // It wakes up and has its id, and its room, back.
  assert.equal((await (await pollAs(room, "p-host", HOST_KEY)).json()).hostId, "p-host");
  // A goodbye for good keeps the key too: the same page may come back (Back).
  assert.equal((await postAs({ op: "leave", room, peer: "p-host", drop: true }, HOST_KEY)).status, 200);
  assert.equal((await pollAs(room, "p-host", THIEF_KEY)).status, 403);
  assert.equal((await pollAs(room, "p-host", HOST_KEY)).status, 200);
  // Two quiet hours on, nobody follows the id any more and it is free again.
  now += 2 * 60 * 60 * 1000 + 1;
  assert.equal((await pollAs(room, "p-host", THIEF_KEY)).status, 200);
});
