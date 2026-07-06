/**
 * AEON 2.1.3 — Server (The Brain)
 *
 * This is the central nervous system entry point. It starts Express,
 * wires up all middleware, loads all blocks, and serves the UI.
 *
 * WHAT HAPPENS ON BOOT:
 *   1. Load .env — secrets come in
 *   2. Ensure /data/ directories exist
 *   3. Apply security middleware (rate limit, audit log, CORS, sessions)
 *   4. Serve /public/ as static (CSS, JS shared across all blocks)
 *   5. Auto-load all blocks from /blocks/ via block-loader.js
 *   6. Mount health check and settings routes
 *   7. Serve root → redirect to dashboard (or settings if not initialized)
 *   8. Listen on PORT (default 3000)
 *
 * TO EXTEND:
 *   - Add blocks in /blocks/ — they auto-register (see block-loader.js)
 *   - Add shared services in /services/ — import them where needed
 *   - Modify middleware order carefully — security runs before everything
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const session = require('express-session');
const path = require('path');
const fs = require('fs');

const { loadBlocks } = require('./block-loader');
const { auditLog, rateLimit, requireAuth } = require('../security/security');

const app = express();
const PORT = process.env.PORT || 3000;

const SETTINGS_PATH = path.join(__dirname, '../settings/settings.json');
const DATA_DIR = path.join(__dirname, '../data');

// ── BOOT: ENSURE DATA DIRS EXIST ─────────────────────────────────────────────
['data', 'data/memory', 'data/files', 'data/embeddings', 'data/research', 'data/drafts'].forEach(dir => {
  const full = path.join(__dirname, '..', dir);
  if (!fs.existsSync(full)) fs.mkdirSync(full, { recursive: true });
});

// Ensure activity log exists
const activityLog = path.join(DATA_DIR, 'activity.log');
if (!fs.existsSync(activityLog)) fs.writeFileSync(activityLog, '');

// Fresh install: settings.json is gitignored (it holds the owner's personal config).
// Create it from the shipped template so first boot lands on the setup screen.
if (!fs.existsSync(SETTINGS_PATH)) {
  fs.copyFileSync(path.join(__dirname, '../settings/settings.default.json'), SETTINGS_PATH);
  console.log('[BOOT] Created settings/settings.json from template — first-run setup will start.');
}

// Also add conversations dir (Second Brain chat sessions)
const convDir = path.join(DATA_DIR, 'conversations');
if (!fs.existsSync(convDir)) fs.mkdirSync(convDir, { recursive: true });

// ── BOOT: AUTO-SYNC THE INDEX ─────────────────────────────────────────────────
// The Second Brain index should always match Files + Memory without the user
// doing anything. Incremental — unchanged docs cost zero API calls, so this is
// cheap on every boot. Runs in the background; failures are logged, not fatal.
setTimeout(async () => {
  try {
    const { syncIndex } = require('../services/indexer');
    const r = await syncIndex();
    if (r.mode === 'skipped') return;
    console.log(`[INDEX] Boot sync: ${r.embedded} embedded · ${r.skipped} unchanged · ${r.removed} removed`);
    if (r.errors.length) console.warn(`[INDEX] Boot sync errors (${r.errors.length}):`, r.errors.slice(0, 3).join(' | '));
  } catch (e) {
    console.warn('[INDEX] Boot sync failed:', e.message);
  }
}, 5000);

// ── MIDDLEWARE ────────────────────────────────────────────────────────────────
app.use(cors({ origin: `http://localhost:${PORT}`, credentials: true }));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

app.use(session({
  secret: process.env.SESSION_SECRET || 'aeon-default-secret-change-me',
  resave: false,
  saveUninitialized: true,
  cookie: { secure: false, maxAge: 1000 * 60 * 60 * 8 } // 8 hours
}));

// Security middleware — runs on all routes
app.use('/api/', rateLimit);
app.use('/api/', auditLog);
app.use(requireAuth(SETTINGS_PATH));  // auth gate: no-op if auth.enabled is false

// ── STATIC FILES ──────────────────────────────────────────────────────────────
// Shared CSS, JS, and assets used across all block UIs
app.use('/public', express.static(path.join(__dirname, '../public')));

// ── HEALTH CHECK ──────────────────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  const settings = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
  res.json({
    status: 'ok',
    version: '2.1.3',
    initialized: settings._initialized,
    owner: settings.owner?.name || null,
    aeonName: process.env.AEON_NAME || settings._aeonName || 'AEON',
    timestamp: new Date().toISOString()
  });
});

// ── LOAD ALL BLOCKS ───────────────────────────────────────────────────────────
const loadedBlocks = loadBlocks(app);

// ── BLOCK REGISTRY ENDPOINT ───────────────────────────────────────────────────
// Returns the live list of installed blocks so the sidebar builds itself from
// what's actually on disk — adding or removing a block folder auto-updates nav.
const BLOCKS_DIR = path.join(__dirname, '../blocks');
app.get('/api/blocks', (req, res) => {
  const blocks = loadedBlocks.map(name => {
    try {
      const manifest = JSON.parse(fs.readFileSync(path.join(BLOCKS_DIR, name, 'manifest.json'), 'utf8'));
      const fallbackLabel = name.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
      return { name, label: manifest.label || fallbackLabel, icon: manifest.icon || '📦', order: manifest.loadOrder ?? 99 };
    } catch { return { name, label: name, icon: '📦', order: 99 }; }
  }).sort((a, b) => a.order - b.order);
  res.json(blocks);
});

// ── HELP / TROUBLESHOOTING ENDPOINT ──────────────────────────────────────────
// Returns the raw markdown from blocks/:block/TROUBLESHOOTING.md.
// Returns { found: false } (not a 404) so the UI can show a friendly message.
app.get('/api/help/:block', (req, res) => {
  const name = req.params.block.replace(/[^a-z0-9-]/g, '');
  const mdPath = path.join(BLOCKS_DIR, name, 'TROUBLESHOOTING.md');
  if (!fs.existsSync(mdPath)) return res.json({ found: false });
  res.json({ found: true, markdown: fs.readFileSync(mdPath, 'utf8') });
});

// ── ROOT REDIRECT ─────────────────────────────────────────────────────────────
// First visit → check if setup is done. If not → settings. If yes → dashboard.
app.get('/', (req, res) => {
  try {
    const settings = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
    if (!settings._initialized) {
      return res.redirect('/blocks/settings');
    }
    return res.redirect('/blocks/dashboard');
  } catch (e) {
    return res.redirect('/blocks/settings');
  }
});

// ── START ─────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log('');
  console.log('╔══════════════════════════════════════╗');
  console.log('║         AEON 2.1.3 — ONLINE          ║');
  console.log('╠══════════════════════════════════════╣');
  console.log(`║  http://localhost:${PORT}               ║`);
  console.log(`║  Blocks loaded: ${String(loadedBlocks.length).padEnd(20)}║`);
  console.log('╚══════════════════════════════════════╝');
  console.log('');
});
