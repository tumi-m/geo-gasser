# Progress: party mode

- Baseline at a85c873: `npm run verify -- --build` 299 pass, smoke 8/8.
- Engine, room rules, wire, star P2P, slim snapshots, worker support written;
  unit tests added (`party.test.ts` 27, plus sync, signaling, transport,
  career and share-card cases).
- Screens: party lobby and invite doorstep, waiting room, refusals, roll
  call, HUD chip, round splash, reveal board and pins, podium results.
- Read-only map of every two-player assumption (five readers). Findings
  fixed: ten-place parties counted one round; a leaver could win; a lobby
  could lose its host for good; a title card could hold a server room
  forever; a local duel could become a party; an unseated viewer could have
  someone else's result recorded; one rival named in the waiting chip and
  share text; a party pin on the server was a full broadcast.
- Browser checks: 3, 4, 6, 8 and 20 players; results, Play again and a second
  match; late arrival; guest leaving mid-round; host ending the party;
  third visitor to a duel; ten-place party; long names; first-time guest
  from a link; both looks; 320×568, 844×390, 390 reduced motion, 1280; axe.
- Match server: the same checks against a local `wrangler dev`. Leave now
  sends `leave`, so the seat goes at once instead of after the 5 s grace.
- Docs: release note, lessons, worker README, How to play.
