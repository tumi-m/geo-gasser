# Graph: party mode for up to 20 players

## Goal

One online room for 2 to 20 players. The host shares a code or link,
starts when everyone is in, and the room plays the same places for all. A
leaderboard follows every place; the highest total wins. It must work on
both transports (the default peer-to-peer one and the optional match
server), in both looks, on phones and desktops, with the keyboard and with
reduced motion. Ordinary duels, bot duels, pass-and-play and solo must not
change.

## Rules chosen (rules.ts)

- 2 to 20 seats (`PARTY_MIN_PLAYERS`, `PARTY_MAX_PLAYERS`); the host starts.
- Points race only: a health rule asked for by the creator is dropped.
- 5 places (Escape) or 10 (any longer setting, `partyLength`). Twenty
  players' guesses for forty places would not fit the relay's catch-up mail.
- Every place is its own round, with a title card and a table after it.
- A place reveals when everyone still connected has locked, or at the clock.
- The room moves on by itself 14 s after a reveal (`PARTY_ADVANCE_SEC`); a
  title card nobody ends starts its clock after 10 s (`PARTY_INTRO_MAX_SEC`,
  match server).
- No late joiners; a seated player can come back (refresh). Same names get
  a number ("Traveler 2").
- A player who leaves keeps their row, ranks below everyone still playing,
  and cannot win. The final table is fixed when the match ends.
- Peer-to-peer: guests connect to the host only (star). The party ends if
  the host leaves; guests are told so. The match server hands the host role
  on instead.
- XP: 12 per player beaten; a win is +60 instead of a duel's +100. Medals:
  "Life of the party" (win a party of 4+), "Full house" (finish a party of
  10+). Parties leave the duel win run alone.

## Nodes

| node | reads | writes | check | kind |
| --- | --- | --- | --- | --- |
| 1 Engine | machine.ts, rules.ts, types.ts, scoring.ts | party flag, seat limit, host hand-off, leavers, frozen table, names, plans counting every place | `party.test.ts` | code |
| 2 Standings | scoring.ts | `party.ts`: ranks (shared on full ties, leavers last), round ranks, who moved | `party.test.ts` | code |
| 3 Room rules | room.ts | host-only commands, `advance` (reveal and stuck title card), abandoned rooms, no party pins | `party.test.ts`, `room.test.ts` | code |
| 4 Wire | protocol.ts, sync.ts | 20-player cap, slim snapshots, `beat`, `bye` | `sync.test.ts`, `party.test.ts` | code |
| 5 P2P | p2p.ts, signaling.server.ts | star topology, roster 64 | `signaling.test.ts`, 20-browser party | code |
| 6 Match server | workers/match | `party=1`, alarm for `advance` | `typecheck:worker`, `transport.test.ts` | code |
| 7 Screens | match-app.tsx, party-*.tsx, final-results, reveal, guess-map, home, tutorial | lobby, waiting room, refusals, roll call, HUD chip, splash, reveal board and pins, podium, career | browser, both looks, 320/390/844×390/1280, axe, keyboard, reduced motion | judgment |
| 8 Career | career.ts, share-card.ts | party XP, medals, share line | `career.test.ts`, `share-card.test.ts` | code |
| 9 Docs | release note, AGENTS.md, worker README | | read-through | judgment |

## Edges

1 → 2 → 7; 1 → 3 → 6; 4 → 5 → 7; 1 → 8 → 7; everything → 9.

## Return paths

- A failing gate goes back to the node that owns the file.
- A layout problem seen in a screenshot goes back to node 7 and is checked
  again at the same size in both looks.
