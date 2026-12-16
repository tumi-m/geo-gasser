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
  // Mail for everyone else is left alone.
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

test("a host's goodbye takes what it said to the whole room with it; what it said to someone stays", async () => {
  const room = `test-${crypto.randomUUID()}`;
  await poll(room, "host");
  // Alone in its room, the host's heartbeat goes to nobody in particular.
  await post({ op: "mail", room, from: "host", to: "*", payload: { t: "snapshot" } });
  await post({ op: "mail", room, from: "host", to: "guest", payload: { t: "bye" } });
  await post({ op: "mail", room, from: "guest", to: "*", payload: { t: "hello" } });
  await post({ op: "leave", room, peer: "host", drop: true });
  // A newcomer no longer reads the departed host's room and waits in it.
  const late = await poll(room, "late");
  assert.deepEqual(
    late.mail.map((m: { from: string }) => m.from),
    ["guest"],
  );
  // The guest it was meant for still hears the goodbye.
  const guest = await poll(room, "guest");
  assert.deepEqual(
    guest.mail.map((m: { payload: { t: string } }) => m.payload.t),
    ["bye"],
  );
});
