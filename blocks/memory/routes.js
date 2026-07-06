/**
 * AEON 2.1.3 — Memory Block Routes
 *
 * GET    /api/memory           → list memories (newest first)
 *                               ?limit=25&offset=0 → { items, total } page
 *                               (no limit param = full array, backward compatible)
 * GET    /api/memory/search    → ?q=keyword search
 * POST   /api/memory           → create a new memory { title, content, tags[] }
 *                               AUTO-EMBEDS into Second Brain on save
 * PUT    /api/memory/:id       → update a memory (re-embeds automatically)
 * DELETE /api/memory/:id       → delete memory + its embeddings from Second Brain
 * POST   /api/memory/:id/summarize → AI-summarize a memory's content
 *
 * CONNECTION TO SECOND BRAIN:
 *   Every memory is automatically embedded when saved or updated.
 *   This means the local model can search and answer from everything the user
 *   has remembered — preferences, notes, research, conversations.
 *   Embedding runs fire-and-forget so saves are still fast.
 */

const express = require('express');
const router = express.Router();
const memory = require('../../services/memory');
const embeddings = require('../../services/embeddings');
const { complete } = require('../../services/ai');

// Embed a memory in the background (non-blocking)
function embedMemory(m) {
  embeddings.embed({
    id:     m.id,
    text:   `${m.title}\n\n${m.content}`,
    source: 'memory',
    title:  m.title,
    metadata: { tags: m.tags, source: m.source }
  }).catch(e => console.warn(`[MEMORY] Embed failed for "${m.title}":`, e.message));
}

// List — paged when ?limit is given, full array otherwise (older callers)
router.get('/', async (req, res) => {
  try {
    const all = await memory.getAll();
    if (req.query.limit === undefined) return res.json(all);
    const limit  = Math.max(1, parseInt(req.query.limit)  || 25);
    const offset = Math.max(0, parseInt(req.query.offset) || 0);
    res.json({ items: all.slice(offset, offset + limit), total: all.length, offset, limit });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Search
router.get('/search', async (req, res) => {
  try { res.json(await memory.search(req.query.q || '')); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// Create — saves + auto-embeds into Second Brain
router.post('/', async (req, res) => {
  const { title, content, tags, source } = req.body;
  if (!content) return res.status(400).json({ error: 'content is required' });
  try {
    const m = await memory.save({ title, content, tags: tags || [], source: source || 'memory' });
    embedMemory(m); // fire and forget — don't block the response
    res.json({ ...m, _embedding: 'queued' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Update — re-embeds (deletes old chunks, writes new ones)
router.put('/:id', async (req, res) => {
  try {
    const updated = await memory.update(req.params.id, req.body);
    if (!updated) return res.status(404).json({ error: 'Memory not found' });
    // Remove old embedding chunks, write new ones
    embeddings.deleteByDocId(req.params.id)
      .then(() => embedMemory(updated))
      .catch(e => console.warn(`[MEMORY] Re-embed failed for ${req.params.id}:`, e.message));
    res.json({ ...updated, _embedding: 'requeued' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Delete — removes memory + its embedding chunks
router.delete('/:id', async (req, res) => {
  try {
    const ok = await memory.remove(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Memory not found' });
    const chunksRemoved = await embeddings.deleteByDocId(req.params.id);
    res.json({ success: true, embeddingChunksRemoved: chunksRemoved });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// AI summarize
router.post('/:id/summarize', async (req, res) => {
  try {
    const m = await memory.getById(req.params.id);
    if (!m) return res.status(404).json({ error: 'Memory not found' });
    const summary = await complete(
      `Summarize this in 2-3 sentences:\n\n${m.content}`,
      'You are a concise summarizer. Return only the summary, no preamble.'
    );
    res.json({ summary });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
