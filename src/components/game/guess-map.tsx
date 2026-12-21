import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronUp, Globe, LocateFixed, Lock, Map as MapIcon, MapPin, Maximize2, Minimize2, Search, Timer, X } from "lucide-react";
import type { LatLng } from "@/lib/game";
import {
  atlasFocus,
  atlasIncludes,
  clockShare,
  formatClock,
  formatDistance,
  geodesicPoints,
  haversineKm,
  type AtlasSpec,
} from "@/lib/game";
import { PlayerAvatar } from "./player-avatar";
import type { Place } from "@/lib/map/places";
import { cn } from "@/lib/utils";
import worldJson from "@/data/world.json";
import detailJson from "@/data/detail.json";
import { describePoint, type RegionCollection } from "@/lib/map/lookup";
import { distanceLabelSpot, type Rect } from "@/lib/map/label-spot";
import {
  cityLabels,
  detailCountryLayer,
  graticuleLayer,
  MAP_PALETTES,
  NL_BOUNDS,
  provinceLayer,
  regionLabels,
  textMarker,
  toLatLngs,
  worldLayer,
  WORLD_BOUNDS,
  ZA_BOUNDS,
  ZoomGate,
} from "@/lib/map/layers";
import "leaflet/dist/leaflet.css";
import { useTheme } from "@/lib/theme";

/**
 * Leaflet + bundled Natural Earth. SVG paint, no WebGL, no tiles, no keys:
 *  - 110m world for context, 50m ZA/NL + neighbours, 10m provinces
 *  - zoom-gated labels (countries → provinces → towns) so phones stay legible
 *  - tap drops a pin instantly (double-click zoom is off; pinch/wheel/buttons zoom)
 *  - pin readout tells you what you are standing on
 *  - reveal draws the geodesic, labels the distance, pulses TRUE, flies the camera
 */

const WORLD = worldJson as unknown as RegionCollection;
const DETAIL = detailJson as unknown as { countries: RegionCollection; provinces: RegionCollection };
const DETAIL_CODES = new Set(DETAIL.countries.features.map((f) => f.properties.c));

type PinKind = "you" | "truth" | "opp";
/** A standing pin with a tip, or the small dot (the answer, unnamed party pins). */
type PinShape = "pin" | "dot";
type MapStatus = "loading" | "ready";
type Region = "ZA" | "NL" | "world";

/**
 * Reload the page once for a map whose files keep failing to arrive while
 * the site itself answers: a browser that keeps a failed script failed, or
 * files a new release has replaced. Never without the site in reach (that
 * reload would show the browser's own error page instead of the game), and
 * at most once in ten minutes, so the map otherwise keeps trying quietly.
 */
