// Postgres store for Bijli Map (Netlify Database). Parameterised queries only.
const tsStr = (v) => (v instanceof Date ? v.toISOString() : String(v));
const userRow = (r) => (r ? { ...r, id: Number(r.id), grid_id: r.grid_id === null ? null : Number(r.grid_id), failed_attempts: Number(r.failed_attempts), locked_until: Number(r.locked_until) } : null);

export function createPgStore(query) {
  return {
    async listDiscos() {
      const { rows } = await query('SELECT name, region, helpline FROM discos ORDER BY name');
      return rows;
    },
    async getUserById(id) {
      const { rows } = await query('SELECT * FROM users WHERE id=$1', [Number(id)]);
      return userRow(rows[0]);
    },
    async getUserByGmail(gmail) {
      const { rows } = await query('SELECT * FROM users WHERE gmail=$1', [String(gmail).toLowerCase()]);
      return userRow(rows[0]);
    },
    async findUserConflict(gmail, cnicHash) {
      const { rows } = await query('SELECT id FROM users WHERE gmail=$1 OR cnic_hash=$2 LIMIT 1', [gmail, cnicHash]);
      return rows.length ? { id: Number(rows[0].id) } : null;
    },
    async insertUser(u) {
      const { rows } = await query(`INSERT INTO users (gmail, password_hash, phone, cnic_hash, cnic_district_code, role, district, grid_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [u.gmail, u.password_hash, u.phone || '', u.cnic_hash, u.cnic_district_code || '', u.role, u.district, u.grid_id ?? null]);
      return userRow(rows[0]);
    },
    async listUsers(role) {
      const { rows } = role
        ? await query('SELECT id, gmail, phone, role, district, grid_id, created_at FROM users WHERE role=$1 ORDER BY id', [role])
        : await query('SELECT id, gmail, phone, role, district, grid_id, created_at FROM users ORDER BY id');
      return rows.map((r) => ({ ...r, id: Number(r.id), grid_id: r.grid_id === null ? null : Number(r.grid_id), created_at: tsStr(r.created_at) }));
    },
    async deleteUser(id) {
      await query('DELETE FROM sessions WHERE user_id=$1', [id]);
      await query('DELETE FROM users WHERE id=$1', [id]);
    },
    async setPassword(id, hash) { await query('UPDATE users SET password_hash=$1 WHERE id=$2', [hash, id]); },
    async setLoginState(id, attempts, lockedUntil) {
      await query('UPDATE users SET failed_attempts=$1, locked_until=$2 WHERE id=$3', [attempts, lockedUntil, id]);
    },
    async createSession(tokenHash, userId, expiresAt) {
      await query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1,$2,$3)', [tokenHash, userId, expiresAt]);
    },
    async getSession(tokenHash) {
      const { rows } = await query('SELECT user_id, expires_at FROM sessions WHERE token_hash=$1', [tokenHash]);
      return rows.length ? { user_id: Number(rows[0].user_id), expires_at: Number(rows[0].expires_at) } : null;
    },
    async deleteSession(tokenHash) { await query('DELETE FROM sessions WHERE token_hash=$1', [tokenHash]); },
    async deleteUserSessions(userId) { await query('DELETE FROM sessions WHERE user_id=$1', [userId]); },
    async gridsInDistrict(district, onlyWithSchedule) {
      const { rows } = await query(`SELECT id, district, name, is_example FROM grids
        WHERE LOWER(district)=LOWER($1)
        ${onlyWithSchedule ? 'AND id IN (SELECT grid_id FROM grid_schedules)' : ''}
        ORDER BY name`, [district]);
      return rows;
    },
    async allGrids() {
      const { rows } = await query('SELECT id, district, name, is_example FROM grids ORDER BY district, name');
      return rows;
    },
    async gridById(id) {
      const { rows } = await query('SELECT id, district, name, is_example FROM grids WHERE id=$1', [Number(id)]);
      return rows[0] || null;
    },
    async insertGrid(district, name, isExample) {
      const { rows } = await query(`INSERT INTO grids (district, name, is_example) VALUES ($1,$2,$3)
        ON CONFLICT (district, name) DO NOTHING RETURNING id, district, name, is_example`, [district, name, isExample]);
      return rows[0] || null;
    },
    async removeGrid(id) {
      await query('UPDATE users SET grid_id=NULL WHERE grid_id=$1', [id]);
      await query('DELETE FROM grid_messages WHERE grid_id=$1', [id]);
      await query('DELETE FROM grid_schedules WHERE grid_id=$1', [id]);
      await query('DELETE FROM grids WHERE id=$1', [id]);
    },
    async scheduleForGrid(gridId) {
      const { rows } = await query(`SELECT weekday, windows, note, published_by, updated_at FROM grid_schedules
        WHERE grid_id=$1 ORDER BY weekday`, [gridId]);
      return rows.map((r) => ({ ...r, weekday: Number(r.weekday), windows: Array.isArray(r.windows) ? r.windows : JSON.parse(r.windows || '[]'), updated_at: tsStr(r.updated_at) }));
    },
    async upsertSchedule(gridId, weekday, windows, note, publishedBy) {
      await query(`INSERT INTO grid_schedules (grid_id, weekday, windows, note, published_by, updated_at)
        VALUES ($1,$2,$3::jsonb,$4,$5,now())
        ON CONFLICT (grid_id, weekday) DO UPDATE SET windows=EXCLUDED.windows, note=EXCLUDED.note,
          published_by=EXCLUDED.published_by, updated_at=now()`,
        [gridId, weekday, JSON.stringify(windows), note, publishedBy]);
    },
    async deleteSchedule(gridId, weekday) {
      await query('DELETE FROM grid_schedules WHERE grid_id=$1 AND weekday=$2', [gridId, weekday]);
    },
    async messagesForGrid(gridId, limit) {
      const { rows } = await query(`SELECT id, grid_id, user_id, status, note, created_at FROM grid_messages
        WHERE grid_id=$1 ORDER BY created_at DESC, id DESC LIMIT $2`, [gridId, limit]);
      return rows.map((r) => ({ ...r, id: Number(r.id), grid_id: Number(r.grid_id), user_id: Number(r.user_id), created_at: tsStr(r.created_at) }));
    },
    async messageById(id) {
      const { rows } = await query('SELECT id, grid_id, user_id, status, note, created_at FROM grid_messages WHERE id=$1', [Number(id)]);
      return rows.length ? { ...rows[0], id: Number(rows[0].id), grid_id: Number(rows[0].grid_id), user_id: Number(rows[0].user_id), created_at: tsStr(rows[0].created_at) } : null;
    },
    async insertMessage(gridId, userId, status, note) {
      const { rows } = await query('INSERT INTO grid_messages (grid_id, user_id, status, note) VALUES ($1,$2,$3,$4) RETURNING id', [gridId, userId, status, note]);
      return Number(rows[0].id);
    },
    async deleteMessage(id) { await query('DELETE FROM grid_messages WHERE id=$1', [id]); },
    async audit(a) {
      await query('INSERT INTO audit_log (actor_id, actor_gmail, action, grid_id, district, detail) VALUES ($1,$2,$3,$4,$5,$6)',
        [a.actor_id ?? null, a.actor_gmail || 'master', a.action, a.grid_id ?? null, a.district || '', a.detail || '']);
    },
    async listAudit(limit) {
      const { rows } = await query('SELECT actor_gmail, action, grid_id, district, detail, created_at FROM audit_log ORDER BY id DESC LIMIT $1', [limit]);
      return rows.map((r) => ({ ...r, created_at: tsStr(r.created_at) }));
    },
    async throttleCount(kind, hash, sinceMs) {
      const { rows } = await query('SELECT COUNT(*)::int AS c FROM throttle_events WHERE kind=$1 AND ip_hash=$2 AND created_at>$3', [kind, hash, sinceMs]);
      return rows[0].c;
    },
    async throttleGlobalCount(kind, sinceMs) {
      const { rows } = await query('SELECT COUNT(*)::int AS c FROM throttle_events WHERE kind=$1 AND created_at>$2', [kind, sinceMs]);
      return rows[0].c;
    },
    async throttleRecord(kind, hash, nowMs) {
      await query('INSERT INTO throttle_events (kind, ip_hash, created_at) VALUES ($1,$2,$3)', [kind, hash, nowMs]);
    },
    async throttlePrune(beforeMs) { await query('DELETE FROM throttle_events WHERE created_at<=$1', [beforeMs]); },
  };
}
