# Deep Research — Troubleshooting

## Research says "via wikipedia" even after switching to DuckDuckGo in Settings

**Cause:** An older version of `blocks/deep-research/config.json` had `"provider": "wikipedia"` hardcoded, overriding Settings.

**Fix:** This is fixed in the current version — `config.json` now uses `""` (blank = follow Settings). If you still see this, check `blocks/deep-research/config.json` and set `"provider": ""`.

---

## DuckDuckGo returns no results / falls back to Wikipedia

**Cause:** DuckDuckGo's HTML endpoint occasionally returns empty results for very technical or niche queries, or if the query triggers their bot detection.

**Fix:** This is automatic — the block falls back to Wikipedia when DDG returns nothing. For better results on niche topics, try Serper (requires a free API key) or rephrase the query.

---

## Research completes but content is very short / low quality

**Cause:** The AI model used for synthesis matters a lot. Ollama on a small model (phi3, llama3.2-1b) will produce weaker synthesis than Groq or Gemini.

**Fix:** In **Settings → AI Provider**, switch to Groq (free, fast) or Gemini (free tier). Deep Research benefits most from larger context models.

---

## "Rate limit exceeded" during research

**Cause:** The search provider or AI provider hit their rate limit. Free tiers have limits per minute/day.

**Fix:** Wait 60 seconds and try again. For heavy research use, add a Serper key (2,500 free searches/month) and use Groq for AI (free, high limits).

---

## Reports list grows too large / slow to load

**Cause:** Every research run saves a report. Over time this can be hundreds of files.

**Fix:** The block shows 30 reports at a time with a "Show more" button. Delete old reports using the trash icon on each card. Reports are stored in `data/research/`.

---

## Report shows "No text extracted" for a URL

**Cause:** The URL returned a PDF, a login wall, a JavaScript-only page, or blocked the scraper.

**Fix:** Copy the relevant text manually and use the Writer block to summarize it, or try a different source URL.
