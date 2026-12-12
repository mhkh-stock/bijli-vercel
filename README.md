# Bijli Map — Vercel + Neon

Live: https://bijli-vercel.vercel.app
Original Bijli frontend restored in `public/` (index/app/admin/login/
register/nav.js/styles.css exactly as the original app, plus districts/
district pages and sitemap recreating the original server-rendered
district pages over the API) + one Vercel Function (`api/index.mjs`,
reached via the `/api/(.*)` rewrite in `vercel.json` — a plain
`api/[...path]` catch-all only matches a single segment on Vercel, so
multi-segment routes like `/api/auth/me` 404'd at the edge) + Neon
Postgres. `/admin` rewrites to `admin.html`.

## Environment variables (names only — values set in Vercel, never in code/chat)

| Name | Who sets it | Notes |
|---|---|---|
| `DATABASE_URL` | Vercel/Neon integration | Pooled Neon URL. `POSTGRES_URL` / `POSTGRES_PRISMA_URL` / `NEON_DATABASE_URL` are also accepted. |
| `ADMIN_CODE` | **Hashir only** | ≥16 chars. Unset/short = master routes 503 (fail-closed). |
| `CNIC_SECRET` | **Hashir only** | ≥16 chars. HMAC key for CNIC hashes. Unset/short = signup 503 (fail-closed). **Decide before launch/import: changing it later breaks one-account-per-CNIC dedup.** |
| `THROTTLE_SALT` | Optional | IP-hash salt; defaults derived from `ADMIN_CODE`/`CNIC_SECRET`. |

Check state without secrets: `GET /health` →
`{"ok":true,"admin_configured":...,"signup_configured":...,"districts":168,"signup_open_districts":76}`.

## Database

Schema + seed are ensured automatically on first DB use per cold
start (idempotent DDL/seed in `lib/schema-sql.mjs`, generated from
`db/migrations/` by `scripts/gen-schema-sql.mjs`, advisory-locked,
seed-once marker). No manual migration step; `scripts/migrate.mjs`
remains a manual repair path. Seed = 168 districts, 11 DISCOs,
5 EXAMPLE grids with EXAMPLE Monday schedules. No users, no real
schedules seeded. **No database file exists in this tree** — the
build fails if one appears.

## Honesty rules baked in (never regress)

- **168 districts, signup open in 76, schedules as admins publish
  them.** The other 92 districts (incl. all GB/AJK) are
  **fail-closed**: nobody can claim them until a CNIC prefix is
  verified from a reliable source. Never guess a code. Zhob in,
  Lehri out.
- **CNIC check = district-code check only** (first 3 digits vs the
  district's public prefix). It is **not identity verification and
  not NADRA verification** — UI and API say so in those words.
- **Full CNIC never stored:** HMAC hash (`CNIC_SECRET`) + public
  3-digit code.
- **EXAMPLE labelling everywhere:** seeded EXAMPLE grids/schedules
  carry `is_example` in every response, an EXAMPLE warning banner,
  and schedule age/stale (>30 days) reporting.
- Schedules/messages login-gated to the user's own district; grid
  admins publish only their own grid; admins created by master only,
  never self-registration; master fails closed without `ADMIN_CODE`.
- DB-backed throttling + login lockout (5 fails → 15 min), HttpOnly
  cookies, security headers, DISCO shown only where unambiguous
  (else helpline 118).

## Local test

```
npm install
npm test        # handler flows + real migration/store on pg-mem
npm run build   # files/syntax/roster (168/76)/secret/DB-file verification
```

## Limits

District pages are client-rendered from `/api/districts` + `/api/grids`
(grid names public, schedules login-gated) rather than server-rendered
as in the original; content and honesty rules are the same. No email
password reset (master reset).
CNIC check limits above are inherent, not a porting gap.

## Updates

This app checks for updates automatically: `public/update.js` compares its
`APP_VERSION` against `public/version.json` on load and every 30 minutes,
and shows an "Update now" banner when a newer version is live. A small
version chip in the bottom-right corner also lets users check manually.

On every push, bump the version in all three places so they stay in sync:

1. `public/version.json` — `version` (and `buildDate` / `notes`)
2. `public/update.js` — `APP_VERSION`
3. `package.json` — `version`

Pushing to GitHub (`main`) auto-deploys on Vercel; once the deploy is live,
users on the old version get the update banner and can update in one tap.
