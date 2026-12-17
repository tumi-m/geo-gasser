import {
  DEFAULT_ATLAS,
  filterByAtlas,
  nationOf,
  sanitizeAtlas,
  type AtlasSpec,
} from "./atlas.ts";
import { COSMOS_LOCATIONS, COSMOS_QUESTIONS } from "./cosmos.ts";
import { environmentForLocation, ROUND4_ENVIRONMENTS } from "./environments.ts";
import { getLocation, playableLocations, ROUND4_LOCATIONS } from "./locations.ts";
import { mulberry32, shuffle } from "./rng.ts";
import { HEALTH_DECK, STREAK_DECK_MAX } from "./rules.ts";
import { MATCH_LENGTH, type MatchLengthId } from "./timer.ts";
import type { EarthCountry, GeoLocation } from "./types.ts";

export const QUESTIONS_PER_ROUND = 10;
export const TOTAL_ROUNDS = 4;
export const PHOTO_ROUNDS = 3;
export const PHOTO_QUESTIONS = PHOTO_ROUNDS * QUESTIONS_PER_ROUND;
export const ROUND4_QUESTIONS = 10;
export const TOTAL_QUESTIONS = PHOTO_QUESTIONS + ROUND4_QUESTIONS;
/** @deprecated use PHOTO_ROUNDS — kept so older imports keep compiling */
export const REAL_ROUNDS = PHOTO_ROUNDS;

/**
 * OpenCode / GPT-6 Astra own the 3D round.
 * Keep `round4-scene.tsx`, `environments.ts`, `ROUND4_LOCATIONS`, and
 * `/generated/round4-*.jpg`. Flip this when their renderer is ready to mount.
 * Do not delete those files.
 */
export const ROUND4_3D_LIVE = false;

/** Photo-round country mix for the SA × NL atlas. Round 4 appends reconstructions. */
export const MATCH_QUOTA: Record<MatchLengthId, Record<EarthCountry, number>> = {
  escape: { ZA: 2, NL: 2, WORLD: 1 },
  quick: { ZA: 5, NL: 5, WORLD: 0 },
  standard: { ZA: 15, NL: 15, WORLD: 0 },
  // Voyage and Odyssey give one and two rounds to the cosmos.
  extended: { ZA: 20, NL: 20, WORLD: 10 },
  full: { ZA: 28, NL: 28, WORLD: 14 },
};

export const MIX_QUOTA: Record<MatchLengthId, Record<EarthCountry, number>> = {
  escape: { ZA: 2, NL: 2, WORLD: 1 },
  quick: { ZA: 4, NL: 3, WORLD: 3 },
  standard: { ZA: 10, NL: 10, WORLD: 10 },
  extended: { ZA: 17, NL: 17, WORLD: 16 },
  full: { ZA: 23, NL: 23, WORLD: 24 },
};

export interface MatchPlan {
  seed: number;
  locationIds: string[];
  envIds: string[];
  matchLength: MatchLengthId;
  atlas: AtlasSpec;
  photoRounds: number;
  photoQuestions: number;
  totalRounds: number;
  totalQuestions: number;
}

export function roundOf(questionIndex: number): number {
  return Math.floor(questionIndex / QUESTIONS_PER_ROUND);
}

export function questionInRound(questionIndex: number): number {
  return questionIndex % QUESTIONS_PER_ROUND;
}

export function isRound4Question(questionIndex: number, photoQuestions = PHOTO_QUESTIONS): boolean {
  return questionIndex >= photoQuestions;
}

/**
 * Shuffle while round-robining cities (or regions) so one famous city cannot
 * dominate a round. Deterministic for a given rand.
 */
function spread(list: GeoLocation[], rand: () => number): GeoLocation[] {
  const buckets = new Map<string, GeoLocation[]>();
  for (const loc of list) {
    const key = (loc.city ?? loc.region ?? loc.title).trim().toLowerCase() || loc.id;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(loc);
    else buckets.set(key, [loc]);
  }
  const groups = shuffle([...buckets.values()], rand).map((group) => shuffle([...group], rand));
  const out: GeoLocation[] = [];
  for (let added = true; added; ) {
    added = false;
    for (const group of groups) {
      const next = group.shift();
      if (next) {
        out.push(next);
        added = true;
      }
    }
  }
  return out;
}

