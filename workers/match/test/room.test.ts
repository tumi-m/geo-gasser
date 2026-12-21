import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sanitizeName } from "../../../src/lib/multiplayer/protocol.ts";
import { MatchRoom } from "../src/index.ts";
import { connect, drop, makeCtx, ring, say } from "./harness.ts";

const newRoom = () => new MatchRoom(makeCtx() as never, { ALLOWED_ORIGIN: "*" } as never);
const key = (who: string) => `k-${who.padEnd(32, "0")}`;

/** Alice and Bob in a duel whose first place is live. */
async function liveDuel() {
  const room = newRoom();
  const a = await connect(room, "ABCDEF", { key: key("alice"), name: "Alice" });
  const b = await connect(room, "ABCDEF", { key: key("bob"), name: "Bob" });
  await say(room, a, { t: "intro", questionIndex: 0 });
  assert.equal(a.state().phase, "round_active");
  return { room, a, b, bobId: b.selfId() };
}

describe("who a socket is", () => {
  it("is decided by its secret key: the same key is the same player, a refresh keeps the seat", async () => {
    const room = newRoom();
    const first = await connect(room, "ABCDEF", { key: key("alice"), name: "Alice" });
    await drop(room, first);
    const again = await connect(room, "ABCDEF", { key: key("alice"), name: "Alice" });
    assert.equal(again.selfId(), first.selfId());
    assert.equal(again.state().players.length, 1);
    // The id everyone sees is not the key, and says nothing about it.
    assert.match(first.selfId(), /^p-[0-9a-f]{24}$/);
    assert.ok(!first.selfId().includes("alice"));
  });

  it("cannot be claimed by naming a rival's public id", async () => {
    const { room, a, bobId } = await liveDuel();
    // Alice reads Bob's id off her snapshot and connects "as" him, every way a URL could say it.
    for (const params of [{ playerId: bobId }, { key: bobId }, { key: bobId, playerId: bobId }]) {
      const forged = await connect(room, "ABCDEF", { ...params, name: "Bob" });
      assert.notEqual(forged.selfId(), bobId);
      await say(room, forged, { t: "lock", lat: -60, lng: -140, questionIndex: 0 });
      await say(room, forged, { t: "leave" });
    }
    const after = a.state();
    assert.equal(after.phase, "round_active", "the match is still on");
    const bob = after.players.find((p) => p.id === bobId)!;
    assert.equal(bob.connected, true);
    assert.equal(bob.locked, false, "nobody locked a guess for Bob");
    assert.equal(after.players.length, 2, "a stranger takes no seat in a live duel");
  });

  it("a party guest cannot unseat the host by naming the host's id", async () => {
    const room = newRoom();
    const host = await connect(room, "PARTYABCDEF", { key: key("hana"), name: "Hana", party: "1" });
    await connect(room, "PARTYABCDEF", { key: key("gus"), name: "Gus", party: "1" });
    const hostId = host.selfId();
    const forged = await connect(room, "PARTYABCDEF", { key: hostId, name: "Hana", party: "1" });
    await say(room, forged, { t: "leave" });
    await say(room, forged, { t: "start" });
    const after = host.state();
    assert.equal(after.hostId, hostId);
    assert.equal(after.phase, "waiting_for_players");
    assert.deepEqual(after.players.map((p) => p.name), ["Hana", "Gus"]);
  });
});

describe("names", () => {
  it("are cleaned the way the peer-to-peer host cleans them", async () => {
    const room = newRoom();
    const names = ["\u202Etsoh eht ma I", "      ", "<img src=x>\u0000\u200B\u200B", "😀".repeat(12) + "x"];
    const host = await connect(room, "PARTYNAMES", { key: key("host"), name: "Host", party: "1" });
    for (const [i, name] of names.entries()) await connect(room, "PARTYNAMES", { key: key(`guest${i}`), name, party: "1" });
    const seated = host.state().players.slice(1).map((p) => p.name);
    assert.equal(seated.length, names.length);
    // A party tells same-named players apart ("Traveler 2"), so compare the stem.
    seated.forEach((name, i) => assert.ok(name.startsWith(sanitizeName(names[i])), `seat ${i + 1}: ${JSON.stringify(name)}`));
    const unwanted = ["\u202E", "\u200B", "\u0000", "<", ">"];
    assert.ok(seated.every((name) => !unwanted.some((c) => name.includes(c))));
  });
});

describe("a visitor the room turned away", () => {
  it("is seated in a duel once a seat is free and the room is called back", async () => {
    const { room, a, b } = await liveDuel();
    const cat = await connect(room, "ABCDEF", { key: key("cat"), name: "Cat" });
    assert.equal(cat.state().players.length, 2, "no seat in a live duel");
    // Bob goes; his seat is forfeited after the grace, and Ann calls a rematch.
    await say(room, b, { t: "leave" });
    assert.equal(a.state().phase, "match_complete");
    assert.equal(a.state().forfeitCause, "left");
    await say(room, a, { t: "rematch" });
    assert.equal(a.state().phase, "rematch_pending");
    assert.deepEqual(a.state().players.map((p) => p.name), ["Alice"]);
    // Cat, still on the page, asks again.
    await say(room, cat, { t: "hello", name: "Cat" });
    const after = a.state();
    assert.deepEqual(after.players.map((p) => p.name), ["Alice", "Cat"]);
    assert.notEqual(after.phase, "rematch_pending", "two players: the duel starts");
  });

  it("a hello never opens a room or touches one in play", async () => {
    const { room, a } = await liveDuel();
    const cat = await connect(room, "ABCDEF", { key: key("cat"), name: "Cat" });
    const before = a.state().seq;
    await say(room, cat, { t: "hello", name: "Cat" });
    assert.equal(a.state().seq, before);
  });
});

describe("a dropped connection", () => {
  it("keeps its seat through the grace and forfeits after it", async () => {
    const { room, a, b } = await liveDuel();
    await drop(room, b);
    assert.equal(a.state().phase, "round_active");
    const back = await connect(room, "ABCDEF", { key: key("bob"), name: "Bob" });
    assert.equal(back.state().players.find((p) => p.name === "Bob")!.connected, true);
    await drop(room, back);
    // The grace runs out: Date.now() is past the deadline once it is rewound.
    const leaves = (await (room as unknown as { ctx: ReturnType<typeof makeCtx> }).ctx.storage.get("pendingLeaves")) as Record<string, number>;
    for (const id of Object.keys(leaves)) leaves[id] = 0;
    await (room as unknown as { ctx: ReturnType<typeof makeCtx> }).ctx.storage.put("pendingLeaves", leaves);
    await ring(room);
    assert.equal(a.state().phase, "match_complete");
    assert.deepEqual(a.state().winnerIds, [a.selfId()]);
    // The results say the connection was lost, not that Bob chose to leave.
    assert.equal(a.state().forfeitCause, "dropped");
  });
});
