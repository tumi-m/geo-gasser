# Bug hunt: five rounds

Goal: find real bugs players would hit, fix them, and push after each round.

Each round: finders over a few areas, each finding checked by an independent
verifier who tries to refute it; confirmed bugs are fixed with a test where
one can be written, then the gates and browser checks run before the push.

| round | areas | depends on |
| --- | --- | --- |
| 1 | party rules, peer-to-peer flow, match server, party screens | baseline |
| 2 | online duels, reconnects and refresh recovery, bot and pass-and-play duels | 1 |
| 3 | solo modes, scoring, career, share card, settings | 2 |
| 4 | layout and accessibility across every screen, both looks | 3 |
| 5 | security, robustness and performance | 4 |