/** How recently each site was seen: 0 is the latest. Unseen sites are absent. */
type Recency = ReadonlyMap<string, number>;

/**
 * Unseen sites first (shuffled and spread across cities), then the ones seen
 * longest ago. Nothing repeats while an unseen site is left, and when the pool
 * is used up it cycles round from the oldest.
 */
function byFreshness(list: GeoLocation[], rand: () => number, recency: Recency): GeoLocation[] {
  const unseen = spread(
    list.filter((l) => !recency.has(l.id)),
    rand,
  );
  const seen = list
    .filter((l) => recency.has(l.id))
    .sort((a, b) => recency.get(b.id)! - recency.get(a.id)!);
  return [...unseen, ...seen];
}

/**
 * Deal `want` sites, keeping the country quota where the unseen pool allows.
 * Freshness beats balance: an unseen site from another country is dealt before
 * a repeat that would keep the quota exact.
 */
function dealQuota(
  pool: GeoLocation[],
  quota: Record<EarthCountry, number>,
  rand: () => number,
  want: number,
  recency: Recency,
): GeoLocation[] {
  const fresh = (l: GeoLocation) => !recency.has(l.id);
  const countries: EarthCountry[] = ["ZA", "NL", "WORLD"];
  const lists = new Map(
    countries.map((c) => [
      c,
      byFreshness(
        pool.filter((l) => l.country === c),
        rand,
        recency,
      ),
    ]),
  );
  const picked: GeoLocation[] = [];
  const used = new Set<string>();
  const add = (l: GeoLocation) => {
    picked.push(l);
    used.add(l.id);
  };
  const count = (c: EarthCountry) => picked.filter((l) => l.country === c).length;
  const fill = (ok: (l: GeoLocation) => boolean, byQuota: boolean) => {
    if (byQuota) {
      for (const c of countries)
        for (const l of lists.get(c)!) {
          if (picked.length >= want || count(c) >= quota[c]) break;
          if (!used.has(l.id) && ok(l)) add(l);
        }
    } else {
      for (const l of byFreshness(
        pool.filter((x) => !used.has(x.id)),
        rand,
        recency,
      )) {
        if (picked.length >= want) break;
        if (ok(l)) add(l);
      }
    }
  };
  fill(fresh, true); // unseen, in the usual country mix
  fill(fresh, false); // any unseen, before anything repeats
  fill(() => true, true); // oldest repeats, back in the mix
  fill(() => true, false);
  return shuffle(picked, rand).slice(0, want);
}

/** Split `n` questions in the proportions of a country quota (largest remainder). */
function scaleQuota(q: Record<EarthCountry, number>, n: number): Record<EarthCountry, number> {
  const keys = Object.keys(q) as EarthCountry[];
  const total = keys.reduce((sum, k) => sum + q[k], 0) || 1;
  const exact = keys.map((k) => ({ k, v: (q[k] / total) * n }));
  const out = Object.fromEntries(exact.map(({ k, v }) => [k, Math.floor(v)])) as Record<EarthCountry, number>;
  let left = n - keys.reduce((sum, k) => sum + out[k], 0);
  for (const { k } of [...exact].sort((a, b) => (b.v % 1) - (a.v % 1))) {
    if (left <= 0) break;
    out[k] += 1;
    left -= 1;
  }
  return out;
}

/**
 * Slot the cosmos questions into the photo run as whole rounds: one block
 * goes after the photos (just before the reconstructions); with two, the first
 * lands halfway through, on a round boundary.
 */
function withCosmos(photoIds: string[], cosmosIds: string[]): string[] {
  if (!cosmosIds.length) return photoIds;
  const blocks: string[][] = [];
  for (let i = 0; i < cosmosIds.length; i += QUESTIONS_PER_ROUND)
    blocks.push(cosmosIds.slice(i, i + QUESTIONS_PER_ROUND));
  const out: string[] = [];
  let from = 0;
  blocks.forEach((block, k) => {
    const last = k === blocks.length - 1;
    const share = Math.floor((photoIds.length * (k + 1)) / blocks.length / QUESTIONS_PER_ROUND) * QUESTIONS_PER_ROUND;
    // The last block goes after the last whole round of photos, so a map
    // too small to fill every round still gets cosmos rounds, not halves.
    const at = last
      ? Math.max(from, Math.floor(photoIds.length / QUESTIONS_PER_ROUND) * QUESTIONS_PER_ROUND)
      : Math.max(from, share);
    out.push(...photoIds.slice(from, at), ...block);
    from = at;
  });
  // Photos past the last whole round follow the cosmos.
  out.push(...photoIds.slice(from));
  return out;
}

