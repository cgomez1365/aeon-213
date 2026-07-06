/**
 * AEON 2.1.3 — AI Service (Muscle: Powers all block intelligence)
 *
 * Single interface for all AI calls across every block.
 * Blocks never call any provider directly — they call this service.
 * Switch providers by changing AI_PROVIDER + AI_MODEL in .env via Settings.
 * Changes take effect on the NEXT call — no server restart needed.
 *
 * ── USAGE IN A BLOCK ──────────────────────────────────────────────────────────
 *   const { chat, complete } = require('../../services/ai');
 *   const reply = await chat([{ role: 'user', content: 'Hello' }]);
 *   const reply = await complete('Summarize this: ...', 'You are a summarizer.');
 *
 * ── SUPPORTED PROVIDERS ───────────────────────────────────────────────────────
 *   AI_PROVIDER=openai      → OpenAI (gpt-4o, gpt-4-turbo, etc.)
 *   AI_PROVIDER=anthropic   → Anthropic Claude (claude-sonnet-5, etc.)
 *   AI_PROVIDER=ollama      → Local Ollama (llama3, mistral, phi3, etc.) — FREE, no key
 *   AI_PROVIDER=groq        → Groq Cloud (llama-3.1-70b-versatile, etc.) — very fast
 *   AI_PROVIDER=grok        → xAI Grok (grok-beta, grok-2, etc.)
 *   AI_PROVIDER=gemini      → Google Gemini (gemini-1.5-pro, gemini-1.5-flash, etc.)
 *   AI_PROVIDER=other       → Any OpenAI-compatible endpoint (LM Studio, Together, etc.)
 */

require('dotenv').config();

// Always read live from process.env — Settings hot-reloads these after .env writes
function getProvider() { return (process.env.AI_PROVIDER || 'openai').toLowerCase().trim(); }
function getModel()    { return (process.env.AI_MODEL || '').trim() || DEFAULTS[getProvider()] || 'gpt-4o'; }

// Fallback model per provider — used when AI_MODEL is blank or not set in .env
// Update these when providers deprecate models; users with AI_MODEL set are unaffected
const DEFAULTS = {
  openai:    'gpt-4o',
  anthropic: 'claude-sonnet-5',
  ollama:    'llama3.2',
  groq:      'llama-3.3-70b-versatile',
  grok:      'grok-2',
  gemini:    'gemini-1.5-flash',
  other:     'gpt-4o'
};

// ── OPENAI ────────────────────────────────────────────────────────────────────
async function chatOpenAI(messages, options = {}) {
  const { default: OpenAI } = await import('openai');
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const res = await client.chat.completions.create({
    model: getModel(),
    messages,
    temperature: options.temperature ?? 0.7,
    ...(options.maxTokens ? { max_tokens: options.maxTokens } : {}),
    ...options.extra
  });
  return res.choices[0].message.content;
}

// ── ANTHROPIC ─────────────────────────────────────────────────────────────────
async function chatAnthropic(messages, options = {}) {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const systemMsg = messages.find(m => m.role === 'system');
  const userMessages = messages.filter(m => m.role !== 'system');
  const res = await client.messages.create({
    model: getModel(),
    max_tokens: options.maxTokens ?? 8096,
    system: systemMsg?.content || 'You are AEON, a helpful AI assistant.',
    messages: userMessages
  });
  return res.content[0].text;
}

// ── OLLAMA (LOCAL) ────────────────────────────────────────────────────────────
// Install: https://ollama.com/download → run: ollama pull llama3
// Local models must ALWAYS work: if the configured model isn't installed,
// automatically use the best chat model that IS installed.
async function ollamaInstalledModels(baseUrl) {
  const r = await fetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(3000) });
  if (!r.ok) return [];
  const data = await r.json();
  return (data.models || []).map(m => m.name);
}

function pickOllamaChatModel(installed) {
  // Exclude embedding-only models — anything else can chat
  const chatModels = installed.filter(n =>
    !n.includes('embed') && !n.includes('nomic') && !n.includes('minilm') && !n.includes('mxbai')
  );
  return chatModels[0] || null;
}

// Session-sticky degradation flags — once a failure mode is hit, don't repeat it:
//   _ollamaCpuOnly  → GPU crashed (CUDA/PTX); every GPU attempt kills llama-server
//   _ollamaSmallCtx → OOM; the model's default context wants more RAM than exists
let _ollamaCpuOnly  = false;
let _ollamaSmallCtx = false;

