import assert from "node:assert/strict";
import { test } from "node:test";
import { loadPeerIdentity, newPeerKey, PEER_KEY_PATTERN, type IdentityStorage } from "./peer-key.ts";

function tab(seed: Record<string, string> = {}): IdentityStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(seed));
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
}
const fresh = () => ({ id: `p-${Math.random().toString(36).slice(2, 14)}`, key: newPeerKey() });

test("a tab keeps its peer id and its key together across reloads, per room", () => {
  const storage = tab();
  const first = loadPeerIdentity(storage, "atlas-ABC234", fresh());
  assert.ok(first.key && PEER_KEY_PATTERN.test(first.key));
  assert.deepEqual(loadPeerIdentity(storage, "atlas-ABC234", fresh()), first, "a reload is the same page");
  const other = loadPeerIdentity(storage, "atlas-party-ABC234", fresh());
  assert.notEqual(other.id, first.id);
  assert.notEqual(other.key, first.key);
});

test("a tab from before keys keeps its seat's id and gains a key it will keep", () => {
  const storage = tab({ "atlas-peer:atlas-ABC234": "p-oldtab123" });
  const upgraded = loadPeerIdentity(storage, "atlas-ABC234", fresh());
  assert.equal(upgraded.id, "p-oldtab123");
  assert.ok(upgraded.key);
  assert.deepEqual(loadPeerIdentity(storage, "atlas-ABC234", fresh()), upgraded);
});

test("a key that cannot be saved is never used, so a reload is not locked out of its own id", () => {
  const full = tab({ "atlas-peer:atlas-ABC234": "p-oldtab123" });
  full.setItem = () => {
    throw new Error("QuotaExceededError");
  };
  // A tab from before keys stays keyless, as it was, with its seat.
  assert.deepEqual(loadPeerIdentity(full, "atlas-ABC234", fresh()), { id: "p-oldtab123" });
  // A new tab that cannot save anything has a fresh identity for this page only.
  const made = fresh();
  assert.deepEqual(loadPeerIdentity(full, "atlas-NEW234", made), made);
  const blocked: IdentityStorage = {
    getItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => {},
  };
  assert.deepEqual(loadPeerIdentity(blocked, "atlas-ABC234", made), made);
  assert.deepEqual(loadPeerIdentity(undefined, "atlas-ABC234", made), made);
});
