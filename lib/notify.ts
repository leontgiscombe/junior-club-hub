// Telling a club's admins and coaches that someone has asked to join, or that
// a parent has asked for kit: an email to each, and an alert on any phone
// they've turned alerts on for (Your Account → Alerts). Club admins hear about
// every join request; a coach hears about requests for their own team (or
// every one, if they have no team). Kit requests go to the team's own coaches
// (the admins only if it has none). A member hears about their own things too:
// being approved, a child added to the squad, kit they asked for being sorted —
// and a treasurer with the App Store app, the subs reminder (web push doesn't
// reach the app). No message has children's names in it. Each one also goes
// in the bell's notifications (lib/inbox.ts) of everyone it's for, phone
// alerts on or not. Server only.
import { createHash } from "crypto";
import webpush from "web-push";
import { childrenOf, joinAlertsKey, kvCall, type Person } from "./access";
import { sendEmail, simpleEmail } from "./email";
import { rawKv } from "./kv";
import { listPeople } from "./people";
import { getTenantRecord } from "./tenants";
import { setUpVapid, vapidKeys } from "./vapid";
import { apnsConfigured, sendApns } from "./apns";
import { fcmConfigured, sendFcm } from "./fcm";
import { addToInbox, type InboxKind } from "./inbox";
import { DEFAULT_TENANT, PLATFORM_NAME, tenantUrl } from "./tenant";

const REPEAT_GAP_SECONDS = 1800; // someone sending the form again within half an hour isn't news

/**
 * A phone's alert subscription, kept by its endpoint: a browser's web push, or
 * the App Store app's device token (endpoint "apns:<token>", lib/apns.ts), or
 * the Google Play app's (endpoint "fcm:<token>", lib/fcm.ts).
 */
type Alert = { userId: string; endpoint: string; keys?: { p256dh: string; auth: string }; apns?: string; fcm?: string; addedAt: string };

export const pushConfigured = async () => !!(await vapidKeys()) || apnsConfigured() || fcmConfigured();

/** The App Store app's alerts for this phone, by its device token. */
export async function addNativeAlert(tenant: string, userId: string, token: string) {
  const alert: Alert = { userId, endpoint: `apns:${token}`, apns: token, addedAt: new Date().toISOString() };
  await kvCall(["HSET", joinAlertsKey(tenant), alert.endpoint, JSON.stringify(alert)]);
}

/** The Google Play app's alerts for this phone, by its registration token. */
export async function addAndroidAlert(tenant: string, userId: string, token: string) {
  const alert: Alert = { userId, endpoint: `fcm:${token}`, fcm: token, addedAt: new Date().toISOString() };
  await kvCall(["HSET", joinAlertsKey(tenant), alert.endpoint, JSON.stringify(alert)]);
}

/** Whether `person` should hear about a request for `teams` (no teams: every coach). */
function wantsToHear(person: Person, teams: string[]): boolean {
  if (person.status !== "approved") return false;
  if (person.roles.includes("admin")) return true;
  if (!person.roles.includes("coach")) return false;
  return !teams.length || !person.team || teams.includes(person.team.slug);
}

export async function addJoinAlert(tenant: string, userId: string, sub: { endpoint: string; keys: Alert["keys"] }) {
  const alert: Alert = { userId, endpoint: sub.endpoint, keys: sub.keys, addedAt: new Date().toISOString() };
  await kvCall(["HSET", joinAlertsKey(tenant), sub.endpoint, JSON.stringify(alert)]);
}

export async function removeJoinAlert(tenant: string, endpoint: string) {
  await kvCall(["HDEL", joinAlertsKey(tenant), endpoint]);
}

export async function hasJoinAlert(tenant: string, endpoint: string, userId?: string): Promise<boolean> {
  if (userId) {
    const stored = await kvCall<string | null>(["HGET", joinAlertsKey(tenant), endpoint]);
    try {
      return !!stored && (JSON.parse(stored) as Alert).userId === userId;
    } catch { return false; }
  }
  return !!(await kvCall(["HEXISTS", joinAlertsKey(tenant), endpoint]));
}

async function listAlerts(tenant: string): Promise<Alert[]> {
  const flat = (await kvCall<string[]>(["HGETALL", joinAlertsKey(tenant)])) ?? [];
  const out: Alert[] = [];
  for (let i = 1; i < flat.length; i += 2) {
    try {
      out.push(JSON.parse(flat[i]) as Alert);
    } catch {}
  }
  return out;
}