// GPU crash detected → persist OLLAMA_FORCE_CPU=1 to .env so the NEXT launch
// starts Ollama with the GPU hidden (LAUNCH.bat reads this flag). Self-healing:
// the user never has to edit .env by hand. On machines with healthy GPUs this
// never fires and VRAM is used automatically.
function persistOllamaForceCpu() {
  try {
    const fs = require('fs');
    const path = require('path');
    const envPath = path.join(__dirname, '../.env');
    if (!fs.existsSync(envPath)) return;
    let env = fs.readFileSync(envPath, 'utf8');
    if (/^OLLAMA_FORCE_CPU=1/m.test(env)) return; // already set
    if (/^OLLAMA_FORCE_CPU=/m.test(env)) {
      env = env.replace(/^OLLAMA_FORCE_CPU=.*/m, 'OLLAMA_FORCE_CPU=1');
    } else {
      env += '\nOLLAMA_FORCE_CPU=1\n';
    }
    fs.writeFileSync(envPath, env);
    console.warn('[AI] Wrote OLLAMA_FORCE_CPU=1 to .env — next launch starts Ollama in stable CPU mode. Update your GPU driver, then set it back to 0.');
  } catch {}
}

async function chatOllama(messages, options = {}) {
  const baseUrl = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';

  const callOllama = async (model, forceCpu = false, smallCtx = false) => {
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        stream: false,
        options: {
          temperature: options.temperature ?? 0.7,
          ...(options.maxTokens ? { num_predict: options.maxTokens } : {}),
          // num_gpu: 0 = run fully on CPU — used when the GPU driver crashes
          ...(forceCpu ? { num_gpu: 0 } : {}),
          // Cap the context window — some models default to huge contexts whose
          // KV cache needs more RAM than the machine has (OOM on load)
          ...(smallCtx ? { num_ctx: 2048 } : {})
        }
      })
    });
    if (!res.ok) {
      const err = await res.text();
      const e = new Error(`Ollama error: ${err}`);
      e.notFound  = err.includes('not found');
      e.gpuCrash  = /CUDA|0xc0000409|terminated|PTX/i.test(err);
      e.oom       = /out-of-memory|failed to allocate|kv cache/i.test(err);
      throw e;
    }
    const data = await res.json();
    return data.message?.content || data.response || '';
  };

  const wanted = getModel() || 'llama3';
  try {
    return await callOllama(wanted, _ollamaCpuOnly, _ollamaSmallCtx);
  } catch (e) {
    // GPU driver crash (CUDA/PTX) — switch to CPU for the rest of the session
    // so we don't crash llama-server (and pop a Windows error) on every call.
    if (e.gpuCrash) {
      _ollamaCpuOnly = true;
      persistOllamaForceCpu();
      console.warn(`[AI] Ollama GPU crashed (${wanted}) — CPU mode for this session. Update your NVIDIA driver to fix GPU mode.`);
      return await callOllama(wanted, true, _ollamaSmallCtx);
    }
    // Out of memory — the model's context wants more RAM than the machine has.
    // Retry with a capped context; if still OOM, use the smallest installed model.
    if (e.oom) {
      _ollamaSmallCtx = true;
      console.warn(`[AI] Ollama out of memory (${wanted}) — retrying with a 2k context window.`);
      try {
        return await callOllama(wanted, _ollamaCpuOnly, true);
      } catch (e2) {
        if (!e2.oom) throw e2;
        const installed = await ollamaInstalledModels(baseUrl);
        // Prefer known-small models on constrained machines
        const small = ['tinyllama', 'phi3', 'gemma2:2b', 'qwen2.5:0.5b'].map(p =>
          installed.find(n => n.startsWith(p))
        ).find(Boolean) || pickOllamaChatModel(installed.filter(n => !n.startsWith(wanted.split(':')[0])));
        if (!small) throw new Error(`Ollama ran out of memory even with a small context. Close some apps or pull a smaller model: ollama pull phi3`);
        console.warn(`[AI] Still out of memory — falling back to smaller model "${small}".`);
        return await callOllama(small, _ollamaCpuOnly, true);
      }
    }
    if (!e.notFound) throw new Error(`${e.message}. Is Ollama running? Run: ollama serve`);
    // Configured model not installed — use whatever chat model IS installed
    const installed = await ollamaInstalledModels(baseUrl);
    const fallback  = pickOllamaChatModel(installed);
    if (!fallback) {
      throw new Error(
        `Ollama is running but no chat model is installed. ` +
        `Open a terminal and run: ollama pull llama3.2 — then try again. ` +
        `(Configured model "${wanted}" not found.)`
      );
    }
    console.warn(`[AI] Ollama model "${wanted}" not installed — using "${fallback}" instead. Update AI_MODEL in Settings to silence this.`);
    return await callOllama(fallback, _ollamaCpuOnly, _ollamaSmallCtx);
  }
}

