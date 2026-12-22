import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { HERO_SIZES, heroSrcSet, WARMUP_PLACES } from "./warmup.ts";

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const shell = read("index.html").match(/<template id="home-shell">([\s\S]*?)<\/template>/)?.[1] ?? "";
const home = read("src/components/game/home-screen.tsx");

describe("the opening drawn by index.html", () => {
  it("says what the home page says", () => {
    const [, first, second] = shell.match(/<h1>(.*?)<br \/>(.*?)<\/h1>/) ?? [];
    assert.ok(home.includes(`<WordRise text="${first}"`), first);
    assert.ok(home.includes(`<WordRise text="${second}"`), second);
    const line = shell.match(/<p>(.*?)<\/p>/)?.[0] ?? "?";
    assert.ok(home.includes(line), line);
  });
  it("shows the first photo from the files the home page asks for", () => {
    const place = WARMUP_PLACES[0];
    assert.ok(shell.includes(`srcset="${place.phoneSrc}"`));
    assert.ok(shell.includes(`srcset="${heroSrcSet(place)}" sizes="${HERO_SIZES}"`));
    assert.ok(shell.includes(place.ph.replaceAll(", ", ",")));
  });
  it("wears Mono's own colours and face for a Mono player", () => {
    const mono = read("src/themes/mono.css");
    const hero = mono.match(/\.match-stage,\n\.journey-hero \{([\s\S]*?)\}/)?.[1] ?? "";
    const look = shell.match(/\.shell\.is-mono\{(.*?)\}/)?.[1] ?? "";
    const value = (css: string, name: string) =>
      css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].replaceAll(", ", ",");
    for (const name of ["--color-bg", "--color-fg"]) {
      assert.ok(value(hero, name), name);
      assert.equal(value(look, name), value(hero, name));
    }
    for (const name of ["--color-accent", "--font-display"]) {
      assert.ok(value(mono, name), name);
      assert.equal(value(look, name), value(mono, name));
    }
  });
});
