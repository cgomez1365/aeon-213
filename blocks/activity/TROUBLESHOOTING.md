# Activity Block — Troubleshooting

## Nothing shows in the activity log

**Cause:** The log file (`data/activity.log`) is empty or doesn't exist yet.

**Fix:** Use other blocks first — every AI call, file upload, memory save, and search is logged automatically. Come back after a few actions.

---

## Log shows thousands of entries / loads slowly

**Cause:** The log rotates automatically at 5,000 entries. If you imported a large dataset or ran batch research, entries can fill up quickly.

**Fix:** This is normal. The block shows the most recent entries first. Older entries are trimmed automatically — nothing important is lost, just older audit trail.

---

## Search returns no results

**Cause:** The search matches against the log text exactly. Timestamps, block names, and action types are all searchable.

**Fix:** Try shorter search terms. Example: search `memory` to see all Memory block activity, or `error` to find failures.

---

## Entries say "unknown block"

**Cause:** An older version of the server logged actions before block names were captured.

**Fix:** These entries are harmless. New actions will log correctly. You can clear old entries if needed by stopping AEON and emptying `data/activity.log`.

---

## Activity log is not updating in real time

**Cause:** The block fetches on load — it does not live-stream updates.

**Fix:** Refresh the page to see new entries. Pull-to-refresh is planned.
