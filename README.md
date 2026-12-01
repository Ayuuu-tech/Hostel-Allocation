# HAAS — Hostel Allocation Automated System

Role-based, real-time hostel and room allocation for BML Munjal University.

| Path        | What                                                   |
|-------------|--------------------------------------------------------|
| `frontend/` | Next.js 16 (App Router) + TypeScript + Tailwind 4      |
| `backend/`  | NestJS 11 REST API + Prisma 6 (PostgreSQL)             |
| `shared/`   | TypeScript enums, hostel catalogue and brand colours, used by both apps |

> Status: **all 16 phases done** (plan and history in [docs/PHASES.md](docs/PHASES.md)). Phases 10–15 added emailed one-time codes for sign-up and login, forgot password, account lockout after 5 wrong passwords with admin unlock, and email delivery through n8n + Resend. Phase 16 added security headers and a CSP. Earlier phases: scaffold + seed, auth + RBAC, registration + eligibility + gender enforcement, warden module, concurrency-safe room selection + live updates, swaps / overrides / audit log, preference fallback, 360° tours + complaints, dashboards + PWA.

## Quick start

```bash
cp .env.example .env          # dev defaults work as-is
npm install                   # also builds /shared
```

### Option A: Docker (full stack: Postgres + MinIO + API + web)

```bash
docker compose up --build
```

The backend container applies migrations and runs the (idempotent) seed on startup.

| Service       | URL                          |
|---------------|------------------------------|
| Web           | http://localhost:3000        |
| API           | http://localhost:4000/api/health |
| MinIO console | http://localhost:9001 (`S3_ACCESS_KEY` / `S3_SECRET_KEY`) |
| Postgres      | localhost:5433               |

### Option B: no Docker (local Postgres, runs as your user, no root)

Needs PostgreSQL binaries (`initdb`, `pg_ctl`) on your PATH.

```bash
npm run db:start              # creates ./.localdb on first run; listens on localhost:5433
npm run db:migrate            # apply migrations
npm run db:seed               # 8 hostels, 204 rooms, admin, wardens, sample students
npm run dev:backend           # http://localhost:4000/api
npm run dev:frontend          # http://localhost:3000
npm test                      # backend Jest suite (uses a separate haas_test DB, migrated + seeded automatically)
npm run test:concurrency      # just the concurrency suite, verbose
npm run db:stop
```

**Open it from a phone or another laptop on the same Wi-Fi:** run `ip -4 addr` (Linux) or `ipconfig` (Windows) to find this machine's address, e.g. `10.7.10.177`, then open `http://10.7.10.177:3000` on the other device. In development the site calls the API on port 4000 of the same host, the API accepts private-network origins (10.x, 172.16–31.x, 192.168.x), and Next.js allows them as dev origins. Production only accepts `FRONTEND_ORIGIN` (comma-separated for several). Some campus networks block devices from reaching each other; then use a phone hotspot.

File uploads use `STORAGE_DRIVER=local` (writes to `./uploads`) when MinIO isn't running.

