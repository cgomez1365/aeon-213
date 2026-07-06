/**
 * AEON Roam — Routes
 *
 * Three independent roles. ANY role works alone; none crashes if the others
 * are unconfigured. All state lives in data/roam/ — delete this block folder
 * and AEON is fully local again with zero residue.
 *
 *   SYNC   (Supabase)          — mirror data/ to the user's own free cloud DB
 *   ACCESS (Cloudflare Tunnel) — reach this machine from any browser, no account needed
 *   HOST   (Railway)           — run AEON in the cloud while the laptop is off
 *
 * ENDPOINTS:
 *   GET  /api/roam/status            → full state of all roles
 *   GET  /api/roam/providers         → every supported provider per role
 *   POST /api/roam/config            → save credentials/settings (partial patch)
 *   POST /api/roam/supabase/test     → validate connection string
 *   POST /api/roam/supabase/setup    → run migration + create bucket (idempotent)
 *   POST /api/roam/sync              → run a sync now
 *   POST /api/roam/sync/auto         → { enabled } background sync every 60s
 *   POST /api/roam/tunnel/start      → download cloudflared if missing, start tunnel
 *   POST /api/roam/tunnel/stop       → stop tunnel
 *   POST /api/roam/host/deploy       → generate railway.json, deploy via Railway CLI
 *   GET  /api/roam/host/log          → tail of the last deploy log
 *   POST /api/roam/mode              → { mode: 'home' | 'travel' } departure/arrival
 *   POST /api/roam/assist            → { question, image? } AI helper (vision-capable)
 */

const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const syncEngine = require('./sync');

const DATA_DIR = path.join(__dirname, '../../data');
const ROAM_DIR = path.join(DATA_DIR, 'roam');
const BIN_DIR = path.join(ROAM_DIR, 'bin');
const CLOUDFLARED = path.join(BIN_DIR, 'cloudflared.exe');
const FLYCTL = path.join(BIN_DIR, 'flyctl.exe'); // legacy — unused, Railway replaced Fly.io
const DEPLOY_LOG = path.join(ROAM_DIR, 'deploy.log');
const PORT = process.env.PORT || 3000;

function ensureBin() { if (!fs.existsSync(BIN_DIR)) fs.mkdirSync(BIN_DIR, { recursive: true }); }

// ── PROVIDERS CATALOG ─────────────────────────────────────────────────────────
// Every provider the block knows about, per role. "supported: true" means the
// block can drive it end-to-end today. Others are listed honestly so users
// know the landscape (and paid users see what's coming).

const PROVIDERS = {
  sync: [
    { id: 'supabase', name: 'Supabase', free: '500MB DB + 1GB files', supported: true,
      why: 'Best free tier. Postgres + file storage + login accounts in one free project.', url: 'https://supabase.com' },
    { id: 'firebase', name: 'Firebase (Google)', free: '1GB Firestore', supported: false,
      why: 'Solid free tier, but a different data model. Planned.', url: 'https://firebase.google.com' },
    { id: 's3', name: 'Any S3 bucket (AWS/Backblaze/Wasabi)', free: 'varies', supported: false,
      why: 'For users who already pay for object storage. Planned.', url: '' }
  ],
  access: [
    { id: 'cloudflare', name: 'Cloudflare Tunnel', free: 'unlimited, no account needed', supported: true,
      why: 'Zero-account quick tunnels. Works from ANY browser — library computers, phones, anything.', url: 'https://www.cloudflare.com' },
    { id: 'tailscale', name: 'Tailscale', free: 'personal use, 3 users', supported: false,
      why: 'Private mesh network — more secure but needs its app installed on every device you use. Planned.', url: 'https://tailscale.com' },
    { id: 'ngrok', name: 'ngrok', free: '1 tunnel, URL changes each restart', supported: false,
      why: 'Fine for testing. Cloudflare is better for daily use.', url: 'https://ngrok.com' }
  ],
  host: [
    { id: 'railway', name: 'Railway', free: '$5/month credit (more than enough)', supported: true,
      why: 'Real server that stays awake. No credit card required. Requires Cloud Sync so your data follows you.', url: 'https://railway.app' },
    { id: 'fly', name: 'Fly.io', free: 'requires credit card on file', supported: false,
      why: 'Replaced by Railway — Fly requires billing even on free tier.', url: 'https://fly.io' },
    { id: 'render', name: 'Render', free: 'sleeps after 15 min idle', supported: false,
      why: 'Free tier cold-starts (~30s wait every visit). Not great for daily use.', url: 'https://render.com' },
    { id: 'vercel', name: 'Vercel', free: 'generous', supported: false,
      why: 'Serverless — no disk. Only viable with Cloud Sync as the data layer. Planned.', url: 'https://vercel.com' }
  ]
};

