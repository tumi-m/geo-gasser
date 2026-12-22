import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { navigate, setRoutes } from "../navigation.ts";

const classes = new Set<string>();
const location = { pathname: "/", search: "", href: "http://x/", assigned: "", assign: (to: string) => void (location.assigned = to) };
const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const page = () => null;

describe("opening a screen whose file is still on its way", () => {
  const saved = { window: globalThis.window, document: globalThis.document };
  beforeEach(() => {
    classes.clear();
    Object.assign(location, { pathname: "/", href: "http://x/", assigned: "" });
    const go = (_: unknown, __: string, to: string) => Object.assign(location, { pathname: to, href: `http://x${to}` });
    Object.assign(globalThis, {
      window: { location, history: { pushState: go, replaceState: go }, scrollTo() {}, matchMedia: () => ({ matches: true }) },
      document: {
        documentElement: {
          classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c), contains: (c: string) => classes.has(c) },
        },
      },
    });
  });
  afterEach(() => void Object.assign(globalThis, saved));

  it("shows the bar only when it is slow, and takes it away on arrival", async () => {
    let arrive = () => {};
    setRoutes([{ path: "/play", component: page, load: () => new Promise<void>((resolve) => (arrive = resolve)) }]);
    navigate("/play");
    assert.equal(classes.has("is-opening"), false);
    await later(260);
    assert.equal(classes.has("is-opening"), true);
    assert.equal(location.pathname, "/");
    arrive();
    await later(5);
    assert.equal(location.pathname, "/play");
    assert.equal(classes.has("is-opening"), false);
  });

  it("follows the last tap when there are two", async () => {
    setRoutes([
      { path: "/play", component: page, load: () => later(30) },
      { path: "/career", component: page },
    ]);
    navigate("/play");
    navigate("/career");
    await later(260);
    assert.equal(location.pathname, "/career");
    assert.equal(classes.has("is-opening"), false);
  });

  it("loads the page in full when the file cannot be had", async () => {
    setRoutes([{ path: "/play", component: page, load: () => Promise.reject(new Error("gone")) }]);
    navigate("/play");
    await later(260);
    assert.equal(location.assigned, "/play");
    assert.equal(classes.has("is-opening"), false);
  });
});
