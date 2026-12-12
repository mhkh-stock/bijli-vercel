// Bijli Map — Netlify Functions core.
// Pure handler factory: store + env (+ clock for tests) injected. Deployed
// function wires the Postgres store (lib/store-pg.mjs).
//
// Honesty rules (phase-2 fixes included, never regress):
//  - 168 district pages; signup open in 76 (verified CNIC prefix), the other
//    92 FAIL CLOSED — nobody can claim them until a prefix is verified from a
//    reliable source. Never guess a code.
//  - The CNIC check is a district CODE check (first 3 digits vs the district's
//    known prefix). It is NOT identity verification and NOT NADRA verification;
//    anyone can type a number with the right prefix. UI/API say so plainly.
//  - Full CNIC is never stored: HMAC hash (CNIC_SECRET) + 3-digit code only.
//    Signup fails closed (503) when CNIC_SECRET is unset/short.
//  - EXAMPLE grids/schedules carry is_example=1 in every response shape,
//    including the schedule grid object; schedule age/stale (>30d) reported.
//  - Schedules/messages are login-gated to the user's own district; grid
//    admins publish only their own grid; master admin fails closed when
//    ADMIN_CODE unset/<16 chars. DB-backed throttling (HMAC IP hash, 24h prune).
import crypto from 'node:crypto';
import { PROVINCE_ORDER, DISTRICTS, CNIC_PREFIXES } from './roster.mjs';

export const HELPLINE = '118';
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const SCHEDULE_STALE_DAYS = 30;
const MAX_BODY = 200000;
const SESSION_TTL_MS = 24 * 3600 * 1000;
const MAX_FAILED_LOGINS = 5;
const LOGIN_LOCK_MS = 15 * 60 * 1000;

export const cnicPrefixForDistrict = (name) => CNIC_PREFIXES[name] || null;
export const signupOpenCount = () => DISTRICTS.filter((d) => CNIC_PREFIXES[d.name]).length;
const clean = (v, max) => String(v || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
export const normalizeCnic = (v) => String(v || '').replace(/\D/g, '');

const EX_FATA = new Set(['Bajaur', 'Khyber', 'Kurram', 'Mohmand', 'North Waziristan', 'Orakzai', 'South Waziristan Lower', 'South Waziristan Upper']);
const LESCO = new Set(['Lahore', 'Kasur', 'Okara', 'Sheikhupura']);
const IESCO_PUNJAB = new Set(['Rawalpindi', 'Attock', 'Jhelum', 'Chakwal']);
const KE = new Set(['Karachi Central', 'Karachi East', 'Karachi South', 'Karachi West', 'Keamari', 'Korangi', 'Malir']);
// DISCO only where unambiguous from the directory; otherwise null (no guess).
export function discoForDistrict(name, province) {
  if (province === 'Balochistan') return 'QESCO';
  if (province === 'Khyber Pakhtunkhwa') return EX_FATA.has(name) ? 'TESCO' : 'PESCO';
  if (province === 'Islamabad Capital Territory') return 'IESCO';
  if (province === 'Punjab') return LESCO.has(name) ? 'LESCO' : IESCO_PUNJAB.has(name) ? 'IESCO' : null;
  if (province === 'Sindh') return KE.has(name) ? 'K-Electric' : name === 'Hyderabad' ? 'HESCO' : name === 'Sukkur' ? 'SEPCO' : null;
  return null;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return 'scrypt$' + salt.toString('hex') + '$' + crypto.scryptSync(password, salt, 64).toString('hex');
}
export function verifyPassword(password, stored) {
  try {
    const [kind, saltHex, hashHex] = String(stored).split('$');
    if (kind !== 'scrypt') return false;
    const hash = Buffer.from(hashHex, 'hex');
    const test = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64);
    return hash.length === test.length && crypto.timingSafeEqual(hash, test);
  } catch { return false; }
}
export function validWindows(windows) {
  if (!Array.isArray(windows) || windows.length > 12) return null;
  const out = [];
  for (const w of windows) {
    const start = clean(w && w.start, 5); const end = clean(w && w.end, 5);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end)) return null;
    if (end <= start) return null;
    out.push({ start, end });
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store',
};
function json(status, obj, extra) {
  return new Response(JSON.stringify(obj), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...SECURITY_HEADERS, ...(extra || {}) },
  });
}
const publicUser = (u) => ({ id: Number(u.id), gmail: u.gmail, phone: u.phone || '', role: u.role, district: u.district, grid_id: u.grid_id === null ? null : Number(u.grid_id) });

