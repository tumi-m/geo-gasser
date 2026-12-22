const KEY = "atlas-release-reload";
const ONCE_IN_MS = 10 * 60_000;

/** True when a reload is due: at most one in ten minutes, and never without storage to count them. */
export function mayReload(storage: Pick<Storage, "getItem" | "setItem"> | undefined, now: number): boolean {
  try {
    if (!storage || now - Number(storage.getItem(KEY) || 0) < ONCE_IN_MS) return false;
    storage.setItem(KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

/** Reload for a new release, if the site answers and no reload has just been tried. */
async function reloadOnce(): Promise<boolean> {
  try {
    const site = await fetch("/", { method: "HEAD", cache: "no-store" });
    if (!site.ok || !mayReload(window.sessionStorage, Date.now())) return false;
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

/** Loads a file, trying again twice after a failure: a blip is not a verdict. */
export async function withRetries<T>(load: () => Promise<T>, wait = 1_000, most = 3): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      return await load();
    } catch (error) {
      if (tries >= most) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait * tries));
    }
  }
}

/**
 * Loads the file a screen in view is waiting for, and survives a release. One
 * failed request used to take the match down. If the file is really gone (a
 * tab left open across a release asks for the old name) the page reloads once
 * for the new one. Online and pass-and-play matches pick up where they were.
 */
export async function sceneFile<T>(load: () => Promise<T>, wait = 1_000, most = 3): Promise<T> {
  try {
    return await withRetries(load, wait, most);
  } catch (error) {
    // Reloading: keep the screen as it is until the page goes.
    if (typeof window !== "undefined" && (await reloadOnce())) return new Promise<T>(() => {});
    throw error;
  }
}
