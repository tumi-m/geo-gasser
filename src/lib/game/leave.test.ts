import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clockSeconds, clockShare, leavePrompt, pauseFacts } from "./leave.ts";

describe("leavePrompt", () => {
  it("asks a solo or duel player about the match and its career cost", () => {
    const p = leavePrompt();
    assert.equal(p.question, "Leave this match?");
    assert.match(p.note, /career/);
    assert.equal(p.leave, "Leave match");
  });

  it("tells a party host that leaving ends the party for everyone", () => {
    const p = leavePrompt({ party: true, host: true });
    assert.equal(p.question, "Leave and end the party for everyone?");
    assert.equal(p.leave, "End party");
  });

  it("asks a party guest about the party, not the whole room", () => {
    const p = leavePrompt({ party: true, host: false });
    assert.equal(p.question, "Leave the party?");
    assert.doesNotMatch(p.question, /everyone/);
  });

  it("ignores host outside a party", () => {
    assert.equal(leavePrompt({ host: true }).question, "Leave this match?");
  });
});

describe("pauseFacts", () => {
  it("says where you are, your points and the stopped clock", () => {
    const f = pauseFacts({ index: 2, total: 10, score: 12345, remaining: 28.2 });
    assert.deepEqual(f, { place: "Place 3 of 10", score: "12,345 pts", clock: "29s left" });
  });

  it("gives a streak its run and no end", () => {
    const f = pauseFacts({ index: 6, total: 0, streak: true, score: 6, remaining: 12 });
    assert.equal(f.place, "Place 7");
    assert.equal(f.score, "6 in a row");
  });

  it("never shows a negative clock", () => {
    assert.equal(clockSeconds(-0.4), 0);
    assert.equal(pauseFacts({ index: 0, total: 5, score: 0, remaining: -1 }).clock, "0s left");
  });
});

describe("clockShare", () => {
  it("is the part of the round left, held between 0 and 1", () => {
    assert.equal(clockShare(29, 30), 29 / 30);
    assert.equal(clockShare(45, 30), 1);
    assert.equal(clockShare(-2, 30), 0);
    assert.equal(clockShare(10, 0), 0);
  });
});
