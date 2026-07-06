/**
 * AEON 2.1.3 — Embeddings Service (Muscle: Powers Second Brain semantic search)
 *
 * Converts text into vector embeddings, stores them, and searches by similarity.
 * Used by: Files block (on upload), Memory block (on save/update), Second Brain (on query).
 *
 * ── EMBED PROVIDERS ───────────────────────────────────────────────────────────
 *
 *   EMBED_PROVIDER=openai    → OpenAI text-embedding-ada-002 (1536 dims)
 *                              Requires: OPENAI_API_KEY
 *
 *   EMBED_PROVIDER=gemini    → Google Gemini text-embedding-004 (768 dims)
 *                              Requires: GEMINI_API_KEY
 *                              Best if you're already using Gemini as AI provider.
 *
 *   EMBED_PROVIDER=ollama    → Local Ollama embeddings (no API key needed)
 *                              Run: ollama pull nomic-embed-text
 *                              Set: EMBED_MODEL=nomic-embed-text
 *
 * ── AUTO-FALLBACK ─────────────────────────────────────────────────────────────
 *   If EMBED_PROVIDER=openai but OPENAI_API_KEY is missing:
 *     → tries Gemini if GEMINI_API_KEY is set
 *     → tries Ollama if reachable
 *     → logs a warning and uses dummy vectors (search won't work correctly)
 *
 * ── DIMENSION NOTE ────────────────────────────────────────────────────────────
 *   OpenAI = 1536 dims, Gemini = 768 dims, Ollama varies.
 *   Switching providers after indexing content requires re-indexing.
 *   Each chunk stores its dimension — mismatched chunks are skipped on search.
 *
 * ── USAGE ─────────────────────────────────────────────────────────────────────
 *   const embeddings = require('./services/embeddings');
 *   await embeddings.embed({ id, text, source, title, metadata? });
 *   const results = await embeddings.search('what is machine learning', 5);
 */

require('dotenv').config();
const fs     = require('fs');
const path   = require('path');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');

const EMBED_DIR = path.join(__dirname, '../data/embeddings');

function ensureDir() {
  if (!fs.existsSync(EMBED_DIR)) fs.mkdirSync(EMBED_DIR, { recursive: true });
}

// ── PROVIDER RESOLUTION ───────────────────────────────────────────────────────

function getConfiguredProvider() {
  return (process.env.EMBED_PROVIDER || 'openai').toLowerCase().trim();
}

/**
 * Resolve which embedding provider to actually use, with auto-fallback.
 * Returns: 'openai' | 'gemini' | 'ollama' | 'dummy'
 */
async function resolveProvider() {
  const configured = getConfiguredProvider();

  if (configured === 'ollama') return 'ollama';
  if (configured === 'gemini') {
    if (process.env.GEMINI_API_KEY) return 'gemini';
    console.warn('[EMBEDDINGS] EMBED_PROVIDER=gemini but GEMINI_API_KEY not set — falling back.');
  }
  if (configured === 'openai' || configured === 'gemini') {
    if (process.env.OPENAI_API_KEY) return 'openai';
    // Auto-fallback: try Gemini
    if (process.env.GEMINI_API_KEY) {
      if (configured === 'openai') {
        console.warn('[EMBEDDINGS] No OPENAI_API_KEY — auto-falling back to Gemini embeddings (GEMINI_API_KEY found).');
      }
      return 'gemini';
    }
    // Auto-fallback: try Ollama
    try {
      const base = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
      const r = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(2000) });
      if (r.ok) {
        console.warn('[EMBEDDINGS] No API key found — auto-falling back to Ollama embeddings.');
        return 'ollama';
      }
    } catch {}
    return 'dummy';
  }
  return 'dummy';
}

// ── EMBEDDING IMPLEMENTATIONS ─────────────────────────────────────────────────

async function getEmbeddingOpenAI(text, model = 'text-embedding-ada-002') {
  const { default: OpenAI } = await import('openai');
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const res = await client.embeddings.create({ model, input: text.slice(0, 8000) });
  return res.data[0].embedding; // 1536 dims
}

async function getEmbeddingGemini(text, model = 'text-embedding-004') {
  const key = process.env.GEMINI_API_KEY;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent?key=${key}`;
  const res   = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: { parts: [{ text: text.slice(0, 8000) }] } })
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Gemini embedding error: ${err}`);
  }
  const data = await res.json();
  return data.embedding.values; // 768 dims
}

// Once the GPU crashes, stay on CPU for the session — each GPU attempt kills
// llama-server and pops a Windows crash dialog.
let _ollamaCpuOnly = false;