/** True when this dealt id is a cosmos-round target. */
export function isCosmosQuestion(plan: Pick<MatchPlan, "locationIds">, questionIndex: number): boolean {
  return plan.locationIds[questionIndex]?.startsWith("cos_") ?? false;
}

/** Unique places a match on this map can deal. */
export function atlasPoolSize(spec: AtlasSpec, streetView = false): number {
  const photos = filterByAtlas(playableLocations(streetView), spec).length;
  return photos + (ROUND4_3D_LIVE ? filterByAtlas(ROUND4_LOCATIONS, spec).length : 0);
}

/** What a map holds: the places a match can deal and the countries they are in. */
export function atlasFacts(spec: AtlasSpec, streetView = false): { places: number; countries: number } {
  const pool = [
    ...filterByAtlas(playableLocations(streetView), spec),
    ...(ROUND4_3D_LIVE ? filterByAtlas(ROUND4_LOCATIONS, spec) : []),
  ];
  const countries = new Set(pool.filter((l) => l.country !== "SPACE").map(nationOf)).size;
  return { places: atlasPoolSize(spec, streetView), countries };
}

/** The line under a map card: "114 places · 2 countries". */
export function atlasFactsLine({ places, countries }: { places: number; countries: number }): string {
  const say = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
  return `${say(places, "place", "places")} · ${say(countries, "country", "countries")}`;
}

/**
 * What a planned match plays, against the size of its map: Earth places,
 * cosmos targets (not places on the map), and how many places the map holds.
 */
export function planCounts(plan: MatchPlan, streetView = false) {
  const space = plan.locationIds.filter((id) => getLocation(id)?.country === "SPACE").length;
  return {
    earth: plan.locationIds.length - space,
    space,
    pool: atlasPoolSize(plan.atlas, streetView),
  };
}

/** Cities with at least one place a match can deal, in the given nations. */
export function playableCities(nations: string[], streetView = false): string[] {
  const set = new Set(nations);
  const cities = playableLocations(streetView)
    .filter((l) => set.has(nationOf(l)) && l.city)
    .map((l) => l.city!);
  return [...new Set(cities)].sort((a, b) => a.localeCompare(b));
}

/**
 * Deal a match from the selected atlas.
 * SA × NL keeps a balanced 15/15, and the final round is real places too
 * (5/5) while the 3D reconstruction renderer is parked.
 * Other atlases filter the playable pool and shrink the match if the map is smaller.
 *
 * `avoidLocationIds` is every site this player has been shown, newest first.
 * Unseen sites are always dealt first; only when none are left does a site
 * repeat, starting with the one seen longest ago.
 */
