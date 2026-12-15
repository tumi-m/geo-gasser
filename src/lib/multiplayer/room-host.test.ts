import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { CLAIM_HOST_SQL, CURRENT_HOST_SQL, HOST_TABLE_SQL } from "./room-host.ts";

test("Postgres host claim is atomic, preserves refresh ownership and recovers expired rooms", async () => {
  const db = new PGlite();
  try {
    await db.exec(HOST_TABLE_SQL);
    const claim = async (peer: string) => {
      const { rows } = await db.query<{ peer_id: string }>(CLAIM_HOST_SQL, ["ROOM26", peer]);
      return rows[0].peer_id;
    };
    const owners = await Promise.all([claim("a"), claim("b"), claim("c")]);
    assert.equal(new Set(owners).size, 1);
    const owner = owners[0];
    const guest = owner === "a" ? "b" : "a";
    assert.equal(await claim(guest), owner);
    assert.equal(await claim(owner), owner);
    await db.exec("UPDATE webrtc_room_hosts SET last_seen = now() - interval '121 seconds'");
    assert.equal(await claim(guest), guest);
    assert.equal(await claim(owner), guest);
    const rows = await db.query("SELECT * FROM webrtc_room_hosts");
    assert.equal(rows.rows.length, 1);
  } finally {
    await db.close();
  }
});

test("a guest's read of the lease never takes it, and says nobody when it has lapsed", async () => {
  const db = new PGlite();
  try {
    await db.exec(HOST_TABLE_SQL);
    const current = async () =>
      (await db.query<{ peer_id: string }>(CURRENT_HOST_SQL, ["ROOM27"])).rows[0]?.peer_id;
    const claim = async (peer: string) =>
      (await db.query<{ peer_id: string }>(CLAIM_HOST_SQL, ["ROOM27", peer])).rows[0].peer_id;
    assert.equal(await current(), undefined);
    assert.equal(await claim("host"), "host");
    assert.equal(await current(), "host");
    await db.exec("UPDATE webrtc_room_hosts SET last_seen = now() - interval '121 seconds'");
    // Lapsed: a guest reading it is told nobody holds the room, and holds nothing itself.
    assert.equal(await current(), undefined);
    assert.equal(await claim("host"), "host");
    assert.equal(await current(), "host");
  } finally {
    await db.close();
  }
});
