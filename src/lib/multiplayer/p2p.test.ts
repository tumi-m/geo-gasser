import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { loadFollowedHost, saveFollowedHost } from "./follow.ts";
import { P2PRoom, type P2PRoomOptions } from "./p2p.ts";
import { newPeerKey, PEER_KEY_HEADER } from "./peer-key.ts";
import { handleSignaling } from "./signaling.server.ts";

/** Enough of RTCPeerConnection for the room to keep a slot per pair. */
class FakePeerConnection {
  connectionState = "new";
  signalingState = "stable";
  remoteDescription = null;
  localDescription = null;
  onicecandidate: unknown;
  onconnectionstatechange: unknown;
  onnegotiationneeded: unknown;
  ondatachannel: unknown;
  createDataChannel(label: string) {
    return { label, readyState: "connecting", send() {}, close() {} };
  }
  close() {
    this.connectionState = "closed";
  }
  restartIce() {}
}

test("a party host away for two minutes keeps its room: the star stays built around it", async (t) => {
  let now = 50_000_000;
  t.mock.method(Date, "now", () => now);
  const g = globalThis as Record<string, unknown>;
  const realPc = g.RTCPeerConnection;
  g.RTCPeerConnection = FakePeerConnection;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) =>
    handleSignaling(new Request(new URL(String(input), "http://localhost"), init))) as typeof fetch;
  const rooms: P2PRoom[] = [];
  t.after(() => {
    for (const r of rooms) (r as unknown as { closed: boolean }).closed = true;
    globalThis.fetch = realFetch;
    g.RTCPeerConnection = realPc;
  });

  const room = `atlas-party-${crypto.randomUUID().slice(0, 8)}`;
  const make = (selfId: string) => {
    const r = new P2PRoom({ room, selfId, name: selfId, star: true, iceServers: [] });
    rooms.push(r);
    return r;
  };
  const poll = (r: P2PRoom) => (r as unknown as { pollOnce(): Promise<void> }).pollOnce();
  const links = (r: P2PRoom) => r.peerList().map((p) => p.id).sort();
  const host = make("p-host");
  const g1 = make("p-guest1");
  const g2 = make("p-guest2");
  await poll(host);
  await poll(g1);
  await poll(g2);
  await poll(host);
  assert.deepEqual(links(host), ["p-guest1", "p-guest2"]);
  // The game now knows its host (the first snapshot said so): everyone pins it.
  host.setHub("p-host");
  g1.setHub("p-host");
  g2.setHub("p-host");

  // The host's phone sleeps for just over two minutes; the guests keep polling.
  for (let i = 0; i < 26; i++) {
    now += 5_000;
    await poll(g1);
    await poll(g2);
  }
  assert.deepEqual(links(g1), [], "the host is off the roster while it sleeps");
  // The host wakes up. Nobody took its room, and the star is whole again.
  await poll(host);
  await poll(g1);
  await poll(g2);
  await poll(host);
  assert.deepEqual(links(host), ["p-guest1", "p-guest2"], "the host links with every guest again");
  assert.deepEqual(links(g1), ["p-host"]);
  assert.deepEqual(links(g2), ["p-host"]);

  // A latecomer arriving in such a gap opens a room of its own (the relay
  // has no host to give it). The party's players still follow their host.
  const late = make("p-late");
  for (let i = 0; i < 26; i++) {
    now += 5_000;
    await poll(g1);
    await poll(g2);
  }
  await poll(late);
  await poll(host);
  await poll(g1);
  await poll(g2);
  await poll(host);
  assert.deepEqual(links(g1), ["p-host"], "a guest dials its own host, never a stranger's hub");
  assert.deepEqual(links(g2), ["p-host"]);
  assert.ok(links(host).includes("p-guest1") && links(host).includes("p-guest2"), "the host keeps its guests");
});