router.get('/providers', (req, res) => res.json(PROVIDERS));

// ── STATUS ────────────────────────────────────────────────────────────────────

router.get('/status', (req, res) => {
  const cfg = syncEngine.getConfig();
  res.json({
    mode: cfg.mode || 'home',
    sync: {
      configured: !!cfg.connectionString,
      setupDone: !!cfg.setupDone,
      auto: !!cfg.autoSync,
      lastSync: cfg.lastSync || null,
      lastResult: cfg.lastSyncResult || null
    },
    access: {
      binaryReady: fs.existsSync(CLOUDFLARED),
      running: !!_tunnel.proc,
      url: _tunnel.url || null,
      startedAt: _tunnel.startedAt || null
    },
    host: {
      binaryReady: fs.existsSync(RAILWAY),
      configured: !!cfg.flyToken,
      appName: cfg.flyApp || null,
      deployed: !!cfg.flyDeployed,
      url: cfg.flyApp && cfg.flyApp !== 'railway' ? `https://${cfg.flyApp}` : null
    }
  });
});

// ── CONFIG (partial patch — never wipes what's already saved) ────────────────

router.post('/config', (req, res) => {
  const allowed = ['connectionString', 'supabaseUrl', 'serviceKey', 'flyToken', 'flyApp', 'flyServiceId', 'autoSync'];
  const patch = {};
  for (const k of allowed) if (req.body[k] !== undefined) patch[k] = req.body[k];
  const cfg = syncEngine.saveConfig(patch);
  res.json({ ok: true, configured: { sync: !!cfg.connectionString, host: !!cfg.flyToken } });
});

// ── SYNC ROLE (Supabase) ──────────────────────────────────────────────────────

router.post('/supabase/test', async (req, res) => {
  try {
    // Allow testing pasted values before saving
    const cfg = { ...syncEngine.getConfig(), ...req.body };
    const r = await syncEngine.testConnection(cfg);
    res.json(r);
  } catch (e) {
    // Known gotcha: Supabase's DIRECT connection string (db.xxxx.supabase.co)
    // is IPv6-only — most home networks can't resolve it and DNS fails.
    // The SESSION POOLER string works everywhere (IPv4).
    const cfg = { ...syncEngine.getConfig(), ...req.body };
    if (/ENOTFOUND|EAI_AGAIN/i.test(e.message) && /db\.[a-z0-9]+\.supabase\.co/i.test(cfg.connectionString || '')) {
      return res.status(400).json({
        error: 'Almost! You pasted the "Direct connection" string, which does not work on most home networks. In Supabase, click "Connect" at the top of your project → pick "Session pooler" → copy THAT connection string (it contains "pooler.supabase.com") and replace the password placeholder with your database password.'
      });
    }
    res.status(400).json({ error: friendly(e.message) });
  }
});

router.post('/supabase/setup', async (req, res) => {
  try {
    const cfg = syncEngine.getConfig();
    await syncEngine.runMigration(cfg);
    syncEngine.saveConfig({ setupDone: true });
    res.json({ ok: true, message: 'Cloud is ready — tables and file storage created.' });
  } catch (e) { res.status(500).json({ error: friendly(e.message) }); }
});

