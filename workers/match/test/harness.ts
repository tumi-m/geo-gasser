// A small fake of the Durable Object runtime (storage, hibernatable sockets,
// alarms): enough to drive the real MatchRoom in workers/match/src/index.ts.
import type { PublicSnapshot } from "../../../src/lib/game/types.ts";

type Sent = { t: string; selfId?: string; state?: PublicSnapshot };

export class FakeSocket {
  attachment: unknown = null;
  tags: string[] = [];
  closed = false;
  inbox: Sent[] = [];
  serializeAttachment(a: unknown) {
    this.attachment = structuredClone(a);
  }
  deserializeAttachment() {
    return this.attachment == null ? null : structuredClone(this.attachment);
  }
  send(s: string) {
    if (this.closed) throw new Error("closed");
    this.inbox.push(JSON.parse(s) as Sent);
  }
  /** The newest room state this socket was sent. */
  state(): PublicSnapshot {
    const last = this.inbox.findLast((m) => m.state);
    if (!last?.state) throw new Error("no snapshot yet");
    return last.state;
  }
  /** The id the server gave this socket in its welcome. */
  selfId(): string {
    return this.inbox.find((m) => m.t === "welcome")?.selfId ?? "";
  }
}

const g = globalThis as unknown as Record<string, unknown>;
g.WebSocketPair = class {
  0 = new FakeSocket();
  1 = new FakeSocket();
};
// The runtime's Response takes a `webSocket` and status 101; node's refuses both.
const RealResponse = globalThis.Response;
g.Response = class {
  status: number;
  webSocket: unknown;
  constructor(_body: unknown, init?: { status?: number; webSocket?: unknown }) {
    this.status = init?.status ?? 200;
    this.webSocket = init?.webSocket;
  }
  static json(o: unknown) {
    return RealResponse.json(o);
  }
};

export function makeCtx() {
  const store = new Map<string, unknown>();
  const sockets: FakeSocket[] = [];
  const ctx = {
    alarmAt: null as number | null,
    sockets,
    storage: {
      async get(k: string) {
        return structuredClone(store.get(k));
      },
      async put(k: string, v: unknown) {
        store.set(k, structuredClone(v));
      },
      async setAlarm(t: number) {
        ctx.alarmAt = t;
      },
      async deleteAlarm() {
        ctx.alarmAt = null;
      },
      async getAlarm() {
        return ctx.alarmAt;
      },
    },
    acceptWebSocket(ws: FakeSocket, tags: string[]) {
      ws.tags = tags;
      sockets.push(ws);
    },
    getWebSockets(tag?: string) {
      return sockets.filter((s) => !s.closed && (!tag || s.tags.includes(tag)));
    },
  };
  return ctx;
}

type Room = {
  ctx: ReturnType<typeof makeCtx>;
  fetch(request: Request): Promise<unknown>;
  webSocketMessage(ws: FakeSocket, message: string): Promise<void>;
  webSocketClose(ws: FakeSocket): Promise<void>;
  alarm(): Promise<void>;
};

/** Open a socket to the room, as a browser's upgrade request would. */
export async function connect(room: unknown, code: string, params: Record<string, string>): Promise<FakeSocket> {
  const r = room as Room;
  const q = new URLSearchParams(params).toString();
  await r.fetch(new Request(`https://match.test/room/${code}?${q}`, { headers: { Upgrade: "websocket" } }));
  return r.ctx.sockets.at(-1)!;
}

export async function say(room: unknown, ws: FakeSocket, msg: unknown): Promise<void> {
  await (room as Room).webSocketMessage(ws, JSON.stringify(msg));
}

/** The connection drops without a goodbye. */
export async function drop(room: unknown, ws: FakeSocket): Promise<void> {
  ws.closed = true;
  await (room as Room).webSocketClose(ws);
}

/** Run the room's alarm as if its time had come. */
export async function ring(room: unknown): Promise<void> {
  await (room as Room).alarm();
}
