/**
 * Fetch the guessing map's code and its towns while the player is still on
 * a menu, so the map is there the moment a round starts instead of loading
 * (or, on a poor connection, failing) at the start of the first round.
 * Waits for the browser to be idle, and skips data-saver connections.
 */
let warmed = false;

export function warmMap(): void {
  if (warmed || typeof window === "undefined") return;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData) return;
  warmed = true;
  const go = () => {
    // A failed warm-up is not an error: the map loads (and heals) on its own.
    void Promise.all([import("leaflet"), import("./places")]).catch(() => {
      warmed = false;
    });
  };
  // Safari has no requestIdleCallback.
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(go, { timeout: 4000 });
  else setTimeout(go, 1500);
}
