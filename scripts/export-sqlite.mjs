// PREPARED, NOT RUN against live. Export the ORIGINAL app's SQLite DB to JSON.
//   node scripts/export-sqlite.mjs <path-to-bijli.sqlite-copy> <out.json>
// Read-only; sessions excluded. Contains password + CNIC HMAC hashes (never a
// full CNIC — the original never stored one): keep private, delete after import.
// NOTE: imported CNIC hashes only match future signups if CNIC_SECRET on
// Netlify equals the original app's CNIC secret. If it differs, existing users
// still log in fine (password), but one-account-per-CNIC dedup vs new signups
// weakens — see README cutover checklist.
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const [dbPath, outPath] = process.argv.slice(2);
if (!dbPath || !outPath) { console.error('usage: node scripts/export-sqlite.mjs <db-copy> <out.json>'); process.exit(1); }
const db = new DatabaseSync(dbPath, { readOnly: true });
const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
const all = (t) => (tables.has(t) ? db.prepare(`SELECT * FROM ${t}`).all() : []);
const data = {
  exported_at: new Date().toISOString(), app: 'bijli-map',
  discos: all('discos'), districts: all('districts'),
  grids: all('grids'), grid_schedules: all('grid_schedules'),
  users: all('users').map((u) => ({ ...u, locked_until: 0, failed_attempts: 0 })),
  grid_messages: all('grid_messages'),
};
fs.writeFileSync(outPath, JSON.stringify(data, null, 1));
console.log('exported', Object.fromEntries(Object.entries(data).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.length])), '->', outPath);
console.log('WARNING: contains password/CNIC hashes. Keep private; delete after verified import.');