async function reloadForMap(): Promise<boolean> {
  try {
    const key = "atlas-map-reload";
    const last = Number(sessionStorage.getItem(key) || 0);
    if (Date.now() - last < 10 * 60_000) return false;
    const site = await fetch("/", { method: "HEAD", cache: "no-store" });
    if (!site.ok) return false;
    sessionStorage.setItem(key, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

/** How each region is framed: the same box and zoom cap for a fly and a re-fit. */
const REGION_FIT: Record<Region, { bounds: [[number, number], [number, number]]; maxZoom: number }> = {
  ZA: { bounds: ZA_BOUNDS, maxZoom: 5.5 },
  NL: { bounds: NL_BOUNDS, maxZoom: 7.5 },
  world: { bounds: WORLD_BOUNDS, maxZoom: 2.2 },
};

// The pin's drawing: a round head over a tip. The icon box is 40 x 48 and
// its anchor (the guessed point) is 2px above the bottom, where the tip and
// its shadow meet. classic.css places the svg so the tip lands on it.
const PIN_ICON = { size: [40, 48] as [number, number], anchor: [20, 46] as [number, number] };
const PIN_SVG =
  '<svg class="atlas-pin-shape" viewBox="0 0 28 36" aria-hidden="true">' +
  '<path class="atlas-pin-body" d="M14 35C14 35 3 22.6 3 13a11 11 0 0 1 22 0c0 9.6-11 22-11 22Z"/>' +
  '<circle class="atlas-pin-eye" cx="14" cy="13" r="4.5"/>' +
  '<rect class="atlas-pin-eye-square" x="10" y="9" width="8" height="8"/>' +
  "</svg>";

function buzz(pattern: number | number[]) {
  if (typeof navigator !== "undefined" && "vibrate" in navigator) {
    try {
      navigator.vibrate(pattern);
    } catch {
      /* not supported */
    }
  }
}

function makePin(kind: PinKind, shape: PinShape, label?: string) {
  const el = document.createElement("div");
  el.className = `atlas-pin atlas-pin-kind-${kind}${shape === "pin" ? " is-shaped" : ""}`;
  el.dataset.shape = shape;
  if (kind === "truth") {
    const ring = document.createElement("span");
    ring.className = "atlas-pin-ring";
    el.appendChild(ring);
  }
  if (shape === "pin") {
    // The shadow stays on the ground when the pin lifts.
    const shadow = document.createElement("span");
    shadow.className = "atlas-pin-shadow";
    el.appendChild(shadow);
    el.insertAdjacentHTML("beforeend", PIN_SVG);
    if (kind === "you") {
      // While dragging: the name of the place under the tip.
      const live = document.createElement("span");
      live.className = "atlas-pin-live";
      el.appendChild(live);
    }
  } else {
    const dot = document.createElement("span");
    dot.className = `atlas-pin-dot atlas-pin-${kind}`;
    el.appendChild(dot);
  }
  if (label) {
    const tag = document.createElement("span");
    tag.className = "atlas-pin-label";
    tag.textContent = label;
    el.appendChild(tag);
  }
  return el;
}

/** Two rings burst from your pin the moment you lock it in. */
function shockwave(marker: import("leaflet").Marker | undefined) {
  const host = marker?.getElement()?.querySelector(".atlas-pin");
  if (!host || document.documentElement.classList.contains("reduce-motion")) return;
  for (const delay of [0, 140]) {
    const ring = document.createElement("span");
    ring.className = "atlas-pin-shock";
    ring.style.animationDelay = `${delay}ms`;
    ring.addEventListener("animationend", () => ring.remove());
    host.appendChild(ring);
  }
}

/** A ring that spreads from your pin each time it lands somewhere new. */
function ripple(marker: import("leaflet").Marker | undefined) {
  const host = marker?.getElement()?.querySelector(".atlas-pin");
  if (!host || document.documentElement.classList.contains("reduce-motion")) return;
  const ring = document.createElement("span");
  ring.className = "atlas-pin-ripple";
  ring.addEventListener("animationend", () => ring.remove());
  host.appendChild(ring);
}

/** Instant map moves made by code (counted in `depth`), not by the player. */
function quietly(depth: { current: number }, move: () => void) {
  depth.current += 1;
  try {
    move();
  } finally {
    depth.current -= 1;
  }
}

/** How far the map may be dragged: the world once, pole to pole. */
const MAX_BOUNDS: [[number, number], [number, number]] = [
  [-85, -180],
  [85, 180],
];

/**
 * Instant moves by code, with Leaflet's edge check held back until they are
 * done and then applied at once. Left to itself, the check eases the map
 * back inside its bounds after every move; during the dock's resize that
 * ease ran on after each re-fit and slid the map off what it had framed.
 */
function settleView(map: import("leaflet").Map, depth: { current: number }, move: () => void) {
  quietly(depth, () => {
    map.setMaxBounds(null as unknown as import("leaflet").LatLngBoundsExpression);
    try {
      move();
      map.panInsideBounds(MAX_BOUNDS, { animate: false });
    } finally {
      map.setMaxBounds(MAX_BOUNDS);
    }
  });
}

/** Padding that keeps framed content clear of the toolbar / bottom bar. */
function framePad(reveal: boolean): { paddingTopLeft: [number, number]; paddingBottomRight: [number, number] } {
  // The tool strip and lock bar sit outside the map; the reveal overlays
  // only its expand button.
  const top = reveal ? 64 : 16;
  const bottom = reveal ? 36 : 16;
  // At the reveal pin labels ("Answer", names) sit to the right of their
  // pins; leave room so a pin in the corner keeps its label on screen.
  const right = reveal ? 72 : 20;
  // Desktop keeps the 32vh corner sheet; that whole map is short.
  if (typeof window !== "undefined" && !window.matchMedia("(max-width: 640px)").matches) {
    return {
      paddingTopLeft: [12, Math.min(top, 84)],
      paddingBottomRight: [Math.max(12, right), Math.min(bottom, 48)],
    };
  }
  return { paddingTopLeft: [20, top], paddingBottomRight: [right, bottom] };
}

export function GuessMap({
  guess,
  onGuess,
  disabled,
  expanded,
  onToggleExpand,
  truth,
  opponent,
  reveal,
  reducedMotion,
  onLock,
  canLock,
  urgent,
  atlas,
  selfName,
  others,
  clock,
  countdown,
  lockedNote,
  peek = false,
  onShowMap,
}: {
  /**
   * Explore view: the photo is the screen and the dock shrinks to its action
   * bar (a Map button, the readout, Lock guess) in thumb reach. The map stays
   * mounted, hidden, so the pin and the view are there on the way back.
   */
  peek?: boolean;
  onShowMap?: () => void;
  /**
   * The round's clock, drawn on the dock as a fuse (always) and a seconds
   * chip (where the HUD clock is far away or covered). The HUD's timer stays
   * the one screen readers hear.
   */
  clock?: { remaining: number; duration: number; running: boolean; locked: boolean };
  /** The last five seconds; counted over the map while it is expanded. */
  countdown?: number;
  /**
   * Locked in (or sending the lock), waiting on others: what the round waits
   * for, said in the action bar, which keeps its size.
   */
  lockedNote?: { text: string; left?: string; avatarId?: string; sending?: boolean };
  /**
   * Party reveals: every other player's pin. The closest few carry a name
   * (`label`) and are kept in the frame (`frame`); the rest are plain pins,
   * or nineteen names would bury the map.
   */
  others?: { id: string; guess: LatLng; name: string; label?: boolean; frame?: boolean }[];
  guess?: LatLng;
  onGuess: (p: LatLng) => void;
  disabled?: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  truth?: LatLng;
  opponent?: { guess: LatLng; name: string } | null;
  reveal?: boolean;
  reducedMotion?: boolean;
  onLock?: () => void;
  canLock?: boolean;
  urgent?: boolean;
  atlas?: AtlasSpec;
  /** The name this player gave; labels their pin at the reveal. */
  selfName?: string;
}) {
  // The map is drawn once per mount in the look's palette; MatchApp remounts
  // it when the look changes.
  const theme = useTheme();
  const mono = theme === "mono";
  const paletteRef = useRef(MAP_PALETTES[theme]);
  paletteRef.current = MAP_PALETTES[theme];
  const hostRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("leaflet").Map | null>(null);
  const LRef = useRef<typeof import("leaflet") | null>(null);
  const pins = useRef<Record<string, import("leaflet").Marker>>({});
  const revealLayers = useRef<import("leaflet").Layer[]>([]);
  const revealRafs = useRef<number[]>([]);
  // Stops the distance label following the map (it moves off pins on zoom).
  const unwatchLabel = useRef<(() => void) | null>(null);
  const viewportKickRef = useRef<(() => void) | null>(null);
  /** Re-fits the reveal (answer, pins, arcs) after the map changes size. */
  const revealFrameRef = useRef<(() => void) | null>(null);
  const guessRef = useRef(guess);
  guessRef.current = guess;
  const onGuessRef = useRef(onGuess);
  onGuessRef.current = onGuess;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;
  const revealRef = useRef(reveal);
  revealRef.current = reveal;
  const truthRef = useRef(truth);
  truthRef.current = truth;
  const opponentRef = useRef(opponent);
  opponentRef.current = opponent;
  const othersRef = useRef(others);
  othersRef.current = others;
  const selfNameRef = useRef(selfName);
  selfNameRef.current = selfName;
  const atlasRef = useRef(atlas);
  atlasRef.current = atlas;
  const pendingFocus = useRef<Region | null>(atlas ? atlasFocus(atlas) : "world");
  const ignoreMapClickUntil = useRef(0);
  // What the map is showing, so a change of size keeps it in frame: a region
  // the game framed is framed again, and a view the player chose keeps its
  // centre. Any pan or zoom of the player's own turns the region into "free".
  const viewIntent = useRef<"region" | "free">("region");
  // Code (not the player) is moving the map: an animated fit until its
  // moveend, or any number of instant moves inside quietly().
  const fittingRef = useRef(false);
  const quietDepth = useRef(0);
  // A fly the player asked for (a city, their pin, a region) runs to its end
  // even if the dock changes size under it.
  const flyingUntil = useRef(0);
  // Back from Explore view, the dock grows from the peek bar to its size.
  // Until it has (backFromPeek), the player's view stands as they left it;
  // the pin is brought into sight once it settles, and only if it is out.
  const backFromPeek = useRef(0);
  const peekCentre = useRef<import("leaflet").LatLng | null>(null);
  const peekSettle = useRef(0);
  const wasPeek = useRef(peek);
  const [status, setStatus] = useState<MapStatus>("loading");
  const [epoch, setEpoch] = useState(0);
  // The map heals itself: a load that fails is tried again on a fresh host,
  // quietly, sooner at first and then every few seconds, and at once when
  // the connection comes back. The player only ever sees it loading.
  const failures = useRef(0);
  const retryTimer = useRef(0);
  const retryNow = () => {
    window.clearTimeout(retryTimer.current);
    retryTimer.current = 0;
    pendingFocus.current = regionRef.current ?? "world";
    setEpoch((n) => n + 1);
  };
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const [region, setRegion] = useState<Region | null>(atlas ? atlasFocus(atlas) : "world");
  const regionRef = useRef(region);
  const pickRegion = (next: Region | null) => {
    regionRef.current = next;
    setRegion(next);
  };
  // The place under the pin while it is being dragged (the bar follows it).
  const [dragAt, setDragAt] = useState<ReturnType<typeof describePoint> | null>(null);
  const [activeHit, setActiveHit] = useState(0);
  // Towns load with the map (thousands of them; not in the page bundle).
  const [places, setPlaces] = useState<typeof import("@/lib/map/places") | null>(null);
  const hits = useMemo(
    () => (places ? places.searchPlaces(query, expanded ? 8 : 6) : []),
    [places, query, expanded],
  );
  const readout = useMemo(
    () => (guess ? describePoint(guess, DETAIL.provinces, DETAIL.countries, WORLD) : null),
    [guess],
  );
  const shownReadout = dragAt ?? readout;

  // Scalar identities: snapshots clone truth/guess objects every poll, and
  // object deps would restart the reveal choreography each time.
  const truthKey = truth ? `${truth.latitude},${truth.longitude}` : "";
  const guessKey = guess ? `${guess.latitude},${guess.longitude}` : "";
  const opponentKey = opponent ? `${opponent.guess.latitude},${opponent.guess.longitude},${opponent.name}` : "";
  const othersKey = (others ?? [])
    .map((o) => `${o.id}:${o.guess.latitude},${o.guess.longitude}:${o.label ? o.name : ""}:${o.frame ? 1 : 0}`)
    .join("|");

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let map: import("leaflet").Map | null = null;
    let ro: ResizeObserver | undefined;
    let waitTimer = 0;
    const startedAt = performance.now();

    const waitForBox = (): Promise<void> =>
      new Promise((resolve) => {
        const check = () => {
          const r = host.getBoundingClientRect();
          if ((r.height >= 80 && r.width >= 80) || performance.now() - startedAt > 2000) resolve();
          else waitTimer = window.setTimeout(check, 50);
        };
        check();
      });

    // Which part failed decides the cure: files that did not arrive, or the
    // map's own setup.
    let stage: "files" | "setup" = "files";
    void (async () => {
      try {
        const [leaflet, placeModule] = await Promise.all([import("leaflet"), import("@/lib/map/places")]);
        stage = "setup";
        LRef.current = leaflet;
        if (!cancelled) setPlaces(placeModule);
        await waitForBox();
        if (cancelled || !hostRef.current) return;
        const L = leaflet;

        map = L.map(hostRef.current, {
          center: [10, 14],
          zoom: 2,
          minZoom: 1.5,
          maxZoom: 12,
          zoomControl: false,
          attributionControl: false,
          doubleClickZoom: false,
          zoomSnap: 0.25,
          zoomDelta: 0.5,
          wheelPxPerZoomLevel: 90,
          worldCopyJump: false,
          maxBounds: MAX_BOUNDS,
          maxBoundsViscosity: 0.85,
          preferCanvas: false,
        });
        mapRef.current = map;
        // The furthest zoom-out shows the world once across the panel's
        // width: a fixed 1.5 kept short panels (the desktop corner sheet)
        // from ever fitting the Netherlands and South Africa together, and
        // a wide expanded map from zooming out into empty sea.
        const fitMinZoom = () => {
          const m = map;
          const width = m?.getSize().x ?? 0;
          if (!m || width <= 0) return;
          const min = Math.max(1, Math.floor(Math.log2(width / 256) * 4) / 4);
          // Leaflet would animate up to a raised minimum a frame later, and
          // that zoom would read as the player's own.
          quietly(quietDepth, () => {
            if (m.getZoom() < min) m.setZoom(min, { animate: false });
            m.setMinZoom(min);
          });
        };
        fitMinZoom();
        map.on("resize", fitMinZoom);

        const palette = paletteRef.current;
        graticuleLayer(L, palette).addTo(map);
        worldLayer(L, WORLD, DETAIL_CODES, palette).addTo(map);
        detailCountryLayer(L, DETAIL.countries, palette).addTo(map);
        provinceLayer(L, DETAIL.provinces, palette).addTo(map);
        const gate = new ZoomGate(map);
        cityLabels(L, map, placeModule.PLACES);
        regionLabels(L, gate, DETAIL.countries, DETAIL.provinces);
        gate.update();
        map.on("zoomend moveend", () => gate.update());

        L.control.zoom({ position: "bottomright" }).addTo(map);

        // The player's own pan or zoom frees the view from the region fit.
        map.on("dragstart", () => {
          viewIntent.current = "free";
        });
        map.on("movestart zoomstart", () => {
          if (!fittingRef.current && !quietDepth.current) viewIntent.current = "free";
        });
        map.on("moveend", () => {
          // An instant move inside an animated fit is not that fit's end.
          if (!quietDepth.current) fittingRef.current = false;
        });

        map.on("click", (e: import("leaflet").LeafletMouseEvent) => {
          if (disabledRef.current) return;
          if (performance.now() < ignoreMapClickUntil.current) return;
          buzz(12);
          onGuessRef.current({ latitude: e.latlng.lat, longitude: e.latlng.lng });
        });

        const applyPending = () => {
          if (!map) return;
          const next = pendingFocus.current;
          if (!next) return;
          const box = map.getSize();
          if (box.x < 80 || box.y < 80) return;
          pendingFocus.current = null;
          fitRegion(next, next === "world" || reducedRef.current ? "jump" : "ease");
        };

        const kickSize = () => {
          if (cancelled || !map) return;
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              if (cancelled || !map) return;
              resizeKeepingFrame();
              applyPending();
            });
          });
        };

        map.whenReady(() => {
          if (cancelled) return;
          failures.current = 0;
          setStatus("ready");
          kickSize();
          if (guessRef.current) placePin("you", guessRef.current);
        });

        const wrap = wrapRef.current;
        if (wrap) {
          ro = new ResizeObserver(kickSize);
          ro.observe(wrap);
          ro.observe(host);
        }
        const onViewport = () => kickSize();
        window.visualViewport?.addEventListener("resize", onViewport);
        viewportKickRef.current = onViewport;
        kickSize();
      } catch (err) {
        if (cancelled) return;
        failures.current += 1;
        console.error(`The map ${stage === "files" ? "could not load its files" : "failed to start"}; trying again.`, err);
        const later = () => {
          if (cancelled) return;
          const wait = Math.min(6000, 250 * 2 ** (failures.current - 1));
          window.clearTimeout(retryTimer.current);
          retryTimer.current = window.setTimeout(retryNow, wait);
        };
        // Some browsers keep a script that failed to arrive failed until the
        // page reloads. The match is saved, so a reload carries on with it.
        if (stage === "files" && failures.current >= 4) {
          void reloadForMap().then((reloading) => {
            if (!reloading) later();
          });
        } else later();
      }
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(waitTimer);
      if (viewportKickRef.current) {
        window.visualViewport?.removeEventListener("resize", viewportKickRef.current);
        viewportKickRef.current = null;
      }
      ro?.disconnect();
      for (const raf of revealRafs.current) cancelAnimationFrame(raf);
      revealRafs.current = [];
      revealLayers.current = [];
      map?.remove();
      mapRef.current = null;
      pins.current = {};
    };
     
  }, [epoch]);

  useEffect(() => {
    const back = () => {
      if (failures.current > 0) retryNow();
    };
    window.addEventListener("online", back);
    return () => {
      window.removeEventListener("online", back);
      window.clearTimeout(retryTimer.current);
    };
  }, []);

  function placePin(key: string, point: LatLng, kind: PinKind = "you", label?: string, shape: PinShape = "pin") {
    const map = mapRef.current;
    const L = LRef.current;
    if (!map || !L) return;
    let existing: import("leaflet").Marker | undefined = pins.current[key];
    // A party pin that gains or loses its name changes shape: draw it again.
    if (existing && existing.getElement()?.querySelector<HTMLElement>(".atlas-pin")?.dataset.shape !== shape) {
      existing.remove();
      delete pins.current[key];
      existing = undefined;
    }
    if (existing) {
      const moved = !existing.getLatLng().equals([point.latitude, point.longitude]);
      existing.setLatLng([point.latitude, point.longitude]);
      if (key === "you" && moved && !revealRef.current) ripple(existing);
      const el = existing.getElement();
      if (el) {
        const tag = el.querySelector(".atlas-pin-label");
        if (label && !tag) {
          const t = document.createElement("span");
          t.className = "atlas-pin-label";
          t.textContent = label;
          el.querySelector(".atlas-pin")?.appendChild(t);
        } else if (tag && label && tag.textContent !== label) {
          tag.textContent = label;
        } else if (tag && !label) {
          tag.remove();
        }
      }
      return;
    }
    const icon = L.divIcon({
      className: "atlas-pin-icon",
      html: makePin(kind, shape, label),
      iconSize: shape === "pin" ? PIN_ICON.size : [40, 40],
      iconAnchor: shape === "pin" ? PIN_ICON.anchor : [20, 20],
    });
    const marker = L.marker([point.latitude, point.longitude], {
      icon,
      draggable: key === "you" && !disabledRef.current,
      keyboard: false,
      zIndexOffset: kind === "truth" ? 600 : kind === "you" ? 400 : 200,
    }).addTo(map);
    if (key === "you" && !revealRef.current) ripple(marker);
    if (key === "you") {
      // Dragging lifts the pin and names the place under its tip, in a label
      // over the pin and in the action bar, before it is let go. Looking the
      // place up is not free, so it runs at most every 90 ms.
      const pinEl = () => marker.getElement()?.querySelector<HTMLElement>(".atlas-pin") ?? null;
      let lastLook = 0;
      const lookUnder = () => {
        const ll = marker.getLatLng();
        const at = describePoint({ latitude: ll.lat, longitude: ll.lng }, DETAIL.provinces, DETAIL.countries, WORLD);
        const live = pinEl()?.querySelector(".atlas-pin-live");
        if (live) live.textContent = at.primary;
        setDragAt(at);
      };
      marker.on("dragstart", () => {
        buzz(6);
        pinEl()?.classList.add("is-dragging");
        lastLook = performance.now();
        lookUnder();
      });
      marker.on("drag", () => {
        const now = performance.now();
        if (now - lastLook < 90) return;
        lastLook = now;
        lookUnder();
      });
      marker.on("dragend", () => {
        pinEl()?.classList.remove("is-dragging");
        if (disabledRef.current) {
          setDragAt(null);
          return;
        }
        lookUnder();
        const ll = marker.getLatLng();
        buzz(12);
        onGuessRef.current({ latitude: ll.lat, longitude: ll.lng });
      });
    }
    pins.current[key] = marker;
  }

  /** Frame a region by code: the fit does not count as the player's move. */
  function fitRegion(which: Region, how: "jump" | "ease" | "fly") {
    const map = mapRef.current;
    if (!map) return;
    const { bounds, maxZoom } = REGION_FIT[which];
    const pad = framePad(Boolean(revealRef.current));
    viewIntent.current = "region";
    if (how === "jump") {
      settleView(map, quietDepth, () => map.fitBounds(bounds, { ...pad, animate: false, maxZoom }));
      return;
    }
    fittingRef.current = true;
    if (how === "fly") {
      flyingUntil.current = performance.now() + 800;
      map.flyToBounds(bounds, { ...pad, maxZoom, duration: 0.7 });
    } else map.fitBounds(bounds, { ...pad, animate: true, maxZoom });
  }

  /**
   * Re-measure the map after its box changed (the dock grows on hover,
   * expands, shrinks, or the phone's toolbar moves) and keep what matters in
   * frame. Leaflet alone keeps the top-left corner, which slid the pin out
   * of view and left the grown desktop dock showing mostly Antarctica.
   * ResizeObserver calls this on every step of the dock's size transition,
   * so the content stays put while the dock changes.
   */
  function resizeKeepingFrame() {
    const map = mapRef.current;
    if (!map) return;
    // A hidden map (Explore view folds it away) has no frame to keep. Leave
    // Leaflet its last real size and centre: measuring a 0x0 box would move
    // the centre, and the view would come back panned.
    const box = map.getContainer();
    if (box.clientWidth < 80 || box.clientHeight < 80) return;
    // The reveal frames itself (revealFrameRef); its framing is not touched
    // here. A fly in progress ends where it was aimed. A region still waiting
    // for its first fit gets that fit (applyPending).
    if (revealRef.current || performance.now() < flyingUntil.current || pendingFocus.current) {
      map.invalidateSize({ animate: false, pan: false });
      return;
    }
    // Leaflet still holds the old size here, so this is the old centre. On
    // the way back from Explore view it is the centre the player left, held
    // for every frame of the growing dock: re-reading it each frame let
    // pixel rounding walk the view sideways.
    const left = backFromPeek.current - performance.now();
    const centre = (left > 0 && peekCentre.current) || map.getCenter();
    const zoom = map.getZoom();
    settleView(map, quietDepth, () => {
      map.stop();
      map.invalidateSize({ animate: false, pan: false });
      const which = regionRef.current;
      if (viewIntent.current === "region" && which) {
        const { bounds, maxZoom } = REGION_FIT[which];
        map.fitBounds(bounds, { ...framePad(false), animate: false, maxZoom });
      } else {
        map.setView(centre, Math.max(zoom, map.getMinZoom()), { animate: false });
      }
      const g = guessRef.current;
      if (!g) return;
      if (left > 0) {
        // Nudging on a frame of the growing dock moved the view the player
        // made, and the full-size dock kept the moved centre.
        window.clearTimeout(peekSettle.current);
        peekSettle.current = window.setTimeout(() => {
          const m = mapRef.current;
          const pin = guessRef.current;
          if (!m || !pin || revealRef.current) return;
          if (m.getBounds().contains([pin.latitude, pin.longitude])) return;
          settleView(m, quietDepth, () =>
            m.panInside([pin.latitude, pin.longitude], { padding: [56, 56], animate: false }),
          );
        }, left + 60);
        return;
      }
      if (!map.getBounds().pad(-0.1).contains([g.latitude, g.longitude])) {
        map.panInside([g.latitude, g.longitude], { padding: [56, 56], animate: false });
      }
    });
  }

  useEffect(() => {
    // The dock's size transition is 300 ms; a little more covers its last frame.
    if (wasPeek.current && !peek) {
      backFromPeek.current = performance.now() + 450;
      // Untouched while hidden, so still the view the player left.
      peekCentre.current = mapRef.current?.getCenter() ?? null;
    }
    wasPeek.current = peek;
  }, [peek]);
  useEffect(() => () => window.clearTimeout(peekSettle.current), []);

  function focusCountry(which: Region) {
    pickRegion(which);
    const map = mapRef.current;
    if (!map) {
      pendingFocus.current = which;
      return;
    }
    fitRegion(which, reducedRef.current ? "jump" : "fly");
  }

  function focusPin() {
    const map = mapRef.current;
    const g = guessRef.current;
    if (!map || !g) return;
    viewIntent.current = "free";
    const zoom = Math.max(map.getZoom(), 7);
    if (reducedRef.current) map.setView([g.latitude, g.longitude], zoom, { animate: false });
    else {
      flyingUntil.current = performance.now() + 700;
      map.flyTo([g.latitude, g.longitude], zoom, { duration: 0.6 });
    }
  }

  function goToPlace(place: Place) {
    const map = mapRef.current;
    setQuery("");
    setActiveHit(0);
    setSearching(false);
    pickRegion(null);
    viewIntent.current = "free";
    ignoreMapClickUntil.current = performance.now() + 500;
    if (!disabledRef.current && !revealRef.current) {
      buzz(12);
      onGuessRef.current({ latitude: place.latitude, longitude: place.longitude });
    }
    if (!map) return;
    const zoom = Math.min(place.zoom, 12);
    if (reducedRef.current) map.setView([place.latitude, place.longitude], zoom, { animate: false });
    else {
      flyingUntil.current = performance.now() + 900;
      map.flyTo([place.latitude, place.longitude], zoom, { duration: 0.8 });
    }
  }

  // "/" opens the city search from anywhere in a round (not while typing).
  useEffect(() => {
    if (reveal || disabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      setSearching(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [reveal, disabled]);

  // The search field opens focused, and closes for the reveal.
  useEffect(() => {
    if (searching) searchRef.current?.focus();
  }, [searching]);
  useEffect(() => {
    if (reveal) setSearching(false);
  }, [reveal]);

  // The drag readout gives way to the guess it became (or to a lock).
  useEffect(() => {
    setDragAt(null);
  }, [guessKey, disabled, reveal]);

  // Your pin follows the guess and carries your name at the reveal. (A
  // locked pin needs no tag: the action bar says Locked.)
  useEffect(() => {
    if (!guess) return;
    placePin("you", guess, "you", reveal ? selfName || "You" : undefined);
  }, [guess, reveal, selfName]);

  // Locking in sends a shockwave out from your pin.
  const wasDisabled = useRef(disabled);
  useEffect(() => {
    // Solo locks go straight to the reveal, so this fires there too.
    if (disabled && !wasDisabled.current && guess) shockwave(pins.current.you);
    wasDisabled.current = disabled;
  }, [disabled, guess]);

  // Round reset: clear reveal layers, drop stale pins, frame both countries.
  useEffect(() => {
    if (reveal) return;
    const map = mapRef.current;
    for (const raf of revealRafs.current) cancelAnimationFrame(raf);
    revealRafs.current = [];
    for (const layer of revealLayers.current) layer.remove();
    revealLayers.current = [];
    unwatchLabel.current?.();
    unwatchLabel.current = null;
    for (const key of Object.keys(pins.current)) {
      if (key !== "truth" && key !== "opp" && !key.startsWith("other:")) continue;
      pins.current[key]?.remove();
      delete pins.current[key];
    }
    if (!guess && pins.current.you) {
      pins.current.you.remove();
      delete pins.current.you;
    }
    if (!guess) {
      const which = atlasRef.current ? atlasFocus(atlasRef.current) : "world";
      pendingFocus.current = which;
      pickRegion(which);
      viewIntent.current = "region";
      if (map) {
        pendingFocus.current = null;
        fitRegion(which, "jump");
      }
    }
  }, [reveal, guess]);

  useEffect(() => {
    const you = pins.current.you;
    if (!you) return;
    if (!disabled) {
      you.dragging?.enable();
      return;
    }
    you.dragging?.disable();
    // A drag the clock cut short: Leaflet unhooks the marker's dragend before
    // it ends the drag, so that handler never runs. Set the pin down here, or
    // it stays lifted off its point with the old place name over the reveal.
    const pin = you.getElement()?.querySelector<HTMLElement>(".atlas-pin");
    pin?.classList.remove("is-dragging");
    const live = pin?.querySelector(".atlas-pin-live");
    if (live) live.textContent = "";
    setDragAt(null);
  }, [disabled]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const id = window.setTimeout(() => {
      if (reveal) {
        map.invalidateSize({ animate: false, pan: false });
        revealFrameRef.current?.();
      } else resizeKeepingFrame();
    }, 320);
    return () => window.clearTimeout(id);
  }, [expanded, reveal]);

  // Reveal choreography. Keys are scalars so cloned snapshot objects do not
  // restart the arcs, labels and camera fly-through on every poll.
  useEffect(() => {
    if (!reveal || !truthKey) return;
    const map = mapRef.current;
    const L = LRef.current;
    if (!map || !L) return;
    const currentTruth = truthRef.current;
    const currentGuess = guessRef.current;
    const currentOpponent = opponentRef.current;
    if (!currentTruth) return;
    const reduced = Boolean(reducedMotion);

    for (const raf of revealRafs.current) cancelAnimationFrame(raf);
    revealRafs.current = [];
    for (const layer of revealLayers.current) layer.remove();
    revealLayers.current = [];
    unwatchLabel.current?.();
    unwatchLabel.current = null;

    if (guessKey && currentGuess) placePin("you", currentGuess, "you", selfNameRef.current || "You");
    else if (pins.current.you) {
      // No pin counted (the clock ran out before a lock): the one this map
      // still holds from the round goes, as the card says "No pin".
      pins.current.you.remove();
      delete pins.current.you;
    }
    placePin("truth", currentTruth, "truth", "Answer", "dot");
    if (opponentKey && currentOpponent) placePin("opp", currentOpponent.guess, "opp", currentOpponent.name);
    // A party's other pins land one after another (classic.css: .atlas-pin-party).
    const currentOthers = othersKey ? (othersRef.current ?? []) : [];
    currentOthers.forEach((other, i) => {
      const key = `other:${other.id}`;
      // Unnamed party pins stay small dots, or twenty pins would bury the map.
      placePin(key, other.guess, "opp", other.label ? other.name : undefined, other.label ? "pin" : "dot");
      const el = pins.current[key]?.getElement()?.querySelector<HTMLElement>(".atlas-pin");
      if (el) {
        el.classList.add("atlas-pin-party");
        el.classList.toggle("is-named", Boolean(other.label));
        el.style.setProperty("--i", String(Math.min(i, 19)));
      }
    });

    const animateArc = (
      pts: [number, number][],
      opts: import("leaflet").PolylineOptions,
      durationMs: number,
      onDone?: () => void,
      comet?: "you" | "opp",
    ) => {
      // A dark casing under the line, as on a road map: it reads over the
      // paper land and the sea alike.
      const casing = paletteRef.current.arcCase
        ? L.polyline(reduced ? pts : [], {
            color: paletteRef.current.arcCase,
            weight: (opts.weight ?? 2) + 2.5,
            opacity: 0.75,
            interactive: false,
          }).addTo(map)
        : null;
      if (casing) revealLayers.current.push(casing);
      const line = L.polyline(reduced ? pts : [], { ...opts, interactive: false }).addTo(map);
      revealLayers.current.push(line);
      if (reduced || durationMs <= 0) {
        onDone?.();
        return;
      }
      // A glowing head leads the line from the pin to the answer, and lands
      // with a burst.
      const head = comet
        ? L.marker(pts[0], {
            icon: L.divIcon({ className: `atlas-comet is-${comet}`, html: "<i></i>", iconSize: [0, 0] }),
            interactive: false,
            keyboard: false,
            zIndexOffset: 900,
          }).addTo(map)
        : null;
      if (head) revealLayers.current.push(head);
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / durationMs);
        const eased = 1 - Math.pow(1 - t, 3);
        const n = Math.max(2, Math.round(eased * pts.length));
        casing?.setLatLngs(pts.slice(0, n));
        line.setLatLngs(pts.slice(0, n));
        head?.setLatLng(pts[n - 1]);
        if (t < 1) revealRafs.current.push(requestAnimationFrame(step));
        else {
          head?.remove();
          if (comet === "you" && mapRef.current) {
            const burst = L.marker(pts[pts.length - 1], {
              icon: L.divIcon({ className: "atlas-impact", html: "<i></i><i></i>", iconSize: [0, 0] }),
              interactive: false,
              keyboard: false,
            }).addTo(map);
            revealLayers.current.push(burst);
          }
          onDone?.();
        }
      };
      revealRafs.current.push(requestAnimationFrame(step));
    };

    if (guessKey && currentGuess) {
      const pts = toLatLngs(geodesicPoints(currentGuess, currentTruth, 64));
      const mid = pts[Math.floor(pts.length / 2)];
      animateArc(pts, { color: paletteRef.current.arc, weight: 2.25, opacity: 0.9 }, 1100, () => {
        if (!mapRef.current) return;
        const label = textMarker(L, mid, formatDistance(haversineKm(currentGuess, currentTruth)), "atlas-distance-label");
        label.addTo(map);
        revealLayers.current.push(label);
        // The middle of the line can fall on a pin or the "Answer" tag: the
        // label steps off the line, or stays out (the reveal card says the
        // distance too). Checked again whenever the map moves or zooms.
        const place = () => {
          const el = label.getElement()?.querySelector<HTMLElement>(".atlas-distance-label");
          if (!el || !mapRef.current) return;
          const a = map.latLngToContainerPoint([currentGuess.latitude, currentGuess.longitude]);
          const b = map.latLngToContainerPoint([currentTruth.latitude, currentTruth.longitude]);
          const at = map.latLngToContainerPoint(mid);
          const box = map.getContainer().getBoundingClientRect();
          const avoid: Rect[] = Array.from(
            map.getContainer().querySelectorAll<HTMLElement>(".atlas-pin-dot, .atlas-pin-shape, .atlas-pin-label"),
            (pin) => {
              const r = pin.getBoundingClientRect();
              return { left: r.left - box.left, right: r.right - box.left, top: r.top - box.top, bottom: r.bottom - box.top };
            },
          );
          // A close guess puts the line's midpoint on top of both pins.
          const spot =
            a.distanceTo(b) < 90
              ? null
              : distanceLabelSpot({
                  mid: at,
                  a,
                  b,
                  size: { w: el.offsetWidth, h: el.offsetHeight },
                  avoid,
                  bounds: { w: box.width, h: box.height },
                });
          el.style.visibility = spot ? "" : "hidden";
          el.style.translate = spot ? `${spot.dx}px ${spot.dy}px` : "";
        };
        place();
        map.on("zoomend moveend", place);
        unwatchLabel.current = () => map.off("zoomend moveend", place);
      }, "you");
    }
    if (opponentKey && currentOpponent) {
      const pts = toLatLngs(geodesicPoints(currentOpponent.guess, currentTruth, 64));
      animateArc(
        pts,
        { color: paletteRef.current.arcOpp, weight: 1.75, opacity: 0.8, dashArray: "6 6" },
        1100,
        undefined,
        "opp",
      );
    }

    // Frame the arcs too, not just the endpoints: a ZA↔NL geodesic bows
    // hundreds of kilometres north of the straight-line box.
    const framePts: LatLng[] = [currentTruth];
    if (guessKey && currentGuess) framePts.push(currentGuess);
    if (opponentKey && currentOpponent) framePts.push(currentOpponent.guess);
    for (const other of currentOthers) if (other.frame) framePts.push(other.guess);
    const b = L.latLngBounds(toLatLngs(framePts));
    if (guessKey && currentGuess) {
      const arc = toLatLngs(geodesicPoints(currentGuess, currentTruth, 64));
      // Sample the apex every 8 points; cheap and keeps the frame tight.
      for (let i = 4; i < arc.length - 4; i += 8) b.extend(arc[i]);
    }
    const frame = (animate: boolean) => {
      const m = mapRef.current;
      if (!m) return;
      // A fly still in progress would win over an instant re-frame and leave
      // the map stuck at its halfway, world-wide zoom (desktop, where the
      // dock widens mid-flight). Stop it first.
      m.stop();
      m.invalidateSize({ animate: false, pan: false });
      const pad = framePad(Boolean(revealRef.current));
      if (framePts.length === 1) {
        m.setView([currentTruth.latitude, currentTruth.longitude], 4.5, { animate });
      } else if (!animate) {
        m.fitBounds(b, { ...pad, maxZoom: 6, animate: false });
      } else {
        m.flyToBounds(b, { ...pad, maxZoom: 6, duration: 1.1 });
      }
    };
    revealFrameRef.current = () => frame(false);
    revealRafs.current.push(
      requestAnimationFrame(() => {
        revealRafs.current.push(requestAnimationFrame(() => frame(!reduced)));
      }),
    );
    // On desktop the dock widens from the corner into the reveal strip over
    // 300ms; framing only at the start fitted the small corner map and left
    // the reveal at world zoom. Frame again once the size has settled.
    const settle = window.setTimeout(() => {
      const m = mapRef.current;
      if (!m) return;
      const size = m.getSize();
      m.invalidateSize({ animate: false, pan: false });
      const now = m.getSize();
      // "In view" is not enough: at world zoom everything is in view.
      const want = framePts.length === 1 ? 4.5 : Math.min(6, m.getBoundsZoom(b, false));
      const framed = m.getBounds().contains(b) && m.getZoom() >= want - 1;
      if (now.x !== size.x || now.y !== size.y || !framed) frame(!reduced);
    }, 360);
    return () => {
      window.clearTimeout(settle);
      revealFrameRef.current = null;
    };
    // `status`: a map built while a reveal is already up (a reload or a
    // reconnect mid-reveal) draws its pins once it is ready.
  }, [reveal, truthKey, guessKey, opponentKey, othersKey, reducedMotion, status]);

  const regionButtons: { id: "ZA" | "NL" | "world"; label: string; name: string }[] = [
    ...((!atlas || atlasIncludes(atlas, "ZA"))
      ? [{ id: "ZA" as const, label: "SA", name: "South Africa" }]
      : []),
    ...((!atlas || atlasIncludes(atlas, "NL"))
      ? [{ id: "NL" as const, label: "NL", name: "the Netherlands" }]
      : []),
    { id: "world", label: "World", name: "the whole world" },
  ];
  const closeSearch = () => {
    setSearching(false);
    setQuery("");
    setActiveHit(0);
  };

  return (
    <div
      ref={wrapRef}
      className={cn(
        mono
          ? "map-dock overflow-hidden border border-rule bg-[#f4f4f4] transition-[width,height,inset,opacity] duration-[180ms]"
          : "map-dock overflow-hidden border border-border bg-[#0f4a5a] shadow-[var(--shadow-panel)] transition-[width,height,inset,border-radius,box-shadow,opacity] duration-300",
        urgent && !reveal && "atlas-map-urgent",
        reveal && "is-reveal",
        peek && !reveal && "is-peek",
        lockedNote && guess && !reveal && "is-locked",
        expanded
          ? // Insets come from classic.css: clear of the notch and the home bar.
            "is-expanded fixed z-30 rounded-[var(--radius-xl)]"
          : reveal
            ? "absolute inset-x-3 bottom-3 z-30 h-[var(--atlas-map-reveal-h)] rounded-[var(--radius-xl)] max-sm:bottom-[max(0.75rem,env(safe-area-inset-bottom))]"
            : "is-docked absolute right-3 bottom-3 z-20 h-[var(--atlas-map-h)] w-[var(--atlas-map-w)] rounded-[var(--radius-lg)] max-sm:inset-x-3 max-sm:w-auto max-sm:bottom-[max(0.75rem,env(safe-area-inset-bottom))]",
      )}
    >
      {/* Tools live in a strip above the map, never on top of it. */}
      {!reveal && (
        <div className="map-dock-bar is-top">
          {searching ? (
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <input
                ref={searchRef}
                type="search"
                value={query}
                placeholder="Search a city or town"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
                aria-label="Search a city to drop a pin"
                aria-autocomplete="list"
                className={cn(
                  "h-10 w-full border border-border bg-bg pl-9 pr-3 text-sm text-fg outline-none placeholder:text-subtle focus:border-accent/60",
                  !mono && "rounded-full",
                )}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveHit(0);
                }}
                onBlur={() => {
                  if (!query.trim()) setSearching(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActiveHit((i) => Math.min(i + 1, Math.max(hits.length - 1, 0)));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActiveHit((i) => Math.max(i - 1, 0));
                  } else if (e.key === "Enter" && hits[activeHit]) {
                    e.preventDefault();
                    goToPlace(hits[activeHit]);
                  } else if (e.key === "Escape") {
                    e.stopPropagation();
                    closeSearch();
                  }
                }}
              />
              {query && hits.length > 0 && (
                <ul
                  role="listbox"
                  className="map-search-list absolute top-[calc(100%+6px)] z-20 max-h-64 w-full overflow-auto rounded-[var(--radius-md)] border border-border bg-bg py-1 shadow-[var(--shadow-panel)]"
                >
                  {hits.map((place, i) => (
                    <li key={`${place.country}-${place.name}`}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={i === activeHit}
                        className={cn(
                          "flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm",
                          i === activeHit ? "bg-bg-subtle" : "hover:bg-bg-subtle",
                        )}
                        onPointerDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          goToPlace(place);
                        }}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{place.name}</span>
                          <span className="block text-xs label-case text-muted">{place.region}</span>
                        </span>
                        <span
                          className={cn(
                            "shrink-0 px-2 py-0.5 text-xs font-medium label-case",
                            !mono && "rounded-full",
                            place.country === "ZA"
                              ? "bg-za text-fg"
                              : place.country === "NL"
                                ? "bg-nl text-fg"
                                : "border border-border bg-bg-subtle text-fg",
                          )}
                        >
                          {place.country === "ZA" ? "SA" : place.country === "NL" ? "NL" : place.nation}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {query.trim() && hits.length === 0 && (
                <p className="absolute top-[calc(100%+6px)] z-20 w-full rounded-[var(--radius-md)] border border-border bg-bg px-3 py-2 text-xs text-muted">
                  No matching city
                </p>
              )}
            </div>
          ) : (
            <>
              <div className="map-regions" role="group" aria-label="Jump the map to">
                {regionButtons.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className={cn("hit-44", region === r.id && "is-on")}
                    aria-pressed={region === r.id}
                    aria-label={`Show ${r.name}`}
                    onClick={() => focusCountry(r.id)}
                  >
                    {r.id === "world" ? (
                      <Globe className="size-3.5" />
                    ) : (
                      <i className={r.id === "ZA" ? "bg-za" : "bg-nl"} aria-hidden />
                    )}
                    <span className={r.id === "world" ? "map-region-label" : undefined}>{r.label}</span>
                  </button>
                ))}
              </div>
              <div className="flex-1" />
              {guess && (
                <button type="button" className="map-tool hit-44" onClick={focusPin} aria-label="Zoom to my pin" title="Zoom to my pin">
                  <LocateFixed className="size-4" />
                </button>
              )}
              <button
                type="button"
                className="map-tool hit-44"
                aria-label="Search a city"
                title="Search a city ( / )"
                onClick={() => {
                  setSearching(true);
                  if (!expanded && window.matchMedia("(min-width: 641px)").matches) onToggleExpand();
                }}
              >
                <Search className="size-4" />
              </button>
            </>
          )}
          {searching ? (
            <button type="button" className="map-tool hit-44" onClick={closeSearch} aria-label="Close search" title="Close search">
              <X className="size-4" />
            </button>
          ) : (
            <button
              type="button"
              className="map-tool hit-44"
              onClick={onToggleExpand}
              aria-label={expanded ? "Shrink map" : "Expand map"}
              title={expanded ? "Shrink map" : "Expand map"}
            >
              {expanded ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
            </button>
          )}
        </div>
      )}

      <div className="map-dock-map relative z-0 min-h-0 flex-1">
        <div
          // A fresh element for every try, so a map that half-started on the
          // last one cannot block the next ("container already initialized").
          key={epoch}
          ref={hostRef}
          className="absolute inset-0"
          role="application"
          aria-label="Guessing map"
          aria-describedby="map-keys-help"
          onKeyDown={(e) => {
            // Keyboard play: arrows pan and +/- zoom (Leaflet); Enter or Space
            // drops the pin under the crosshair at the centre.
            if ((e.key === "Enter" || e.key === " ") && !disabled && !reveal && mapRef.current) {
              const c = mapRef.current.getCenter();
              const g = guessRef.current;
              // Enter on a pin already at the crosshair falls through and locks.
              const placed = g && Math.abs(g.latitude - c.lat) < 1e-6 && Math.abs(g.longitude - c.lng) < 1e-6;
              if (placed && e.key === "Enter") return;
              e.preventDefault();
              e.stopPropagation();
              buzz(12);
              onGuess({ latitude: c.lat, longitude: c.lng });
            }
          }}
        />
        <p id="map-keys-help" className="sr-only">
          Arrow keys move the map, plus and minus zoom, Enter drops your pin at the centre and Enter again locks
          it. Press slash to search a city.
        </p>
        {!reveal && <span className="map-crosshair" aria-hidden />}
        {/* The expanded map covers the HUD's big count: it shows here, faint. */}
        {expanded && !reveal && countdown != null && (
          <div className="map-count" aria-hidden>
            <span key={countdown} className="final-count">
              {countdown}
            </span>
          </div>
        )}

        {status !== "ready" && (
          <div className="pointer-events-none absolute inset-0 z-[701] flex items-center justify-center bg-bg-elevated/80">
            <p className="text-xs label-case text-muted">Loading map</p>
          </div>
        )}

        {reveal && (
          <div className="absolute right-3 top-3 z-[800]">
            <button
              type="button"
              className={cn("map-tool hit-44 border border-border", mono ? "bg-bg" : "bg-bg/85 backdrop-blur-sm")}
              onClick={onToggleExpand}
              aria-label={expanded ? "Shrink map" : "Expand map"}
              title={expanded ? "Shrink map" : "Expand map"}
            >
              {expanded ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
            </button>
          </div>
        )}
      </div>

      {/* One action bar: where your pin is, and the button that commits it.
          Once locked it keeps its height and says what the round waits for. */}
      {!reveal && (peek || onLock || readout || lockedNote) && (
        <div className={cn("map-dock-bar is-bottom", canLock && onLock && "is-armed", lockedNote && "is-waiting")}>
          {clock && (
            // The clock as a fuse: five segments, one per step of the pot.
            <i className={cn("dock-fuse", clock.locked && "is-locked")} aria-hidden>
              <b
                style={{
                  transform: `scaleX(${clockShare(clock.remaining, clock.duration, clock.running && !clock.locked)})`,
                }}
              />
            </i>
          )}
          {peek && (
            <button type="button" className="dock-peek-map hit-44" onClick={onShowMap} aria-label="Show map" title="Show map">
              <MapIcon className="size-[18px]" aria-hidden />
              <ChevronUp className="dock-peek-chevron" aria-hidden />
            </button>
          )}
          {/* Quiet while dragging: the place name changes many times a second. */}
          <div className="flex min-w-0 flex-1 items-center gap-2" aria-live={dragAt ? "off" : "polite"}>
            {shownReadout ? (
              <>
                <span
                  className={cn(
                    "map-readout-dot size-2 shrink-0",
                    !mono && "rounded-full",
                    shownReadout.country === "ZA" ? "bg-za" : shownReadout.country === "NL" ? "bg-nl" : "bg-subtle",
                  )}
                  key={guessKey}
                />
                <span className="min-w-0 text-xs leading-tight" key={`t-${guessKey}`}>
                  <span className="map-readout block truncate font-medium text-fg">{shownReadout.primary}</span>
                  {lockedNote ? (
                    <WaitingNote note={lockedNote} />
                  ) : (
                    shownReadout.secondary && (
                      <span className="block truncate text-xs label-case text-muted">
                        {shownReadout.secondary}
                      </span>
                    )
                  )}
                </span>
              </>
            ) : lockedNote ? (
              <span className="min-w-0 text-xs leading-tight">
                <WaitingNote note={lockedNote} />
              </span>
            ) : (
              <>
                {!peek && <MapPin className="size-4 shrink-0 text-accent" aria-hidden />}
                {peek ? (
                  // Two short lines rather than a cut-off one on narrow phones.
                  <span className="dock-peek-hint text-xs leading-tight text-muted">Open the map to guess</span>
                ) : (
                  <span className="truncate text-xs text-muted">
                    Tap the map<span className="map-hint-tail"> to guess</span>
                  </span>
                )}
              </>
            )}
          </div>
          {clock && !lockedNote && (
            // Seconds beside the button, for where the HUD clock is far away
            // or covered. Hidden from screen readers: the HUD's timer and its
            // spoken warnings are the one clock they hear.
            <span className={cn("dock-clock", urgent && "is-urgent")} aria-hidden>
              <Timer className="size-3.5 shrink-0" />
              <span
                key={urgent && !reducedMotion ? Math.ceil(clock.remaining) : "calm"}
                className={cn(urgent && "timer-beat")}
              >
                {formatClock(clock.remaining)}
              </span>
            </span>
          )}
          {!onLock && lockedNote && (
            <div className={cn("dock-locked", lockedNote.sending && "is-sending")}>
              {!lockedNote.sending && (
                <svg viewBox="0 0 24 24" aria-hidden>
                  <path d="M20 6 9 17l-5-5" pathLength={1} />
                </svg>
              )}
              {lockedNote.sending ? "Sending" : "Locked"}
            </div>
          )}
          {onLock && (
            <button
              type="button"
              disabled={!canLock}
              onClick={() => {
                buzz([18, 30, 18]);
                onLock();
              }}
              className={cn(
                mono
                  ? // The round's one action: a block in the ink colour; it
                    // turns to the accent once a pin is down.
                    "inline-flex h-11 shrink-0 items-center gap-2 border border-fg bg-fg px-4 text-xs font-bold uppercase tracking-[0.1em] text-bg transition-[background-color,color,border-color] duration-[120ms] disabled:opacity-35"
                  : "inline-flex h-11 shrink-0 items-center gap-2 rounded-[var(--radius-md)] bg-accent px-4 text-sm font-semibold text-accent-fg transition-[opacity,transform] active:scale-[.97] disabled:opacity-35",
                canLock && "atlas-lock-ready",
                canLock && mono && "border-accent bg-accent text-accent-fg",
              )}
            >
              <Lock className="size-4" />
              Lock guess
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** The second line of a locked bar: who we wait for, and three typing dots. */
function WaitingNote({ note }: { note: { text: string; left?: string; avatarId?: string } }) {
  return (
    <span className="dock-note">
      {note.avatarId && (
        <span className="dock-note-face" aria-hidden>
          <PlayerAvatar id={note.avatarId} size={20} mood="waiting" gaze={false} />
        </span>
      )}
      <span className="truncate">{note.text}</span>
      {/* Silent: the HUD's timer speaks the time; this changes every second. */}
      {note.left && <span className="dock-note-left" aria-hidden>· {note.left}</span>}
      <span className="dock-dots" aria-hidden>
        <i />
        <i />
        <i />
      </span>
    </span>
  );
}
