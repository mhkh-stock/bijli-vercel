// Bijli Netlify tests — no Netlify account needed.
// 1) Handler flows vs in-memory store. 2) Real migration + PG store on pg-mem.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHandler, signupOpenCount } from './lib/core.mjs';
import { createPgStore } from './lib/store-pg.mjs';
import { DISTRICTS, CNIC_PREFIXES } from './lib/roster.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const CODE = 'test-admin-code-1234';
const ENV = { ADMIN_CODE: CODE, CNIC_SECRET: 'test-cnic-secret-123456' };
let passed = 0; const failures = [];
const check = (name, cond, extra) => { if (cond) passed++; else failures.push(name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); };
check('168 districts', DISTRICTS.length === 168);
check('76 verified prefixes / signup open', Object.keys(CNIC_PREFIXES).length === 76 && signupOpenCount() === 76);
check('Zhob in (565), Lehri out', CNIC_PREFIXES.Zhob === '565' && !DISTRICTS.some((d) => d.name === 'Lehri'));
check('GB/AJK zero verified', DISTRICTS.filter((d) => ['Gilgit-Baltistan', 'Azad Jammu and Kashmir'].includes(d.province)).every((d) => !CNIC_PREFIXES[d.name]));

function memoryStore() {
  const users = []; const sessions = new Map(); const throttle = []; const audit = [];
  const discos = [{ name: 'LESCO', region: 'Lahore', helpline: '118' }];
  const grids = [
    { id: 1, district: 'Lahore', name: 'Gulberg', is_example: 1 },
    { id: 2, district: 'Peshawar', name: 'University Road', is_example: 1 },
  ];
  const schedules = [{ grid_id: 1, weekday: 1, windows: [{ start: '08:00', end: '10:00' }], note: 'EXAMPLE schedule — replace with the official schedule for this grid', published_by: null, updated_at: new Date().toISOString() }];
  const messages = [];
  let nextUser = 1; let nextGrid = 3; let nextMsg = 1;
  return {
    _users: users,
    async listDiscos() { return discos; },
    async getUserById(id) { return users.find((u) => u.id === Number(id)) || null; },
    async getUserByGmail(g) { return users.find((u) => u.gmail === String(g).toLowerCase()) || null; },
    async findUserConflict(g, h) { return users.find((u) => u.gmail === g || u.cnic_hash === h) || null; },
    async insertUser(u) { const user = { id: nextUser++, failed_attempts: 0, locked_until: 0, created_at: new Date().toISOString(), ...u }; users.push(user); return user; },
    async listUsers(role) { return users.filter((u) => !role || u.role === role); },
    async deleteUser(id) { const i = users.findIndex((u) => u.id === Number(id)); if (i >= 0) users.splice(i, 1); },
    async setPassword(id, h) { users.find((u) => u.id === Number(id)).password_hash = h; },
    async setLoginState(id, a, l) { const u = users.find((x) => x.id === Number(id)); u.failed_attempts = a; u.locked_until = l; },
    async createSession(h, uid, exp) { sessions.set(h, { user_id: uid, expires_at: exp }); },
    async getSession(h) { return sessions.get(h) || null; },
    async deleteSession(h) { sessions.delete(h); },
    async deleteUserSessions(uid) { for (const [k, v] of sessions) if (v.user_id === uid) sessions.delete(k); },
    async gridsInDistrict(district, onlySched) { return grids.filter((g) => g.district === district && (!onlySched || schedules.some((s) => s.grid_id === g.id))); },
    async allGrids() { return grids; },
    async gridById(id) { return grids.find((g) => g.id === Number(id)) || null; },
    async insertGrid(district, name, isExample) {
      if (grids.some((g) => g.district === district && g.name === name)) return null;
      const g = { id: nextGrid++, district, name, is_example: isExample }; grids.push(g); return g;
    },
    async removeGrid(id) { const i = grids.findIndex((g) => g.id === Number(id)); if (i >= 0) grids.splice(i, 1); },
    async scheduleForGrid(gid) { return schedules.filter((s) => s.grid_id === Number(gid)); },
    async upsertSchedule(gid, weekday, windows, note, by) {
      const ex = schedules.find((s) => s.grid_id === Number(gid) && s.weekday === weekday);
      if (ex) { ex.windows = windows; ex.note = note; ex.updated_at = new Date().toISOString(); }
      else schedules.push({ grid_id: Number(gid), weekday, windows, note, published_by: by, updated_at: new Date().toISOString() });
    },
    async deleteSchedule(gid, weekday) { const i = schedules.findIndex((s) => s.grid_id === Number(gid) && s.weekday === weekday); if (i >= 0) schedules.splice(i, 1); },
    async messagesForGrid(gid, limit) { return messages.filter((m) => m.grid_id === Number(gid)).slice(-limit).reverse(); },
    async messageById(id) { return messages.find((m) => m.id === Number(id)) || null; },
    async insertMessage(gid, uid, status, note) { const id = nextMsg++; messages.push({ id, grid_id: Number(gid), user_id: uid, status, note, created_at: new Date().toISOString() }); return id; },
    async deleteMessage(id) { const i = messages.findIndex((m) => m.id === Number(id)); if (i >= 0) messages.splice(i, 1); },
    async audit(a) { audit.push(a); },
    async listAudit() { return audit; },
    async throttleCount(kind, hash, since) { return throttle.filter((t) => t.kind === kind && t.hash === hash && t.at > since).length; },
    async throttleGlobalCount(kind, since) { return throttle.filter((t) => t.kind === kind && t.at > since).length; },
    async throttleRecord(kind, hash, at) { throttle.push({ kind, hash, at }); },
    async throttlePrune(before) { for (let i = throttle.length - 1; i >= 0; i--) if (throttle[i].at <= before) throttle.splice(i, 1); },
  };
}
let ipN = 0;
function req(handler, method, p, body, headers, fixedIp) {
  const h = { 'x-nf-client-connection-ip': fixedIp || ('10.3.0.' + (++ipN % 250 + 1)), ...(headers || {}) };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  return handler(new Request('https://example.test' + p, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined }));
}
const cookieOf = (r) => (r.headers.get('set-cookie') || '').split(';')[0];

