import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";

const root = new URL("../../../", import.meta.url);
const html = readFileSync(new URL("index.html", root), "utf8");
const styles = readFileSync(new URL("src/styles.css", root), "utf8");
const boot = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";

/** Runs index.html's boot script against a saved setting, as a first visit would. */
function firstPaint(saved: string | null | Error) {
  const links: Record<string, string>[] = [];
  const paint = { textContent: "html,body{background:#151515}" };
  runInNewContext(boot, {
    JSON,
    localStorage: {
      getItem: () => {
        if (saved instanceof Error) throw saved;
        return saved;
      },
    },
    document: {
      getElementById: (id: string) => (id === "boot-paint" ? paint : null),
      createElement: () => ({}) as Record<string, string>,
      head: { appendChild: (link: Record<string, string>) => links.push(link) },
    },
  });
  return { links, paint: paint.textContent };
}

describe("index.html boot script", () => {
  it("preloads Classic's two faces for a Classic player, from the files the stylesheet names", () => {
    const { links, paint } = firstPaint(JSON.stringify({ theme: "classic" }));
    assert.equal(paint, "html,body{background:#151515}");
    assert.deepEqual(
      links.map((l) => [l.rel, l.as, l.type, l.crossOrigin]),
      [
        ["preload", "font", "font/woff2", "anonymous"],
        ["preload", "font", "font/woff2", "anonymous"],
      ],
    );
    for (const { href } of links) {
      assert.ok(styles.includes(`url("${href}")`), `${href} is a face src/styles.css loads`);
      assert.ok(existsSync(new URL(`public${href}`, root)), `${href} is served`);
    }
  });

  it("fetches no Classic faces for a Mono player, and paints the first frame white", () => {
    const { links, paint } = firstPaint(JSON.stringify({ theme: "mono" }));
    assert.deepEqual(links, []);
    assert.equal(paint, "html,body{background:#fff}");
  });

  it("falls back to Classic when there is no setting or storage fails", () => {
    assert.equal(firstPaint(null).links.length, 2);
    assert.equal(firstPaint("{not json").links.length, 2);
    assert.equal(firstPaint(new Error("storage blocked")).links.length, 2);
  });

  it("has no static font preload left that a Mono player would fetch", () => {
    assert.doesNotMatch(html, /<link[^>]*as="font"/);
  });
});
