import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { STREET_VIEW_SEARCHING, streetViewArrived, streetViewWhy } from "./street-view.ts";

describe("Street View switch reason", () => {
  const base = { ready: false, hasTarget: true, on: true, failed: false };
  it("is gone once a panorama is found", () => {
    assert.equal(streetViewWhy({ ...base, ready: true }), null);
  });
  it("says it is still looking while the search runs", () => {
    assert.equal(streetViewWhy(base), STREET_VIEW_SEARCHING);
  });
  it("names a failed search, a place with nothing to look for, and Street View turned off", () => {
    assert.equal(streetViewWhy({ ...base, failed: true }), "No Street View near this place");
    assert.equal(streetViewWhy({ ...base, hasTarget: false }), "No Street View for this place");
    assert.equal(streetViewWhy({ ...base, hasTarget: false, on: false }), "Street View is off (see Settings, Picture)");
  });
});

describe("Street View arriving mid-round", () => {
  it("is news when the reason clears on the same place", () => {
    assert.equal(streetViewArrived({ src: "a", why: STREET_VIEW_SEARCHING }, { src: "a", why: null }), true);
  });
  it("is not news on a new place, or when nothing was missing", () => {
    assert.equal(streetViewArrived({ src: "a", why: STREET_VIEW_SEARCHING }, { src: "b", why: null }), false);
    assert.equal(streetViewArrived({ src: "a", why: null }, { src: "a", why: null }), false);
    assert.equal(streetViewArrived({ src: undefined, why: "x" }, { src: undefined, why: null }), false);
  });
});
