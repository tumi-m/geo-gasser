import { useSyncExternalStore, type ComponentType } from "react";
import { flushSync } from "react-dom";

/**
 * Navigation without a framework: the History API, a listener list, and a
 * cross-fade between screens where the browser supports view transitions.
 */

export type Params = Record<string, string>;
export interface RouteDef {
  /** "/duel/:code" style; segments starting with ":" are params. */
  path: string;
  component: ComponentType<{ params: Params }>;
  /** The tab title before the app name; none for the home screen. */
  title?: string | ((params: Params) => string);
  /** Fetches the screen's file; null when it is already here (lazy-page.tsx). */
  load?: () => Promise<unknown> | null;
}

let routeTable: readonly RouteDef[] = [];
/** The router's list, so `navigate` can have a screen's file in hand first. */
export function setRoutes(routes: readonly RouteDef[]) {
  routeTable = routes;
}
/** Fetches the file behind a path; null when there is nothing to wait for. */
export function loadRoute(path: string): Promise<unknown> | null {
  return routeTable.find((route) => matchPath(route.path, path))?.load?.() ?? null;
}
/** Counts navigations: a tap made while a file loads wins over the one before. */
let trip = 0;

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
}

const currentPath = () => window.location.pathname;

function reducedMotion() {
  return (
    document.documentElement.classList.contains("reduce-motion") ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Go to an in-app path. Screens swap with a short cross-fade where supported. */
export function navigate(to: string, opts: { replace?: boolean } = {}) {
  if (to === window.location.pathname + window.location.search && !opts.replace) return;
  const mine = ++trip;
  opening(false);
  const loading = loadRoute(to.split(/[?#]/)[0]);
  if (loading) {
    const from = window.location.href;
    const current = () => {
      if (mine !== trip) return false;
      opening(false);
      return window.location.href === from;
    };
    opening(true);
    loading.then(
      () => current() && show(to, opts),
      // The file cannot be had: a full page load says so, or finds a new release.
      () => current() && window.location.assign(to),
    );
    return;
  }
  show(to, opts);
}

let slow: ReturnType<typeof setTimeout> | undefined;
/** A tap that has to wait for a file says so: a bar along the top (styles.css), unless it is quick. */
function opening(on: boolean) {
  clearTimeout(slow);
  const { classList } = document.documentElement;
  if (on) slow = setTimeout(() => classList.add("is-opening"), 200);
  else classList.remove("is-opening");
}

function show(to: string, opts: { replace?: boolean }) {
  const go = () => {
    if (opts.replace) window.history.replaceState(null, "", to);
    else window.history.pushState(null, "", to);
    flushSync(notify);
    window.scrollTo(0, 0);
  };
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (doc.startViewTransition && !reducedMotion()) doc.startViewTransition(go);
  else go();
}

export function useNavigate() {
  return navigate;
}

export function usePathname(): string {
  return useSyncExternalStore(subscribe, currentPath, () => "/");
}

export function matchPath(pattern: string, path: string): Params | null {
  const a = pattern.split("/").filter(Boolean);
  const b = path.split("/").filter(Boolean);
  if (a.length !== b.length) return null;
  const params: Params = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(":")) {
      try {
        params[a[i].slice(1)] = decodeURIComponent(b[i]);
      } catch {
        // A link cut short in the middle of an escape ("%E0") names no page.
        return null;
      }
    } else if (a[i] !== b[i]) return null;
  }
  return params;
}