/** Real rooms against the real relay, with a clock the test moves. */
function relayRooms(t: TestContext, start: number) {
  const clock = { now: start };
  t.mock.method(Date, "now", () => clock.now);
  const g = globalThis as Record<string, unknown>;
  const realPc = g.RTCPeerConnection;
  g.RTCPeerConnection = FakePeerConnection;
  const realFetch = globalThis.fetch;
  /** Holds GETs back until released, to put a poll "on the wire". */
  const held: Array<() => void> = [];
  let holdGets = false;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(new URL(String(input), "http://localhost"), init);
    if (holdGets && request.method === "GET") await new Promise<void>((resolve) => held.push(resolve));
    return handleSignaling(request);
  }) as typeof fetch;
  const rooms: P2PRoom[] = [];
  t.after(() => {
    for (const r of rooms) (r as unknown as { closed: boolean }).closed = true;
    globalThis.fetch = realFetch;
    g.RTCPeerConnection = realPc;
  });
  const roomName = `atlas-party-${crypto.randomUUID().slice(0, 8)}`;
  const seen: Record<string, string> = {};
  return {
    clock,
    roomName,
    seen,
    make(selfId: string, onMessage?: P2PRoomOptions["onMessage"]) {
      const r = new P2PRoom({
        room: roomName,
        selfId,
        name: selfId,
        star: true,
        iceServers: [],
        onRoomHost: (id) => (seen[selfId] = id),
        onMessage,
      });
      rooms.push(r);
      return r;
    },
    poll: (r: P2PRoom) => (r as unknown as { pollOnce(): Promise<void> }).pollOnce(),
    hold(on: boolean) {
      holdGets = on;
      if (!on) for (const release of held.splice(0)) release();
    },
    /** Who holds the room, read without taking it. */
    lease: async () =>
      (await (await handleSignaling(new Request(`http://localhost/api/rtc?room=${roomName}&peer=p-observer&guest=1`))).json())
        .hostId as string | undefined,
  };
}

test("a guest reloading while its host sleeps keeps following that host and is never handed the room", async (t) => {
  const { clock, roomName, seen, make, poll, lease } = relayRooms(t, 90_000_000);
  const tab = new Map<string, string>();
  const storage = {
    getItem: (k: string) => tab.get(k) ?? null,
    setItem: (k: string, v: string) => void tab.set(k, v),
    removeItem: (k: string) => void tab.delete(k),
  };
  const host = make("p-host");
  const g1 = make("p-guest1");
  await poll(host);
  await poll(g1);
  host.setHub("p-host");
  // The guest's game names its host (match-app saves it as it follows it).
  g1.setHub("p-host");
  saveFollowedHost(storage, roomName, "p-host", clock.now);

  // The host's phone sleeps for over two minutes; then guest 1 reloads.
  for (let i = 0; i < 26; i++) {
    clock.now += 5_000;
    await poll(g1);
  }
  (g1 as unknown as { closed: boolean }).closed = true;
  delete seen["p-guest1"];
  const reloaded = make("p-guest1");
  // As use-p2p-room does: the hub is set before the first poll.
  reloaded.setHub(loadFollowedHost(storage, roomName, clock.now));
  await poll(reloaded);
  assert.equal(seen["p-guest1"], undefined, "the reloaded page is not handed the room");
  assert.equal(await lease(), undefined, "nobody holds the room while its host sleeps");
  assert.deepEqual(reloaded.peerList().map((p) => p.id), [], "the sleeping host is off the roster");

  // The host wakes up and has its room back; the reloaded guest dials it.
  await poll(host);
  await poll(reloaded);
  assert.equal(await lease(), "p-host");
  assert.deepEqual(reloaded.peerList().map((p) => p.id), ["p-host"]);
});

test("leaving for good stops the room's polling first, so the room given up stays given up", async (t) => {
  const { make, poll, hold, lease } = relayRooms(t, 95_000_000);
  const host = make("p-host");
  await poll(host);
  host.setHub("p-host");
  assert.equal(await lease(), "p-host");

  // The poll timer firing after Leave (the page lingers for a moment) is a no-op.
  await host.leaveForGood();
  await (host as unknown as { poll(): Promise<void> }).poll();
  assert.equal(await lease(), undefined, "the leaver did not take its room back");

  // A poll already on the wire when Leave is pressed lands before the goodbye.
  const again = make("p-host2");
  await poll(again);
  again.setHub("p-host2");
  hold(true);
  const onTheWire = poll(again);
  const goodbye = again.leaveForGood();
  // The relay is slow to answer that poll: anything else sent now gets there first.
  await new Promise((resolve) => setTimeout(resolve, 20));
  hold(false);
  await Promise.all([onTheWire, goodbye]);
  assert.equal(await lease(), undefined, "the room is free for the next visitor");
});

