import { z } from "zod";
import { databaseConnectionUrl, requiresSharedRoomStorage } from "../database-config.ts";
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
import { PEER_KEY_HEADER, PEER_KEY_PATTERN } from "./peer-key.ts";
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
 * keeps its mail, except snapshots a few seconds old (FIRST_POLL_SNAPSHOT_MS):
 * the host answers the new page's hello with the room as it is now.
 *
 * Everything else the leaver said goes too, to the whole room or to anyone
 * in it. A host alone in its room says it to nobody in particular, and the
 * next visitor read that room and waited in it for a host who had gone. A
 * host with no direct link mails each guest its snapshots, and a guest who
 * opened the invite again after that host came back to the same code read
 * the old match first and stayed on it. Its goodbye stays, addressed or not.
 * A host whose guests were briefly off the relay (phones asleep) has no pair
 * to send it down, so it goes to the whole room, and a guest waking within
 * the minute must still hear it. A page that follows nobody ignores it.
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
type PostMessage = z.infer<typeof postSchema>;
/** The peer a POST speaks for: the sender, or the one leaving. */
const sender = (msg: PostMessage) => (msg.op === "leave" ? msg.peer : msg.from);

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
/** How long a key holds a quiet peer id (PEER_KEY_TABLE_SQL says why). */
const PEER_KEY_TTL_MS = 2 * 60 * 60 * 1000;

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

/** The game message a piece of mail carries (`t`), if it carries one. */
function mailKind(payload: unknown): unknown {
  return typeof payload === "object" && payload !== null ? (payload as { t?: unknown }).t : undefined;
}

/** What a deliberate goodbye sweeps from the mailbox (DROP_LEAVER_MAIL_SQL in Postgres). */
function sweptOnLeave(sig: MemSignal, room: string, peer: string): boolean {
  if (sig.room !== room) return false;
  if (sig.to === peer) return true;
  return sig.from === peer && mailKind(sig.payload) !== "bye";
}

/**
 * How old a snapshot may be and still reach a page on its first poll
 * (MAILBOX_PAGE_SQL in Postgres, `stale`). A snapshot is where the room stood when it
 * was sent, and the mailbox keeps a minute of them: what a host alone in its
 * room told nobody in particular, and the answers to a guest's first hellos,
 * which the page had read already if it is reloading. A late joiner or a
 * reloaded guest showed that waiting room until the host's answer came. A
 * fresh page asks the host where the room stands straight away, so only the
 * last few seconds of snapshots are news to it. Every other kind of mail
 * still reaches it (a lock, a hello, a goodbye), so a refresh loses nothing
 * sent while it was away. A page that has polled before reads everything,
 * after the poll's `cursor`: past what was skipped, or the next poll would
 * hand over the old snapshots that came after the newest row delivered.
 */
