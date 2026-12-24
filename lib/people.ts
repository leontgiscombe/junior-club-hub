// People with accounts at a club (lib/auth.ts): who's asked to join, who's been
// approved, and each person's roles. Kept in the club's "people" hash, by
// account id. Whoever signs in with the club's own email (the one it signed up
// with) is its club admin. Server only.
import { randomBytes } from "crypto";
import { cache } from "react";
import {
  COACH_ROLES,
  MAX_CHILDREN,
  ROLES,
  childrenOf,
  hasOwnTeam,
  invitesKey,
  joinAlertsKey,
  kvCall,
  peopleKey,
  readPerson,
  type Child,
  type Person,
  type Role,
} from "./access";
import { changeField } from "./atomic";
import { getAllTeamsFor, getTeams } from "./settings";
import { financeKeys } from "./financeStorage";
import { keyPrefix } from "./kv";
import { addPlayer, deletePlayer, listPlayers, setPlayerTeam, updatePlayer, type Position } from "./statsStorage";
import { currentUser, setUserName, userClubsKey, type User } from "./auth";
import { DEFAULT_TENANT } from "./tenantHost";
import { getTenantRecord } from "./tenants";
import { removeAllPlayerDevices } from "./playerDevices";
import { removeCare } from "./playerCare";
import { clearRemoval } from "./childRemovals";

export const isRole = (r: unknown): r is Role => typeof r === "string" && r in ROLES;

type TeamRef = { slug: string; name: string };

/** A team from a request, if it's one of the club's. */
export const pickTeam = (slug: unknown, teams: TeamRef[]): TeamRef | undefined =>
  teams.find((t) => t.slug === slug);

/**
 * Children from a request: each with their name (their full name, for the
 * club's squad) and, if it's one of the club's, a team. Existing ids are
 * kept, so a child stays the same child when a parent edits them.
 */
export function cleanChildren(input: unknown, teams: TeamRef[]): Child[] {
  if (!Array.isArray(input)) return [];
  const out: Child[] = [];
  for (const raw of input.slice(0, MAX_CHILDREN)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const name = typeof r.name === "string" ? r.name.trim().slice(0, 60) : "";
    if (!name) continue;
    const id = typeof r.id === "string" && /^[\w-]{1,24}$/.test(r.id) ? r.id : randomBytes(6).toString("base64url");
    const team = pickTeam(r.team, teams);
    out.push({ id, name, ...(team ? { team } : {}) });
  }
  return out;
}

/**
 * Change a person's record as it's stored now (null: they've none), so nobody
 * else's change to it is lost (lib/atomic.ts). `change` gives the new record,
 * or undefined to leave it; it may be asked again if they changed meanwhile.
 * The record as it ended up.
 */
export async function changePerson(
  tenant: string,
  userId: string,
  change: (person: Person | null) => Person | undefined | Promise<Person | undefined>,
): Promise<Person | null> {
  const done: { person: Person | null } = { person: null };
  const saved = await changeField(peopleKey(tenant), userId, async (stored) => {
    const before = stored === null ? null : (JSON.parse(stored) as Person);
    const next = await change(before);
    done.person = next ?? before;
    return next && JSON.stringify(next);
  });
  if (saved) await kvCall(["SADD", userClubsKey(userId), tenant]);
  return done.person;
}

/** The same, for each of the club's people `needs` picks out. */
async function changePeople(tenant: string, needs: (person: Person) => boolean, change: (person: Person) => Person): Promise<void> {
  for (const { userId } of (await listPeople(tenant)).filter(needs)) {
    await changePerson(tenant, userId, (person) => (person && needs(person) ? change(person) : undefined));
  }
}

/**
 * New squad players for a parent's children, each added once however many
 * times the parent's record has to be tried (changePerson). `tidy` takes out
 * any the record didn't end up with: another coach approved them first.
 */
function newPlayers() {
  const made = new Map<string, string>();
  return {
    async idFor(childId: string, player: { team: string; name: string }): Promise<string> {
      const id = made.get(childId) ?? (await addPlayer(player)).player.id;
      made.set(childId, id);
      return id;
    },
    async tidy(person: Person | null): Promise<void> {
      const kept = new Set(person ? childrenOf(person).map((c) => c.playerId) : []);
      for (const id of made.values()) if (!kept.has(id)) await deletePlayer(id);
    },
  };
}

