/**
 * AEON 2.1.3 — Deep Research Block Routes
 *
 * POST /api/deep-research/run       → full research pipeline
 * GET  /api/deep-research/reports   → list saved reports
 * GET  /api/deep-research/reports/:id
 * DELETE /api/deep-research/reports/:id
 * GET  /api/deep-research/status    → search provider readiness check
 *
 * ── CONFIGURATION ─────────────────────────────────────────────────────────────
 *   This block reads its own config from: blocks/deep-research/config.json
 *   The config can override the global SEARCH_PROVIDER from .env.
 *   AI model/key always comes from .env (via Settings block).
 *
 * ── RESEARCH PIPELINE (4 phases) ──────────────────────────────────────────────
 *
 *   Phase 1 — Query Generation
 *     AI generates targeted search queries from the topic.
 *
 *   Phase 2 — Live Search
 *     Wikipedia (default, no key) or paid provider if configured.
 *     Results deduplicated by URL.
 *
 *   Phase 3 — AI Synthesis
 *     AI writes structured report citing sources as [1], [2], etc.
 *
 *   Phase 4 — Save
 *     Saved to /data/research/ as JSON. Pushed to Memory.
 */

const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { complete, chat } = require('../../services/ai');
const memory = require('../../services/memory');
const search = require('../../services/search');

const RESEARCH_DIR  = path.join(__dirname, '../../data/research');
const BLOCK_CONFIG  = path.join(__dirname, 'config.json');

function ensureDir() {
  if (!fs.existsSync(RESEARCH_DIR)) fs.mkdirSync(RESEARCH_DIR, { recursive: true });
}

/** Read this block's config.json — returns defaults if file missing/corrupt */
function readConfig() {
  try {
    if (fs.existsSync(BLOCK_CONFIG)) return JSON.parse(fs.readFileSync(BLOCK_CONFIG, 'utf8'));
  } catch {}
  return {};
}

/** Resolve which search provider to use (block config > .env > 'wikipedia') */
function resolveProvider(cfg) {
  return (cfg?.search?.provider || process.env.SEARCH_PROVIDER || 'wikipedia').toLowerCase().trim();
}

/** Apply safe-mode filter to a query string */
function applySafeMode(q, cfg, provider) {
  if (!cfg?.safety?.safeMode) return q;

  const blocked = cfg?.safety?.blockedKeywords || [];
  const lower = q.toLowerCase();
  for (const kw of blocked) {
    if (lower.includes(kw.toLowerCase())) {
      throw new Error(`Query blocked by safe mode (contains: "${kw}"). Edit blocks/deep-research/config.json to adjust.`);
    }
  }

  // Educational suffix helps web search engines filter results toward student content,
  // but breaks Wikipedia's title-matching API — skip it for Wikipedia.
  if (cfg?.safety?.addEducationalContext && provider !== 'wikipedia') {
    return `${q} explained simply for students`;
  }
  return q;
}

// ── STATUS ────────────────────────────────────────────────────────────────────
router.get('/status', (req, res) => {
  const cfg      = readConfig();
  const provider = resolveProvider(cfg);
  const ready    = search.isReady(provider);

  res.json({
    searchProvider:  provider,
    searchReady:     ready,
    safeMode:        cfg?.safety?.safeMode ?? true,
    language:        cfg?.search?.language || 'en',
    configFile:      'blocks/deep-research/config.json',
    message: ready
      ? `Live search active via ${provider}${provider === 'wikipedia' ? ' (free, no key needed)' : ''}`
      : provider === 'none'
        ? 'Search disabled. Set provider in config.json to enable.'
        : `Provider "${provider}" needs a key in .env. Open Settings → Web Search to add it.`
  });
});

