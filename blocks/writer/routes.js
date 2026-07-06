/**
 * AEON 2.1.3 — Writer Block Routes
 *
 * GET  /api/writer/style              → get Writing DNA profile
 * POST /api/writer/style/analyze      → build profile from user's uploaded files/memories
 * POST /api/writer/generate           → AI generates content (+ style injection + knowledge toggle)
 * POST /api/writer/improve            → transform text (improve/expand/shorten/rewrite/critique)
 * POST /api/writer/cowrite            → free-hand co-writing chat with full draft context
 * POST /api/writer/export/:format     → download draft as txt | html | docx
 * GET  /api/writer/drafts             → list saved drafts
 * POST /api/writer/drafts             → save a draft
 * PUT  /api/writer/drafts/:id         → update a draft
 * DELETE /api/writer/drafts/:id       → delete a draft
 * POST /api/writer/drafts/:id/to-memory → push draft to Memory
 */

const express  = require('express');
const router   = express.Router();
const fs       = require('fs');
const path     = require('path');
const { v4: uuidv4 } = require('uuid');
const { complete, chat } = require('../../services/ai');
const memory   = require('../../services/memory');
const embeddings = require('../../services/embeddings');

const DRAFTS_DIR  = path.join(__dirname, '../../data/drafts');
const WRITER_DIR  = path.join(__dirname, '../../data/writer');
const STYLE_FILE  = path.join(WRITER_DIR, 'style-profile.json');

function ensureDirs() {
  [DRAFTS_DIR, WRITER_DIR].forEach(d => { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); });
}

function loadStyle() {
  if (!fs.existsSync(STYLE_FILE)) return null;
  try { return JSON.parse(fs.readFileSync(STYLE_FILE, 'utf8')); } catch { return null; }
}

function styleSystemSnippet(profile) {
  if (!profile) return '';
  return `\n\nWRITING STYLE PROFILE (match this author's voice):\n${profile.summary}\nKey traits: ${profile.traits.join(' · ')}`;
}

// ── WRITING DNA ───────────────────────────────────────────────────────────────

router.get('/style', (req, res) => {
  const profile = loadStyle();
  res.json({ profile, hasProfile: !!profile });
});

