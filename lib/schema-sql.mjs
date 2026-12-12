// GENERATED from db/migrations/ (20261211220000_init.sql) by scripts/gen-schema-sql.mjs.
// Do not hand-edit except seed guards noted below; regenerate after any
// migration change. DDL is idempotent (IF NOT EXISTS); SEED runs once,
// guarded by the _schema_seed marker in lib/db.mjs, and every insert also
// carries ON CONFLICT DO NOTHING / NOT EXISTS so a pre-migrated database
// is not duplicated.
export const DDL_SQL = `-- Bijli Map initial schema (Netlify Database / Postgres).
-- No database file exists in this package tree. Full CNICs are never stored:
-- users.cnic_hash is an HMAC, cnic_district_code is the public 3-digit code.
CREATE TABLE IF NOT EXISTS discos (
  id SERIAL PRIMARY KEY, name TEXT NOT NULL UNIQUE,
  region TEXT NOT NULL DEFAULT '', helpline TEXT NOT NULL DEFAULT '118'
);
CREATE TABLE IF NOT EXISTS districts (name TEXT PRIMARY KEY, province TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS grids (
  id SERIAL PRIMARY KEY, district TEXT NOT NULL REFERENCES districts(name),
  name TEXT NOT NULL, is_example INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE (district, name)
);
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY, gmail TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '', cnic_hash TEXT NOT NULL UNIQUE,
  cnic_district_code TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  district TEXT NOT NULL DEFAULT '', grid_id INTEGER REFERENCES grids(id),
  failed_attempts INTEGER NOT NULL DEFAULT 0, locked_until BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at BIGINT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS grid_schedules (
  id SERIAL PRIMARY KEY, grid_id INTEGER NOT NULL REFERENCES grids(id),
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  windows JSONB NOT NULL DEFAULT '[]'::jsonb, note TEXT NOT NULL DEFAULT '',
  published_by INTEGER, updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (grid_id, weekday)
);
CREATE TABLE IF NOT EXISTS grid_messages (
  id SERIAL PRIMARY KEY, grid_id INTEGER NOT NULL REFERENCES grids(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL CHECK (status IN ('on','off')), note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS audit_log (
  id SERIAL PRIMARY KEY, actor_id INTEGER, actor_gmail TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL, grid_id INTEGER, district TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Only a salted HMAC hash of the IP is stored here, never the raw IP.
CREATE TABLE IF NOT EXISTS throttle_events (
  id SERIAL PRIMARY KEY, kind TEXT NOT NULL, ip_hash TEXT NOT NULL, created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_throttle ON throttle_events (kind, ip_hash, created_at);
-- Seed: 168 districts, 11 DISCOs, 5 EXAMPLE grids with EXAMPLE Monday schedules.
-- No users, no real schedules seeded. EXAMPLE rows carry is_example=1 everywhere.`;