router.post('/sync', async (req, res) => {
  try {
    const result = await syncEngine.sync();
    res.json(result);
  } catch (e) { res.status(500).json({ error: friendly(e.message) }); }
});

// Background sync — a simple timer owned by this block. Starts on server boot
// if the user enabled it (block-loader requires this file at boot).
let _autoTimer = null;
function startAutoSync() {
  if (_autoTimer) return;
  _autoTimer = setInterval(() => {
    syncEngine.sync().catch(e => console.warn('[ROAM] Auto-sync failed:', e.message.slice(0, 120)));
  }, 60000);
  console.log('[ROAM] Auto-sync enabled — every 60s');
}
function stopAutoSync() {
  if (_autoTimer) { clearInterval(_autoTimer); _autoTimer = null; }
}

router.post('/sync/auto', (req, res) => {
  const enabled = !!req.body.enabled;
  syncEngine.saveConfig({ autoSync: enabled });
  enabled ? startAutoSync() : stopAutoSync();
  res.json({ ok: true, autoSync: enabled });
});

// Boot behavior: if auto-sync was on, pull once now (pick up where you left
// off) and start the timer. Fire-and-forget — a dead network never blocks boot.
const bootCfg = syncEngine.getConfig();
if (bootCfg.autoSync && bootCfg.connectionString) {
  setTimeout(() => {
    syncEngine.sync()
      .then(r => console.log(`[ROAM] Boot sync: ↑${r.pushed} ↓${r.pulled} =${r.unchanged}${r.errors.length ? ` ⚠${r.errors.length}` : ''}`))
      .catch(e => console.warn('[ROAM] Boot sync failed (working offline):', e.message.slice(0, 120)));
    startAutoSync();
  }, 3000);
}

// ── ACCESS ROLE (Cloudflare Tunnel) ───────────────────────────────────────────

const _tunnel = { proc: null, url: null, startedAt: null };

const CLOUDFLARED_URL = 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe';

async function downloadBinary(url, dest, label) {
  ensureBin();
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Could not download ${label}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  return buf.length;
}

router.post('/tunnel/start', async (req, res) => {
  try {
    if (_tunnel.proc) return res.json({ ok: true, url: _tunnel.url, alreadyRunning: true });

    // ACQUIRE: fetch cloudflared if we don't have it (one-time, ~60MB)
    if (!fs.existsSync(CLOUDFLARED)) {
      const bytes = await downloadBinary(CLOUDFLARED_URL, CLOUDFLARED, 'Cloudflare Tunnel');
      console.log(`[ROAM] Downloaded cloudflared (${(bytes / 1048576).toFixed(1)} MB)`);
    }

    // PROVISION: quick tunnel — zero account, URL printed to stderr
    const proc = spawn(CLOUDFLARED, ['tunnel', '--url', `http://localhost:${PORT}`], {
      windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
    });
    _tunnel.proc = proc;
    _tunnel.startedAt = new Date().toISOString();
    _tunnel.url = null;

    const urlPromise = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Tunnel did not produce a URL within 30 seconds. Check your internet connection.')), 30000);
      const onData = (chunk) => {
        const m = String(chunk).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
        if (m) { clearTimeout(timeout); _tunnel.url = m[0]; resolve(m[0]); }
      };
      proc.stdout.on('data', onData);
      proc.stderr.on('data', onData);
      proc.on('exit', (code) => {
        clearTimeout(timeout);
        _tunnel.proc = null;
        if (!_tunnel.url) reject(new Error(`Tunnel process exited (code ${code}) before starting.`));
      });
    });

    const url = await urlPromise;

    // Keep supervising: if the process dies later, clear state so status is honest
    proc.on('exit', () => { _tunnel.proc = null; _tunnel.url = null; });

    res.json({ ok: true, url, note: 'This URL works from any browser while this computer is on and AEON is running. It changes if the tunnel restarts.' });
  } catch (e) {
    if (_tunnel.proc) { try { _tunnel.proc.kill(); } catch {} _tunnel.proc = null; }
    res.status(500).json({ error: friendly(e.message) });
  }
});

