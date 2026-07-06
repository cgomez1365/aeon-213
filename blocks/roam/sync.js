/**
 * AEON Roam — Sync Engine (journal-based two-way file sync)
 *
 * Syncs the data/ directory with Supabase WITHOUT any block knowing it exists.
 * Blocks keep reading/writing/deleting plain files — this engine diffs the
 * filesystem against a journal (the state at last sync) and the cloud, then
 * reconciles all three. Dropbox-style, three-way:
 *
 *   local | cloud | journal → conclusion
 *   ------+-------+---------------------------------------
 *   yes   | no    | absent  → new local file      → PUSH
 *   no    | yes   | absent  → new cloud file      → PULL
 *   no    | yes   | present → deleted locally     → TOMBSTONE cloud
 *   yes   | del   | present → deleted remotely    → DELETE local
 *   yes   | yes   | differ  → newer mtime wins; loser saved to data/_conflicts/
 *
 * STORAGE MODEL (all inside the user's own free Supabase project):
 *   text files   → roam_files table (content column)
 *   binary files → roam-bin storage bucket (path-keyed), row holds metadata
 *
 * EXCLUDED from sync (derived or roam-internal):
 *   data/embeddings/**   — re-derived by the incremental indexer per machine
 *   data/roam/**         — journal, config, binaries (machine-specific)
 *   data/activity.log    — machine-local audit trail
 *   data/_conflicts/**   — local conflict archive
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, '../../data');
const ROAM_DIR = path.join(DATA_DIR, 'roam');
const JOURNAL_PATH = path.join(ROAM_DIR, 'journal.json');
const CONFLICTS_DIR = path.join(DATA_DIR, '_conflicts');

const EXCLUDE = ['embeddings', 'roam', '_conflicts'];
const EXCLUDE_FILES = ['activity.log', '.sync-journal.json'];
const TEXT_EXTS = new Set(['.json', '.md', '.txt', '.log', '.csv', '.html']);

const BUCKET = 'roam-bin';

function ensureRoamDir() { if (!fs.existsSync(ROAM_DIR)) fs.mkdirSync(ROAM_DIR, { recursive: true }); }

function sha1(buf) { return crypto.createHash('sha1').update(buf).digest('hex'); }
function isText(p) { return TEXT_EXTS.has(path.extname(p).toLowerCase()); }

// ── CONFIG ────────────────────────────────────────────────────────────────────

function getConfig() {
  ensureRoamDir();
  const p = path.join(ROAM_DIR, 'config.json');
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(p, 'utf8')); } catch {}
  // On cloud deployments (Railway) data/ is excluded — bootstrap from env vars
  if (process.env.ROAM_CLOUD === '1') {
    if (!cfg.connectionString && process.env.ROAM_CONN)   cfg.connectionString = process.env.ROAM_CONN;
    if (!cfg.supabaseUrl     && process.env.ROAM_SB_URL)  cfg.supabaseUrl      = process.env.ROAM_SB_URL;
    if (!cfg.serviceKey      && process.env.ROAM_SB_KEY)  cfg.serviceKey       = process.env.ROAM_SB_KEY;
    if (!cfg.setupDone) cfg.setupDone = true;
  }
  return cfg;
}

function saveConfig(patch) {
  ensureRoamDir();
  const p = path.join(ROAM_DIR, 'config.json');
  // Normalize the project URL — users paste variants like .../rest/v1/ from
  // the API panel; we need the bare https://xxxx.supabase.co
  if (patch.supabaseUrl) {
    const m = patch.supabaseUrl.match(/https:\/\/[a-z0-9]+\.supabase\.co/i);
    if (m) patch.supabaseUrl = m[0];
  }
  const cfg = { ...getConfig(), ...patch };
  fs.writeFileSync(p, JSON.stringify(cfg, null, 2));
  return cfg;
}

// Passwords with special characters (@ # $ ? / ...) break connection strings
// unless percent-encoded. Returns the variants worth trying, original first.
function connStringVariants(conn) {
  const variants = [conn];
  const m = conn.match(/^(postgres(?:ql)?:\/\/[^:]+:)(.+)(@[^@]+)$/);
  if (m) {
    const [, head, pw, tail] = m;
    const encoded = encodeURIComponent(pw);
    if (encoded !== pw) variants.push(head + encoded + tail);
  }
  return variants;
}

// Parse the Supabase project ref + REST base from the connection string or URL.
// Users can paste EITHER the postgres connection string OR the project URL —
// we need the project URL + service key for Storage REST calls.
function storageBase(cfg) {
  if (!cfg.supabaseUrl) return null;
  return cfg.supabaseUrl.replace(/\/+$/, '') + '/storage/v1';
}

// ── POSTGRES CLIENT ───────────────────────────────────────────────────────────

async function pgClient(cfg) {
  let pg;
  try { pg = require('pg'); }
  catch {
    throw new Error('The "pg" package is not installed yet. Close AEON and run LAUNCH.bat once — it installs new dependencies automatically.');
  }
  if (!cfg.connectionString) throw new Error('No database connection string configured. Open Roam → Cloud Sync and complete setup.');
  const client = new pg.Client({ connectionString: cfg.connectionString, ssl: { rejectUnauthorized: false } });
  await client.connect();
  return client;
}

// ── MIGRATION (runs the SQL so the user never sees it) ───────────────────────

const MIGRATION_SQL = `
create table if not exists roam_files (
  path        text primary key,
  content     text,
  is_binary   boolean default false,
  hash        text,
  mtime       bigint,
  deleted     boolean default false,
  updated_at  timestamptz default now()
);
create table if not exists roam_meta (
  key   text primary key,
  value text
);
insert into roam_meta (key, value) values ('schema_version', '1')
  on conflict (key) do update set value = excluded.value;
`;

async function runMigration(cfg) {
  const client = await pgClient(cfg);
  try {
    await client.query(MIGRATION_SQL);
  } finally { await client.end(); }

  // Guard: users often paste the anon key instead of service_role — they look
  // identical. Decode the JWT payload and check the role claim before using it.
  if (cfg.serviceKey && cfg.serviceKey.startsWith('eyJ')) {
    try {
      const payload = JSON.parse(Buffer.from(cfg.serviceKey.split('.')[1], 'base64').toString());
      if (payload.role && payload.role !== 'service_role') {
        throw new Error(`You pasted the "${payload.role}" (public) key — file storage needs the service_role key. In Supabase: Project Settings → API keys → click "Reveal" next to service_role and paste that one.`);
      }
    } catch (e) { if (e.message.includes('service_role')) throw e; /* not decodable — let the API answer */ }
  }

  // Create the binary bucket (idempotent — 409 means it already exists)
  const base = storageBase(cfg);
  if (base && cfg.serviceKey) {
    const res = await fetch(`${base}/bucket`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${cfg.serviceKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false })
    });
    if (!res.ok && res.status !== 409) {
      const err = await res.text();
      if (!/already exists/i.test(err)) throw new Error(`Could not create storage bucket: ${err.slice(0, 200)}`);
    }
  }
  return { ok: true };
}

