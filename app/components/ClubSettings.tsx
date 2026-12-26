"use client";

// Coach Admin → Settings: the club's name, initials, slogan, season, crest,
// kit picture, whether results are public, and its teams. Saved to the database and shown on
// every page straight away; an empty box goes back to the default in
// club.config.ts.
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Club, ClubChanges, EditableText, Team } from "@/lib/clubSettings";
import { DEFAULT_TRAINING, EDITABLE, FEATURES, FORMATIONS, KIT_EXTRAS, TEAM_AGES, ageFormat, ageName, kitAspect, slugFor, teamAgeName, teamFormat, teamFormation, type Feature, type KitExtra } from "@/lib/clubSettings";
import { DEFAULT_COLOUR_VARS, PRESET_COLOURS, clubColourVars } from "@/lib/palette";
import FinancePasswords from "./FinancePasswords";
import TrainingDays from "./TrainingDays";
import { BackgroundChoice, PICTURES, preparePicture, type Picture, type PictureSlot } from "./clubPictures";
import FaCodeHelp from "./FaCodeHelp";
import { JoiningScreen, SignInScreen, useClubAccess } from "./ClubAccess";
import { accountKey, keyQuery, rememberCoachKey } from "./coachKey";
import { ToolSkeleton } from "./Skeleton";
import { Group, ICONS, Row, TopBar, useScreens, GateScreen } from "./SettingsUI";
import { haptic } from "@/lib/haptics";
import { ask, toast } from "@/lib/dialog";
import { GateIcon } from "./Icons";

type Snapshot = {
  club: Club;
  defaults: Club;
  changes: ClubChanges;
  crest: { width: number; height: number; updatedAt: string } | null;
  kitImage: { width: number; height: number; updatedAt: string } | null;
  teams: Team[];
  /** The club's own sign-in details on the platform (none on a single-club hub). */
  account: { email: string; sharedPassword?: boolean } | null;
  /** the club's plan in a few words (platform clubs only) */
  plan?: string | null;
  planDetail?: string | null;
};

/** A team being edited: its opponents as one per line, and no slug until it's first saved. */
type TeamDraft = Omit<Team, "opponents"> & { opponentsText: string };

const toDraft = (t: Team): TeamDraft => {
  const { opponents, ...rest } = t;
  return { ...rest, opponentsText: (opponents ?? []).join("\n") };
};

/** The drafts as teams to save, giving each new team a slug from its name. */
function fromDrafts(drafts: TeamDraft[]): Team[] {
  const out: Team[] = [];
  for (const d of drafts) {
    const { opponentsText, ...rest } = d;
    const team: Team = {
      ...rest,
      name: d.name.trim(),
      accent: d.accent.trim() || "⚽",
      squadName: d.squadName?.trim() || undefined,
      faSnippet: d.faSnippet?.trim() || undefined,
      age: d.age || undefined,
      format: d.format || undefined,
      opponents: opponentsText.split("\n").map((o) => o.trim()).filter(Boolean),
    };
    if (!team.opponents?.length) delete team.opponents;
    if (!team.squadName) delete team.squadName;
    if (!team.faSnippet) delete team.faSnippet;
    if (!team.age) delete team.age;
    if (!team.format) delete team.format;
    // a shape its format has (changing the age group can leave one that isn't)
    if (!team.formation || !FORMATIONS[teamFormat(team)].includes(team.formation)) delete team.formation;
    if (!team.archived) delete team.archived;
    if (!team.slug) team.slug = slugFor(team.name, [...drafts.filter((x) => x.slug) as Team[], ...out]);
    out.push(team);
  }
  return out;
}

const FIELDS: { field: EditableText; label: string; hint: string }[] = [
  { field: "name", label: "Club name", hint: "The short name, in headers and page titles." },
  { field: "fullName", label: "Full name", hint: "In footers and descriptions." },
  { field: "initials", label: "Initials", hint: "For tight spaces, like the poster's team label." },
  { field: "slogan", label: "Slogan", hint: "Shown in every footer and on posters." },
  { field: "kitSeason", label: "Season", hint: "The season the kit forms collect sizes for, e.g. 2026/27." },
];