router.post('/tunnel/stop', (req, res) => {
  if (_tunnel.proc) { try { _tunnel.proc.kill(); } catch {} }
  _tunnel.proc = null; _tunnel.url = null;
  res.json({ ok: true });
});

// ── HOST ROLE (Railway) ───────────────────────────────────────────────────────

const RAILWAY_CLI_API = 'https://api.github.com/repos/railwayapp/cli/releases/latest';
const RAILWAY = path.join(BIN_DIR, 'railway.exe');

async function acquireRailway() {
  if (fs.existsSync(RAILWAY)) return;
  ensureBin();
  const rel = await (await fetch(RAILWAY_CLI_API, { headers: { 'User-Agent': 'AEON-Roam' } })).json();
  const asset = (rel.assets || []).find(a => /x86_64-pc-windows-msvc\.zip$/i.test(a.name));
  if (!asset) throw new Error('Could not find a Windows build of the Railway CLI in the latest release.');
  const zipPath = path.join(BIN_DIR, 'railway.zip');
  await downloadBinary(asset.browser_download_url, zipPath, 'Railway CLI');
  await new Promise((resolve, reject) => {
    const p = spawn('powershell', ['-NoProfile', '-Command',
      `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${BIN_DIR}' -Force`],
      { windowsHide: true });
    p.on('exit', c => c === 0 ? resolve() : reject(new Error('Could not extract Railway CLI.')));
  });
  fs.unlinkSync(zipPath);
  if (!fs.existsSync(RAILWAY)) {
    const found = fs.readdirSync(BIN_DIR).find(f => f.toLowerCase() === 'railway.exe');
    if (!found) throw new Error('railway.exe not found after extraction.');
  }
}

function railwayRun(args, token, onData) {
  return new Promise((resolve, reject) => {
    const proc = spawn(RAILWAY, args, {
      windowsHide: true,
      cwd: path.join(__dirname, '../..'),
      env: { ...process.env, RAILWAY_TOKEN: token, NO_COLOR: '1' }
    });
    let out = '';
    proc.stdout.on('data', d => { out += d; onData?.(String(d)); });
    proc.stderr.on('data', d => { out += d; onData?.(String(d)); });
    proc.on('exit', code => code === 0 ? resolve(out) : reject(new Error(out.slice(-800))));
  });
}

const RAILWAY_JSON = JSON.stringify({
  "$schema": "https://railway.app/railway.schema.json",
  "build": { "builder": "NIXPACKS" },
  "deploy": {
    "startCommand": "node server/server.js",
    "healthcheckPath": "/api/health",
    "restartPolicyType": "ON_FAILURE"
  }
}, null, 2);