/** Let the right admins and coaches know `name` has asked to join. Never throws. */
export async function notifyJoinRequest(
  tenant: string,
  request: { userId: string; name: string; who: string; teams: string[]; clubName: string },
): Promise<void> {
  try {
    const kv = await rawKv();
    if (kv && !(await kv.set(`platform:join-alert:${tenant}:${request.userId}`, 1, { nx: true, ex: REPEAT_GAP_SECONDS }))) {
      console.log(`Join request alerts (${tenant}): skipped — the same person asked again within 30 minutes`);
      return;
    }
    const people = (await listPeople(tenant)).filter((p) => wantsToHear(p, request.teams));
    const line = `${request.name} (${request.who}) has asked to join ${request.clubName}'s hub.`;
    const membersUrl = tenantUrl(tenant, "/admin/members");

    // email: everyone who should hear, plus the club's own address (its first admin, who may not have signed in yet)
    const emails = new Set(people.map((p) => p.email.toLowerCase()));
    if (tenant !== DEFAULT_TENANT) {
      const record = await getTenantRecord(tenant);
      if (record?.email) emails.add(record.email.toLowerCase());
    }
    const message = simpleEmail({
      heading: "A new request to join",
      paragraphs: [line, "Approve or decline them in Coach Admin → Members."],
      button: { label: "Open Members", url: membersUrl },
      footer: `${PLATFORM_NAME} · ${tenantUrl(tenant)}`,
    });
    await Promise.all(
      [...emails].map((to) =>
        sendEmail({ to, subject: `Someone wants to join ${request.clubName}`, ...message }).catch(() => false),
      ),
    );

    await pushTo(tenant, people, emails.size, "Join request", {
      title: "New request to join",
      body: `${line} Tap to approve or decline.`,
      url: "/admin/members#waiting",
    });
  } catch (e) {
    console.error("Join request alerts not sent:", e);
  }
}

/** Let the right admins and coaches know an approved parent has added a child to approve. Never throws. */
/** A parent has taken a child (a squad player) off their account: the child may have left the club. */
export async function notifyChildRemoved(
  tenant: string,
  request: { userId: string; parentName: string; playerIds: string[]; teams: string[]; clubName: string },
): Promise<void> {
  try {
    // each child once in half an hour (saving again isn't news)
    const kv = await rawKv();
    let fresh = 0;
    for (const id of request.playerIds) {
      if (!kv || (await kv.set(`platform:child-removed:${tenant}:${request.userId}:${id}`, 1, { nx: true, ex: REPEAT_GAP_SECONDS }))) fresh++;
    }
    if (!fresh) return;
    const people = (await listPeople(tenant)).filter((p) => p.userId !== request.userId && wantsToHear(p, request.teams));
    // no children's names in emails or alerts
    const line = `${request.parentName} has removed ${fresh === 1 ? "a child" : `${fresh} children`} from their account at ${request.clubName}.`;
    const membersUrl = tenantUrl(tenant, "/admin/members");
    const emails = new Set(people.map((p) => p.email.toLowerCase()));
    const message = simpleEmail({
      heading: "A child removed from a parent's account",
      paragraphs: [
        line,
        "They're still in the squad. If they've left the club, delete them from the squad in Coach Admin → Members (that stops their subs too); otherwise there's nothing to do.",
      ],
      button: { label: "Open Members", url: membersUrl },
      footer: `${PLATFORM_NAME} · ${tenantUrl(tenant)}`,
    });
    await Promise.all(
      [...emails].map((to) => sendEmail({ to, subject: `A child removed from a parent's account at ${request.clubName}`, ...message }).catch(() => false)),
    );
    await pushTo(tenant, people, emails.size, "Child removed", {
      title: "A child removed from a parent's account",
      body: `${line} Tap to check Members.`,
      url: "/admin/members",
    });
  } catch (e) {
    console.error("Child removed alerts not sent:", e);
  }
}