export default function ClubSettings() {
  const router = useRouter();
  const [key, setKey] = useState("");
  const [authed, setAuthed] = useState(false);
  // Settings → Plan, opened up in the App Store app (no prices page there)
  // working out who this is (an account, or a password given earlier) before showing the password box
  const [checking, setChecking] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [draft, setDraft] = useState<ClubChanges>({});
  const [uploading, setUploading] = useState<"crest" | "kit" | null>(null);
  const [teams, setTeams] = useState<TeamDraft[]>([]);
  const [faCodeEditing, setFaCodeEditing] = useState(false);
  // coaches can look; only club admins can change Settings
  const [canAdmin, setCanAdmin] = useState(true);
  // which setting is open (its own screen), or "" for the list
  const { screen: rawScreen, open, close: closeScreen } = useScreens("/admin/settings");
  // old links: Share Your Hub and the finance passwords had screens of their own
  const screen = ({ share: "joining", finance: "signin" } as Record<string, string>)[rawScreen] ?? rawScreen;
  // the club code, for the Joining the Club row
  const access = useClubAccess(authed ? key : "");

  // keepEdits: after uploading a picture, so changes not yet saved stay as they are
  const take = useCallback((data: Snapshot, keepEdits = false) => {
    setSnap(data);
    if (keepEdits) return;
    setDraft(data.changes);
    setTeams(data.teams.map(toDraft));
  }, []);

  const load = useCallback(
    async (adminKey: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/settings?key=${encodeURIComponent(adminKey)}`);
        if (res.status === 401) {
          setError("Incorrect password");
          setAuthed(false);
          return;
        }
        if (!res.ok) throw new Error();
        const data = await res.json();
        take(data);
        setCanAdmin(data.canAdmin !== false);
        setAuthed(true);
      } catch {
        setError("Could not load the settings. Please try again.");
      } finally {
        setLoading(false);
      }
    },
    [take],
  );

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    const urlKey = new URLSearchParams(window.location.search).get("key");
    if (urlKey) {
      setKey(urlKey);
      Promise.resolve(load(urlKey)).finally(() => setChecking(false));
    } else {
      // signed in with an account, or the coach password given earlier: no password box
      accountKey()
        .then(async (k) => {
          if (k) {
            setKey(k);
            await load(k);
          }
        })
        .finally(() => setChecking(false));
    }
  }, [load]);
  // a coach password that worked here opens every other tool too
  useEffect(() => {
    if (authed) rememberCoachKey(key);
  }, [authed, key]);
  /* eslint-enable react-hooks/set-state-in-effect */

  async function send(method: string, body?: unknown, done?: string, opts: { slot?: string; keepEdits?: boolean } = {}) {
    setError(null);
    setNotice(null);
    const slot = opts.slot ? `&slot=${opts.slot}` : "";
    const res = await fetch(`/api/settings?key=${encodeURIComponent(key)}${slot}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? "That didn't save");
    take(data, opts.keepEdits);
    if (done) {
      toast(done);
      haptic();
    }
    // every page picks the new settings up
    router.refresh();
  }

  // Changes save by themselves, a moment after the last one (no Save button):
  // what's typed meanwhile is kept, and the same changes aren't sent twice.
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "savedFading" | "unnamed">("idle");
  const lastSent = useRef("");
  async function autoSave(body: string) {
    lastSent.current = body;
    setSaveState("saving");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/settings?key=${encodeURIComponent(key)}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "That didn't save");
      take(data, true);
      // a new team has its address now
      setTeams((prev) => prev.map((t, i) => (t.slug || data.teams?.[i]?.name !== t.name.trim() ? t : { ...t, slug: data.teams[i].slug })));
      setSaveState("saved");
      // every page picks the new settings up
      router.refresh();
    } catch (e) {
      lastSent.current = "";
      setSaveState("idle");
      setError(e instanceof Error ? e.message : "That didn't save");
    }
  }
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!snap || !canAdmin || faCodeEditing) return;
    const body = JSON.stringify({ changes: draft, teams: fromDrafts(teams) });
    const saved = JSON.stringify({ changes: snap.changes, teams: fromDrafts(snap.teams.map(toDraft)) });
    if (body === saved || body === lastSent.current) return;
    if (teams.some((t) => !t.name.trim())) {
      setSaveState("unnamed");
      return;
    }
    const t = setTimeout(() => autoSave(body), 800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, teams, snap, canAdmin, faCodeEditing]);
  /* eslint-enable react-hooks/set-state-in-effect */
  // "Saved ✓" shows for a moment, then fades away
  useEffect(() => {
    if (saveState !== "saved") return;
    const t = setTimeout(() => setSaveState("savedFading"), 1500);
    return () => clearTimeout(t);
  }, [saveState]);

  // a crest or kit picture with a plain background: both versions, for the coach to pick from
  const [bgPick, setBgPick] = useState<{ slot: PictureSlot; original: Picture; cleaned: Picture } | null>(null);

  // the pictures save straight away, without touching changes not yet saved
  async function uploadPicture(slot: PictureSlot, file: File | undefined, ready?: Picture) {
    if (!file && !ready) return;
    const { name } = PICTURES[slot];
    setUploading(slot);
    try {
      let picture = ready;
      if (!picture) {
        const made = await preparePicture(slot, file!);
        if ("cleaned" in made) {
          setBgPick({ slot, ...made });
          return;
        }
        picture = made.picture;
      }
      setBgPick(null);
      await send("POST", { ...picture, slot }, `New ${name} saved.`, { keepEdits: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : `Could not upload that ${name}`);
    } finally {
      setUploading(null);
    }
  }

  async function resetPicture(slot: PictureSlot) {
    const { name } = PICTURES[slot];
    if (!await ask(`Go back to the default ${name}?`)) return;
    setUploading(slot);
    try {
      await send("DELETE", undefined, `Back to the default ${name}.`, { slot, keepEdits: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : `Could not reset the ${name}`);
    } finally {
      setUploading(null);
    }
  }

  if (!authed || !snap) {
    if (checking) return <ToolSkeleton />;
    return (
      <GateScreen title="Settings">
        <div className="w-full max-w-sm rounded-3xl bg-white p-8 shadow-sm dark:bg-[#1c1c1e]">
          <div className="mb-6 text-center">
            <GateIcon />
            <h1 className="text-xl font-extrabold text-gray-900 dark:text-gray-50">Settings</h1>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Coaches only</p>
          </div>
          <input
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && load(key)}
            placeholder="Enter password"
            className="mb-3 w-full rounded-xl border border-gray-200 px-4 py-3 text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-400 dark:text-gray-50 dark:border-white/15"
          />
          {error && <p className="mb-3 text-center text-sm text-red-600 dark:text-red-400">{error}</p>}
          <button
            onClick={() => load(key)}
            disabled={loading || !key}
            className="w-full cursor-pointer rounded-xl bg-green-600 py-3 font-bold text-white hover:bg-green-700 disabled:opacity-40"
          >
            {loading ? "Loading…" : "Open Settings"}
          </button>
        </div>
      </GateScreen>
    );
  }

  const { defaults, club } = snap;
  const value = (f: EditableText) => draft[f] ?? "";
  const shown = (f: EditableText) => (draft[f]?.trim() ? draft[f]!.trim() : defaults[f]);
  const publicResults = draft.publicResults ?? defaults.publicResults;

  // the settings that open on their own screen, by their # (useScreens)
  const SCREENS: Record<string, string> = {
    joining: "Joining the Club",
    details: "Club Details",
    colour: "Club Colour",
    crest: "Club Crest",
    kit: "Kit",
    teams: "Teams",
    parts: "Parts of the Hub",
    signin: "Sign-In & Passwords",
  };
  // screens whose changes save a moment after they're made (pictures and passwords save as they go)
  const EDITS = ["details", "colour", "teams", "parts", "kit"];
  const kitExtras = draft.kitExtras ?? defaults.kitExtras ?? [];
  const liveTeams = teams.filter((t) => !t.archived).length;

  return (
    // the page previews the colour being picked, before it's saved
    <main
      className="themed min-h-screen bg-[#f2f2f7] dark:bg-black dark:text-gray-50 pb-16"
      style={(draft.colour ? clubColourVars(draft.colour) : DEFAULT_COLOUR_VARS) as React.CSSProperties}
    >
      {screen && SCREENS[screen] ? (
        <>
          <TopBar title={SCREENS[screen]} onBack={closeScreen} />
          <div className="mx-auto max-w-xl px-4">
            {/* who can change what on Joining and Sign-In is said there, item by item */}
            {!canAdmin && !["joining", "signin"].includes(screen) && (
              <div className="mt-4">
                <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-400/10 dark:text-amber-300">
                  You can look, but only a <strong>club admin</strong> can change Settings.
                </p>
              </div>
            )}
            {error && <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-400/10 dark:text-red-300">{error}</p>}
            {notice && <p className="mt-4 rounded-xl bg-green-50 px-4 py-3 text-sm text-green-800 dark:bg-green-400/10 dark:text-green-300">{notice}</p>}
            {["details", "colour", "crest"].includes(screen) && (
              <>
                {/* Preview: the home page's banner with the details as they'll show */}
                <div className="relative mt-4 overflow-hidden rounded-3xl bg-[var(--club-night)] px-6 py-8 text-center text-white shadow-lg">
                  <div
                    className="absolute inset-0 bg-cover bg-top opacity-70"
                    style={{ backgroundImage: "url(/poster/brush-background.jpg)", filter: "var(--club-brush-filter)" }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-b from-green-950/30 via-transparent to-green-950/80" />
                  <div className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={club.crest.src} alt={club.crest.alt} className="mx-auto mb-3 h-24 w-auto" />
                    <p className="text-3xl font-black uppercase tracking-wide">{shown("name")}</p>
                    <p className="mt-1 text-sm font-bold uppercase tracking-widest text-[var(--club-bright)]">Team Hub</p>
                    <p className="mt-3 inline-block rounded-full border border-white/25 bg-black/30 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-green-100">
                      {shown("kitSeason")} season
                    </p>
                    <p className="mt-4 text-sm font-bold uppercase text-[var(--club-bright)]">{shown("slogan")}</p>
                    <p className="mt-1 text-xs text-gray-400">{shown("fullName")}</p>
                  </div>
                </div>
                <p className="mt-2 text-center text-xs text-gray-400">Preview of the top of the home page</p>
              </>
            )}
            {screen === "joining" && <JoiningScreen adminKey={key} clubName={shown("name")} />}
            {screen === "colour" && (
              <>
                {/* Colour */}
                <section className="mt-4 rounded-3xl bg-white p-5 shadow-sm dark:bg-[#1c1c1e]">
                  <h2 className="font-extrabold text-gray-900 dark:text-gray-50">Club Colour</h2>
                  <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                    The hub&apos;s buttons, banners and highlights take this colour. This page shows it as
                    you pick.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      onClick={() =>
                        setDraft((d) => {
                          const next = { ...d };
                          delete next.colour;
                          return next;
                        })
                      }
                      className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-semibold ${
                        !draft.colour ? "border-gray-900 ring-2 ring-gray-900" : "border-gray-200 dark:border-white/15"
                      }`}
                    >
                      <span className="h-5 w-5 rounded-full" style={{ background: "#16a34a" }} />
                      Hub green
                    </button>
                    {PRESET_COLOURS.filter((p) => p.name !== "Green").map((p) => (
                      <button
                        key={p.hex}
                        onClick={() => setDraft((d) => ({ ...d, colour: p.hex }))}
                        className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-semibold ${
                          draft.colour === p.hex ? "border-gray-900 ring-2 ring-gray-900" : "border-gray-200 dark:border-white/15"
                        }`}
                      >
                        <span className="h-5 w-5 rounded-full" style={{ background: p.hex }} />
                        {p.name}
                      </button>
                    ))}
                    <label className="flex cursor-pointer items-center gap-2 rounded-full border border-gray-200 px-3 py-1.5 text-sm font-semibold dark:border-white/15">
                      <input
                        type="color"
                        value={draft.colour ?? "#16a34a"}
                        onChange={(e) => setDraft((d) => ({ ...d, colour: e.target.value }))}
                        className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
                      />
                      Your own
                    </label>
                  </div>
                </section>
              </>
            )}
            {screen === "crest" && (
              <>
                {/* Crest */}
                <section className="mt-4 rounded-3xl bg-white p-5 shadow-sm dark:bg-[#1c1c1e]">
                  <h2 className="font-extrabold text-gray-900 dark:text-gray-50">Club Crest</h2>
                  <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                    A PNG with a see-through background looks best; if yours has a plain background, the
                    hub offers to take it off. It&apos;s also used for the home-screen icon when someone
                    saves the hub to their phone.
                  </p>
                  <div className="mt-4 flex flex-wrap items-center gap-4">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={club.crest.src}
                      alt=""
                      className="h-20 w-20 rounded-2xl border border-gray-100 bg-gray-50 object-contain p-1.5 dark:bg-white/5 dark:border-white/10"
                    />
                    <label className="cursor-pointer rounded-xl bg-green-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-green-700">
                      {uploading === "crest" ? "Uploading…" : snap.crest ? "Change Crest" : "Upload Crest"}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        disabled={!!uploading}
                        onChange={(e) => {
                          uploadPicture("crest", e.target.files?.[0]);
                          e.target.value = "";
                        }}
                      />
                    </label>
                    {snap.crest && bgPick?.slot !== "crest" && (
                      <button
                        onClick={() => resetPicture("crest")}
                        disabled={!!uploading}
                        className="cursor-pointer text-sm font-semibold text-gray-500 hover:text-red-600 disabled:opacity-40 dark:text-gray-400"
                      >
                        Use Default Crest
                      </button>
                    )}
                  </div>
                  {/* the crest had a plain background: with it taken off, or as it was */}
                  {bgPick?.slot === "crest" && (
                    <BackgroundChoice
                      what="crest"
                      pick={bgPick}
                      busy={!!uploading}
                      onPick={(pic) => uploadPicture("crest", undefined, pic)}
                      onCancel={() => setBgPick(null)}
                    />
                  )}
                </section>
              </>
            )}
            {screen === "kit" && (
              <>
                {/* Kit picture */}
                <section className="mt-4 rounded-3xl bg-white p-5 shadow-sm dark:bg-[#1c1c1e]">
                  <h2 className="font-extrabold text-gray-900 dark:text-gray-50">Kit Picture</h2>
                  <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                    Shown on the Kit page, so parents can see the kit they&apos;re choosing sizes for. A wide
                    design works best; if it&apos;s on a plain or shaded background, the hub offers to take that off.
                  </p>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={club.kitImage.src}
                    alt=""
                    className="mt-4 w-full max-w-sm rounded-2xl border border-gray-100 bg-[var(--club-night)] object-contain dark:border-white/10"
                    style={{ aspectRatio: kitAspect(club.kitImage) }}
                  />
                  <div className="mt-3 flex flex-wrap items-center gap-4">
                    <label className="cursor-pointer rounded-xl bg-green-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-green-700">
                      {uploading === "kit" ? "Uploading…" : snap.kitImage ? "Change Kit Picture" : "Upload Kit Picture"}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        disabled={!!uploading}
                        onChange={(e) => {
                          uploadPicture("kit", e.target.files?.[0]);
                          e.target.value = "";
                        }}
                      />
                    </label>
                    {snap.kitImage && bgPick?.slot !== "kit" && (
                      <button
                        onClick={() => resetPicture("kit")}
                        disabled={!!uploading}
                        className="cursor-pointer text-sm font-semibold text-gray-500 hover:text-red-600 disabled:opacity-40 dark:text-gray-400"
                      >
                        Use Default Picture
                      </button>
                    )}
                  </div>
                  {/* the kit picture had a plain or shaded background: with it taken off, or as it was */}
                  {bgPick?.slot === "kit" && (
                    <BackgroundChoice
                      what="kit picture"
                      pick={bgPick}
                      wide
                      busy={!!uploading}
                      onPick={(pic) => uploadPicture("kit", undefined, pic)}
                      onCancel={() => setBgPick(null)}
                    />
                  )}
                </section>
                {/* the kit form's items beyond shirt, shorts and socks */}
                <section className="mt-4 rounded-3xl bg-white p-5 shadow-sm dark:bg-[#1c1c1e]">
                  <h2 className="font-extrabold text-gray-900 dark:text-gray-50">Kit Items</h2>
                  <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                    Every kit form asks for a shirt, shorts and socks. Switch on anything else parents should
                    send a size for; they can also choose &ldquo;Not needed&rdquo;.
                  </p>
                  <div className="mt-2 flex flex-col divide-y divide-gray-100 dark:divide-white/10">
                    {(Object.keys(KIT_EXTRAS) as KitExtra[]).map((e) => (
                      <Toggle
                        key={e}
                        label={`${KIT_EXTRAS[e].emoji} ${KIT_EXTRAS[e].label}`}
                        hint="Sizes 4XS to S, as for the shirt."
                        on={kitExtras.includes(e)}
                        onChange={(on) =>
                          setDraft((d) => {
                            const now = d.kitExtras ?? defaults.kitExtras ?? [];
                            const next = (Object.keys(KIT_EXTRAS) as KitExtra[]).filter((x) => (x === e ? on : now.includes(x)));
                            return { ...d, kitExtras: next };
                          })
                        }
                      />
                    ))}
                  </div>
                </section>
              </>
            )}
            {screen === "details" && (
              <>
                {/* Identity */}
                <section className="mt-4 rounded-3xl bg-white p-5 shadow-sm dark:bg-[#1c1c1e]">
                  <h2 className="font-extrabold text-gray-900 dark:text-gray-50">Club Details</h2>
                  <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Leave a box empty to use the default shown in it.</p>
                  <div className="mt-4 flex flex-col gap-4">
                    {FIELDS.map(({ field, label, hint }) => (
                      <label key={field} className="block">
                        <span className="text-sm font-bold text-gray-800 dark:text-gray-100">{label}</span>
                        <input
                          value={value(field)}
                          maxLength={EDITABLE[field]}
                          placeholder={defaults[field]}
                          onChange={(e) => setDraft((d) => ({ ...d, [field]: e.target.value }))}
                          className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-400 dark:text-gray-50 dark:border-white/15"
                        />
                        <span className="mt-1 block text-xs text-gray-400">{hint}</span>
                      </label>
                    ))}
                  </div>
                </section>
              </>
            )}
            {screen === "parts" && (
              <>
                {/* Which parts of the hub the club uses */}
                <section className="mt-4 rounded-3xl bg-white p-5 shadow-sm dark:bg-[#1c1c1e]">
                  <h2 className="font-extrabold text-gray-900 dark:text-gray-50">Parts of the Hub</h2>
                  <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                    Switch off anything the club doesn&apos;t use: it leaves the home page and Coach Admin,
                    and nothing saved in it is lost.
                  </p>
                  <div className="mt-4 flex flex-col divide-y divide-gray-100 dark:divide-white/10">
                    <Toggle
                      label="Results for Parents"
                      hint="Scores, league tables and top scorers. Turn off for non-competitive football; coaches still log every game."
                      on={publicResults}
                      onChange={(on) => setDraft((d) => ({ ...d, publicResults: on }))}
                    />
                    {(Object.keys(FEATURES) as Feature[]).map((f) => (
                      <Toggle
                        key={f}
                        label={FEATURES[f].label}
                        hint={FEATURES[f].hint}
                        on={draft.features?.[f] ?? defaults.features[f]}
                        onChange={(on) => setDraft((d) => ({ ...d, features: { ...d.features, [f]: on } }))}
                      />
                    ))}
                  </div>
                </section>
              </>
            )}
            {screen === "teams" && (
              <>
                <TeamsEditor
                  teams={teams}
                  setTeams={setTeams}
                  initials={shown("initials")}
                  adminKey={key}
                  onFaCodeEditing={setFaCodeEditing}
                />
              </>
            )}
            {screen === "signin" && (
              <SignInScreen adminKey={key}>
                {canAdmin && snap.account && (
                  <AccountSection
                    email={snap.account.email}
                    sharedPassword={snap.account.sharedPassword !== false}
                    adminKey={key}
                    onPasswordChanged={(next) => {
                      // stay signed in with the new password
                      setKey(next);
                      const url = new URL(window.location.href);
                      url.searchParams.set("key", next);
                      window.history.replaceState(null, "", url);
                    }}
                  />
                )}
                {canAdmin && snap.club.features.financialAdmin && (
                  <FinancePasswords adminKey={key} teams={snap.teams.filter((t) => !t.archived)} />
                )}
                {!canAdmin && (
                  <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-400/10 dark:text-amber-300">
                    Only a <strong>club admin</strong> can change the club&apos;s passwords.
                  </p>
                )}
              </SignInScreen>
            )}
            {EDITS.includes(screen) && canAdmin && (
              // how the changes are getting on: they save by themselves
              <p
                aria-live="polite"
                className={`pointer-events-none fixed left-1/2 top-[calc(max(0.75rem,env(safe-area-inset-top))+3.5rem)] z-40 w-max max-w-[90vw] -translate-x-1/2 rounded-full px-4 py-1.5 text-sm font-semibold shadow-md transition-opacity ${
                  saveState === "idle" || saveState === "savedFading" ? "opacity-0" : "opacity-100"
                } ${saveState === "unnamed" ? "bg-amber-50 text-amber-800 dark:bg-amber-400/15 dark:text-amber-200" : "bg-white text-gray-600 dark:bg-[#1c1c1e] dark:text-gray-300"}`}
              >
                {saveState === "saving" ? "Saving…" : saveState === "saved" || saveState === "savedFading" ? "Saved ✓" : saveState === "unnamed" ? "Give the new team a name to save it" : "\u00a0"}
              </p>
            )}
          </div>
        </>
      ) : (
        <>
          <TopBar title="Club Settings" href={`/admin${keyQuery(key)}`} />
          <div className="mx-auto max-w-xl px-4">
            <div className="flex flex-col items-center pb-4 pt-2 text-center">
              {/* the crest on a card like the rows below, rather than a dark block on the light page */}
              <span className="grid h-24 w-24 place-items-center rounded-3xl bg-white p-3 shadow-sm ring-1 ring-black/5 dark:bg-[#1c1c1e] dark:ring-white/10">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={club.crest.src} alt={club.crest.alt} className="max-h-full max-w-full object-contain" />
              </span>
              <h1 className="mt-4 text-3xl font-semibold text-gray-900 dark:text-gray-50">{shown("name")}</h1>
              <p className="mt-0.5 text-sm text-gray-500 dark:text-gray-400">{shown("fullName")}</p>
            </div>
            {!canAdmin && (
              <div className="mt-4">
                <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-400/10 dark:text-amber-300">
                  You can look, but only a <strong>club admin</strong> can change Settings.
                </p>
              </div>
            )}
            {error && <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-400/10 dark:text-red-300">{error}</p>}
            {notice && <p className="mt-4 rounded-xl bg-green-50 px-4 py-3 text-sm text-green-800 dark:bg-green-400/10 dark:text-green-300">{notice}</p>}

            <Group>
              <Row icon={ICONS.share} label="Joining the Club" detail={access.snap?.code} onClick={() => open("joining")} />
              <Row icon={ICONS.lock} label="Sign-In & Passwords" onClick={() => open("signin")} />
            </Group>

            <Group>
              <Row icon={ICONS.tag} label="Club Details" detail={shown("name")} onClick={() => open("details")} />
              <Row icon={ICONS.palette} label="Club Colour" onClick={() => open("colour")} />
              <Row icon={ICONS.crest} label="Club Crest" onClick={() => open("crest")} />
              <Row icon={ICONS.shirt} label="Kit" onClick={() => open("kit")} />
            </Group>

            <Group>
              <Row icon={ICONS.team} label="Teams" detail={String(liveTeams)} onClick={() => open("teams")} />
              <Row icon={ICONS.grid} label="Parts of the Hub" onClick={() => open("parts")} />
            </Group>

            {/* a club on the platform: its free trial or plan (app/plans) */}
            {canAdmin && snap.plan && (
              <Group>
                <Row icon={ICONS.money} label="Plan" detail={snap.plan} href="/plans" />
              </Group>
            )}


          </div>
        </>
      )}
    </main>
  );
}