Sign-up and login ask for an emailed 6-digit code. In development every code is also **printed in the backend terminal** (`[Mail] otp.login code for aarav.student@bmu.edu.in: 123456`), so the seeded accounts work without a real inbox. See [Email codes, password reset and lockout](#email-codes-password-reset-and-lockout-phases-1015).

## Dev logins (from the seed)

| Role    | Email                          | Password (`.env`)      |
|---------|--------------------------------|------------------------|
| Admin   | admin@bmu.edu.in               | `SEED_ADMIN_PASSWORD`  |
| Warden  | warden.boys@bmu.edu.in (BSH, RTH, Maitri) | `SEED_WARDEN_PASSWORD` |
| Warden  | warden.apartments@bmu.edu.in (Apt A, Apt B) | `SEED_WARDEN_PASSWORD` |
| Warden  | warden.girls@bmu.edu.in (Gargi, KCH, APJ) | `SEED_WARDEN_PASSWORD` |
| Student | aarav.student@bmu.edu.in (male) / diya.student@bmu.edu.in (female) | `SEED_STUDENT_PASSWORD` |

After the password, enter the code from the backend terminal (or set `LOGIN_OTP_REQUIRED=false` to skip it locally).

The table shows the defaults. Your own staff accounts can be set in `.env` (`SEED_ADMIN_EMAIL`, `SEED_WARDEN_BOYS_EMAIL`, `SEED_WARDEN_GIRLS_EMAIL`, …), and `SEED_SAMPLE_STUDENTS=false` leaves out the demo students. The automated tests always seed the default demo accounts in their own database.

## Auth & access control

- `POST /api/auth/register` creates a **student** in `pending_verification` (step 1 of registration) and emails a sign-up code; the session starts only once the code is entered. Staff accounts are never self-registered.
- `POST /api/auth/login` checks the password, then emails a login code (`{otpRequired: true, challenge}`); `POST /api/auth/otp/verify` exchanges the code for the session. Also `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/auth/me`.
- The access token is a 15-minute JWT returned in the response body; the frontend keeps it in memory only. The refresh token is an opaque value in an httpOnly cookie (`haas_rt`, path `/api/auth`), stored hashed, and **rotated on every use**. Replaying an old one revokes the whole session family.
- Every route requires a valid token unless marked `@Public()`. Each request reloads the user from the DB, so a suspension takes effect immediately. `@Roles(...)` restricts by role. Pending accounts can only reach routes marked `@AllowPending()`.
- Rate limits (per `AUTH_RATE_TTL_SECONDS` window): login/register attempts per **IP + email** (`AUTH_RATE_LIMIT`, default 10), which stops password guessing against one account; plus a generous per-IP ceiling for login/register/refresh (`AUTH_IP_RATE_LIMIT`, default 300), because a whole campus can share one public IP. Refresh is not limited per account: it needs the secret cookie, and every full page load calls it.
- Admins change account status via `PATCH /api/users/:id/status`: pending → active/deactivated, active → suspended/deactivated, suspended → active/deactivated, deactivated → active. Suspending or deactivating revokes all sessions. Every change is audited.

## Registration & hostel visibility

1. `POST /api/auth/register`: name, email, password → pending student
2. `PUT /api/registration/academic`: gender, roll no, batch, year, programme, category (editable until step 3)
3. `POST /api/registration/consent` `{ "accepted": true }`: anti-ragging undertaking, timestamped. The account becomes **active** and academic details + gender are locked.

`GET /api/hostels`, `/api/hostels/:id`, `/api/hostels/:id/rooms` and `/api/rooms/:id` all go through `HostelAccessService`:

| Role    | Sees |
|---------|------|
| Student | hostels of their own gender **and** whose eligibility rules they match. A hostel with no rules is open to all of that gender; otherwise the student must match at least one rule (a null field matches anything). |
| Warden  | their assigned hostels only |
| Admin   | everything |

Anything else returns **403**: opposite-gender hostels, ineligible hostels, and another warden's hostels. That covers every hostel, room-list and single-room URL; hiding in the UI isn't relied on. See `backend/test/gender-enforcement.int.spec.ts`.

## Warden module (`/api/manage/*`, wardens + admins)

Every route checks the hostel against `HostelAccessService`: a warden can only touch their assigned hostels (otherwise 403), and an admin can touch any. Every change is written to the audit log.

| Area | Endpoints | Notes |
|------|-----------|-------|
| Occupancy | `GET hostels/:id/occupancy` | totals, per floor / room type, resident list |
| Eligibility rules | `GET/POST hostels/:id/rules`, `DELETE hostels/:id/rules/:ruleId` | apply to new selections immediately; existing allocations are not affected |
| Rooms | `POST hostels/:id/rooms`, `PATCH rooms/:id`, `PATCH rooms/:id/maintenance`, `DELETE rooms/:id` | capacity comes from room type; a room can't shrink below its occupancy; maintenance blocks new allocations but keeps residents; only empty rooms with no allocation history can be deleted |
| Allocation windows | `GET/POST hostels/:id/windows`, `POST .../:windowId/open`, `POST .../:windowId/close` | scheduled windows open and close by the clock; `open` starts one early, `close` ends one now or cancels it. Overlapping live windows are rejected, by the API and by a Postgres exclusion constraint |

Room and hostel changes take `SELECT … FOR UPDATE` row locks (`backend/src/common/locks.ts`), the same locks room selection will use.

## Room selection (the critical path)

`POST /api/rooms/:id/select` (active students only) runs in one transaction:

1. `SELECT … FROM rooms WHERE id = $1 FOR UPDATE`: every selection of that room queues on this row lock and sees the occupancy committed by the one before it.
2. Re-check against the locked row: the hostel's allocation window is open, the student has no active allocation, the room isn't under maintenance, and `currentOccupancy < capacity`.
3. Insert the allocation, increment occupancy, set status (`partial`/`full`), write the audit log, commit.
4. Otherwise roll back and return a clear error with a `code`: `409 ROOM_FULL` ("this room just got taken"), `409 ROOM_MAINTENANCE`, `409 ALREADY_ALLOCATED`, `403 WINDOW_CLOSED`. Opposite-gender / ineligible rooms are 403 before the transaction starts.

After commit, the new room state is broadcast over Socket.io (namespace `/live`, event `room:updated`) to everyone viewing that hostel. Sockets authenticate with the access token, and subscribing to a hostel goes through the same access check as the REST API, so students never receive updates about hostels they can't see. Warden room/maintenance changes and window open/close (`window:updated`) are broadcast too.

Backstops if application code were ever wrong: the `CHECK (currentOccupancy <= capacity)` constraint and the one-active-allocation-per-student partial unique index.

### Concurrency tests

```bash
npm run db:start
npm run test:concurrency
```

`backend/test/concurrency.int.spec.ts` starts the API on a random port and fires real parallel HTTP requests. After each test it asserts, for every room, that occupancy equals the number of active allocations and never exceeds capacity, and that no student holds two active allocations.

| Scenario | Expected |
|----------|----------|
| 40 students → one triple | exactly 3 succeed, 37 × `409 ROOM_FULL` |
| 30 students → the last bed of a double | exactly 1 succeeds |
| 10 rounds × 20 students → a single | exactly 1 winner every round |
| 60 students retrying across 5 rooms (11 beds) | exactly 11 allocations |
| one student → 6 rooms at once | exactly 1; the other 5 roll back (`ALREADY_ALLOCATED`) |
| warden flags maintenance mid-rush | nobody gets in after the flag; counts consistent |
| window closes mid-rush | later requests get `WINDOW_CLOSED`; counts consistent |
| 10 simultaneous approvals of one swap | applied exactly once |
| a move swap into the last bed vs 20 students selecting it | exactly one occupant |
| two exchanges with the same partner approved at once | one applies, the other 409; no deadlock |
| 5 allocation runs triggered at once | exactly one runs, the rest 409 |
| a preference run vs 20 students live-booking the same last bed | exactly one occupant |
| students withdrawing preferences while a run processes them | each ends up withdrawn **or** allocated, never both |

Sanity check that the suite really detects overbooking: replace `lockRoom(tx, roomId)` in `allocations.service.ts` with a plain `findUnique` and the selection tests fail. Replace `lockRooms(...)` in `SwapsService.approve` with a plain read and the swap race tests fail.

## Allocations, swaps and overrides

| Who | Endpoint | What |
|-----|----------|------|
| Student | `GET /api/allocations/me`, `GET /api/allocations/me/history` | current room; all past allocations |
| Student | `POST /api/swaps` `{ targetRoomId \| targetRollNo, reason }` | **move** to a room with a free bed, or **exchange** rooms with another student (by roll number). One pending request at a time. |
| Student | `GET /api/swaps/mine`, `POST /api/swaps/:id/cancel` | own requests plus exchanges that involve you |
| Admin / Warden | `GET /api/manage/swaps?status=&actionable=`, `POST /api/manage/swaps/:id/approve`, `POST /api/manage/swaps/:id/reject` | approve applies both sides in one transaction; reject requires remarks. Admins decide anything. Wardens see requests touching their hostels and can decide only those where **every** room is in their hostels (`canDecide`); anything crossing into another hostel needs an admin (403). |
| Warden/Admin | `POST /api/manage/allocations/:id/vacate` | ends an allocation (wardens: own hostels only) |
| Admin | `POST /api/manage/allocations/assign` `{ studentId, roomId, reason }` | override: place or move a student. Ignores windows and eligibility rules, never the gender rule, capacity or maintenance. |
| Admin | `GET /api/admin/audit?action=swap.&entityId=&actorId=&from=&to=` | audit log browser (`action` ending in `.` is a prefix) |

**Approving a swap** locks the request row (so it can only be applied once), then both rooms in id order (so concurrent swaps can't deadlock). Under those locks it re-checks that each student is still in the room the request names, the gender rule, capacity and maintenance. It then ends the old allocations (`swapped_out`), creates the new ones, sets the request to `applied` and writes the audit log, all in one transaction. If anything changed since the request, nothing is applied and the request stays pending for the admin to reject. Requests go straight from `pending` to `applied`; `approved` is never stored on its own.

Exchange requests don't need the partner's consent in this version; the partner sees the request under "Requests involving you", and the admin decides.

## Preference fallback (Phase 7)

Students who miss live selection rank the hostels they want; an admin then runs a batch allocation.

| Who | Endpoint | What |
|-----|----------|------|
| Student | `GET/PUT/DELETE /api/preferences/me` `{ rankedHostelIds }` | submit or replace a ranked list (1–8 hostels, only ones the student is eligible for, so opposite-gender or ineligible hostels get 403); withdraw while pending. One open preference per student (partial unique index). Not allowed once the student has a room. |
| Admin | `GET /api/admin/allocation-runs` | pending count + run history |
| Admin | `POST /api/admin/allocation-runs/preview` | dry run: exactly what a run would do now; writes nothing |
| Admin | `POST /api/admin/allocation-runs` | run it |

**How a run allocates** (`backend/src/preferences/`):
- **Order:** first come, first served by submission time.
- **Placement:** each student gets their highest-ranked hostel that has a free bed. Partly-filled rooms are filled first, then by floor and room number (`planner.ts`).
- **Re-checks at run time:** the account is active, the student doesn't already have a room, gender and eligibility rules are re-checked, maintenance rooms are skipped, and capacity is checked.
- **Locking:** each student is placed in their own transaction under the same room lock as live selection, so runs and live selection can't double-book.
- **One run at a time,** enforced by a partial unique index.
- **Recorded:** the outcome on every preference (`allocated`, `no_capacity`, `not_eligible`, `already_allocated`, `inactive`, `withdrawn`); a run record with counts; each placement audited as `allocation.create` (`source: preference_batch`) plus `allocation_run.complete`. Placed students get a private live notification.

## 360° tours & complaints (Phase 8)

**Tours.** Wardens (their hostels) and admins upload an **equirectangular 360° photo** (about 2:1, e.g. 4096×2048; JPEG/PNG/WebP up to 20 MB) for a hostel or a room. It can come from a 360° camera (Insta360, Ricoh Theta…) or a phone's photo-sphere mode.
- Students open it in an in-browser viewer (Pannellum, open source) to look around before choosing.
- Endpoints: `POST|DELETE /api/manage/hostels/:id/tour`, `POST|DELETE /api/manage/rooms/:id/tour` (multipart field `file`).
- **Upload checks:** the file type is detected from the file's bytes, not its name or the browser's claim. Panoramas must be about 2:1 and at least 2000 px wide. Replacing or removing a tour deletes the old file. Every change is audited.

**Linked Google 360° views.** Instead of uploading, a warden can paste a Google Maps link to a 360° photo (Share → Copy link), the embed code, or a panorama id: `POST /api/manage/hostels/:id/tour-link`, `POST /api/manage/rooms/:id/tour-link` `{ url, applyToType? }`.
- It's shown through Google's official Maps embed (allowed by Google, keeps Google's and the photographer's attribution, and no images are copied). `applyToType` also fills every other room of the same type in that hostel that has no tour.
- **BMU's official virtual tour** (bmu.edu.in → Campus life → Virtual tour) is published on Google Maps. `npm run tours:bmu` links its hostel scenes where no tour exists yet:
  - each hostel gets the boys' or girls' common room;
  - boys' double and triple rooms, and girls' single and double rooms, get the matching official room view.
- These are generic per room type, not a specific hostel's rooms, so wardens should replace them with their own photos where rooms differ.
- When a CSP is added (Phase 10), it must allow `frame-src https://www.google.com`.

**BMU virtual tour.** `/tour` (public) and every hostel's "360° tour" button show **BMU's official virtual tour exactly as on bmu.edu.in**, using the provider's own embed link (`BMU_VIRTUAL_TOUR` in `shared/src/streetview.ts`). It includes the Section Menu → Hostel (entrance, rooms, common rooms).
- The provider doesn't support opening directly at a section, so the page tells students to open Section Menu → Hostel.
- The second tour on BMU's page (ImmersiveTourz) refuses to be embedded, so it's offered as an "Alternate tour ↗" link.
- Wardens can also paste an EasyTourz embed link as a tour; only that exact URL format is accepted.

**Storage** (`backend/src/storage/`):
- `STORAGE_DRIVER=local` writes to `./uploads` (or `UPLOAD_DIR`), served by the API at `/uploads/…` with CORS headers so the viewer can load them.
- `STORAGE_DRIVER=s3` (the Docker stack) writes to the MinIO bucket and serves from `S3_PUBLIC_URL`.
- File names are random UUIDs.

**Complaints.**

| Who | Endpoints | |
|-----|-----------|---|
| Student | `POST /api/complaints` (multipart: `category`, `subject`, `description`, optional `photo` ≤ 5 MB), `GET /api/complaints/mine`, `GET /api/complaints/:id`, `POST …/:id/comments`, `POST …/:id/status` | only once they have a room; always filed against their current hostel; other students get 404 |
| Warden / Admin | `GET /api/manage/complaints?status=&hostelId=&category=`, `GET …/:id`, `POST …/:id/comments`, `POST …/:id/status` | wardens see and act only on their hostels (403 otherwise) |

- **Statuses:** staff move tickets `open → in_progress → resolved → closed` (or close directly). The student who raised it can only confirm a resolved ticket (`closed`) or say it isn't fixed (`reopened`).
- **History:** every reply and status change goes into the ticket's thread (`complaint_updates`) and the audit log.
- **Live updates:** the student and the hostel's wardens get them.

## Dashboards & PWA (Phase 9)

**Dashboards.**
- **Students** see a progress checklist: registration, room status (what to do next), open complaints.
- **Wardens** (their hostels) and **admins** (all hostels) see totals, action cards and an Analytics section.
- `GET /api/manage/analytics[?hostelId=]` returns:
  - beds by hostel: occupied / free / blocked by maintenance;
  - new allocations per day for the last 14 days (India time);
  - complaints by status and category, plus the median hours to first resolution;
  - swaps by status;
  - for admins only, a student funnel (registered → completed registration → allocated, and pending preferences).

**PWA.** The app can be installed on phones and desktops ("Install app" in the footer, or the browser's install button).
- `app/manifest.ts`: name "BMU Hostels", starts at `/dashboard`, standalone, navy theme. Icons are cut from the BMU logo emblem. There are shortcuts to My room, Complaints and Virtual tour.
- `public/sw.js` (registered in production builds only):
  - content-hashed app code is cached permanently;
  - pages are fetched from the network first, falling back to the last cached copy, then `public/offline.html`;
  - API calls are never cached, so availability and personal data are always live.
- Headers (`next.config.ts`): `X-Frame-Options: DENY`, `nosniff`, a strict `Referrer-Policy`; `/sw.js` is served uncached with its own CSP.
- Verified in Chrome: installable (no installability errors). With the server stopped, visited pages still open and other pages show the offline screen.

## Email codes, password reset and lockout (Phases 10–15)

| Endpoint | Body | What it does |
|---|---|---|
| `POST /api/auth/register` | name, email, password | Creates the student (or restarts an unverified sign-up) and emails a sign-up code |
| `POST /api/auth/login` | email, password | Right password → emails a login code. Unverified email → emails a sign-up code instead |
| `POST /api/auth/otp/verify` | challengeId, code | Sign-up or login code → session (cookie + access token) |
| `POST /api/auth/otp/resend` | challengeId | New code for the same challenge; the old code stops working |
| `POST /api/auth/password/forgot` | email | Emails a reset code. Same answer whether or not the account exists |
| `POST /api/auth/password/reset` | email, code, password | New password; signs out every device |
| `POST /api/users/:id/unlock` | – | Admin only: reopens a locked account |

**Codes.** 6 digits from `crypto.randomInt`, valid 10 minutes, single use. Only an HMAC of the code is stored (`otp_challenges`), keyed by the server secret and the challenge id. 5 wrong codes kill the challenge ("Too many incorrect codes. Start again."). Resend waits 60 s between sends and allows 5 sends. Starting a new challenge cancels the older one for the same purpose. Errors carry a `code` (`OTP_WRONG`, `OTP_EXPIRED`, `OTP_TOO_MANY`, `OTP_INVALID`, `OTP_RESEND_WAIT`, `OTP_RESEND_LIMIT`) for the UI.

**Lockout.** Each wrong password adds 1 to `users.failedLoginCount` in a single atomic `UPDATE`, so parallel guesses can't slip past the limit and exactly one request performs the lock. The 3rd and 4th wrong passwords warn ("2 attempts left…"). The 5th (`LOGIN_LOCK_THRESHOLD`) sets `lockedAt`, signs the user out everywhere, writes `user.lock` (with the IP) to the audit log, and emails the student and `ADMIN_ALERT_EMAIL`. A locked account gets **423** `ACCOUNT_LOCKED` on login, token refresh and every API call, even with the right password. A correct password resets the count.

- Admins see a **Locked** badge, an **Unlock** button and a "Locked only" filter on Admin → Users.
- If the admin's own account is locked: `npm run user:unlock -w backend -- admin@bmu.edu.in`.
- A password reset never unlocks an account; the reset page says so.
- Trade-off: anyone who knows a student's email can lock it with 5 wrong passwords. That is the agreed rule (only the office reopens accounts); the audit log keeps the IP of every lock.

**Email delivery** (`MAIL_DRIVER`):

| Driver | Use |
|---|---|
| `log` | Prints to the console. Default; the test suite always uses it |
| `resend` | Calls the Resend API directly with `RESEND_API_KEY` |
| `n8n` | Posts to the n8n webhook (`N8N_WEBHOOK_URL`, secret `N8N_WEBHOOK_SECRET`), which routes by event and sends through Resend. Setup: [n8n/README.md](n8n/README.md) |

The backend renders every email itself (`backend/src/notifications/templates.ts`), so all drivers send identical mail. Code emails that can't be sent fail the request with 503 in production; notices (locked, unlocked, password changed) never undo the action. Outside production, failed sends only log a warning and codes are printed, because Resend's test sender (`onboarding@resend.dev`) only delivers to the Resend account's own email until a domain is verified.

## Security headers (Phase 16)

- **Web** (`frontend/next.config.ts`): a Content-Security-Policy allowing scripts/styles from the site itself, connections only to the API (HTTP + WebSocket), and frames only from the two tour hosts (`www.google.com` for Street View, `easytourz.com` for BMU's tour); `frame-ancestors 'none'`, `object-src 'none'`. Scripts allow `'unsafe-inline'` because Next.js inlines its bootstrap scripts. Set `NEXT_PUBLIC_MEDIA_ORIGIN` if uploaded 360° photos are served from S3/MinIO instead of the API. Also `Permissions-Policy`, `X-Frame-Options: DENY`, `nosniff`.
- **API** (`backend/src/app.setup.ts`): `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, no `X-Powered-By`.

## Bulk allocation from a CSV (Phase 17)

Wardens (their own hostels) and admins (any hostel) open **Bulk allocate**, download the template, upload a CSV and see a preview before anything is saved.

| Column | Required | Meaning |
|---|---|---|
| `email` or `roll_no` | one of them | Finds the student's account |
| `name` | no | For the report (and for new accounts) |
| `hostel` | no | Code (`BSH`) or full name; otherwise the system picks |
| `room` | no | A specific room (give `hostel` too if the number exists in several hostels) |
| `group` | no | Same value = same room (friends) |
| `gender`, `year`, `stream`, `batch` | only for new accounts | Same rules as sign-up |

- **Rules:** gender and eligibility rules apply, wardens only reach their own hostels, and full or maintenance rooms are skipped. Without a hostel, students fill partly-filled rooms first, then one hostel at a time. A group that fits no single room is placed separately, with a warning.
- **Safety:** each student (or group) is placed in its own transaction under the same room locks as live selection, on fresh data, so a bulk upload and live selection can run together without overbooking (tested). One bad row never blocks the others; every row gets a reason.
- **Undo:** "Undo" takes back every room the upload gave out that is still in use. Students who moved since are left alone and reported as skipped. Undone once, by the uploader or an admin.
- **Create accounts** (opt-in): unknown students get a pending account plus an invite email. They set a password through Forgot password and accept the anti-ragging undertaking at first sign-in.
- **Records:** everything is audited (`allocation_batch.create/undo`, `allocation.create`, `allocation.vacate`, `user.bulk_create`) and each student is emailed. API: `POST /api/manage/bulk-allocations/preview`, `POST /api/manage/bulk-allocations`, `GET /api/manage/bulk-allocations[/:id]`, `POST /api/manage/bulk-allocations/:id/undo`.

## Roommate matching (Phase 18)

Students answer 10 quick lifestyle questions on **Roommates → My preferences**: bedtime, wake-up, lights, noise, study time, tidiness, guests, AC, food in the room, chattiness. Languages are optional. Up to 2 answers can be marked **must-have**.

- **Score** (`compatibility()` in `shared/src/lifestyle.ts`): weighted (bedtime, lights and noise ×3; wake-up, tidiness and guests ×2; the rest ×1). Closer answers score higher, and "doesn't matter" counts as a match. A broken must-have on either side makes it *not a match*. A shared language adds +5. Every score comes with plain reasons ("Same bedtime", "Different guests").
- **Privacy:** only the student sees their own answers. Everyone else, wardens included, sees scores and reasons. The audit log records only that preferences changed. Appearing in suggestions is opt-in (`discoverable`).
- **Room map:** a match % on every occupied room, a "Best matches for you" row (60%+), and reasons in the room card.
- **Find a roommate:** top 10 suggestions. They're the same gender, have no room yet, share an eligible hostel and aren't ruled out by a must-have; ties go to whoever answered more of the same questions. Students send requests, accept them (groups merge, max 3), decline, cancel, or leave a group, with emails and live updates.
- **Booking together:** `POST /api/rooms/:id/select {withGroup: true}` books a bed for every group member without a room, in one transaction under the room lock. Either all members get a bed or none do. Every member's gender and eligibility are checked. Tested: two groups racing for one room never overbook it.
- **Automatic matching:** "Match roommates by lifestyle" in bulk upload and in allocation runs (`matchRoommates`). Rooms are ranked by `rankByFit()`: good-fit partly-filled rooms (60%+) first, then empty rooms, then poor fits, then rooms where a must-have is broken. Students without preferences are placed as before.
- **Wardens:** Roommate harmony in the hostel's occupancy tab lists shared rooms, worst fit first, with residents' ratings and anonymous comments.
- **Feedback:** `ROOMMATE_FEEDBACK_AFTER_DAYS` (default 21) days after moving in with someone, My room asks "How is living with your roommates?" (1–5 stars and an optional comment), once per room.
- **API:** `GET/PUT/DELETE /api/lifestyle/me`, `GET /api/hostels/:id/matches`, `GET /api/roommates`, `GET /api/roommates/suggestions`, `POST /api/roommates/requests`, `POST /api/roommates/requests/:id/{accept|decline|cancel}`, `POST /api/roommates/leave`, `GET/POST /api/roommates/feedback`.

## Tests

`npm test` runs 32 suites (362 tests) against the separate `haas_test` database. Auth-related suites: `auth`, `signup-otp`, `login-otp`, `otp`, `password-reset`, `lockout`, `rate-limit`, `notifications`, `security-headers`. Tests read emailed codes from `NotificationsService.outbox`; nothing is ever sent.

## Database guarantees

Besides the Prisma schema, the init migration adds rules enforced by Postgres itself:

- `CHECK (0 <= currentOccupancy <= capacity)` on rooms, so overbooking is impossible even if application code is wrong
- partial unique index: at most one **active** allocation per student
- swap requests must name a target room or a target student
- `audit_logs` is append-only (a trigger rejects UPDATE/DELETE)
- no two live (scheduled/open) allocation windows for the same hostel can overlap (exclusion constraint)
- one open preference per student; only one allocation run at a time (partial unique indexes)

## Theme

All accent colours come from the BMU logo (`frontend/public/brand/bmu-logo-white.png`); tokens are defined in `frontend/app/globals.css`. The logo has a white wordmark, so it always sits on the deep navy header band.