const FIRST_POLL_SNAPSHOT_MS = 5_000;
function staleOnFirstPoll(sig: MemSignal, now: number): boolean {
  return (
    sig.kind === "mail" &&
    mailKind(sig.payload) === "snapshot" &&
    now - sig.createdAt > FIRST_POLL_SNAPSHOT_MS
  );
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

const peerKeys = globalThis as typeof globalThis & {
  __atlasPeerKeys__?: Map<string, { hash: string; lastSeen: number }>;
};

/**
 * Whether a request may speak for `peer` in `room` (peer-key.ts). The first
 * key heard for an id holds it until the id has been quiet for two hours.
 * While it does, any other key is refused, and so is no key at all.
 *
 * A request with no key comes from a page loaded before keys existed. It may
 * still speak for an id that no key holds, so a match under way when this
 * version deploys plays on. When that page reloads it keeps its id, sends its
 * new key, and holds the id from then on.
 */
function memoryMayActAs(room: string, peer: string, hash: string | undefined): boolean {
  const keys = (peerKeys.__atlasPeerKeys__ ??= new Map());
  const now = Date.now();
  const id = `${room}:${peer}`;
  const held = keys.get(id);
  const live = held && now - held.lastSeen < PEER_KEY_TTL_MS ? held : undefined;
  if (!hash) return !live;
  if (live && live.hash !== hash) return false;
  keys.set(id, { hash, lastSeen: now });
  return true;
}

/** The same rule in Postgres (room-host.ts), for the deployed relay. */
async function sqlMayActAs(
  sql: import("../../server/room-sql.ts").Sql,
  room: string,
  peer: string,
  hash: string | undefined,
): Promise<boolean> {
  if (!hash) return (await sql.query(PEER_KEY_HELD_SQL, [room, peer])).length === 0;
  return (await sql.query(BIND_PEER_KEY_SQL, [room, peer, hash])).length > 0;
}

/** Only a hash is stored: the relay's tables never hold a working key. */
async function hashKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function pruneMem() {
  const s = store();
  const now = Date.now();
  for (const [k, p] of s.peers) if (now - p.lastSeen > PEER_TTL_MS) s.peers.delete(k);
  s.signals = s.signals.filter((sig) => now - sig.createdAt < SIGNAL_TTL_MS);
  const keys = peerKeys.__atlasPeerKeys__;
  if (keys) for (const [k, held] of keys) if (now - held.lastSeen >= PEER_KEY_TTL_MS) keys.delete(k);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

const refused = () => json({ error: "PEER_KEY_REFUSED" }, 403);

function sqlBacked(): boolean {
  return Boolean(typeof process !== "undefined" && databaseConnectionUrl(process.env));
}

async function handleGet(url: URL, keyHash: string | undefined): Promise<Response> {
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

  if (sqlBacked()) return sqlGet(room, peer, keyHash, name, since, guest);

  pruneMem();
  if (!memoryMayActAs(room, peer, keyHash)) return refused();
  const s = store();
  s.peers.set(`${room}:${peer}`, { room, id: peer, name, lastSeen: Date.now() });
  const peers: PeerRow[] = [...s.peers.values()]
    .filter((p) => p.room === room)
    .sort((a, b) => a.id.localeCompare(b.id))
    .slice(0, ROSTER_LIMIT)
    .map((p) => ({ id: p.id, name: p.name }));
  // One ordered page for both channels: separate limits can skip older mail.
  const now = Date.now();
  const page = s.signals
    .filter(
      (sig) =>
        sig.room === room &&
        sig.id > since &&
        sig.from !== peer &&
        (sig.to === peer || (sig.kind === "mail" && sig.to === "*")),
    )
    .slice(0, 200);
  const delivered = since === 0 ? page.filter((sig) => !staleOnFirstPoll(sig, now)) : page;
  const signals = delivered
    .filter((sig) => sig.kind !== "mail")
    .map((sig) => ({
      id: sig.id,
      from: sig.from,
      kind: sig.kind as SignalRow["kind"],
      payload: sig.payload,
    }));
  const mail = delivered
    .filter((sig) => sig.kind === "mail")
    .map((sig) => ({ id: sig.id, from: sig.from, payload: sig.payload }));
  const hostId = guest ? memoryHost(room) : claimMemoryHost(room, peer);
  const body: RtcPollResponse = { peers, signals, mail, hostId, cursor: page.at(-1)?.id };
  return json(body);
}

async function handlePost(request: Request, keyHash: string | undefined): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid JSON" }, 400);
  }
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) return json({ error: "invalid request" }, 400);
  const msg = parsed.data;
  if (sqlBacked()) return sqlPost(msg, keyHash);

  pruneMem();
  if (!memoryMayActAs(msg.room, sender(msg), keyHash)) return refused();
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
        if (sweptOnLeave(s.signals[i], msg.room, msg.peer)) s.signals.splice(i, 1);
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
    await sql.query(SIGNAL_TABLE_SQL);
    await sql.query(HOST_TABLE_SQL);
    await sql.query(PEER_KEY_TABLE_SQL);
    await sql.query(
      `CREATE INDEX IF NOT EXISTS webrtc_signals_delivery ON webrtc_signals (room, id)`,
    );
  })().catch((error) => {
    tableSetup = undefined;
    throw error;
  });
  return tableSetup;
}

async function sqlGet(
  room: string,
  peer: string,
  keyHash: string | undefined,
  name: string,
  since: number,
  guest: boolean,
): Promise<Response> {
  const { getSql } = await import("../../server/room-sql.ts");
  const sql = await getSql();
  await ensureTables(sql);
  if (!(await sqlMayActAs(sql, room, peer, keyHash))) return refused();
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
  const page = await sql.query<{ id: number; from_peer: string; kind: string; payload: unknown; stale: boolean }>(
    MAILBOX_PAGE_SQL,
    [room, peer, since],
  );
  const rows = page.filter((r) => !r.stale);
  const roster = await sql.query<{ peer_id: string; name: string }>(
    `SELECT peer_id, name FROM webrtc_peers
     WHERE room = $1 AND last_seen > now() - make_interval(secs => 30)
     ORDER BY peer_id LIMIT ${ROSTER_LIMIT}`,
    [room],
  );
  const body: RtcPollResponse = {
    hostId: hosts[0]?.peer_id,
    cursor: page.at(-1)?.id,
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

async function sqlPost(msg: PostMessage, keyHash: string | undefined): Promise<Response> {
  const { getSql } = await import("../../server/room-sql.ts");
  const sql = await getSql();
  await ensureTables(sql);
  await sql.query(`DELETE FROM webrtc_room_hosts WHERE last_seen < now() - interval '2 hours'`);
  // Bound transient signaling storage. Never keep game payloads indefinitely.
  await sql.query(`DELETE FROM webrtc_signals WHERE created_at < now() - interval '2 minutes'`);
  await sql.query(`DELETE FROM webrtc_peers WHERE last_seen < now() - interval '2 minutes'`);
  await sql.query(`DELETE FROM webrtc_peer_keys WHERE last_seen < now() - interval '2 hours'`);
  if (!(await sqlMayActAs(sql, msg.room, sender(msg), keyHash))) return refused();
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
      await sql.query(DROP_LEAVER_MAIL_SQL, [msg.room, msg.peer]);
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
    // A page's secret (peer-key.ts), hashed at once. None: a page from
    // before keys (memoryMayActAs says what it may still do).
    const raw = request.headers.get(PEER_KEY_HEADER);
    if (raw !== null && !PEER_KEY_PATTERN.test(raw)) return json({ error: "invalid key" }, 400);
    const keyHash = raw === null ? undefined : await hashKey(raw);
    if (request.method === "GET") return await handleGet(new URL(request.url), keyHash);
    if (request.method === "POST") return await handlePost(request, keyHash);
    return json({ error: "method not allowed" }, 405);
  } catch (error) {
    console.error("[rtc] signaling error:", error);
    return json({ error: "signaling failed" }, 500);
  }
}
