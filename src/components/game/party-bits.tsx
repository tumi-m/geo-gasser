import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Crown, Lock, Minus } from "lucide-react";
import { audio, ordinal, roundPlaceNote, type Standing } from "@/lib/game";
import { PlayerAvatar } from "./player-avatar";
import { useCountUp } from "./use-count-up";
import { useSaidLater } from "./use-said-later";
import { WinBanner, WinFx } from "./winner-moment";
import { cn } from "@/lib/utils";

/**
 * Party rooms on screen: the roll call before the first place, the rank chip
 * while a round runs, the leaderboard after every round, the table in the
 * reveal and the podium at the end. Everything reads the same standings
 * (lib/game/party.ts), so every screen agrees on who is where.
 */

/** Up, down or level since before this round. */
function Move({ moved }: { moved: number }) {
  if (moved > 0)
    return (
      <span className="party-move is-up">
        <ArrowUp size={11} strokeWidth={3} aria-hidden />
        {moved}
        <span className="sr-only"> up</span>
      </span>
    );
  if (moved < 0)
    return (
      <span className="party-move is-down">
        <ArrowDown size={11} strokeWidth={3} aria-hidden />
        {-moved}
        <span className="sr-only"> down</span>
      </span>
    );
  return (
    <span className="party-move" aria-hidden>
      <Minus size={11} strokeWidth={3} />
    </span>
  );
}

/**
 * The table: rank, who, this round's points and the total. `limit` keeps it
 * short (the top rows, plus your own if you are below them).
 */
export function PartyBoard({
  standings,
  selfId,
  limit,
  showRound = true,
  className,
}: {
  standings: Standing[];
  selfId: string;
  limit?: number;
  showRound?: boolean;
  className?: string;
}) {
  const top = limit ? standings.slice(0, limit) : standings;
  const mine = standings.find((s) => s.id === selfId);
  const rows = limit && mine && !top.includes(mine) ? [...top.slice(0, limit - 1), mine] : top;
  const cut = limit !== undefined && mine !== undefined && !top.includes(mine);
  return (
    <ol className={cn("party-board", className)} aria-label="Standings">
      {rows.map((row, i) => (
        <li
          key={row.id}
          className={cn(
            "party-row",
            row.id === selfId && "is-you",
            row.rank === 1 && "is-first",
            !row.connected && "is-away",
            cut && i === rows.length - 1 && "is-apart",
          )}
          style={{ "--i": Math.min(i, 10) } as React.CSSProperties}
        >
          <span className="party-rank tabular">{row.rank}</span>
          <PlayerAvatar id={row.avatarId} size={26} />
          <span className="party-name">
            {row.name}
            {row.id === selfId && <span className="party-you"> · you</span>}
            {!row.connected && <span className="party-you"> · left</span>}
          </span>
          {showRound && row.roundRank > 0 && (
            <span className="party-round tabular">+{row.round.toLocaleString()}</span>
          )}
          <span className="party-total tabular">{row.total.toLocaleString()}</span>
          {showRound && <Move moved={row.moved} />}
        </li>
      ))}
    </ol>
  );
}

/** The HUD chip while a round runs: your place, your total, and who has locked. */
export function PartyHud({
  standings,
  selfId,
  locked,
  of,
  live,
}: {
  standings: Standing[];
  selfId: string;
  locked: number;
  of: number;
  /** The round's clock is running (the locked count is worth showing). */
  live: boolean;
}) {
  const mine = standings.find((s) => s.id === selfId);
  if (!mine) return null;
  return (
    <div className="party-hud" role="group" aria-label="Your place in the party">
      <PlayerAvatar id={mine.avatarId} size={30} live mood={mine.locked ? "happy" : "focus"} />
      <div className="min-w-0">
        <p className="party-hud-rank">
          <strong className="tabular">{ordinal(mine.rank)}</strong>
          <span> of {standings.length}</span>
        </p>
        <p className="party-hud-total tabular">{mine.total.toLocaleString()}</p>
      </div>
      {live && (
        <p className="party-hud-locked">
          <Lock size={11} aria-hidden />
          <span className="tabular" aria-hidden>
            {locked}/{of}
          </span>
          <span className="sr-only">
            {locked} of {of} players locked in
          </span>
          <i style={{ "--share": of ? locked / of : 0 } as React.CSSProperties} aria-hidden />
        </p>
      )}
    </div>
  );
}

/**
 * Before the first place: everyone in the room pops in, a few at a time, under
 * the size of the party and what it plays. Tap, Enter or Esc skips it.
 */
