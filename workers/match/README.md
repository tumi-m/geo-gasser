# ATLAS DUEL match server

One Cloudflare Durable Object per room. The object owns the deck, the clock and
the scores, so ranked play cannot be won by editing client state or reading the
wire. The client talks to it over a WebSocket; commands go in, `PublicSnapshot`
messages come out.

The worker reuses the same reducer as the browser (`src/lib/game/machine.ts`)
through `src/lib/multiplayer/room.ts`, so a server-scored duel and a solo match
can never disagree.

## Run it locally

```bash
npm run match:dev
# -> ws://127.0.0.1:8787/room/<CODE>
```

Then point the web app at it:

```bash
VITE_MATCH_SERVER_URL=http://127.0.0.1:8787 npm run dev
```

Without `VITE_MATCH_SERVER_URL` the app keeps using the peer-to-peer transport,
so private rooms work with no server at all.

## Deploy

```bash
npx wrangler login
npm run match:deploy
```

Set the deployed URL on Vercel as `VITE_MATCH_SERVER_URL` and redeploy the web
app. Either an `https://` or a `wss://` origin works. The DO SQLite migration is
declared in `wrangler.toml` (`v1`).

`ALLOWED_ORIGIN` defaults to `*`, which accepts any upgrade. Set it to the app's
origin — or a comma-separated list — to refuse rooms opened from another site.
It can only speak about browsers, which always send `Origin`; a request without
one is still accepted.

## Who a socket is

The browser keeps a random secret for the tab's session and sends it as `key`
on the upgrade. The room hashes it (SHA-256) into the player id that every
snapshot lists and the `welcome` returns as `selfId`. Ids are public, so an id
is not what proves identity: connecting with someone else's id, as `key` or as
anything else, gives a stranger's fresh id, never that player's seat. The same
key is the same player, which is how a refresh gets its seat back inside the
grace. A socket with no key (or one under 16 characters) is a stranger too.

Names and avatar ids from the upgrade are cleaned with the same
`sanitizeName` / `sanitizeAvatar` the peer-to-peer host applies.

## Protocol

Client → server (`src/lib/multiplayer/wire.ts`):

- `hello` — identity travels in the upgrade query string, so a hello seats
  nobody, with one exception: a visitor who was turned away (full, or
  already playing) and is still connected is seated by a hello once the
  room is back between matches (`waiting_for_players` or `rematch_pending`)
  and has a seat free, in a duel as in a party. It never opens a room or
  touches one in play
- `pin` / `lock` — own coordinates only
- `intro`, `continue`, `rematch`, `start`, `ping` (in a party, only the host's
  `intro`, `continue`, `rematch` and `start` count)
- `leave` — the player pressed Leave: the seat goes at once instead of after
  the reconnect grace, and closing that socket schedules nothing more. Sent
  once, never replayed from the outbox

`pin`, `lock`, `intro` and `continue` carry an optional `questionIndex`. The
room drops a command whose index is not the question it is on, so a packet the
round outran — delayed on a slow link, or replayed from the client's outbox
after a reconnect — cannot land on the round that followed. A client that omits
the field is taken at its word.

Server → client:

- `welcome` — assigned `selfId` + first `PublicSnapshot`
- `snapshot` — after every state change
- `pong`, `error`

Snapshots never carry the deck, the seed, environment ids, the truth
coordinate, source URLs or titles until the reveal. The only scene data is the
plate on screen (`SceneInfo`).

## Room lifecycle

1. First socket bootstraps the duel with the creator's settings and becomes host.
2. The second socket auto-starts the match.
3. Locks are scored from server receipt time; all-locked reveals immediately.
4. A DO alarm force-reveals the round at `roundStartedAtMs + durationSec`.
5. A disconnect dispatches `PLAYER_LEAVE`; the survivor wins a live match.
6. `rematch` re-deals and auto-starts when both players are still connected.

## Party rooms

A socket that connects with `party=1` in its query string, to a room nobody
has opened yet, opens a party instead of a duel: up to 20 players, a points
race, a leaderboard after every place, 5 places (Escape) or 10 (any longer
setting). The room id is the party code with a `PARTY` prefix (for example
`/room/PARTYK7Q2XM`), so a party and a duel never share a code.

- **Seats:** up to 20. A visitor to a full party, or one arriving after the
  first place is on screen, gets the room's snapshot but no seat. The client
  reads that as "full" or "already started" and says so.
- **The host** is the first socket. Only the host's `start`, `intro`,
  `continue` and `rematch` count. If the host leaves, the first player still
  connected takes over. If nobody is connected, the next player to join
  does.
- **No live pins:** `pin` is ignored in a party. The guess arrives with the
  `lock`.
- **The clock moves the room on.** The alarm also fires 14 s after each
  reveal (`PARTY_ADVANCE_SEC`): the next place, or the results. It also
  starts a title card's clock 10 s after the card went up
  (`PARTY_INTRO_MAX_SEC`), in case the host dropped during it. Players
  dropping or reconnecting during the card do not restart that count. The
  host's own Continue or intro can come sooner.
- **Leaving:** a player who leaves mid-match keeps their row, marked as left,
  and the place reveals as soon as everyone still here has locked. They rank
  below everyone still playing and cannot win. The final table is fixed when
  the match ends (each seat gets an `out` flag), so someone leaving the
  results screen does not reorder it. Pressing Leave sends `leave`, so the
  room does not wait out the 5 s grace a dropped connection gets: Play
  again right after a guest leaves seats only the players still there.
- **An abandoned party is reused.** Once everyone has left a party that had
  started, the next new visitor opens a fresh party under the same code.
  `seq` keeps rising, so a client holding the old room never takes the new
  one for stale news. A duel is not reused: its clients only follow the host
  they started with, so a stale tab coming back would be seated, unseen, in
  a stranger's match.

Party rooms need the worker from this release. An older deployed worker
ignores `party=1` and would run the room as a two-seat duel.
