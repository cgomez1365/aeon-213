/**
 * AEON 2.1.3 — Search Service (Web Research Engine)
 *
 * Provides live web search results for the Deep Research block.
 * All providers return the same normalized format.
 *
 * ── PROVIDERS ─────────────────────────────────────────────────────────────────
 *
 *   wikipedia   FREE, NO ACCOUNT, built-in (default)
 *               Uses Wikipedia's public API. Works for anyone, everywhere.
 *               Great for students — accurate, cited, age-appropriate.
 *
 *   duckduckgo  FREE, NO ACCOUNT, real web results
 *               Uses DuckDuckGo's public HTML endpoint (no official API).
 *               Broader than Wikipedia. May rate-limit heavy use — the
 *               service auto-falls back to Wikipedia if DDG blocks a request.
 *
 *   serper      Google Search via Serper.dev
 *               Free: 2,500 queries/month | https://serper.dev
 *               Best for broad, current web results.
 *
 *   brave       Brave Search API
 *               Free: 2,000 queries/month | https://brave.com/search/api/
 *
 *   tavily      Tavily AI Search (built for AI agents)
 *               Free: 1,000 queries/month | https://tavily.com
 *
 *   none        No search — AI uses training data only (no links, no live facts)
 *
 * ── NORMALIZED RESULT FORMAT ──────────────────────────────────────────────────
 *   { title, url, snippet, source }
 *
 * ── USAGE ─────────────────────────────────────────────────────────────────────
 *   const search = require('./services/search');
 *   const results = await search.query('climate change', 5);
 *
 * NOTE: The Deep Research block can override the provider via its own
 *       blocks/deep-research/config.json — it reads that first, falls back
 *       to SEARCH_PROVIDER in .env.
 */

require('dotenv').config();

function getProvider(override) {
  return (override || process.env.SEARCH_PROVIDER || 'wikipedia').toLowerCase().trim();
}

function extractDomain(url) {
  try { return new URL(url).hostname.replace('www.', ''); }
  catch { return url; }
}

// ── WIKIPEDIA (free, no key, always works) ────────────────────────────────────
// Uses Wikipedia's full-text search API — searches article content, not just titles.
// Returns real article pages with proper Wikipedia URLs.
async function searchWikipedia(q, limit, lang = 'en') {
  // Step 1: Full-text search (matches article content, not just titles)
  const searchUrl = `https://${lang}.wikipedia.org/w/api.php?` + new URLSearchParams({
    action: 'query',
    list: 'search',
    srsearch: q,
    srlimit: String(limit),
    format: 'json',
    origin: '*'
  });

  const searchRes = await fetch(searchUrl);
  if (!searchRes.ok) throw new Error(`Wikipedia search error: ${searchRes.status}`);
  const data = await searchRes.json();
  const hits = data?.query?.search || [];
  if (hits.length === 0) return [];

  // Step 2: Fetch page summaries for real snippets and URLs
  const summaryResults = await Promise.allSettled(
    hits.slice(0, limit).map(async (hit) => {
      const summaryUrl = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.title)}`;
      const res = await fetch(summaryUrl);
      if (!res.ok) return null;
      const page = await res.json();
      return {
        title:   page.title || hit.title,
        url:     page.content_urls?.desktop?.page || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(hit.title)}`,
        snippet: page.extract || hit.snippet?.replace(/<[^>]+>/g, '') || '',
        source:  `${lang}.wikipedia.org`
      };
    })
  );

  return summaryResults
    .filter(r => r.status === 'fulfilled' && r.value)
    .map(r => r.value);
}

// ── DUCKDUCKGO (free, no key, real web results) ───────────────────────────────
// DuckDuckGo has no official API — this uses their public HTML endpoint and
// parses the result markup. Links come wrapped in a redirect (/l/?uddg=...)
// which we decode back to the real URL. If DDG rate-limits or changes markup,
// we fall back to Wikipedia so research never comes back empty.
async function searchDuckDuckGo(q, limit, lang = 'en') {
  const res = await fetch('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q), {
    headers: {
      // A browser-like UA is required — the endpoint rejects bare fetches
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'
    },
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) throw new Error(`DuckDuckGo error: ${res.status}`);
  const html = await res.text();

  const results = [];
  // Each result: <a class="result__a" href="...">Title</a> ... <a class="result__snippet"...>Snippet</a>
  const linkRe = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  const snippetRe = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
  const strip = s => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#x27;/g, "'")
                     .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();

  const snippets = [];
  let sm;
  while ((sm = snippetRe.exec(html)) !== null) snippets.push(strip(sm[1]));

  let m;
  while ((m = linkRe.exec(html)) !== null && results.length < limit) {
    let url = m[1];
    // Unwrap DDG's redirect: //duckduckgo.com/l/?uddg=<encoded-real-url>&...
    const uddg = url.match(/[?&]uddg=([^&]+)/);
    if (uddg) url = decodeURIComponent(uddg[1]);
    if (!url.startsWith('http')) continue;
    // Skip DDG's own ad/redirect domains
    if (/duckduckgo\.com/.test(extractDomain(url))) continue;
    results.push({
      title:   strip(m[2]),
      url,
      snippet: snippets[results.length] || '',
      source:  extractDomain(url)
    });
  }

  if (results.length === 0) {
    // Blocked, rate-limited, or markup changed — degrade gracefully
    console.warn('[SEARCH] DuckDuckGo returned no parseable results — falling back to Wikipedia.');
    return searchWikipedia(q, limit, lang);
  }
  return results;
}