export async function notifyChildRequest(
  tenant: string,
  request: { userId: string; parentName: string; childNames: string[]; teams: string[]; clubName: string },
): Promise<void> {
  try {
    // each child once in half an hour (a parent saving the same child again
    // isn't news), but a second child added straight after still is
    const kv = await rawKv();
    const fresh: string[] = [];
    for (const name of request.childNames) {
      const key = `platform:child-alert:${tenant}:${request.userId}:${createHash("sha256").update(name.trim().toLowerCase()).digest("hex").slice(0, 16)}`;
      if (!kv || (await kv.set(key, 1, { nx: true, ex: REPEAT_GAP_SECONDS }))) fresh.push(name);
    }
    if (!fresh.length) {
      console.log(`Child request alerts (${tenant}): not sent — the same child was added in the last ${REPEAT_GAP_SECONDS / 60} minutes`);
      return;
    }
    const people = (await listPeople(tenant)).filter((p) => wantsToHear(p, request.teams));
    // no children's names in emails or alerts
    const line = `${request.parentName} has added a child to ${request.clubName}'s hub.`;
    const membersUrl = tenantUrl(tenant, "/admin/members");
    const emails = new Set(people.map((p) => p.email.toLowerCase()));
    const message = simpleEmail({
      heading: "A child to approve",
      paragraphs: [line, "Add them to the squad, or decline, in Coach Admin → Members."],
      button: { label: "Open Members", url: membersUrl },
      footer: `${PLATFORM_NAME} · ${tenantUrl(tenant)}`,
    });
    await Promise.all(
      [...emails].map((to) => sendEmail({ to, subject: `A child to approve at ${request.clubName}`, ...message }).catch(() => false)),
    );
    await pushTo(tenant, people, emails.size, "Child request", {
      title: "A child to approve",
      body: `${line} Tap to approve or decline.`,
      url: "/admin/members#waiting",
    });
  } catch (e) {
    console.error("Child request alerts not sent:", e);
  }
}

// each alert's kind of notification, by the name it has in the log
const KIND: Record<string, InboxKind> = {
  "Join request": "join",
  "Child removed": "child",
  "Child request": "child",
  "Kit request": "kit",
  "Season awards": "awards",
  Approved: "approved",
  "Child approved": "approved",
  "Kit sorted": "kit",
  Fixture: "fixture",
  "Full-Time result": "fixture",
  "Full-Time sync": "fixture",
};

/**
 * The bell's notification for everyone in `people`, and alerts on the phones
 * they've turned alerts on for; `what` names it in the log.
 */
async function pushTo(
  tenant: string,
  people: Person[],
  emailed: number,
  what: string,
  message: { title: string; body: string; url: string },
): Promise<void> {
  const ids = new Set(people.map((p) => p.userId));
  // in the list, the alert's "Tap to…" has nothing to tap
  await addToInbox(tenant, [...ids], {
    kind: KIND[what] ?? "approved",
    title: message.title,
    body: message.body.replace(/\s*Tap to [^.]*\.$/, ""),
    url: message.url,
  });
  const alerts = (await listAlerts(tenant)).filter((a) => ids.has(a.userId));
  // counts only — no names or addresses in the log
  const summary = `${people.length} recipients, ${emailed} emails, ${alerts.length} phones`;
  if (!alerts.length) {
    console.log(`${what} alerts (${tenant}): ${summary}`);
    return;
  }
  const web = await setUpVapid(tenantUrl(tenant));
  let sent = 0;
  const payload = JSON.stringify(message);
  await Promise.all(
    alerts.map(async (a) => {
      // the App Store app: through Apple, opening the club's page when tapped
      if (a.apns) {
        const r = await sendApns(a.apns, { ...message, url: tenantUrl(tenant, message.url) });
        if (r === "sent") sent++;
        else {
          console.log(`${what} alert to an app refused (${r})`);
          if (r === "gone") await removeJoinAlert(tenant, a.endpoint).catch(() => {});
        }
        return;
      }
      // the Google Play app: the same, through Firebase
      if (a.fcm) {
        const r = await sendFcm(a.fcm, { ...message, url: tenantUrl(tenant, message.url) });
        if (r === "sent") sent++;
        else {
          console.log(`${what} alert to an Android app refused (${r})`);
          if (r === "gone") await removeJoinAlert(tenant, a.endpoint).catch(() => {});
        }
        return;
      }
      if (!web || !a.keys) return;
      try {
        await webpush.sendNotification({ endpoint: a.endpoint, keys: a.keys }, payload);
        sent++;
      } catch (err) {
        // a phone that's turned alerts off, or a browser that's gone
        const code = (err as { statusCode?: number })?.statusCode;
        console.log(`${what} alert to a phone refused (${code ?? "no status"})`);
        if (code === 403 || code === 404 || code === 410) await removeJoinAlert(tenant, a.endpoint).catch(() => {});
      }
    }),
  );
  console.log(`${what} alerts (${tenant}): ${summary}, ${sent} phone alerts sent`);
}

