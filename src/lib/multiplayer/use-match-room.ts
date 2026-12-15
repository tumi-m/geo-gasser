import { useCallback, useEffect, useRef, useState } from "react";
import type { PublicSnapshot } from "../game/types.ts";
import { matchSocketUrl, queueCommand } from "./transport.ts";
import { parseServerMessage, type ClientMessage } from "./wire.ts";

export interface MatchRoomHandlers {
  onWelcome?: (selfId: string, state: PublicSnapshot, sentAt?: number) => void;
  onSnapshot?: (state: PublicSnapshot, sentAt?: number) => void;
}

/** How often the socket asks the server whether it is still there. */
const PING_MS = 10_000;
/** A ping unanswered for this long means the link is dead, whatever it reads. */
const PONG_WAIT_MS = 8_000;

/**
 * WebSocket transport for server-authoritative rooms. The Durable Object owns
 * the match; this hook only carries commands in and snapshots out.
 */
export function useMatchRoom(options: {
  url?: string;
  room?: string;
  name: string;
  avatarId?: string;
  /** This browser's secret for the room server (transport.ts MatchIdentity). */
  playerKey: string;
  difficulty?: string;
  matchLength?: string;
  atlas?: unknown;
  streetView?: boolean;
  movement?: string;
  duelRule?: string;
  party?: boolean;
  enabled: boolean;
}) {
  const [selfId, setSelfId] = useState("");
  const [connected, setConnected] = useState(false);
  const [joined, setJoined] = useState(false);
  const socketRef = useRef<WebSocket | null>(null);
  const handlersRef = useRef<MatchRoomHandlers>({});
  /** Commands issued while the socket was down, replayed when it returns. */
  const outboxRef = useRef<ClientMessage[]>([]);
  const identityRef = useRef(options);
  identityRef.current = options;

  const onMessage = useCallback((handlers: MatchRoomHandlers) => {
    handlersRef.current = handlers;
    return () => {
      handlersRef.current = {};
    };
  }, []);

  const send = useCallback((msg: ClientMessage) => {
    const ws = socketRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      // Dropping a lock here would cost the player the round; hold it for the
      // reconnect instead. The server rejects whatever the round outran.
      outboxRef.current = queueCommand(outboxRef.current, msg);
      return false;
    }
    ws.send(JSON.stringify(msg));
    return true;
  }, []);

  const { enabled, url, room, playerKey } = options;

  useEffect(() => {
    if (!enabled || !url || !room) return;
    let disposed = false;
    let ws: WebSocket | null = null;
    let retry = 0;
    let retryTimer = 0;
    let ping = 0;

    const connect = () => {
      if (disposed) return;
      const identity = identityRef.current;
      const wsUrl = matchSocketUrl(url, room, { ...identity, key: playerKey });

      const socket = new WebSocket(wsUrl);
      ws = socket;
      socketRef.current = socket;
      // When this socket last said anything, and when it was last asked to.
      let heardAt = Date.now();
      let pingAt = 0;
      socket.onopen = () => {
        retry = 0;
        heardAt = Date.now();
        setConnected(true);
        const pending = outboxRef.current;
        outboxRef.current = [];
        for (const msg of pending) socket.send(JSON.stringify(msg));
      };
      const lost = () => {
        setConnected(false);
        setJoined(false);
        if (socketRef.current === socket) socketRef.current = null;
        // The room holds a dropped seat for a grace window, so a reconnect
        // with the same player key restores the match instead of forfeiting.
        if (disposed) return;
        const delay = Math.min(5_000, 400 * 2 ** retry++) + Math.random() * 250;
        retryTimer = window.setTimeout(connect, delay);
      };
      socket.onclose = lost;
      socket.onerror = () => setConnected(false);
      socket.onmessage = (event) => {
        heardAt = Date.now();
        let raw: unknown;
        try {
          raw = JSON.parse(String(event.data));
        } catch {
          return;
        }
        const msg = parseServerMessage(raw);
        if (!msg) return;
        if (msg.t === "welcome") {
          setSelfId(msg.selfId);
          setJoined(true);
          handlersRef.current.onWelcome?.(msg.selfId, msg.state as PublicSnapshot, msg.sentAt);
          return;
        }
        if (msg.t === "snapshot") {
          handlersRef.current.onSnapshot?.(msg.state as PublicSnapshot, msg.sentAt);
        }
      };

      window.clearInterval(ping);
      ping = window.setInterval(() => {
        if (socket.readyState !== WebSocket.OPEN) return;
        // A link can die without a close (a phone changing networks): the
        // socket then reads OPEN for minutes while the room plays on without
        // this player and every command goes nowhere. A ping the server never
        // answered says so: drop the socket and connect again.
        if (pingAt > heardAt && Date.now() - pingAt > PONG_WAIT_MS) {
          window.clearInterval(ping);
          socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
          try {
            socket.close();
          } catch {
            /* Already gone. */
          }
          retry = 0;
          lost();
          return;
        }
        pingAt = Date.now();
        socket.send(JSON.stringify({ t: "ping" }));
      }, PING_MS);
    };

    connect();

    return () => {
      disposed = true;
      window.clearTimeout(retryTimer);
      window.clearInterval(ping);
      socketRef.current = null;
      // A queued command belongs to the room being left, not the next one.
      outboxRef.current = [];
      ws?.close();
    };
  }, [enabled, url, room, playerKey]);

  return { selfId, connected, joined, send, onMessage };
}