export function planMatch(
  seed: number,
  matchLength: MatchLengthId = "standard",
  atlas: AtlasSpec = DEFAULT_ATLAS,
  avoidLocationIds: readonly string[] = [],
  options: { streetView?: boolean } = {},
): MatchPlan {
  const spec = sanitizeAtlas(atlas);
  // An empty atlas filter must not deal a blank match; a filter that simply
  // excludes every round-4 site is fine and stays respected.
  const pickPool = (list: GeoLocation[], spec2: AtlasSpec) => {
    const filtered = filterByAtlas(list, spec2);
    return filtered.length ? filtered : list;
  };
  const cfg = MATCH_LENGTH[matchLength];
  const rand = mulberry32(seed);
  // Most recent first → rank 0. Every dealing path below orders by this.
  const recency: Recency = new Map(avoidLocationIds.map((id, i) => [id, i] as const));
  const fresh = (l: GeoLocation) => !recency.has(l.id);
  // Reconstruction plates belong only to a live 3D final round; every other
  // question is a real place. Places that need Street View (no usable photo)
  // join the pool only when Street View is configured.
  const base = playableLocations(options.streetView);
  if (matchLength === "escape") {
    const pool = pickPool(base, spec);
    let picked: GeoLocation[];
    if (spec.preset === "sa-nl" && !spec.cities?.length) {
      picked = dealQuota(pool, { ZA: 2, NL: 2, WORLD: 0 }, rand, 4, recency);
      const world = base.filter((l) => l.country === "WORLD");
      const finale = byFreshness(world, rand, recency)[0];
      if (finale) picked.push(finale);
    } else {
      const remaining = byFreshness(pool, rand, recency);
      picked = [];
      while (picked.length < 5 && remaining.length) {
        // A new city where possible, but never by reaching past an unseen site.
        const tier = fresh(remaining[0]);
        const diverse = remaining.findIndex(
          (l) =>
            fresh(l) === tier &&
            !picked.some(
              (p) => (p.nation ?? p.country) === (l.nation ?? l.country) && p.city === l.city,
            ),
        );
        picked.push(remaining.splice(diverse < 0 ? 0 : diverse, 1)[0]);
      }
    }
    return {
      seed,
      matchLength,
      atlas: spec,
      locationIds: picked.map((l) => l.id),
      envIds: [],
      photoQuestions: picked.length,
      totalQuestions: picked.length,
      photoRounds: picked.length,
      totalRounds: picked.length,
    };
  }
  const photoPoolAll = base;
  const r4All = ROUND4_3D_LIVE ? ROUND4_LOCATIONS : [];
  let photoPool = filterByAtlas(photoPoolAll, spec);
  let r4Pool = filterByAtlas(r4All, spec);
  if (photoPool.length + r4Pool.length === 0) {
    photoPool = photoPoolAll;
    r4Pool = r4All;
  }
  // The cosmos ignores the atlas: it is the same universe from every map.
  const cosmosWant = COSMOS_QUESTIONS[matchLength];
  const photoCap = cfg.photoQuestions - cosmosWant;

  const quota =
    spec.preset === "sa-nl" ? MATCH_QUOTA[matchLength] : spec.preset === "mix" ? MIX_QUOTA[matchLength] : null;
  const deal = (pool: GeoLocation[], want: number, q: Record<EarthCountry, number> | null) =>
    q ? dealQuota(pool, q, rand, want, recency) : byFreshness(pool, rand, recency).slice(0, want);
  const wantPhotos = Math.min(photoCap, photoPool.length);
  const photos = deal(photoPool, wantPhotos, quota);
  // While the 3D renderer is parked, the final round is real places too, in
  // the same country mix as the rest of the match.
  const finalWant = ROUND4_3D_LIVE ? 0 : cfg.totalQuestions - cfg.photoQuestions;
  const dealt = new Set(photos.map((l) => l.id));
  const rest = photoPool.filter((l) => !dealt.has(l.id));
  const finalPhotos = finalWant
    ? deal(rest, Math.min(finalWant, rest.length), quota && scaleQuota(quota, finalWant))
    : [];

  // A small map never turns into a space match: the cosmos gets at most as
  // many whole rounds as the map fills.
  const cosmosTake = Math.min(
    cosmosWant,
    Math.floor(photos.length / QUESTIONS_PER_ROUND) * QUESTIONS_PER_ROUND,
  );
  const cosmos = cosmosTake ? byFreshness(COSMOS_LOCATIONS, rand, recency).slice(0, cosmosTake) : [];
  const available = photoPool.length + r4Pool.length + cosmos.length;
  const target = Math.max(1, Math.min(cfg.totalQuestions, available || 1));
  const r4Take = Math.min(
    r4Pool.length,
    Math.max(0, target - Math.min(photos.length, photoCap) - cosmos.length),
  );
  const photoTake = Math.min(photos.length, target - r4Take - cosmos.length);
  const photoIds = withCosmos(
    (photos.length === photoTake ? photos : photos.slice(0, photoTake)).map((l) => l.id),
    cosmos.map((l) => l.id),
  );
  const reconstructions = byFreshness(r4Pool, rand, recency).slice(0, r4Take);
  const locationIds = [...photoIds, ...finalPhotos.map((l) => l.id), ...reconstructions.map((l) => l.id)];
  const envIds = reconstructions.map(
    (l, i) => environmentForLocation(l.id)?.id ?? ROUND4_ENVIRONMENTS[i % ROUND4_ENVIRONMENTS.length].id,
  );

  const totalQuestions = locationIds.length;
  const photoQuestions = photoIds.length + finalPhotos.length;
  const totalRounds = Math.max(1, Math.ceil(totalQuestions / QUESTIONS_PER_ROUND));
  const photoRounds = Math.max(0, Math.ceil(photoQuestions / QUESTIONS_PER_ROUND));

  return {
    seed,
    matchLength,
    atlas: spec,
    photoRounds,
    photoQuestions,
    totalRounds,
    totalQuestions,
    locationIds,
    envIds,
  };
}