/** A team's own coaches; without any, the admins and the coaches who look after every team. */
function coachesFor(people: Person[], team: string): Person[] {
  const approved = people.filter((p) => p.status === "approved");
  const own = approved.filter((p) => p.roles.includes("coach") && p.team?.slug === team);
  return own.length ? own : approved.filter((p) => p.roles.includes("admin") || (p.roles.includes("coach") && !p.team));
}

/**
 * Remind a team's coaches that FA Full-Time hasn't had a result, in one alert
 * however many games (lib/faResult.ts). How many coaches it was for. Never throws.
 */
export async function notifyFaResults(
  tenant: string,
  request: { team: string; teamName: string; games: { id: string; opponent: string; logged: boolean }[] },
): Promise<number> {
  try {
    const [game] = request.games;
    const people = coachesFor(await listPeople(tenant), request.team);
    if (!game || !people.length) return 0;
    const many = request.games.length > 1;
    const body = many
      ? `${request.teamName} have ${request.games.length} results not marked as sent to FA Full-Time.${request.games.some((g) => !g.logged) ? " If one was called off, mark it as postponed." : ""}`
      : game.logged
        ? `${request.teamName} v ${game.opponent} isn't marked as sent to FA Full-Time.`
        : `${request.teamName} v ${game.opponent} has no score yet. Log it, then send it to FA Full-Time. If it was called off, mark it as postponed.`;
    await pushTo(tenant, people, 0, "Full-Time result", {
      title: many ? "Results to send" : "Result to send",
      body: `${body} Tap to open it.`,
      url: `/admin/stats/matches#match-${game.id}`,
    });
    return people.length;
  } catch (e) {
    console.error("Full-Time result reminders not sent:", e);
    return 0;
  }
}

/** Ask a team's coaches to open the hub, so its fixtures are brought in from Full-Time (lib/faSynced.ts). How many it was for. Never throws. */
export async function notifyFaSync(tenant: string, request: { team: string; teamName: string }): Promise<number> {
  try {
    const people = coachesFor(await listPeople(tenant), request.team);
    if (!people.length) return 0;
    await pushTo(tenant, people, 0, "Full-Time sync", {
      title: "Check for new fixtures",
      body: `Nobody has checked FA Full-Time for ${request.teamName}'s games in the last few days. Tap to check now.`,
      url: `/admin/fixtures?team=${encodeURIComponent(request.team)}`,
    });
    return people.length;
  } catch (e) {
    console.error("Full-Time sync reminder not sent:", e);
    return 0;
  }
}

/** Let a team's coaches know a parent has asked for kit — one or more items, in one alert. Never throws. */
export async function notifyKitRequest(
  tenant: string,
  request: { team: string; teamName: string; items: { item: string; size: string; quantity: number }[]; clubName: string },
): Promise<void> {
  try {
    const people = coachesFor(await listPeople(tenant), request.team);
    const one = (i: { item: string; size: string; quantity: number }) => `${i.quantity > 1 ? `${i.quantity} × ` : ""}${i.item} (${i.size})`;
    const what =
      request.items.length === 1
        ? `${request.items[0].quantity > 1 ? "" : "a "}${one(request.items[0])}`
        : `${request.items.length} items: ${request.items.map(one).join(", ")}`;
    const line = `A parent has asked for ${what} for a ${request.teamName} player.`;
    const url = `/admin/kit?team=${encodeURIComponent(request.team)}`;

    const message = simpleEmail({
      heading: "A kit request",
      paragraphs: [line, "See who it's for, and mark it done, in Coach Admin → Kit Responses."],
      button: { label: "Open Kit Responses", url: tenantUrl(tenant, url) },
      footer: `${PLATFORM_NAME} · ${tenantUrl(tenant)}`,
    });
    const emails = new Set(people.map((p) => p.email.toLowerCase()));
    await Promise.all(
      [...emails].map((to) =>
        sendEmail({ to, subject: `Kit request – ${request.teamName}`, ...message }).catch(() => false),
      ),
    );
    await pushTo(tenant, people, emails.size, "Kit request", { title: "Kit request", body: `${line} Tap to see it.`, url });
  } catch (e) {
    console.error("Kit request alerts not sent:", e);
  }
}

export async function notifyAwardsActivated(
  tenant: string,
  request: { team: string; teamName: string; season: string },
): Promise<void> {
  try {
    const people = (await listPeople(tenant)).filter((person) => person.status === "approved" &&
      childrenOf(person).some((child) => !child.pending && child.team?.slug === request.team));
    await pushTo(tenant, people, 0, "Season awards", {
      title: "Season awards available",
      body: `End of season awards for ${request.teamName} (${request.season}) are now available.`,
      url: "/awards",
    });
  } catch (error) {
    console.error("Season awards alerts not sent:", error);
  }
}

