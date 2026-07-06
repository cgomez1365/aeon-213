/**
 * AEON 2.1.3 — Settings Block Routes
 *
 * GET  /api/settings          → current settings.json + live env values
 * POST /api/settings          → save settings.json fields
 * POST /api/settings/setup    → set owner name, mark initialized
 *
 * GET  /api/settings/env      → read .env file as parsed key-value object
 *                               (key values are partially masked in response)
 * POST /api/settings/env      → write key-value pairs back to .env file
 *                               server reloads process.env after write
 *
 * PERMISSIONS:
 *   This is the ONLY block allowed to read or write .env or settings.json.
 *   Declared in rules/rules.json → blocks.settings.canRead/canWrite.
 */

const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();
const { hashPassword, verifyPassword } = require('../../security/security');

const SETTINGS_PATH = path.join(__dirname, '../../settings/settings.json');
const ENV_PATH      = path.join(__dirname, '../../.env');
const ENV_EXAMPLE   = path.join(__dirname, '../../.env.example');

// ── HELPERS ───────────────────────────────────────────────────────────────────

function readSettings() {
  return JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
}

function writeSettings(data) {
  fs.writeFileSync(SETTINGS_PATH, JSON.stringify(data, null, 2));
}

/**
 * Parse a .env file into a key-value object.
 * Preserves comments and blank lines as special entries so we can round-trip write.
 * Returns: { KEY: 'value', ... }
 */
function parseEnv(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const lines = fs.readFileSync(filePath, 'utf8').split('\n');
  const result = {};
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();
    result[key] = val;
  }
  return result;
}

/**
 * Write a key-value object back to a .env file.
 * Preserves all comments and blank lines from the original file.
 * Only updates lines whose keys exist in `updates`. Adds new keys at the end.
 */
function writeEnv(filePath, updates) {
  // Start from .env if it exists, otherwise from .env.example
  const source = fs.existsSync(filePath) ? filePath : ENV_EXAMPLE;
  const lines = fs.existsSync(source)
    ? fs.readFileSync(source, 'utf8').split('\n')
    : [];

  const written = new Set();
  const newLines = lines.map(line => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return line; // preserve comment/blank
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) return line;
    const key = line.slice(0, eqIdx).trim();
    if (key in updates) {
      written.add(key);
      return `${key}=${updates[key]}`;
    }
    return line;
  });

  // Append any keys from updates that weren't already in the file
  for (const [key, val] of Object.entries(updates)) {
    if (!written.has(key)) {
      newLines.push(`${key}=${val}`);
    }
  }

  fs.writeFileSync(filePath, newLines.join('\n'));
}

/**
 * Reload process.env from the .env file so changes take effect
 * without restarting the server.
 */
function reloadEnv() {
  const parsed = parseEnv(ENV_PATH);
  for (const [key, val] of Object.entries(parsed)) {
    process.env[key] = val;
  }
}

/**
 * Partially mask a secret value for display.
 * "sk-abc123xyz" → "sk-***xyz"
 */
function maskValue(val) {
  if (!val || val.length < 8) return val ? '***' : '';
  return val.slice(0, 4) + '***' + val.slice(-4);
}

// Which keys contain secrets and should be masked in GET responses
const SECRET_KEYS = new Set([
  'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GROQ_API_KEY',
  'GROK_API_KEY', 'GEMINI_API_KEY', 'OTHER_API_KEY', 'SESSION_SECRET'
]);

// ── ROUTES ────────────────────────────────────────────────────────────────────