export function PartyRollCall({
  players,
  selfId,
  hostId,
  rule,
  reducedMotion,
  onDone,
}: {
  players: { id: string; name: string; avatarId: string }[];
  selfId: string;
  hostId: string;
  rule: string;
  reducedMotion?: boolean;
  onDone: () => void;
}) {
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const hold = reducedMotion ? 1600 : Math.min(4200, 2200 + players.length * 90);
  // Everything on screen is decoration to a screen reader; one sentence,
  // put in once the region exists, says it all.
  const said = useSaidLater();
  useEffect(() => {
    if (!reducedMotion) audio.play("whoosh");
    const end = window.setTimeout(() => doneRef.current(), hold);
    return () => window.clearTimeout(end);
  }, [reducedMotion, hold]);
  return (
    <div
      className={cn("rollcall", reducedMotion && "is-reduced", players.length > 12 && "is-crowded")}
      style={{ "--hold": `${hold}ms` } as React.CSSProperties}
      role="status"
      aria-live="polite"
      onClick={() => doneRef.current()}
    >
      <p className="sr-only">{said ? `Party of ${players.length}. ${rule}.` : ""}</p>
      <p className="rollcall-kicker" aria-hidden>
        The party
      </p>
      <p className="rollcall-count" aria-hidden>
        <strong className="tabular">{players.length}</strong> players
      </p>
      <ul className="rollcall-grid" aria-hidden>
        {players.map((p, i) => (
          <li key={p.id} className={cn(p.id === selfId && "is-you")} style={{ "--i": i } as React.CSSProperties}>
            <span className="rollcall-face">
              <PlayerAvatar id={p.avatarId} size={players.length > 12 ? 40 : 52} live mood="happy" />
              {p.id === hostId && (
                <span className="rollcall-host">
                  <Crown size={11} />
                </span>
              )}
            </span>
            <span className="rollcall-name">{p.id === selfId ? "You" : p.name}</span>
          </li>
        ))}
      </ul>
      <p className="rollcall-rule" aria-hidden>
        {rule}
      </p>
      <p className="rollcall-hint" aria-hidden>
        Tap to skip
      </p>
    </div>
  );
}

/**
 * After every round: who took it, the round's top three on a small podium,
 * then the table with who moved up and down. Tap or any key moves on.
 */
