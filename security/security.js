/**
 * AEON 2.1.3 — Security Middleware (Blood Vessels)
 *
 * This file is the enforcement layer. It runs on every API request.
 * It reads rules.json to decide if a block is allowed to perform an action.
 *
 * HOW IT WORKS:
 *   1. Every API route is prefixed with /api/:block/*
 *   2. This middleware extracts the block name from the URL
 *   3. It loads the rules for that block from rules.json
 *   4. It checks if the requested action is permitted
 *   5. If not — 403. If yes — passes to the route handler.
 *
 * TO EXTEND:
 *   - Add new permission types to rules.json
 *   - Add new checks below following the same pattern
 *   - Do NOT hardcode permissions in route files — always use rules.json
 */

const fs = require('fs');
const path = require('path');

const RULES_PATH = path.join(__dirname, '../rules/rules.json');
const ACTIVITY_LOG = path.join(__dirname, '../data/activity.log');

// Load rules — re-read on each call so changes to rules.json take effect without restart
function getRules() {
  try {
    return JSON.parse(fs.readFileSync(RULES_PATH, 'utf8'));
  } catch (e) {
    console.error('[SECURITY] Failed to load rules.json:', e.message);
    return { blocks: {}, globalRules: {} };
  }
}

// Log rotation — the activity log is append-only, so without a cap it grows
// forever and slows every Activity page load. Keep the newest MAX_LOG_ENTRIES;
// check only every ROTATE_CHECK_EVERY writes so appends stay cheap.
const MAX_LOG_ENTRIES    = 5000;
const ROTATE_CHECK_EVERY = 200;
let _writesSinceCheck = ROTATE_CHECK_EVERY; // check on first write after boot

function rotateLogIfNeeded() {
  if (++_writesSinceCheck < ROTATE_CHECK_EVERY) return;
  _writesSinceCheck = 0;
  try {
    const lines = fs.readFileSync(ACTIVITY_LOG, 'utf8').trim().split('\n');
    if (lines.length <= MAX_LOG_ENTRIES) return;
    fs.writeFileSync(ACTIVITY_LOG, lines.slice(-MAX_LOG_ENTRIES).join('\n') + '\n');
    console.log(`[SECURITY] Activity log rotated: ${lines.length} → ${MAX_LOG_ENTRIES} entries`);
  } catch {}
}

// Write an entry to the activity log
function logActivity(blockName, action, detail = '', req = null) {
  const entry = {
    timestamp: new Date().toISOString(),
    block: blockName,
    action,
    detail,
    ip: req?.ip || 'unknown'
  };
  try {
    fs.appendFileSync(ACTIVITY_LOG, JSON.stringify(entry) + '\n');
    rotateLogIfNeeded();
  } catch (e) {
    // If data/ dir doesn't exist yet — silently skip, server.js creates it on boot
  }
}

// ── MIDDLEWARE ────────────────────────────────────────────────────────────────

// Checks that setup has been completed before allowing most block access
function requireSetup(settingsPath) {
  return (req, res, next) => {
    // Always allow settings block through — that's how setup happens
    if (req.path.startsWith('/api/settings') || req.path.startsWith('/api/health')) {
      return next();
    }
    try {
      const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
      if (!settings._initialized) {
        return res.status(403).json({
          error: 'AEON is not configured yet.',
          message: 'Complete setup in the Settings block first.',
          redirect: '/blocks/settings'
        });
      }
    } catch (e) {
      // If settings.json missing, block everything except settings
      return res.status(503).json({ error: 'Settings file not found. Cannot proceed.' });
    }
    next();
  };
}