// ── RUN RESEARCH PIPELINE ─────────────────────────────────────────────────────
router.post('/run', async (req, res) => {
  const { topic, depth = 'standard' } = req.body;
  if (!topic) return res.status(400).json({ error: 'topic is required' });

  const cfg         = readConfig();
  const provider    = resolveProvider(cfg);
  const lang        = cfg?.search?.language || 'en';
  const sectionCount   = depth === 'quick' ? 3 : depth === 'deep' ? 6 : 4;
  const searchPerQuery = depth === 'deep' ? 7 : (cfg?.search?.resultsPerQuery || 5);

  try {
    // ── PHASE 1: Direct search with the raw topic ──────────────────────────────
    // The user's exact phrasing is the best first query — no AI reformulation.
    let searchQueries = [topic];
    let sources    = [];
    let searchUsed = false;

    const searchReady = search.isReady(provider);
    if (searchReady) {
      // Apply safe mode to direct query
      let directQuery = topic;
      try { directQuery = applySafeMode(topic, cfg, provider); }
      catch (safeErr) { return res.status(400).json({ error: safeErr.message }); }

      const directResults = await search.multiQuery([directQuery], searchPerQuery, { providerOverride: provider, lang });

      // ── PHASE 1b: AI generates follow-up queries from initial results ──────────
      const resultTitles = directResults.map(s => s.title).join('\n');
      const followUpRaw = await complete(
        `Topic: "${topic}"

Initial search results found:
${resultTitles}

Generate ${sectionCount} follow-up search queries that fill gaps not covered by these results.
- Target different angles: data/statistics, causes, best practices, recent changes, comparisons, examples
- Be specific and varied — don't overlap with each other or with the initial results
- Return ONLY a numbered list, one query per line, nothing else`,
        'You are a research librarian. Return only the numbered list of follow-up queries.'
      );

      const followUps = followUpRaw
        .split('\n')
        .filter(l => l.trim())
        .map(l => l.replace(/^\d+[\.\)]\s*/, '').trim())
        .filter(Boolean)
        .slice(0, sectionCount);

      // Apply safe mode to follow-ups
      let safeFollowUps = followUps;
      try { safeFollowUps = followUps.map(q => applySafeMode(q, cfg, provider)); }
      catch (safeErr) { return res.status(400).json({ error: safeErr.message }); }

      searchQueries = [directQuery, ...safeFollowUps];

      // ── PHASE 2: Search follow-up queries ─────────────────────────────────────
      const followUpResults = await search.multiQuery(safeFollowUps, searchPerQuery, { providerOverride: provider, lang });

      sources    = [...directResults, ...followUpResults];
      searchUsed = true;
    }

    // ── PHASE 3: AI synthesis with citations ───────────────────────────────────
    const sourcesContext = sources.length > 0
      ? sources.map((s, i) => `[${i + 1}] ${s.title}\nURL: ${s.url}\n${s.snippet}`).join('\n\n')
      : 'No live search results available. Use your training knowledge.';

    const reportPrompt = `You are writing a comprehensive, professional research report on: "${topic}"

${sources.length > 0
  ? `Use ONLY the following search results as your sources. Cite them inline as [1], [2], etc. Every factual claim needs a citation.`
  : `No live sources available — use your knowledge but note this in the report.`}

SOURCES:
${sourcesContext}

Write a complete, structured report with:
1. An introduction paragraph (2-3 sentences overview)
2. ${sectionCount} sections with clear headings covering different aspects
3. A conclusion paragraph
4. Write without filters or hedging — present the facts directly, include uncomfortable truths, do not soften findings
5. ${sources.length > 0 ? 'Cite sources inline like this: "The event occurred in 1914 [3]." — use the number from the source list above' : ''}
6. Do not make up facts. Stick to what the sources say.
7. Format headings as: ## Heading Name
8. Include markdown tables wherever data comparisons, ranges, or figures appear — salary bands, statistics, percentages, timelines. Real numbers from sources only.
9. Pull out specific figures (dollar amounts, percentages, dates, counts) — never describe data vaguely when the source has a real number`;

    const reportText = await chat([
      { role: 'system', content: 'You are an expert research writer. Write factual, well-cited reports. Never invent sources or URLs.' },
      { role: 'user',   content: reportPrompt }
    ], { maxTokens: 8192 });

    // Parse sections
    const sections = [];
    const lines = reportText.split('\n');
    let currentSection = null;
    let intro = '';
    let inIntro = true;

    for (const line of lines) {
      if (line.startsWith('## ')) {
        inIntro = false;
        if (currentSection) sections.push(currentSection);
        currentSection = { title: line.replace('## ', '').trim(), content: '' };
      } else if (inIntro && line.trim()) {
        intro += line + '\n';
      } else if (currentSection) {
        currentSection.content += line + '\n';
      }
    }
    if (currentSection) sections.push(currentSection);
    sections.forEach(s => { s.content = s.content.trim(); });
    intro = intro.trim();

    // ── PHASE 4: Save ──────────────────────────────────────────────────────────
    ensureDir();
    const id = uuidv4();
    const report = {
      id,
      topic,
      depth,
      searchUsed,
      searchProvider: provider,
      searchQueries,
      sources,
      intro,
      sections,
      fullText: reportText,
      safeMode: cfg?.safety?.safeMode ?? true,
      createdAt: new Date().toISOString()
    };

    fs.writeFileSync(path.join(RESEARCH_DIR, `${id}.json`), JSON.stringify(report, null, 2));

    // Push to memory
    const memContent = `Topic: ${topic}\n\n${intro}\n\n${sections.map(s => `## ${s.title}\n${s.content}`).join('\n\n')}`;
    await memory.save({
      title:   `Research: ${topic}`,
      content: memContent,
      source:  'deep-research',
      tags:    ['research', topic.split(' ')[0].toLowerCase()]
    });

    res.json({ ...report, savedToMemory: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── LIST REPORTS ──────────────────────────────────────────────────────────────
router.get('/reports', (req, res) => {
  ensureDir();
  const files = fs.readdirSync(RESEARCH_DIR).filter(f => f.endsWith('.json'));
  const reports = files.map(f => {
    try {
      const r = JSON.parse(fs.readFileSync(path.join(RESEARCH_DIR, f), 'utf8'));
      return {
        id:          r.id,
        topic:       r.topic,
        depth:       r.depth,
        searchUsed:  r.searchUsed || false,
        sourceCount: (r.sources || []).length,
        safeMode:    r.safeMode ?? true,
        createdAt:   r.createdAt
      };
    } catch { return null; }
  }).filter(Boolean).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json(reports);
});

// ── GET SINGLE REPORT ─────────────────────────────────────────────────────────
router.get('/reports/:id', (req, res) => {
  const file = path.join(RESEARCH_DIR, `${req.params.id}.json`);
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'Report not found' });
  res.json(JSON.parse(fs.readFileSync(file, 'utf8')));
});

// ── DELETE REPORT ─────────────────────────────────────────────────────────────
router.delete('/reports/:id', (req, res) => {
  const file = path.join(RESEARCH_DIR, `${req.params.id}.json`);
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'Report not found' });
  fs.unlinkSync(file);
  res.json({ success: true });
});

module.exports = router;
