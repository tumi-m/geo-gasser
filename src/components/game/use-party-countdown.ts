import { useEffect, useRef, useState } from "react";
import { PARTY_ADVANCE_SEC } from "@/lib/game";

/** Seconds until a party moves itself on, counted from the reveal. */
export function usePartyCountdown(revealedAtMs: number | undefined, clock: () => number): number | null {
  const [left, setLeft] = useState<number | null>(null);
  const clockRef = useRef(clock);
  clockRef.current = clock;
  useEffect(() => {
    if (revealedAtMs == null) {
      setLeft(null);
      return;
    }
    const tick = () =>
      setLeft(Math.max(0, Math.ceil((revealedAtMs + PARTY_ADVANCE_SEC * 1000 - clockRef.current()) / 1000)));
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [revealedAtMs]);
  return left;
}
