/**
 * Full-mesh WebRTC rooms: one RTCPeerConnection per remote peer, signaled
 * through /api/rtc (see signaling.server.ts), game data flowing directly
 * browser-to-browser afterwards. Client-authoritative by construction — see
 * the multiplayer-p2p skill for when NOT to use this.
 *
 * Negotiation follows the "perfect negotiation" pattern: on a glare (both
 * sides offering at once) the polite peer — the lexicographically smaller id —
 * rolls back and accepts, so pairs converge without wedging.
 */

import { PEER_KEY_HEADER } from "./peer-key.ts";

export type SignalKind = "offer" | "answer" | "ice";

/**
 * Wire contract between this client and the signaling relay the app provides
 * at /api/rtc (see the multiplayer-p2p skill for a reference implementation).
 * The client only needs these shapes — the relay's storage is the app's choice.
 */
export interface PeerRow {
  id: string;
  name: string;
}
export interface SignalRow {
  id: number;
  from: string;
  kind: SignalKind;
  payload: unknown;
}
export interface MailRow {
  id: number;
  from: string;
  payload: unknown;
}
export interface RtcPollResponse {
  hostId?: string;
  peers: PeerRow[];
  signals: SignalRow[];
  mail?: MailRow[];
  /**
   * The last mailbox id this poll looked at, delivered or not: a first poll
   * skips old snapshots, and the next poll must start after them.
   */
  cursor?: number;
}

export interface PeerInfo {
  id: string;
  name: string;
  connectionState: RTCPeerConnectionState;
  /** Selected local ICE candidate type: host | srflx | prflx | relay. */
  candidateType: string | null;
  /** Data-channel ping RTT (ms), measured every 2s once connected. */
  rttMs: number | null;
}

export interface P2PRoomOptions {
  room: string;
  selfId: string;
  /**
   * This page's secret (peer-key.ts), sent with every request so the relay
   * lets nobody else speak as `selfId`. It lives as long as the id does, so
   * a new room object for the same page must get the same key.
   */
  peerKey?: string;
  name?: string;
  /**
   * Star instead of mesh: everyone connects to the room's host and to no one
   * else. A party of twenty is 19 connections, not 190, and the host is the
   * only peer a guest ever talks to anyway.
   */
  star?: boolean;
  /** Defaults to VITE_STUN_URLS (comma-separated) or Google public STUN. */
  iceServers?: RTCIceServer[];
  onPeersChanged?: (peers: PeerInfo[]) => void;
  /** Fires for both the unreliable "state" and reliable "reliable" channels. */
  onMessage?: (from: string, data: unknown, channel: "state" | "reliable") => void;
  /** Fires once, on the first successful signaling poll (registration). */
  onConnected?: () => void;
  onRoomHost?: (hostId: string) => void;
  onError?: (error: string | null) => void;
}

interface PeerSlot {
  pc: RTCPeerConnection;
  state?: RTCDataChannel;
  reliable?: RTCDataChannel;
  makingOffer: boolean;
  ignoreOffer: boolean;
  /** ICE candidates that arrived before the remote description (buffered). */
  pendingCandidates: RTCIceCandidateInit[];
  /** Last time this pair made observable progress toward connected. */
  lastProgressAt: number;
  /** Watchdog recreations (dialer) / stall windows (receiver) so far. */
  recoveryAttempts: number;
  /**
   * Gave up after MAX_RECOVERY_ATTEMPTS — excluded from fast-poll pressure.
   * Not for good: the pair is tried again when the network is back, and once
   * a minute regardless (revivePairs, watchdog).
   */
  terminal?: boolean;
  /** One-shot: pc was already recreated to absorb a failing remote offer. */
  recreatedForOffer?: boolean;
  info: PeerInfo;
  pingSentAt?: number;
}

const FAST_POLL_MS = 400;
const IDLE_POLL_MS = 2000;
/** A star guest linked to its host only renews its place on the roster. */
const STAR_GUEST_POLL_MS = 6000;
const PING_INTERVAL_MS = 2000;
const STALL_MS = 10_000;
const MAX_RECOVERY_ATTEMPTS = 3;
/** How often a pair given up on is tried again, when nothing says the network is back. */
const TERMINAL_RETRY_MS = 60_000;
const SIGNAL_RETRY_DELAYS_MS = [250, 750];

