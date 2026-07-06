/**
 * AEON 2.1.3 — Activity Block Routes
 *
 * GET /api/activity          → last N log entries (default 100)
 *   Query: ?limit=50&block=files&since=2024-01-01
 *
 * GET /api/activity/stats    → count by block, actions per hour
 *
 * This router is READ ONLY. It never writes to the log.
 * The log is written by security/security.js auditLog middleware.
 */

const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');

const LOG_PATH = path.join(__dirname, '../../data/activity.log');

function readLog() {
  if (!fs.existsSync(LOG_PATH)) return [];
  return fs.readFileSync(LOG_PATH, 'utf8')
    .trim().split('\n').filter(Boolean)
    .map(l => { try { return JSON.parse(l); } catch { return null; } })
    .filter(Boolean);
}

// GET /api/activity
router.get('/', (req, res) => {
  const limit = parseInt(req.query.limit) || 100;
  const blockFilter = req.query.block;
  const since = req.query.since ? new Date(req.query.since) : null;

  let entries = readLog();

  if (blockFilter) entries = entries.filter(e => e.block === blockFilter);
  if (since) entries = entries.filter(e => new Date(e.timestamp) >= since);

  // Newest first, limited
  res.json(entries.reverse().slice(0, limit));
});

// GET /api/activity/stats
router.get('/stats', (req, res) => {
  const entries = readLog();
  const byBlock = {};
  entries.forEach(e => {
    byBlock[e.block] = (byBlock[e.block] || 0) + 1;
  });

  // Actions in last 24h by hour
  const now = Date.now();
  const hourly = new Array(24).fill(0);
  entries.forEach(e => {
    const age = now - new Date(e.timestamp).getTime();
    const hoursAgo = Math.floor(age / 3600000);
    if (hoursAgo < 24) hourly[23 - hoursAgo]++;
  });

  res.json({ total: entries.length, byBlock, hourly });
});

module.exports = router;