// Validates that a block has permission for the action being attempted
function checkPermission(permissionType) {
  return (req, res, next) => {
    const blockName = req.params.block || req.blockName;
    if (!blockName) return next(); // Non-block routes pass through

    const rules = getRules();
    const blockRules = rules.blocks[blockName];

    if (!blockRules) {
      logActivity(blockName, 'BLOCKED', `No rules defined for block: ${blockName}`, req);
      return res.status(403).json({ error: `Block "${blockName}" has no defined rules. Add it to rules/rules.json.` });
    }

    // Check the specific permission type
    if (permissionType === 'ai' && !blockRules.canCallAI) {
      logActivity(blockName, 'BLOCKED_AI', 'Block tried to call AI without permission', req);
      return res.status(403).json({ error: `Block "${blockName}" does not have AI access.` });
    }

    if (permissionType === 'upload' && !blockRules.canUploadFiles) {
      logActivity(blockName, 'BLOCKED_UPLOAD', 'Block tried to upload without permission', req);
      return res.status(403).json({ error: `Block "${blockName}" does not have file upload access.` });
    }

    if (permissionType === 'memory' && !blockRules.canWriteMemory) {
      logActivity(blockName, 'BLOCKED_MEMORY', 'Block tried to write memory without permission', req);
      return res.status(403).json({ error: `Block "${blockName}" does not have memory write access.` });
    }

    next();
  };
}

// Logs every API action to activity.log
function auditLog(req, res, next) {
  const blockName = req.path.split('/')[2] || 'system';
  const action = `${req.method} ${req.path}`;
  logActivity(blockName, action, '', req);
  next();
}

// Rate limiter — simple in-memory, per IP
const requestCounts = {};
function rateLimit(req, res, next) {
  const rules = getRules();
  const limit = rules.globalRules?.rateLimitPerMinute || 60;
  const ip = req.ip;
  const now = Date.now();

  if (!requestCounts[ip]) requestCounts[ip] = [];
  requestCounts[ip] = requestCounts[ip].filter(t => now - t < 60000);
  requestCounts[ip].push(now);

  if (requestCounts[ip].length > limit) {
    return res.status(429).json({ error: 'Rate limit exceeded. Slow down.' });
  }
  next();
}

// ── AUTH GATE ─────────────────────────────────────────────────────────────────
// Opt-in login wall. Enabled by setting a password in Settings → Security.
// State lives in settings.json: auth.enabled + auth.passwordHash + auth.salt.
// If auth.enabled is false or no hash exists → everything passes through.
//
// EXEMPT (always allowed through even when locked):
//   /public/*                  — CSS, JS, shared assets
//   /api/health                — server probe
//   /api/settings/auth-status  — needed to decide whether to show login form
//   /api/settings/login        — the login endpoint itself
//   /api/settings/setup        — first-run owner setup
//   /blocks/settings           — Settings page always accessible (hosts the login form)

const crypto = require('crypto');

function getAuthConfig(settingsPath) {
  try {
    const s = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    return s.auth || { enabled: false };
  } catch { return { enabled: false }; }
}

const AUTH_EXEMPT = [
  '/api/health',
  '/api/settings/auth-status',
  '/api/settings/login',
  '/api/settings/setup',
];

function requireAuth(settingsPath) {
  return (req, res, next) => {
    const cfg = getAuthConfig(settingsPath);
    // Auth disabled or no password set → open access
    if (!cfg.enabled || !cfg.passwordHash) return next();
    // Already logged in
    if (req.session?.authenticated) return next();
    // Exempt paths
    const p = req.path;
    if (AUTH_EXEMPT.some(e => p === e || p.startsWith(e + '/'))) return next();
    if (p.startsWith('/public/')) return next();
    // Settings page always served — it hosts the login form
    if (p === '/blocks/settings') return next();

    // HTML request → redirect to settings login form
    const wantsHtml = (req.headers.accept || '').includes('text/html');
    if (wantsHtml) return res.redirect('/blocks/settings?locked=1');

    // API request → 401
    return res.status(401).json({ error: 'Not authenticated. Please log in via Settings.', locked: true });
  };
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = await new Promise((resolve, reject) =>
    crypto.scrypt(password, salt, 64, (err, key) => err ? reject(err) : resolve(key.toString('hex')))
  );
  return { hash, salt };
}

async function verifyPassword(password, hash, salt) {
  return new Promise((resolve, reject) =>
    crypto.scrypt(password, salt, 64, (err, key) =>
      err ? reject(err) : resolve(key.toString('hex') === hash)
    )
  );
}

module.exports = { requireSetup, requireAuth, hashPassword, verifyPassword, checkPermission, auditLog, rateLimit, logActivity };
