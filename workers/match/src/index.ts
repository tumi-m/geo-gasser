import { DurableObject } from "cloudflare:workers";
import { sanitizeAtlas, type AtlasSpec } from "../../../src/lib/game/atlas.ts";
import { sanitizeAvatar } from "../../../src/lib/game/avatars.ts";
import { createLobbyState } from "../../../src/lib/game/machine.ts";
import { isDuelRule, isMovementRule } from "../../../src/lib/game/rules.ts";
import type { MatchLengthId, TimeDifficulty } from "../../../src/lib/game/timer.ts";
import type { DuelRule, MatchState, MovementRule } from "../../../src/lib/game/types.ts";
import {
  applyRoomCommand,
  roomSnapshot,
  partyAdvanceMs,
  roundDeadlineMs,
  type RoomCommand,
} from "../../../src/lib/multiplayer/room.ts";
import { sanitizeName } from "../../../src/lib/multiplayer/protocol.ts";
import { parseClientMessage, type ServerMessage } from "../../../src/lib/multiplayer/wire.ts";

interface Env {
  MATCH_ROOM: DurableObjectNamespace<MatchRoom>;
  ALLOWED_ORIGIN: string;
}

/**
 * `*` (the default) keeps the worker open, which is what a hobby deploy wants.
 * Set ALLOWED_ORIGIN to the app's origin — or a comma-separated list — and the
 * upgrade is refused for anyone else.
 */
function originAllowed(request: Request, allowed: string | undefined): boolean {
  const list = (allowed ?? "*")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  if (!list.length || list.includes("*")) return true;
  const origin = request.headers.get("Origin");
  // A non-browser client sends no Origin; browsers always do, and they are the
  // only ones the allow-list can speak about.
  if (!origin) return true;
  return list.includes(origin);
}

interface Attachment {
  playerId: string;
  name: string;
  avatarId?: string;
  /** Said goodbye: closing this socket schedules nothing more. */
  left?: boolean;
}

function serverMessage(msg: ServerMessage): string {
  return JSON.stringify(msg);
}

/** How long a dropped seat is held before the match forfeits it. */
const LEAVE_GRACE_MS = 5_000;

/**
 * Who a socket is. The browser keeps a random secret (`key`) and never shows
 * it to anyone; the id the room uses, and every snapshot lists, is a hash of
 * it. Ids are public by design, so an id must not be what proves identity:
 * while it was, anyone holding the room code could connect as a rival and
 * lock a guess or leave the match for them. No key (or a short one) is a
 * stranger with a fresh id, who can still take an open seat.
 */