export function defaultIceServers(): RTCIceServer[] {
  const urls = (import.meta.env.VITE_STUN_URLS as string | undefined)
    ?.split(",")
    .map((u) => u.trim())
    .filter(Boolean);
  // Two independent providers: ICE queries all of them in parallel during
  // gathering, so either one being unreachable costs nothing.
  return [
    {
      urls: urls?.length ? urls : ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"],
    },
  ];
}

class RoomStorageUnavailable extends Error {
  constructor() {
    super("Online rooms are temporarily unavailable. Please try again later.");
  }
}

/** Headers for a relay request: the page's key, when it has one. */
function relayHeaders(peerKey: string | undefined, json = false): Record<string, string> {
  const headers: Record<string, string> = json ? { "content-type": "application/json" } : {};
  if (peerKey) headers[PEER_KEY_HEADER] = peerKey;
  return headers;
}

/**
 * Leave a room for good (a party's Leave, not a refresh): the relay forgets
 * this peer at once and drops whatever is still waiting for it, so the same
 * peer returning later starts clean.
 */
export function leaveRoomForGood(room: string, selfId: string, peerKey?: string): Promise<void> {
  return fetch("/api/rtc", {
    method: "POST",
    headers: relayHeaders(peerKey, true),
    body: JSON.stringify({ op: "leave", room, peer: selfId, drop: true }),
    keepalive: true,
  }).then(
    () => {},
    () => {},
  );
}

export class P2PRoom {
  private readonly opts: P2PRoomOptions;
  private readonly peers = new Map<string, PeerSlot>();
  /** Per-remote-peer signal delivery chains (order-preserving). */
  private readonly signalQueues = new Map<string, Promise<void>>();
  private cursor = 0;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private closed = false;
  private everPolled = false;
  /** The last poll failed: the next one that answers means the network is back. */
  private pollFailed = false;
  /** The poll on the wire, if any (see leaveForGood). */
  private request: Promise<unknown> | null = null;
  private lastPeersFingerprint = "";
  /** The relay's room owner, from the latest poll (the hub of a star). */
  private hostId: string | null = null;
  /**
   * The host this peer's game actually follows, once the game knows it (see
   * setHub). It outranks the relay's lease, which only decides who opens a
   * room: a lease can lapse while the host's phone sleeps, the game cannot
   * change hosts.
   */
  private pinnedHub: string | null = null;

  constructor(opts: P2PRoomOptions) {
    this.opts = opts;
  }

  /**
   * The first poll IS the join: it registers this peer and returns the
   * roster. A failed first poll (cold DB, offline tab) must not strand the
   * room: the loop and timers start regardless and the next poll retries.
   */
  async join(): Promise<void> {
    try {
      await this.pollOnce();
    } catch (error) {
      this.pollFailed = true;
      this.opts.onError?.(
        error instanceof RoomStorageUnavailable
          ? error.message
          : "Room service is unavailable. Retrying…",
      );
      // First poll can fail transiently; the scheduled loop below retries.
    }
    if (this.closed) return;
    this.schedulePoll(this.anyPairConnecting() ? FAST_POLL_MS : IDLE_POLL_MS);
    this.pingTimer = setInterval(() => {
      this.pingAll();
      this.watchdog();
    }, PING_INTERVAL_MS);
    if (typeof window !== "undefined") window.addEventListener("online", this.onOnline);
  }

  /** The browser says the network is back: every pair still down gets another go. */
  private readonly onOnline = (): void => {
    if (this.closed) return;
    this.revivePairs();
    this.schedulePoll(FAST_POLL_MS);
  };

  /**
   * Give every pair the watchdog gave up on a fresh start: the dialer rebuilds
   * it on the next tick. Pairs still being tried are left alone, or a network
   * that drops a poll now and then would never let one that cannot connect
   * directly settle on the relay. A pair given up on during an
   * outage was otherwise never dialled again: the side that dials had given
   * up, and the other side only ever waits for an offer, so a guest played
   * the rest of the match on slow relay mail.
   */
  private revivePairs(): void {
    for (const slot of this.peers.values()) {
      if (!slot.terminal || slot.pc.connectionState === "connected") continue;
      slot.terminal = false;
      slot.recoveryAttempts = 0;
      slot.lastProgressAt = 0;
      slot.recreatedForOffer = false;
    }
  }