export const SEED_SQL = `INSERT INTO districts (name, province) VALUES
('Attock','Punjab'),
('Bahawalnagar','Punjab'),
('Bahawalpur','Punjab'),
('Bhakkar','Punjab'),
('Chakwal','Punjab'),
('Chiniot','Punjab'),
('Dera Ghazi Khan','Punjab'),
('Faisalabad','Punjab'),
('Gujranwala','Punjab'),
('Gujrat','Punjab'),
('Hafizabad','Punjab'),
('Jhang','Punjab'),
('Jhelum','Punjab'),
('Kasur','Punjab'),
('Khanewal','Punjab'),
('Khushab','Punjab'),
('Lahore','Punjab'),
('Layyah','Punjab'),
('Lodhran','Punjab'),
('Mandi Bahauddin','Punjab'),
('Mianwali','Punjab'),
('Multan','Punjab'),
('Muzaffargarh','Punjab'),
('Narowal','Punjab'),
('Nankana Sahib','Punjab'),
('Okara','Punjab'),
('Pakpattan','Punjab'),
('Rahim Yar Khan','Punjab'),
('Rajanpur','Punjab'),
('Rawalpindi','Punjab'),
('Sahiwal','Punjab'),
('Sargodha','Punjab'),
('Sheikhupura','Punjab'),
('Sialkot','Punjab'),
('Toba Tek Singh','Punjab'),
('Kot Adu','Punjab'),
('Murree','Punjab'),
('Talagang','Punjab'),
('Taunsa','Punjab'),
('Vehari','Punjab'),
('Wazirabad','Punjab'),
('Abbottabad','Khyber Pakhtunkhwa'),
('Bajaur','Khyber Pakhtunkhwa'),
('Bannu','Khyber Pakhtunkhwa'),
('Batagram','Khyber Pakhtunkhwa'),
('Buner','Khyber Pakhtunkhwa'),
('Charsadda','Khyber Pakhtunkhwa'),
('Dera Ismail Khan','Khyber Pakhtunkhwa'),
('Hangu','Khyber Pakhtunkhwa'),
('Haripur','Khyber Pakhtunkhwa'),
('Karak','Khyber Pakhtunkhwa'),
('Khyber','Khyber Pakhtunkhwa'),
('Kohat','Khyber Pakhtunkhwa'),
('Kolai Palas','Khyber Pakhtunkhwa'),
('Kurram','Khyber Pakhtunkhwa'),
('Lakki Marwat','Khyber Pakhtunkhwa'),
('Lower Chitral','Khyber Pakhtunkhwa'),
('Lower Dir','Khyber Pakhtunkhwa'),
('Lower Kohistan','Khyber Pakhtunkhwa'),
('Malakand','Khyber Pakhtunkhwa'),
('Mansehra','Khyber Pakhtunkhwa'),
('Mardan','Khyber Pakhtunkhwa'),
('Mohmand','Khyber Pakhtunkhwa'),
('North Waziristan','Khyber Pakhtunkhwa'),
('Nowshera','Khyber Pakhtunkhwa'),
('Orakzai','Khyber Pakhtunkhwa'),
('Peshawar','Khyber Pakhtunkhwa'),
('Shangla','Khyber Pakhtunkhwa'),
('South Waziristan Lower','Khyber Pakhtunkhwa'),
('South Waziristan Upper','Khyber Pakhtunkhwa'),
('Swabi','Khyber Pakhtunkhwa'),
('Swat','Khyber Pakhtunkhwa'),
('Tank','Khyber Pakhtunkhwa'),
('Torghar','Khyber Pakhtunkhwa'),
('Upper Chitral','Khyber Pakhtunkhwa'),
('Upper Dir','Khyber Pakhtunkhwa'),
('Upper Kohistan','Khyber Pakhtunkhwa'),
('Badin','Sindh'),
('Dadu','Sindh'),
('Ghotki','Sindh'),
('Hyderabad','Sindh'),
('Jacobabad','Sindh'),
('Jamshoro','Sindh'),
('Karachi Central','Sindh'),
('Karachi East','Sindh'),
('Karachi South','Sindh'),
('Karachi West','Sindh'),
('Kashmore','Sindh'),
('Keamari','Sindh'),
('Khairpur','Sindh'),
('Korangi','Sindh'),
('Larkana','Sindh'),
('Malir','Sindh'),
('Matiari','Sindh'),
('Mirpur Khas','Sindh'),
('Naushahro Feroze','Sindh'),
('Qambar Shahdadkot','Sindh'),
('Sanghar','Sindh'),
('Shaheed Benazirabad','Sindh'),
('Shikarpur','Sindh'),
('Sukkur','Sindh'),
('Sujawal','Sindh'),
('Tando Allahyar','Sindh'),
('Tando Muhammad Khan','Sindh'),
('Tharparkar','Sindh'),
('Thatta','Sindh'),
('Umerkot','Sindh'),
('Awaran','Balochistan'),
('Barkhan','Balochistan'),
('Chagai','Balochistan'),
('Chaman','Balochistan'),
('Dera Bugti','Balochistan'),
('Duki','Balochistan'),
('Gwadar','Balochistan'),
('Harnai','Balochistan'),
('Hub','Balochistan'),
('Jafarabad','Balochistan'),
('Jhal Magsi','Balochistan'),
('Kachhi','Balochistan'),
('Kalat','Balochistan'),
('Kech','Balochistan'),
('Kharan','Balochistan'),
('Khuzdar','Balochistan'),
('Killa Abdullah','Balochistan'),
('Killa Saifullah','Balochistan'),
('Kohlu','Balochistan'),
('Lasbela','Balochistan'),
('Zhob','Balochistan'),
('Loralai','Balochistan'),
('Mastung','Balochistan'),
('Musakhel','Balochistan'),
('Nasirabad','Balochistan'),
('Nushki','Balochistan'),
('Panjgur','Balochistan'),
('Pishin','Balochistan'),
('Quetta','Balochistan'),
('Sherani','Balochistan'),
('Sibi','Balochistan'),
('Sohbatpur','Balochistan'),
('Surab','Balochistan'),
('Usta Muhammad','Balochistan'),
('Washuk','Balochistan'),
('Ziarat','Balochistan'),
('Islamabad','Islamabad Capital Territory'),
('Gilgit','Gilgit-Baltistan'),
('Hunza','Gilgit-Baltistan'),
('Nagar','Gilgit-Baltistan'),
('Ghizer','Gilgit-Baltistan'),
('Gupis-Yasin','Gilgit-Baltistan'),
('Astore','Gilgit-Baltistan'),
('Diamer','Gilgit-Baltistan'),
('Darel','Gilgit-Baltistan'),
('Tangir','Gilgit-Baltistan'),
('Skardu','Gilgit-Baltistan'),
('Shigar','Gilgit-Baltistan'),
('Kharmang','Gilgit-Baltistan'),
('Ghanche','Gilgit-Baltistan'),
('Rondu','Gilgit-Baltistan'),
('Muzaffarabad','Azad Jammu and Kashmir'),
('Neelum','Azad Jammu and Kashmir'),
('Hattian','Azad Jammu and Kashmir'),
('Bagh','Azad Jammu and Kashmir'),
('Haveli','Azad Jammu and Kashmir'),
('Poonch','Azad Jammu and Kashmir'),
('Sudhanoti','Azad Jammu and Kashmir'),
('Kotli','Azad Jammu and Kashmir'),
('Mirpur','Azad Jammu and Kashmir'),
('Bhimber','Azad Jammu and Kashmir') ON CONFLICT DO NOTHING;
INSERT INTO discos (name, region, helpline) VALUES
('LESCO','Lahore, Kasur, Okara, Sheikhupura','118'),
('IESCO','Islamabad, Rawalpindi, Attock, Jhelum, Chakwal','118'),
('PESCO','Khyber Pakhtunkhwa','118'),
('HESCO','Hyderabad and southern Sindh','118'),
('SEPCO','Sukkur and northern Sindh','118'),
('MEPCO','Multan region','118'),
('FESCO','Faisalabad region','118'),
('GEPCO','Gujranwala region','118'),
('QESCO','Quetta and Balochistan','118'),
('TESCO','Tribal districts (ex-FATA)','118'),
('K-Electric','Karachi','118') ON CONFLICT DO NOTHING;
INSERT INTO grids (district, name, is_example) VALUES ('Lahore','Gulberg',1) ON CONFLICT DO NOTHING;
INSERT INTO grid_schedules (grid_id, weekday, windows, note) SELECT id, 1, '[{"start":"08:00","end":"10:00"},{"start":"14:00","end":"16:00"}]'::jsonb, 'EXAMPLE schedule — replace with the official schedule for this grid' FROM grids WHERE district='Lahore' AND name='Gulberg' ON CONFLICT DO NOTHING;
INSERT INTO grids (district, name, is_example) VALUES ('Karachi East','Gulshan-e-Iqbal',1) ON CONFLICT DO NOTHING;
INSERT INTO grid_schedules (grid_id, weekday, windows, note) SELECT id, 1, '[{"start":"08:00","end":"10:00"},{"start":"14:00","end":"16:00"}]'::jsonb, 'EXAMPLE schedule — replace with the official schedule for this grid' FROM grids WHERE district='Karachi East' AND name='Gulshan-e-Iqbal' ON CONFLICT DO NOTHING;
INSERT INTO grids (district, name, is_example) VALUES ('Islamabad','F-10',1) ON CONFLICT DO NOTHING;
INSERT INTO grid_schedules (grid_id, weekday, windows, note) SELECT id, 1, '[{"start":"08:00","end":"10:00"},{"start":"14:00","end":"16:00"}]'::jsonb, 'EXAMPLE schedule — replace with the official schedule for this grid' FROM grids WHERE district='Islamabad' AND name='F-10' ON CONFLICT DO NOTHING;
INSERT INTO grids (district, name, is_example) VALUES ('Peshawar','University Road',1) ON CONFLICT DO NOTHING;
INSERT INTO grid_schedules (grid_id, weekday, windows, note) SELECT id, 1, '[{"start":"08:00","end":"10:00"},{"start":"14:00","end":"16:00"}]'::jsonb, 'EXAMPLE schedule — replace with the official schedule for this grid' FROM grids WHERE district='Peshawar' AND name='University Road' ON CONFLICT DO NOTHING;
INSERT INTO grids (district, name, is_example) VALUES ('Faisalabad','Jaranwala Road',1) ON CONFLICT DO NOTHING;
INSERT INTO grid_schedules (grid_id, weekday, windows, note) SELECT id, 1, '[{"start":"08:00","end":"10:00"},{"start":"14:00","end":"16:00"}]'::jsonb, 'EXAMPLE schedule — replace with the official schedule for this grid' FROM grids WHERE district='Faisalabad' AND name='Jaranwala Road' ON CONFLICT DO NOTHING;`;