test("a host's goodbye reaches a guest that was briefly off the relay, though the host left for good", async (t) => {
  const { clock, make, poll } = relayRooms(t, 97_000_000);
  const heard: Array<[string, unknown]> = [];
  const host = make("p-host");
  const guest = make("p-guest", (from, data) => heard.push([from, data]));
  host.setHub("p-host");
  guest.setHub("p-host");
  await poll(host);
  await poll(guest);
  await poll(host);
  assert.deepEqual(host.peerList().map((p) => p.id), ["p-guest"]);
  // The guest's phone sleeps past the roster's 30 s: the host's pair to it goes.
  clock.now += 35_000;
  await poll(host);
  assert.deepEqual(host.peerList().map((p) => p.id), []);
  // The host leaves (match-app's leaveTo): its goodbye, then Leave a moment later.
  host.send({ t: "bye" });
  await new Promise((resolve) => setTimeout(resolve, 10));
  clock.now += 150;
  await host.leaveForGood();
  // The guest wakes within the minute and is told.
  clock.now += 10_000;
  await poll(guest);
  assert.deepEqual(heard, [["p-host", { t: "bye" }]]);
});

test("a room sends its key with every request, and nobody else can speak as its peer", async (t) => {
  const g = globalThis as Record<string, unknown>;
  const realPc = g.RTCPeerConnection;
  g.RTCPeerConnection = FakePeerConnection;
  const realFetch = globalThis.fetch;
  /** What each request said it was, which key it carried, and the relay's answer. */
  const sent: Array<{ what: string; key: string | null; status: number }> = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(new URL(String(input), "http://localhost"), init);
    const what =
      request.method === "GET"
        ? `poll ${new URL(request.url).searchParams.get("peer")}`
        : `${((await request.clone().json()) as { op: string }).op}`;
    const response = await handleSignaling(request);
    sent.push({ what, key: request.headers.get(PEER_KEY_HEADER), status: response.status });
    return response;
  }) as typeof fetch;
  const rooms: P2PRoom[] = [];
  t.after(() => {
    for (const r of rooms) (r as unknown as { closed: boolean }).closed = true;
    globalThis.fetch = realFetch;
    g.RTCPeerConnection = realPc;
  });
  const room = `atlas-${crypto.randomUUID().slice(0, 8)}`;
  const heard: Array<[string, unknown]> = [];
  const make = (selfId: string, peerKey?: string) => {
    const r = new P2PRoom({
      room,
      selfId,
      peerKey,
      name: selfId,
      iceServers: [],
      onMessage: (from, data) => selfId === "p-host" && heard.push([from, data]),
    });
    rooms.push(r);
    return r;
  };
  const poll = (r: P2PRoom) => (r as unknown as { pollOnce(): Promise<void> }).pollOnce();
  /** Wait for the relay to have answered `count` requests of a kind, not for a guessed time. */
  const answered = async (what: string, count = 1) => {
    for (let i = 0; i < 500 && sent.filter((s) => s.what === what).length < count; i++) {
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
  };
  const hostKey = newPeerKey();
  const guestKey = newPeerKey();
  const host = make("p-host", hostKey);
  const guest = make("p-guest", guestKey);
  await poll(host);
  await poll(guest);
  // No data channel yet: the guest's hello goes by relay mail, signed by its key.
  guest.send({ t: "hello", peerId: "p-guest" });
  await (guest as unknown as { sendSignal(to: string, kind: string, payload: unknown): Promise<void> }).sendSignal(
    "p-host",
    "ice",
    { candidate: "" },
  );
  await answered("mail");
  await poll(host);
  assert.deepEqual(heard, [["p-guest", { t: "hello", peerId: "p-guest" }]]);
  await guest.leaveForGood();
  host.close();
  await answered("leave", 2);
  const keyOf = (what: string) => (what.endsWith("p-host") ? hostKey : what.endsWith("p-guest") ? guestKey : null);
  const order = sent.map((s) => s.what);
  assert.deepEqual(order.slice(0, 2), ["poll p-host", "poll p-guest"]);
  // The hello and the signal go out together, so either may be answered first.
  assert.deepEqual(order.slice(2, 4).sort(), ["mail", "signal"]);
  assert.deepEqual(order.slice(4), ["poll p-host", "leave", "leave"]);
  assert.ok(sent.every((s) => s.status === 200), "the relay took every request");
  assert.ok(
    sent.every((s) => s.key === hostKey || s.key === guestKey),
    "every request carried its page's key",
  );
  assert.ok(sent.filter((s) => s.what.startsWith("poll")).every((s) => s.key === keyOf(s.what)));

  // A page with the host's id but not its key (or none) is turned away.
  sent.length = 0;
  await assert.rejects(poll(make("p-host", newPeerKey())), /403/);
  await assert.rejects(poll(make("p-host")), /403/);
  // The real host, back from a refresh with its key, is let in.
  await poll(make("p-host", hostKey));
  assert.deepEqual(
    sent.map((s) => s.status),
    [403, 403, 200],
  );
});

