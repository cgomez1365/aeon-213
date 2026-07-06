/**
 * AEON 2.1.3 — Storage Service (Muscle: File system operations)
 *
 * All file I/O goes through this service. Blocks never touch the filesystem
 * directly — they call these functions. This keeps paths consistent and
 * makes it easy to swap to cloud storage later (S3, Supabase, etc).
 *
 * USAGE IN A BLOCK:
 *   const storage = require('../../services/storage');
 *   const saved = await storage.saveFile(buffer, 'myfile.pdf', 'files');
 *   const list = await storage.listFiles('files');
 *   const content = await storage.readFile('files', 'myfile.pdf');
 */

const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const DATA_DIR = path.join(__dirname, '../data');

function getDir(subdir) {
  const dir = path.join(DATA_DIR, subdir);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Save a file buffer to a subdirectory. Returns metadata.
 * @param {Buffer} buffer - File content
 * @param {string} originalName - Original filename
 * @param {string} subdir - Target subdirectory (e.g., 'files', 'research')
 * @returns {Object} { id, filename, path, size, savedAt }
 */
async function saveFile(buffer, originalName, subdir = 'files') {
  const dir = getDir(subdir);
  const ext = path.extname(originalName);
  const id = uuidv4();
  const filename = `${id}${ext}`;
  const filepath = path.join(dir, filename);

  fs.writeFileSync(filepath, buffer);

  // Save metadata sidecar
  const meta = {
    id,
    originalName,
    filename,
    subdir,
    size: buffer.length,
    ext: ext.slice(1).toLowerCase(),
    savedAt: new Date().toISOString()
  };
  fs.writeFileSync(path.join(dir, `${id}.meta.json`), JSON.stringify(meta, null, 2));

  return meta;
}

/**
 * Read a file's content as a Buffer.
 * @param {string} subdir
 * @param {string} filename
 * @returns {Buffer}
 */
async function readFile(subdir, filename) {
  const filepath = path.join(getDir(subdir), filename);
  if (!fs.existsSync(filepath)) throw new Error(`File not found: ${filename}`);
  return fs.readFileSync(filepath);
}

/**
 * List all files in a subdirectory (returns metadata objects).
 * @param {string} subdir
 * @returns {Array}
 */
async function listFiles(subdir = 'files') {
  const dir = getDir(subdir);
  const metaFiles = fs.readdirSync(dir).filter(f => f.endsWith('.meta.json'));
  return metaFiles.map(f => {
    try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); }
    catch { return null; }
  }).filter(Boolean).sort((a, b) => new Date(b.savedAt) - new Date(a.savedAt));
}

/**
 * Delete a file and its metadata.
 * @param {string} subdir
 * @param {string} id
 * @returns {boolean}
 */
async function deleteFile(subdir, id) {
  const dir = getDir(subdir);
  const metaPath = path.join(dir, `${id}.meta.json`);

  if (!fs.existsSync(metaPath)) return false;
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));

  const filePath = path.join(dir, meta.filename);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  fs.unlinkSync(metaPath);
  return true;
}

/**
 * Save a JSON object to a named store file (for simple key-value persistence).
 * @param {string} name - File name without extension
 * @param {Object} data
 */
async function saveJSON(name, data) {
  const filepath = path.join(DATA_DIR, `${name}.json`);
  fs.writeFileSync(filepath, JSON.stringify(data, null, 2));
}

/**
 * Read a JSON store file.
 * @param {string} name
 * @returns {Object|null}
 */
async function readJSON(name) {
  const filepath = path.join(DATA_DIR, `${name}.json`);
  if (!fs.existsSync(filepath)) return null;
  return JSON.parse(fs.readFileSync(filepath, 'utf8'));
}

module.exports = { saveFile, readFile, listFiles, deleteFile, saveJSON, readJSON };