router.post('/host/deploy', async (req, res) => {
  const cfg = syncEngine.getConfig();
  if (!cfg.flyToken) return res.status(400).json({ error: 'Paste your Railway project token first (Host panel → step 1).' });
  if (!cfg.connectionString) return res.status(400).json({ error: 'Cloud Sync must be set up first — the cloud copy of AEON gets its data from Supabase.' });

  fs.writeFileSync(DEPLOY_LOG, `[${new Date().toISOString()}] Deploy started\n`);
  const log = (s) => fs.appendFileSync(DEPLOY_LOG, s);

  // Respond immediately — deploy takes minutes; UI polls /host/log
  res.json({ ok: true, message: 'Deploy started — watch the log below. This takes 2–5 minutes.' });

  try {
    await acquireRailway();
    log('✓ Railway CLI ready\n');

    const root = path.join(__dirname, '../..');
    fs.writeFileSync(path.join(root, 'railway.json'), RAILWAY_JSON);
    fs.writeFileSync(path.join(root, '.railwayignore'), 'node_modules\ndata\n.env\n.git\naeon-server.log\n');
    log('✓ Deploy config generated\n');

    // Use saved service ID if we have one (avoids "Multiple services found" on redeploy)
    let svc = cfg.flyServiceId || null;
    if (svc) {
      log(`✓ Using saved service: ${svc}\n`);
    } else {
      log('✓ No saved service — Railway will create one on first deploy\n');
    }
    const svcArgs = svc ? ['--service', svc] : [];

    // Deploy — capture output to extract service ID for future redeployments
    log('Building and deploying (2–4 min)...\n');
    let deployOut = '';
    const captureLog = (s) => { deployOut += s; fs.appendFileSync(DEPLOY_LOG, s); };
    await railwayRun(['up', '--detach', ...svcArgs], cfg.flyToken, captureLog);
    log('✓ Deployed\n');

    // Extract service ID from Railway's build log URL and persist it — no hardcoding ever
    const svcIdMatch = deployOut.match(/service\/([a-f0-9]{8}-[a-f0-9-]{27})/);
    if (svcIdMatch) {
      svc = svcIdMatch[1];
      syncEngine.saveConfig({ flyServiceId: svc });
      log(`✓ Service ID saved\n`);
    }
    const svcArgs2 = svc ? ['--service', svc] : [];

    // Set environment variables
    log('Pushing environment variables...\n');
    const vars = { ROAM_CLOUD: '1', ROAM_CONN: cfg.connectionString };
    if (cfg.supabaseUrl) vars.ROAM_SB_URL = cfg.supabaseUrl;
    if (cfg.serviceKey) vars.ROAM_SB_KEY = cfg.serviceKey;
    for (const [k, v] of Object.entries(process.env)) {
      if (/^(AI_|EMBED_|GEMINI|GROQ|OPENAI|ANTHROPIC|SEARCH_|SERPER|BRAVE|TAVILY|SESSION_SECRET)/.test(k) && v) {
        vars[k] = v;
      }
    }
    const varArgs = Object.entries(vars).map(([k, v]) => `${k}=${v}`);
    await railwayRun(['variables', 'set', ...varArgs, ...svcArgs2], cfg.flyToken, log);
    log('✓ Environment variables set\n');

    // Redeploy with env vars active
    log('Redeploying with environment variables...\n');
    await railwayRun(['up', '--detach', ...svcArgs2], cfg.flyToken, log);

    // Get the public URL — extract railway.app hostname from any output
    const extractDomain = (out) => {
      const match = out.match(/[\w-]+\.up\.railway\.app/);
      return match ? match[0] : '';
    };
    let url = '';
    try {
      url = extractDomain(await railwayRun(['domain', '--service', svc], cfg.flyToken, () => {}));
    } catch {}
    if (!url) {
      try {
        url = extractDomain(await railwayRun(['domain', 'create', '--service', svc], cfg.flyToken, () => {}));
      } catch {}
    }

    syncEngine.saveConfig({ flyDeployed: true, flyApp: url || 'deployed' });
    const liveUrl = url ? `https://${url}` : null;
    log(`\n✅ DONE${liveUrl ? ` — your AEON is live at ${liveUrl}` : ' — go to Railway dashboard → your service → Settings → Networking → Generate Domain'}\n`);
  } catch (e) {
    log(`\n❌ DEPLOY FAILED: ${e.message}\n`);
  }
});

router.get('/host/log', (req, res) => {
  try { res.json({ log: fs.readFileSync(DEPLOY_LOG, 'utf8').slice(-8000) }); }
  catch { res.json({ log: '' }); }
});

// ── MODE SWITCH (the one button) ──────────────────────────────────────────────