async function getEmbeddingOllama(text, model = 'nomic-embed-text') {
  const baseUrl = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';

  const call = async (m, forceCpu = false) => {
    const res = await fetch(`${baseUrl}/api/embeddings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: m,
        prompt: text.slice(0, 8000),
        // num_gpu: 0 = run fully on CPU — used when the GPU driver crashes
        ...(forceCpu ? { options: { num_gpu: 0 } } : {})
      }),
      signal: AbortSignal.timeout(forceCpu ? 60000 : 15000)
    });
    if (!res.ok) {
      const err = await res.text();
      const e = new Error(`Ollama embedding error: ${err}`);
      e.notFound = err.includes('not found');
      e.gpuCrash = /CUDA|0xc0000409|terminated|PTX/i.test(err);
      throw e;
    }
    return (await res.json()).embedding;
  };

  try {
    return await call(model, _ollamaCpuOnly);
  } catch (e) {
    // GPU driver crash — CPU mode for the rest of the session (slower, longer timeout)
    if (e.gpuCrash) {
      _ollamaCpuOnly = true;
      require('./ai').persistOllamaForceCpu(); // next launch starts Ollama CPU-only
      console.warn(`[EMBEDDINGS] Ollama GPU crashed (${model}) — CPU mode for this session. Update your NVIDIA driver to fix GPU mode.`);
      return await call(model, true);
    }
    if (!e.notFound) throw e;
    // Requested model not installed — use any installed embedding model instead
    const r = await fetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(3000) });
    if (!r.ok) throw e;
    const installed = ((await r.json()).models || []).map(m => m.name);
    const fallback  = installed.find(n =>
      n.includes('embed') || n.includes('nomic') || n.includes('minilm') || n.includes('mxbai')
    );
    if (!fallback) throw new Error(`Ollama has no embedding model installed. Run: ollama pull nomic-embed-text`);
    console.warn(`[EMBEDDINGS] Ollama model "${model}" not installed — using "${fallback}" instead.`);
    return await call(fallback, _ollamaCpuOnly);
  }
}

// Provider defaults — used when falling back to a provider the user did NOT
// configure. EMBED_MODEL from Settings only applies to the configured provider
// (e.g. "nomic-embed-text" must never be sent to Gemini's API).
const DEFAULT_MODELS = {
  openai: 'text-embedding-ada-002',
  gemini: 'text-embedding-004',
  ollama: 'nomic-embed-text'
};

async function getEmbedding(text) {
  const configured = getConfiguredProvider();
  const resolved   = await resolveProvider();

  // Full fallback chain: whatever Settings says first, then every other
  // provider that has credentials / could be running. No hardcoded favorites.
  const chain = [];
  const add = p => { if (p !== 'dummy' && !chain.includes(p)) chain.push(p); };
  add(resolved);
  if (process.env.GEMINI_API_KEY) add('gemini');
  if (process.env.OPENAI_API_KEY) add('openai');
  add('ollama'); // last resort — local, free; fails fast if not running

  for (const p of chain) {
    // Settings' EMBED_MODEL belongs to the configured provider only;
    // fallbacks use their own default model. If the configured model name is
    // bad (typo, deprecated), retry the SAME provider with its default before
    // giving up on it.
    const models = [];
    if (p === configured && process.env.EMBED_MODEL) models.push(process.env.EMBED_MODEL);
    if (DEFAULT_MODELS[p] && !models.includes(DEFAULT_MODELS[p])) models.push(DEFAULT_MODELS[p]);

    for (const model of models) {
      try {
        switch (p) {
          case 'openai': return { vector: await getEmbeddingOpenAI(text, model), provider: 'openai' };
          case 'gemini': return { vector: await getEmbeddingGemini(text, model), provider: 'gemini' };
          case 'ollama': return { vector: await getEmbeddingOllama(text, model), provider: 'ollama' };
        }
      } catch (e) {
        console.warn(`[EMBEDDINGS] Provider "${p}" (${model}) failed: ${e.message.slice(0, 120)} — trying next`);
      }
    }
  }

  console.warn('[EMBEDDINGS] All providers failed — Second Brain cannot embed. Check Settings → Embeddings.');
  return { vector: new Array(768).fill(0).map(() => Math.random() - 0.5), provider: 'dummy' };
}

// ── TEXT CHUNKING ─────────────────────────────────────────────────────────────

function chunkText(text, chunkSize = 500, overlap = 50) {
  const chunks = [];
  let i = 0;
  while (i < text.length) {
    chunks.push(text.slice(i, i + chunkSize));
    i += chunkSize - overlap;
  }
  return chunks;
}

// ── COSINE SIMILARITY ─────────────────────────────────────────────────────────

function cosineSimilarity(a, b) {
  if (a.length !== b.length) return 0; // dimension mismatch — skip
  let dot = 0, magA = 0, magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot  += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom === 0 ? 0 : dot / denom;
}

// ── PUBLIC API ────────────────────────────────────────────────────────────────

/**
 * Embed a document — chunks it, embeds each chunk, stores to disk.
 * @param {Object} doc - { id, text, source, title, metadata? }
 * @returns {string[]} chunk IDs written
 */
function hashText(text) {
  return crypto.createHash('sha1').update(text || '').digest('hex');
}

async function embed(doc) {
  ensureDir();
  // Upsert: clear any existing chunks for this doc first (prevents stale leftovers
  // when a doc shrinks and produces fewer chunks than before)
  await deleteByDocId(doc.id);

  const chunks = chunkText(doc.text);
  const contentHash = hashText(`${doc.title || ''}\n${doc.text}`);
  const results = [];

  for (let i = 0; i < chunks.length; i++) {
    const chunkId = `${doc.id}-chunk-${i}`;
    // provider = who ACTUALLY produced this vector (after any fallback), not who was configured
    const { vector, provider } = await getEmbedding(chunks[i]);
    if (provider === 'dummy') throw new Error('No embedding provider available — check API keys or Ollama. Nothing was indexed for this document.');
    const entry   = {
      id:         chunkId,
      docId:      doc.id,
      chunkIndex: i,
      text:       chunks[i],
      source:     doc.source   || 'unknown',
      title:      doc.title    || 'Untitled',
      metadata:   doc.metadata || {},
      contentHash,
      embedProvider: provider,
      dims:       vector.length,
      vector,
      embeddedAt: new Date().toISOString()
    };
    fs.writeFileSync(path.join(EMBED_DIR, `${chunkId}.json`), JSON.stringify(entry));
    results.push(chunkId);
  }

  return results;
}

/**
 * Semantic search across all embedded content.
 * @param {string} query
 * @param {number} topN
 * @returns {Array} Ranked results with similarity scores
 */
async function search(query, topN = 5) {
  ensureDir();
  const { vector: queryVector } = await getEmbedding(query);
  const queryDims = queryVector.length;

  const files = fs.readdirSync(EMBED_DIR).filter(f => f.endsWith('.json'));
  if (files.length === 0) return [];

  const scored = files.map(f => {
    try {
      const entry = JSON.parse(fs.readFileSync(path.join(EMBED_DIR, f), 'utf8'));
      if (entry.dims && entry.dims !== queryDims) return null; // skip mismatched provider chunks
      const score = cosineSimilarity(queryVector, entry.vector);
      return { ...entry, score };
    } catch { return null; }
  }).filter(Boolean);

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, topN)
    .map(({ vector, ...rest }) => rest);
}

/**
 * Delete all chunks for a given document ID.
 * @param {string} docId
 * @returns {number} chunks deleted
 */
async function deleteByDocId(docId) {
  ensureDir();
  const files = fs.readdirSync(EMBED_DIR).filter(f => f.startsWith(docId + '-chunk-'));
  files.forEach(f => fs.unlinkSync(path.join(EMBED_DIR, f)));
  return files.length;
}

/**
 * Count total embedded chunks, optionally by source.
 * @returns {{ total: number, bySource: object, provider: string }}
 */
async function count() {
  ensureDir();
  const files = fs.readdirSync(EMBED_DIR).filter(f => f.endsWith('.json'));
  const bySource = {};
  let provider = '';
  files.forEach(f => {
    try {
      const e = JSON.parse(fs.readFileSync(path.join(EMBED_DIR, f), 'utf8'));
      bySource[e.source] = (bySource[e.source] || 0) + 1;
      if (!provider && e.embedProvider) provider = e.embedProvider;
    } catch {}
  });
  return { total: files.length, bySource, provider };
}

/**
 * List all indexed documents (one entry per docId, derived from chunk files).
 * Used for incremental sync — compare contentHash to detect new/changed/deleted docs.
 * @returns {Object} { docId: { title, source, contentHash, embedProvider, chunks } }
 */
async function listIndexedDocs() {
  ensureDir();
  const files = fs.readdirSync(EMBED_DIR).filter(f => f.endsWith('.json'));
  const docs = {};
  for (const f of files) {
    try {
      const e = JSON.parse(fs.readFileSync(path.join(EMBED_DIR, f), 'utf8'));
      if (!docs[e.docId]) {
        docs[e.docId] = {
          title: e.title,
          source: e.source,
          contentHash: e.contentHash || null,
          embedProvider: e.embedProvider || null,
          chunks: 0
        };
      }
      docs[e.docId].chunks++;
    } catch {}
  }
  return docs;
}

module.exports = { embed, search, deleteByDocId, count, resolveProvider, listIndexedDocs, hashText };