async function testConnection(cfg) {
  if (!cfg.connectionString) throw new Error('No database connection string configured. Open Roam → Cloud Sync and complete setup.');
  if (/\[YOUR-PASSWORD\]/i.test(cfg.connectionString)) {
    throw new Error('Your connection string still contains "[YOUR-PASSWORD]" — replace that placeholder (brackets included) with your actual database password.');
  }
  // Common mistake: keeping the placeholder's square brackets around the real
  // password — postgresql://user:[MyPass123]@host → strip them automatically.
  cfg = { ...cfg, connectionString: cfg.connectionString.replace(/:\[([^\]]+)\]@/, ':$1@') };
  // Try the string as pasted, then with the password percent-encoded (fixes
  // passwords containing @ # $ ? etc). Persist whichever variant works.
  let lastErr;
  for (const conn of connStringVariants(cfg.connectionString)) {
    try {
      const client = await pgClient({ ...cfg, connectionString: conn });
      try {
        const r = await client.query('select now() as ts');
        if (conn !== getConfig().connectionString) saveConfig({ connectionString: conn });
        return { ok: true, serverTime: r.rows[0].ts };
      } finally { await client.end(); }
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

// ── STORAGE (binaries) ────────────────────────────────────────────────────────

async function uploadBinary(cfg, relPath, buf) {
  const base = storageBase(cfg);
  if (!base) throw new Error('Supabase project URL not configured — needed for file storage.');
  const res = await fetch(`${base}/object/${BUCKET}/${encodeURIComponent(relPath)}`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${cfg.serviceKey}`,
      'Content-Type': 'application/octet-stream',
      'x-upsert': 'true'
    },
    body: buf
  });
  if (!res.ok) throw new Error(`Upload failed for ${relPath}: ${(await res.text()).slice(0, 200)}`);
}

async function downloadBinary(cfg, relPath) {
  const base = storageBase(cfg);
  const res = await fetch(`${base}/object/${BUCKET}/${encodeURIComponent(relPath)}`, {
    headers: { 'Authorization': `Bearer ${cfg.serviceKey}` }
  });
  if (!res.ok) throw new Error(`Download failed for ${relPath}: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

// ── LOCAL SCAN ────────────────────────────────────────────────────────────────

function scanLocal() {
  const out = {}; // relPath → { hash, mtime, isBinary }
  function walk(dir, rel) {
    if (!fs.existsSync(dir)) return;
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      const relPath = rel ? `${rel}/${name}` : name;
      const stat = fs.statSync(full);
      if (stat.isDirectory()) {
        if (!rel && EXCLUDE.includes(name)) continue;
        walk(full, relPath);
      } else {
        if (!rel && EXCLUDE_FILES.includes(name)) continue;
        const buf = fs.readFileSync(full);
        out[relPath] = { hash: sha1(buf), mtime: Math.floor(stat.mtimeMs), isBinary: !isText(name) };
      }
    }
  }
  walk(DATA_DIR, '');
  return out;
}

function readJournal() {
  try { return JSON.parse(fs.readFileSync(JOURNAL_PATH, 'utf8')); } catch { return {}; }
}

function writeJournal(j) {
  ensureRoamDir();
  fs.writeFileSync(JOURNAL_PATH, JSON.stringify(j, null, 1));
}

function saveConflictCopy(relPath, buf) {
  const dest = path.join(CONFLICTS_DIR, `${Date.now()}-${relPath.replace(/[\\/]/g, '_')}`);
  if (!fs.existsSync(CONFLICTS_DIR)) fs.mkdirSync(CONFLICTS_DIR, { recursive: true });
  fs.writeFileSync(dest, buf);
}

// ── THE SYNC ──────────────────────────────────────────────────────────────────

let _running = null; // concurrent callers join the in-flight sync

async function sync() {
  if (_running) return _running;
  _running = _sync().finally(() => { _running = null; });
  return _running;
}

async function _sync() {
  const cfg = getConfig();
  const result = { pushed: 0, pulled: 0, tombstoned: 0, deletedLocal: 0, conflicts: 0, unchanged: 0, errors: [] };

  const client = await pgClient(cfg);
  try {
    const local = scanLocal();
    const journal = readJournal();
    const cloudRows = (await client.query('select path, hash, mtime, deleted, is_binary from roam_files')).rows;
    const cloud = {};
    for (const r of cloudRows) cloud[r.path] = { hash: r.hash, mtime: Number(r.mtime), deleted: r.deleted, isBinary: r.is_binary };

    const allPaths = new Set([...Object.keys(local), ...Object.keys(cloud), ...Object.keys(journal)]);
    const newJournal = {};

    for (const p of allPaths) {
      const L = local[p], C = cloud[p], J = journal[p];
      const fullPath = path.join(DATA_DIR, p);
      try {
        // Unchanged everywhere
        if (L && C && !C.deleted && L.hash === C.hash) {
          result.unchanged++;
          newJournal[p] = { hash: L.hash, mtime: L.mtime };
          continue;
        }
        // New local (or cloud tombstoned but local is NEWER than the delete)
        if (L && (!C || (C.deleted && L.mtime > C.mtime))) {
          await pushFile(client, cfg, p, L);
          result.pushed++;
          newJournal[p] = { hash: L.hash, mtime: L.mtime };
          continue;
        }
        // Cloud tombstone, journal knows the file → deleted on another device
        if (L && C && C.deleted && J) {
          fs.unlinkSync(fullPath);
          result.deletedLocal++;
          continue;
        }
        // New in cloud → pull
        if (!L && C && !C.deleted && !J) {
          await pullFile(client, cfg, p, C);
          result.pulled++;
          newJournal[p] = { hash: C.hash, mtime: C.mtime };
          continue;
        }
        // Deleted locally (journal remembers it) → tombstone cloud
        if (!L && C && !C.deleted && J) {
          await client.query(
            'update roam_files set deleted = true, content = null, mtime = $2, updated_at = now() where path = $1',
            [p, Date.now()]
          );
          result.tombstoned++;
          continue;
        }
        // Both changed → newer mtime wins, loser archived
        if (L && C && !C.deleted && L.hash !== C.hash) {
          if (L.mtime >= C.mtime) {
            await pushFile(client, cfg, p, L);
            result.pushed++;
            newJournal[p] = { hash: L.hash, mtime: L.mtime };
          } else {
            saveConflictCopy(p, fs.readFileSync(fullPath));
            await pullFile(client, cfg, p, C);
            result.pulled++;
            result.conflicts++;
            newJournal[p] = { hash: C.hash, mtime: C.mtime };
          }
          continue;
        }
        // Everything else (double-delete, stale journal entries) → drop from journal
      } catch (e) {
        result.errors.push(`${p}: ${e.message.slice(0, 140)}`);
        if (J) newJournal[p] = J; // keep old journal entry so we retry next sync
      }
    }

    writeJournal(newJournal);
    saveConfig({ lastSync: new Date().toISOString(), lastSyncResult: result });
    return result;
  } finally { await client.end(); }
}

async function pushFile(client, cfg, relPath, L) {
  const fullPath = path.join(DATA_DIR, relPath);
  const buf = fs.readFileSync(fullPath);
  if (L.isBinary) {
    await uploadBinary(cfg, relPath, buf);
    await client.query(
      `insert into roam_files (path, content, is_binary, hash, mtime, deleted, updated_at)
       values ($1, null, true, $2, $3, false, now())
       on conflict (path) do update set content = null, is_binary = true, hash = $2, mtime = $3, deleted = false, updated_at = now()`,
      [relPath, L.hash, L.mtime]
    );
  } else {
    await client.query(
      `insert into roam_files (path, content, is_binary, hash, mtime, deleted, updated_at)
       values ($1, $2, false, $3, $4, false, now())
       on conflict (path) do update set content = $2, is_binary = false, hash = $3, mtime = $4, deleted = false, updated_at = now()`,
      [relPath, buf.toString('utf8'), L.hash, L.mtime]
    );
  }
}

async function pullFile(client, cfg, relPath, C) {
  const fullPath = path.join(DATA_DIR, relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  if (C.isBinary) {
    const buf = await downloadBinary(cfg, relPath);
    fs.writeFileSync(fullPath, buf);
  } else {
    const r = await client.query('select content from roam_files where path = $1', [relPath]);
    fs.writeFileSync(fullPath, r.rows[0]?.content ?? '');
  }
  // Preserve the cloud mtime so future diffs are stable
  try { fs.utimesSync(fullPath, new Date(), new Date(C.mtime)); } catch {}
}

module.exports = { sync, testConnection, runMigration, getConfig, saveConfig, scanLocal };
