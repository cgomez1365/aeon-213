/**
 * BLOCK TEMPLATE — routes.js
 *
 * This is a complete, working API demonstrating every pattern a block needs:
 *   READ    GET    /api/my-block/items          list (paged)
 *   READ    GET    /api/my-block/items/:id      one record
 *   WRITE   POST   /api/my-block/items          create
 *   WRITE   PUT    /api/my-block/items/:id      update
 *   DELETE  DELETE /api/my-block/items/:id      delete
 *   AI      POST   /api/my-block/items/:id/ai   run AI on a record
 *   CROSS   POST   /api/my-block/items/:id/to-memory   push to another block's domain
 *
 * The folder name decides your URL: folder "habits" → /api/habits/*.
 * Rename nothing in here — it all keys off __dirname automatically.
 */

const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

// ── SERVICES: AEON's shared muscle. Use these, never raw providers. ──────────
const { complete } = require('../../services/ai');   // AI with the user's configured provider + all fallbacks
const memory = require('../../services/memory');     // the user's permanent knowledge store
// const embeddings = require('../../services/embeddings'); // uncomment to make your data semantically searchable
// const search = require('../../services/search');         // uncomment for web search

// ── STORAGE: one folder you own, one JSON file per record ────────────────────
// Keying the folder off the block folder name means renaming your block
// automatically renames its data home. data/ is gitignored AND cloud-synced
// by Roam — you inherit backup + multi-device for free by writing here.
const BLOCK_NAME = path.basename(__dirname);
const STORE = path.join(__dirname, '../../data', BLOCK_NAME);
function ensureStore() { if (!fs.existsSync(STORE)) fs.mkdirSync(STORE, { recursive: true }); }

function readAll() {
  ensureStore();
  return fs.readdirSync(STORE)
    .filter(f => f.endsWith('.json'))
    .map(f => { try { return JSON.parse(fs.readFileSync(path.join(STORE, f), 'utf8')); } catch { return null; } })
    .filter(Boolean)
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)); // newest first
}

function readOne(id) {
  const p = path.join(STORE, `${id}.json`);
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function writeOne(item) {
  ensureStore();
  fs.writeFileSync(path.join(STORE, `${item.id}.json`), JSON.stringify(item, null, 2));
  return item;
}

// ── READ: list, with pagination built in from day one ───────────────────────
// ?limit=25&offset=0 → { items, total }. No limit → full array (for other
// blocks that call you). ALWAYS build pagination in — lists always grow.
router.get('/items', (req, res) => {
  try {
    const all = readAll();
    if (req.query.limit === undefined) return res.json(all);
    const limit = Math.max(1, parseInt(req.query.limit) || 25);
    const offset = Math.max(0, parseInt(req.query.offset) || 0);
    res.json({ items: all.slice(offset, offset + limit), total: all.length, offset, limit });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── READ: one ────────────────────────────────────────────────────────────────
router.get('/items/:id', (req, res) => {
  try {
    const item = readOne(req.params.id);
    if (!item) return res.status(404).json({ error: 'Not found' });
    res.json(item);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── WRITE: create ────────────────────────────────────────────────────────────
// Validate input, generate the id server-side, timestamp everything.
// updatedAt is REQUIRED on every record — cloud sync uses it to resolve conflicts.
router.post('/items', (req, res) => {
  try {
    const { title, content } = req.body;
    if (!content) return res.status(400).json({ error: 'content is required' });
    const now = new Date().toISOString();
    const item = writeOne({
      id: uuidv4(),
      title: (title || 'Untitled').slice(0, 200),
      content,
      createdAt: now,
      updatedAt: now
    });
    res.json(item);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── WRITE: update ────────────────────────────────────────────────────────────
router.put('/items/:id', (req, res) => {
  try {
    const item = readOne(req.params.id);
    if (!item) return res.status(404).json({ error: 'Not found' });
    const updated = writeOne({
      ...item,
      ...['title', 'content'].reduce((p, k) => (req.body[k] !== undefined ? { ...p, [k]: req.body[k] } : p), {}),
      id: item.id,                        // never let the body overwrite identity
      updatedAt: new Date().toISOString()
    });
    res.json(updated);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── DELETE ───────────────────────────────────────────────────────────────────
// If you also embedded this record (see /to-memory below), clean that up too:
// embeddings.deleteByDocId(id) — never leave orphaned search results.
router.delete('/items/:id', (req, res) => {
  try {
    const p = path.join(STORE, `${req.params.id}.json`);
    if (!fs.existsSync(p)) return res.status(404).json({ error: 'Not found' });
    fs.unlinkSync(p);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── AI: run the user's configured model on a record ─────────────────────────
// complete(prompt, systemPrompt) — works identically on OpenAI, Gemini, Groq,
// Ollama, whatever the user picked in Settings. That's the whole point.
router.post('/items/:id/ai', async (req, res) => {
  try {
    const item = readOne(req.params.id);
    if (!item) return res.status(404).json({ error: 'Not found' });
    const result = await complete(
      `${req.body.instruction || 'Summarize this in 2-3 sentences'}:\n\n${item.content}`,
      'You are a helpful assistant inside a productivity app. Return only the result, no preamble.'
    );
    res.json({ result });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── CROSS-BLOCK: push into the user's permanent knowledge ────────────────────
// The memory service is the front door to Memory + Second Brain. Saving here
// makes your block's output searchable and permanent. source: BLOCK_NAME lets
// users see where a memory came from.
router.post('/items/:id/to-memory', async (req, res) => {
  try {
    const item = readOne(req.params.id);
    if (!item) return res.status(404).json({ error: 'Not found' });
    const m = await memory.save({
      title: item.title,
      content: item.content,
      source: BLOCK_NAME,
      tags: [BLOCK_NAME]
    });
    res.json({ success: true, memoryId: m.id });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
