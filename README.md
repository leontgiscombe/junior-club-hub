# Grassroots Club Hub

A team hub for junior football clubs: one Next.js app (hosted on Render) with an
Upstash Redis database, set up for a club from one settings file.

## What's in it

- **Home** (`/`): the club's banner, crest and teams, with a card for each
  part of the hub.
- **Appearance** (Your Account): the saved wallpaper follows every page,
  including Coach Admin tools, Finances and the Training Hub. Cards and forms
  keep readable backgrounds; printing and exported posters keep their own styles.
- **Player Training Hub** (`/training-hub`): the players' own app, with a
  compact Learn, Practice and Progress home. Existing tactical guides, pitch
  diagrams, all quiz levels, weekly challenges and position guides remain in
  `public/training-hub/index.html`; navigation is in `home-navigation.js` beside
  it. Existing scores and ticks stay on the child's device. The guide's content is written
  for under-10s playing 7v7 in a 2-3-1.
- **Your Account** (`/account`): Family, Preferences and Security views, with
  one child edited at a time. Child saves preserve the full sibling list and
  club-assigned teams; leaving an unsaved child screen discards its draft.
  Existing photos, medical/device controls, notifications, passkeys, email
  changes, sign-out and account deletion keep their original handlers.
- **Your Kit** (`/kit`): approved accounts get a full-width kit banner and Sizes,
  Requests and History views. Child sizing and basket requests open separately;
  history contains only their family's submissions and their own completed
  requests. Player IDs take precedence over names, with legacy name matching
  only when unambiguous. Guests and `?all=1` retain the team picker; existing
  `/kit/<team>` forms remain available. `/kit/request` forwards approved families
  to the dashboard's request form. Existing extras, guidance, basket limits and
  server-side withdrawal rules are preserved.
