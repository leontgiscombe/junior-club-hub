import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

function load(path, dependencies) {
  const exports = {};
  runInNewContext(ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, console: { log() {}, error() {} }, require: (name) => { assert.ok(name in dependencies, `Unexpected dependency: ${name}`); return dependencies[name]; } });
  return exports;
}

const parent = { userId: "parent", name: "Parent Sample", email: "parent@example.com", status: "approved", roles: ["parent"] };
const treasurer = { userId: "treasurer", name: "Treasurer Sample", email: "t@example.com", status: "approved", roles: ["treasurer"] };
const admin = { userId: "admin", name: "Admin Sample", email: "a@example.com", status: "approved", roles: ["admin"] };

function fixture({ people = [parent, treasurer, admin], alerts = [], apns = true, fcm = true, seen = new Set() } = {}) {
  const sent = { emails: [], apns: [], fcm: [], inbox: [] };
  const notify = load("./notify.ts", {
    crypto: { createHash: () => ({ update: () => ({ digest: () => "hash" }) }) },
    "web-push": { default: { sendNotification: async () => {} } },
    "./access": {
      childrenOf: (p) => p.children ?? [],
      joinAlertsKey: () => "alerts",
      kvCall: async ([cmd]) => (cmd === "HGETALL" ? alerts.flatMap((a) => [a.endpoint, JSON.stringify(a)]) : null),
    },
    "./email": {
      sendEmail: async (msg) => { sent.emails.push(msg); return true; },
      simpleEmail: (o) => ({ text: [o.heading, ...o.paragraphs].join("\n"), html: "" }),
    },
    // the half-hour gap: a key set once, refused after
    "./kv": { rawKv: async () => ({ set: async (key) => (seen.has(key) ? null : (seen.add(key), "OK")) }) },
    "./people": { listPeople: async () => people },
    "./tenants": { getTenantRecord: async () => null },
    "./vapid": { setUpVapid: async () => false, vapidKeys: async () => null },
    "./apns": { apnsConfigured: () => apns, sendApns: async (token, message) => { sent.apns.push({ token, message }); return "sent"; } },
    "./fcm": { fcmConfigured: () => fcm, sendFcm: async (token, message) => { if (!fcm) return "not set up"; sent.fcm.push({ token, message }); return "sent"; } },
    "./tenant": { DEFAULT_TENANT: "default", PLATFORM_NAME: "Platform", tenantUrl: (t, path = "/") => `https://${t}.example${path}` },
    "./inbox": { addToInbox: async (tenant, userIds, item) => { sent.inbox.push({ userIds, item }); } },
  });
  return { notify, sent };
}

