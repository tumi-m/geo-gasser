import { useEffect, useRef, useState } from "react";
import {
  Check,
  Compass,
  Headphones,
  Image,
  LogOut,
  SlidersHorizontal,
  UserRound,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  atlasLabel,
  audio,
  explainMapsError,
  planCounts,
  planMatch,
  sanitizeAvatar,
  retryStreetView,
  streetViewStatus,
  streetViewUsable,
  MATCH_LENGTH_NAME,
  type GameSettings,
} from "@/lib/game";
import { useMusic } from "@/lib/music/use-music";
import { AtlasPicker } from "./atlas-picker";
import { MusicSettingsSection } from "./music-player";
import { AvatarBuilder, PlayerAvatar } from "./player-avatar";
import { cn, plural } from "@/lib/utils";
import { ModalShell } from "./modal-shell";
import { LeaveConfirm } from "./leave-confirm";
import { leavePrompt, type LeavePrompt } from "@/lib/game/leave";
import { DuelArt, LengthBars, MovementArt, PaceDial, PhotoFitArt, ThemeSwatch } from "./settings-art";

const tabs = [
  { id: "game", label: "Game", icon: Compass },
  { id: "picture", label: "Picture", icon: Image },
  { id: "sound", label: "Sound", icon: Headphones },
  { id: "profile", label: "You", icon: UserRound },
] as const;
type TabId = (typeof tabs)[number]["id"];

const LENGTH_NAME = MATCH_LENGTH_NAME;

