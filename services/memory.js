/**
 * AEON 2.1.3 — Memory Service (Muscle: Persistent context store)
 *
 * Manages the memory system. Memories are JSON objects stored in /data/memory/.
 * Each memory is a single file: data/memory/<uuid>.json
 *
 * USAGE IN A BLOCK:
 *   const memory = require('../../services/memory');
 *   await memory.save({ title: 'My note', content: 'Remember this', source: 'writer' });
 *   const all = await memory.getAll();
 *   const results = await memory.search('keyword');
 *
 * MEMORY SCHEMA:
 *   {
 *     id: uuid,
 *     title: string,
 *     content: string,
 *     source: string,     ← which block created this memory
 *     tags: string[],
 *     createdAt: ISO string,
 *     updatedAt: ISO string
 *   }
 */

const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const MEMORY_DIR = path.join(__dirname, '../data/memory');

function ensureDir() {
  if (!fs.existsSync(MEMORY_DIR)) fs.mkdirSync(MEMORY_DIR, { recursive: true });
}

/**
 * Save a new memory entry.
 * @param {Object} data - { title, content, source, tags }
 * @returns {Object} saved memory with id and timestamps
 */
async function save(data) {
  ensureDir();
  const id = uuidv4();
  const now = new Date().toISOString();
  const memory = {
    id,
    title: data.title || 'Untitled Memory',
    content: data.content || '',
    source: data.source || 'unknown',
    tags: data.tags || [],
    createdAt: now,
    updatedAt: now
  };
  fs.writeFileSync(path.join(MEMORY_DIR, `${id}.json`), JSON.stringify(memory, null, 2));
  return memory;
}

/**
 * Get all memories, sorted by newest first.
 * @returns {Array}
 */
async function getAll() {
  ensureDir();
  const files = fs.readdirSync(MEMORY_DIR).filter(f => f.endsWith('.json'));
  const memories = files.map(f => {
    try { return JSON.parse(fs.readFileSync(path.join(MEMORY_DIR, f), 'utf8')); }
    catch { return null; }
  }).filter(Boolean);
  return memories.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

/**
 * Get a single memory by ID.
 * @param {string} id
 * @returns {Object|null}
 */
async function getById(id) {
  const file = path.join(MEMORY_DIR, `${id}.json`);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/**
 * Simple keyword search across all memories.
 * @param {string} query
 * @returns {Array}
 */
async function search(query) {
  const all = await getAll();
  if (!query) return all;
  const q = query.toLowerCase();
  return all.filter(m =>
    m.title?.toLowerCase().includes(q) ||
    m.content?.toLowerCase().includes(q) ||
    m.tags?.some(t => t.toLowerCase().includes(q))
  );
}

/**
 * Update an existing memory.
 * @param {string} id
 * @param {Object} updates
 * @returns {Object|null}
 */
async function update(id, updates) {
  const existing = await getById(id);
  if (!existing) return null;
  const updated = { ...existing, ...updates, id, updatedAt: new Date().toISOString() };
  fs.writeFileSync(path.join(MEMORY_DIR, `${id}.json`), JSON.stringify(updated, null, 2));
  return updated;
}

/**
 * Delete a memory by ID.
 * @param {string} id
 * @returns {boolean}
 */
async function remove(id) {
  const file = path.join(MEMORY_DIR, `${id}.json`);
  if (!fs.existsSync(file)) return false;
  fs.unlinkSync(file);
  return true;
}

/**
 * Count total memories.
 * @returns {number}
 */
async function count() {
  ensureDir();
  return fs.readdirSync(MEMORY_DIR).filter(f => f.endsWith('.json')).length;
}

module.exports = { save, getAll, getById, search, update, remove, count };