  /**
   * Name the room's real host: the peer whose state this game follows (the
   * host names itself). From then on the star is built around that peer, and
   * a peer following someone else polls as a guest, so the relay never hands
   * it a room it cannot run.
   */
  setHub(id: string | null): void {
    if (this.pinnedHub === id) return;
    this.pinnedHub = id;
    // The roster is reconciled on a poll: do not wait out a guest's idle one.
    if (this.everPolled) this.schedulePoll(FAST_POLL_MS);
  }

  /** The hub of a star: the game's own host once known, else the relay's. */
  private hub(): string | null {
    return this.pinnedHub ?? this.hostId;
  }

  /** Stop polling and pinging and hang up every pair. */
  private stop(): void {
    this.closed = true;
    if (this.pollTimer) clearTimeout(this.pollTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (typeof window !== "undefined") window.removeEventListener("online", this.onOnline);
    for (const slot of this.peers.values()) slot.pc.close();
    this.peers.clear();
  }

  /**
   * Leave for good (Leave, Home, Quit match; not a refresh). Polling stops
   * first: the page lives on for a moment after a Leave, and a host's poll
   * in that gap took back the room the goodbye had just given up. A poll
   * already on the wire lands before the goodbye does, for the same reason.
   */
  async leaveForGood(): Promise<void> {
    if (this.closed) return;
    this.stop();
    await this.request?.catch(() => {});
    await leaveRoomForGood(this.opts.room, this.opts.selfId, this.opts.peerKey);
  }

  close(): void {
    if (this.closed) return;
    this.stop();
    // Leaving the roster is the teardown broadcast: everyone's next poll
    // drops this peer and closes their side of the pair.
    void fetch("/api/rtc", {
      method: "POST",
      headers: relayHeaders(this.opts.peerKey, true),
      body: JSON.stringify({ op: "leave", room: this.opts.room, peer: this.opts.selfId }),
      keepalive: true,
    }).catch(() => {});
  }

  /** Send on the unreliable game-state channel (drops stale packets). */
  broadcast(data: unknown): void {
    const wire = JSON.stringify({ t: "d", d: data });
    for (const slot of this.peers.values()) {
      if (slot.state?.readyState === "open") slot.state.send(wire);
    }
  }

  /** Send reliably (ordered) to one peer, or to all when peerId is omitted. */
  send(data: unknown, peerId?: string): void {
    const wire = JSON.stringify({ t: "d", d: data });
    const targets = peerId ? [this.peers.get(peerId)] : [...this.peers.values()];
    if (!targets.length) {
      // No pair yet: the relay carries it. A star guest only ever speaks to
      // the host, so its mail goes to the host and not to the whole room.
      const hub = this.hub();
      const to = this.opts.star && hub && hub !== this.opts.selfId ? hub : undefined;
      void this.postMail(data, peerId ?? to);
      return;
    }
    for (const slot of targets) {
      if (slot?.reliable?.readyState === "open") {
        try {
          slot.reliable.send(wire);
          continue;
        } catch {
          /* Fall back to relay. */
        }
      }
      void this.postMail(data, slot?.info.id ?? peerId);
    }
  }

  private async postMail(payload: unknown, to?: string): Promise<void> {
    if (this.closed) return;
    try {
      const response = await fetch("/api/rtc", {
        signal: AbortSignal.timeout(10000),
        method: "POST",
        headers: relayHeaders(this.opts.peerKey, true),
        body: JSON.stringify({
          op: "mail",
          room: this.opts.room,
          from: this.opts.selfId,
          to: to ?? "*",
          payload,
        }),
      });
      if (!response.ok) this.opts.onError?.("Room relay interrupted. Reconnecting…");
    } catch {
      // Mail is a NAT fallback; the next snapshot/hello retries.
    }
  }

  peerList(): PeerInfo[] {
    return [...this.peers.values()].map((s) => ({ ...s.info }));
  }

  // ── signaling loop ─────────────────────────────────────────────────────────

  private schedulePoll(delay: number): void {
    if (this.closed) return;
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = setTimeout(() => void this.poll(), delay);
  }

  private anyPairConnecting(): boolean {
    for (const s of this.peers.values()) {
      // Terminal pairs (NAT-blocked after all recovery attempts) must not pin
      // the session at the 400ms fast-poll rate.
      if (s.terminal) continue;
      if (s.info.connectionState !== "connected") return true;
    }
    return false;
  }

  private async pollOnce(): Promise<void> {
    const params = new URLSearchParams({
      room: this.opts.room,
      peer: this.opts.selfId,
      name: this.opts.name ?? "",
      since: String(this.cursor),
    });
    // Following someone else's game: read who holds the room, never take it.
    if (this.pinnedHub && this.pinnedHub !== this.opts.selfId) params.set("guest", "1");
    const request = fetch(`/api/rtc?${params}`, {
      signal: AbortSignal.timeout(10000),
      headers: relayHeaders(this.opts.peerKey),
    });
    this.request = request;
    const res = await request.finally(() => {
      if (this.request === request) this.request = null;
    });
    if (this.closed) return;
    if (!res.ok) {
      const failure = await res.json().catch(() => null);
      if (failure?.error === "ROOM_STORAGE_UNAVAILABLE") throw new RoomStorageUnavailable();
      throw new Error(`signaling poll failed: ${res.status}`);
    }
    this.opts.onError?.(null);
    const body = (await res.json()) as RtcPollResponse;
    if (this.closed) return;
    if (this.pollFailed) {
      // The relay answers again after failing: so does the network, most likely.
      this.pollFailed = false;
      this.revivePairs();
    }
    if (!this.everPolled) {
      this.everPolled = true;
      this.opts.onConnected?.();
    }
    if (body.hostId) {
      this.hostId = body.hostId;
      this.opts.onRoomHost?.(body.hostId);
    }
    this.reconcileRoster(body.peers);
    const roster = new Set(body.peers.map((p) => p.id));
    for (const sig of body.signals) {
      this.cursor = Math.max(this.cursor, sig.id);
      await this.onSignal(sig.from, sig.kind, sig.payload, roster);
      if (this.closed) return;
    }
    for (const note of body.mail ?? []) {
      this.cursor = Math.max(this.cursor, note.id);
      if (note.from === this.opts.selfId) continue;
      this.opts.onMessage?.(note.from, note.payload, "reliable");
    }
    if (typeof body.cursor === "number") this.cursor = Math.max(this.cursor, body.cursor);
  }

  private async poll(): Promise<void> {
    if (this.closed) return;
    try {
      await this.pollOnce();
    } catch (error) {
      this.pollFailed = true;
      this.opts.onError?.(
        error instanceof RoomStorageUnavailable
          ? error.message
          : "Connection interrupted. Reconnecting…",
      );
      // Transient poll failures are expected (tab sleep, deploy roll); retry.
    }
    this.schedulePoll(this.anyPairConnecting() ? FAST_POLL_MS : this.idlePollMs());
  }

  /**
   * How often to poll the relay once every pair is up. A star guest's game
   * runs over its link with the host, so it only polls to stay on the roster
   * (well inside the relay's 30 s lease): twenty players polling every two
   * seconds for a whole match is a lot of requests for nothing.
   */
  private idlePollMs(): number {
    const hub = this.hub();
    const guest = this.opts.star && hub !== null && hub !== this.opts.selfId;
    if (!guest) return IDLE_POLL_MS;
    const linked = this.peers.get(hub!)?.info.connectionState === "connected";
    return linked ? STAR_GUEST_POLL_MS : IDLE_POLL_MS;
  }

  private reconcileRoster(peers: { id: string; name: string }[]): void {
    const alive = new Set(peers.map((p) => p.id));
    for (const p of peers) {
      if (p.id === this.opts.selfId) continue;
      if (!this.wants(p.id)) {
        // A star guest drops any pair that is not with the host (the host
        // changed, or the room turned into a star after it was dialled).
        const stale = this.peers.get(p.id);
        if (stale) {
          stale.pc.close();
          this.peers.delete(p.id);
        }
        continue;
      }
      const existing = this.peers.get(p.id);
      if (existing) {
        existing.info.name = p.name;
      } else {
        // Exactly one side dials each pair; the other waits for the offer.
        this.connectTo(p.id, p.name, this.opts.selfId > p.id);
      }
    }
    for (const [id, slot] of this.peers) {
      if (!alive.has(id)) {
        slot.pc.close();
        this.peers.delete(id);
      }
    }
    this.emitPeers();
  }

  /** Whether this peer keeps a connection with `peerId` (always, in a mesh). */
  private wants(peerId: string): boolean {
    if (!this.opts.star) return true;
    // Until a host is known there is no hub to dial.
    const hub = this.hub();
    if (!hub) return false;
    return hub === this.opts.selfId || hub === peerId;
  }

  // ── per-pair connection ────────────────────────────────────────────────────

  private connectTo(peerId: string, name: string, initiator: boolean): PeerSlot | null {
    if (this.closed) return null;
    const pc = new RTCPeerConnection({
      iceServers: this.opts.iceServers ?? defaultIceServers(),
    });
    const slot: PeerSlot = {
      pc,
      makingOffer: false,
      ignoreOffer: false,
      pendingCandidates: [],
      lastProgressAt: Date.now(),
      recoveryAttempts: 0,
      info: {
        id: peerId,
        name,
        connectionState: pc.connectionState,
        candidateType: null,
        rttMs: null,
      },
    };
    this.peers.set(peerId, slot);

    pc.onicecandidate = (e) => {
      if (e.candidate) void this.sendSignal(peerId, "ice", e.candidate.toJSON());
    };
    pc.onconnectionstatechange = () => {
      slot.info.connectionState = pc.connectionState;
      if (pc.connectionState === "connecting" || pc.connectionState === "connected") {
        slot.lastProgressAt = Date.now();
      }
      if (pc.connectionState === "connected") {
        slot.recoveryAttempts = 0;
        slot.terminal = false;
        void this.readCandidateType(slot);
      }
      this.emitPeers();
      if (pc.connectionState === "failed") {
        // Refires negotiationneeded → a fresh offer through signaling, so a
        // lost offer or dead path cannot wedge the pair (glare-safe).
        pc.restartIce();
      }
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
        this.schedulePoll(FAST_POLL_MS);
      }
    };
    pc.onnegotiationneeded = async () => {
      try {
        slot.makingOffer = true;
        await pc.setLocalDescription();
        await this.sendSignal(peerId, "offer", pc.localDescription!.toJSON());
      } catch {
        // A failed offer is retried on the next negotiationneeded.
      } finally {
        slot.makingOffer = false;
      }
    };
    pc.ondatachannel = (e) => this.attachChannel(slot, e.channel);

    if (initiator) {
      // Creating the channels triggers negotiationneeded → the offer.
      this.attachChannel(
        slot,
        pc.createDataChannel("state", { ordered: false, maxRetransmits: 0 }),
      );
      this.attachChannel(slot, pc.createDataChannel("reliable", { ordered: true }));
    }
    return slot;
  }

