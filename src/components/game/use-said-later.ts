import { useEffect, useState } from "react";

/**
 * A live region reads out what changes in it, not what it was created
 * holding. Text meant to be heard when a screen appears goes in a moment
 * after the region itself: this turns true once that moment has passed.
 */
export function useSaidLater(delayMs = 150): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setReady(true), delayMs);
    return () => window.clearTimeout(id);
  }, [delayMs]);
  return ready;
}
