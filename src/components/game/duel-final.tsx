import { useEffect, useState } from "react";
import { headToHeadShare, placesWon, type PlayerState, type RoundRecord } from "@/lib/game";
import { cn } from "@/lib/utils";
import { PlayerAvatar } from "./player-avatar";
import { Sparks } from "./round-splash";
import { useCountUp } from "./use-count-up";
import { CrownDrop } from "./winner-moment";

/**
 * The end of a points duel as a face-off: you on the left, the rival on the
 * right, the winner crowned, both totals counting up, a bar split by the
 * points between you and one pip per place in the colour of who took it.
 * A loss still shows your own side clearly: the loser dims, it does not fade.
 */
export function DuelFinal({
  you,
  rival,
  history,
  winnerIds,
  markSelf,
  reduced,
}: {
  you: PlayerState;
  rival: PlayerState;
  history: readonly RoundRecord[];
  winnerIds: readonly string[];
  /** Pass and play: both players are at this device, so nobody is "you". */
  markSelf: boolean;
  reduced: boolean;
}) {
  const crowned = winnerIds.length === 1;
  const share = headToHeadShare(you.totalScore, rival.totalScore);
  const won = placesWon(history, you.id, rival.id);
  // The bar starts level and moves to the split once the row has landed.
  const [split, setSplit] = useState(reduced ? share : 0.5);
  useEffect(() => {
    if (reduced) {
      setSplit(share);
      return;
    }
    const t = window.setTimeout(() => setSplit(share), 400);
    return () => window.clearTimeout(t);
  }, [reduced, share]);
  const unit = won.perRound ? "round" : "place";
  const tally = `${won.a} – ${won.b}`;
  const said =
    `${markSelf ? "You" : you.name} won ${won.a} ${won.a === 1 ? unit : `${unit}s`}, ${rival.name} ${won.b}` +
    (won.ties ? `, ${won.ties} level` : "");
  return (
    <div className={cn("duel-final atlas-rise atlas-rise-2", reduced && "is-still")}>
      <div className="splash-duel duel-final-row" role="list" aria-label="Final score">
        {[you, rival].map((p, i) => {
          const winner = crowned && p.id === winnerIds[0];
          return (
            <FinalPlayer
              key={p.id}
              side={i === 0 ? "left" : "right"}
              player={p}
              you={markSelf && p.id === you.id}
              winner={winner}
              loser={crowned && !winner}
              reduced={reduced}
            />
          );
        })}
        <span className="splash-vs" aria-hidden>
          vs
        </span>
      </div>
      <div className="duel-split" aria-hidden>
        <i style={{ transform: `scaleX(${split})` }} />
      </div>
      <div className="duel-final-places">
        <ol className="summary-pips" aria-hidden>
          {won.pips.map((who, i) => (
            <li
              key={i}
              className={who === "a" ? "is-first" : who === "b" ? "is-second" : "is-tie"}
              style={{ "--at": `${900 + i * 110}ms` } as React.CSSProperties}
            />
          ))}
        </ol>
        <p className="duel-final-tally tabular" aria-hidden>
          {won.perRound ? "Rounds won" : "Places won"} {tally}
        </p>
        <span className="sr-only">{said}</span>
      </div>
    </div>
  );
}

function FinalPlayer({
  side,
  player,
  you,
  winner,
  loser,
  reduced,
}: {
  side: "left" | "right";
  player: PlayerState;
  you: boolean;
  winner: boolean;
  loser: boolean;
  reduced: boolean;
}) {
  const shown = useCountUp(player.totalScore, 1400, reduced, 0, 250);
  const label = [player.name, you && "you", `${player.totalScore.toLocaleString()} points`, winner && "winner"]
    .filter(Boolean)
    .join(", ");
  return (
    <div
      role="listitem"
      aria-label={label}
      className={cn("splash-player", `is-${side}`, winner && "is-winner", loser && "is-loser")}
    >
      <div className="splash-avatar" aria-hidden>
        <PlayerAvatar id={player.avatarId} size={96} live mood={winner ? "happy" : loser ? "sad" : "neutral"} />
        {winner && <CrownDrop />}
        {winner && !reduced && <Sparks count={18} spread={120} />}
      </div>
      {/* A long name shortens; the "you" after it never does. */}
      <p className="splash-name duel-final-name" aria-hidden>
        <b>{player.name}</b>
        {you && <span> · you</span>}
      </p>
      <p className="splash-points duel-final-points tabular" aria-hidden>
        {Math.round(shown).toLocaleString()}
      </p>
    </div>
  );
}