  private attachChannel(slot: PeerSlot, channel: RTCDataChannel): void {
    if (channel.label === "state") slot.state = channel;
    else slot.reliable = channel;
    channel.onopen = () => {
      slot.lastProgressAt = Date.now();
    };
    channel.onmessage = (e) => {
      let msg: { t: string; d?: unknown };
      try {
        msg = JSON.parse(e.data as string) as { t: string; d?: unknown };
      } catch {
        return;
      }
      if (msg.t === "ping") {
        if (slot.state?.readyState === "open") {
          slot.state.send(JSON.stringify({ t: "pong" }));
        }
      } else if (msg.t === "pong") {
        if (slot.pingSentAt) {
          slot.info.rttMs = Math.round(performance.now() - slot.pingSentAt);
          slot.pingSentAt = undefined;
          this.emitPeers();
        }
      } else {
        this.opts.onMessage?.(
          slot.info.id,
          msg.d,
          channel.label === "state" ? "state" : "reliable",
        );
      }
    };
  }

  /** Apply buffered ICE candidates once a remote description is in place. */
  private async flushPendingCandidates(slot: PeerSlot): Promise<void> {
    while (slot.pendingCandidates.length > 0) {
      const candidate = slot.pendingCandidates.shift()!;
      try {
        await slot.pc.addIceCandidate(candidate);
      } catch (err) {
        if (!slot.ignoreOffer) console.warn("[p2p] addIceCandidate failed:", err);
      }
      if (this.closed) return;
    }
  }