// ── SERPER (Google Search) ─────────────────────────────────────────────────────
async function searchSerper(q, limit) {
  const key = process.env.SERPER_API_KEY;
  if (!key) throw new Error('SERPER_API_KEY not set. Get a free key at https://serper.dev');

  const res = await fetch('https://google.serper.dev/search', {
    method: 'POST',
    headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q, num: limit })
  });
  if (!res.ok) throw new Error(`Serper error: ${res.status} ${await res.text()}`);
  const data = await res.json();

  return (data.organic || []).slice(0, limit).map(r => ({
    title:   r.title   || '',
    url:     r.link    || '',
    snippet: r.snippet || '',
    source:  extractDomain(r.link || '')
  }));
}

// ── BRAVE SEARCH ──────────────────────────────────────────────────────────────
async function searchBrave(q, limit) {
  const key = process.env.BRAVE_API_KEY;
  if (!key) throw new Error('BRAVE_API_KEY not set. Get a free key at https://brave.com/search/api/');

  const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}&count=${limit}`;
  const res = await fetch(url, {
    headers: { 'Accept': 'application/json', 'X-Subscription-Token': key }
  });
  if (!res.ok) throw new Error(`Brave Search error: ${res.status} ${await res.text()}`);
  const data = await res.json();

  return (data.web?.results || []).slice(0, limit).map(r => ({
    title:   r.title       || '',
    url:     r.url         || '',
    snippet: r.description || '',
    source:  extractDomain(r.url || '')
  }));
}

// ── TAVILY (AI-native search) ─────────────────────────────────────────────────
async function searchTavily(q, limit) {
  const key = process.env.TAVILY_API_KEY;
  if (!key) throw new Error('TAVILY_API_KEY not set. Get a free key at https://tavily.com');

  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: key,
      query: q,
      max_results: limit,
      search_depth: 'advanced',
      include_answer: false,
      include_raw_content: false
    })
  });
  if (!res.ok) throw new Error(`Tavily error: ${res.status} ${await res.text()}`);
  const data = await res.json();

  return (data.results || []).slice(0, limit).map(r => ({
    title:   r.title   || '',
    url:     r.url     || '',
    snippet: r.content || '',
    source:  extractDomain(r.url || '')
  }));
}

// ── PUBLIC API ────────────────────────────────────────────────────────────────

/**
 * Run a single search query and return normalized results.
 * @param {string} q - Search query string
 * @param {number} limit - Max results to return (default 6)
 * @param {object} opts - Optional { providerOverride, lang }
 * @returns {Promise<Array>} Normalized result objects
 */
async function query(q, limit = 6, opts = {}) {
  const provider = getProvider(opts.providerOverride);
  const lang = opts.lang || 'en';

  switch (provider) {
    case 'wikipedia':  return searchWikipedia(q, limit, lang);
    case 'duckduckgo': return searchDuckDuckGo(q, limit, lang);
    case 'serper':    return searchSerper(q, limit);
    case 'brave':     return searchBrave(q, limit);
    case 'tavily':    return searchTavily(q, limit);
    case 'none':      return [];
    default:
      throw new Error(
        `Unknown SEARCH_PROVIDER: "${provider}". Valid: wikipedia, duckduckgo, serper, brave, tavily, none`
      );
  }
}

/**
 * Run multiple queries in parallel and return deduplicated results.
 * @param {string[]} queries - Array of search query strings
 * @param {number} perQuery - Results per query (default 5)
 * @param {object} opts - Optional { providerOverride, lang }
 * @returns {Promise<Array>} Deduplicated, merged results
 */
async function multiQuery(queries, perQuery = 5, opts = {}) {
  const provider = getProvider(opts.providerOverride);
  if (provider === 'none') return [];

  const batches = await Promise.allSettled(queries.map(q => query(q, perQuery, opts)));
  const all = [];
  const seen = new Set();

  for (const batch of batches) {
    if (batch.status !== 'fulfilled') continue;
    for (const result of batch.value) {
      if (!result.url || seen.has(result.url)) continue;
      seen.add(result.url);
      all.push(result);
    }
  }
  return all;
}

/**
 * Returns whether a search provider is configured and ready.
 * Wikipedia is always ready — no key required.
 */
function isReady(providerOverride) {
  const provider = getProvider(providerOverride);
  if (provider === 'wikipedia')  return true;
  if (provider === 'duckduckgo') return true; // no key needed
  if (provider === 'none')      return false;
  if (provider === 'serper')    return !!process.env.SERPER_API_KEY;
  if (provider === 'brave')     return !!process.env.BRAVE_API_KEY;
  if (provider === 'tavily')    return !!process.env.TAVILY_API_KEY;
  return false;
}

function currentProvider(override) { return getProvider(override); }

module.exports = { query, multiQuery, isReady, currentProvider };
