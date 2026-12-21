/** Shared SQL lease: concurrent requests must choose the same room owner. */
export const HOST_TABLE_SQL = `CREATE TABLE IF NOT EXISTS webrtc_room_hosts (
  room TEXT PRIMARY KEY, peer_id TEXT NOT NULL,
  last_seen TIMESTAMPTZ NOT NULL DEFAULT now())`;

export const CLAIM_HOST_SQL = `INSERT INTO webrtc_room_hosts (room, peer_id) VALUES ($1, $2)
     ON CONFLICT (room) DO UPDATE SET
       peer_id = CASE WHEN webrtc_room_hosts.last_seen <= now() - interval '120 seconds'
         THEN EXCLUDED.peer_id ELSE webrtc_room_hosts.peer_id END,
       last_seen = CASE WHEN webrtc_room_hosts.peer_id = EXCLUDED.peer_id
         OR webrtc_room_hosts.last_seen <= now() - interval '120 seconds'
         THEN now() ELSE webrtc_room_hosts.last_seen END
     RETURNING peer_id`;

/** Who holds a room right now, for a poll that must not take it (a guest's). */
export const CURRENT_HOST_SQL = `SELECT peer_id FROM webrtc_room_hosts
     WHERE room = $1 AND last_seen > now() - interval '120 seconds'`;

/**
 * Which secret speaks for a peer id (peer-key.ts), as a hash. A key outlives
 * the roster entry (30 s) and the lease (2 min) on purpose: a host whose
 * phone sleeps, or who refreshes, must find its id still its own. Two hours
 * matches how long a guest keeps following a host (follow.ts).
 */
export const PEER_KEY_TABLE_SQL = `CREATE TABLE IF NOT EXISTS webrtc_peer_keys (
  room TEXT NOT NULL, peer_id TEXT NOT NULL, key_hash TEXT NOT NULL,
  last_seen TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (room, peer_id))`;

/**
 * Ties the id to this key if no live key holds it, or renews it for the key
 * that does. One statement, so two pages racing for a fresh id get one
 * answer. No row back: another key holds the id, and the request is refused.
 */
export const BIND_PEER_KEY_SQL = `INSERT INTO webrtc_peer_keys (room, peer_id, key_hash) VALUES ($1, $2, $3)
     ON CONFLICT (room, peer_id) DO UPDATE SET key_hash = EXCLUDED.key_hash, last_seen = now()
       WHERE webrtc_peer_keys.key_hash = EXCLUDED.key_hash
         OR webrtc_peer_keys.last_seen <= now() - interval '2 hours'
     RETURNING peer_id`;

/** Whether a key holds the id: a request without one may not speak for it. */
export const PEER_KEY_HELD_SQL = `SELECT 1 AS held FROM webrtc_peer_keys
     WHERE room = $1 AND peer_id = $2 AND last_seen > now() - interval '2 hours'`;

/** The relay's mailbox: WebRTC signals and game mail, read in `id` order. */
export const SIGNAL_TABLE_SQL = `CREATE TABLE IF NOT EXISTS webrtc_signals (
       id BIGSERIAL PRIMARY KEY, room TEXT NOT NULL, to_peer TEXT NOT NULL,
       from_peer TEXT NOT NULL, kind TEXT NOT NULL, payload JSONB NOT NULL,
       created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;

/**
 * One poll's page of the mailbox, in `id` order: what waits for the peer, and
 * mail to the whole room, from the last minute. On a first poll (`since` 0)
 * a snapshot older than five seconds is `stale`: the relay skips it but moves
 * the page's cursor past it (signaling.server.ts, FIRST_POLL_SNAPSHOT_MS,
 * says why). Every other kind of mail still comes.
 */
export const MAILBOX_PAGE_SQL = `SELECT id, from_peer, kind, payload,
       ($3::bigint = 0 AND kind = 'mail' AND payload->>'t' IS NOT DISTINCT FROM 'snapshot'
         AND created_at <= now() - interval '5 seconds') AS stale
     FROM webrtc_signals
     WHERE room = $1 AND (to_peer = $2 OR (kind = 'mail' AND to_peer = '*')) AND from_peer <> $2
       AND created_at > now() - interval '60 seconds' AND id > $3::bigint
     ORDER BY id LIMIT 200`;

/**
 * What a deliberate goodbye sweeps from the mailbox (signaling.server.ts,
 * leaveSchema, says why): all that waits for the leaver, and all it said,
 * to the whole room or to anyone in it, except the goodbye itself.
 */
export const DROP_LEAVER_MAIL_SQL = `DELETE FROM webrtc_signals WHERE room = $1 AND (to_peer = $2
     OR (from_peer = $2 AND payload->>'t' IS DISTINCT FROM 'bye'))`;
