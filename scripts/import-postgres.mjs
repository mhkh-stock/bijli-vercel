// PREPARED, NOT RUN. Import an export-sqlite.mjs JSON into Netlify Postgres.
//   NETLIFY_DB_URL=<from Netlify DB settings, your shell only> \
//     node scripts/import-postgres.mjs <export.json>           # dry-run
//     node scripts/import-postgres.mjs <export.json> --apply   # write
// Idempotent; grid/user ids are remapped through natural keys. EXAMPLE seed
// grids already in Netlify are reused, not duplicated. Lehri rows reported+skipped.
import fs from 'node:fs';

const [file, flag] = process.argv.slice(2);
if (!file) { console.error('usage: node scripts/import-postgres.mjs <export.json> [--apply]'); process.exit(1); }
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
console.log('dry-run counts:', Object.fromEntries(Object.entries(data).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.length])));
if (flag !== '--apply') { console.log('DRY RUN only — re-run with --apply to write.'); process.exit(0); }
if (!process.env.NETLIFY_DB_URL) { console.error('NETLIFY_DB_URL env var required (your shell only; never commit it)'); process.exit(1); }
const { default: pg } = await import('pg');
const client = new pg.Client({ connectionString: process.env.NETLIFY_DB_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  await client.query('BEGIN');
  for (const d of data.discos || []) {
    await client.query('INSERT INTO discos (name, region, helpline) VALUES ($1,$2,$3) ON CONFLICT (name) DO NOTHING', [d.name, d.region || '', d.helpline || '118']);
  }
  const gridId = new Map();
  for (const g of data.grids || []) {
    if (g.district === 'Lehri') { console.log('skip Lehri grid', g.name); continue; }
    const { rows } = await client.query(`INSERT INTO grids (district, name, is_example) VALUES ($1,$2,$3)
      ON CONFLICT (district, name) DO UPDATE SET is_example=EXCLUDED.is_example RETURNING id`, [g.district, g.name, g.is_example ? 1 : 0]);
    gridId.set(g.id, rows[0].id);
  }
  const userId = new Map();
  for (const u of data.users || []) {
    const { rows } = await client.query(`INSERT INTO users (gmail,password_hash,phone,cnic_hash,cnic_district_code,role,district,grid_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (gmail) DO NOTHING RETURNING id`,
      [u.gmail, u.password_hash, u.phone || '', u.cnic_hash, u.cnic_district_code || '', u.role, u.district, u.grid_id ? gridId.get(u.grid_id) ?? null : null]);
    if (rows.length) userId.set(u.id, rows[0].id);
    else {
      const ex = await client.query('SELECT id FROM users WHERE gmail=$1', [u.gmail]);
      if (ex.rows.length) userId.set(u.id, ex.rows[0].id);
    }
  }
  for (const s of data.grid_schedules || []) {
    const gid = gridId.get(s.grid_id); if (!gid) continue;
    await client.query(`INSERT INTO grid_schedules (grid_id, weekday, windows, note, published_by, updated_at)
      VALUES ($1,$2,$3::jsonb,$4,$5,$6) ON CONFLICT (grid_id, weekday) DO UPDATE SET windows=EXCLUDED.windows, note=EXCLUDED.note, updated_at=EXCLUDED.updated_at`,
      [gid, s.weekday, typeof s.windows === 'string' ? s.windows : JSON.stringify(s.windows), s.note || '',
       s.published_by ? userId.get(s.published_by) ?? null : null, s.updated_at || new Date().toISOString()]);
  }
  for (const m of data.grid_messages || []) {
    const gid = gridId.get(m.grid_id); const uid = userId.get(m.user_id);
    if (!gid || !uid) continue;
    await client.query(`INSERT INTO grid_messages (grid_id, user_id, status, note, created_at)
      SELECT $1,$2,$3,$4,$5 WHERE NOT EXISTS (SELECT 1 FROM grid_messages WHERE grid_id=$1 AND user_id=$2 AND status=$3 AND note=$4 AND created_at=$5)`,
      [gid, uid, m.status, m.note || '', m.created_at]);
  }
  await client.query('COMMIT');
  console.log('import applied.');
} catch (e) { await client.query('ROLLBACK'); throw e; } finally { await client.end(); }
