/**
 * Who a page is on the relay (/api/rtc). A peer id is public: every poll
 * lists the room's ids, so an id cannot prove anything. Each page also keeps
 * a random secret beside its id and sends it with every request; the relay
 * ties the id to the first secret it hears (signaling.server.ts) and turns
 * away mail, signals, polls and goodbyes for that id under any other.
 *
 * The secret is a credential: it never goes in a message, a URL or a log.
 */

/** The request header that carries the page's secret. */
export const PEER_KEY_HEADER = "x-peer-key";

/** What the relay accepts as a secret. */
export const PEER_KEY_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

export interface PeerIdentity {
  id: string;
  /** Absent only for a page whose id predates keys and that cannot save one. */
  key?: string;
}

export type IdentityStorage = Pick<Storage, "getItem" | "setItem">;

/** A fresh secret: 128 random bits. */
export function newPeerKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return `k-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

const entry = (room: string) => `atlas-peer:${room}`;

/**
 * This tab's identity in `room`: the one it already had, so a reload keeps
 * its seat, or `fresh`. The secret is saved in the same entry as the id, so
 * the two can never be kept apart.
 *
 * A tab from before keys saved a bare id. It keeps that id and gains a key.
 * If the key cannot be saved, it stays keyless: a key the next reload would
 * not have would lock the tab out of its own seat.
 */
export function loadPeerIdentity(
  storage: IdentityStorage | undefined,
  room: string,
  fresh: PeerIdentity,
): PeerIdentity {
  let saved: PeerIdentity | null;
  try {
    saved = parse(storage?.getItem(entry(room)) ?? null);
  } catch {
    return fresh;
  }
  if (saved?.key) return saved;
  const identity = { id: saved?.id ?? fresh.id, key: fresh.key };
  try {
    storage?.setItem(entry(room), JSON.stringify(identity));
  } catch {
    return saved ? { id: saved.id } : fresh;
  }
  return identity;
}

function parse(raw: string | null): PeerIdentity | null {
  if (!raw) return null;
  // Ids never start with a brace, so a bare string is an entry from before keys.
  if (!raw.startsWith("{")) return { id: raw };
  try {
    const value = JSON.parse(raw) as { id?: unknown; key?: unknown };
    if (typeof value.id !== "string" || !value.id) return null;
    return typeof value.key === "string" && PEER_KEY_PATTERN.test(value.key)
      ? { id: value.id, key: value.key }
      : { id: value.id };
  } catch {
    return null;
  }
}
