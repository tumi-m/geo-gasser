import assert from "node:assert/strict";
import { test } from "node:test";
import { P2PRoom } from "./p2p.ts";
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
