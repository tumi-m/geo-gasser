import { z } from "zod";
import { databaseConnectionUrl, requiresSharedRoomStorage } from "../database-config.ts";
import { HOST_TABLE_SQL, CLAIM_HOST_SQL, CURRENT_HOST_SQL } from "./room-host.ts";
import type { PeerRow, RtcPollResponse, SignalRow } from "./p2p";

const ID = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const signalSchema = z.object({
  op: z.literal("signal"),
  room: ID,
  from: ID,
  to: ID,
  kind: z.enum(["offer", "answer", "ice"]),
  payload: z.unknown().refine((v) => v !== undefined && JSON.stringify(v).length <= 32_768, {
    message: "payload too large",
  }),
});
/**
 * `drop`: a deliberate goodbye (a party's Leave), not a refresh. Whatever is
 * still waiting for the peer is for the page that left, and the same peer
 * coming back (Back, a new tab) must not read it as news: a host who ended a
 * party would otherwise seat the old guests in their next room. A refresh
 * keeps its mail, so nothing sent during the reload is lost.
 *
 * What the leaver said to the whole room goes too: a host alone in its room
 * says it to nobody in particular, and the next visitor read that room and
 * waited in it for a host who had gone. A goodbye meant for someone (a host
 * ending a party with guests in it) is addressed to them and stays.
 */
const leaveSchema = z.object({ op: z.literal("leave"), room: ID, peer: ID, drop: z.boolean().optional() });
const mailSchema = z.object({
  op: z.literal("mail"),
  room: ID,
  from: ID,
  to: z.string().regex(/^[a-zA-Z0-9_*-]{1,64}$/),
  payload: z.unknown().refine((v) => v !== undefined && JSON.stringify(v).length <= 256_000, {
    message: "payload too large",
  }),
});
const postSchema = z.discriminatedUnion("op", [signalSchema, leaveSchema, mailSchema]);

/**
 * The most peers a roster lists. A party seats twenty; the headroom is for
 * refreshed tabs whose old ids have not yet expired and for visitors the room
 * turned away, so a seated player (or the host) is never cut from the list.
 */
const ROSTER_LIMIT = 64;
const PEER_TTL_MS = 30_000;
const SIGNAL_TTL_MS = 60_000;
// Keep ownership through a refresh or short network interruption. Only the
// owner's polling renews the lease; two invite-only clients can claim an
// abandoned room without depending on browser navigation history.
//
// A peer that already follows a host polls with `guest=1` and is never given
// the room. Otherwise a host whose phone slept for two minutes lost the lease
// to the first guest that polled: a guest that cannot host, while everyone
// else stopped listening to the host who could.
const HOST_TTL_MS = 120_000;

type MemPeer = { room: string; id: string; name: string; lastSeen: number };
type MemSignal = {
  id: number;
  room: string;
  to: string;
  from: string;
  kind: SignalRow["kind"] | "mail";
  payload: unknown;
  createdAt: number;
};

const mem = globalThis as typeof globalThis & {
  __atlasRtc__?: { peers: Map<string, MemPeer>; signals: MemSignal[]; seq: number };
};
function store() {
  mem.__atlasRtc__ ??= { peers: new Map(), signals: [], seq: 1 };
  return mem.__atlasRtc__;
}

const roomHosts = globalThis as typeof globalThis & {
  __atlasRoomHosts__?: Map<string, { peer: string; lastSeen: number }>;
};
function claimMemoryHost(room: string, peer: string): string {
  const hosts = (roomHosts.__atlasRoomHosts__ ??= new Map());
  const now = Date.now();
  for (const [key, host] of hosts) {
    if (now - host.lastSeen >= HOST_TTL_MS) hosts.delete(key);
  }
  let host = hosts.get(room);
  if (!host) {
    host = { peer, lastSeen: now };
    hosts.set(room, host);
  }
  if (host.peer === peer) host.lastSeen = now;
  return host.peer;
}
/** Who holds the room, without asking for it (a guest's poll). */
function memoryHost(room: string): string | undefined {
  const host = roomHosts.__atlasRoomHosts__?.get(room);
  return host && Date.now() - host.lastSeen < HOST_TTL_MS ? host.peer : undefined;
}

