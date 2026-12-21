import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mayReload, sceneFile } from "../new-release.ts";
import { matchPath } from "../navigation.ts";

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
  };
}

describe("a tab left open across a release", () => {
  it("reloads at most once in ten minutes", () => {
    const storage = memoryStorage();
    const now = 1_800_000_000_000;
    assert.equal(mayReload(storage, now), true);
    assert.equal(mayReload(storage, now + 60_000), false);
    assert.equal(mayReload(storage, now + 11 * 60_000), true);
    assert.equal(mayReload(undefined, now), false);
  });
  it("tries a scene's file again after a blip", async () => {
    let calls = 0;
    const load = async () => {
      if (++calls < 3) throw new Error("offline");
      return "scene";
    };
    assert.equal(await sceneFile(load, 1), "scene");
  });
  it("gives up with the file's own error", async () => {
    await assert.rejects(sceneFile(async () => { throw new Error("gone"); }, 1), /gone/);
  });
});

describe("room links", () => {
  it("reads a room code and refuses a broken escape", () => {
    assert.deepEqual(matchPath("/duel/:code", "/duel/ab%20c"), { code: "ab c" });
    assert.equal(matchPath("/duel/:code", "/duel/%E0%A4%A"), null);
  });
});