export function SettingsPanel({
  settings,
  onChange,
  onClose,
  onQuit,
  leave,
}: {
  settings: GameSettings;
  onChange: (next: GameSettings) => void;
  onClose: () => void;
  onQuit?: () => void;
  /** What Leave asks during a match (a party host ends it for everyone). */
  leave?: LeavePrompt;
}) {
  const [tab, setTab] = useState<TabId>(onQuit ? "picture" : "game");
  // Leave asks in the footer first; Esc or Stay go back to the footer.
  const [confirming, setConfirming] = useState(false);
  const leaveRef = useRef<HTMLButtonElement>(null);
  const cameBack = useRef(false);
  useEffect(() => {
    if (confirming || !cameBack.current) return;
    cameBack.current = false;
    leaveRef.current?.focus();
  }, [confirming]);
  const stay = () => {
    cameBack.current = true;
    setConfirming(false);
  };
  const music = useMusic();
  const update = (patch: Partial<GameSettings>) => onChange({ ...settings, ...patch });
  const streetView = streetViewUsable();
  const plan = planMatch(1, settings.matchLength, settings.atlas, [], { streetView });
  // The map's size and what this length plays from it. Space targets are
  // not places on the map, so they are counted apart.
  const counts = planCounts(plan, streetView);
  // Letting go of a loudness slider plays one blip at the new level, so the
  // level can be heard. Atmosphere is heard in the round, not as a blip.
  const blip = () => {
    if (settings.muted) return;
    audio.setSettings(settings);
    audio.play("pin");
  };
  const slider = (key: "master" | "music" | "sfx", label: string, hint: string) => (
    <label className={cn("settings-volume", settings.muted && "opacity-45")}>
      <span>
        <strong>{label}</strong>
        <output>{Math.round(settings[key] * 100)}%</output>
      </span>
      <small>{hint}</small>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={settings[key]}
        disabled={settings.muted}
        onChange={(e) => update({ [key]: Number(e.target.value) })}
        onPointerUp={key === "music" ? undefined : blip}
        onKeyUp={
          key === "music"
            ? undefined
            : (e) => {
                if (/^(Arrow|Page|Home|End)/.test(e.key)) blip();
              }
        }
        // The track fills up to the thumb (classic.css .settings-volume).
        style={{ "--fill": `${Math.round(settings[key] * 100)}%` } as React.CSSProperties}
        aria-label={label}
        aria-valuetext={`${Math.round(settings[key] * 100)} percent`}
      />
    </label>
  );
  return (
    <ModalShell titleId="settings-title" onClose={confirming ? stay : onClose} className="settings-shell">
      <header className="settings-header">
        <div>
          <p className="eyebrow">
            <SlidersHorizontal size={13} /> YOUR WAY TO PLAY
          </p>
          <h2 id="settings-title">Make it your world.</h2>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close settings">
          <X size={20} />
        </Button>
      </header>
      <div
        className="settings-tabs"
        role="tablist"
        aria-label="Settings sections"
        // The highlight slides to the chosen tab (styles.css).
        style={{ "--tab-i": tabs.findIndex((t) => t.id === tab) } as React.CSSProperties}
      >
        {tabs.map((item, index) => (
          <button
            key={item.id}
            id={`settings-tab-${item.id}`}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            aria-controls={`settings-panel-${item.id}`}
            tabIndex={tab === item.id ? 0 : -1}
            onClick={() => setTab(item.id)}
            onKeyDown={(e) => {
              const next =
                e.key === "ArrowRight"
                  ? (index + 1) % tabs.length
                  : e.key === "ArrowLeft"
                    ? (index + tabs.length - 1) % tabs.length
                    : e.key === "Home"
                      ? 0
                      : e.key === "End"
                        ? tabs.length - 1
                        : -1;
              if (next < 0) return;
              e.preventDefault();
              setTab(tabs[next].id);
              document.getElementById(`settings-tab-${tabs[next].id}`)?.focus();
            }}
          >
            <item.icon size={17} />
            {item.label}
          </button>
        ))}
      </div>
      <div
        key={tab}
        role="tabpanel"
        id={`settings-panel-${tab}`}
        aria-labelledby={`settings-tab-${tab}`}
        tabIndex={0}
        className="settings-content"
      >
        {tab === "game" && (
          <>
            {onQuit && (
              <p className="settings-notice">
                Changes here apply to your next match. This match keeps running.
              </p>
            )}
            <Section title="Set your pace" hint="Time to look around, then trust your instinct.">
              <div className="settings-choices three">
                {(
                  [
                    ["easy", "Wander", "60 seconds", 1],
                    ["medium", "Explore", "45 seconds", 0.75],
                    ["hard", "Sprint", "30 seconds", 0.5],
                  ] as const
                ).map(([id, label, hint, share]) => (
                  <Choice
                    key={id}
                    label={label}
                    hint={hint}
                    art={<PaceDial share={share} />}
                    active={settings.difficulty === id}
                    onClick={() => update({ difficulty: id })}
                  />
                ))}
              </div>
            </Section>
            <Section
              title="How far will you go?"
              hint={`Your map has ${plural(counts.pool, "place")}. ${LENGTH_NAME[settings.matchLength]} plays ${
                counts.earth >= counts.pool ? "every one" : `${counts.earth} of them`
              }${counts.space ? `, plus ${counts.space} in space` : ""}.`}
            >
              <div className="settings-choices lengths">
                {(
                  [
                    ["escape", "Escape", "5 places"],
                    ["quick", "Quick", "10 places"],
                    ["standard", "Classic", "Up to 40"],
                    ["extended", "Voyage", "Up to 70"],
                    ["full", "Odyssey", "Up to 100"],
                  ] as const
                ).map(([id, label, hint], i) => (
                  <Choice
                    key={id}
                    label={label}
                    hint={hint}
                    art={<LengthBars level={i + 1} cosmos={i >= 3} />}
                    active={settings.matchLength === id}
                    onClick={() => update({ matchLength: id })}
                  />
                ))}
              </div>
              {settings.matchLength === "escape" &&
                settings.atlas.preset === "sa-nl" &&
                !settings.atlas.cities?.length && (
                  <p className="settings-footnote">Your fifth stop is a world wildcard.</p>
                )}
              {(settings.matchLength === "extended" || settings.matchLength === "full") && (
                <p className="settings-footnote">
                  Leaves Earth for {settings.matchLength === "full" ? "two cosmos rounds" : "a cosmos round"}:
                  planets, moons, stars and galaxies to place by their distance from the Sun.
                </p>
              )}
            </Section>
            <Section
              title="Movement"
              hint="How much you may move around each place. Online, the room's creator sets it for both players."
            >
              <div className="settings-choices three">
                {(
                  [
                    ["moving", "Moving", "Look, zoom and walk"],
                    ["no-move", "No move", "Look and zoom only"],
                    ["nmpz", "NMPZ", "One fixed view"],
                  ] as const
                ).map(([id, label, hint]) => (
                  <Choice
                    key={id}
                    label={label}
                    hint={hint}
                    art={<MovementArt id={id} />}
                    active={settings.movement === id}
                    onClick={() => update({ movement: id })}
                  />
                ))}
              </div>
            </Section>
            <Section title="Duels" hint="How a duel is won, against Grok, a friend on this device or online.">
              <div className="settings-choices two">
                <Choice
                  label="Points race"
                  hint="Highest total wins"
                  art={<DuelArt rule="points" />}
                  active={settings.duelRule === "points"}
                  onClick={() => update({ duelRule: "points" })}
                />
                <Choice
                  label="Health"
                  hint="6,000 health each · lose the gap"
                  art={<DuelArt rule="health" />}
                  active={settings.duelRule === "health"}
                  onClick={() => update({ duelRule: "health" })}
                />
              </div>
              {settings.duelRule === "health" && (
                <p className="settings-footnote">
                  After each place the lower score loses the gap between the two scores. From the fifth
                  place it hits harder each round. First to zero loses.
                </p>
              )}
            </Section>
            <Section title="Choose your map">
              <AtlasPicker
                value={settings.atlas}
                reducedMotion={settings.reducedMotion}
                onChange={(atlas) => update({ atlas })}
              />
            </Section>
          </>
        )}
        {tab === "picture" && (
          <>
            <Section title="Look" hint="The whole app's style. Your choice is saved on this device.">
              <div className="settings-choices two">
                <Choice
                  label="Classic"
                  hint="Dark and colourful · full motion"
                  art={<ThemeSwatch theme="classic" />}
                  active={settings.theme === "classic"}
                  onClick={() => update({ theme: "classic" })}
                />
                <Choice
                  label="Mono"
                  hint="Black and white · drawing-style map"
                  art={<ThemeSwatch theme="mono" />}
                  active={settings.theme === "mono"}
                  onClick={() => update({ theme: "mono" })}
                />
              </div>
            </Section>
            <Section title="Take in the view" hint="Choose how still photographs fit your screen.">
              <div className="settings-choices two">
                <Choice
                  label="Cinematic"
                  hint="Fill the frame · drag to look around"
                  art={<PhotoFitArt fit="cover" />}
                  active={settings.photoFit === "cover"}
                  onClick={() => update({ photoFit: "cover", photoFitChosen: true })}
                />
                <Choice
                  label="Full photograph"
                  hint="Every edge at once · smaller"
                  art={<PhotoFitArt fit="contain" />}
                  active={settings.photoFit === "contain"}
                  onClick={() => update({ photoFit: "contain", photoFitChosen: true })}
                />
              </div>
            </Section>
            <StreetViewSection />
            <div className="settings-switches">
              <Toggle
                label="Show control hints"
                hint="A little guidance while you explore."
                checked={settings.showHints}
                onChange={(showHints) => update({ showHints })}
              />
              <Toggle
                label="Reduce motion"
                hint="Calmer transitions and no camera shake."
                checked={settings.reducedMotion}
                onChange={(reducedMotion) =>
                  update({
                    reducedMotion,
                    cameraShake: reducedMotion ? false : settings.cameraShake,
                  })
                }
              />
              <Toggle
                label="Camera shake"
                hint="A small kick when your result lands."
                checked={settings.cameraShake && !settings.reducedMotion}
                disabled={settings.reducedMotion}
                onChange={(cameraShake) => update({ cameraShake })}
              />
              <Toggle
                label="High contrast"
                hint="Stronger text and interface boundaries."
                checked={settings.highContrast}
                onChange={(highContrast) => update({ highContrast })}
              />
            </div>
            <p className="settings-footnote">
              Use Explore view during a round to hide the map. The timer keeps running.
            </p>
          </>
        )}
        {tab === "sound" && (
          <>
            <div className="settings-switches">
              <Toggle
                label="Sound on"
                hint="Set the mood for your next adventure."
                checked={!settings.muted}
                onChange={(value) => update({ muted: !value })}
              />
            </div>
            {slider("master", "Overall volume", "The volume of everything you hear.")}
            {slider("music", "Atmosphere", "Ambient sound while you explore.")}
            {slider("sfx", "Game sounds", "Pins, countdowns and celebrations.")}
            <div className="settings-switches">
              <MusicSettingsSection
                onOpenPlayer={() => {
                  onClose();
                  music.setOpen(true);
                }}
              />
            </div>
          </>
        )}
        {tab === "profile" && (
          <>
            <Section title="What should we call you?">
              <label className="sr-only" htmlFor="traveler-name">
                Display name
              </label>
              <Input
                id="traveler-name"
                value={settings.displayName}
                maxLength={24}
                autoComplete="nickname"
                onChange={(e) => update({ displayName: e.target.value })}
              />
            </Section>
            <Section title="Build your bot">
              <div className="flex flex-col items-center gap-4">
                <PlayerAvatar
                  id={settings.avatarId}
                  size={88}
                  title={settings.displayName}
                  live
                  track
                />
                <AvatarBuilder
                  value={sanitizeAvatar(settings.avatarId)}
                  onChange={(avatarId) => update({ avatarId })}
                />
              </div>
            </Section>
            {onQuit && (
              <p className="settings-footnote">Your name and avatar update in your next room.</p>
            )}
          </>
        )}
      </div>
      <footer className={cn("settings-footer", confirming && "is-asking")}>
        {confirming && onQuit ? (
          <LeaveConfirm
            bar
            prompt={leave ?? leavePrompt()}
            stayLabel="Stay"
            onStay={stay}
            onLeave={onQuit}
          />
        ) : (
          <>
            <span>
              <Check size={14} />
              <span>
                Saved automatically<small>{atlasLabel(settings.atlas)}</small>
              </span>
            </span>
            <div>
              {onQuit && (
                <Button
                  ref={leaveRef}
                  variant="ghost"
                  aria-label="Leave match"
                  onClick={() => setConfirming(true)}
                >
                  <LogOut size={16} />
                  <span className="hidden sm:inline">Leave</span>
                </Button>
              )}
              <Button onClick={onClose}>{onQuit ? "Back to game" : "Done"}</Button>
            </div>
          </>
        )}
      </footer>
    </ModalShell>
  );
}
/**
 * Whether Street View is on in this tab, and if Google refused the key, why
 * and what to change. A refusal used to be silent: the game quietly fell back
 * to photos, and a reload wiped Google's reason from the console.
 */
