/**
 * AEON 2.1.3 — Second Brain Block Routes
 *
 * POST /api/second-brain/ask        → semantic search + AI answer
 * GET  /api/second-brain/search     → raw semantic search (no AI)
 * GET  /api/second-brain/stats      → chunk counts by source + provider info
 * POST /api/second-brain/reindex    → re-embed all files + memories from scratch
 *
 * HOW IT WORKS:
 *   1. Files block embeds documents on upload
 *   2. Memory block embeds memories on save/update
 *   3. Deep Research embeds reports after generation
 *   4. On Ask: question → embed → cosine similarity → top chunks → AI answer
 *
 * LOCAL MODEL LEARNING:
 *   Every memory saved flows into the embedding index.
 *   When using Ollama (local), the full pipeline runs on-device — no data leaves
 *   the machine. Set EMBED_PROVIDER=ollama to enable fully local learning.
 */

const express = require('express');
const router = express.Router();
const embeddings = require('../../services/embeddings');
const memory = require('../../services/memory');
const storage = require('../../services/storage');
const { chat } = require('../../services/ai');
const indexer = require('../../services/indexer');
const fs = require('fs');
const path = require('path');

// POST /api/second-brain/ask
// Body: { question, mode?, focusDocId?, topN? }
//   mode = 'answer'   → AI synthesizes answer from sources (default)
//   mode = 'passages' → returns raw chunks only, no AI call
//   mode = 'draft'    → AI uses sources as reference to write/create something new
router.post('/ask', async (req, res) => {
  const { question, topN = 6, focusDocId, mode = 'answer' } = req.body;
  if (!question) return res.status(400).json({ error: 'question is required' });

  try {
    let chunks = await embeddings.search(question, focusDocId ? topN * 3 : topN);

    if (focusDocId) {
      const focused = chunks.filter(c => c.docId === focusDocId);
      chunks = focused.length > 0 ? focused.slice(0, topN) : chunks.slice(0, topN);
    }

    if (chunks.length === 0) {
      return res.json({
        answer: 'Nothing indexed yet. Upload files in Files, save memories in Memory, or run a Deep Research — they all flow in automatically.',
        sources: [],
        question,
        mode
      });
    }

    // Passages mode — skip AI entirely, return raw chunks
    if (mode === 'passages') {
      return res.json({
        answer: null,
        sources: chunks.map(c => ({
          title:      c.title,
          source:     c.source,
          score:      c.score.toFixed(3),
          text:       c.text,           // full chunk text, not truncated
          docId:      c.docId,
          chunkIndex: c.chunkIndex
        })),
        question,
        mode
      });
    }

    // Answer + Draft modes — call AI with different system prompts
    const context = chunks.map((c, i) =>
      `[Source ${i + 1}: ${c.title} (${c.source})]\n${c.text}`
    ).join('\n\n---\n\n');

    const systemPrompt = mode === 'draft'
      ? `You are AEON, an AI writing assistant. The user wants you to write or draft something using the provided source material as your reference and foundation. Build on what the sources say — expand, structure, and improve. You may go beyond the exact wording of sources but must stay grounded in their content. Cite which sources informed each section where relevant.`
      : `You are AEON, an AI assistant with access to the user's personal knowledge base. Answer using ONLY the provided context. Cite sources by number like [1] or [2]. If the context doesn't contain the answer, say so clearly — do not guess.`;

    const messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: `Source material from knowledge base:\n\n${context}\n\n---\n\n${mode === 'draft' ? 'Request' : 'Question'}: ${question}` }
    ];

    const answer = await chat(messages);

    res.json({
      answer,
      sources: chunks.map(c => ({
        title:      c.title,
        source:     c.source,
        score:      c.score.toFixed(3),
        text:       c.text.slice(0, 200) + (c.text.length > 200 ? '…' : ''),
        docId:      c.docId,
        chunkIndex: c.chunkIndex
      })),
      question,
      mode
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Raw semantic search (no AI synthesis)
router.get('/search', async (req, res) => {
  const q = req.query.q;
  const n = parseInt(req.query.n) || 5;
  if (!q) return res.status(400).json({ error: 'q param required' });
  try {
    const results = await embeddings.search(q, n);
    res.json(results);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Stats — chunk counts, provider, what's indexed
router.get('/stats', async (req, res) => {
  try {
    const stats    = await embeddings.count();
    const provider = await embeddings.resolveProvider();
    res.json({
      total:    stats.total,
      bySource: stats.bySource,
      embedProvider: provider,
      ready: stats.total > 0
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── INCREMENTAL RE-INDEX ──────────────────────────────────────────────────────
// POST /api/second-brain/reindex          → incremental: only embeds new/changed
//                                            docs, removes chunks for deleted docs.
//                                            Saves API calls — unchanged docs skipped.
// POST /api/second-brain/reindex?full=1   → full: wipes everything, re-embeds all.
//                                            Use after switching embed providers.
//
// HOW CHANGE DETECTION WORKS:
//   Each chunk stores a contentHash (sha1 of title + text). On sync we compare
//   the current hash of every memory/file against what's indexed:
//     new docId          → embed
//     hash differs       → re-embed (content edited OR file renamed — title is hashed)
//     docId gone         → delete its chunks (file/memory was deleted)
//     hash matches       → skip (zero API calls)
router.post('/reindex', async (req, res) => {
  const full = req.query.full === '1' || req.query.full === 'true' || req.body?.full;
  try {
    const result = await indexer.syncIndex({ full });
    res.json({ success: true, indexed: result });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── CONVERSATIONS (sessions) ──────────────────────────────────────────────────
// Like ChatGPT/Claude "conversations": every Q&A session gets a stable sessionId.
// Sessions auto-save as you go (upsert — same id updates in place, never duplicates).
// They are NOT searchable in Second Brain until the user commits one to Memory.
// Committing again UPDATES the same memory (session stores its memoryId).
//
// GET    /api/second-brain/sessions            → list (newest first, no full history)
// GET    /api/second-brain/sessions/:id        → full session (to resume)
// POST   /api/second-brain/sessions            → upsert { id, title?, history }
// POST   /api/second-brain/sessions/:id/commit → save/update to Memory + embed
// DELETE /api/second-brain/sessions/:id        → delete session (+ its embeddings)

const CONV_DIR = path.join(__dirname, '../../data/conversations');
function ensureConvDir() { if (!fs.existsSync(CONV_DIR)) fs.mkdirSync(CONV_DIR, { recursive: true }); }
function convPath(id) { return path.join(CONV_DIR, `${id.replace(/[^a-zA-Z0-9-_]/g, '')}.json`); }
function readSession(id) {
  const p = convPath(id);
  if (!fs.existsSync(p)) return null;
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}

router.get('/sessions', (req, res) => {
  ensureConvDir();
  const sessions = fs.readdirSync(CONV_DIR).filter(f => f.endsWith('.json')).map(f => {
    try {
      const s = JSON.parse(fs.readFileSync(path.join(CONV_DIR, f), 'utf8'));
      return { id: s.id, title: s.title, turns: s.history?.length || 0, committed: !!s.memoryId, updatedAt: s.updatedAt };
    } catch { return null; }
  }).filter(Boolean).sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  res.json(sessions);
});

router.get('/sessions/:id', (req, res) => {
  const s = readSession(req.params.id);
  if (!s) return res.status(404).json({ error: 'Session not found' });
  res.json(s);
});

// Upsert — same id always updates the same file, never creates duplicates
router.post('/sessions', (req, res) => {
  const { id, title, history } = req.body;
  if (!id || !Array.isArray(history)) return res.status(400).json({ error: 'id and history[] are required' });

  ensureConvDir();
  const existing = readSession(id);
  const now = new Date().toISOString();
  const session = {
    id,
    title: title || existing?.title || (history[0]?.q || 'Conversation').slice(0, 80),
    history,
    memoryId:  existing?.memoryId || null,
    createdAt: existing?.createdAt || now,
    updatedAt: now
  };
  fs.writeFileSync(convPath(id), JSON.stringify(session, null, 2));
  res.json({ success: true, id: session.id, committed: !!session.memoryId });
});

// Commit to Memory — first commit creates a memory, later commits UPDATE it
// (session remembers its memoryId, so the same chat never saves twice).
router.post('/sessions/:id/commit', async (req, res) => {
  const s = readSession(req.params.id);
  if (!s) return res.status(404).json({ error: 'Session not found' });

  try {
    const transcript = s.history.map((t, i) =>
      `Q${i + 1}: ${t.q}\n\nA${i + 1}: ${t.a || '(passages only)'}`
    ).join('\n\n---\n\n');
    const content = `Conversation: ${s.title}\n\n${transcript}`;

    let mem;
    if (s.memoryId && await memory.getById(s.memoryId)) {
      mem = await memory.update(s.memoryId, { title: `Chat: ${s.title}`, content });
    } else {
      mem = await memory.save({ title: `Chat: ${s.title}`, content, source: 'second-brain', tags: ['conversation'] });
      s.memoryId = mem.id;
    }

    // Re-embed (embed() clears old chunks for this docId first — sequential update)
    await embeddings.embed({
      id: mem.id,
      text: `${mem.title}\n\n${mem.content}`,
      source: 'memory',
      title: mem.title,
      metadata: { sessionId: s.id, tags: mem.tags }
    });

    s.updatedAt = new Date().toISOString();
    fs.writeFileSync(convPath(s.id), JSON.stringify(s, null, 2));
    res.json({ success: true, memoryId: mem.id, updated: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.delete('/sessions/:id', async (req, res) => {
  const s = readSession(req.params.id);
  if (!s) return res.status(404).json({ error: 'Session not found' });
  // Note: committed memory stays (user chose to keep it) — only the session file goes
  fs.unlinkSync(convPath(req.params.id));
  res.json({ success: true });
});

module.exports = router;
