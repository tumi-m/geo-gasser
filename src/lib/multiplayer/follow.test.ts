import assert from "node:assert/strict";
import { test } from "node:test";
import { FOLLOW_TTL_MS, forgetFollowedHost, loadFollowedHost, saveFollowedHost } from "./follow.ts";

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
    removeItem: (k: string) => void items.delete(k),
  };
}

test("a reloaded tab remembers the host it followed in that room, and only that room", () => {
  const tab = memoryStorage();
  saveFollowedHost(tab, "atlas-ROOM01", "p-host", 1_000);
  assert.equal(loadFollowedHost(tab, "atlas-ROOM01", 2_000), "p-host");
  assert.equal(loadFollowedHost(tab, "atlas-party-ROOM01", 2_000), null, "a party is another room");
  assert.equal(loadFollowedHost(tab, "atlas-ROOM02", 2_000), null);
});

test("a followed host is forgotten when it left or went quiet for good", () => {
  const tab = memoryStorage();
  saveFollowedHost(tab, "atlas-ROOM01", "p-host", 1_000);
  assert.equal(loadFollowedHost(tab, "atlas-ROOM01", 1_000 + FOLLOW_TTL_MS), "p-host");
  assert.equal(loadFollowedHost(tab, "atlas-ROOM01", 1_001 + FOLLOW_TTL_MS), null);
  forgetFollowedHost(tab, "atlas-ROOM01");
  assert.equal(loadFollowedHost(tab, "atlas-ROOM01", 2_000), null);
});

test("no storage, blocked storage or a corrupt entry is a fresh page, not an error", () => {
  assert.equal(loadFollowedHost(undefined, "atlas-ROOM01", 1), null);
  const blocked = {
    getItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
    removeItem: () => {
      throw new Error("SecurityError");
    },
  };
  saveFollowedHost(blocked, "atlas-ROOM01", "p-host", 1);
  forgetFollowedHost(blocked, "atlas-ROOM01");
  assert.equal(loadFollowedHost(blocked, "atlas-ROOM01", 1), null);
  const tab = memoryStorage();
  tab.setItem("atlas-follow:atlas-ROOM01", "{not json");
  assert.equal(loadFollowedHost(tab, "atlas-ROOM01", 1), null);
  tab.setItem("atlas-follow:atlas-ROOM01", JSON.stringify({ host: 7, at: 1 }));
  assert.equal(loadFollowedHost(tab, "atlas-ROOM01", 1), null);
});
