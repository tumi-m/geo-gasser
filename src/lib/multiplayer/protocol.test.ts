import assert from "node:assert/strict";
import { test } from "node:test";
import { makeRoomCode, roomCodeFrom, roomKindFrom } from "./protocol.ts";

test("a pasted code is cleaned before it is cut to six", () => {
  assert.equal(roomCodeFrom(" k7qw3n "), "K7QW3N");
  assert.equal(roomCodeFrom("K7Q-W3N"), "K7QW3N");
  assert.equal(roomCodeFrom("K7Q W3N"), "K7QW3N");
  assert.equal(roomCodeFrom("k7q"), "K7Q");
  assert.equal(roomCodeFrom(""), "");
  assert.equal(roomCodeFrom("K7QW3NXX"), "K7QW3N");
  // The sentence a share sheet sends along with the link.
  assert.equal(roomCodeFrom("Join my Atlas Duel party: K7QW3N"), "K7QW3N");
  assert.equal(roomCodeFrom("Join my Atlas Duel room TYXKAB"), "TYXKAB");
});

test("an invite link gives its code and its kind of room", () => {
  assert.equal(roomCodeFrom("https://x.y/party/K7QW3N"), "K7QW3N");
  assert.equal(roomKindFrom("https://x.y/party/K7QW3N"), "party");
  assert.equal(roomCodeFrom("https://x.y/duel/K7QW3N?a=1"), "K7QW3N");
  assert.equal(roomKindFrom("https://x.y/duel/K7QW3N?a=1"), "duel");
  assert.equal(roomCodeFrom("  http://127.0.0.1:8083/party/k7qw3n/ "), "K7QW3N");
  assert.equal(roomCodeFrom("atlas.example/duel/ZZ9K27#x"), "ZZ9K27");
  assert.equal(roomKindFrom("k7qw3n"), null);
  assert.equal(roomKindFrom("K7Q-W3N"), null);
});

test("a fresh room code is six characters a code field keeps whole", () => {
  for (let i = 0; i < 50; i++) {
    const code = makeRoomCode();
    assert.match(code, /^[A-Z0-9]{6}$/);
    assert.equal(roomCodeFrom(code.toLowerCase()), code);
  }
});
