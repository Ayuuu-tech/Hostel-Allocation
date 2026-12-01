# HAAS: phase plan

Phases 1–9 are done. This file plans the next round: email OTP for sign-up, login and password reset, account lockout after wrong passwords, and an n8n workflow that sends every email. The old Phase 10 (hardening) moves to the end as Phase 16, so it also covers the new endpoints.

| Phase | What | Status |
|---|---|---|
| 1–9 | Scaffold, auth + roles, registration + eligibility, warden tools, live room selection, swaps, preference runs, 360° tours + complaints, dashboards + PWA | Done |
| 10 | n8n email workflow + backend notification service | Done |
| 11 | OTP engine + resend API | Done |
| 12 | Sign-up with email OTP | Done |
| 13 | Login with password + OTP | Done |
| 14 | Forgot password | Done |
| 15 | Lock account after 5 wrong passwords, admin unlock | Done |
| 16 | Hardening, CSP, full README (was Phase 10) | Done |
| 17 | Bulk allocation from a CSV: preview, groups, undo, create missing accounts | Done |
| 18 | Roommate matching: lifestyle profile, match scores, find a roommate, group booking, auto-matching, harmony and feedback | Done |

Each phase ends with its tests passing (`npm test`) and the README updated, same as before.

### What changed from the plan while building

- **Email provider:** Resend. The backend renders every email and sends it through `MAIL_DRIVER` = `log`, `resend` (direct) or `n8n` (webhook → Resend). The direct driver keeps email working when n8n isn't running.
- **One verify endpoint:** sign-up and login codes both go to `POST /api/auth/otp/verify` (instead of separate `/register/verify` and `/login/verify`).
- **Password reset takes email + code** (no challenge id), so the forgot step can answer identically for unknown emails. "Resend" on the reset page calls forgot again; requests within 60 s of the last code are ignored.
- **Dev convenience:** outside production every code is also printed in the backend terminal, because Resend's test sender only delivers to the Resend account's own address.
- **Admin's own lock:** `npm run user:unlock -w backend -- <email>` unlocks from the command line, since nobody else could do it from the Users page.
- **Warnings before the lock:** the 3rd and 4th wrong passwords say how many attempts are left.

---

## Phase 10: n8n email workflow

The backend never talks to a mail server itself. It posts an event to an n8n webhook, and n8n sends the email. Changing email wording, the mail provider, or adding WhatsApp/SMS later happens in n8n, without touching the backend.

```
Backend ──POST {event, to, data}──▶ n8n Webhook
          header X-HAAS-Secret        │
                                      ├─ IF secret matches ──no──▶ 401
                                      ├─ Switch on event
                                      │    otp.signup / otp.login / otp.reset ─▶ Send Email (code, expires in 10 min)
                                      │    account.locked   ─▶ email the student + email the admin
                                      │    account.unlocked ─▶ email the student
                                      │    password.changed ─▶ email the student
                                      └─ Respond 200 {sent: true}
```

**Backend**
- `NotificationsService.send(event, to, data)` posts to `N8N_WEBHOOK_URL` with header `X-HAAS-Secret: N8N_WEBHOOK_SECRET`, timeout 5 s, one retry.
- When `N8N_WEBHOOK_URL` is empty (dev and tests), it logs the email to the console instead, so OTPs show up in the backend terminal.
- The OTP is only ever sent to n8n, never returned by the API or written to the audit log.

**n8n**
- Workflow file committed at `n8n/haas-notifications.json`, so it can be imported with one click (Workflows → Import from file).
- Email node: SMTP credentials (for example Gmail with an app password) are entered in n8n, not in the HAAS `.env`.
- Running locally: `npx n8n` on `http://localhost:5678`. n8n supports specific Node LTS versions and this machine has Node 26, so check `n8n --version` starts; if not, run n8n with Node 22 (e.g. through `fnm`/`nvm`) while HAAS stays on Node 26.

**New env vars:** `N8N_WEBHOOK_URL`, `N8N_WEBHOOK_SECRET`, `ADMIN_ALERT_EMAIL`.

**Tests:** the service posts the right payload and secret (mocked HTTP); an n8n failure returns a clear error ("We couldn't send the email. Try again in a minute.") instead of crashing.

---

## Phase 11: OTP engine + resend API

One OTP system, used by sign-up, login and password reset.

**Table `otp_challenges`**

| Column | Notes |
|---|---|
| `id` (uuid) | The `challengeId` the frontend holds |
| `userId` | Who the code is for |
| `purpose` | `signup` / `login` / `reset` |
| `codeHash` | The 6-digit code is hashed; the plain code is never stored |
| `expiresAt` | 10 minutes after sending |
| `attempts` | Wrong codes entered, max 5 |
| `sendCount`, `lastSentAt` | For resend limits |
| `consumedAt` | Set once used; a code works only once |