async function handlerTests() {
  const store = memoryStore();
  const handler = createHandler({ store, env: ENV });

  let d = await (await req(handler, 'GET', '/api/districts')).json();
  check('districts total 168, signup_open 76', d.total === 168 && d.signup_open === 76, { total: d.total, open: d.signup_open });
  check('honest notice: not NADRA', /not identity verification, not NADRA/.test(d.notice));
  const gb = d.districts.find((x) => x.province === 'Gilgit-Baltistan');
  check('GB district fail-closed in list', gb.signup_open === false && gb.cnic_prefix === null, gb);

  // Signup: verified district + matching prefix.
  let r = await req(handler, 'POST', '/api/auth/signup', { gmail: 'a@gmail.com', password: 'password123', cnic: '35202-1234567-1', district: 'Lahore' });
  check('signup Lahore 352 ok', r.status === 200, r.status);
  const userCookie = cookieOf(r);
  check('full CNIC never stored', !JSON.stringify(store._users).includes('3520212345671') && store._users[0].cnic_hash.length === 64 && store._users[0].cnic_district_code === '352');
  d = await r.clone().json().catch(() => ({}));
  r = await req(handler, 'POST', '/api/auth/signup', { gmail: 'b@gmail.com', password: 'password123', cnic: '17301-1234567-1', district: 'Lahore' });
  check('wrong prefix refused with honest wording', r.status === 400 && /district-code check only/.test((await r.json()).error));
  r = await req(handler, 'POST', '/api/auth/signup', { gmail: 'c@gmail.com', password: 'password123', cnic: '35202-9999999-9', district: 'Gilgit' });
  check('unverified district fail-closed', r.status === 400 && /not open/.test((await r.json()).error));
  r = await req(handler, 'POST', '/api/auth/signup', { gmail: 'a@gmail.com', password: 'password123', cnic: '35202-7654321-2', district: 'Lahore' });
  check('duplicate gmail refused', r.status === 400);
  r = await req(handler, 'POST', '/api/auth/signup', { gmail: 'd@yahoo.com', password: 'password123', cnic: '35202-7654321-2', district: 'Lahore' });
  check('non-Gmail refused at signup', r.status === 400);
  const noSecret = createHandler({ store: memoryStore(), env: { ADMIN_CODE: CODE } });
  r = await req(noSecret, 'POST', '/api/auth/signup', { gmail: 'e@gmail.com', password: 'password123', cnic: '35202-1234567-1', district: 'Lahore' });
  check('signup fail-closed without CNIC_SECRET', r.status === 503);
  const noAdmin = createHandler({ store, env: { CNIC_SECRET: ENV.CNIC_SECRET } });
  r = await req(noAdmin, 'GET', '/api/master/grids', undefined, { Authorization: 'Bearer x' });
  check('master fail-closed without ADMIN_CODE', r.status === 503);
  for (let i = 0; i < 10; i++) await req(handler, 'GET', '/api/master/grids', undefined, { Authorization: 'Bearer wrong' }, '10.8.8.8');
  r = await req(handler, 'GET', '/api/master/grids', undefined, { Authorization: 'Bearer ' + CODE }, '10.8.8.8');
  check('master throttling after 10 fails', r.status === 429, r.status);

  // Own-district grids/schedule/messages + EXAMPLE labelling.
  d = await (await req(handler, 'GET', '/api/my/grids', undefined, { Cookie: userCookie })).json();
  check('my grids: own district only, EXAMPLE flag', d.grids.length === 1 && d.grids[0].name === 'Gulberg' && d.grids[0].is_example === true, d);
  d = await (await req(handler, 'GET', '/api/my/grid/1/schedule', undefined, { Cookie: userCookie })).json();
  check('schedule grid object carries is_example + warning', d.grid.is_example === true && /EXAMPLE grid/.test(d.example_warning) && d.schedule[0].day === 'Monday', d);
  check('schedule freshness fields present', 'schedule_stale' in d && 'schedule_age_days' in d);
  r = await req(handler, 'GET', '/api/my/grid/2/schedule', undefined, { Cookie: userCookie });
  check('other district grid 403', r.status === 403);
  r = await req(handler, 'GET', '/api/my/grids');
  check('logged-out grids 401', r.status === 401);
  d = await (await req(handler, 'POST', '/api/my/grid/1/message', { status: 'off', note: 'gone' }, { Cookie: userCookie })).json();
  check('post on/off message', d.ok === true, d);
  const msgId = d.id;
  d = await (await req(handler, 'GET', '/api/my/grid/1/messages', undefined, { Cookie: userCookie })).json();
  check('messages list own flag, no author identity', d.messages[0].own === true && !('gmail' in d.messages[0]), d.messages);

  // Master creates grid + grid admin; admin publishes only own grid.
  d = await (await req(handler, 'POST', '/api/master/grid', { code: CODE, district: 'Lahore', name: 'Model Town' })).json();
  check('master creates grid', d.ok && d.grid.is_example === false, d);
  const gridId = d.grid.id;
  d = await (await req(handler, 'POST', '/api/master/admin', { code: CODE, gmail: 'admin@example.com', password: 'password123', grid_id: gridId })).json();
  check('master creates grid admin', d.ok && d.user.role === 'admin' && d.user.district === 'Lahore', d);
  r = await req(handler, 'POST', '/api/auth/login', { gmail: 'admin@example.com', password: 'password123' });
  const adminCookie = cookieOf(r);
  check('grid admin logs in', r.status === 200);
  d = await (await req(handler, 'POST', '/api/admin/schedule', { weekday: 2, windows: [{ start: '09:00', end: '11:00' }], note: 'official' }, { Cookie: adminCookie })).json();
  check('admin publishes own grid schedule', d.ok === true && d.grid.id === gridId, d);
  r = await req(handler, 'POST', '/api/admin/schedule', { weekday: 9, windows: [] }, { Cookie: adminCookie });
  check('bad weekday refused', r.status === 400);
  r = await req(handler, 'POST', '/api/admin/schedule', { weekday: 2, windows: [{ start: '11:00', end: '09:00' }] }, { Cookie: adminCookie });
  check('end-before-start window refused', r.status === 400);
  r = await req(handler, 'POST', '/api/admin/message/delete', { id: msgId }, { Cookie: adminCookie });
  check('admin cannot delete other grid message', r.status === 403);
  d = await (await req(handler, 'GET', '/api/my/grids', undefined, { Cookie: userCookie })).json();
  check('new published grid appears for district users, not EXAMPLE', d.grids.some((g) => g.name === 'Model Town' && g.is_example === false), d.grids);

  // Original-frontend contract (restored public/ pages call these shapes).
  d = await (await req(handler, 'GET', '/api/grids')).json();
  check('public grids: names + EXAMPLE flag, no schedule data', d.grids.some((g) => g.name === 'Gulberg' && g.is_example === true) && !JSON.stringify(d).includes('windows'), d.grids);
  d = await (await req(handler, 'GET', '/api/master/grids', undefined, { 'X-Master-Code': CODE })).json();
  check('master GET via X-Master-Code (original header)', Array.isArray(d.grids) && d.grids.length >= 3, d);
  d = await (await req(handler, 'GET', '/api/master/admins', undefined, { 'X-Master-Code': CODE })).json();
  check('master admins carry grid_name', d.admins[0] && d.admins[0].grid_name === 'Model Town', d.admins);
  d = await (await req(handler, 'GET', '/api/master/users', undefined, { 'X-Master-Code': CODE })).json();
  check('master users carry created_at', d.users.length > 0 && !!d.users[0].created_at, d.users[0]);
  r = await req(handler, 'POST', '/api/admin/schedule', { grid_id: 999, weekday: 3, windows: [{ start: '09:00', end: '10:00' }] }, { Cookie: adminCookie });
  check('admin schedule for another grid_id 403', r.status === 403, r.status);
  d = await (await req(handler, 'POST', '/api/master/grid', { code: CODE, district: 'Lahore', name: 'Johar Town' })).json();
  check('master grid create returns top-level id (original reads d.id)', d.ok && d.id === d.grid.id, d);
  const tempGridId = d.id;
  d = await (await req(handler, 'POST', '/api/master/admin', { code: CODE, gmail: 'temp-admin@gmail.com', password: 'password123', grid_id: tempGridId })).json();
  check('master admin create returns top-level district (original reads d.district)', d.ok && d.district === 'Lahore', d);
  r = await req(handler, 'POST', '/api/master/user/reset-password', { code: CODE, gmail: 'temp-admin@gmail.com', password: 'newpassword123' });
  check('master reset-password by gmail (original shape)', r.status === 200, r.status);
  r = await req(handler, 'POST', '/api/master/admin/remove', { code: CODE, gmail: 'temp-admin@gmail.com' });
  check('master admin/remove by gmail (original shape)', r.status === 200, r.status);
  r = await req(handler, 'POST', '/api/master/grid/remove', { code: CODE, grid_id: tempGridId });
  check('master grid/remove by grid_id (original shape)', r.status === 200, r.status);
  d = await (await req(handler, 'GET', '/api/admin/my-grid', undefined, { Cookie: adminCookie })).json();
  check('admin my-grid windows is an array (frontend guard)', Array.isArray(d.schedule[0].windows), d.schedule[0]);

  // Login lockout.
  for (let i = 0; i < 5; i++) await req(handler, 'POST', '/api/auth/login', { gmail: 'a@gmail.com', password: 'wrong-password' });
  r = await req(handler, 'POST', '/api/auth/login', { gmail: 'a@gmail.com', password: 'password123' });
  check('account locked after 5 fails', r.status === 429, r.status);
}