export function PartyRoundSplash({
  standings,
  selfId,
  roundNumber,
  totalRounds,
  reducedMotion,
  onDone,
}: {
  standings: Standing[];
  selfId: string;
  roundNumber: number;
  totalRounds: number;
  reducedMotion?: boolean;
  onDone: () => void;
}) {
  const reduced = Boolean(reducedMotion);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const byRound = [...standings].sort((a, b) => a.roundRank - b.roundRank);
  const winner = byRound[0];
  const tied = byRound.length > 1 && byRound[1].round === winner.round;
  const youWon = !tied && winner.id === selfId;
  const mine = standings.find((s) => s.id === selfId);
  const podium = byRound.slice(0, 3);
  const [stage, setStage] = useState<"in" | "table">("in");
  const said = useSaidLater();
  useEffect(() => {
    if (winner.round > 0) audio.play(youWon ? "roundWin" : "roundLose");
    // Short enough that the reveal card and everyone's pins still get their
    // time before the room moves on (PARTY_ADVANCE_SEC).
    const table = window.setTimeout(() => setStage("table"), reduced ? 0 : 1500);
    const end = window.setTimeout(() => doneRef.current(), reduced ? 4000 : 5400);
    // Any key moves on, as a tap does (not a bare modifier, and not once the
    // splash has been on screen for less than a beat: a key still held from
    // locking in must not skip it unseen). Every key it sees is marked
    // handled, the ignored ones too: an Enter held from locking in, or a
    // quick double tap, would otherwise reach the match screen, and the
    // host's Enter there moves the whole room past the reveal.
    const shown = performance.now();
    const onKey = (e: KeyboardEvent) => {
      if (["Shift", "Control", "Alt", "Meta", "Tab"].includes(e.key)) return;
      e.preventDefault();
      if (e.repeat || performance.now() - shown < 350) return;
      doneRef.current();
    };
    // Capture: this runs before the match screen's own Enter (which would
    // move the host's room straight past the reveal), and marks the key handled.
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.clearTimeout(table);
      window.clearTimeout(end);
      window.removeEventListener("keydown", onKey, true);
    };
    // The splash is keyed per reveal: this runs once for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const title = winner.round <= 0 ? "No points" : tied ? "Dead heat" : youWon ? "You" : winner.name;
  // The headline is a name of any length in any font: the stylesheet sizes it
  // from its letter count, and this takes up whatever slack is left.
  const bannerRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const big = bannerRef.current?.querySelector<HTMLElement>(".win-big");
    if (!big) return;
    big.style.fontSize = "";
    const fit = () => {
      if (big.scrollWidth <= big.clientWidth + 1) return;
      const size = parseFloat(getComputedStyle(big).fontSize);
      big.style.fontSize = `${Math.max(16, Math.floor((size * big.clientWidth) / big.scrollWidth) - 1)}px`;
    };
    fit();
    // The display font may arrive after the first paint and run wider.
    void document.fonts?.ready.then(fit);
  }, [title]);
  const label =
    winner.round <= 0 || tied ? `round ${roundNumber}` : `${youWon ? "win" : "wins"} round ${roundNumber}`;
  const status = [
    `Round ${roundNumber} of ${totalRounds}`,
    winner.round <= 0 ? "Nobody scored" : tied ? "Dead heat" : `${winner.name} wins the round`,
    mine ? `You are ${ordinal(mine.rank)} of ${standings.length} with ${mine.total.toLocaleString()} points` : "",
  ]
    .filter(Boolean)
    .join(". ");
  return (
    <div
      className={cn("party-splash", `is-${stage}`, reduced && "is-reduced")}
      role="status"
      aria-live="polite"
      onClick={() => doneRef.current()}
    >
      <p className="sr-only">{said ? `${status}.` : ""}</p>
      {!reduced && winner.round > 0 && <WinFx color="var(--color-accent)" confetti={youWon} />}
      <div className="party-splash-inner">
        <p className="splash-kicker" aria-hidden>
          Round {roundNumber} of {totalRounds}
        </p>
        <div ref={bannerRef} className="party-splash-banner" style={{ "--chars": Math.max(4, title.length) } as React.CSSProperties} aria-hidden>
          <WinBanner big={title} label={label} color={youWon ? "var(--color-accent)" : "var(--color-fg)"} draw={tied} />
        </div>
        {winner.round > 0 && (
          <ol className="party-podium is-round" aria-hidden>
            {podium.map((row, i) => (
              <li
                key={row.id}
                className={cn(`is-place-${i + 1}`, row.id === selfId && "is-you")}
                style={{ "--i": i } as React.CSSProperties}
              >
                <span className="party-podium-face">
                  <PlayerAvatar id={row.avatarId} size={i === 0 ? 54 : 42} live mood={i === 0 ? "happy" : "neutral"} />
                  {i === 0 && !tied && (
                    <span className="party-podium-crown">
                      <Crown size={14} />
                    </span>
                  )}
                </span>
                <span className="party-podium-name">{row.id === selfId ? "You" : row.name}</span>
                <RoundPoints value={row.round} />
              </li>
            ))}
          </ol>
        )}
        {mine && (
          <p className="party-splash-mine" aria-hidden>
            You scored <strong className="tabular">+{mine.round.toLocaleString()}</strong>
            {roundPlaceNote(mine, standings.length) && ` · ${roundPlaceNote(mine, standings.length)}`}
          </p>
        )}
        {stage === "table" && (
          <div className="party-splash-table" aria-hidden>
            <p className="party-splash-heading">Standings</p>
            <PartyBoard standings={standings} selfId={selfId} limit={5} />
          </div>
        )}
        <p className="splash-hint" aria-hidden>
          Tap or press a key
        </p>
      </div>
    </div>
  );
}

function RoundPoints({ value }: { value: number }) {
  // Numbers roll even with reduced motion: counting is not movement.
  const shown = useCountUp(value, 800, false, 0, 250);
  return <span className="party-podium-points tabular">+{Math.round(shown).toLocaleString()}</span>;
}

/** The end of a party: first, second and third on a podium that rises. */
export function PartyPodium({ standings, selfId }: { standings: Standing[]; selfId: string }) {
  const top = standings.slice(0, 3);
  // Second, first, third: the winner stands in the middle.
  const order = top.length === 3 ? [top[1], top[0], top[2]] : top.length === 2 ? [top[1], top[0]] : top;
  return (
    <ol className="party-podium is-final" aria-label="Podium">
      {order.map((row) => (
        <li
          key={row.id}
          className={cn(`is-place-${row.rank}`, row.id === selfId && "is-you")}
          style={{ "--i": row.rank - 1 } as React.CSSProperties}
        >
          <span className="party-podium-face">
            <PlayerAvatar id={row.avatarId} size={row.rank === 1 ? 64 : 48} live mood={row.rank === 1 ? "happy" : "neutral"} />
            {row.rank === 1 && (
              <span className="party-podium-crown">
                <Crown size={16} />
              </span>
            )}
          </span>
          <span className="party-podium-name">
            {row.name}
            {row.id === selfId && <span className="party-you"> · you</span>}
          </span>
          <span className="party-podium-points tabular">{row.total.toLocaleString()}</span>
          <span className="party-podium-step">
            <b aria-hidden>{row.rank}</b>
            <span className="sr-only">{ordinal(row.rank)} place</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
