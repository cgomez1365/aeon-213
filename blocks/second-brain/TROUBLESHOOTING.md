# Second Brain — Troubleshooting

## Second Brain doesn't know about files I uploaded

**Cause:** Files must be indexed before they're searchable. Indexing creates embeddings (numerical fingerprints) for each file. This runs in the background and can take a few minutes.

**Fix:** Wait 1–2 minutes after uploading — indexing runs automatically in the background. If it still doesn't appear, restart AEON (LAUNCH.bat) to trigger a full re-index on boot. Check `data/activity.log` for indexing errors.

---

## "I don't have information about that" for something you know is in your files

**Cause 1:** The file wasn't indexed — see above.

**Cause 2:** The embedding model and query didn't match well. Semantic search depends on phrasing similarity.

**Fix:** Try rephrasing your question. Instead of "what did the document say about X," try "X" directly, or quote a phrase you know is in the document.

---

## Indexing errors / embeddings failing

**Cause:** The embedding model needs an API key (or Ollama running locally). Common errors:
- `No embedding model configured` — no `EMBED_MODEL` or `EMBED_PROVIDER` set
- `401 Unauthorized` — wrong API key
- `model not found` — the model name in Settings doesn't match what the provider has

**Fix:** Go to **Settings → Embedding Model** and verify the provider and model name. For free local embeddings, use Ollama with `nomic-embed-text`. For cloud, Gemini embedding is free.

---

## Indexing keeps restarting / never finishes

**Cause:** A file in `data/files/` is corrupted or too large for the embedding model's context window.

**Fix:** Check `data/activity.log` for repeated errors on the same file. If found, remove that file from `data/files/` and re-index.

---

## Second Brain answers questions about AEON but doesn't know about my specific documents

**Cause:** The context window includes your indexed files, but if there are many files, only the most relevant chunks are included. A very general question may not retrieve your specific document.

**Fix:** Ask more specific questions. Name the document or topic directly: "According to my Blueprint PDF, what are the phases?"

---

## Responses are slow

**Cause:** Second Brain runs a two-step process: embed your question → search → generate answer. Slow responses usually mean the AI provider (not the search) is slow.

**Fix:** Switch to Groq in **Settings → AI Provider** — it's the fastest free option and handles long context well.