/**
 * `user`'s place at `tenant`, if they have one. The club's own email is made
 * its club admin the first time it signs in, with the team they said they
 * coach when signing the club up.
 */
export async function personFor(tenant: string, user: User): Promise<Person | null> {
  const person = await readPerson(tenant, user.id);
  if (person?.status === "approved" && person.roles.includes("admin")) return person;
  if (tenant !== DEFAULT_TENANT) {
    const record = await getTenantRecord(tenant);
    if (record && record.email.toLowerCase() === user.email) {
      const now = new Date().toISOString();
      const ownTeam = !person?.team && record.ownerTeam ? (await getAllTeamsFor(tenant)).find((t) => t.slug === record.ownerTeam) : undefined;
      return changePerson(tenant, user.id, (here) => ({
        ...(here ?? { createdAt: now }),
        ...(ownTeam ? { team: { slug: ownTeam.slug, name: ownTeam.name } } : {}),
        userId: user.id,
        name: here?.name || user.name || "Club admin",
        email: user.email,
        roles: [...new Set<Role>(["admin", ...(here?.roles ?? [])])],
        status: "approved",
        decidedAt: now,
      }));
    }
  }
  // invited by email: in, with the invited roles (even if they'd already asked to join)
  if (person?.status !== "approved") return (await redeemInvite(tenant, user)) ?? person;
  return person;
}

/** Someone a club admin invited by email, waiting to sign in. */
export type Invite = { email: string; name?: string; roles: Role[]; team?: TeamRef; invitedBy: string; createdAt: string };

const parseInvite = (v: unknown): Invite | null => {
  if (typeof v !== "string") return null;
  try {
    return JSON.parse(v) as Invite;
  } catch {
    return null;
  }
};

export async function createInvite(tenant: string, invite: Invite): Promise<void> {
  await kvCall(["HSET", invitesKey(tenant), invite.email, JSON.stringify(invite)]);
}