// The teams: each one's name, emoji, poster name, FA Full-Time code and league
// opponents. A team can be archived (hidden everywhere, its data kept) and
// brought back, but never deleted.
/** A team's training: each day it trains, with start and end times. */
/** Offer a picture with its background taken off, or as it was uploaded; the coach taps one to save it. */

function TeamsEditor({
  teams,
  setTeams,
  initials,
  adminKey,
  onFaCodeEditing,
}: {
  adminKey: string;
  teams: TeamDraft[];
  setTeams: (update: (teams: TeamDraft[]) => TeamDraft[]) => void;
  initials: string;
  onFaCodeEditing: (editing: boolean) => void;
}) {
  // an archived team being deleted for good (DeleteTeam)
  const [deleting, setDeleting] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const active = teams.map((t, i) => ({ t, i })).filter(({ t }) => !t.archived);
  const archived = teams.map((t, i) => ({ t, i })).filter(({ t }) => t.archived);

  const change = (i: number, patch: Partial<TeamDraft>) =>
    setTeams((all) => all.map((t, n) => (n === i ? { ...t, ...patch } : t)));
  const move = (i: number, by: number) =>
    setTeams((all) => {
      const order = all.map((t, n) => ({ t, n })).filter(({ t }) => !t.archived).map(({ n }) => n);
      const at = order.indexOf(i);
      const other = order[at + by];
      if (other === undefined) return all;
      const next = [...all];
      [next[i], next[other]] = [next[other], next[i]];
      return next;
    });
  const add = () => {
    setTeams((all) => [...all, { slug: "", name: "", accent: "⚽", opponentsText: "" }]);
    setOpen(teams.length);
  };

  const input =
    "mt-1 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-400 dark:text-gray-50 dark:border-white/15";

  return (
    <section className="mt-4 rounded-3xl bg-white p-5 shadow-sm dark:bg-[#1c1c1e]">
      <h2 className="font-extrabold text-gray-900 dark:text-gray-50">Teams</h2>
      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
        Each team gets its own kit form, stats, match and training logs, training plan and subs.
        Archiving a team hides it everywhere but keeps all its data.
      </p>

      <div className="mt-4 flex flex-col gap-3">
        {active.map(({ t, i }, pos) => (
          <div key={t.slug || `new-${i}`} className="rounded-2xl border border-gray-200 dark:border-white/15">
            <div className="flex items-center gap-2 px-3 py-2.5">
              <span className="text-2xl">{t.accent || "⚽"}</span>
              <button
                onClick={() => setOpen(open === i ? null : i)}
                className="min-w-0 flex-1 cursor-pointer truncate text-left font-bold text-gray-900 dark:text-gray-50"
              >
                {t.name.trim() || "New team"}
                {!t.slug && (
                  <span className="ml-2 rounded-full bg-green-100 px-2 py-0.5 text-xs font-bold text-green-800 dark:text-green-300 dark:bg-green-400/15">
                    New
                  </span>
                )}
              </button>
              <button
                onClick={() => move(i, -1)}
                disabled={pos === 0}
                aria-label={`Move ${t.name} up`}
                className="h-8 w-8 cursor-pointer rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-30 dark:text-gray-400 dark:hover:bg-white/10"
              >
                ↑
              </button>
              <button
                onClick={() => move(i, 1)}
                disabled={pos === active.length - 1}
                aria-label={`Move ${t.name} down`}
                className="h-8 w-8 cursor-pointer rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-30 dark:text-gray-400 dark:hover:bg-white/10"
              >
                ↓
              </button>
              <button
                onClick={() => setOpen(open === i ? null : i)}
                className="cursor-pointer rounded-lg px-2 py-1 text-sm font-semibold text-green-700 hover:bg-green-50 dark:text-green-400 dark:hover:bg-green-400/15"
              >
                {open === i ? "Done" : "Edit"}
              </button>
            </div>

            {open === i && (
              <div className="flex flex-col gap-3 border-t border-gray-100 px-3 pb-4 pt-3 dark:border-white/10">
                <div className="flex gap-3">
                  <label className="w-20 shrink-0">
                    <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Emoji</span>
                    <input
                      value={t.accent}
                      maxLength={8}
                      onChange={(e) => change(i, { accent: e.target.value })}
                      className={`${input} text-center text-xl`}
                    />
                  </label>
                  <label className="min-w-0 flex-1">
                    <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Team name</span>
                    <input
                      value={t.name}
                      maxLength={30}
                      placeholder="e.g. Under 9s Reds"
                      onChange={(e) => change(i, { name: e.target.value })}
                      className={input}
                    />
                  </label>
                </div>
                <label>
                  <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Name on posters</span>
                  <input
                    value={t.squadName ?? ""}
                    maxLength={30}
                    placeholder={t.name || "e.g. U9s Reds"}
                    onChange={(e) => change(i, { squadName: e.target.value })}
                    className={input}
                  />
                  <span className="mt-1 block text-xs text-gray-400">
                    Shown after the initials: “{initials} {t.squadName?.trim() || t.name.trim() || "U9s Reds"}”.
                  </span>
                </label>
                <label>
                  <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Age group</span>
                  <select
                    value={t.age ?? ""}
                    onChange={(e) => {
                      const age = Number(e.target.value);
                      change(i, { age, format: ageFormat(age) });
                    }}
                    className={input}
                  >
                    {/* saved before teams had a year: what it plays now, until one is picked */}
                    {!t.age && (
                      <option value="" disabled>
                        Pick the year ({teamAgeName(t)} · {teamFormat(t)})
                      </option>
                    )}
                    {TEAM_AGES.map((age) => (
                      <option key={age} value={age}>
                        {ageName(age)} · {ageFormat(age)}
                      </option>
                    ))}
                  </select>
                  <span className="mt-1 block text-xs text-gray-400">
                    The Training Hub shows this team&apos;s players the guide, quiz and challenges for their age group — change it here and it changes there.
                  </span>
                </label>
                {FORMATIONS[teamFormat(t)].length > 1 && (
                  <label>
                    <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Formation</span>
                    <select
                      value={teamFormation(t)}
                      onChange={(e) => change(i, { formation: e.target.value })}
                      className={input}
                    >
                      {FORMATIONS[teamFormat(t)].map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                    <span className="mt-1 block text-xs text-gray-400">
                      The shape this team&apos;s players learn in the Training Hub: its positions, tactical guide and quiz. Players can&apos;t change it.
                    </span>
                  </label>
                )}
                <TrainingDays training={t.training ?? DEFAULT_TRAINING} onChange={(training) => change(i, { training })} input={input} />
                <div>
                  <label>
                    <span className="text-xs font-bold text-gray-700 dark:text-gray-200">FA Full-Time code (optional)</span>
                    <input
                      value={t.faSnippet ?? ""}
                      inputMode="numeric"
                      maxLength={15}
                      placeholder="e.g. 460765991"
                      onFocus={() => onFaCodeEditing(true)}
                      onBlur={() => onFaCodeEditing(false)}
                      onChange={(e) => change(i, { faSnippet: e.target.value.replace(/\D/g, "") })}
                      className={input}
                    />
                  </label>
                  <FaCodeHelp />
                  {t.faSnippet && (
                    <Toggle
                      label="Remind coaches to send results"
                      hint="An alert three hours after kick-off if a game's score hasn't been marked as sent to Full-Time. Coaches choose how results are sent, or not at all, in the Match Log."
                      on={!t.faRemindersOff}
                      onChange={(on) => change(i, { faRemindersOff: on ? undefined : true })}
                    />
                  )}
                </div>
                <label>
                  <span className="text-xs font-bold text-gray-700 dark:text-gray-200">League opponents (optional)</span>
                  <textarea
                    value={t.opponentsText}
                    rows={4}
                    placeholder={"One team per line, exactly as Full-Time names them"}
                    onChange={(e) => change(i, { opponentsText: e.target.value })}
                    className={input}
                  />
                  <span className="mt-1 block text-xs text-gray-400">
                    So fixtures can be picked from a list. Leave empty for a free-text box.
                  </span>
                </label>
                <div className="flex justify-end">
                  {t.slug ? (
                    <button
                      onClick={async () => {
                        if (active.length === 1) return toast("Keep at least one team.", "error");
                        if (await ask(`Archive ${t.name}? It disappears from every page, but its data is kept and you can bring it back.`)) {
                          change(i, { archived: true });
                          setOpen(null);
                        }
                      }}
                      className="cursor-pointer text-sm font-semibold text-gray-500 hover:text-red-600 dark:text-gray-400"
                    >
                      Archive Team
                    </button>
                  ) : (
                    <button
                      onClick={() => {
                        setTeams((all) => all.filter((_, n) => n !== i));
                        setOpen(null);
                      }}
                      className="cursor-pointer text-sm font-semibold text-gray-500 hover:text-red-600 dark:text-gray-400"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>

      <button
        onClick={add}
        className="mt-3 w-full cursor-pointer rounded-2xl border-2 border-dashed border-gray-300 py-3 text-sm font-bold text-gray-600 hover:border-green-400 hover:text-green-700 dark:text-gray-300 dark:border-white/20"
      >
        + Add Team
      </button>

      {archived.length > 0 && (
        <div className="mt-4">
          <p className="text-xs font-semibold uppercase tracking-widest text-gray-400">Archived</p>
          <div className="mt-2 flex flex-col gap-2">
            {archived.map(({ t, i }) => (
              <div key={t.slug} className="flex items-center gap-2 rounded-xl bg-gray-50 px-3 py-2 dark:bg-white/5">
                <span className="text-xl opacity-60">{t.accent}</span>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-500 dark:text-gray-400">{t.name}</span>
                <button
                  onClick={() => change(i, { archived: false })}
                  className="cursor-pointer text-sm font-semibold text-green-700 hover:text-green-800 dark:text-green-400"
                >
                  Bring Back
                </button>
                <button
                  onClick={() => setDeleting(t.slug)}
                  className="cursor-pointer text-sm font-semibold text-red-600 hover:text-red-700 dark:text-red-400"
                >
                  Delete
                </button>
              </div>
            ))}
            {deleting && (
              <DeleteTeam
                slug={deleting}
                adminKey={adminKey}
                onClose={() => setDeleting(null)}
                onDeleted={() => {
                  setTeams((ts) => ts.filter((x) => x.slug !== deleting));
                  setDeleting(null);
                }}
              />
            )}
          </div>
        </div>
      )}
    </section>
  );
}

// One on/off row in Parts of the Hub.
function Toggle({
  label,
  hint,
  on,
  onChange,
}: {
  label: string;
  hint: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 py-3">
      <span className="min-w-0 flex-1">
        <span className="block font-bold text-gray-900 dark:text-gray-50">{label}</span>
        <span className="mt-0.5 block text-sm text-gray-500 dark:text-gray-400">{hint}</span>
      </span>
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span
        aria-hidden
        className="relative mt-1 h-7 w-12 shrink-0 rounded-full bg-gray-300 transition-colors after:absolute after:left-1 after:top-1 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:bg-green-600 peer-checked:after:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-green-400 dark:bg-white/20"
      />
    </label>
  );
}

// The club's contact email (where password resets go) and its coach password.
// Saved on their own, so they don't touch unsaved changes above.
function AccountSection({
  email,
  sharedPassword,
  adminKey,
  onPasswordChanged,
}: {
  email: string;
  /** a shared coach password in use: false when coaches sign in only with their own accounts */
  sharedPassword: boolean;
  adminKey: string;
  onPasswordChanged: (password: string) => void;
}) {
  const [newEmail, setNewEmail] = useState(email);
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [busy, setBusy] = useState<"email" | "password" | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(kind: "email" | "password") {
    setMessage(null);
    if (kind === "password" && password !== password2) {
      return setMessage({ ok: false, text: "The two passwords don't match." });
    }
    setBusy(kind);
    try {
      const res = await fetch(`/api/settings?key=${encodeURIComponent(adminKey)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: kind === "email" ? { email: newEmail } : { password } }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "That didn't save");
      if (kind === "password") {
        onPasswordChanged(password);
        setPassword("");
        setPassword2("");
        setMessage(null);
        toast("Password changed. Share the new one with your coaches.");
      } else {
        setMessage(null);
        toast("Email saved.");
      }
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : "That didn't save" });
    } finally {
      setBusy(null);
    }
  }

  const input =
    "mt-1 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-400 dark:text-gray-50 dark:border-white/15";
  const button =
    "mt-2 cursor-pointer rounded-xl bg-gray-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-black disabled:opacity-40 dark:hover:bg-gray-200 dark:bg-white dark:text-gray-900";
  return (
    <section className="mt-4 rounded-3xl bg-white p-5 shadow-sm dark:bg-[#1c1c1e]">
      <h2 className="font-extrabold text-gray-900 dark:text-gray-50">Club Admin Sign-In</h2>
      <label className="mt-4 block">
        <span className="text-sm font-bold text-gray-800 dark:text-gray-100">Club email</span>
        <input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} className={input} />
        <span className="mt-1 block text-xs text-gray-400">Password reset links are sent here.</span>
      </label>
      <button onClick={() => save("email")} disabled={busy !== null || newEmail.trim() === email} className={button}>
        {busy === "email" ? "Saving…" : "Save Email"}
      </button>
      {!sharedPassword ? (
        <p className="mt-5 border-t border-gray-100 pt-4 text-sm text-gray-500 dark:border-white/10 dark:text-gray-400">
          There&apos;s no shared coach password: everyone signs in with their own email, and you choose who&apos;s a coach in Members.
        </p>
      ) : (
      <div className="mt-5 border-t border-gray-100 pt-4 dark:border-white/10">
        <span className="text-sm font-bold text-gray-800 dark:text-gray-100">Change the coach password</span>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="New password (8+ characters)" autoComplete="new-password" className={input} />
        <input type="password" value={password2} onChange={(e) => setPassword2(e.target.value)} placeholder="New password again" autoComplete="new-password" className={`${input} mt-2`} />
        <button onClick={() => save("password")} disabled={busy !== null || password.length < 8} className={button}>
          {busy === "password" ? "Changing…" : "Change Password"}
        </button>
      </div>
      )}
      {message && (
        <p className={`mt-3 rounded-xl px-3 py-2 text-sm ${message.ok ? "bg-green-50 text-green-800 dark:bg-green-400/10 dark:text-green-300" : "bg-red-50 text-red-700 dark:bg-red-400/10 dark:text-red-300"}`}>
          {message.text}
        </p>
      )}
    </section>
  );
}


/**
 * Deleting an archived team for good (app/api/teams/delete): what goes, and
 * the team's name typed to confirm.
 */
function DeleteTeam({ slug, adminKey, onClose, onDeleted }: { slug: string; adminKey: string; onClose: () => void; onDeleted: () => void }) {
  const [info, setInfo] = useState<{ name: string; footprint: { games: number; sessions: number; players: number; kitSizes: number; kitRequests: number; finances: boolean; plan: boolean } } | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetch(`/api/teams/delete?key=${encodeURIComponent(adminKey)}&team=${encodeURIComponent(slug)}`, { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (r.ok) setInfo(d);
        else setError(d.error ?? "Couldn't check the team");
      })
      .catch(() => setError("Couldn't check the team"));
  }, [slug, adminKey]);
  async function remove() {
    setBusy(true);
    setError(null);
    const r = await fetch(`/api/teams/delete?key=${encodeURIComponent(adminKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ team: slug, confirm: typed }),
    }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (r?.ok) onDeleted();
    else setError(d.error ?? "That didn't delete — try again");
  }
  const f = info?.footprint;
  const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
  const parts = f
    ? [
        f.games && n(f.games, "game"),
        f.sessions && n(f.sessions, "training session"),
        f.players && `${n(f.players, "player")} (with their photos and medical notes, and off their parents' lists)`,
        f.kitSizes && n(f.kitSizes, "kit size form"),
        f.kitRequests && n(f.kitRequests, "kit request"),
        f.plan && "its training plan",
        f.finances && "its Finances records (subs, payments and spending)",
      ].filter(Boolean)
    : [];
  const matches = !!info && typed.trim().toLowerCase() === info.name.trim().toLowerCase();
  return (
    <div className="mt-2 rounded-2xl border-2 border-red-200 bg-red-50 p-4 dark:border-red-400/30 dark:bg-red-400/10">
      {!info ? (
        <p className="text-sm text-gray-600 dark:text-gray-300">{error ?? "Checking…"}</p>
      ) : (
        <>
          <p className="font-bold text-red-800 dark:text-red-200">Delete {info.name} for good?</p>
          <p className="mt-1 text-sm text-red-800 dark:text-red-200">
            {parts.length ? <>This deletes {parts.join(", ")}.</> : "It has nothing saved yet."} It can&apos;t be undone.
          </p>
          <label className="mt-3 block">
            <span className="text-sm font-semibold text-gray-800 dark:text-gray-100">Type <strong>{info.name}</strong> to confirm</span>
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              className="mt-1 w-full rounded-xl border border-red-200 bg-white px-3 py-2.5 text-gray-900 focus:outline-none focus:ring-2 focus:ring-red-400 dark:border-red-400/30 dark:bg-transparent dark:text-gray-50"
            />
          </label>
          {error && <p className="mt-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
          <div className="mt-3 flex gap-2">
            <button onClick={remove} disabled={!matches || busy} className="cursor-pointer rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-40">
              {busy ? "Deleting…" : "Delete for Good"}
            </button>
            <button onClick={onClose} disabled={busy} className="cursor-pointer rounded-xl px-4 py-2.5 text-sm font-semibold text-gray-600 dark:text-gray-300">
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  );
}