/**
 * A host and a guest on the real relay with a clock the test moves. The host
 * ("p-m…") dials the guest ("p-a…"): the larger id dials. Requests from a peer
 * in `offline` fail, as they do while its network is down.
 */
function outageRooms(t: TestContext, start: number) {
  const clock = { now: start };
  t.mock.method(Date, "now", () => clock.now);
  const g = globalThis as Record<string, unknown>;
  const realPc = g.RTCPeerConnection;
  g.RTCPeerConnection = FakePeerConnection;
  const realFetch = globalThis.fetch;
  const offline = new Set<string>();
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(new URL(String(input), "http://localhost"), init);
    const peer =
      request.method === "GET"
        ? new URL(request.url).searchParams.get("peer")
        : ((await request.clone().json()) as { from?: string; peer?: string }).from;
    if (peer && offline.has(peer)) throw new TypeError("Failed to fetch");
    return handleSignaling(request);
  }) as typeof fetch;
  const rooms: P2PRoom[] = [];
  t.after(() => {
    for (const r of rooms) (r as unknown as { stop(): void }).stop();
    globalThis.fetch = realFetch;
    g.RTCPeerConnection = realPc;
  });
  const room = `atlas-party-${crypto.randomUUID().slice(0, 8)}`;
  type Inside = {
    peers: Map<string, { pc: FakePeerConnection; terminal?: boolean; recoveryAttempts: number }>;
    pollOnce(): Promise<void>;
    poll(): Promise<void>;
    watchdog(): void;
    anyPairConnecting(): boolean;
    schedulePoll(delay: number): void;
  };
  const make = (selfId: string) => {
    const r = new P2PRoom({ room, selfId, name: selfId, star: true, iceServers: [] });
    // The test runs each poll itself; none is left to fire on a timer.
    (r as unknown as Inside).schedulePoll = () => {};
    r.setHub("p-m-host");
    rooms.push(r);
    return r;
  };
  const inside = (r: P2PRoom) => r as unknown as Inside;
  const host = make("p-m-host");
  const guest = make("p-a-guest");
  return {
    clock,
    offline,
    host,
    guest,
    /** The host's pair with the guest. */
    pair: () => inside(host).peers.get("p-a-guest")!,
    pollOnce: (r: P2PRoom) => inside(r).pollOnce(),
    /** A poll as the loop runs it: a failure is caught and remembered. */
    poll: (r: P2PRoom) => inside(r).poll(),
    watchdog: (r: P2PRoom) => inside(r).watchdog(),
    fastPolling: (r: P2PRoom) => inside(r).anyPairConnecting(),
  };
}

