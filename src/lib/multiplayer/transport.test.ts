import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchSocketUrl, queueCommand } from "./transport.ts";
import { parseClientMessage, type ClientMessage } from "./wire.ts";

const identity = { key: "k-0123456789abcdef", name: "Traveler" };

describe("match socket url", () => {
  it("upgrades http origins to the matching websocket scheme", () => {
    assert.match(matchSocketUrl("https://match.example.dev", "abc123", identity), /^wss:/);
    assert.match(matchSocketUrl("http://127.0.0.1:8787", "abc123", identity), /^ws:/);
  });

  it("keeps a websocket origin at its own security level", () => {
    // Mapping wss: to ws: hands the browser a mixed-content URL it refuses to
    // open from an HTTPS page, and online play never connects.
    assert.match(matchSocketUrl("wss://match.example.dev", "abc123", identity), /^wss:/);
    assert.match(matchSocketUrl("ws://127.0.0.1:8787", "abc123", identity), /^ws:/);
  });

  it("uppercases the room, trims trailing slashes and carries the identity", () => {
    const url = new URL(
      matchSocketUrl("https://match.example.dev//", "abc123", {
        key: "k-0123456789abcdef",
        name: "Traveler",
        avatarId: "grok",
        difficulty: "hard",
        matchLength: "escape",
        atlas: { preset: "za", nations: ["ZA"] },
      }),
    );
    assert.equal(url.pathname, "/room/ABC123");
    // The secret key rides the upgrade; the id other players see is the
    // server's hash of it, so the URL never carries an id to copy.
    assert.equal(url.searchParams.get("key"), "k-0123456789abcdef");
    assert.equal(url.searchParams.get("playerId"), null);
    assert.equal(url.searchParams.get("avatarId"), "grok");
    assert.equal(url.searchParams.get("difficulty"), "hard");
    assert.equal(url.searchParams.get("matchLength"), "escape");
    assert.equal(url.searchParams.get("atlas"), '{"preset":"za","nations":["ZA"]}');
  });

  it("omits identity fields that were not set", () => {
    const url = new URL(matchSocketUrl("https://match.example.dev", "abc123", identity));
    assert.equal(url.searchParams.get("avatarId"), null);
    assert.equal(url.searchParams.get("atlas"), null);
  });
});

describe("reconnect outbox", () => {
  const lock = (questionIndex: number): ClientMessage => ({
    t: "lock",
    lat: 1,
    lng: 2,
    questionIndex,
  });

  it("holds the commands a dropped socket could not carry", () => {
    let outbox: ClientMessage[] = [];
    outbox = queueCommand(outbox, { t: "pin", lat: 1, lng: 2, questionIndex: 0 });
    outbox = queueCommand(outbox, lock(0));
    assert.deepEqual(
      outbox.map((m) => m.t),
      ["pin", "lock"],
    );
  });

  it("keeps only the newest of a kind, in the order the kinds were issued", () => {
    let outbox: ClientMessage[] = [];
    outbox = queueCommand(outbox, lock(0));
    outbox = queueCommand(outbox, { t: "pin", lat: 3, lng: 4, questionIndex: 1 });
    outbox = queueCommand(outbox, lock(1));
    assert.deepEqual(outbox, [
      { t: "pin", lat: 3, lng: 4, questionIndex: 1 },
      lock(1),
    ]);
  });

  it("never queues a heartbeat or an identity announcement", () => {
    let outbox: ClientMessage[] = [];
    outbox = queueCommand(outbox, { t: "ping" });
    outbox = queueCommand(outbox, { t: "hello", name: "Traveler" });
    assert.deepEqual(outbox, []);
  });
});

describe("room URL rules", () => {
  it("carries a health duel and a movement rule, and leaves the defaults out", () => {
    const base = { key: "k", name: "N" };
    const url = new URL(matchSocketUrl("https://m.example.dev", "abc", { ...base, duelRule: "health", movement: "nmpz" }));
    assert.equal(url.searchParams.get("duelRule"), "health");
    assert.equal(url.searchParams.get("movement"), "nmpz");
    const plain = new URL(matchSocketUrl("https://m.example.dev", "abc", { ...base, duelRule: "points", movement: "moving" }));
    assert.equal(plain.searchParams.get("duelRule"), null);
    assert.equal(plain.searchParams.get("movement"), null);
  });
});


describe("party rooms", () => {
  it("say so in the socket URL; a duel does not", () => {
    const base = { key: "k1", name: "Ada" };
    assert.equal(
      new URL(matchSocketUrl("https://m.example", "abc234", { ...base, party: true })).searchParams.get("party"),
      "1",
    );
    assert.equal(new URL(matchSocketUrl("https://m.example", "abc234", base)).searchParams.has("party"), false);
  });

  it("accept a goodbye that is sent once and never replayed", () => {
    // Leave gives the seat up at once; replaying it after a reconnect would
    // throw the same player out of the room they just came back to.
    const bye = parseClientMessage({ t: "leave" });
    assert.deepEqual(bye, { t: "leave" });
    assert.deepEqual(queueCommand([], bye!), []);
  });
});
