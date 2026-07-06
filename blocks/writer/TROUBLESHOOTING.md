# Writer Block — Troubleshooting

## Undo / Redo buttons are grayed out

**Cause:** Undo history is built from the moment you start typing or open a draft. A fresh new draft with no edits has nothing to undo.

**Fix:** Start typing — the undo button activates after your first change. For existing drafts, the history starts fresh each time you open them (prior sessions' history is not stored).

---

## Ctrl+Z doesn't undo

**Cause:** The keyboard shortcut is handled by a `keydown` listener on the textarea. If focus is somewhere else (a button, the draft list), the shortcut won't fire.

**Fix:** Click inside the text editor area first, then use Ctrl+Z. The shortcut only works when the editor has focus.

---

## AI actions (Improve, Expand, etc.) do nothing / spinner never stops

**Cause:** The AI provider isn't configured or the request timed out.

**Fix:** Check **Settings → AI Provider** and verify your key and model are set. If using Ollama, make sure it's running (system tray). Large documents can take 30–60 seconds with slower models.

---

## "Improve" rewrites my whole document when I only selected a paragraph

**Cause:** Text selection is read from the textarea's `selectionStart`/`selectionEnd`. If the selection was lost before clicking the button (e.g., clicking the button unfocused the textarea), the full text is used.

**Fix:** Select text, then immediately click the action button without clicking anywhere else first. The "✂️ Selection active" hint appears below the toolbar when a selection is detected.

---

## Draft deleted but still shows in the list

**Cause:** The list isn't refreshed after delete in some edge cases.

**Fix:** Refresh the page. The draft is deleted from disk — it won't reappear.

---

## Draft list is empty but I saved drafts before

**Cause:** Drafts are stored in `data/drafts/` as `.json` files. If the folder was cleared or AEON was moved to a new directory, drafts won't be found.

**Fix:** Check `data/drafts/` — if the files are there, they'll appear. If you have Roam/Supabase sync set up, you can restore them with a sync pull.

---

## Critique panel doesn't show / amber panel missing

**Cause:** Critique uses the same AI endpoint but returns feedback instead of rewriting. If the AI call fails silently, nothing appears.

**Fix:** Check the browser console (F12) for errors. Make sure your AI model supports longer responses — critique prompts are more verbose than simple rewrites.