function pruneMem() {
  const s = store();
  const now = Date.now();
  for (const [k, p] of s.peers) if (now - p.lastSeen > PEER_TTL_MS) s.peers.delete(k);
  s.signals = s.signals.filter((sig) => now - sig.createdAt < SIGNAL_TTL_MS);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function sqlBacked(): boolean {
  return Boolean(typeof process !== "undefined" && databaseConnectionUrl(process.env));
}

async function handleGet(url: URL): Promise<Response> {
  const parsed = z
    .object({
      room: ID,
      peer: ID,
      name: z.string().max(64).default(""),
      since: z.coerce.number().int().min(0).default(0),
    })
    .safeParse({
      room: url.searchParams.get("room"),
      peer: url.searchParams.get("peer"),
      name: url.searchParams.get("name") ?? "",
      since: url.searchParams.get("since") ?? 0,
    });
  if (!parsed.success) return json({ error: "invalid query" }, 400);
  const { room, peer, name, since } = parsed.data;
  const guest = url.searchParams.get("guest") === "1";

  if (sqlBacked()) return sqlGet(room, peer, name, since, guest);

  pruneMem();
  const s = store();
  s.peers.set(`${room}:${peer}`, { room, id: peer, name, lastSeen: Date.now() });
  const peers: PeerRow[] = [...s.peers.values()]
    .filter((p) => p.room === room)
    .sort((a, b) => a.id.localeCompare(b.id))
    .slice(0, ROSTER_LIMIT)
    .map((p) => ({ id: p.id, name: p.name }));
  // One ordered page for both channels: separate limits can skip older mail.
  const page = s.signals
    .filter(
      (sig) =>
        sig.room === room &&
        sig.id > since &&
        sig.from !== peer &&
        (sig.to === peer || (sig.kind === "mail" && sig.to === "*")),
    )
    .slice(0, 200);
  const signals = page
    .filter((sig) => sig.kind !== "mail")
    .map((sig) => ({
      id: sig.id,
      from: sig.from,
      kind: sig.kind as SignalRow["kind"],
      payload: sig.payload,
    }));
  const mail = page
    .filter((sig) => sig.kind === "mail")
    .map((sig) => ({ id: sig.id, from: sig.from, payload: sig.payload }));
  const hostId = guest ? memoryHost(room) : claimMemoryHost(room, peer);
  const body: RtcPollResponse = { peers, signals, mail, hostId };
  return json(body);
}

async function handlePost(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid JSON" }, 400);
  }
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) return json({ error: "invalid request" }, 400);
  const msg = parsed.data;
  if (sqlBacked()) return sqlPost(msg);

  pruneMem();
  const s = store();
  if (msg.op === "signal") {
    s.signals.push({
      id: s.seq++,
      room: msg.room,
      to: msg.to,
      from: msg.from,
      kind: msg.kind,
      payload: msg.payload,
      createdAt: Date.now(),
    });
  } else if (msg.op === "mail") {
    s.signals.push({
      id: s.seq++,
      room: msg.room,
      to: msg.to,
      from: msg.from,
      kind: "mail",
      payload: msg.payload,
      createdAt: Date.now(),
    });
  } else {
    s.peers.delete(`${msg.room}:${msg.peer}`);
    if (msg.drop) {
      for (let i = s.signals.length - 1; i >= 0; i--) {
        const sig = s.signals[i];
        if (sig.room === msg.room && (sig.to === msg.peer || (sig.from === msg.peer && sig.to === "*")))
          s.signals.splice(i, 1);
      }
      // A host who leaves for good gives the room up with it: the next
      // arrival opens a new one at once instead of dialling a hub that is gone.
      if (roomHosts.__atlasRoomHosts__?.get(msg.room)?.peer === msg.peer)
        roomHosts.__atlasRoomHosts__.delete(msg.room);
    }
  }
  return json({ ok: true });
}