/** A plan whose every place is its own round (Escape, health duels, streaks). */
function placeByPlacePlan(seed: number, matchLength: MatchLengthId, atlas: AtlasSpec, picked: GeoLocation[]): MatchPlan {
  return {
    seed,
    matchLength,
    atlas,
    locationIds: picked.map((l) => l.id),
    envIds: [],
    photoQuestions: picked.length,
    totalQuestions: picked.length,
    photoRounds: picked.length,
    totalRounds: picked.length,
  };
}

/**
 * A health duel's deck: up to HEALTH_DECK places from the map, unseen first,
 * one place per round. The SA × NL map deals the two countries evenly. Most
 * duels end long before the deck does.
 */
export function planHealthDuel(
  seed: number,
  matchLength: MatchLengthId,
  atlas: AtlasSpec = DEFAULT_ATLAS,
  avoidLocationIds: readonly string[] = [],
  options: { streetView?: boolean } = {},
): MatchPlan {
  const spec = sanitizeAtlas(atlas);
  const rand = mulberry32(seed);
  const recency: Recency = new Map(avoidLocationIds.map((id, i) => [id, i] as const));
  const base = playableLocations(options.streetView);
  const filtered = filterByAtlas(base, spec);
  const pool = filtered.length ? filtered : base;
  const want = Math.min(HEALTH_DECK, pool.length);
  const picked =
    spec.preset === "sa-nl" && !spec.cities?.length
      ? dealQuota(pool, { ZA: want / 2, NL: want / 2, WORLD: 0 }, rand, want, recency)
      : byFreshness(pool, rand, recency).slice(0, want);
  return placeByPlacePlan(seed, matchLength, spec, picked);
}

/**
 * A Country Streak's deck: every place on Earth the game can show, dealt a
 * country at a time. Each lap visits every country once, in a new order,
 * unseen places first, so the two home countries cannot crowd out the rest
 * and no country comes up twice in a row unless it is the only one left.
 */
export function planStreak(
  seed: number,
  matchLength: MatchLengthId,
  avoidLocationIds: readonly string[] = [],
  options: { streetView?: boolean } = {},
): MatchPlan {
  const rand = mulberry32(seed);
  const recency: Recency = new Map(avoidLocationIds.map((id, i) => [id, i] as const));
  const places = playableLocations(options.streetView).filter((l) => l.country !== "SPACE");
  const byNation = new Map<string, GeoLocation[]>();
  for (const l of places) {
    const n = nationOf(l);
    byNation.set(n, [...(byNation.get(n) ?? []), l]);
  }
  const queues = new Map([...byNation].map(([n, list]) => [n, byFreshness(list, rand, recency)]));
  const picked: GeoLocation[] = [];
  let last = "";
  while (picked.length < STREAK_DECK_MAX) {
    const nations = shuffle(
      [...queues.keys()].filter((n) => queues.get(n)!.length),
      rand,
    );
    if (!nations.length) break;
    // A new lap never opens with the country that closed the last one.
    if (nations.length > 1 && nations[0] === last) nations.push(nations.shift()!);
    for (const n of nations) {
      if (picked.length >= STREAK_DECK_MAX) break;
      picked.push(queues.get(n)!.shift()!);
      last = n;
    }
  }
  // The whole world map: a streak's map is the planet, whatever map is picked.
  return placeByPlacePlan(seed, matchLength, sanitizeAtlas({ preset: "mix" }), picked);
}

export function currentLocationId(plan: Pick<MatchPlan, "locationIds">, questionIndex: number): string {
  return plan.locationIds[questionIndex] ?? plan.locationIds[0];
}

export function currentEnvId(
  plan: Pick<MatchPlan, "envIds" | "photoQuestions">,
  questionIndex: number,
): string | undefined {
  if (!isRound4Question(questionIndex, plan.photoQuestions)) return undefined;
  return plan.envIds[questionIndex - plan.photoQuestions];
}

