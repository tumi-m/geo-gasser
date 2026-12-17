import { Button } from "@/components/ui/button";
import { DotGlobe } from "@/components/motion/dot-globe";
import { globeForAtlas } from "@/components/motion/globe-presets";
import { MenuTopBar } from "./menu-top-bar";
import { PlayerAvatar } from "./player-avatar";
import { EmptySeat, RoomInvite, RoomNotice, RoomSeat, WaitDots } from "./room-invite";
import { useLoneByCode } from "./join-by-code";
import {
  atlasLabel,
  DIFFICULTY_SECONDS,
  duelRuleLine,
  type MatchState,
  type PlayerState,
} from "@/lib/game";
import { cn } from "@/lib/utils";
import { useMono } from "@/lib/theme";

/**
 * An online duel's waiting room. Built from the same invite card and seats
 * as a party room, so the two rooms read the same; a duel adds the VS stamp
 * between its two seats.
 */
export function DuelRoom({
  state,
  selfId,
  roomCode,
  shareUrl,
  hosting,
  serverMode,
  ready,
  rival,
  seatText,
  hostNotice,
  hostLeft = false,
  reducedMotion,
  onStart,
  onBot,
  onLeave,
  onRetry,
}: {
  state: MatchState;
  selfId: string;
  roomCode: string;
  shareUrl: string;
  /** This page runs the room (peer to peer). */
  hosting: boolean;
  serverMode: boolean;
  /** Two players are here and connected. */
  ready: boolean;
  rival?: PlayerState;
  /** What the free seat says: connecting, joining, waiting. */
  seatText: string;
  /** For a guest whose host has gone quiet. */
  hostNotice: string | null;
  /**
   * For a guest: the host has left, or been away long enough to read as gone.
   * Its seat is still drawn, so the way on is offered here.
   */
  hostLeft?: boolean;
  reducedMotion?: boolean;
  onStart: () => void;
  onBot: () => void;
  onLeave: () => void;
  /** Leave for the duel lobby, to type the code again. */
  onRetry: () => void;
}) {
  const mono = useMono();
  const players = state.players;
  const lone = useLoneByCode(roomCode, hosting && players.length === 1, players.length > 1);
  return (
    <main className="duel-room room-page relative min-h-dvh overflow-clip bg-bg px-5 py-6 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))]">
      {/* The world waits with you: a dotted Earth turns behind the room. */}
      <DotGlobe
        className="lobby-globe"
        reducedMotion={reducedMotion}
        {...globeForAtlas(state.atlas)}
      />
      <div className="room-column relative mx-auto max-w-md">
        <MenuTopBar label="Leave" onBack={onLeave} />
        {mono ? (
          <p className="room-eyebrow eyebrow">
            <span className="index-no" aria-hidden>
              01
            </span>{" "}
            Private room
          </p>
        ) : (
          <p className="room-eyebrow text-xs uppercase tracking-[0.28em] text-muted">
            Private room
          </p>
        )}
        {/* One column; on a phone held sideways, the invite beside the seats. */}
        <div className="room-body">
          <div className="room-invite-col">
            <RoomInvite
              code={roomCode}
              url={shareUrl}
              helper="Share the invite. Start when you’re both ready."
              share={{ title: "Atlas Duel", text: `Join my Atlas Duel room ${roomCode}` }}
            />
            {lone && <RoomNotice code={roomCode} onRetry={onRetry} />}
          </div>
          <div className="room-seats-col">
            <div className="room-players-head flex items-baseline justify-between gap-3">
              <h2
                className={mono ? "eyebrow" : "text-[11px] uppercase tracking-[0.2em] text-subtle"}
              >
                Players
              </h2>
              <p className="text-sm tabular text-muted">
                <span className="text-fg">{players.length}</span> / 2
              </p>
            </div>
            <div className="relative mt-3">
              <ul className="duel-seats">
                {players.map((p, i) => (
                  <RoomSeat
                    key={p.id}
                    player={p}
                    index={i}
                    you={p.id === selfId}
                    host={p.id === state.hostId}
                  />
                ))}
                {players.length < 2 && <EmptySeat text={seatText} />}
              </ul>
              {/* Both seats taken: the rivalry is stamped between them. */}
              {players.length === 2 && (
                <span className="lobby-vs" aria-hidden>
                  VS
                </span>
              )}
            </div>
            <p className="sr-only" role="status">
              {rival && !hostLeft ? `${rival.name} is here` : ""}
            </p>
            {/* The host's setup, so a guest knows the map, clock and rule before the start. */}
            <p className="room-setup">
              {atlasLabel(state.atlas)} · {DIFFICULTY_SECONDS[state.timeDifficulty]}s ·{" "}
              {duelRuleLine(state.duelRule, state.totalRounds, state.totalQuestions)}
            </p>

            {/* A guest whose host has gone quiet is told so here too, not left
            reading "waiting for the host to start" for good. */}
            {!hosting && !serverMode && hostNotice ? (
              <p role="status" className="mt-6 text-center text-sm text-fg">
                {hostNotice}
              </p>
            ) : (
              !hosting &&
              players.length === 2 &&
              !serverMode && (
                <p role="status" className="mt-6 text-center text-sm text-muted">
                  Both players are here. Waiting for the host to start.
                </p>
              )
            )}
            {hosting && !serverMode && (
              <Button
                className={cn("mt-6 w-full", ready ? "start-ready" : "is-waiting")}
                disabled={!ready}
                onClick={onStart}
              >
                {ready ? (
                  "Start match"
                ) : (
                  <>
                    Start when they join
                    <WaitDots />
                  </>
                )}
              </Button>
            )}
            {/* Only while the seat is free, or the host has gone: once a friend
            is in, a stray tap here would leave them alone in the room. */}
            {(players.length < 2 || hostLeft) && (
              <Button variant="secondary" className="mt-3 w-full" onClick={onBot}>
                <PlayerAvatar id="grok" size={24} />
                Play vs Grok instead
              </Button>
            )}
            {hostLeft && (
              <Button variant="ghost" className="mt-2 w-full" onClick={onLeave}>
                Home
              </Button>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
