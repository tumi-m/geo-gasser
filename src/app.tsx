import { useEffect, useState } from "react";
import { CareerPage } from "@/components/game/career-page";
import { DuelLobby } from "@/components/game/duel-lobby";
import { HomeScreen } from "@/components/game/home-screen";
import { MatchApp } from "@/components/game/match-app";
import { MusicPlayer } from "@/components/game/music-player";
import { PartyLobby } from "@/components/game/party-lobby";
import { loadSettings } from "@/lib/game";
import { MusicProvider } from "@/lib/music/music-context";
import { navigate, type RouteDef } from "@/lib/navigation";
import { Router } from "@/lib/router";

const routes: RouteDef[] = [
  { path: "/", component: HomeScreen },
  { path: "/play", component: () => <MatchApp mode="solo" />, title: "Solo" },
  { path: "/streak", component: () => <MatchApp mode="solo" streak />, title: "Country Streak" },
  { path: "/duel", component: DuelLobby, title: "Duel" },
  { path: "/career", component: CareerPage, title: "Career" },
  { path: "/duel/bot", component: () => <MatchApp mode="duel" duelKind="bot" />, title: "Duel vs Grok" },
  {
    path: "/duel/hotseat",
    component: () => <MatchApp mode="duel" duelKind="hotseat" />,
    title: "Pass and play",
  },
  { path: "/party", component: () => <PartyLobby />, title: "Party" },
  {
    path: "/party/:code",
    title: (params) => `Party ${params.code.toUpperCase()}`,
    component: ({ params }) => <PartyRoute code={params.code.toUpperCase()} />,
  },
  {
    path: "/duel/:code",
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
  if (!named) return <PartyLobby invite={code} onJoin={() => setNamed(true)} />;
  return <MatchApp key={`party-${code}`} mode="duel" roomCode={code} duelKind="online" party />;
}

/** Unknown paths go home rather than to a dead end. */
function NotFound() {
  useEffect(() => navigate("/", { replace: true }), []);
  return null;
}

export function App() {
  // The music player sits beside the screens, not inside one: screens and
  // match phases swap whole trees, and the music must survive all of them.
  return (
    <MusicProvider>
      <Router routes={routes} fallback={NotFound} />
      <MusicPlayer />
    </MusicProvider>
  );
}
