import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { useCountUp } from "./use-count-up";

/**
 * The solo result as a dial: a ring filled to your share of the most the
 * match could score, a tick where your best sits, and beside it the score,
 * what it was out of and the stars it earned. The ring fills on the same
 * curve and delay as the score's count, so the two land together.
 */

const R = 52;
const STAR = "M12 2.6l2.9 6 6.5.8-4.8 4.5 1.2 6.5L12 17.3l-5.8 3.1 1.2-6.5L2.6 9.4l6.5-.8z";

export function ScoreDial({
  total,
  max,
  stars,
  best,
  reduced,
}: {
  total: number;
  max: number;
  stars: number;
  /** The record for this length from before the match; drawn as a tick. */
  best?: number | null;
  reduced: boolean;
}) {
  const share = max > 0 ? Math.min(1, Math.max(0, total / max)) : 0;
  // Start empty and fill on the next frame, so the transition has a start.
  const [drawn, setDrawn] = useState(reduced);
  useEffect(() => {
    if (reduced) {
      setDrawn(true);
      return;
    }
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => setDrawn(true));
    });
    return () => cancelAnimationFrame(raf);
  }, [reduced]);
  const shown = useCountUp(total, 1400, reduced, 0, 250);
  const pct = useCountUp(Math.round(share * 100), 1400, reduced, 0, 250);
  const tick = best != null && best > 0 && best <= max ? (best / max) * Math.PI * 2 : null;
  const label =
    `${total.toLocaleString()} of ${max.toLocaleString()} points, ${Math.round(share * 100)} percent.` +
    (best != null && best > 0 ? ` Best ${best.toLocaleString()}.` : "");
  return (
    <div className={cn("score-dial atlas-rise atlas-rise-2", stars >= 3 && "is-top", reduced && "is-still")}>
      <div className="score-dial-ring" role="img" aria-label={label}>
        <svg viewBox="0 0 120 120" aria-hidden>
          <circle className="score-dial-track" cx="60" cy="60" r={R} />
          {share > 0 && (
            <circle
              className="score-dial-value"
              cx="60"
              cy="60"
              r={R}
              pathLength={1}
              transform="rotate(-90 60 60)"
              style={{ strokeDashoffset: drawn ? 1 - share : 1 }}
            />
          )}
          {tick !== null && (
            <line
              className="score-dial-best"
              x1={60 + 45 * Math.sin(tick)}
              y1={60 - 45 * Math.cos(tick)}
              x2={60 + 59 * Math.sin(tick)}
              y2={60 - 59 * Math.cos(tick)}
            />
          )}
        </svg>
        <span className="score-dial-centre" aria-hidden>
          <span className="score-dial-pct tabular">{Math.round(pct)}%</span>
          <span className="score-dial-of">of max</span>
        </span>
      </div>
      <div className="min-w-0">
        <p className="result-score tabular" aria-hidden>
          {Math.round(shown).toLocaleString()}
        </p>
        <p className="score-dial-out tabular" aria-hidden>
          of {max.toLocaleString()} points
        </p>
        <span className="win-stars score-dial-stars" aria-hidden>
          {[0, 1, 2].map((i) => (
            <svg key={i} viewBox="0 0 24 24" className={cn(i < stars && "is-on")} style={{ "--i": i } as React.CSSProperties}>
              <path d={STAR} />
            </svg>
          ))}
        </span>
        <span className="sr-only">
          {stars} of 3 stars
        </span>
      </div>
    </div>
  );
}
