# Checks: party mode for up to 20 players

| node | requirement | verdict | evidence |
| --- | --- | --- | --- |
| baseline | `npm run verify -- --build` before any edit | pass | 299 pass; type checks, lint and build clean; smoke 8/8 (a85c873) |
| 1 | A party seats 20 and refuses the 21st; a duel still seats 2 | pass | `party.test.ts` "seat twenty…"; browser: the 21st player sees "This party is full", the room stays at 20 |
| 1 | Points race, one place to a round, 5 or 10 places | pass | `party.test.ts` "are a points race…", "party lengths", "count every place of a ten-place party as a round" (it counted one round before: "Round 4 of 1") |
| 1 | Reveal once everyone still here has locked; play on when someone leaves | pass | `party.test.ts`; browser: a guest who pressed Leave mid-round, the other two locked and the place revealed 0.8 s later |
| 1 | A leaver ranks last and cannot win; the final table is fixed | pass | `party.test.ts` "put a player who left below everyone…" (the leader leaving on the last reveal used to be crowned); browser: a guest leaving the results left the podium unchanged |
| 1 | A party always has a host who is here | pass | `party.test.ts`: hand-off on leave, the next arrival takes an empty lobby (it could never start before) |
| 1 | No late joiners; a seated player can come back | pass | `party.test.ts`; browser: late arrival sees "This party has already started"; a guest's reload returns to the room, still 3 seated |
| 1 | Same names are told apart | pass | `party.test.ts` "tell players with the same name apart" (Traveler, Traveler 2, Traveler 3; duels untouched) |
| 1 | A bot or pass-and-play duel is never a party | pass | `party.test.ts` (a stray `party` flag used to make a bot duel a 20-seat points race) |
| 2 | Standings: shared places on full ties, round ranks, who moved | pass | `party.test.ts` "share a place…", "show who moved up…" |
| 2 | No false arrows on place one or after a departure | pass | `party.test.ts` "show no moves on the first place, and none for a departure" (review: after a leader left, everyone showed an up arrow on every later place; the test fails on the old code) |
| 3 | Only the host starts, starts the clock, continues and calls a rematch (server) | pass | `party.test.ts` "party rooms on the server" |
| 3 | The server moves a party on by itself, and never sits on a title card | pass | `party.test.ts`: `advance` after 14 s; a host dropping during the title card no longer freezes the room (10 s) |
| 3 | A party everyone left is free again; seq keeps rising; a duel is not reused | pass | `party.test.ts` "give a room everyone has left to the next visitor", "leave a duel everyone has left as it was" (review: a stale duel tab coming back was seated, unseen, in a stranger's duel) |
| 3 | No pin traffic in a party on the server | pass | `party.test.ts` "carry no live pins" |
| 4 | Snapshots stay small with 20 players | pass | `party.test.ts`: whole < 128,000 chars, slim < 24,000 after ten places; the relay's limit is 256,000 |
| 4 | Guests keep every round record across slim snapshots | pass | `sync.test.ts` (merge keeps earlier records; a gap asks for a whole snapshot) |
| 5 | 20 players over P2P, star topology | pass | party.mjs 20 2: 20/20 seated in 20 s, both rounds live and revealed on all 20, no page errors |
| 5 | Signaling roster holds 20 peers and one host | pass | `signaling.test.ts` (roster 64; mail to the host only) |
| 6 | Match server accepts parties | pass | `typecheck:worker`; `transport.test.ts` (`party=1` on the URL) |
| 6 | Same match over the match server (local `wrangler dev`) | pass | party.mjs 4 5: five places, each moved on by the server's alarm, results on all, no page errors |
| 6 | Leave on the server frees the seat at once | pass | party2.mjs rematch over the server failed first (3 seated after Play again: the leaver was inside the 5 s grace); a `leave` message fixed it, now 2 seated and the second match live on 2/2; `transport.test.ts` (accepted, never replayed) |
| 6 | Late arrival and a leaver mid-round on the server | pass | party2.mjs late: "already started"; the place revealed 3.1 s after the guest left. The host leaving hands the room to a guest there, by design, so the P2P "host ended the party" card does not apply |
| 7 | Full match: podium, place, XP, Play again, second match | pass | party2.mjs rematch: results on all, guests see "Waiting for the host", Play again returns both to the room and a second match starts |
| 7 | Host ends the party (P2P) | pass | guests see a centred "Host ended the party." card with Leave party |
| 7 | First-time guest from a link picks a name | pass | party2.mjs invite: "You're invited" doorstep; the host sees the chosen name; smoke "party link asks a newcomer's name first" |
| 7 | Third visitor to a duel is turned away; the duel plays on | pass | party2.mjs duel3: "This duel is full"; the duel reaches its reveal |
| 7 | 320×568, 844×390, 390 reduced motion, 1280, both looks, axe | pass | party3.mjs: lobby, room, roll call, live, locked, splash, reveal, results; 0 issues in Classic and Mono after the fixes below |
| 7 | Fixed during the checks | pass | Start was below the fold at 320×568 (now a sticky bar); Enter did not skip the round splash; the reveal card scrolled but could not take focus; Mono round points were too dim on black; the HUD chip hid the clock at 320; "Play again" wrapped; long names on map pins and splash headlines ran out of their space |
| 8 | Party XP and medals; duel run untouched | pass | `career.test.ts` (16) |
| 8 | Players level with you are not "beaten" | pass | `career.test.ts`: two players level in last place of three earn no "Beat" line (review: each was paid for beating the other) |
| 8 | Share text gives a party place | pass | `share-card.test.ts` "gives a party player their place on the table" |
| review | Leave in the waiting room frees the seat for good (P2P and server) | pass | party2.mjs lobbyleave on both: 2 seated 1 s after Leave and still 2 five seconds later. Two bugs found on the way: the leaver's own hello sat it back down (a `leaving` guard now stops every announcement), and a guest leaving before its page had seen its own seat sent no goodbye at all (now any party page says it) |
| review | A visitor turned away is seated when the host calls the party back (server) | pass | party2.mjs onlooker over the server: "already started", then 3 seated after Play again and the second match live on 3/3 (the server now seats such a visitor on `hello`); same scenario on P2P passes |
| review | Guests are told the host ended the party in the waiting room and on the results (P2P) | pass | party2.mjs lobbyleave: "Host ended the party." with Leave party; party2.mjs resultsgone: the note and a "Party over" button |
| review | A held or double-tapped Enter cannot skip the host's reveal | pass | the splash marks every key it sees handled; the match screen ignores a repeated Enter on the reveal |
| review | A title card's 10 s clock ignores players dropping and coming back | pass | `party.test.ts` "never sit on a title card…" (five leave/join pairs during the card; fails on the old code) |
| review | Smaller fixes | pass | lobby shows the real party length (5 or 10, not 40/70/100); the countdown is read aloud once, not every second; the HUD chip's spoken label; the splash hint shows; on landscape phones the table replaces the podium so the player's own row is on screen; Mono's arrows on the black stage |
| review 2 | A host who ended the party cannot quietly resume it with Back (P2P) | pass | Leave clears the host's saved room and nothing re-saves it. The browser check then still failed one run in two: guests' hellos sent while the host was leaving waited at the relay and seated them in the host's next room. Guests now stop announcing once the host has gone, and a deliberate Leave asks the relay to drop the mail waiting for it (`signaling.test.ts`; a refresh keeps its mail). party2.mjs hostback passed three runs in a row: a fresh room (1 seated), both guests still see the party ended |
| review 2 | A socket that said goodbye is not counted as a live connection (server) | pass | a lingering goodbye socket no longer keeps a returning player's later drop from being noticed |
| review 2 | Screen readers hear the roll call, each round's result and the auto-advance | pass | the sentence goes into the live region just after it appears (a region created with its text is often not read); the visible parts stay hidden from them |
| review 2 | A guest who dropped and came back is waited for again (P2P) | pass | party2.mjs away: guest offline for about 40 s, marked gone on the host's board; back online, the next place waited for their guess and revealed when they locked |
| gates | `npm run verify -- --build` and smoke | pass | 337 pass, type checks, worker type check, lint, build clean; smoke 9/9 |