/** An email to one member, and an alert on any phone they've turned alerts on for. */
async function tellMember(
  tenant: string,
  person: Person,
  what: string,
  message: { subject: string; heading: string; line: string; button: string; url: string; title: string },
): Promise<void> {
  const email = simpleEmail({
    heading: message.heading,
    paragraphs: [message.line],
    button: { label: message.button, url: tenantUrl(tenant, message.url) },
    footer: `${PLATFORM_NAME} · ${tenantUrl(tenant)}`,
  });
  const sent = await sendEmail({ to: person.email, subject: message.subject, ...email }).catch(() => false);
  await pushTo(tenant, [person], sent ? 1 : 0, what, { title: message.title, body: `${message.line} Tap to open it.`, url: message.url });
}

/** Let someone know a coach has approved them. Never throws. */
export async function notifyApproved(tenant: string, person: Person, clubName: string): Promise<void> {
  try {
    await tellMember(tenant, person, "Approved", {
      subject: `You're in: ${clubName}`,
      heading: "You've been approved",
      line: `A coach has approved you at ${clubName}, so the hub is open to you now.`,
      button: "Open the Hub",
      url: "/",
      title: "You're in",
    });
  } catch (e) {
    console.error("Approved alert not sent:", e);
  }
}

/** Let a parent know a coach has added a child of theirs to the squad. Never throws. */
export async function notifyChildApproved(tenant: string, person: Person, teamName: string | null, clubName: string): Promise<void> {
  try {
    const squad = teamName ? `the ${teamName} squad` : "the squad";
    await tellMember(tenant, person, "Child approved", {
      subject: `Your child is in ${squad} at ${clubName}`,
      heading: "Added to the squad",
      line: `A coach has added your child to ${squad} at ${clubName}.`,
      button: "Open the Hub",
      url: "/",
      title: "Added to the squad",
    });
  } catch (e) {
    console.error("Child approved alert not sent:", e);
  }
}

/** Let a family know a coach has sorted kit they asked for (once in half an hour, as a coach ticks off a basket). Never throws. */
export async function notifyKitDone(tenant: string, userId: string, clubName: string): Promise<void> {
  try {
    const kv = await rawKv();
    if (kv && !(await kv.set(`platform:kit-done-alert:${tenant}:${userId}`, 1, { nx: true, ex: REPEAT_GAP_SECONDS }))) return;
    const person = (await listPeople(tenant)).find((p) => p.userId === userId && p.status === "approved");
    if (!person) return;
    await tellMember(tenant, person, "Kit sorted", {
      subject: `Your kit request at ${clubName}`,
      heading: "Your kit request is sorted",
      line: `A coach at ${clubName} has marked kit you asked for as sorted. See it in Your Kit.`,
      button: "Open Your Kit",
      url: "/kit",
      title: "Kit request sorted",
    });
  } catch (e) {
    console.error("Kit sorted alert not sent:", e);
  }
}

/**
 * The subs reminder for treasurers with the App Store or Google Play app's alerts on: the
 * subs tracker's own reminders are web push, which doesn't reach the app.
 * Returns how many phones took it. Never throws.
 */
export async function notifyTreasurersInApp(tenant: string, message: { title: string; body: string; url: string }): Promise<number> {
  try {
    const treasurers = new Set(
      (await listPeople(tenant)).filter((p) => p.status === "approved" && p.roles.includes("treasurer")).map((p) => p.userId),
    );
    // every treasurer's notifications, app or not
    await addToInbox(tenant, [...treasurers], { kind: "subs", ...message });
    if (!apnsConfigured() && !fcmConfigured()) return 0;
    const phones = (await listAlerts(tenant)).filter((a) => (a.apns || a.fcm) && treasurers.has(a.userId));
    let sent = 0;
    for (const a of phones) {
      const r = a.apns
        ? await sendApns(a.apns, { ...message, url: tenantUrl(tenant, message.url) })
        : await sendFcm(a.fcm!, { ...message, url: tenantUrl(tenant, message.url) });
      if (r === "sent") sent++;
      else if (r === "gone") await removeJoinAlert(tenant, a.endpoint).catch(() => {});
    }
    return sent;
  } catch (e) {
    console.error("Subs reminders to the app not sent:", e);
    return 0;
  }
}

