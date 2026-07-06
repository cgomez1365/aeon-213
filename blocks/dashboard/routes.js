/**
 * AEON 2.1.3 — Dashboard Block Routes
 *
 * GET /api/dashboard/status  → system health snapshot
 *   Returns: { owner, version, initialized, memoryCount, fileCount, embeddingCount, recentActivity[] }
 *
 * Dashboard is READ ONLY. This router never writes to disk.
 */

const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();

const SETTINGS_PATH = path.join(__dirname, '../../settings/settings.json');
const DATA_DIR = path.join(__dirname, '../../data');

router.get('/status', (req, res) => {
  try {
    const settings = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));

    // Count memories
    const memDir = path.join(DATA_DIR, 'memory');
    const memoryCount = fs.existsSync(memDir)
      ? fs.readdirSync(memDir).filter(f => f.endsWith('.json')).length
      : 0;

    // Count files
    const filesDir = path.join(DATA_DIR, 'files');
    const fileCount = fs.existsSync(filesDir)
      ? fs.readdirSync(filesDir).filter(f => f.endsWith('.meta.json')).length
      : 0;

    // Count embeddings
    const embedDir = path.join(DATA_DIR, 'embeddings');
    const embeddingCount = fs.existsSync(embedDir)
      ? fs.readdirSync(embedDir).filter(f => f.endsWith('.json')).length
      : 0;

    // Last 10 activity entries
    const logPath = path.join(DATA_DIR, 'activity.log');
    let recentActivity = [];
    if (fs.existsSync(logPath)) {
      const lines = fs.readFileSync(logPath, 'utf8').trim().split('\n').filter(Boolean);
      recentActivity = lines.slice(-10).reverse().map(l => {
        try { return JSON.parse(l); } catch { return null; }
      }).filter(Boolean);
    }

    // Ask the AI service what's active — same defaults every block uses, no hardcoding
    const ai = require('../../services/ai').currentProvider();

    res.json({
      owner: settings.owner?.name || 'Unknown',
      version: settings._version || '2.1.3',
      initialized: settings._initialized,
      aiProvider: ai.provider,
      aiModel: ai.model,
      memoryCount,
      fileCount,
      embeddingCount,
      recentActivity,
      blocks: settings.blocks || {}
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
