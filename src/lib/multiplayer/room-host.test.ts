import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  BIND_PEER_KEY_SQL,
  CLAIM_HOST_SQL,
  CURRENT_HOST_SQL,
  DROP_LEAVER_MAIL_SQL,
  HOST_TABLE_SQL,
  PEER_KEY_HELD_SQL,
  PEER_KEY_TABLE_SQL,
  SIGNAL_TABLE_SQL,
} from "./room-host.ts";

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

test("Postgres ties a peer id to the first key it hears, refuses any other, and frees it after two quiet hours", async () => {
  const db = new PGlite();
  try {
    await db.exec(PEER_KEY_TABLE_SQL);
    const bind = async (peer: string, hash: string) =>
      (await db.query(BIND_PEER_KEY_SQL, ["ROOM28", peer, hash])).rows.length > 0;
    const held = async (peer: string) => (await db.query(PEER_KEY_HELD_SQL, ["ROOM28", peer])).rows.length > 0;
    // Two pages racing for one fresh id: exactly one gets it.
    const raced = await Promise.all([bind("p-host", "a"), bind("p-host", "b"), bind("p-host", "c")]);
    assert.equal(raced.filter(Boolean).length, 1);
    const owner = ["a", "b", "c"][raced.indexOf(true)];
    const other = owner === "a" ? "b" : "a";
    assert.equal(await bind("p-host", owner), true, "the owner is let in again");
    assert.equal(await bind("p-host", other), false, "another key is refused");
    assert.equal(await held("p-host"), true, "a keyless request is refused too");
    // An id no key holds (a page from before keys) is open to keyless requests.
    assert.equal(await held("p-old"), false);
    // A key that has been quiet for two hours no longer holds its id.
    await db.exec("UPDATE webrtc_peer_keys SET last_seen = now() - interval '2 hours 1 second'");
    assert.equal(await held("p-host"), false);
    assert.equal(await bind("p-host", other), true);
    assert.equal(await bind("p-host", owner), false);
    const rows = await db.query("SELECT * FROM webrtc_peer_keys");
    assert.equal(rows.rows.length, 1);
  } finally {
    await db.close();
  }
});

test("Postgres: a deliberate goodbye sweeps the leaver's mail but keeps its goodbye to the whole room", async () => {
  const db = new PGlite();
  try {
    await db.exec(SIGNAL_TABLE_SQL);
    const mail = (from: string, to: string, payload: unknown, room = "ROOM29") =>
      db.query(`INSERT INTO webrtc_signals (room, to_peer, from_peer, kind, payload) VALUES ($1,$2,$3,'mail',$4)`, [
        room,
        to,
        from,
        JSON.stringify(payload),
      ]);
    await mail("guest", "host", { t: "hello" });
    await mail("host", "*", { t: "snapshot" });
    await mail("host", "*", "not an object");
    await mail("host", "*", { t: "bye" });
    await mail("host", "guest", { t: "bye" });
    await mail("guest", "*", { t: "hello" });
    await mail("host", "*", { t: "snapshot" }, "ROOM30");
    await db.query(DROP_LEAVER_MAIL_SQL, ["ROOM29", "host"]);
    const left = await db.query<{ room: string; from_peer: string; to_peer: string; t: string | null }>(
      `SELECT room, from_peer, to_peer, payload->>'t' AS t FROM webrtc_signals ORDER BY id`,
    );
    assert.deepEqual(
      left.rows.map((r) => [r.room, r.from_peer, r.to_peer, r.t]),
      [
        ["ROOM29", "host", "*", "bye"],
        ["ROOM29", "host", "guest", "bye"],
        ["ROOM29", "guest", "*", "hello"],
        ["ROOM30", "host", "*", "snapshot"],
      ],
    );
  } finally {
    await db.close();
  }
});