router.post('/style/analyze', async (req, res) => {
  ensureDirs();
  try {
    const storage = require('../../services/storage');
    const allFiles = await storage.listFiles('files').catch(() => []);
    const allMems  = await memory.getAll().catch(() => []);

    const samples = [];

    // Read indexed chunks directly from embedding store (no semantic search needed)
    const indexedDocs = await embeddings.listIndexedDocs().catch(() => ({}));
    for (const f of allFiles.slice(0, 10)) {
      try {
        const doc = indexedDocs[f.id];
        if (doc && doc.title) {
          // Read the actual chunk files for this docId
          const EMBED_DIR = path.join(__dirname, '../../data/embeddings');
          const chunkFiles = fs.readdirSync(EMBED_DIR).filter(n => n.startsWith(f.id + '-chunk-'));
          const text = chunkFiles.slice(0, 8).map(cf => {
            try { return JSON.parse(fs.readFileSync(path.join(EMBED_DIR, cf), 'utf8')).text || ''; } catch { return ''; }
          }).join('\n\n');
          if (text.length > 100) samples.push({ title: f.originalName || f.id, text: text.slice(0, 2500) });
        }
      } catch {}
    }
    for (const m of allMems.slice(0, 10)) {
      if (m.content && m.content.length > 80) samples.push({ title: m.title, text: m.content.slice(0, 1000) });
    }

    if (samples.length === 0) {
      return res.status(400).json({ error: 'No content found. Upload files or save memories first.' });
    }

    const corpus = samples.map(s => `--- ${s.title} ---\n${s.text}`).join('\n\n');

    const systemPrompt = `You are a literary analyst. Analyze the provided writing samples and extract the author's unique style. Return a JSON object with:
- "summary": a 2-3 sentence prose description of their voice and style
- "traits": array of 6-10 concise style traits (e.g. "short punchy sentences", "uses em-dashes frequently", "technical but conversational", "avoids passive voice")
- "formality": one of: casual | semi-formal | formal | academic
- "avgSentenceLength": one of: short | medium | long | varied
- "toneKeywords": 3-5 words describing the emotional tone
Return ONLY valid JSON, no commentary.`;

    const raw = await complete(`Analyze the writing style of these samples:\n\n${corpus}`, systemPrompt);

    let profile;
    try {
      const match = raw.match(/\{[\s\S]*\}/);
      profile = JSON.parse(match ? match[0] : raw);
    } catch {
      profile = { summary: raw, traits: [], formality: 'unknown', avgSentenceLength: 'unknown', toneKeywords: [] };
    }

    profile.analyzedAt = new Date().toISOString();
    profile.sampleCount = samples.length;
    fs.writeFileSync(STYLE_FILE, JSON.stringify(profile, null, 2));
    res.json({ profile, sampleCount: samples.length });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── GENERATE ──────────────────────────────────────────────────────────────────
// mode: 'write' (default) | 'continue' | 'braindump' | 'stylecheck'

router.post('/generate', async (req, res) => {
  const { prompt, tone, length, mode = 'write', useKnowledge = false, draft = '' } = req.body;
  if (!prompt && mode !== 'continue' && mode !== 'stylecheck') {
    return res.status(400).json({ error: 'prompt is required' });
  }
  ensureDirs();
  try {
    const profile = loadStyle();
    let knowledgeContext = '';

    if (useKnowledge) {
      const searchQuery = prompt || draft.slice(-600);
      const chunks = await embeddings.search(searchQuery, 5).catch(() => []);
      if (chunks.length > 0) {
        knowledgeContext = '\n\nRELEVANT KNOWLEDGE BASE CONTEXT (use as grounding):\n' +
          chunks.map((c, i) => `[${i+1}] ${c.title}: ${c.text.slice(0, 400)}`).join('\n\n');
      }
    }

    let system, userMsg;

    if (mode === 'braindump') {
      system = `You are an expert writer and editor. The user has given you a raw brain dump — unstructured, stream-of-consciousness thoughts. Restructure this into coherent, well-organized prose that flows naturally. Preserve every idea. Add structure, clarity, and flow. Do not add ideas the user didn't mention.${styleSystemSnippet(profile)}${knowledgeContext}\nReturn ONLY the restructured prose, no commentary.`;
      userMsg = `Brain dump to restructure:\n\n${prompt}`;

    } else if (mode === 'continue') {
      system = `You are a writing collaborator. Continue the provided draft naturally — match its tone, style, and direction exactly. Do not repeat what's already written. Pick up exactly where it left off.${styleSystemSnippet(profile)}${knowledgeContext}\nReturn ONLY the continuation text, no commentary or intro.`;
      userMsg = `Continue this writing:\n\n${draft || prompt}`;

    } else if (mode === 'stylecheck') {
      if (!profile) return res.json({ content: 'No Writing DNA profile found. Use "Analyze My Writing" first to build your style profile.' });
      system = `You are a literary editor. Compare the provided text against this author's style profile and give specific, honest feedback on whether it matches their voice. Note what aligns and what diverges. Be concise — bullet points preferred.`;
      userMsg = `Style profile:\n${profile.summary}\nKey traits: ${profile.traits.join(', ')}\n\nText to check:\n\n${draft || prompt}`;

    } else {
      system = `You are an expert writer. Write in a ${tone || 'clear and professional'} tone. Aim for ${length || 'medium'} length.${styleSystemSnippet(profile)}${knowledgeContext}\nReturn only the written content, no commentary.`;
      userMsg = prompt;
    }

    const content = await complete(userMsg, system);
    res.json({ content, usedKnowledge: useKnowledge && !!knowledgeContext, usedStyle: !!profile });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── IMPROVE ───────────────────────────────────────────────────────────────────

router.post('/improve', async (req, res) => {
  const { text, instruction, action, selection } = req.body;
  if (!text) return res.status(400).json({ error: 'text is required' });
  const profile = loadStyle();

  const ACTIONS = {
    improve:      'Improve this text — fix grammar, clarity, and flow. Keep the author\'s voice.',
    expand:       'Expand this text. Flesh out the ideas with more detail and complete sentences. Keep the same tone.',
    shorten:      'Shorten this text. Remove filler, keep every key point. Aim for roughly half the length.',
    casual:       'Rewrite this in a casual, warm, conversational tone. Natural language, no stiff phrasing.',
    professional: 'Rewrite this in a formal professional tone. Clear, direct, polished.',
    hr:           'Rewrite this in a friendly HR professional tone: warm but authoritative, empathetic but precise, no corporate jargon.',
    critique:     'Give honest editorial feedback on this text. Identify what is weak — tone, clarity, structure, word choice. Be direct. Do NOT rewrite it; only give feedback as a short bullet list.',
  };

  const instr = instruction || ACTIONS[action] || ACTIONS.improve;
  const styleNote = profile ? `\n\nAuthor style traits: ${profile.traits.slice(0,4).join(', ')}` : '';

  try {
    if (selection && selection.trim() && text.includes(selection)) {
      const rewritten = await complete(
        `${instr}${styleNote}:\n\n${selection}`,
        'You are an expert editor. Return only the rewritten fragment — no commentary, no quotes, no explanation.'
      );
      const content = text.replace(selection, rewritten.trim());
      return res.json({ content, selectionReplaced: true });
    }
    const content = await complete(
      `${instr}${styleNote}:\n\n${text}`,
      'You are an expert editor. Return only the edited text, no commentary.'
    );
    res.json({ content });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── CO-WRITE CHAT ─────────────────────────────────────────────────────────────

router.post('/cowrite', async (req, res) => {
  const { prompt, draft = '', history = [] } = req.body;
  if (!prompt) return res.status(400).json({ error: 'prompt is required' });
  try {
    const profile = loadStyle();
    const styleNote = profile ? `\n\nAuthor style: ${profile.summary}` : '';
    const wordCount = draft.trim().split(/\s+/).filter(Boolean).length;
    const draftNote = draft.trim()
      ? `\n\nCURRENT DRAFT (${wordCount} words):\n"""\n${draft.slice(0, 3000)}${draft.length > 3000 ? '\n...[truncated]' : ''}\n"""`
      : '\n\n(No draft yet — starting fresh)';

    const messages = [
      {
        role: 'system',
        content: `You are AEON, a creative writing collaborator. You always have access to the user's current draft and help them write, refine, expand, continue, or reflect on it. Be concise and direct — this is a writing session, not a lecture. When asked to write or add text, respond with the text itself so the user can insert it.${styleNote}${draftNote}`
      },
      ...history.map(h => ([
        { role: 'user', content: h.q },
        { role: 'assistant', content: h.a }
      ])).flat(),
      { role: 'user', content: prompt }
    ];

    const response = await chat(messages);
    res.json({ response });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── EXPORT ────────────────────────────────────────────────────────────────────

router.post('/export/:format', async (req, res) => {
  const { format } = req.params;
  const { title = 'Draft', content = '' } = req.body;
  const safeTitle = title.replace(/[^a-zA-Z0-9\s\-_]/g, '').trim() || 'draft';

  try {
    if (format === 'txt') {
      res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}.txt"`);
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.send(content);
    }

    if (format === 'html') {
      const escaped = content.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
      const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${safeTitle}</title>
  <style>
    body { font-family: Georgia, serif; max-width: 760px; margin: 60px auto; color: #1a1a1a; line-height: 1.8; font-size: 16px; padding: 0 20px; }
    h1 { font-size: 28px; margin-bottom: 8px; }
    .meta { color: #666; font-size: 13px; margin-bottom: 40px; }
    p { margin: 0 0 1.2em; }
    @media print { body { margin: 20px; } }
  </style>
</head>
<body>
  <h1>${safeTitle}</h1>
  <div class="meta">Exported from AEON — ${new Date().toLocaleDateString()}</div>
  ${escaped.split('\n\n').map(p => `<p>${p.replace(/\n/g,'<br>')}</p>`).join('\n  ')}
</body>
</html>`;
      res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}.html"`);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.send(html);
    }

    if (format === 'docx') {
      const { Document, Paragraph, TextRun, HeadingLevel, Packer } = require('docx');
      const paras = [
        new Paragraph({ text: title, heading: HeadingLevel.TITLE }),
        new Paragraph({ children: [new TextRun({ text: `Exported from AEON — ${new Date().toLocaleDateString()}`, color: '888888', size: 20 })] }),
        new Paragraph({ text: '' }),
        ...content.split('\n\n').map(p =>
          new Paragraph({ children: [new TextRun({ text: p.replace(/\n/g, ' '), size: 24 })] })
        )
      ];
      const doc = new Document({ sections: [{ children: paras }] });
      const buffer = await Packer.toBuffer(doc);
      res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}.docx"`);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      return res.send(buffer);
    }

    res.status(400).json({ error: `Unknown format: ${format}. Use txt, html, or docx.` });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── DRAFTS ────────────────────────────────────────────────────────────────────

router.get('/drafts', (req, res) => {
  ensureDirs();
  const files = fs.readdirSync(DRAFTS_DIR).filter(f => f.endsWith('.json'));
  const drafts = files.map(f => {
    try { return JSON.parse(fs.readFileSync(path.join(DRAFTS_DIR, f), 'utf8')); } catch { return null; }
  }).filter(Boolean).sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  res.json(drafts);
});

router.post('/drafts', (req, res) => {
  ensureDirs();
  const { title, content } = req.body;
  if (!content) return res.status(400).json({ error: 'content is required' });
  const id = uuidv4();
  const now = new Date().toISOString();
  const draft = { id, title: title || 'Untitled Draft', content, createdAt: now, updatedAt: now };
  fs.writeFileSync(path.join(DRAFTS_DIR, `${id}.json`), JSON.stringify(draft, null, 2));
  res.json(draft);
});

router.put('/drafts/:id', (req, res) => {
  ensureDirs();
  const file = path.join(DRAFTS_DIR, `${req.params.id}.json`);
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'Draft not found' });
  const existing = JSON.parse(fs.readFileSync(file, 'utf8'));
  const updated = { ...existing, ...req.body, id: existing.id, createdAt: existing.createdAt, updatedAt: new Date().toISOString() };
  fs.writeFileSync(file, JSON.stringify(updated, null, 2));
  res.json(updated);
});

router.delete('/drafts/:id', (req, res) => {
  const file = path.join(DRAFTS_DIR, `${req.params.id}.json`);
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'Draft not found' });
  fs.unlinkSync(file);
  res.json({ success: true });
});

router.post('/drafts/:id/to-memory', async (req, res) => {
  const file = path.join(DRAFTS_DIR, `${req.params.id}.json`);
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'Draft not found' });
  const draft = JSON.parse(fs.readFileSync(file, 'utf8'));
  const m = await memory.save({ title: draft.title, content: draft.content, source: 'writer', tags: ['draft'] });
  res.json({ success: true, memoryId: m.id });
});

module.exports = router;