export function createHandler({ store, env = {}, now = () => Date.now() }) {
  const adminCode = env.ADMIN_CODE || '';
  const adminConfigured = adminCode.length >= 16;
  const cnicSecret = env.CNIC_SECRET || '';
  const cnicConfigured = cnicSecret.length >= 16;

  const clientIp = (req) => (req.headers.get('x-nf-client-connection-ip') || (req.headers.get('x-forwarded-for') || 'unknown').split(',')[0]).trim();
  const ipHash = (req) => crypto.createHmac('sha256', env.THROTTLE_SALT || adminCode || cnicSecret || 'unconfigured').update(clientIp(req)).digest('hex');
  const cnicHash = (digits) => crypto.createHmac('sha256', cnicSecret).update(digits).digest('hex');
  function adminOk(code) {
    if (!adminConfigured || typeof code !== 'string' || !code) return false;
    return crypto.timingSafeEqual(crypto.createHash('sha256').update(code).digest(),
      crypto.createHash('sha256').update(adminCode).digest());
  }
  async function throttleGate(req, kind, limit, windowMs, label) {
    if (await store.throttleCount(kind, ipHash(req), now() - windowMs) >= limit) {
      return json(429, { error: label }, { 'Retry-After': String(Math.ceil(windowMs / 1000)) });
    }
    return null;
  }
  async function adminGate(req, code) {
    if (!adminConfigured) return json(503, { error: 'admin is not configured on this deployment (ADMIN_CODE unset or too short)' });
    const stop = await throttleGate(req, 'admin_fail', 10, 15 * 60 * 1000, 'too many failed admin attempts — try again in 15 minutes');
    if (stop) return stop;
    if (await store.throttleGlobalCount('admin_fail', now() - 15 * 60 * 1000) >= 100) {
      return json(429, { error: 'too many failed admin attempts — try again in 15 minutes' }, { 'Retry-After': '900' });
    }
    if (!adminOk(code)) {
      await store.throttleRecord('admin_fail', ipHash(req), now());
      await store.throttlePrune(now() - 24 * 3600 * 1000);
      return json(403, { error: 'bad admin code' });
    }
    return null;
  }
  const bearer = (req) => {
    const a = req.headers.get('authorization') || '';
    if (a.startsWith('Bearer ')) return a.slice(7).trim();
    // Original frontend sends the master code as X-Master-Code on GETs.
    return (req.headers.get('x-master-code') || '').trim();
  };
  async function readJson(req) {
    const text = await req.text();
    if (text.length > MAX_BODY) return { error: json(413, { error: 'request body too large' }) };
    if (!text) return { body: {} };
    try { return { body: JSON.parse(text) }; } catch { return { error: json(400, { error: 'body must be JSON' }) }; }
  }
  async function sessionUser(req) {
    const m = (req.headers.get('cookie') || '').match(/(?:^|;\s*)bijli_session=([^;]+)/);
    const token = m ? decodeURIComponent(m[1]) : bearer(req);
    if (!token) return null;
    const sess = await store.getSession(crypto.createHash('sha256').update(token).digest('hex'));
    if (!sess || sess.expires_at <= now()) return null;
    return store.getUserById(sess.user_id);
  }
  async function startSession(user) {
    const token = crypto.randomBytes(32).toString('hex');
    await store.createSession(crypto.createHash('sha256').update(token).digest('hex'), user.id, now() + SESSION_TTL_MS);
    return `bijli_session=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_MS / 1000}`;
  }
  const districtRow = (name) => DISTRICTS.find((d) => d.name.toLowerCase() === String(name || '').trim().toLowerCase()) || null;
  function schedulePayload(grid, rows) {
    const updatedAt = rows.reduce((mx, r) => (r.updated_at > mx ? r.updated_at : mx), '');
    const ageDays = updatedAt ? Math.floor((now() - Date.parse(updatedAt)) / 86400000) : null;
    return {
      grid: { id: Number(grid.id), district: grid.district, name: grid.name, is_example: Number(grid.is_example) === 1 },
      example_warning: Number(grid.is_example) === 1 ? 'EXAMPLE grid — this schedule is a sample, not the official schedule.' : null,
      schedule_updated_at: updatedAt || null, schedule_age_days: ageDays,
      schedule_stale: ageDays !== null && ageDays > SCHEDULE_STALE_DAYS,
      schedule: rows.map((s) => ({ weekday: Number(s.weekday), day: WEEKDAYS[Number(s.weekday)], windows: s.windows, note: s.note, updated_at: s.updated_at })),
    };
  }

  return async function handler(req) {
    try {
      const url = new URL(req.url);
      const p = url.pathname;
      const method = req.method;

      if (p === '/health' && method === 'GET') {
        return json(200, { ok: true, service: 'bijli-map', admin_configured: adminConfigured, signup_configured: cnicConfigured, districts: DISTRICTS.length, signup_open_districts: signupOpenCount() });
      }
      if (p === '/api/meta' && method === 'GET') {
        return json(200, {
          discos: await store.listDiscos(), helpline: HELPLINE,
          districts_total: DISTRICTS.length, signup_open_districts: signupOpenCount(),
          notice: 'Schedules and on/off messages are shown only to logged-in people from their own district. Signup uses a CNIC district-code check (first 3 digits) — that is a format check, not identity or NADRA verification. For an official complaint call helpline 118.',
        });
      }
      if (p === '/api/grids' && method === 'GET') {
        // Grid names are public (original district pages); schedules/messages are not.
        const grids = await store.allGrids();
        return json(200, { grids: grids.map((g) => ({ id: Number(g.id), district: g.district, name: g.name, is_example: Number(g.is_example) === 1 })) });
      }
      if (p === '/api/discos' && method === 'GET') return json(200, { discos: await store.listDiscos(), helpline: HELPLINE });
      if (p === '/api/districts' && method === 'GET') {
        const list = DISTRICTS.map((d) => ({
          name: d.name, province: d.province, disco: discoForDistrict(d.name, d.province),
          // "Prefix known" = signup open. It does NOT mean any person is verified.
          cnic_prefix_known: !!CNIC_PREFIXES[d.name], signup_open: !!CNIC_PREFIXES[d.name],
          cnic_prefix: CNIC_PREFIXES[d.name] || null,
        }));
        return json(200, {
          total: list.length, signup_open: signupOpenCount(), helpline: HELPLINE,
          per_province: PROVINCE_ORDER.map((prov) => ({ name: prov, districts: list.filter((d) => d.province === prov).length, signup_open: list.filter((d) => d.province === prov && d.signup_open).length })),
          districts: list,
          notice: 'The CNIC prefix is the district\'s public code. Matching it is a format/district-code check only — not identity verification, not NADRA verification.',
        });
      }

      if (p === '/api/auth/me' && method === 'GET') {
        const u = await sessionUser(req);
        return json(200, u ? { logged_in: true, user: publicUser(u) } : { logged_in: false });
      }
      if (p === '/api/auth/signup' && method === 'POST') {
        if (!cnicConfigured) return json(503, { error: 'signup is not configured on this deployment (CNIC_SECRET unset or too short) — CNIC hashing cannot run, so signup fails closed' });
        const stop = await throttleGate(req, 'signup', 5, 3600 * 1000, 'too many accounts created from this connection — try again in an hour');
        if (stop) return stop;
        const { body, error } = await readJson(req); if (error) return error;
        const gmail = clean(body.gmail, 120).toLowerCase();
        const password = String(body.password || '');
        const phone = clean(body.phone, 20);
        const cnic = normalizeCnic(body.cnic);
        if (!/^[^\s@]+@gmail\.com$/.test(gmail)) return json(400, { error: 'a valid Gmail address is required' });
        if (password.length < 8) return json(400, { error: 'password must be at least 8 characters' });
        if (phone && !/^[0-9+][0-9 ()-]{9,18}$/.test(phone)) return json(400, { error: 'phone number looks invalid' });
        if (cnic.length !== 13) return json(400, { error: 'CNIC must be 13 digits (e.g. 17301-1234567-1)' });
        const drow = districtRow(body.district);
        if (!drow) return json(400, { error: 'district not found' });
        if (body.province && clean(body.province, 60).toLowerCase() !== drow.province.toLowerCase()) {
          return json(400, { error: 'province does not match the district' });
        }
        const prefix = CNIC_PREFIXES[drow.name];
        if (!prefix) {
          return json(400, { error: `Signup is not open for ${drow.name} yet — its CNIC district prefix is not confirmed, so the district-code check cannot run. Please try another district or check back later.` });
        }
        if (cnic.slice(0, 3) !== prefix) {
          return json(400, { error: 'The first 3 digits of this CNIC do not match the selected district code (district-code check only — not identity verification)' });
        }
        const hash = cnicHash(cnic);
        if (await store.findUserConflict(gmail, hash)) return json(400, { error: 'an account already exists for this Gmail or CNIC' });
        const user = await store.insertUser({ gmail, password_hash: hashPassword(password), phone, cnic_hash: hash, cnic_district_code: prefix, role: 'user', district: drow.name, grid_id: null });
        await store.throttleRecord('signup', ipHash(req), now());
        return json(200, { ok: true, user: publicUser(user), note: 'District-code check passed. This is not identity/NADRA verification.' }, { 'Set-Cookie': await startSession(user) });
      }
      if (p === '/api/auth/login' && method === 'POST') {
        const stop = await throttleGate(req, 'login_fail', 20, 15 * 60 * 1000, 'too many failed attempts — try again later');
        if (stop) return stop;
        const { body, error } = await readJson(req); if (error) return error;
        const user = await store.getUserByGmail(clean(body.gmail, 120).toLowerCase());
        const fail = async () => {
          await store.throttleRecord('login_fail', ipHash(req), now());
          return json(401, { error: 'invalid Gmail or password' });
        };
        if (!user) return fail();
        if (Number(user.locked_until) > now()) return json(429, { error: 'account temporarily locked after too many failed attempts — try again later' });
        if (!verifyPassword(String(body.password || ''), user.password_hash)) {
          const attempts = Number(user.failed_attempts || 0) + 1;
          await store.setLoginState(user.id, attempts, attempts >= MAX_FAILED_LOGINS ? now() + LOGIN_LOCK_MS : 0);
          return fail();
        }
        await store.setLoginState(user.id, 0, 0);
        return json(200, { ok: true, user: publicUser(user) }, { 'Set-Cookie': await startSession(user) });
      }
      if (p === '/api/auth/logout' && method === 'POST') {
        const m = (req.headers.get('cookie') || '').match(/bijli_session=([^;]+)/);
        if (m) await store.deleteSession(crypto.createHash('sha256').update(decodeURIComponent(m[1])).digest('hex'));
        return json(200, { ok: true }, { 'Set-Cookie': 'bijli_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0' });
      }
      if (p === '/api/auth/change-password' && method === 'POST') {
        const u = await sessionUser(req);
        if (!u) return json(401, { error: 'login required' });
        const { body, error } = await readJson(req); if (error) return error;
        if (!verifyPassword(String(body.current || ''), u.password_hash)) return json(401, { error: 'current password is wrong' });
        if (String(body.next || '').length < 8) return json(400, { error: 'new password must be at least 8 characters' });
        if (body.next === body.current) return json(400, { error: 'new password must be different from the current one' });
        await store.setPassword(u.id, hashPassword(String(body.next)));
        await store.deleteUserSessions(u.id);
        await store.audit({ actor_id: u.id, actor_gmail: u.gmail, action: 'password.change', grid_id: u.grid_id, district: u.district, detail: 'password changed' });
        return json(200, { ok: true }, { 'Set-Cookie': await startSession(u) });
      }

      if (p === '/api/my/grids' && method === 'GET') {
        const u = await sessionUser(req);
        if (!u) return json(401, { error: 'login required' });
        if (u.role !== 'user') return json(403, { error: 'admins use the admin portal' });
        const grids = await store.gridsInDistrict(u.district, true);
        return json(200, { district: u.district, grids: grids.map((g) => ({ id: Number(g.id), district: g.district, name: g.name, is_example: Number(g.is_example) === 1 })) });
      }
      const gridMatch = p.match(/^\/api\/my\/grid\/(\d+)\/(schedule|messages|message)$/);
      if (gridMatch) {
        const u = await sessionUser(req);
        if (!u) return json(401, { error: 'login required' });
        if (u.role !== 'user') return json(403, { error: 'admins use the admin portal' });
        const grid = await store.gridById(Number(gridMatch[1]));
        if (!grid) return json(404, { error: 'grid not found' });
        if (grid.district.toLowerCase() !== u.district.toLowerCase()) return json(403, { error: 'this grid belongs to another district' });
        if (gridMatch[2] === 'schedule' && method === 'GET') {
          return json(200, schedulePayload(grid, await store.scheduleForGrid(grid.id)));
        }
        if (gridMatch[2] === 'messages' && method === 'GET') {
          const rows = await store.messagesForGrid(grid.id, 50);
          return json(200, {
            grid: { id: Number(grid.id), district: grid.district, name: grid.name, is_example: Number(grid.is_example) === 1 },
            messages: rows.map((m) => ({ id: Number(m.id), status: m.status, note: m.note, created_at: m.created_at, own: Number(m.user_id) === Number(u.id) })),
          });
        }
        if (gridMatch[2] === 'message' && method === 'POST') {
          const stop = await throttleGate(req, 'message', 30, 3600 * 1000, 'too many messages — try again in an hour');
          if (stop) return stop;
          const { body, error } = await readJson(req); if (error) return error;
          if (!['on', 'off'].includes(body.status)) return json(400, { error: 'status must be on or off' });
          const id = await store.insertMessage(grid.id, u.id, body.status, clean(body.note, 200));
          await store.throttleRecord('message', ipHash(req), now());
          return json(200, { ok: true, id });
        }
        return json(405, { error: 'method not allowed' });
      }
      if (p === '/api/my/message/delete' && method === 'POST') {
        const u = await sessionUser(req);
        if (!u) return json(401, { error: 'login required' });
        const { body, error } = await readJson(req); if (error) return error;
        const msg = await store.messageById(Number(body.id));
        if (!msg) return json(404, { error: 'message not found' });
        if (Number(msg.user_id) !== Number(u.id)) return json(403, { error: 'you can delete only your own messages' });
        await store.deleteMessage(msg.id);
        return json(200, { ok: true });
      }

      // ---- grid admin (role=admin, own district+grid only) ----
      if (p.startsWith('/api/admin/')) {
        const u = await sessionUser(req);
        if (!u) return json(401, { error: 'login required' });
        if (u.role !== 'admin' || !u.grid_id) return json(403, { error: 'admin account required' });
        const grid = await store.gridById(u.grid_id);
        if (!grid) return json(404, { error: 'assigned grid not found' });
        if (p === '/api/admin/my-grid' && method === 'GET') {
          const payload = schedulePayload(grid, await store.scheduleForGrid(grid.id));
          const rows = await store.messagesForGrid(grid.id, 50);
          return json(200, { ...payload, messages: rows.map((m) => ({ id: Number(m.id), status: m.status, note: m.note, created_at: m.created_at, reporter: 'User ' + m.user_id })) });
        }
        const { body, error } = method === 'POST' ? await readJson(req) : { body: {} };
        if (error) return error;
        if (p === '/api/admin/schedule' && method === 'POST') {
          if (body.grid_id !== undefined && Number(body.grid_id) !== Number(grid.id)) return json(403, { error: 'you can publish schedules only for your own grid' });
          const weekday = Number(body.weekday);
          const windows = validWindows(body.windows);
          if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) return json(400, { error: 'weekday must be 0-6 (0=Sunday)' });
          if (!windows) return json(400, { error: 'windows must be [{start:"HH:MM",end:"HH:MM"}] with end after start, max 12' });
          await store.upsertSchedule(grid.id, weekday, windows, clean(body.note, 300), u.id);
          await store.audit({ actor_id: u.id, actor_gmail: u.gmail, action: 'schedule.publish', grid_id: grid.id, district: grid.district, detail: WEEKDAYS[weekday] });
          return json(200, { ok: true, grid: { id: Number(grid.id), district: grid.district, name: grid.name, is_example: Number(grid.is_example) === 1 } });
        }
        if (p === '/api/admin/schedule/delete' && method === 'POST') {
          if (body.grid_id !== undefined && Number(body.grid_id) !== Number(grid.id)) return json(403, { error: 'you can delete schedules only for your own grid' });
          const weekday = Number(body.weekday);
          if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) return json(400, { error: 'weekday must be 0-6' });
          await store.deleteSchedule(grid.id, weekday);
          return json(200, { ok: true });
        }
        if (p === '/api/admin/message/delete' && method === 'POST') {
          const msg = await store.messageById(Number(body.id));
          if (!msg) return json(404, { error: 'message not found' });
          if (Number(msg.grid_id) !== Number(grid.id)) return json(403, { error: 'message belongs to another grid' });
          await store.deleteMessage(msg.id);
          return json(200, { ok: true });
        }
        return json(404, { error: 'not found' });
      }

      // ---- master admin ----
      if (p.startsWith('/api/master/')) {
        if (url.searchParams.has('code')) return json(403, { error: 'admin code must not be passed in the URL — use the Authorization header' });
        let body = {};
        if (method === 'POST') { const r = await readJson(req); if (r.error) return r.error; body = r.body; }
        const stop = await adminGate(req, method === 'GET' ? bearer(req) : (body.code || bearer(req)));
        if (stop) return stop;

        if (p === '/api/master/grids' && method === 'GET') {
          const grids = await store.allGrids();
          return json(200, { grids: grids.map((g) => ({ id: Number(g.id), district: g.district, name: g.name, is_example: Number(g.is_example) === 1 })) });
        }
        if (p === '/api/master/grid' && method === 'POST') {
          const drow = districtRow(body.district);
          const name = clean(body.name, 100);
          if (!drow || !name) return json(400, { error: 'known district and grid name required' });
          const grid = await store.insertGrid(drow.name, name, body.is_example === true ? 1 : 0);
          if (!grid) return json(409, { error: 'a grid with that name already exists in this district' });
          await store.audit({ actor_id: null, actor_gmail: 'master', action: 'grid.create', grid_id: grid.id, district: drow.name, detail: name });
          return json(200, { ok: true, id: Number(grid.id), grid: { id: Number(grid.id), district: grid.district, name: grid.name, is_example: Number(grid.is_example) === 1 } });
        }
        if (p === '/api/master/grid/remove' && method === 'POST') {
          const grid = await store.gridById(Number(body.grid_id ?? body.id));
          if (!grid) return json(404, { error: 'grid not found' });
          await store.removeGrid(grid.id);
          await store.audit({ actor_id: null, actor_gmail: 'master', action: 'grid.remove', grid_id: null, district: grid.district, detail: grid.name });
          return json(200, { ok: true });
        }
        if (p === '/api/master/admin' && method === 'POST') {
          if (!cnicConfigured) return json(503, { error: 'CNIC_SECRET unset/too short — admin creation fails closed' });
          const gmail = clean(body.gmail, 120).toLowerCase();
          const password = String(body.password || '');
          const grid = await store.gridById(Number(body.grid_id));
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gmail)) return json(400, { error: 'valid email required' });
          if (password.length < 8) return json(400, { error: 'password must be at least 8 characters' });
          if (!grid) return json(400, { error: 'grid_id must be an existing grid' });
          if (await store.getUserByGmail(gmail)) return json(409, { error: 'an account already exists for this email' });
          // Admins are created by the master only; CNIC hash is a unique
          // placeholder derived from the email — no CNIC is collected here.
          const user = await store.insertUser({
            gmail, password_hash: hashPassword(password), phone: clean(body.phone, 20),
            cnic_hash: cnicHash('admin:' + gmail), cnic_district_code: CNIC_PREFIXES[grid.district] || '',
            role: 'admin', district: grid.district, grid_id: grid.id,
          });
          await store.audit({ actor_id: null, actor_gmail: 'master', action: 'admin.create', grid_id: grid.id, district: grid.district, detail: gmail });
          return json(200, { ok: true, id: Number(user.id), district: grid.district, grid_id: Number(grid.id), user: publicUser(user) });
        }
        if (p === '/api/master/admins' && method === 'GET') {
          const rows = await store.listUsers('admin');
          const gridNames = new Map((await store.allGrids()).map((g) => [Number(g.id), g.name]));
          return json(200, { admins: rows.map((u) => ({ ...publicUser(u), grid_name: u.grid_id ? (gridNames.get(Number(u.grid_id)) || '') : '', created_at: u.created_at || null })) });
        }
        if (p === '/api/master/users' && method === 'GET') {
          const rows = await store.listUsers(null);
          return json(200, { users: rows.map((u) => ({ ...publicUser(u), created_at: u.created_at || null })) });
        }
        if (p === '/api/master/admin/remove' && method === 'POST') {
          const user = body.gmail ? await store.getUserByGmail(clean(body.gmail, 120).toLowerCase()) : await store.getUserById(Number(body.id));
          if (!user || user.role !== 'admin') return json(404, { error: 'admin not found' });
          await store.deleteUser(user.id);
          return json(200, { ok: true });
        }
        if (p === '/api/master/user/reset-password' && method === 'POST') {
          const user = body.gmail ? await store.getUserByGmail(clean(body.gmail, 120).toLowerCase()) : await store.getUserById(Number(body.id));
          if (!user) return json(404, { error: 'user not found' });
          if (String(body.password || '').length < 8) return json(400, { error: 'password must be at least 8 characters' });
          await store.setPassword(user.id, hashPassword(String(body.password)));
          await store.deleteUserSessions(user.id);
          await store.setLoginState(user.id, 0, 0);
          await store.audit({ actor_id: null, actor_gmail: 'master', action: 'user.reset-password', grid_id: user.grid_id, district: user.district, detail: user.gmail });
          return json(200, { ok: true });
        }
        if (p === '/api/master/audit' && method === 'GET') return json(200, { rows: await store.listAudit(100) });
        return json(404, { error: 'not found' });
      }
      return json(404, { error: 'not found' });
    } catch (e) {
      console.error(e);
      return json(500, { error: 'server error' });
    }
  };
}