export async function listInvites(tenant: string): Promise<Invite[]> {
  const flat = (await kvCall<string[]>(["HGETALL", invitesKey(tenant)])) ?? [];
  const out: Invite[] = [];
  for (let i = 1; i < flat.length; i += 2) {
    const inv = parseInvite(flat[i]);
    if (inv) out.push(inv);
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function cancelInvite(tenant: string, email: string): Promise<void> {
  await kvCall(["HDEL", invitesKey(tenant), email]);
}

/** The first time an invited person signs in: they're in, with the roles they were invited with. */
async function redeemInvite(tenant: string, user: User): Promise<Person | null> {
  const invite = parseInvite(await kvCall(["HGET", invitesKey(tenant), user.email]));
  if (!invite) return null;
  const now = new Date().toISOString();
  const person = await changePerson(tenant, user.id, (existing) => ({
    ...(existing ?? {}),
    userId: user.id,
    email: user.email,
    name: existing?.name || user.name || invite.name || user.email.split("@")[0],
    roles: invite.roles,
    status: "approved",
    ...(invite.team ? { team: invite.team } : {}),
    note: `Invited by ${invite.invitedBy}`,
    createdAt: existing?.createdAt ?? now,
    decidedAt: now,
  }));
  await cancelInvite(tenant, user.email);
  // a new account takes the name they were invited with, so it's theirs everywhere
  if (!user.name && invite.name) await setUserName(user.id, invite.name).catch(() => null);
  // a parent who'd already listed children: they join the squad, as on any approval
  if (person && childrenOf(person).length) {
    await addChildrenToSquad(tenant, user.id, {});
    return (await readPerson(tenant, user.id)) ?? person;
  }
  return person;
}

/** The signed-in person at `tenant`, with their account: looked up once while a page is drawn, like currentUser. */
export const currentPerson = cache(async (tenant: string): Promise<{ user: User; person: Person | null } | null> => {
  const user = await currentUser();
  return user ? { user, person: await personFor(tenant, user) } : null;
});

export const canCoach = (p: Person | null) => p?.status === "approved" && p.roles.some((r) => COACH_ROLES.includes(r));

/** A signed-in person asking to join. Someone already approved stays as they are. */
export async function requestToJoinAsPerson(
  tenant: string,
  user: User,
  details: Pick<Person, "name" | "phone" | "relation" | "team" | "children" | "note">,
): Promise<Person> {
  const existing = await personFor(tenant, user);
  if (existing?.status === "approved") return existing;
  const person: Person = {
    userId: user.id,
    email: user.email,
    name: details.name,
    ...(details.phone ? { phone: details.phone } : {}),
    roles: [],
    status: "pending",
    ...(details.relation ? { relation: details.relation } : {}),
    ...(details.team ? { team: details.team } : {}),
    ...(details.children?.length ? { children: details.children } : {}),
    ...(details.note ? { note: details.note } : {}),
    createdAt: new Date().toISOString(),
  };
  // a coach may have let them in meanwhile: they stay as they are
  return (await changePerson(tenant, user.id, (now) => (now?.status === "approved" ? undefined : person))) ?? person;
}

export async function listPeople(tenant: string): Promise<Person[]> {
  const flat = (await kvCall<string[]>(["HGETALL", peopleKey(tenant)])) ?? [];
  const out: Person[] = [];
  for (let i = 0; i < flat.length; i += 2) {
    try {
      out.push(JSON.parse(flat[i + 1]) as Person);
    } catch {}
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** A coach's decision: approve (with roles), change roles, decline or remove. */
export async function decidePerson(
  tenant: string,
  userId: string,
  action: "approve" | "roles" | "decline" | "remove",
  roles: Role[] = [],
): Promise<boolean> {
  if (!(await readPerson(tenant, userId))) return false;
  if (action === "remove") {
    await leaveClub(tenant, userId);
    return true;
  }
  const decision =
    action === "decline"
      ? { status: "declined" as const, roles: [] }
      : { status: "approved" as const, roles: [...new Set(roles)] };
  return !!(await changePerson(tenant, userId, (p) => (p ? { ...p, ...decision, decidedAt: new Date().toISOString() } : undefined)));
}

/**
 * Change a person's own team, or their children — a parent editing theirs, or a
 * coach fixing them. A child who's already a squad player keeps the team the
 * club gave them (only a coach can change it, and that moves the player too);
 * a new child of an approved parent joins the squad with no team yet, and the
 * team the parent chose waiting as a request.
 */
export async function updatePerson(
  tenant: string,
  userId: string,
  change: { team?: TeamRef | null; children?: Child[] },
  opts: { byCoach?: boolean } = {},
): Promise<Person | null> {
  const added = newPlayers();
  const saved = await changePerson(tenant, userId, async (person) => {
    if (!person) return undefined;
    const next: Person = { ...person };
    if (change.team === null) delete next.team;
    else if (change.team) next.team = change.team;
    if (change.children) {
      const before = new Map(childrenOf(person).map((c) => [c.id, c]));
      const out: Child[] = [];
      for (const c of change.children) {
        const old = before.get(c.id);
        if (old?.playerId) {
          let team = old.team;
          if (opts.byCoach && c.team?.slug !== old.team?.slug) {
            await setPlayerTeam(old.playerId, c.team?.slug ?? "");
            team = c.team;
          }
          out.push({ id: old.id, name: c.name, playerId: old.playerId, ...(team ? { team } : {}) });
        } else if (person.status === "approved" && !opts.byCoach) {
          // a parent adding a child (or changing one still waiting): a coach approves it first
          const requestedTeam = c.team ?? old?.requestedTeam;
          out.push({ id: c.id, name: c.name, pending: true, ...(requestedTeam ? { requestedTeam } : {}) });
        } else if (person.status === "approved") {
          const team = opts.byCoach ? c.team : undefined;
          const playerId = await added.idFor(c.id, { team: team?.slug ?? "", name: c.name });
          out.push({
            id: c.id,
            name: c.name,
            playerId,
            ...(team ? { team } : {}),
            ...(!opts.byCoach && c.team ? { requestedTeam: c.team } : {}),
          });
        } else {
          // still waiting for approval: their team is the parent's request
          out.push({ id: c.id, name: c.name, ...(c.team ? { team: c.team } : {}) });
        }
      }
      next.children = out;
      // the one child typed before children were listed is now in the list
      delete next.child;
      // a parent's team is their children's — unless they also coach (or play), when it's the team they coach
      if (!hasOwnTeam(next)) delete next.team;
    }
    return next;
  });
  await added.tidy(saved);
  return saved;
}

/**
 * A just-approved parent's children join the club's squad: each linked to the
 * squad player the coach picked (`links`: child id → player id), or added as a
 * new player in the team the parent chose.
 */
export async function addChildrenToSquad(tenant: string, userId: string, links: Record<string, string>): Promise<void> {
  const waiting = (p: Person | null): p is Person => !!p && childrenOf(p).some((c) => !c.playerId);
  if (!waiting(await readPerson(tenant, userId))) return;
  const [players, teams] = await Promise.all([listPlayers(), getTeams()]);
  const teamRef = (slug: string) => {
    const t = teams.find((x) => x.slug === slug);
    return t ? { slug: t.slug, name: t.name } : undefined;
  };
  const added = newPlayers();
  const saved = await changePerson(tenant, userId, async (person) => {
    if (!waiting(person)) return undefined;
    const out: Child[] = [];
    for (const c of childrenOf(person)) {
      if (c.playerId) {
        out.push(c);
        continue;
      }
      const existing = players.find((p) => p.id === links[c.id]);
      if (existing) {
        const team = teamRef(existing.team);
        out.push({ id: c.id, name: c.name, playerId: existing.id, ...(team ? { team } : {}) });
      } else {
        const playerId = await added.idFor(c.id, { team: c.team?.slug ?? "", name: c.name });
        out.push({ id: c.id, name: c.name, playerId, ...(c.team ? { team: c.team } : {}) });
      }
    }
    const next: Person = { ...person, children: out };
    delete next.child;
    return next;
  });
  await added.tidy(saved);
}

/**
 * A coach's answer to a child a parent added (one waiting, `pending`): into the
 * squad — as the existing squad player `link`, or as a new player in `team` —
 * or off the parent's list. False if there's no such child waiting.
 */
export async function decideChild(
  tenant: string,
  userId: string,
  childId: string,
  answer: { approve: true; link?: string; team?: TeamRef } | { approve: false },
): Promise<boolean> {
  const added = newPlayers();
  let decided = false;
  const saved = await changePerson(tenant, userId, async (person) => {
    decided = false;
    if (!person) return undefined;
    const kids = childrenOf(person);
    const child = kids.find((c) => c.id === childId && c.pending);
    if (!child) return undefined;
    let out: Child[];
    if (!answer.approve) {
      out = kids.filter((c) => c.id !== childId);
    } else {
      const players = await listPlayers();
      const existing = answer.link ? players.find((p) => p.id === answer.link) : undefined;
      let playerId: string;
      let team: TeamRef | undefined;
      if (existing) {
        playerId = existing.id;
        const teams = await getTeams();
        const t = teams.find((x) => x.slug === existing.team);
        team = t ? { slug: t.slug, name: t.name } : undefined;
      } else {
        team = answer.team;
        playerId = await added.idFor(childId, { team: team?.slug ?? "", name: child.name });
      }
      out = kids.map((c) => (c.id === childId ? { id: c.id, name: c.name, playerId, ...(team ? { team } : {}) } : c));
    }
    const next: Person = { ...person, children: out };
    delete next.child;
    decided = true;
    return next;
  });
  await added.tidy(saved);
  return decided;
}

const hasPlayer = (playerId: string) => (person: Person) => childrenOf(person).some((c) => c.playerId === playerId);

/** Take a player out of the squad, and off their parents' lists of children. */
export async function deleteSquadPlayer(tenant: string, playerId: string): Promise<void> {
  await deletePlayer(playerId);
  // their own devices are signed out, and their Training Hub progress and medical details go too
  await removeAllPlayerDevices(tenant, playerId);
  await removeCare(tenant, playerId);
  await clearRemoval(tenant, playerId);
  await changePeople(tenant, hasPlayer(playerId), (person) => {
    const next: Person = { ...person, children: childrenOf(person).filter((c) => c.playerId !== playerId) };
    delete next.child;
    return next;
  });
}

/** Put a squad player in a team (the club's decision), and update the parent's record to match. */
export async function assignPlayerTeam(tenant: string, playerId: string, slug: string): Promise<boolean> {
  const teams = await getTeams();
  const team = teams.find((t) => t.slug === slug);
  if (slug && !team) return false;
  if (!(await setPlayerTeam(playerId, slug))) return false;
  await changePeople(tenant, hasPlayer(playerId), (person) => ({
    ...person,
    children: childrenOf(person).map((c) => {
      if (c.playerId !== playerId) return c;
      const updated: Child = { id: c.id, name: c.name, playerId };
      if (team) updated.team = { slug: team.slug, name: team.name };
      return updated;
    }),
  }));
  return true;
}

/**
 * A squad player's name and position, changed by the club; a new name is also
 * given to them on their parents' and carers' lists of children, so the two
 * never disagree.
 */
export async function editSquadPlayer(
  tenant: string,
  playerId: string,
  change: { name?: string; position?: Position },
): Promise<boolean> {
  const name = change.name?.trim().slice(0, 60);
  if (!(await updatePlayer(playerId, { ...(name ? { name } : {}), ...(change.position ? { position: change.position } : {}) }))) return false;
  if (!name) return true;
  await changePeople(tenant, hasPlayer(playerId), (person) => ({
    ...person,
    children: childrenOf(person).map((c) => (c.playerId === playerId ? { ...c, name } : c)),
  }));
  return true;
}

export async function leaveClub(tenant: string, userId: string, opts: { forget?: boolean } = {}): Promise<void> {
  await kvCall(["HDEL", peopleKey(tenant), userId]);
  await kvCall(["SREM", userClubsKey(userId), tenant]);
  // what was theirs alone: their phones' alerts, and their devices that open Finances
  await forgetHashEntries(joinAlertsKey(tenant), (v) => v.userId === userId);
  for (const team of await getAllTeamsFor(tenant).catch(() => [])) {
    await forgetHashEntries(financeKeys(tenant).devices(team.slug), (v) => v.userId === userId);
  }
  // an account deleted: its kit requests still waiting go, and sorted ones keep no name
  if (opts.forget) {
    const key = `${keyPrefix(tenant)}kit_requests`;
    const flat = (await kvCall<string[] | null>(["HGETALL", key]).catch(() => null)) ?? [];
    for (let i = 0; i + 1 < flat.length; i += 2) {
      try {
        const r = JSON.parse(flat[i + 1]) as { userId?: string; doneAt?: string };
        if (r.userId !== userId) continue;
        if (!r.doneAt) await kvCall(["HDEL", key, flat[i]]);
        else await kvCall(["HSET", key, flat[i], JSON.stringify({ ...r, userId: "", requestedBy: "A deleted account" })]);
      } catch {}
    }
  }
}

/** Remove the entries of a hash (each a JSON object) that `match`. */
async function forgetHashEntries(key: string, match: (v: Record<string, unknown>) => boolean): Promise<void> {
  const flat = (await kvCall<string[] | null>(["HGETALL", key]).catch(() => null)) ?? [];
  for (let i = 0; i + 1 < flat.length; i += 2) {
    try {
      if (match(JSON.parse(flat[i + 1]) as Record<string, unknown>)) await kvCall(["HDEL", key, flat[i]]);
    } catch {}
  }
}

/**
 * Clubs where `userId` is the only club admin while others are still in it:
 * deleting their account would leave the club with nobody to run it.
 */
export async function onlyAdminOf(userId: string): Promise<string[]> {
  const out: string[] = [];
  for (const tenant of (await kvCall<string[]>(["SMEMBERS", userClubsKey(userId)])) ?? []) {
    const people = await listPeople(tenant).catch(() => [] as Person[]);
    const me = people.find((p) => p.userId === userId);
    if (!me || me.status !== "approved" || !me.roles.includes("admin")) continue;
    const others = people.filter((p) => p.userId !== userId && p.status === "approved");
    if (others.length && !others.some((p) => p.roles.includes("admin"))) out.push(tenant);
  }
  return out;
}

/**
 * A safe first role for someone being approved, from who they said they are.
 * Never Coach: that opens Coach Admin, so a coach has to give it on purpose.
 */
export function suggestedRole(p: Person): Role {
  return p.relation === "player" ? "player" : "parent";
}
