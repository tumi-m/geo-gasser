import { useEffect, useRef, useState } from "react";
import { JOINED_BY_CODE_KEY } from "@/lib/multiplayer";

/** Joining by code records it; leaving, or a second player arriving, forgets it. */
export function forgetJoinedByCode() {
  try {
    sessionStorage.removeItem(JOINED_BY_CODE_KEY);
  } catch {
    /* Nothing stored. */
  }
}

/**
 * True while a visitor who typed a code is hosting that room alone: nobody
 * else was there, so the code may be wrong. Waits a moment first, so a
 * guest whose host has not answered yet is never told the room is empty.
 */
export function useLoneByCode(code: string, hostAlone: boolean, others: boolean): boolean {
  const [joined, setJoined] = useState(() => {
    try {
      return sessionStorage.getItem(JOINED_BY_CODE_KEY) === code;
    } catch {
      return false;
    }
  });
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!joined || !hostAlone) {
      setSettled(false);
      return;
    }
    const id = window.setTimeout(() => setSettled(true), 1200);
    return () => window.clearTimeout(id);
  }, [joined, hostAlone]);
  // Once someone else has been here the code was right, whoever leaves later.
  useEffect(() => {
    if (!others) return;
    forgetJoinedByCode();
    setJoined(false);
  }, [others]);
  return joined && hostAlone && settled && !others;
}

/**
 * "Try another code" sends a visitor back to a lobby at `#join`: the code
 * field takes the focus there, ready for the code again.
 */
export function useJoinFocus() {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (window.location.hash !== "#join") return;
    window.history.replaceState(null, "", window.location.pathname);
    ref.current?.focus({ preventScroll: true });
    ref.current?.scrollIntoView({ block: "center" });
  }, []);
  return ref;
}