// ── GROQ ──────────────────────────────────────────────────────────────────────
// Official SDK: https://github.com/groq/groq-typescript
// Get key: https://console.groq.com → API Keys
// Models: llama-3.3-70b-versatile | llama-3.1-8b-instant | mixtral-8x7b-32768 | gemma2-9b-it
async function chatGroq(messages, options = {}) {
  const Groq = require('groq-sdk');
  const client = new Groq({ apiKey: process.env.GROQ_API_KEY });
  const res = await client.chat.completions.create({
    model: getModel(),
    messages,
    temperature: options.temperature ?? 0.7,
    ...(options.maxTokens ? { max_tokens: options.maxTokens } : {})
  });
  return res.choices[0].message.content;
}

// ── GROK (xAI) ───────────────────────────────────────────────────────────────
// Get key: https://console.x.ai
async function chatGrok(messages, options = {}) {
  const { default: OpenAI } = await import('openai');
  const client = new OpenAI({
    apiKey: process.env.GROK_API_KEY,
    baseURL: 'https://api.x.ai/v1'
  });
  const res = await client.chat.completions.create({
    model: getModel() || 'grok-beta',
    messages,
    temperature: options.temperature ?? 0.7,
    ...(options.maxTokens ? { max_tokens: options.maxTokens } : {})
  });
  return res.choices[0].message.content;
}

// ── GEMINI (Google) ───────────────────────────────────────────────────────────
// Get key: https://aistudio.google.com/app/apikey
async function chatGemini(messages, options = {}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY not set in .env');
  const model = getModel() || 'gemini-1.5-flash';
  const systemMsg = messages.find(m => m.role === 'system');
  const contents = messages
    .filter(m => m.role !== 'system')
    .map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  const body = {
    contents,
    generationConfig: { temperature: options.temperature ?? 0.7, ...(options.maxTokens ? { maxOutputTokens: options.maxTokens } : {}) }
  };
  if (systemMsg) body.systemInstruction = { parts: [{ text: systemMsg.content }] };
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
  );
  if (!res.ok) {
    const err = await res.json();
    throw new Error(`Gemini error: ${err.error?.message || res.statusText}`);
  }
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
}

// ── OTHER (any OpenAI-compatible endpoint) ────────────────────────────────────
// LM Studio, Together AI, OpenRouter, Perplexity, Mistral, Fireworks, etc.
// Set OTHER_BASE_URL in .env to your provider's base URL.
async function chatOther(messages, options = {}) {
  const baseURL = process.env.OTHER_BASE_URL;
  const apiKey  = process.env.OTHER_API_KEY || 'not-needed';
  if (!baseURL) throw new Error('OTHER_BASE_URL not set in .env');
  const { default: OpenAI } = await import('openai');
  const client = new OpenAI({ apiKey, baseURL });
  const res = await client.chat.completions.create({
    model: getModel(),
    messages,
    temperature: options.temperature ?? 0.7,
    ...(options.maxTokens ? { max_tokens: options.maxTokens } : {})
  });
  return res.choices[0].message.content;
}

// ── PUBLIC API ────────────────────────────────────────────────────────────────

/**
 * Send a chat conversation and get a response string.
 * Provider and model are read fresh from process.env on every call.
 * @param {Array<{role: string, content: string}>} messages
 * @param {Object} options - { temperature, maxTokens, extra }
 * @returns {Promise<string>}
 */
async function chat(messages, options = {}) {
  const provider = getProvider();
  switch (provider) {
    case 'openai':    return chatOpenAI(messages, options);
    case 'anthropic': return chatAnthropic(messages, options);
    case 'ollama':    return chatOllama(messages, options);
    case 'groq':      return chatGroq(messages, options);
    case 'grok':      return chatGrok(messages, options);
    case 'gemini':    return chatGemini(messages, options);
    case 'other':     return chatOther(messages, options);
    default:
      throw new Error(
        `Unknown AI_PROVIDER: "${provider}". Valid options: openai, anthropic, ollama, groq, grok, gemini, other`
      );
  }
}

/**
 * Single-prompt shortcut. Wraps chat() with a system message.
 */
async function complete(prompt, systemPrompt = 'You are AEON, a helpful AI assistant.') {
  return chat([
    { role: 'system', content: systemPrompt },
    { role: 'user',   content: prompt }
  ]);
}

/**
 * Returns the currently active provider and model (read live from process.env).
 */
function currentProvider() {
  return { provider: getProvider(), model: getModel() };
}

module.exports = { chat, complete, currentProvider, persistOllamaForceCpu };
