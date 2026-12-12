# Bijli Map — Netlify conversion package

Static frontend (`public/`) + Netlify Functions (`/api/*`, `/health`) +
Netlify Database (managed Postgres, `@netlify/database`). Same proven pattern
as Salary/Mehngai. **Original SnapDeploy app is untouched and stays live until
Hashir decides cutover. Do NOT push this into the `bijli-map` repo**
(SnapDeploy auto-deploy could wipe its live DB; also verify the old repo
history never contained the SQLite DB before any future push there) — deploy
as its own Netlify site (or `netlify-app/` in a non-SnapDeploy repo, Base
directory = `netlify-app`). **No database file exists in this tree** — the
build fails if one appears.

## Honesty rules baked in (phase-2 fixes included)

- **168 district pages, signup open in 76, schedules as admins publish them.**
  The other 92 districts (incl. all GB/AJK) are **fail-closed**: nobody can
  claim them until a CNIC prefix is verified from a reliable source. Never
  guess a code. Zhob in, Lehri out.
- **CNIC check = district-code check only** (first 3 digits vs the district's
  public prefix). It is **not identity verification and not NADRA
  verification** — UI and API say so in those words. Anyone can type a number
  with the right prefix; never present this to a DISCO/government partner as
  verification. A CNIC also records registration place, not current residence.
- **Full CNIC never stored:** HMAC hash (`CNIC_SECRET`) + public 3-digit code.
  Signup fails closed (503) when `CNIC_SECRET` is unset/short.
- **EXAMPLE labelling everywhere:** 5 seeded EXAMPLE grids/schedules carry
  `is_example` in every response (including the schedule grid object), an
  EXAMPLE warning banner, and schedule age/stale (>30 days) reporting.
- Schedules/messages login-gated to the user's own district; grid admins
  publish only their own grid; admins created by master only, never
  self-registration; master fails closed without `ADMIN_CODE` (≥16 chars).
- DB-backed throttling + login lockout (5 fails → 15 min), HttpOnly cookies,
  security headers, DISCO shown only where unambiguous (else helpline 118).

## Environment variables (names only — Hashir sets values in Netlify, never in code/chat)

| Name | Who | Notes |
|---|---|---|
| `ADMIN_CODE` | **Hashir only** | ≥16 chars. Unset/short = master 503 (fail-closed). |
| `CNIC_SECRET` | **Hashir only** | ≥16 chars. HMAC key for CNIC hashes. **Decide before launch/import: changing it later breaks one-account-per-CNIC dedup.** For imported users to dedup against new signups it must equal the original app's CNIC secret. |
| `THROTTLE_SALT` | Optional | IP-hash salt; defaults derived from `ADMIN_CODE`/`CNIC_SECRET`. |
| `NETLIFY_DB_URL` | Netlify automatically | Do not set on the site. (Local import script only, Hashir's shell.) |

No `SESSION_SECRET` needed: session tokens are random and stored hashed.

## Local test

```
npm install
npm test        # 36 checks: handler flows + real migration/store on pg-mem
npm run build   # files/syntax/roster (168/76)/secret/DB-file verification
```

## Deploy (parent/Hashir — credit discipline first)

Free plan: **300 credits/month shared across ALL sites**. Production deploy =
15, previews free, bandwidth 20/GB, requests 2/10k. Never auto-deploy on push.

```
cd bijli-netlify && npm install && npm test
netlify sites:create --name bijli-map        # or netlify link
# Hashir sets ADMIN_CODE + CNIC_SECRET in dashboard env vars (never in chat)
netlify deploy --build            # preview (free)
#   /  168/76 honesty copy   /health ok   /api/districts total 168 signup_open 76
#   signup Lahore (352…) works, Gilgit fail-closed, EXAMPLE Gulberg labelled
netlify deploy --build --prod     # ONE production deploy = 15 credits
```
Dashboard route: build `npm run build`, publish `public`, functions
`netlify/functions`, Node 22; `netlify-app/` in a repo → Base directory =
`netlify-app`. Turn OFF automatic production deploys. Migrations apply on
deploy (preview branch first). Never edit an applied migration.

## Credit estimate (labelled estimate, shared 300/month pool)

- **Quiet month** (~2k visits, 1 prod deploy): 15 + ~1 bandwidth + ~1 requests
  ≈ **~17 credits** (≈2 in a no-deploy month).
- **Busy month** (~30k logged-in visits, 2 deploys): deploys 30 + bandwidth
  ~15 + requests ~25 ≈ **~70 credits**. Login-gated pages hit functions every
  visit, so Bijli burns requests faster than a static site — watch the pool.

## Cutover checklist (export → import → verify → Hashir decides)

1. Original stays live; Netlify runs in parallel until Hashir says cut over.
   **No push to the SnapDeploy repo.** Before any future push to the old repo,
   verify its history never contained `data/bijli.sqlite`.
2. Back up live SQLite DB first; work only on the copy.
3. `node scripts/export-sqlite.mjs <db-copy> export.json` (read-only, sessions
   excluded, lockouts reset). Contains password + CNIC HMAC hashes — private.
4. Decide `CNIC_SECRET` (see env table) **before** import. Dry-run
   `node scripts/import-postgres.mjs export.json`, then `--apply` with
   `NETLIFY_DB_URL` in Hashir's shell only. Preview branch first, then prod.
   Idempotent; ids remapped by natural keys; EXAMPLE grids reused, not doubled;
   Lehri rows reported + skipped, never relabelled.
5. Verify: district counts 168/76, imported user login, grid admin publishes,
   EXAMPLE labels, fail-closed district, credit balance before/after.
6. **Hashir decides cutover.** SnapDeploy original untouched until then; keep
   as rollback ≥1 week. Delete export after verified import. Rollback =
   republish previous deploy / old URL; migrations forward-only.

## Limits / not ported

SEO district pages + sitemap from the original are not in v1 (single-page hub
instead) — add static generation later if search traffic matters. No email
password reset (master reset, stated in UI flow). CNIC check limits above are
inherent, not a porting gap.

## Unproven until first preview deploy

Real Netlify Database provisioning, function routing, credit burn. Local tests
prove handler logic, SQL, migration and seed.