test("an approved person hears they're in, by email and on their app", async () => {
  const { notify, sent } = fixture({ alerts: [{ userId: "parent", endpoint: "apns:abc", apns: "abc" }] });
  await notify.notifyApproved("club", parent, "Sample FC");
  assert.equal(sent.emails.length, 1);
  assert.equal(sent.emails[0].to, "parent@example.com");
  assert.match(sent.emails[0].subject, /You're in: Sample FC/);
  assert.equal(sent.apns.length, 1);
  assert.equal(sent.apns[0].message.url, "https://club.example/");
});

test("a parent hears their child is in the squad, without the child's name", async () => {
  const { notify, sent } = fixture();
  await notify.notifyChildApproved("club", { ...parent, children: [{ id: "c", name: "Alex Sample" }] }, "Lions", "Sample FC");
  assert.equal(sent.emails.length, 1);
  assert.match(sent.emails[0].subject, /the Lions squad/);
  assert.doesNotMatch(sent.emails[0].subject + sent.emails[0].text, /Alex/);
});

test("kit sorted goes to the family once in half an hour, and never to someone not approved", async () => {
  const { notify, sent } = fixture();
  await notify.notifyKitDone("club", "parent", "Sample FC");
  await notify.notifyKitDone("club", "parent", "Sample FC");
  assert.equal(sent.emails.length, 1);
  assert.equal(sent.emails[0].to, "parent@example.com");
  const left = fixture({ people: [{ ...parent, status: "declined" }] });
  await left.notify.notifyKitDone("club", "parent", "Sample FC");
  assert.equal(left.sent.emails.length, 0);
});

test("the subs reminder reaches treasurers' apps only", async () => {
  const alerts = [
    { userId: "treasurer", endpoint: "apns:t", apns: "t" },
    { userId: "admin", endpoint: "apns:a", apns: "a" },
    { userId: "treasurer", endpoint: "https://web.push/x", keys: { p256dh: "k", auth: "a" } },
  ];
  const { notify, sent } = fixture({ alerts });
  const n = await notify.notifyTreasurersInApp("club", { title: "Subs", body: "Check who's paid", url: "/finance" });
  assert.equal(n, 1);
  assert.deepEqual(sent.apns.map((a) => a.token), ["t"]);
  assert.equal(sent.apns[0].message.url, "https://club.example/finance");
  const off = fixture({ alerts, apns: false, fcm: false });
  assert.equal(await off.notify.notifyTreasurersInApp("club", { title: "Subs", body: "", url: "/finance" }), 0);
});

test("the Google Play app's alerts go through Firebase, and the App Store app's still through Apple", async () => {
  const alerts = [
    { userId: "treasurer", endpoint: "apns:t", apns: "t" },
    { userId: "treasurer", endpoint: "fcm:g", fcm: "g" },
  ];
  const { notify, sent } = fixture({ alerts });
  assert.equal(await notify.notifyTreasurersInApp("club", { title: "Subs", body: "Check who's paid", url: "/finance" }), 2);
  assert.deepEqual(sent.apns.map((a) => a.token), ["t"]);
  assert.deepEqual(sent.fcm.map((a) => a.token), ["g"]);
  assert.equal(sent.fcm[0].message.url, "https://club.example/finance");
  // only Apple set up: the iPhone still gets it
  const appleOnly = fixture({ alerts, fcm: false });
  assert.equal(await appleOnly.notify.notifyTreasurersInApp("club", { title: "Subs", body: "", url: "/finance" }), 1);
  assert.deepEqual(appleOnly.sent.apns.map((a) => a.token), ["t"]);
});

test("every alert goes in the bell's notifications too, phone alerts on or not", async () => {
  const { notify, sent } = fixture();
  await notify.notifyApproved("club", parent, "Sample FC");
  assert.equal(sent.apns.length, 0);
  assert.equal(sent.inbox.length, 1);
  assert.deepEqual([...sent.inbox[0].userIds], ["parent"]);
  assert.equal(sent.inbox[0].item.kind, "approved");
  assert.equal(sent.inbox[0].item.url, "/");
  // the alert's "Tap to open it." is left off
  assert.doesNotMatch(sent.inbox[0].item.body, /Tap to/);
});

test("the subs reminder goes in every treasurer's notifications, even without the app", async () => {
  const { notify, sent } = fixture({ apns: false });
  await notify.notifyTreasurersInApp("club", { title: "Subs", body: "Check who's paid", url: "/finance" });
  assert.equal(sent.inbox.length, 1);
  assert.deepEqual([...sent.inbox[0].userIds], ["treasurer"]);
  assert.equal(sent.inbox[0].item.kind, "subs");
});

test("the Full-Time result reminder goes to the team's own coaches, in one alert", async () => {
  const coach = (userId, slug) => ({ userId, email: `${userId}@example.com`, status: "approved", roles: ["coach"], ...(slug ? { team: { slug, name: slug } } : {}) });
  const people = [parent, admin, coach("lions", "lions"), coach("hawks", "hawks"), coach("all")];
  const { notify, sent } = fixture({ people });
  const ask = (team, games) => notify.notifyFaResults("club", { team, teamName: "U10 Lions", games });
  const game = { id: "m1", opponent: "Rovers", logged: true };
  assert.equal(await ask("lions", [game, { ...game, id: "m2" }]), 1);
  assert.deepEqual([...sent.inbox[0].userIds], ["lions"]);
  assert.match(sent.inbox[0].item.body, /2 results/);
  // both have scores, so neither was called off
  assert.doesNotMatch(sent.inbox[0].item.body, /called off/);
  assert.equal(sent.inbox[0].item.url, "/admin/stats/matches#match-m1");
  assert.equal(sent.emails.length, 0);
  // a team with no coach of its own: the admins, and coaches of every team
  assert.equal(await ask("tigers", [{ ...game, logged: false }]), 2);
  assert.deepEqual([...sent.inbox[1].userIds], ["admin", "all"]);
  assert.match(sent.inbox[1].item.body, /no score yet.*If it was called off, mark it as postponed/);
  await ask("lions", [game, { ...game, id: "m2", logged: false }]);
  assert.match(sent.inbox[2].item.body, /2 results.*If one was called off, mark it as postponed/);
});