// GET /api/settings — settings.json + live env state
router.get('/', (req, res) => {
  const s = readSettings();
  const env = parseEnv(ENV_PATH);

  const provider = (env.AI_PROVIDER || process.env.AI_PROVIDER || 'openai').toLowerCase();

  const keys = {
    openai:    !!(env.OPENAI_API_KEY    || process.env.OPENAI_API_KEY),
    anthropic: !!(env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY),
    groq:      !!(env.GROQ_API_KEY      || process.env.GROQ_API_KEY),
    grok:      !!(env.GROK_API_KEY      || process.env.GROK_API_KEY),
    gemini:    !!(env.GEMINI_API_KEY    || process.env.GEMINI_API_KEY),
    ollama:    true,
    other:     !!(env.OTHER_BASE_URL    || process.env.OTHER_BASE_URL)
  };

  const activeProviderReady = provider === 'ollama' ? true
    : provider === 'other' ? keys.other
    : keys[provider] || false;

  res.json({
    ...s,
    _aiProvider:         provider,
    _aiModel:            env.AI_MODEL            || process.env.AI_MODEL            || 'gpt-4o',
    _keys:               keys,
    _activeProviderReady: activeProviderReady,
    _ollamaUrl:          env.OLLAMA_BASE_URL      || process.env.OLLAMA_BASE_URL     || 'http://localhost:11434',
    _otherUrl:           env.OTHER_BASE_URL        || process.env.OTHER_BASE_URL      || '',
    _embedProvider:      env.EMBED_PROVIDER        || process.env.EMBED_PROVIDER      || 'openai',
    _embedModel:         env.EMBED_MODEL           || process.env.EMBED_MODEL         || 'text-embedding-ada-002',
    _aeonName:           env.AEON_NAME             || process.env.AEON_NAME           || 'AEON',
    _ownerName:          env.AEON_OWNER_NAME       || process.env.AEON_OWNER_NAME     || s.owner?.name || '',
    _port:               env.PORT                  || process.env.PORT                || '3000',
    _searchProvider:     env.SEARCH_PROVIDER       || process.env.SEARCH_PROVIDER     || 'none',
    _searchKeys: {
      serper: !!(env.SERPER_API_KEY || process.env.SERPER_API_KEY),
      brave:  !!(env.BRAVE_API_KEY  || process.env.BRAVE_API_KEY),
      tavily: !!(env.TAVILY_API_KEY || process.env.TAVILY_API_KEY)
    }
  });
});

// GET /api/settings/env — return all .env keys with masked secret values
router.get('/env', (req, res) => {
  const env = parseEnv(ENV_PATH);
  const masked = {};
  for (const [key, val] of Object.entries(env)) {
    masked[key] = SECRET_KEYS.has(key) ? maskValue(val) : val;
  }
  // Also flag which keys have real values (for UI dot indicators)
  const hasValue = {};
  for (const [key, val] of Object.entries(env)) {
    hasValue[key] = val.trim().length > 0;
  }
  res.json({ values: masked, hasValue, envExists: fs.existsSync(ENV_PATH) });
});

