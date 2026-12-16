import { useCallback, useEffect, useRef, useState } from "react";
import { leaveRoomForGood, P2PRoom, type PeerInfo } from "./p2p";

export interface UseP2PRoomOptions {
  room?: string;
  name?: string;
  enabled?: boolean;
  /** Guests connect to the host only (party rooms). */
  star?: boolean;
  /** The host this game follows, once known (see P2PRoom.setHub). */
  hub?: string | null;
}

export interface P2PRoomHandle {
  selfId: string;
  hostId: string | null;
  room: string;
  peers: PeerInfo[];
  joined: boolean;
  error: string | null;
  broadcast: (data: unknown) => void;
  send: (data: unknown, peerId?: string) => void;
  /** Leave the room for good (P2PRoom.leaveForGood); a refresh never calls this. */
  leaveForGood: () => void;
  onMessage: (
    fn: (from: string, data: unknown, channel: "state" | "reliable") => void,
  ) => () => void;
}

function defaultRoom(): string {
  if (typeof window === "undefined") return "room-ssr";
  return `room-${window.location.hostname.split(".")[0]}`.slice(0, 64);
}

export function useP2PRoom(options: UseP2PRoomOptions = {}): P2PRoomHandle {
  const [selfId] = useState(() => {
    const fresh = `p-${Math.random().toString(36).slice(2, 14)}`;
    if (typeof window === "undefined" || !options.enabled) return fresh;
    try {
      const key = `atlas-peer:${options.room}`;
      const saved = sessionStorage.getItem(key);
      if (saved) return saved;
      sessionStorage.setItem(key, fresh);
    } catch {
      /* Session storage is optional. */
    }
    return fresh;
  });
  const [room] = useState(() => options.room ?? defaultRoom());
  const [name] = useState(() => options.name ?? selfId);
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [hostId, setHostId] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const roomRef = useRef<P2PRoom | null>(null);
  const listeners = useRef(
    new Set<(from: string, data: unknown, channel: "state" | "reliable") => void>(),
  );

  const enabled = options.enabled !== false;
  const hub = options.hub ?? null;
  const hubRef = useRef(hub);
  hubRef.current = hub;
  useEffect(() => {
    roomRef.current?.setHub(hub);
  }, [hub]);

  useEffect(() => {
    if (!enabled) return;
    const p2p = new P2PRoom({
      room,
      selfId,
      name,
      star: options.star,
      onPeersChanged: setPeers,
      onRoomHost: setHostId,
      onMessage: (from, data, channel) => {
        for (const fn of listeners.current) fn(from, data, channel);
      },
      onConnected: () => {
        setJoined(true);
        setError(null);
      },
      onError: setError,
    });
    roomRef.current = p2p;
    p2p.setHub(hubRef.current);
    void p2p.join();
    return () => {
      roomRef.current = null;
      p2p.close();
    };
  }, [room, selfId, name, enabled, options.star]);

  const broadcast = useCallback((data: unknown) => roomRef.current?.broadcast(data), []);
  const send = useCallback(
    (data: unknown, peerId?: string) => roomRef.current?.send(data, peerId),
    [],
  );
  const leaveForGood = useCallback(() => {
    if (roomRef.current) void roomRef.current.leaveForGood();
    // The page let go of the room while its goodbye was on the wire. Its
    // polling has stopped already, so the relay can simply be told.
    else if (enabled) void leaveRoomForGood(room, selfId);
  }, [enabled, room, selfId]);
  const onMessage = useCallback(
    (fn: (from: string, data: unknown, channel: "state" | "reliable") => void) => {
      listeners.current.add(fn);
      return () => {
        listeners.current.delete(fn);
      };
    },
    [],
  );

  return { selfId, hostId, room, peers, joined, error, broadcast, send, leaveForGood, onMessage };
}
