"use client";

// Brings a coach's teams' fixtures in from FA Full-Time in the background,
// whichever page they open the app on. Some leagues only show games a week
// ahead and Full-Time blocks servers, so it has to be a coach's own device
// (faSyncRun.ts): this saves them having to open the Match Log for it. A few
// seconds after the app opens or comes back to the front, one team at a time,
// and only a team this device hasn't synced for a few hours.
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { SESSION_KEY } from "@/lib/access";
import { useClub } from "./ClubProvider";
import { lastSync, syncTeam } from "./faSyncRun";

const EVERY_MS = 3 * 60 * 60 * 1000;
const AFTER_MS = 4000;
// these sync their own teams as they're opened, and show how it went
const SYNC_THEMSELVES = /^\/admin\/(stats\/matches|fixtures)$/;

export default function FaAutoSync({ teams }: { teams: { slug: string; code: string }[] }) {
  const club = useClub();
  const router = useRouter();
  const path = usePathname();
  const pathNow = useRef(path);
  useEffect(() => {
    pathNow.current = path;
  }, [path]);
  // the layout makes these afresh each time it's drawn: only a real change matters
  const wanted = JSON.stringify([teams, [club.faClubName, club.name, club.fullName]]);

  useEffect(() => {
    const [list, names] = JSON.parse(wanted) as [{ slug: string; code: string }[], string[]];
    let stopped = false;
    let going = false;
    let timer: number | undefined;
    const syncAll = async () => {
      if (going) return;
      going = true;
      let changed = false;
      for (const { slug, code } of list) {
        if (stopped || document.hidden || SYNC_THEMSELVES.test(pathNow.current)) break;
        const last = lastSync(slug, code);
        if (last && Date.now() - last.at < EVERY_MS) continue;
        const { result } = await syncTeam(slug, code, names, SESSION_KEY);
        if (result.added || result.updated) changed = true;
      }
      going = false;
      // the page shown may list the games
      if (changed && !stopped) router.refresh();
    };
    const soon = () => {
      window.clearTimeout(timer);
      if (!document.hidden) timer = window.setTimeout(syncAll, AFTER_MS);
    };
    soon();
    document.addEventListener("visibilitychange", soon);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", soon);
    };
  }, [wanted, router]);

  return null;
}