// POST /api/settings/env — write key-value pairs to .env
// Body: { KEY: 'value', KEY2: 'value2', ... }
// Send empty string to clear a key. Omit a key to leave it unchanged.
router.post('/env', (req, res) => {
  const updates = req.body;
  if (!updates || typeof updates !== 'object') {
    return res.status(400).json({ error: 'Body must be a key-value object' });
  }

  // Security: only allow known safe keys to be written
  const ALLOWED_KEYS = new Set([
    'AI_PROVIDER', 'AI_MODEL',
    'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GROQ_API_KEY',
    'GROK_API_KEY', 'GEMINI_API_KEY', 'OTHER_API_KEY', 'OTHER_BASE_URL',
    'OLLAMA_BASE_URL', 'EMBED_PROVIDER', 'EMBED_MODEL',
    'SEARCH_PROVIDER', 'SERPER_API_KEY', 'BRAVE_API_KEY', 'TAVILY_API_KEY',
    'PORT', 'SESSION_SECRET', 'AEON_OWNER_NAME', 'AEON_NAME'
  ]);

  const safeUpdates = {};
  const rejected = [];
  for (const [key, val] of Object.entries(updates)) {
    if (ALLOWED_KEYS.has(key)) {
      safeUpdates[key] = String(val).trim();
    } else {
      rejected.push(key);
    }
  }

  try {
    writeEnv(ENV_PATH, safeUpdates);
    reloadEnv(); // hot-reload into process.env — no restart needed for most changes
    res.json({
      success: true,
      written: Object.keys(safeUpdates),
      rejected,
      note: rejected.length > 0 ? `${rejected.join(', ')} not written — not in allowed key list` : undefined
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/settings/setup — set owner name
router.post('/setup', (req, res) => {
  const { name } = req.body;
  if (!name || name.trim().length < 1) {
    return res.status(400).json({ error: 'Name is required' });
  }
  const s = readSettings();
  s._initialized = true;
  s.owner.name = name.trim();
  s.owner.setupComplete = true;
  s.owner.createdAt = new Date().toISOString();
  writeSettings(s);
  res.json({ success: true, message: `Welcome, ${name.trim()}.` });
});

// GET /api/settings/scan-models?provider=gemini
// Hits the provider's live API using the key already in .env — returns model list or error.
router.get('/scan-models', async (req, res) => {
  const provider = (req.query.provider || '').toLowerCase().trim();
  const env = parseEnv(ENV_PATH);
  const get = key => env[key] || process.env[key] || '';

  try {
    let models = [];

    if (provider === 'openai') {
      const key = get('OPENAI_API_KEY');
      if (!key) return res.status(400).json({ error: 'OPENAI_API_KEY not set' });
      const r = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${key}` } });
      if (!r.ok) return res.status(r.status).json({ error: await r.text() });
      const data = await r.json();
      models = (data.data || []).map(m => m.id).filter(id => id.startsWith('gpt-') || id.startsWith('o1') || id.startsWith('o3')).sort();

    } else if (provider === 'anthropic') {
      models = ['claude-sonnet-5', 'claude-opus-4-8', 'claude-haiku-4-5-20251001', 'claude-sonnet-4-5', 'claude-opus-4'];

    } else if (provider === 'groq') {
      const key = get('GROQ_API_KEY');
      if (!key) return res.status(400).json({ error: 'GROQ_API_KEY not set' });
      const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${key}` } });
      if (!r.ok) return res.status(r.status).json({ error: await r.text() });
      const data = await r.json();
      models = (data.data || []).map(m => m.id).sort();

    } else if (provider === 'grok') {
      const key = get('GROK_API_KEY');
      if (!key) return res.status(400).json({ error: 'GROK_API_KEY not set' });
      const r = await fetch('https://api.x.ai/v1/models', { headers: { Authorization: `Bearer ${key}` } });
      if (!r.ok) return res.status(r.status).json({ error: await r.text() });
      const data = await r.json();
      models = (data.data || []).map(m => m.id).sort();

    } else if (provider === 'gemini') {
      const key = get('GEMINI_API_KEY');
      if (!key) return res.status(400).json({ error: 'GEMINI_API_KEY not set' });
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${key}`);
      if (!r.ok) return res.status(r.status).json({ error: await r.text() });
      const data = await r.json();
      models = (data.models || []).map(m => m.name.replace('models/', '')).filter(id => id.startsWith('gemini')).sort();

    } else if (provider === 'ollama') {
      const base = get('OLLAMA_BASE_URL') || 'http://localhost:11434';
      const r = await fetch(`${base}/api/tags`);
      if (!r.ok) return res.status(r.status).json({ error: `Ollama not reachable at ${base}` });
      const data = await r.json();
      models = (data.models || []).map(m => m.name).sort();

    } else if (provider === 'other') {
      const base = get('OTHER_BASE_URL');
      const key  = get('OTHER_API_KEY');
      if (!base) return res.status(400).json({ error: 'OTHER_BASE_URL not set' });
      const r = await fetch(`${base}/models`, { headers: key ? { Authorization: `Bearer ${key}` } : {} });
      if (!r.ok) return res.status(r.status).json({ error: await r.text() });
      const data = await r.json();
      models = (data.data || data.models || []).map(m => m.id || m.name).filter(Boolean).sort();

    } else {
      return res.status(400).json({ error: `Unknown provider: "${provider}"` });
    }

    res.json({ provider, models, count: models.length });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/settings/scan-embeddings
// Checks every provider for available embedding models, ranks by quality, returns recommendation.
router.get('/scan-embeddings', async (req, res) => {
  const env = parseEnv(ENV_PATH);
  const get = key => env[key] || process.env[key] || '';

  // Quality ranking — higher = better. Used to auto-recommend.
  const QUALITY = {
    'text-embedding-3-large': 100,
    'text-embedding-3-small': 85,
    'text-embedding-ada-002': 70,
    'text-embedding-004':     80,  // Gemini
    'embedding-001':          65,  // Gemini legacy
    'nomic-embed-text':       60,
    'mxbai-embed-large':      65,
    'all-minilm':             45,
  };

  const providers = [];

  // ── OpenAI ──────────────────────────────────────────────────────────────────
  const openaiKey = get('OPENAI_API_KEY');
  if (openaiKey) {
    try {
      const r = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${openaiKey}` } });
      if (r.ok) {
        const data  = await r.json();
        const models = (data.data || []).map(m => m.id).filter(id => id.includes('embedding')).sort();
        providers.push({ provider: 'openai', label: 'OpenAI', models, status: 'available' });
      } else {
        providers.push({ provider: 'openai', label: 'OpenAI', models: [], status: 'key-invalid', error: `${r.status}` });
      }
    } catch (e) {
      providers.push({ provider: 'openai', label: 'OpenAI', models: [], status: 'error', error: e.message });
    }
  } else {
    providers.push({ provider: 'openai', label: 'OpenAI', models: [], status: 'no-key' });
  }

  // ── Gemini ──────────────────────────────────────────────────────────────────
  const geminiKey = get('GEMINI_API_KEY');
  if (geminiKey) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${geminiKey}`);
      if (r.ok) {
        const data   = await r.json();
        const models = (data.models || [])
          .map(m => m.name.replace('models/', ''))
          .filter(id => id.includes('embed'))
          .sort();
        providers.push({ provider: 'gemini', label: 'Gemini', models, status: 'available' });
      } else {
        providers.push({ provider: 'gemini', label: 'Gemini', models: [], status: 'key-invalid', error: `${r.status}` });
      }
    } catch (e) {
      providers.push({ provider: 'gemini', label: 'Gemini', models: [], status: 'error', error: e.message });
    }
  } else {
    providers.push({ provider: 'gemini', label: 'Gemini', models: [], status: 'no-key' });
  }

  // ── Ollama ──────────────────────────────────────────────────────────────────
  const ollamaBase = get('OLLAMA_BASE_URL') || 'http://localhost:11434';
  try {
    const r = await fetch(`${ollamaBase}/api/tags`, { signal: AbortSignal.timeout(3000) });
    if (r.ok) {
      const data   = await r.json();
      const all    = (data.models || []).map(m => m.name);
      const embeds = all.filter(n => n.includes('embed') || n.includes('nomic') || n.includes('minilm') || n.includes('mxbai'));
      providers.push({ provider: 'ollama', label: 'Ollama (local)', models: embeds, allModels: all, status: 'available' });
    } else {
      providers.push({ provider: 'ollama', label: 'Ollama (local)', models: [], status: 'not-running' });
    }
  } catch {
    providers.push({ provider: 'ollama', label: 'Ollama (local)', models: [], status: 'not-running' });
  }

  // ── Recommend best available ──────────────────────────────────────────────
  let best = null;
  for (const p of providers) {
    if (p.status !== 'available' || p.models.length === 0) continue;
    for (const m of p.models) {
      const shortName = m.split(':')[0]; // strip :latest tag
      const q = QUALITY[shortName] || 50;
      if (!best || q > best.quality) {
        best = { provider: p.provider, model: m, quality: q };
      }
    }
  }

  res.json({ providers, recommended: best });
});

// ── AUTH ENDPOINTS ────────────────────────────────────────────────────────────

// GET /api/settings/auth-status — is auth enabled? is this session logged in?
router.get('/auth-status', (req, res) => {
  const s = readSettings();
  const cfg = s.auth || {};
  res.json({
    enabled: !!cfg.enabled,
    hasPassword: !!cfg.passwordHash,
    authenticated: !!req.session?.authenticated
  });
});

// POST /api/settings/login — { password }
router.post('/login', async (req, res) => {
  const { password } = req.body;
  if (!password) return res.status(400).json({ error: 'Password required.' });
  const s = readSettings();
  const cfg = s.auth || {};
  if (!cfg.enabled || !cfg.passwordHash) {
    req.session.authenticated = true;
    return res.json({ ok: true });
  }
  try {
    const ok = await verifyPassword(password, cfg.passwordHash, cfg.salt);
    if (!ok) return res.status(401).json({ error: 'Wrong password.' });
    req.session.authenticated = true;
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/settings/logout
router.post('/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

// POST /api/settings/set-password — { password } sets or updates the password
// If password is empty string → disables auth entirely
router.post('/set-password', async (req, res) => {
  const { password } = req.body;
  const s = readSettings();
  if (!s.auth) s.auth = {};
  if (!password || password.trim() === '') {
    s.auth = { enabled: false, passwordHash: null, salt: null };
    writeSettings(s);
    return res.json({ ok: true, enabled: false, message: 'Password removed — AEON is now open access.' });
  }
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  try {
    const { hash, salt } = await hashPassword(password.trim());
    s.auth = { enabled: true, passwordHash: hash, salt };
    writeSettings(s);
    req.session.authenticated = true; // keep current session alive after setting password
    res.json({ ok: true, enabled: true, message: 'Password set. AEON is now protected.' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/settings — update settings.json
router.post('/', (req, res) => {
  const current = readSettings();
  const updates = req.body;
  delete updates._initialized;
  delete updates._version;
  writeSettings({ ...current, ...updates });
  res.json({ success: true });
});

module.exports = router;
