import type { MatchEvent } from "../game/machine.ts";
import { isParty } from "../game/rules.ts";
import type { ForfeitCause, MatchPhase, MatchState } from "../game/types.ts";

/**
 * How long a guest, in a duel or a party, waits for a host that has dropped
 * off the relay's roster in the middle of a match (on top of the roster's own
 * 30 s) before it is told the host has left. It matches the two quiet minutes
 * the relay keeps a host's room: a phone that slept for a minute comes back
 * to its match, and a closed tab no longer leaves the guest waiting with no
 * end. A duel host waits as long for a guest (guestGraceMs).
 */
export const HOST_GONE_AFTER_MS = 120_000;

/**
 * How long a host keeps the seat of a guest who dropped off the relay's
 * roster when nothing is at stake: in a lobby, on the results, or in a party,
 * which plays on without them and seats them again when they are back.
 */
export const GHOST_AFTER_MS = 8_000;

const NOT_IN_PLAY: ReadonlySet<MatchPhase> = new Set<MatchPhase>([
  "lobby",
  "waiting_for_players",
  "rematch_pending",
  "final_reveal",
  "match_complete",
]);

/** A match has started and is not over yet. */
export function inPlay(phase: MatchPhase): boolean {
  return !NOT_IN_PLAY.has(phase);
}

/**
 * Whether a host gives its room up to the peer holding the relay's lease.
 * The lease opens a room. A host whose tab was frozen for two minutes (a
 * phone in another app) lost it to the next visitor, which opened a room of
 * its own under the same code, and the two rooms never met. A room nobody
 * has played in, holding nobody but its host and perhaps that visitor, has
 * nothing to keep: it closes and joins the lease holder's. A room with other
 * guests, or a match under way, keeps its host (players follow their host).
 */
export function yieldsRoomTo(
  state: Pick<MatchState, "hostId" | "phase" | "players">,
  selfId: string,
  leaseHolder: string | null | undefined,
): boolean {
  if (!leaseHolder || leaseHolder === selfId || state.hostId !== selfId) return false;
  if (state.phase !== "waiting_for_players") return false;
  return state.players.every((p) => p.id === selfId || p.id === leaseHolder);
}

/** A goodbye from `from` is this guest's host leaving. */
export function isHostGoodbye(
  state: Pick<MatchState, "hostId">,
  from: string,
  selfIsHost: boolean,
): boolean {
  return !selfIsHost && Boolean(state.hostId) && state.hostId === from;
}

/**
 * What a goodbye changes in this page's game, duel or party alike. A host
 * gives the leaver's seat back at once: in the lobby nobody can start a match
 * against an empty chair, and a duel under way is the host's by forfeit. A
 * guest whose duel host left mid-match has the duel by forfeit in turn:
 * nothing more will come from that host. A party's guests are only told
 * (the host runs the party, and it ends with them).
 */
export function goodbyeEvent(
  state: Pick<MatchState, "hostId" | "phase" | "players" | "mode" | "party">,
  from: string,
  selfIsHost: boolean,
  now: number,
): MatchEvent | null {
  if (selfIsHost) {
    return state.players.some((p) => p.id === from) ? { type: "PLAYER_LEAVE", playerId: from, now } : null;
  }
  if (!isHostGoodbye(state, from, selfIsHost) || isParty(state) || !inPlay(state.phase)) return null;
  return { type: "PLAYER_LEAVE", playerId: from, now };
}

/**
 * A guest's host is off the relay's roster while a match is under way, in a
 * duel or a party. A party guest once waited for its host with no end: only
 * the host moves a party on, so a closed tab left every guest on a frozen
 * round. Now it is told, after the same wait, and given the way out.
 */
export function hostMissing(
  state: Pick<MatchState, "hostId" | "phase">,
  selfId: string,
  roster: readonly string[],
): boolean {
  if (!state.hostId || state.hostId === selfId || !inPlay(state.phase)) return false;
  return !roster.includes(state.hostId);
}

/**
 * How long a host waits, from when a guest dropped off the relay's roster
 * without a goodbye, before giving up its seat. A duel under way waits as long
 * as a guest waits for its host: a phone put away for forty seconds lost its
 * duel by forfeit while the host was given two and a half minutes. Rounds go
 * on timing out meanwhile, and a guest who comes back plays on. Only the host
 * gives the seat up, so the match keeps one result. A goodbye still ends a
 * duel at once (goodbyeEvent).
 */