**Rules**
- Code: 6 digits from `crypto.randomInt`.
- Wrong code → "Incorrect code. 4 tries left." After 5 wrong codes the challenge is dead: "Too many incorrect codes. Start again."
- Expired → "This code has expired. Tap Resend to get a new one."
- **Resend** `POST /api/auth/otp/resend {challengeId}`:
  - new code, the old one stops working, expiry resets;
  - 60 s cooldown ("You can resend in 42 s");
  - at most 5 sends per challenge.
- Only one live challenge per user and purpose; starting a new one cancels the old.

**Tests:** correct code, wrong code countdown, expiry, single use, resend cooldown and cap, old code dead after resend.

---

## Phase 12: Sign-up with email OTP

1. `POST /api/auth/register {name, email, password}` creates the student (`pending_verification`, `emailVerifiedAt = null`), sends `otp.signup`, and returns `{challengeId}`. **No login tokens yet.**
2. `POST /api/auth/register/verify {challengeId, code}` sets `emailVerifiedAt`, returns tokens, and the student continues to the existing onboarding steps (academic details, anti-ragging).
- Signing up again with an unverified email resends a code instead of failing with "already exists".
- Seeded users and existing accounts are marked verified in the migration.

**Frontend:** a 6-box code screen (paste works, auto-advance, phone number keypad), resend button with countdown, "Wrong email? Go back".

**Tests:** sign-up → verify → onboarding; login refused for an unverified account; existing registration tests updated.

---

## Phase 13: Login with password + OTP

1. `POST /api/auth/login {email, password}`: if the password is right, send `otp.login` and return `{challengeId, otpRequired: true}`, with no tokens.
2. `POST /api/auth/login/verify {challengeId, code}` returns tokens as login does today.
- Wrong password: same "Invalid email or password" as now (and counts towards the Phase 15 lock).
- `LOGIN_OTP_REQUIRED=false` turns the second step off for local development and the automated test suite; it is on by default.
- The login page shows the same code screen as sign-up.

**Tests:** password + code → signed in; correct password but no code → no tokens; wrong code → no tokens; existing auth tests run with OTP on and off.

---

## Phase 14: Forgot password

1. "Forgot password?" link on the login page.
2. `POST /api/auth/password/forgot {email}` always answers "If an account exists for this email, we've sent a code." so nobody can find out which emails are registered. Sends `otp.reset` if the account exists.
3. `POST /api/auth/password/reset {challengeId, code, newPassword}`:
   - same password rules as sign-up;
   - saves the new password and signs the user out on every device (all refresh tokens revoked);
   - sends `password.changed`;
   - writes `user.password_reset` to the audit log.
- A reset does **not** unlock a locked account. The page says: "Password changed. Your account is locked, so ask the hostel office to unlock it before signing in."

**Tests:** full reset flow; unknown email gives the same answer; old password stops working; old sessions are signed out.

---

## Phase 15: Lock after 5 wrong passwords, admin unlock

**New columns on `users`:** `failedLoginCount`, `lockedAt`.

- Each wrong password adds 1 (in one atomic update, so parallel guesses can't skip the limit). A correct password resets it to 0.
- On the **5th** wrong password:
  - set `lockedAt`;
  - sign the user out everywhere;
  - write `user.lock` to the audit log with the IP;
  - send `account.locked` to the student and the admin.
- Login to a locked account → **423** "Your account is locked after 5 wrong passwords. Contact the hostel office to unlock it."
- **Admin unlock:**
  - the Users page shows a "Locked" badge and an **Unlock** button;
  - the button calls `POST /api/users/:id/unlock`, which clears the lock and the count;
  - it writes `user.unlock` to the audit log and sends `account.unlocked`.
- The existing per-minute rate limits stay as a second layer.

**Known trade-off:** anyone who knows a student's email can lock that account by typing 5 wrong passwords. This is what the requirement asks for (only admin can reopen). The audit log records the IP of every attempt so the office can spot abuse. If it becomes a problem, the usual fix is to unlock automatically after 30 minutes or let a password reset unlock it.

**Tests:**
- 4 wrong passwords then the right one → signed in and the count resets;
- 5 wrong passwords → locked, and even the right password is refused;
- admin unlock → login works again;
- a warden or student can't call the unlock endpoint;
- 10 parallel wrong passwords still lock exactly once.

**Test-case documents:** Ryu's TC08 (Security) changes. The account now locks after 5 wrong passwords instead of being rate-limited at 11. Update `Ryu_Test_Cases.docx` once this phase lands.

---

## Phase 16: Hardening (was Phase 10)

- Validation review on every endpoint, including the new auth ones.
- CSP and security headers (frame-src for google.com and easytourz.com for the tours).
- Audit-log coverage check.
- Full README: setup, n8n import, env vars, how to run every test suite.