- **Notifications** (`/notifications`, the bell in each main page's header):
  everything the hub has told a signed-in member, newest first — the alerts it
  sends to phones (join requests, approvals, kit, awards, the subs reminder),
  even for people without phone alerts on; their teams' results, worked out
  from the Match Log two hours after kick-off; and Player of the Month, when a
  coach taps **Tell the Families** on the poster (once per team and month). The
  bell's red number counts what's come since Notifications was last opened
  (`lib/inbox.ts`).
- **Fixtures**: coaches set up games in **Coach Admin → Fixtures** (`/admin/fixtures`),
  one step at a time: the team, what it is (home match, away match, tournament
  or training match) and who against, when and where, who's invited (the whole
  squad or chosen players) with an optional reply-by time, the coaches asked to host it (the
  team's own to start with; they get their own alert), and a message, then
  send it to the families. Each game's coach page has Overview (sending,
  reminders, the coach's own availability, the result), Attendance (coming,
  can't come, no reply; coaches' availability), a coach-only Line-up and a
  coach-only **Minutes** tab: a match clock and tap-to-sub, starting from the
  line-up, that works out each child's time on the pitch (saved on the phone
  first, so a pitch with no signal loses nothing; other coaches' phones follow
  it), or minutes typed in afterwards. The game's length starts from the
  team's last timed game, else The FA's longest for its age group (2026/27:
  U8–U9 40, U10–U11 50, U12–U13 60, U14–U15 70, U16 80, U17+ 90 minutes), and
  the clock shows when half time or full time is due. **Coach Admin → Playing Time**
  (`/admin/stats/playing-time`) adds them up: each child's share of the
  minutes they could have played (only games they were picked for count),
  for the season, the last 4 games or league games.
  The ground box searches as you type: grounds played at before, then Apple
  Maps (MapKit JS search, leaning towards the club's own grounds); picking
  one fills in the ground and its full address. Without MapKit set up, it
  uses Photon (photon.komoot.io, free OpenStreetMap search) through
  `/api/places` instead. Pull-to-refresh is off while a game is being set up.
  An automatic reminder (on by default for new games: 1, 2 or 3 days before
  the reply-by time, or the game) goes to families and coaches still to
  answer, once, from the daily job (`/api/cron-fixtures`, which asks each club
  at its own address).
  Each side's kit colour can be picked (a new game starts in the team's last
  home or away colours) and families see what to wear. A new game can repeat
  every week or two (up to 26 games), set up as separate games in a series:
  families get one alert for the lot, and a game can be changed or removed
  with the later games in its series.
  Families (`/fixtures`, the Fixtures tab, Home's Up next) see the game and
  answer for each invited child, nothing more. The address shows on an Apple
  map (MapKit JS: set `MAPKIT_KEY`, `MAPKIT_KEY_ID` and `APPLE_TEAM_ID`;
  without them the page keeps the address and its Open in Maps / Directions
  buttons). Players' own devices see their team's games and results in the
  Training Hub's Games tab.
  Games from FA Full-Time (a team's code snippet in Settings) come in on their
  own when Coach Admin → Fixtures or the Match Log is opened, marked FA: a new
  home game takes the team's last home ground, and the coach adds what's
  missing (the meet time, an away ground) and sends it. When Full-Time moves a
  game families have already had, the meet time moves with the kick-off and
  they're told.
- **Sharing**: every picture the hub makes for sharing (Player of the Month,
  a game's result, a line-up) carries a small "Made with Grassroots Club Hub ·
  grassroots-club-hub.co.uk" badge (`lib/brand.tsx`; `PLATFORM_NAME` and
  `ROOT_DOMAIN` set it), so whoever it's shared with sees where it came from.
- **Results** (`/results`): scores, tables and top scorers for parents
  (`publicResults` turns it off for non-competitive football).
- **End of Season Awards** (`/awards`): approved parents vote for their children's
  teams, with one editable ballot per account per award. Awards are hidden from
  parents until a coach enables **Activate awards for parents** for that team and
  season. This is separate from opening/closing each award's voting. Deactivation
  hides Home, Search and direct access without deleting awards or ballots; a new
  season starts inactive. Activation sends an app push notification (never email)
  to approved parents with a child on that team who have enabled phone alerts in
  Your Account. Repeated saves while already active do not send another alert.
  First, second and third
  choices earn 3, 2 and 1 points; second and third are optional. Parents cannot
  see the point values or live results. Coach Admin's **End of Season Awards** creates, edits and
  removes awards, opens/closes voting and shows results, including past seasons.
  Percentages are shares of weighted points cast, not percentages of parents;
  equal point totals share a rank. Nominees are the team's squad when the award
  is created, and remain fixed with its team and season. Voting cannot reopen
  for past seasons. Removing an award permanently removes its ballots too.
- **Coach Admin** (`/admin`, behind the coach password):
  - **Match Log**: separate Fixtures, Results and Record views, with game details
    and fixture creation on their own screens.
  - **Training Log**: Upcoming, History and Best Trainers views for each team's
    sessions, plans and training awards.
  - **Player of the Month**: separate Standings and Poster views, preserving local
    photo/word edits and poster sharing.
  - **Training Plans**: each team's weeks of sessions from a shared drill
    library.
  - **Stats Tracker**: separate Team, Players and Awards views, searchable player
    details with locked correction controls, and a separate Season Management
    screen for CSV export, presentations, archiving and restoring past seasons.
  - **Camera Register**: Upcoming, To Upload and Uploaded queues, with legacy import
    on its own screen.
  - **Kit Responses**: Sizes, Requests and Waiting views, retaining CSV exports.
  - **Members**: searchable team directory, Approvals and Access views.
  - **Season Awards**: award setup, private results and parent visibility controls
    on separate views, with one award opened at a time.
  - **Recommend a club**: the club's referral link
    (`/signup?ref=<club>`, also behind the QR code on its flyer for other
    clubs). A club that signs up through it gets 60 days free instead of 30;
    when it first subscribes, the club that recommended it earns a free month
    (`bonusDays` in its billing, added on to the end of its trial or paid
    plan), once per club. The page lists the clubs it has recommended.
  - **Posters & flyers**: printable A5 flyers with a QR code, one for the
    club's families to join and one recommending the hub to other clubs;
    each prints, or saves as a picture to share.
  - **Help**: a searchable topic index opening one article at a time.
- **Financial Admin** (`/finance`): each team's subs, payments, parent contacts
  and spending, encrypted in the browser with the team's own password, plus
  monthly reminder notifications. Each team's ⋯ menu (In & Out) has a
  **Season Summary for Families**: what was raised (subs, fundraising,
  sponsorship…) and what it paid for, as bars and the biggest items, with an
  optional message from the coaches; totals only, no one's payments. It prints
  or saves as a picture. **Download Spreadsheet (CSV)** gives every entry and
  each month's subs, for the committee or a grant application.

## Setting it up for a club

1. **Coach Admin → Settings**: the club's name, initials, full name, slogan,
   crest, season, whether results are public, and the teams (with their FA
   Full-Time codes and league opponents, if any). These are saved in the
   database; **`club.config.ts`** holds the defaults a new hub starts with,
   and the storage prefix.
2. **`public/club-crest.png`**: the club's crest, plus the home-screen icons
   `public/hub-icon-180.png` and `hub-icon-512.png`.
3. **`public/kit-generic.jpg`**: a picture of the kit for the Kit Sizes pages.
4. **Environment variables** (see `.env.example`): the Upstash database,
   `ADMIN_KEY` (the Coach Admin password) and, for subs reminders,
   `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `CRON_SECRET`.
5. **Financial Admin**: each team's password is set the first time, from the
   sign-in screen's "Setting up a team for the first time?" link, with the
   Coach Admin password.

Built-in drills and a season plan are optional and live in `drill-pack/`
(empty by default; see its README).

## Many clubs in one app

Set `ROOT_DOMAIN` (e.g. `grassroots-club-hub.co.uk`) and point it and its wildcard
(`*.grassroots-club-hub.co.uk`) at the deployment:

- **The root domain** is the platform's own site (`app/platform/`): what the
  hub does, **find your club**, and **sign up**, where a club picks its name,
  web address, contact email and coach password.
- **Each club** lives at its own subdomain (`riverside.grassroots-club-hub.co.uk`).
  `proxy.ts` and `lib/tenant.ts` work out the club from the address;
  `lib/kv.ts` stores everything for it under its own key prefix
  (`t:riverside:…`), so clubs never see each other's data. Its coach password
  is kept hashed in the platform's club list (`lib/tenants.ts`).
- **The default club**: without `ROOT_DOMAIN` (or on any other address, like a
  preview), the hub runs a single club with `ADMIN_KEY` as its password and its
  data unprefixed.
- The monthly subs reminders go to every club.

Trying it locally: `ROOT_DOMAIN=localhost:3000 npm run dev`, then open
`http://localhost:3000` (the platform) and `http://<club>.localhost:3000`.

Awards regression checks: `node --test lib/seasonAwards.test.mjs` (scoring,
API permissions and validation, ballot replacement, and storage key contracts).

## Hosting on Render

`render.yaml` is a Render Blueprint for the app and its reminder job.

1. **Database:** create an Upstash Redis database (upstash.com), in the EU
   region nearest Render's Frankfurt. Keep its REST URL and token.
2. **Blueprint:** in Render, **New → Blueprint**, pick this repo, and fill in
   the values it asks for:
   - `KV_REST_API_URL`, `KV_REST_API_TOKEN`: from Upstash.
   - `ROOT_DOMAIN`: your domain, e.g. `grassroots-club-hub.co.uk`.
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`: for subs reminders (generate a
     pair with `npx web-push generate-vapid-keys`).
   - `TRAINING_PLANS_OWNER_KEY`: optional.
   - On the reminder job, `APP_URL`: the web service's `onrender.com` address.

   `CRON_SECRET` is generated for you and shared with the reminder job.
   Leave `ADMIN_KEY` unset: on a platform every club has its own password.
3. **Domain:** in the web service's **Settings → Custom Domains**, add your
   domain and its wildcard (`*.grassroots-club-hub.co.uk`), and create the DNS records
   Render shows (a wildcard needs an extra record for its certificate). Every
   club's address then works with HTTPS.
4. **Email:** password resets and welcome emails go through Resend
   (resend.com). Add your domain there, create the DNS records it shows at
   your domain's DNS (they sit alongside Render's), and once it's verified set
   `RESEND_API_KEY` and `EMAIL_FROM` (e.g.
   `Grassroots Club Hub <hello@grassroots-club-hub.co.uk>`) on the web service.
   Until then, emails are written to the service's logs instead.
5. Open your domain: the platform's site, ready for the first club to sign up.

The plans in `render.yaml` are Starter for the web service (always on: the
free plan sleeps, so the first visit after a quiet spell takes a minute) and
the cron job. Change them in the file or the dashboard.

## Developing

```
npm install
npm run dev
```

Before shipping a change: `npx tsc --noEmit`, `npm run lint` and `npm run build`.
