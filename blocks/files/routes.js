/**
 * AEON 2.1.3 — Files Block Routes
 *
 * GET  /api/files             → list all uploaded files
 * POST /api/files/upload      → upload a file (multipart/form-data)
 *                               auto-parses text, auto-embeds → Second Brain
 * DELETE /api/files/:id       → delete file + its embeddings
 *
 * SUPPORTED FILE TYPES:
 *   .pdf  → parsed via pdf-parse
 *   .txt  → read directly
 *   .md   → read directly
 *
 * PIPELINE (what happens on upload):
 *   1. File saved to /data/files/ via storage service
 *   2. Text extracted from file
 *   3. Text chunked + embedded via embeddings service
 *   4. File metadata updated with embedding status
 *
 * TO ADD A NEW FILE TYPE:
 *   Add a case to the extractText() function below.
 */

const express = require('express');
const multer = require('multer');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const storage = require('../../services/storage');
const embeddings = require('../../services/embeddings');

// Multer: store in memory, we handle saving manually
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB
  fileFilter: (req, file, cb) => {
    const allowed = ['.pdf', '.txt', '.md', '.docx'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) cb(null, true);
    else cb(new Error(`File type ${ext} not supported. Allowed: ${allowed.join(', ')}`));
  }
});

// Extract text content from a buffer based on file type
async function extractText(buffer, filename) {
  const ext = path.extname(filename).toLowerCase();
  switch (ext) {
    case '.pdf': {
      const pdfParse = require('pdf-parse');
      const data = await pdfParse(buffer);
      return data.text;
    }
    case '.txt':
    case '.md':
      return buffer.toString('utf8');
    default:
      return buffer.toString('utf8');
  }
}

// List all files
router.get('/', async (req, res) => {
  try {
    const files = await storage.listFiles('files');
    res.json(files);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Upload a file
router.post('/upload', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file provided' });

  try {
    // 1. Save file to disk
    const meta = await storage.saveFile(req.file.buffer, req.file.originalname, 'files');

    // 2. Extract text
    let text = '';
    let embedStatus = 'skipped';
    try {
      text = await extractText(req.file.buffer, req.file.originalname);
    } catch (e) {
      console.warn(`[FILES] Could not extract text from ${req.file.originalname}:`, e.message);
    }

    // 3. Embed if we got text
    if (text && text.trim().length > 0) {
      try {
        await embeddings.embed({
          id: meta.id,
          text: text.trim(),
          source: 'files',
          title: req.file.originalname,
          metadata: { fileId: meta.id, originalName: req.file.originalname }
        });
        embedStatus = 'embedded';
      } catch (e) {
        console.warn(`[FILES] Embedding failed for ${req.file.originalname}:`, e.message);
        embedStatus = 'embed-failed';
      }
    }

    res.json({ ...meta, embedStatus, textLength: text.length });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/files/:id/text — return extracted text for inline viewer
router.get('/:id/text', async (req, res) => {
  try {
    const files = await storage.listFiles('files');
    const meta  = files.find(f => f.id === req.params.id);
    if (!meta) return res.status(404).json({ error: 'File not found' });

    const buf  = await storage.readFile('files', meta.filename);
    let text   = '';
    const ext  = (meta.ext || '').toLowerCase();

    if (ext === 'pdf') {
      const pdfParse = require('pdf-parse');
      const data = await pdfParse(buf);
      text = data.text;
    } else {
      text = buf.toString('utf8');
    }

    const isImagePdf = ext === 'pdf' && text.trim().length < 20;
    res.json({
      id: meta.id, originalName: meta.originalName, ext: meta.ext,
      text: isImagePdf
        ? '⚠️ This PDF appears to be image-based (scanned or a filled form). AEON can only read PDFs with a selectable text layer.\n\nTo make this searchable:\n  • Export it from the original app as a text PDF, or\n  • Use Adobe Acrobat / online OCR tools to convert it first.'
        : text.trim(),
      chars: text.length,
      imageBasedPdf: isImagePdf
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/files/:id/ask — ask a question about a specific file using its raw text
// Does NOT require embeddings — reads the file directly and passes text to AI as context.
router.post('/:id/ask', async (req, res) => {
  const { question } = req.body;
  if (!question) return res.status(400).json({ error: 'question is required' });

  try {
    const files = await storage.listFiles('files');
    const meta  = files.find(f => f.id === req.params.id);
    if (!meta) return res.status(404).json({ error: 'File not found' });

    const buf = await storage.readFile('files', meta.filename);
    let text  = '';
    if ((meta.ext || '').toLowerCase() === 'pdf') {
      const pdfParse = require('pdf-parse');
      const data = await pdfParse(buf);
      text = data.text;
    } else {
      text = buf.toString('utf8');
    }

    // Truncate to ~12k chars to stay within context limits
    const context = text.trim().slice(0, 12000);
    const { chat } = require('../../services/ai');

    const answer = await chat([
      {
        role: 'system',
        content: `You are AEON, an AI assistant. The user is reading a document called "${meta.originalName}". Answer questions using ONLY the document content provided. Be specific and cite relevant sections. If the answer isn't in the document, say so.`
      },
      {
        role: 'user',
        content: `Document content:\n\n${context}\n\n---\n\nQuestion: ${question}`
      }
    ]);

    res.json({ answer, source: meta.originalName, fileId: meta.id });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Delete file + embeddings
router.delete('/:id', async (req, res) => {
  try {
    const deleted = await storage.deleteFile('files', req.params.id);
    if (!deleted) return res.status(404).json({ error: 'File not found' });
    const chunksRemoved = await embeddings.deleteByDocId(req.params.id);
    res.json({ success: true, embeddingChunksRemoved: chunksRemoved });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