let tableSetup: Promise<void> | undefined;
function ensureTables(sql: import("../../server/room-sql.ts").Sql): Promise<void> {
  tableSetup ??= (async () => {
    await sql.query(
      `CREATE TABLE IF NOT EXISTS webrtc_peers (
       room TEXT NOT NULL, peer_id TEXT NOT NULL, name TEXT NOT NULL DEFAULT '',
       last_seen TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (room, peer_id))`,
    );
    await sql.query(
      `CREATE TABLE IF NOT EXISTS webrtc_signals (
       id BIGSERIAL PRIMARY KEY, room TEXT NOT NULL, to_peer TEXT NOT NULL,
       from_peer TEXT NOT NULL, kind TEXT NOT NULL, payload JSONB NOT NULL,
       created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
    );
    await sql.query(HOST_TABLE_SQL);
    await sql.query(
      `CREATE INDEX IF NOT EXISTS webrtc_signals_delivery ON webrtc_signals (room, id)`,
    );
  })().catch((error) => {
    tableSetup = undefined;
    throw error;
  });
  return tableSetup;
}

async function sqlGet(room: string, peer: string, name: string, since: number, guest: boolean): Promise<Response> {
  const { getSql } = await import("../../server/room-sql.ts");
  const sql = await getSql();
  await ensureTables(sql);
  await sql.query(
    `INSERT INTO webrtc_peers (room, peer_id, name, last_seen) VALUES ($1,$2,$3,now())
     ON CONFLICT (room, peer_id) DO UPDATE SET last_seen = now(), name = EXCLUDED.name`,
    [room, peer, name],
  );
  // A single UPSERT arbitrates simultaneous joins across server instances.
  // Non-owners cannot extend the absent host's lease, and a guest only reads it.
  const hosts = guest
    ? await sql.query<{ peer_id: string }>(CURRENT_HOST_SQL, [room])
    : await sql.query<{ peer_id: string }>(CLAIM_HOST_SQL, [room, peer]);
  const rows = await sql.query<{ id: number; from_peer: string; kind: string; payload: unknown }>(
    `SELECT id, from_peer, kind, payload FROM webrtc_signals
     WHERE room = $1 AND (to_peer = $2 OR (kind = 'mail' AND to_peer = '*')) AND from_peer <> $2 AND created_at > now() - interval '60 seconds' AND id > $3 ORDER BY id LIMIT 200`,
    [room, peer, since],
  );
  const roster = await sql.query<{ peer_id: string; name: string }>(
    `SELECT peer_id, name FROM webrtc_peers
     WHERE room = $1 AND last_seen > now() - make_interval(secs => 30)
     ORDER BY peer_id LIMIT ${ROSTER_LIMIT}`,
    [room],
  );
  const body: RtcPollResponse = {
    hostId: hosts[0]?.peer_id,
    peers: roster.map((r) => ({ id: r.peer_id, name: r.name })),
    signals: rows
      .filter((r) => r.kind === "offer" || r.kind === "answer" || r.kind === "ice")
      .map((r) => ({
        id: r.id,
        from: r.from_peer,
        kind: r.kind as SignalRow["kind"],
        payload: r.payload,
      })),
    mail: rows
      .filter((r) => r.kind === "mail" && r.from_peer !== peer)
      .map((r) => ({ id: r.id, from: r.from_peer, payload: r.payload })),
  };
  return json(body);
}

async function sqlPost(
  msg: z.infer<typeof signalSchema> | z.infer<typeof leaveSchema> | z.infer<typeof mailSchema>,
): Promise<Response> {
  const { getSql } = await import("../../server/room-sql.ts");
  const sql = await getSql();
  await ensureTables(sql);
  await sql.query(`DELETE FROM webrtc_room_hosts WHERE last_seen < now() - interval '2 hours'`);
  // Bound transient signaling storage. Never keep game payloads indefinitely.
  await sql.query(`DELETE FROM webrtc_signals WHERE created_at < now() - interval '2 minutes'`);
  await sql.query(`DELETE FROM webrtc_peers WHERE last_seen < now() - interval '2 minutes'`);
  if (msg.op === "signal") {
    await sql.query(
      `INSERT INTO webrtc_signals (room, to_peer, from_peer, kind, payload) VALUES ($1,$2,$3,$4,$5)`,
      [msg.room, msg.to, msg.from, msg.kind, JSON.stringify(msg.payload)],
    );
  } else if (msg.op === "mail") {
    await sql.query(
      `INSERT INTO webrtc_signals (room, to_peer, from_peer, kind, payload) VALUES ($1,$2,$3,$4,$5)`,
      [msg.room, msg.to, msg.from, "mail", JSON.stringify(msg.payload)],
    );
  } else {
    await sql.query(`DELETE FROM webrtc_peers WHERE room = $1 AND peer_id = $2`, [
      msg.room,
      msg.peer,
    ]);
    // A deliberate goodbye drops what was waiting for the leaver (leaveSchema),
    // and the room with it when the leaver was its host.
    if (msg.drop) {
      await sql.query(
        `DELETE FROM webrtc_signals WHERE room = $1 AND (to_peer = $2 OR (from_peer = $2 AND to_peer = '*'))`,
        [msg.room, msg.peer],
      );
      await sql.query(`DELETE FROM webrtc_room_hosts WHERE room = $1 AND peer_id = $2`, [msg.room, msg.peer]);
    }
  }
  return json({ ok: true });
}

export async function handleSignaling(request: Request): Promise<Response> {
  try {
    // Per-process memory cannot connect players across Vercel instances.
    // Fail explicitly rather than putting both players in separate ghost rooms.
    if (typeof process !== "undefined" && requiresSharedRoomStorage(process.env)) {
      return json({ error: "ROOM_STORAGE_UNAVAILABLE" }, 503);
    }
    if (request.method === "GET") return await handleGet(new URL(request.url));
    if (request.method === "POST") return await handlePost(request);
    return json({ error: "method not allowed" }, 405);
  } catch (error) {
    console.error("[rtc] signaling error:", error);
    return json({ error: "signaling failed" }, 500);
  }
}
