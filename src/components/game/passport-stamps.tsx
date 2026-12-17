import { getLocation, nationLabel, nationOf, type RoundRecord } from "@/lib/game";
import { useMono } from "@/lib/theme";
import { stampStyle } from "./passport-ink";

/**
 * One ink stamp per country the match visited, in the order you got there.
 * Each lands at its own slight angle (from a hash, so it is the same every
 * time) when the card scrolls into view.
 */

export function PassportStamps({ history }: { history: RoundRecord[] }) {
  const mono = useMono();
  const nations: string[] = [];
  for (const r of history) {
    const loc = getLocation(r.locationId);
    if (!loc || loc.country === "SPACE") continue;
    const n = nationOf(loc);
    if (!nations.includes(n)) nations.push(n);
  }
  if (!nations.length) return null;
  const date = new Date()
    .toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
    .toUpperCase();
  return (
    <section
      className="passport"
      data-reveal
      aria-label={`Countries visited: ${nations.map(nationLabel).join(", ")}`}
    >
      <p className={mono ? "eyebrow" : "text-[11px] uppercase tracking-[0.2em] text-subtle"}>Passport</p>
      <ul className="passport-stamps">
        {nations.map((n, i) => (
          <li key={n} className="passport-stamp" style={stampStyle(n, mono, i)}>
            <span className="passport-code">{n}</span>
            <span className="passport-name">{nationLabel(n)}</span>
            <span className="passport-date">{date}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