router.post('/mode', async (req, res) => {
  const mode = req.body.mode === 'travel' ? 'travel' : 'home';
  const cfg = syncEngine.getConfig();
  const steps = [];

  try {
    if (mode === 'travel') {
      // DEPARTURE: final sync → verify cloud host → hand over
      if (!cfg.connectionString) throw new Error('Travel mode needs Cloud Sync set up — otherwise your data stays trapped on this laptop.');
      const r = await syncEngine.sync();
      steps.push(`✓ Final sync — ${r.pushed} pushed, everything backed up`);
      if (cfg.flyApp && cfg.flyDeployed && cfg.flyApp !== 'deployed') {
        const cloudUrl = `https://${cfg.flyApp}`;
        try {
          const health = await fetch(`${cloudUrl}/api/health`, { signal: AbortSignal.timeout(20000) });
          steps.push(health.ok ? `✓ Cloud AEON is answering at ${cloudUrl}` : `⚠ Cloud AEON responded with ${health.status} — it may need a minute to wake up`);
        } catch { steps.push(`⚠ Could not reach the cloud AEON yet — it wakes automatically on first visit`); }
      } else {
        steps.push('⚠ No cloud host deployed — your data is safe in Supabase, but there is no AEON website to visit until you deploy one (Host panel).');
      }
      if (_tunnel.proc) { try { _tunnel.proc.kill(); } catch {} _tunnel.proc = null; _tunnel.url = null; steps.push('✓ Home tunnel closed'); }
      steps.push('✓ You can shut this computer down.');
    } else {
      // ARRIVAL: pull everything that changed while away
      if (cfg.connectionString) {
        const r = await syncEngine.sync();
        steps.push(`✓ Caught up — ${r.pulled} changes pulled from the cloud`);
      }
      steps.push('✓ Welcome home. Local AEON is primary again.');
    }
    syncEngine.saveConfig({ mode });
    res.json({ ok: true, mode, steps });
  } catch (e) {
    res.status(500).json({ error: friendly(e.message), steps });
  }
});

// ── AI ASSIST (text + screenshot vision) ──────────────────────────────────────
// "What is an API key?" → plain-English answer.
// Upload a screenshot of the Supabase/Cloudflare/Fly dashboard → the AI looks
// at it and tells the user exactly what to click next.

const ASSIST_SYSTEM = `You are the setup assistant inside AEON's Roam block. The user is NOT technical — they have never used a terminal and don't know what an API is. You help them set up three optional services:
1. Supabase (cloud sync): they need to sign up free at supabase.com, create a project, then find Settings → Database → Connection string (URI), and Settings → API → Project URL + service_role key. These get pasted into the Roam block.
2. Cloudflare Tunnel (remote access): needs nothing — AEON handles it. Just click Start.
3. Railway (cloud hosting): sign up free at railway.app, create a New Project → Empty Project, then Project Settings → Tokens → New Token, paste it into the Roam block.
Rules: plain English, no jargon without explaining it, short numbered steps, never suggest a terminal or SQL — AEON does all of that itself. If they upload a screenshot, look at it carefully and tell them exactly what to click or copy on THAT screen, referencing what you actually see.`;

router.post('/assist', async (req, res) => {
  const { question, image } = req.body; // image = base64 data-URL (optional)
  if (!question && !image) return res.status(400).json({ error: 'Ask a question or upload a screenshot.' });

  try {
    if (image) {
      const answer = await visionAssist(question || 'Look at this screenshot and tell me what to do next.', image);
      return res.json({ answer });
    }
    const { complete } = require('../../services/ai');
    const answer = await complete(question, ASSIST_SYSTEM);
    res.json({ answer });
  } catch (e) { res.status(500).json({ error: friendly(e.message) }); }
});