export function guestGraceMs(state: Pick<MatchState, "phase" | "mode" | "party">): number {
  return waitsForGuest(state) ? HOST_GONE_AFTER_MS : GHOST_AFTER_MS;
}

/** A duel under way waits for a guest who dropped off the roster, and says so. */
export function waitsForGuest(state: Pick<MatchState, "phase" | "mode" | "party">): boolean {
  return !isParty(state) && inPlay(state.phase);
}

/** A guest who dropped off the roster and outstayed its grace gives up its seat. */
export function droppedEvent(playerId: string, now: number): MatchEvent {
  return { type: "PLAYER_LEAVE", playerId, now, cause: "dropped" };
}

/**
 * What a guest is told once its host has gone for good, and a duel host once
 * its rival has left the results.
 */
export function hostLeftNotice(hostName: string | undefined, party: boolean): string {
  return party
    ? `${hostName ?? "The host"} ended the party.`
    : `${hostName ?? "Your rival"} left the duel.`;
}

/**
 * Why a duel's rival is missing from the results, said as the reason
 * Rematch rests. A goodbye is final; a rival whose seat was given up after
 * the wait only lost connection, and comes back by saying hello (the button
 * returns with it). Calling both "left the duel" told the host a rival who
 * had only slept on the results was gone for good.
 */
export function rivalGoneNotice(name: string | undefined, cause: ForfeitCause): string {
  return cause === "dropped" ? `${name ?? "Your rival"} lost connection.` : hostLeftNotice(name, false);
}

/**
 * How long a rival's rematch request counts as just said. A guest repeats it
 * every 2.5 s until the host answers, so a request not heard for this long
 * comes from a page that has gone quiet.
 */
export const ASK_FRESH_MS = 8_000;

/**
 * Who keeps a seat when a duel host on the relay calls a rematch: the host,
 * and a rival who has just asked for one. A rival who said nothing takes its
 * seat again by saying hello when the new room reaches it, which a closed tab
 * never does. Kept seated, a rival whose tab had closed on the results looked
 * present for the half minute the relay keeps a peer: Start was offered five
 * seconds after the close, and the host then played alone until the wait for
 * a lost guest ran out.
 */
export function rematchSeats(
  state: Pick<MatchState, "players">,
  selfId: string,
  ask: { from: string; at: number } | null,
  now: number,
): string[] {
  const asker = ask && now - ask.at < ASK_FRESH_MS ? ask.from : null;
  return state.players.filter((p) => p.id === selfId || (p.id === asker && p.connected)).map((p) => p.id);
}

/**
 * Where a guest stands with its host. "silent": nothing heard for 10 s.
 * "away": a host off the relay for as long as it keeps a room
 * (HOST_GONE_AFTER_MS). "gone": the host said goodbye.
 */
export type HostContact = "heard" | "silent" | "away" | "gone";

/**
 * What a guest can tell about its host. While this page's own relay polls
 * fail it learns nothing about anyone, so the host is not blamed: the page's
 * own "Connection interrupted" notice says what is wrong. On a phone the
 * "Lost touch with the host" card was drawn over that notice and named the
 * wrong party. A goodbye already heard still stands.
 */
export function hostContact(facts: {
  gone: boolean;
  overdue: boolean;
  silent: boolean;
  /** This page's own connection to the relay is failing. */
  ownTrouble: boolean;
}): HostContact {
  if (facts.gone) return "gone";
  if (facts.ownTrouble) return "heard";
  return facts.overdue ? "away" : facts.silent ? "silent" : "heard";
}

/** What a page says while it waits for a player it has lost touch with. */
export function lostTouchNotice(name: string): string {
  return `Lost touch with ${name}. Waiting for them to come back…`;
}

/**
 * What a guest is shown about its host. A host away that long reads as gone,
 * with the way out, but on a guest's page only a goodbye ends the match: a
 * host whose phone slept came back and played on, while the guest had
 * already settled the duel by forfeit, and one duel ended with two winners.
 */
export function hostNotice(
  contact: HostContact,
  hostName: string | undefined,
  party: boolean,
): { text: string; final: boolean } | null {
  if (contact === "gone" || contact === "away") return { text: hostLeftNotice(hostName, party), final: true };
  if (contact === "silent") return { text: lostTouchNotice(hostName ?? "the host"), final: false };
  return null;
}