  private async onSignal(
    from: string,
    kind: SignalKind,
    payload: unknown,
    roster: Set<string>,
  ): Promise<void> {
    if (this.closed) return;
    let slot = this.peers.get(from);
    if (!slot) {
      // New peers dial us in the same poll that adds them to the roster.
      // Signals outlive membership, so drop senders the roster doesn't vouch for.
      if (!roster.has(from)) return;
      // In a star, only the pair with the host exists.
      if (!this.wants(from)) return;
      const created = this.connectTo(from, "", false);
      if (!created) return;
      slot = created;
    }
    const polite = this.opts.selfId < from;

    try {
      if (kind === "offer" || kind === "answer") {
        const description = payload as RTCSessionDescriptionInit;
        const collision =
          kind === "offer" && (slot.makingOffer || slot.pc.signalingState !== "stable");
        slot.ignoreOffer = !polite && collision;
        if (slot.ignoreOffer) return;
        try {
          await slot.pc.setRemoteDescription(description); // implicit rollback when polite
        } catch (err) {
          // A pc resumed from suspend can be unable to take any new remote
          // offer (stale DTLS fingerprint). Rebuild the pair once and apply
          // the same offer to the fresh pc before giving up.
          if (kind !== "offer" || slot.recreatedForOffer) throw err;
          const attempts = slot.recoveryAttempts;
          const name = slot.info.name;
          slot.pc.close();
          this.peers.delete(from);
          const fresh = this.connectTo(from, name, false);
          if (!fresh) return;
          fresh.recoveryAttempts = attempts;
          fresh.recreatedForOffer = true;
          slot = fresh;
          await slot.pc.setRemoteDescription(description);
        }
        if (this.closed) return;
        await this.flushPendingCandidates(slot);
        if (this.closed) return;
        if (kind === "offer") {
          await slot.pc.setLocalDescription();
          if (this.closed) return;
          await this.sendSignal(from, "answer", slot.pc.localDescription!.toJSON());
        }
      } else if (kind === "ice") {
        const candidate = payload as RTCIceCandidateInit;
        if (!slot.pc.remoteDescription) {
          // Candidate raced ahead of its SDP — hold it until the description
          // lands (flushed after every successful setRemoteDescription).
          slot.pendingCandidates.push(candidate);
          return;
        }
        try {
          await slot.pc.addIceCandidate(candidate);
        } catch (err) {
          // The enclosing catch would swallow a rethrow; log the real signal.
          if (!slot.ignoreOffer) console.warn("[p2p] addIceCandidate failed:", err);
        }
      }
    } catch {
      // Negotiation errors resolve on the next offer cycle; state is visible
      // to the app via connectionState.
    }
  }