// Vision: respects AI_PROVIDER from Settings, then falls back through vision-capable providers.
// Order: configured provider first (if vision-capable), then gemini → openai → anthropic.
async function visionAssist(question, dataUrl) {
  const m = dataUrl.match(/^data:(image\/\w+);base64,(.+)$/s);
  if (!m) throw new Error('That does not look like an image — try uploading a PNG or JPG screenshot.');
  const [, mime, b64] = m;

  const provider = (process.env.AI_PROVIDER || '').toLowerCase();
  const configuredModel = (process.env.AI_MODEL || '').trim();

  // ── Anthropic (configured or fallback) ───────────────────────────────────────
  async function tryAnthropic(model) {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const r = await client.messages.create({
      model: model || 'claude-sonnet-5',
      max_tokens: 1024,
      system: ASSIST_SYSTEM,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: mime, data: b64 } },
        { type: 'text', text: question }
      ]}]
    });
    return r.content[0].text;
  }

  // ── OpenAI (configured or fallback) ──────────────────────────────────────────
  async function tryOpenAI(model) {
    const { default: OpenAI } = await import('openai');
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const r = await client.chat.completions.create({
      model: model || 'gpt-4o',
      max_tokens: 1024,
      messages: [
        { role: 'system', content: ASSIST_SYSTEM },
        { role: 'user', content: [{ type: 'text', text: question }, { type: 'image_url', image_url: { url: dataUrl } }] }
      ]
    });
    return r.choices[0].message.content;
  }

  // ── Gemini (configured or fallback) ──────────────────────────────────────────
  async function tryGemini(model) {
    const models = [];
    if (model) models.push(model);
    for (const fm of ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash']) if (!models.includes(fm)) models.push(fm);
    let lastErr = '';
    for (const gm of models) {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${gm}:generateContent?key=${process.env.GEMINI_API_KEY}`,
        {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: ASSIST_SYSTEM }] },
            contents: [{ role: 'user', parts: [{ text: question }, { inline_data: { mime_type: mime, data: b64 } }] }],
            generationConfig: { maxOutputTokens: 1024 }
          })
        }
      );
      if (resp.ok) {
        const data = await resp.json();
        return data.candidates?.[0]?.content?.parts?.[0]?.text || 'I could not read that screenshot — try a clearer one.';
      }
      lastErr = (await resp.text()).slice(0, 200);
      if (!/not found|not supported|NOT_FOUND|deprecated/i.test(lastErr)) break;
    }
    throw new Error(`Vision request failed: ${lastErr}`);
  }

  // Try configured provider first, then fall back through vision-capable ones
  const errors = [];

  if (provider === 'anthropic' && process.env.ANTHROPIC_API_KEY) {
    try { return await tryAnthropic(configuredModel); } catch (e) { errors.push(`anthropic: ${e.message.slice(0,100)}`); }
  }
  if (provider === 'openai' && process.env.OPENAI_API_KEY) {
    try { return await tryOpenAI(configuredModel); } catch (e) { errors.push(`openai: ${e.message.slice(0,100)}`); }
  }
  if (provider === 'gemini' && process.env.GEMINI_API_KEY) {
    try { return await tryGemini(configuredModel); } catch (e) { errors.push(`gemini: ${e.message.slice(0,100)}`); }
  }

  // Fallback chain (skip whichever was already tried above)
  if (provider !== 'gemini' && process.env.GEMINI_API_KEY) {
    try { return await tryGemini(); } catch (e) { errors.push(`gemini-fallback: ${e.message.slice(0,100)}`); }
  }
  if (provider !== 'openai' && process.env.OPENAI_API_KEY) {
    try { return await tryOpenAI(); } catch (e) { errors.push(`openai-fallback: ${e.message.slice(0,100)}`); }
  }
  if (provider !== 'anthropic' && process.env.ANTHROPIC_API_KEY) {
    try { return await tryAnthropic(); } catch (e) { errors.push(`anthropic-fallback: ${e.message.slice(0,100)}`); }
  }

  throw new Error('Screenshot help needs a Gemini, OpenAI, or Anthropic key — your current AI provider (Groq/Ollama/etc.) cannot see images. You can still ask text questions without a screenshot.');
}

// ── ERROR TRANSLATION (plain English for non-technical users) ─────────────────

function friendly(msg) {
  if (/ENOTFOUND|EAI_AGAIN|fetch failed/i.test(msg)) return 'Could not reach the internet. Check your connection and try again — AEON keeps working locally meanwhile.';
  if (/password authentication|SASL|28P01/i.test(msg)) return 'The database password in your connection string is wrong. In Supabase: Settings → Database → Reset database password, then paste the new connection string here.';
  if (/ECONNREFUSED/i.test(msg)) return 'The service refused the connection. Double-check the URL you pasted.';
  if (/timeout/i.test(msg)) return 'The service took too long to respond. It may be waking up — try again in 30 seconds.';
  return msg;
}

module.exports = router;