function StreetViewSection() {
  const status = streetViewStatus();
  return (
    <Section title="Street View">
      {status.state === "on" ? (
        <p className="settings-footnote mt-0">
          On. Rounds open in Street View where Google has coverage; the Photo switch shows the
          still.
        </p>
      ) : status.state === "no-key" ? (
        <p className="settings-footnote mt-0">
          Not available right now, so every round uses photographs.
        </p>
      ) : (
        <div className="street-view-refused" role="status">
          <p>
            <strong>Off in this tab: Google refused the key.</strong>{" "}
            {explainMapsError(status.reason, window.location.host)}
          </p>
          {status.reason ? <code>{status.reason}</code> : null}
          <button type="button" onClick={retryStreetView}>
            Reload and try again
          </button>
        </div>
      )}
    </Section>
  );
}

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="settings-section">
      <h3>{title}</h3>
      {hint && <p>{hint}</p>}
      <div>{children}</div>
    </section>
  );
}
function Choice({
  label,
  hint,
  art,
  active,
  onClick,
}: {
  label: string;
  hint: string;
  /** A small picture above the label; decoration only. */
  art?: React.ReactNode;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn("settings-choice", active && "selected")}
    >
      {art && (
        <span className="settings-choice-art" aria-hidden="true">
          {art}
        </span>
      )}
      <span>
        {label}
        {active && <Check size={14} />}
      </span>
      <small>{hint}</small>
    </button>
  );
}
function Toggle({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    // The whole row is the target, not just the 46×27 switch.
    <div
      className={cn("settings-toggle", !disabled && "is-clickable", disabled && "opacity-45")}
      onClick={(e) => {
        if (disabled || (e.target as HTMLElement).closest("button")) return;
        onChange(!checked);
      }}
    >
      <span>
        <strong>{label}</strong>
        <small>{hint}</small>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn("settings-switch", checked && "on")}
      >
        <span />
      </button>
    </div>
  );
}
