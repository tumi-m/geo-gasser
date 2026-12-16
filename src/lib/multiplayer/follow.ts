/**
 * The host a guest's game follows, remembered for the tab (sessionStorage).
 *
 * A reloaded page starts with no state, so it did not know its host and its
 * first poll asked the relay for the room. If the host's phone had slept for
 * two minutes, the relay gave the room to the guest, which opened an empty
 * match of its own under the same code and kept the room from the host for
 * good. Remembering the host lets the reloaded page poll as a guest from its
 * first request and wait for that host.
 */
export type FollowStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** As long as a host may resume its own saved room (match-app's HYDRATE). */
export const FOLLOW_TTL_MS = 2 * 60 * 60 * 1000;

const key = (room: string) => `atlas-follow:${room}`;

/** The host this tab followed in `room`, if it was heard from recently enough. */
export function loadFollowedHost(storage: FollowStorage | undefined, room: string, now: number): string | null {
  try {
    const raw = storage?.getItem(key(room));
    if (!raw) return null;
    const saved = JSON.parse(raw) as { host?: unknown; at?: unknown };
    if (typeof saved.host !== "string" || !saved.host) return null;
    if (typeof saved.at !== "number" || now - saved.at > FOLLOW_TTL_MS) return null;
    return saved.host;
  } catch {
    return null;
  }
}

/** Remember the host, and when it was last heard from. */
export function saveFollowedHost(
  storage: FollowStorage | undefined,
  room: string,
  host: string,
  now: number,
): void {
  try {
    storage?.setItem(key(room), JSON.stringify({ host, at: now }));
  } catch {
    /* Without storage a reload simply starts fresh. */
  }
}

/** The host left, or this player did: a reload must not wait for it. */
export function forgetFollowedHost(storage: FollowStorage | undefined, room: string): void {
  try {
    storage?.removeItem(key(room));
  } catch {
    /* Nothing saved, nothing to forget. */
  }
}

/** sessionStorage when the page has one (not on the server, not when blocked). */
export function tabStorage(): FollowStorage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.sessionStorage;
  } catch {
    return undefined;
  }
}
