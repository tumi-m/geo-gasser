import { lazy, useState, type ComponentType } from "react";
import { sceneFile, withRetries } from "./new-release";

/** A screen in its own file, and a way to fetch that file ahead of time. */
export interface LazyPage<P> {
  Page: ComponentType<P>;
  /** Fetches the file; null once it is here and the screen can open at once. */
  load: () => Promise<unknown> | null;
}

/**
 * Splits a screen from the first download. Once its file has arrived the
 * screen renders like any other, with no blank frame in between: `navigate`
 * waits for `load` before it changes the page.
 */
export function lazyPage<P extends object>(get: () => Promise<ComponentType<P>>): LazyPage<P> {
  let ready: ComponentType<P> | undefined;
  let pending: Promise<ComponentType<P>> | undefined;
  const fetchPage = () =>
    (pending ??= withRetries(get).then(
      (page) => (ready = page),
      (error) => {
        pending = undefined;
        throw error;
      },
    ));
  // Only a screen in view may reload the page; a fetch ahead of time never does.
  const Later = lazy(() => sceneFile(fetchPage, 0, 1).then((page) => ({ default: page })));
  function Page(props: P) {
    // Chosen once per visit: swapping one for the other would restart the screen.
    const [Screen] = useState<ComponentType<P>>(() => ready ?? (Later as unknown as ComponentType<P>));
    return <Screen {...props} />;
  }
  return { Page, load: () => (ready ? null : fetchPage()) };
}