test("a pair given up on during an outage is dialled again once the relay answers", async (t) => {
  const { clock, offline, host, guest, pair, pollOnce, poll, watchdog } = outageRooms(t, 150_000_000);
  await pollOnce(host);
  await pollOnce(guest);
  await pollOnce(host);
  const first = pair().pc;
  // The host's network drops for 52 s; its link with the guest never comes up.
  offline.add("p-m-host");
  for (let i = 0; i < 26; i++) {
    clock.now += 2_000;
    await poll(host);
    await pollOnce(guest);
    watchdog(host);
  }
  assert.equal(pair().terminal, true, "the dialer has given up on the pair");
  const givenUp = pair().pc;
  assert.notEqual(givenUp, first, "it rebuilt the pair before giving up");
  // The network is back and the relay answers: the pair gets a fresh start
  // and the dialer rebuilds it at its next tick, not never.
  offline.delete("p-m-host");
  clock.now += 2_000;
  await poll(host);
  assert.equal(pair().terminal, false);
  assert.equal(pair().recoveryAttempts, 0);
  watchdog(host);
  assert.notEqual(pair().pc, givenUp, "the dialer dials again");
  assert.equal(givenUp.connectionState, "closed");
  assert.equal(pair().recoveryAttempts, 1);
});

test("a pair given up on is tried again once a minute, without fast polling", async (t) => {
  const { clock, host, guest, pair, pollOnce, watchdog, fastPolling } = outageRooms(t, 160_000_000);
  await pollOnce(host);
  await pollOnce(guest);
  await pollOnce(host);
  // Both pages stay online, but the link never comes up (a blocked network).
  const tick = async (ms: number) => {
    clock.now += ms;
    await pollOnce(host);
    await pollOnce(guest);
    watchdog(host);
    watchdog(guest);
  };
  for (let i = 0; i < 26; i++) await tick(2_000);
  assert.equal(pair().terminal, true);
  assert.equal(fastPolling(host), false, "a pair given up on does not hold the room at the fast poll");
  const givenUp = pair().pc;
  for (let i = 0; i < 10; i++) await tick(2_000);
  assert.equal(pair().pc, givenUp, "not straight away");
  for (let i = 0; i < 20; i++) await tick(2_000);
  const retried = pair().pc;
  assert.notEqual(retried, givenUp, "a minute on, the dialer tries the pair again");
  assert.equal(pair().terminal, true, "quietly: it counts as given up until it connects");
  assert.equal(fastPolling(host), false);
  for (let i = 0; i < 10; i++) await tick(2_000);
  assert.equal(pair().pc, retried, "and then waits another minute");
});

test("the browser saying the network is back gives every pair still down another go", async (t) => {
  const g = globalThis as Record<string, unknown>;
  const hadWindow = "window" in g;
  const page = new EventTarget();
  if (!hadWindow) g.window = page;
  t.after(() => {
    if (!hadWindow) delete g.window;
  });
  const { clock, host, guest, pair, pollOnce, watchdog } = outageRooms(t, 170_000_000);
  await host.join();
  await pollOnce(guest);
  await pollOnce(host);
  for (let i = 0; i < 26; i++) {
    clock.now += 2_000;
    await pollOnce(guest);
    await pollOnce(host);
    watchdog(host);
  }
  assert.equal(pair().terminal, true);
  const givenUp = pair().pc;
  (g.window as EventTarget).dispatchEvent(new Event("online"));
  assert.equal(pair().terminal, false);
  watchdog(host);
  assert.notEqual(pair().pc, givenUp);
});

test("a reloaded page never hears the old snapshots its first poll skipped", async (t) => {
  const { clock, roomName, make, poll } = relayRooms(t, 180_000_000);
  const host = make("p-host");
  await poll(host);
  const mail = (payload: unknown) =>
    handleSignaling(
      new Request("http://localhost/api/rtc", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "mail", room: roomName, from: "p-host", to: "p-guest", payload }),
      }),
    );
  // Before the reload: a beat that still counts, then the old match by mail.
  await mail({ t: "beat", seq: 50, sentAt: 1 });
  await mail({ t: "snapshot", state: { seq: 50 }, sentAt: 1 });
  await mail({ t: "snapshot", state: { seq: 51 }, sentAt: 1 });
  clock.now += 20_000;
  const heard: unknown[] = [];
  const reloaded = make("p-guest", (_from, data) => heard.push(data));
  await poll(reloaded);
  await poll(reloaded);
  await poll(reloaded);
  assert.deepEqual(heard, [{ t: "beat", seq: 50, sentAt: 1 }]);
});