  /**
   * Signals are serialized per remote peer (a candidate must never overtake
   * its SDP into the DB) and retried on failure with short backoff.
   */
  private sendSignal(to: string, kind: SignalKind, payload: unknown): Promise<void> {
    const prev = this.signalQueues.get(to) ?? Promise.resolve();
    const next = prev.then(() => this.postSignal(to, kind, payload));
    this.signalQueues.set(
      to,
      next.catch(() => {}),
    );
    return next;
  }

  private async postSignal(to: string, kind: SignalKind, payload: unknown): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      if (this.closed) return;
      try {
        const res = await fetch("/api/rtc", {
          method: "POST",
          headers: relayHeaders(this.opts.peerKey, true),
          body: JSON.stringify({
            op: "signal",
            room: this.opts.room,
            from: this.opts.selfId,
            to,
            kind,
            payload,
          }),
        });
        if (res.ok) return;
        throw new Error(`signal POST failed: ${res.status}`);
      } catch (err) {
        if (attempt >= SIGNAL_RETRY_DELAYS_MS.length) {
          // Delivery gave up; the pair converges on the next offer cycle (or
          // the watchdog rebuilds it). Logged once so failures are visible.
          console.warn(`[p2p] signal ${kind} to ${to} failed after retries`, err);
          return;
        }
        await new Promise((r) => setTimeout(r, SIGNAL_RETRY_DELAYS_MS[attempt]));
      }
    }
  }

  // ── diagnostics + recovery ─────────────────────────────────────────────────

  private pingAll(): void {
    const wire = JSON.stringify({ t: "ping" });
    for (const slot of this.peers.values()) {
      if (slot.state?.readyState !== "open") continue;
      const stale =
        slot.pingSentAt !== undefined && performance.now() - slot.pingSentAt > 2 * PING_INTERVAL_MS;
      if (slot.pingSentAt === undefined || stale) {
        // A lost pong must not freeze rttMs forever: expire and re-ping.
        slot.pingSentAt = performance.now();
        slot.state.send(wire);
      }
    }
  }

  /**
   * Stuck-pair recovery, piggybacked on the ping interval. A pair that has
   * made no progress for STALL_MS gets rebuilt by the dialer with a FRESH
   * RTCPeerConnection (new DTLS identity — fixes the suspend/resume
   * fingerprint wedge). After MAX_RECOVERY_ATTEMPTS the pair is terminal:
   * visible to the app as its last connectionState, ignored by fast-poll,
   * and tried once more every TERMINAL_RETRY_MS (a network can come back
   * without a failed poll or an online event to say so).
   */
  private watchdog(): void {
    if (this.closed) return;
    const now = Date.now();
    for (const [peerId, slot] of this.peers) {
      // pc.close() and some suspend/resume wedges never fire
      // connectionstatechange — read the LIVE state so a silently-dead pc
      // still trips the stall timer instead of hiding behind a cached
      // "connected". Only live progress states refresh the stall clock.
      const live = slot.pc.connectionState;
      if (live !== slot.info.connectionState) {
        slot.info.connectionState = live;
        if (live === "connecting" || live === "connected") slot.lastProgressAt = now;
        this.emitPeers();
      }
      if (live === "connected") continue;
      if (slot.terminal) {
        if (now - slot.lastProgressAt <= TERMINAL_RETRY_MS) continue;
        // One more try: the dialer rebuilds the pair, the receiver lets the
        // dialer's fresh offer rebuild its side once more. The pair stays
        // terminal until it connects, so the try never sets off fast polling.
        slot.lastProgressAt = now;
        slot.recreatedForOffer = false;
        if (this.opts.selfId > peerId) {
          const fresh = this.rebuild(peerId, slot, slot.recoveryAttempts);
          if (fresh) fresh.terminal = true;
        }
        continue;
      }
      if (now - slot.lastProgressAt <= STALL_MS) continue;
      if (slot.recoveryAttempts >= MAX_RECOVERY_ATTEMPTS) {
        slot.terminal = true;
        this.emitPeers();
        continue;
      }
      slot.recoveryAttempts += 1;
      slot.lastProgressAt = now; // re-arm the stall window
      // We are the dialer: rebuild the pair from scratch.
      if (this.opts.selfId > peerId) this.rebuild(peerId, slot, slot.recoveryAttempts);
      // Receiver side: count the stall window and wait for the dialer's
      // fresh offer (onSignal absorbs it, recreating our pc if needed).
    }
  }

  /** The dialer replaces a stuck pair with a fresh one, which sends a new offer. */
  private rebuild(peerId: string, slot: PeerSlot, attempts: number): PeerSlot | null {
    const { name } = slot.info;
    slot.pc.close();
    this.peers.delete(peerId);
    const fresh = this.connectTo(peerId, name, true);
    if (fresh) fresh.recoveryAttempts = attempts;
    this.schedulePoll(FAST_POLL_MS);
    return fresh;
  }

  private async readCandidateType(slot: PeerSlot): Promise<void> {
    // relay = TURN (none configured by default); srflx/host = direct path.
    try {
      const stats = await slot.pc.getStats();
      let selected: RTCIceCandidatePairStats | undefined;
      stats.forEach((s) => {
        if (s.type === "candidate-pair" && (s as RTCIceCandidatePairStats).nominated) {
          selected = s as RTCIceCandidatePairStats;
        }
      });
      const localId = selected?.localCandidateId;
      if (localId) {
        const local = stats.get(localId) as { candidateType?: string } | undefined;
        slot.info.candidateType = local?.candidateType ?? null;
        this.emitPeers();
      }
    } catch {
      // getStats is best-effort diagnostics only.
    }
  }

  private emitPeers(): void {
    // Only notify when something observable actually changed — React state
    // setters otherwise re-render consumers on every poll/ping. rttMs and
    // candidateType are diagnostics that no screen reads, and rttMs changes
    // on every 2s ping, so including them re-rendered the whole match tree
    // twice a second for nothing. They stay on the object, out of the key.
    const list = this.peerList();
    const fingerprint = JSON.stringify(list.map((p) => [p.id, p.name, p.connectionState]));
    if (fingerprint === this.lastPeersFingerprint) return;
    this.lastPeersFingerprint = fingerprint;
    this.opts.onPeersChanged?.(list);
  }
}