async function pgTests() {
  const { newDb } = await import('pg-mem');
  const db = newDb();
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();
  await pool.query(fs.readFileSync(path.join(DIR, 'db/migrations/20261211220000_init.sql'), 'utf8'));
  const store = createPgStore((t, p) => pool.query(t, p));
  const { rows } = await pool.query('SELECT COUNT(*)::int AS c FROM districts');
  check('pg: 168 districts seeded', rows[0].c === 168, rows[0]);
  const grids = await store.allGrids();
  check('pg: 5 EXAMPLE grids seeded', grids.length === 5 && grids.every((g) => Number(g.is_example) === 1), grids);
  const handler = createHandler({ store, env: ENV });
  let r = await req(handler, 'POST', '/api/auth/signup', { gmail: 'pg@gmail.com', password: 'password123', cnic: '35202-1234567-1', district: 'Lahore' });
  check('pg: signup works over PG store', r.status === 200, r.status);
  const d = await (await req(handler, 'GET', '/api/my/grids', undefined, { Cookie: cookieOf(r) })).json();
  check('pg: EXAMPLE Gulberg listed for Lahore user', d.grids.some((g) => g.name === 'Gulberg' && g.is_example === true), d);
  await pool.end();
}

await handlerTests();
await pgTests();
// Auto-migrate: ensureSchema on a fresh DB creates tables + 168 districts /
// 11 DISCOs / 5 EXAMPLE grids, is idempotent, and does not duplicate on a
// hand-migrated DB.
{
  const { ensureSchema } = await import('./lib/db.mjs');
  const { newDb } = await import('pg-mem');
  const count = async (pool, t) => Number((await pool.query(`SELECT COUNT(*)::int AS c FROM ${t}`)).rows[0].c);
  const db1 = newDb(); const { Pool: P1 } = db1.adapters.createPg(); const pool1 = new P1();
  await ensureSchema((t, q) => pool1.query(t, q));
  check('automigrate: 168 districts', await count(pool1, 'districts') === 168);
  check('automigrate: 11 discos', await count(pool1, 'discos') === 11);
  check('automigrate: 5 EXAMPLE grids + schedules', await count(pool1, 'grids') === 5 && await count(pool1, 'grid_schedules') === 5);
  check('automigrate: no users seeded', await count(pool1, 'users') === 0);
  await ensureSchema((t, q) => pool1.query(t, q));
  check('automigrate: re-run idempotent', await count(pool1, 'districts') === 168 && await count(pool1, 'grids') === 5);
  await pool1.end();
  const db2 = newDb(); const { Pool: P2 } = db2.adapters.createPg(); const pool2 = new P2();
  await pool2.query(fs.readFileSync(path.join(DIR, 'db/migrations/20261211220000_init.sql'), 'utf8'));
  await ensureSchema((t, q) => pool2.query(t, q));
  check('automigrate: hand-migrated DB not duplicated', await count(pool2, 'districts') === 168 && await count(pool2, 'grids') === 5 && await count(pool2, 'grid_schedules') === 5);
  await pool2.end();
}

console.log(`\n${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log('FAIL', f);
process.exit(failures.length ? 1 : 0);
