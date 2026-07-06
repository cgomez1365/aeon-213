# Memory Block — Troubleshooting

## Cards show walls of text / can't see individual entries

**Cause:** An older version used `max-height` to clip cards, which showed ~5 lines. The current version uses `-webkit-line-clamp: 2` for clean 2-line previews.

**Fix:** This is fixed in the current version. Click any card to expand it and see the full content.

---

## Memory card won't expand on click

**Cause:** The click handler only fires on the card body — clicking directly on a button inside the card (edit, delete) doesn't toggle expansion.

**Fix:** Click on the text area of the card, not on the action buttons. This is intentional — button clicks do their own action without toggling the card open.

---

## Search returns no results for something you know is there

**Cause:** Search matches against the memory title and content text. Tags are not currently searchable by keyword.

**Fix:** Try a word you know is in the body of the memory, not just the title. Search is case-insensitive.

---

## "Show more" button appears but clicking it doesn't load more

**Cause:** JavaScript error during the `loadMore()` call, usually a network issue.

**Fix:** Refresh the page. If the issue persists, open F12 → Console and look for the error.

---

## Memory saved from another block (e.g. Deep Research) doesn't appear immediately

**Cause:** The Memory block caches its list on load. Cross-block saves go through the API correctly but the UI isn't auto-refreshed.

**Fix:** Refresh the Memory block page to see newly added items.

---

## All memories disappeared

**Cause:** The `data/memory/` directory was deleted or the files were moved.

**Fix:** Check `data/memory/` — each memory is a `.json` file. If you have Roam/Supabase sync set up, you can pull them back with a sync.
