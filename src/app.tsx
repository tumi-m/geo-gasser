import { useEffect, useState } from "react";
import { HomeScreen } from "@/components/game/home-screen";
import { MusicPlayer } from "@/components/game/music-player";
import { loadSettings } from "@/lib/game";
import { whenIdle } from "@/lib/map/warm";
import { MusicProvider } from "@/lib/music/music-context";
import { lazyPage } from "@/lib/lazy-page";
import { navigate, setRoutes, type RouteDef } from "@/lib/navigation";
import { Router } from "@/lib/router";

// The first download is the home page alone. Everything else is a file of its
// own, fetched while the player reads (App, below).
const match = lazyPage(() => import("@/components/game/match-app").then((m) => m.MatchApp));
const duelLobby = lazyPage(() => import("@/components/game/duel-lobby").then((m) => m.DuelLobby));
const partyLobby = lazyPage<{ invite?: string; onJoin?: () => void }>(() => import("@/components/game/party-lobby").then((m) => m.PartyLobby));
const career = lazyPage(() => import("@/components/game/career-page").then((m) => m.CareerPage));
const MatchApp = match.Page;
const DuelLobby = duelLobby.Page;
const PartyLobby = partyLobby.Page;
const CareerPage = career.Page;

const routes: RouteDef[] = [
  { path: "/", component: HomeScreen },
  { path: "/play", component: () => <MatchApp mode="solo" />, title: "Solo", load: match.load },
  { path: "/streak", component: () => <MatchApp mode="solo" streak />, title: "Country Streak", load: match.load },
  { path: "/duel", component: () => <DuelLobby />, title: "Duel", load: duelLobby.load },
  { path: "/career", component: () => <CareerPage />, title: "Career", load: career.load },
  { path: "/duel/bot", component: () => <MatchApp mode="duel" duelKind="bot" />, title: "Duel vs Grok", load: match.load },
  {
    path: "/duel/hotseat",
    component: () => <MatchApp mode="duel" duelKind="hotseat" />,
    title: "Pass and play",
    load: match.load,
  },
  { path: "/party", component: () => <PartyLobby />, title: "Party", load: partyLobby.load },
  {
    path: "/party/:code",
    load: () => (loadSettings().namePrompted ? match : partyLobby).load(),
    title: (params) => `Party ${params.code.toUpperCase()}`,
    component: ({ params }) => <PartyRoute code={params.code.toUpperCase()} />,
  },
  {
    path: "/duel/:code",
    load: match.load,
    title: (params) => `Room ${params.code.toUpperCase()}`,
    component: ({ params }) => {
      const code = params.code.toUpperCase();
      return <MatchApp key={code} mode="duel" roomCode={code} duelKind="online" />;
    },
  },
];

/**
 * A party link. Someone who has never picked a name stops at the doorstep
 * first: twenty guests arriving as "Traveler" is no way to read a table.
 */
function PartyRoute({ code }: { code: string }) {
  const [named, setNamed] = useState(() => loadSettings().namePrompted);
  // The doorstep stays up until the room can take its place.
  const join = () => void Promise.resolve(match.load()).catch(() => {}).then(() => setNamed(true));
  if (!named) return <PartyLobby invite={code} onJoin={join} />;
  return <MatchApp key={`party-${code}`} mode="duel" roomCode={code} duelKind="online" party />;
}

setRoutes(routes);

/** Unknown paths go home rather than to a dead end. */
function NotFound() {
  useEffect(() => navigate("/", { replace: true }), []);
  return null;
}

export function App() {
  // The other screens arrive once this one has settled, the match first.
  // Data-saver connections fetch each on the tap that needs it.
  useEffect(() => whenIdle(() => {
    void match.load()?.catch(() => {}).then(() => {
      for (const page of [duelLobby, partyLobby, career]) page.load()?.catch(() => {});
    });
  }), []);
  // The music player sits beside the screens, not inside one: screens and
  // match phases swap whole trees, and the music must survive all of them.
  return (
    <MusicProvider>
      <Router routes={routes} fallback={NotFound} />
      <MusicPlayer />
    </MusicProvider>
  );
}