async function publicId(key: string | null): Promise<string> {
  const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (!key || key.length < 16) return `p-${hex(crypto.getRandomValues(new Uint8Array(12)))}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key.slice(0, 128)));
  return `p-${hex(new Uint8Array(digest).slice(0, 12))}`;
}

function parseDifficulty(raw: string | null): TimeDifficulty | undefined {
  return raw === "easy" || raw === "medium" || raw === "hard" ? raw : undefined;
}

function parseMovement(raw: string | null): MovementRule | undefined {
  return isMovementRule(raw) ? raw : undefined;
}

function parseDuelRule(raw: string | null): DuelRule | undefined {
  return isDuelRule(raw) ? raw : undefined;
}

function parseMatchLength(raw: string | null): MatchLengthId | undefined {
  return raw === "escape" || raw === "quick" || raw === "standard" || raw === "extended" || raw === "full" ? raw : undefined;
}

function parseAtlas(raw: string | null): AtlasSpec | undefined {
  if (!raw) return undefined;
  try {
    return sanitizeAtlas(JSON.parse(raw));
  } catch {
    return undefined;
  }
}

/**
 * One Durable Object per room. It owns the deck, the clock and the scores, so
 * a ranked match cannot be won by editing client state or reading the wire.
 */
export class MatchRoom extends DurableObject<Env> {
  private state: MatchState | null = null;

  private async hydrate(): Promise<MatchState> {
    if (this.state) return this.state;
    const stored = await this.ctx.storage.get<MatchState>("state");
    this.state = stored ?? createLobbyState();
    return this.state;
  }

  private async persist(next: MatchState): Promise<void> {
    this.state = next;
    await this.ctx.storage.put("state", next);
  }

  private broadcast(): void {
    if (!this.state) return;
    const payload = serverMessage({ t: "snapshot", state: roomSnapshot(this.state), sentAt: Date.now() });
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(payload);
      } catch {
        // Socket closed between the loop and the send; the close handler tidies up.
      }
    }
  }

  private async armAlarm(): Promise<void> {
    // A hibernated instance has no in-memory state, but a pending round
    // deadline still has to win over a later leave grace.
    const state = await this.hydrate();
    const round = roundDeadlineMs(state);
    // A party moves itself on once a reveal has had its time.
    const advance = partyAdvanceMs(state);
    const leaves = await this.pendingLeaves();
    const deadlines = [round, advance, ...Object.values(leaves)].filter((v): v is number => v !== null);
    if (deadlines.length === 0) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this.ctx.storage.setAlarm(Math.min(...deadlines));
  }

  /** Player id → epoch ms when a dropped seat is forfeited. */
  private async pendingLeaves(): Promise<Record<string, number>> {
    return (await this.ctx.storage.get<Record<string, number>>("pendingLeaves")) ?? {};
  }

  private async scheduleLeave(playerId: string): Promise<void> {
    const leaves = await this.pendingLeaves();
    leaves[playerId] = Date.now() + LEAVE_GRACE_MS;
    await this.ctx.storage.put("pendingLeaves", leaves);
    await this.armAlarm();
  }

  private async cancelLeave(playerId: string): Promise<void> {
    const leaves = await this.pendingLeaves();
    if (!(playerId in leaves)) return;
    delete leaves[playerId];
    await this.ctx.storage.put("pendingLeaves", leaves);
  }

  private async apply(command: RoomCommand): Promise<void> {
    const state = await this.hydrate();
    const next = applyRoomCommand(state, command);
    if (next === state) return;
    await this.persist(next);
    this.broadcast();
    await this.armAlarm();
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      const state = await this.hydrate();
      return Response.json({
        ok: true,
        phase: state.phase,
        players: state.players.length,
        seq: state.seq,
      });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const playerId = await publicId(url.searchParams.get("key"));
    // The same cleaning the peer-to-peer host gives every name it seats.
    const name = sanitizeName((url.searchParams.get("name") ?? "").slice(0, 64));
    const rawAvatar = url.searchParams.get("avatarId")?.slice(0, 24);
    const avatarId = rawAvatar ? sanitizeAvatar(rawAvatar) : undefined;

    this.ctx.acceptWebSocket(server, [playerId]);
    server.serializeAttachment({ playerId, name, avatarId } satisfies Attachment);

    // A refresh reconnects with the same id inside the grace window.
    await this.cancelLeave(playerId);
    await this.apply({
      t: "join",
      playerId,
      name,
      avatarId,
      roomCode: url.pathname.split("/").pop() ?? "ROOM",
      seed: crypto.getRandomValues(new Uint32Array(1))[0],
      difficulty: parseDifficulty(url.searchParams.get("difficulty")),
      matchLength: parseMatchLength(url.searchParams.get("matchLength")),
      atlas: parseAtlas(url.searchParams.get("atlas")),
      streetView: url.searchParams.get("streetView") === "1",
      movement: parseMovement(url.searchParams.get("movement")),
      duelRule: parseDuelRule(url.searchParams.get("duelRule")),
      party: url.searchParams.get("party") === "1",
      now: Date.now(),
    });
    const state = await this.hydrate();
    server.send(
      serverMessage({ t: "welcome", selfId: playerId, state: roomSnapshot(state), sentAt: Date.now() }),
    );

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string") return;
    let raw: unknown;
    try {
      raw = JSON.parse(message);
    } catch {
      return;
    }
    const msg = parseClientMessage(raw);
    if (!msg) {
      ws.send(serverMessage({ t: "error", message: "bad message" }));
      return;
    }
    const att = (ws.deserializeAttachment() as Attachment | null) ?? {
      playerId: "unknown",
      name: "?",
    };
    // A socket that said goodbye has no say in the room any more.
    if (att.left) return;
    const now = Date.now();
    switch (msg.t) {
      case "hello": {
        // Seats are given when a socket connects. A visitor who was turned
        // away then (full, or already playing) and is still watching asks
        // again once a seat frees up or the room is called back for another
        // match, in a duel as in a party. Only then: a hello must never open
        // a room or touch one in play.
        const state = await this.hydrate();
        if (!state.hostId) return;
        if (state.phase !== "waiting_for_players" && state.phase !== "rematch_pending") return;
        if (state.players.some((p) => p.id === att.playerId)) return;
        return this.apply({
          t: "join",
          playerId: att.playerId,
          name: att.name,
          avatarId: att.avatarId,
          now,
        });
      }
      case "start":
        return this.apply({ t: "start", playerId: att.playerId, now });
      case "intro":
        return this.apply({
          t: "intro",
          playerId: att.playerId,
          now,
          questionIndex: msg.questionIndex,
        });
      case "pin":
        return this.apply({
          t: "pin",
          playerId: att.playerId,
          guess: { latitude: msg.lat, longitude: msg.lng },
          now,
          questionIndex: msg.questionIndex,
        });
      case "lock":
        return this.apply({
          t: "lock",
          playerId: att.playerId,
          guess: { latitude: msg.lat, longitude: msg.lng },
          now,
          questionIndex: msg.questionIndex,
        });
      case "continue":
        return this.apply({
          t: "continue",
          playerId: att.playerId,
          now,
          questionIndex: msg.questionIndex,
        });
      case "rematch":
        return this.apply({
          t: "rematch",
          playerId: att.playerId,
          seed: crypto.getRandomValues(new Uint32Array(1))[0],
          now,
        });
      case "ping":
        ws.send(serverMessage({ t: "pong" }));
        return;
      case "leave":
        // A player pressing Leave frees the seat at once; the grace below is
        // for a refresh or a dropped connection, not for someone who went.
        ws.serializeAttachment({ ...att, left: true } satisfies Attachment);
        await this.cancelLeave(att.playerId);
        return this.apply({ t: "leave", playerId: att.playerId, now });
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const att = ws.deserializeAttachment() as Attachment | null;
    if (!att || att.left) return;
    // A refresh reconnects with the same player id; hold the seat for a few
    // seconds so a reload does not forfeit a live match.
    // A socket that said goodbye is not a connection, even while its close
    // is still on the way.
    const remaining = this.ctx
      .getWebSockets(att.playerId)
      .filter((socket) => socket !== ws && !(socket.deserializeAttachment() as Attachment | null)?.left);
    if (remaining.length > 0) return;
    await this.scheduleLeave(att.playerId);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    const leaves = await this.pendingLeaves();
    const due = Object.keys(leaves).filter((playerId) => (leaves[playerId] ?? 0) <= now);
    if (due.length) {
      // Drop the fired deadlines FIRST. `apply` re-arms from storage, and a
      // deadline still sitting there would arm an alarm in the past — waking
      // the object again for work that is already done.
      for (const playerId of due) delete leaves[playerId];
      await this.ctx.storage.put("pendingLeaves", leaves);
      // Their socket closed without a goodbye: the results say the connection was lost.
      for (const playerId of due) await this.apply({ t: "leave", playerId, now, cause: "dropped" });
    }

    const state = await this.hydrate();
    const deadline = roundDeadlineMs(state);
    if (deadline !== null && now >= deadline) {
      await this.apply({ t: "timeout", now });
      return;
    }
    const advance = partyAdvanceMs(state);
    if (advance !== null && now >= advance) {
      await this.apply({ t: "advance", now });
      return;
    }
    await this.armAlarm();
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health") return Response.json({ ok: true });

    const match = url.pathname.match(/^\/room\/([A-Za-z0-9]{4,12})$/);
    if (!match) return new Response("Not found", { status: 404 });
    if (!originAllowed(request, env.ALLOWED_ORIGIN)) {
      return new Response("Forbidden origin", { status: 403 });
    }

    const id = env.MATCH_ROOM.idFromName(match[1].toUpperCase());
    return env.MATCH_ROOM.get(id).fetch(request);
  },
} satisfies ExportedHandler<Env>;