/** A test alert to one of `userId`'s own phones. Returns why it failed, or null if the push service took it. */
export async function sendTestAlert(tenant: string, userId: string, endpoint: string): Promise<string | null> {
  const alert = (await listAlerts(tenant)).find((a) => a.endpoint === endpoint && a.userId === userId);
  if (!alert) return "This phone's alerts aren't on — turn them off and on again";
  if (alert.apns) {
    const r = await sendApns(alert.apns, { title: "Test alert", body: "Alerts are working on this phone.", url: tenantUrl(tenant, "/account#alerts") });
    if (r === "sent") return null;
    if (r === "gone") await removeJoinAlert(tenant, alert.endpoint).catch(() => {});
    return r === "gone" ? "This phone's alerts have expired — turn them off and on again" : `Apple refused it (${r})`;
  }
  if (alert.fcm) {
    const r = await sendFcm(alert.fcm, { title: "Test alert", body: "Alerts are working on this phone.", url: tenantUrl(tenant, "/account#alerts") });
    if (r === "sent") return null;
    if (r === "gone") await removeJoinAlert(tenant, alert.endpoint).catch(() => {});
    return r === "gone" ? "This phone's alerts have expired — turn them off and on again" : `Google refused it (${r})`;
  }
  if (!alert.keys || !(await setUpVapid(tenantUrl(tenant)))) return "Phone alerts aren't set up on this hub";
  try {
    await webpush.sendNotification(
      { endpoint: alert.endpoint, keys: alert.keys },
      JSON.stringify({ title: "Test alert", body: "Alerts are working on this phone.", url: "/account#alerts" }),
    );
    return null;
  } catch (err) {
    const code = (err as { statusCode?: number })?.statusCode;
    if (code === 403 || code === 404 || code === 410) {
      await removeJoinAlert(tenant, alert.endpoint).catch(() => {});
      return "This phone's subscription has expired — turn alerts off and on again";
    }
    console.error("Test alert not sent:", err);
    return `The alert service refused it${code ? ` (${code})` : ""}`;
  }
}

/**
 * A game sent to a team's families (app/fixtures): an alert to each parent
 * with a child in the squad — or, for a reminder, just to `userIds`, the
 * parents still to answer. No children's names. Returns how many it went to.
 * Never throws.
 */
export async function notifyFixture(
  tenant: string,
  game: {
    id: string;
    teamName: string;
    opponent: string;
    when: string;
    kind: "new" | "changed" | "reminder";
    /** several games set up at once, repeating */
    series?: { count: number; every: 1 | 2 };
    userIds: string[];
    /** coaches asked to host it, rather than families: their own words, and their page */
    hosts?: boolean;
  },
): Promise<number> {
  try {
    const ids = new Set(game.userIds);
    const people = (await listPeople(tenant)).filter((p) => p.status === "approved" && ids.has(p.userId));
    if (!people.length) return 0;
    const vs = `${game.teamName} vs ${game.opponent}`;
    const message = game.hosts
      ? game.kind === "new"
        ? {
            title: `You're down to coach: ${vs}`,
            body: `${game.series ? `${game.series.count} games, ${game.series.every === 1 ? "every week" : "every two weeks"} from ` : ""}${game.when}. Let the other coaches know if you can be there.`,
          }
        : game.kind === "changed"
          ? { title: `Game updated: ${vs}`, body: `${game.when}. Open it for the latest details.` }
          : { title: `Can you be there? ${vs}`, body: `${game.when}. The other coaches are waiting to hear.` }
      : game.series && game.kind === "new"
        ? {
            title: `${game.series.count} new games: ${vs}`,
            body: `${game.series.every === 1 ? "Every week" : "Every two weeks"} from ${game.when}. Let the coaches know which ones your child can play.`,
          }
        : game.kind === "new"
        ? { title: `New fixture: ${vs}`, body: `${game.when}. Let the coaches know if your child can play.` }
        : game.kind === "changed"
          ? { title: `Fixture updated: ${vs}`, body: `${game.when}. Open it for the latest details.` }
          : { title: `Can your child play? ${vs}`, body: `${game.when}. The coaches are still waiting for your answer.` };
    await pushTo(tenant, people, 0, "Fixture", { ...message, url: `${game.hosts ? "/admin" : ""}/fixtures/${game.id}` });
    return people.length;
  } catch (e) {
    console.error("Fixture alerts not sent:", e);
    return 0;
  }
}
