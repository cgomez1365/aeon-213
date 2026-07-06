/**
 * AEON 2.1.3 — Indexer Service (Muscle: keeps the Second Brain index in sync)
 *
 * One job: make the embedding index always match what's actually in Files and
 * Memory. Runs automatically on server boot and via Second Brain's Sync button.
 *
 * INCREMENTAL by default — contentHash comparison means:
 *   new doc          → embedded
 *   edited/renamed   → re-embedded
 *   deleted          → chunks removed
 *   unchanged        → skipped (zero API calls)
 *
 * USAGE:
 *   const indexer = require('./services/indexer');
 *   const result = await indexer.syncIndex();          // incremental
 *   const result = await indexer.syncIndex({ full: true }); // wipe + rebuild
 */

const fs = require('fs');
const path = require('path');
const embeddings = require('./embeddings');
const memory = require('./memory');
const storage = require('./storage');

const EMBED_DIR = path.join(__dirname, '../data/embeddings');
const FILES_DIR = path.join(__dirname, '../data/files');

let _current = null; // in-flight sync promise — concurrent callers join it

async function syncIndex(opts = {}) {
  // If a sync is already running (e.g. boot sync + UI self-heal at the same
  // time), don't start a second one — return the running sync's result.
  if (_current) return _current;
  _current = _syncIndex(opts).finally(() => { _current = null; });
  return _current;
}

async function _syncIndex({ full = false } = {}) {
  {
    if (full && fs.existsSync(EMBED_DIR)) {
      fs.readdirSync(EMBED_DIR).forEach(f => {
        if (f.endsWith('.json')) fs.unlinkSync(path.join(EMBED_DIR, f));
      });
    }

    const indexed = full ? {} : await embeddings.listIndexedDocs();
    const result  = { mode: full ? 'full' : 'incremental', embedded: 0, skipped: 0, removed: 0, errors: [] };
    const seenIds = new Set();

    // ── Current docs: memories + files ──
    const currentDocs = [];

    const memories = await memory.getAll();
    for (const m of memories) {
      currentDocs.push({
        id: m.id, source: 'memory', title: m.title,
        text: `${m.title}\n\n${m.content}`,
        metadata: { tags: m.tags }
      });
    }

    const files = await storage.listFiles('files');
    for (const f of files) {
      currentDocs.push({
        id: f.id, source: 'files', title: f.originalName || f.filename,
        metadata: { fileId: f.id },
        getText: async () => {
          const buf = fs.readFileSync(path.join(FILES_DIR, f.filename));
          const ext = path.extname(f.originalName || f.filename).toLowerCase();
          if (ext === '.pdf') {
            const pdfParse = require('pdf-parse');
            return (await pdfParse(buf)).text;
          }
          return buf.toString('utf8');
        }
      });
    }

    // ── Sync each doc ──
    for (const doc of currentDocs) {
      seenIds.add(doc.id);
      try {
        const existing = indexed[doc.id];
        let text = doc.text;
        if (text === undefined) text = (await doc.getText()).trim();
        if (!text) { result.skipped++; continue; }

        const hash = embeddings.hashText(`${doc.title}\n${text}`);
        if (existing && existing.contentHash === hash) { result.skipped++; continue; }

        await embeddings.embed({ id: doc.id, text, source: doc.source, title: doc.title, metadata: doc.metadata });
        result.embedded++;
      } catch (e) {
        result.errors.push(`${doc.source} "${doc.title}": ${e.message}`);
      }
    }

    // ── Remove chunks for docs that no longer exist ──
    for (const [docId, info] of Object.entries(indexed)) {
      if (seenIds.has(docId)) continue;
      if (info.source !== 'memory' && info.source !== 'files') continue;
      result.removed += await embeddings.deleteByDocId(docId);
    }

    return result;
  }
}

module.exports = { syncIndex };
