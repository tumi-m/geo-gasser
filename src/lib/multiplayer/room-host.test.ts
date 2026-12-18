import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  BIND_PEER_KEY_SQL,
  CLAIM_HOST_SQL,
  CURRENT_HOST_SQL,
  DROP_LEAVER_MAIL_SQL,
  HOST_TABLE_SQL,
  MAILBOX_PAGE_SQL,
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

test("Postgres: a deliberate goodbye sweeps all the leaver's mail but keeps its goodbyes", async () => {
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
    // With no direct link the match went to the guest by mail, and so did a signal.
    await mail("host", "guest", { t: "snapshot" });
    await db.query(
      `INSERT INTO webrtc_signals (room, to_peer, from_peer, kind, payload) VALUES ('ROOM29','guest','host','ice','{"candidate":""}')`,
    );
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

test("Postgres: a page's first poll skips old snapshots; a goodbye, the rest of its mail and fresh news still reach it", async () => {
  const db = new PGlite();
  try {
    await db.exec(SIGNAL_TABLE_SQL);
    const add = (from: string, to: string, payload: unknown, ageSec: number, kind = "mail") =>
      db.query(
        `INSERT INTO webrtc_signals (room, to_peer, from_peer, kind, payload, created_at)
         VALUES ('ROOM31', $1, $2, $3, $4, now() - make_interval(secs => $5))`,
        [to, from, kind, JSON.stringify(payload), ageSec],
      );
    await db.query(
      `INSERT INTO webrtc_signals (room, to_peer, from_peer, kind, payload) VALUES ('ROOM32','*','x','mail','{}')`,
    );
    await add("host", "*", { t: "snapshot", seq: 0 }, 61);
    await add("host", "*", { t: "snapshot", seq: 1 }, 20);
    await add("host", "*", { t: "beat", seq: 1 }, 20);
    await add("old-guest", "*", { t: "bye" }, 20);
    await add("host", "*", "not an object", 20);
    await add("host", "late", { t: "snapshot", seq: 2 }, 20);
    await add("host", "late", { t: "lock" }, 20);
    await add("host", "late", { candidate: "" }, 20, "ice");
    await add("host", "other", { t: "snapshot", seq: 2 }, 20);
    await add("late", "*", { t: "hello" }, 20);
    await add("host", "*", { t: "snapshot", seq: 3 }, 4);
    await add("host", "late", { t: "snapshot", seq: 4 }, 4);
    const rows = async (since: number) =>
      (
        await db.query<{ kind: string; payload: { t?: string; seq?: number } | string; stale: boolean }>(
          MAILBOX_PAGE_SQL,
          ["ROOM31", "late", since],
        )
      ).rows;
    const name = (r: Awaited<ReturnType<typeof rows>>[number]) =>
      r.kind !== "mail" ? r.kind : typeof r.payload === "string" ? r.payload : `${r.payload.t}${r.payload.seq ?? ""}`;
    /** What the relay hands over: the page without its stale rows. */
    const page = async (since: number) => (await rows(since)).filter((r) => !r.stale).map(name);
    // The skipped rows are still on the page, flagged, so the cursor moves past them.
    assert.deepEqual(
      (await rows(0)).filter((r) => r.stale).map(name),
      ["snapshot1", "snapshot2"],
    );
    assert.ok((await rows(1)).every((r) => r.stale === false));
    // A fresh page reads the room as it is, not as it was twenty seconds ago.
    assert.deepEqual(await page(0), ["beat1", "bye", "not an object", "lock", "ice", "snapshot3", "snapshot4"]);
    // A page that has polled before reads everything after its cursor, in order.
    assert.deepEqual(await page(1), [
      "snapshot1",
      "beat1",
      "bye",
      "not an object",
      "snapshot2",
      "lock",
      "ice",
      "snapshot3",
      "snapshot4",
    ]);
  } finally {
    await db.close();
  }
});
