# Roam Block — Troubleshooting Guide

Every error below was hit during real setup. Each has a plain-English cause and exact fix.

---

## Cloud Sync (Supabase)

### "Could not reach the internet" on connection test

**Cause:** You pasted the **Direct connection** string (`db.xxxx.supabase.co`). That address is IPv6-only and doesn't work on most home networks or mobile hotspots.

**Fix:** In Supabase → top bar → **Connect** → tab: **Session pooler** → copy that string (it contains `pooler.supabase.com`). Replace `[YOUR-PASSWORD]` with your database password.

---

### "Your connection string still contains [YOUR-PASSWORD]"

**Cause:** You copied the string as-is without replacing the placeholder.

**Fix:** Replace `[YOUR-PASSWORD]` (brackets and all) with your actual database password. If you forgot it: Supabase → **Settings → Database → Reset database password**.

---

### Password accepted but sync still fails — special characters

**Cause:** Passwords containing `@`, `#`, `$`, `?`, `/`, or `!` break the connection string format unless encoded.

**Fix:** AEON fixes this automatically — it tries the original password and a URL-encoded version. If it still fails, reset your database password in Supabase and choose a simpler one (letters and numbers only).

---

### "You pasted the anon (public) key — file storage needs the service_role key"

**Cause:** Supabase gives you two keys that look identical. The `anon` key is public-safe; the `service_role` key can write to storage. You pasted the wrong one.

**Fix:** Supabase → **Project Settings → API** → scroll to **Project API keys** → click **Reveal** next to `service_role` → copy that one. Do **not** use the `anon`/`public` key for this field.

---

### "Row violates row-level security policy"

**Cause:** Same as above — anon key used where service_role is required.

**Fix:** See previous entry.

---

### Project URL rejected / auto-stripped

**Cause:** You copied the URL from the **API panel** which includes `/rest/v1/` at the end. AEON only needs the bare project URL.

**Fix:** AEON strips this automatically. If you see an error, make sure the URL starts with `https://` and contains your project ref (e.g., `https://abcdefghij.supabase.co`). Everything after `.co` is removed.

---

### Brackets `[...]` kept around password

**Cause:** The Supabase connection string template wraps the password placeholder in brackets: `:[YOUR-PASSWORD]@`. Some users remove the text but keep the brackets.

**Fix:** AEON strips brackets automatically. If `[MyPassword123]` is pasted, AEON converts it to `MyPassword123` before connecting.

---

## Remote Access (Cloudflare Tunnel)

### "Tunnel did not produce a URL within 30 seconds"

**Cause:** Internet connection is slow or blocked, or cloudflared.exe is still downloading.

**Fix:** Check your internet connection and try again. The download is ~60MB (one-time).

---

### URL changes every time the tunnel restarts

**Cause:** Quick tunnels (zero account) generate a new random URL on each start. This is by design.

**Fix (permanent URL):** Set up a **named tunnel** — requires a free Cloudflare account + a domain you own. Then go to Cloudflare Zero Trust → Tunnels. AEON will support this in a future update.

**Workaround:** Keep AEON running and don't restart the tunnel. Or use Railway (Host panel) for a permanent URL that works even when your computer is off.

---

### Tunnel starts but can't be reached from phone

**Cause:** Most likely a firewall blocking outbound connections, or the tunnel process exited silently.

**Fix:** Check the Roam block — if the status pill shows "not running," restart the tunnel. If on a work/school network, those networks often block Cloudflare tunnels; try a home network or mobile hotspot.

---

## Cloud Host (Railway)

### Required workflow — do this in order

1. Set up Cloud Sync (Supabase) and run **Sync now** on your local AEON first
2. Go to railway.app → Sign up (free, no credit card) → New Project → Empty Project → Project Settings → Tokens → New Token → copy it
3. Paste token into Roam → Host panel → Save → Deploy
4. Wait 2–5 minutes for build log to finish — URL appears in the log and the panel when done
5. Open the cloud URL → Roam → enter your Supabase credentials → Sync Now

After any future redeploy: Supabase auto-configures from saved environment variables. You only need to hit **Sync** to refresh data.

---

### "You must be authenticated to view this" (was Fly.io)

**Cause:** AEON previously used Fly.io for cloud hosting. Fly.io requires a credit card even on the free tier, and their API tokens reject requests without billing set up.

**Fix:** AEON now uses Railway instead. If you see this error from an old deploy, start fresh — paste a new Railway token and deploy.

---

### "Multiple services found. Please specify a service via the `--service` flag"

**Cause:** Your Railway project has more than one service. This happens when previous failed deploy attempts each created a new service.

**Fix:** Go to railway.app → your project → delete all services except one (the active one). Then click Redeploy in AEON. AEON saves the service ID after the first successful deploy so this only affects the very first run.

---

### "Service not found" when redeploying

**Cause:** The saved service ID no longer matches — usually because you generated a new Railway token that points to a different project, or the service was deleted.

**Fix:** AEON's Host panel → clear the token field → paste a fresh token for the correct Railway project → Save → Deploy. AEON will auto-detect and save the new service ID from the build log.

---

### Deploy log says "✓ Deployed" but the cloud AEON shows a blank slate

**Cause:** Railway containers start with an empty filesystem — your local data files are not included in the deploy. The cloud AEON needs to pull data from Supabase.

**Fix:** Visit your cloud URL → Roam → enter Supabase credentials → Sync Now. Everything populates immediately.

**Note:** After any Railway redeploy, Supabase credentials auto-load from environment variables (no re-entry needed). Just hit Sync.

---

### Cloud URL not showing up after deploy

**Cause:** The deploy finished but Railway hadn't assigned a domain yet, or the domain command returned an error message that AEON couldn't parse.

**Fix:** Go to railway.app → your project → click the service → Settings → Networking → Generate Domain. Copy the `*.up.railway.app` URL. You can paste it into your browser directly — AEON will show it on the next status refresh.

---

### "Could not find a Windows build of the Railway CLI"

**Cause:** AEON downloads the Railway CLI automatically on first deploy. This error means the GitHub release asset naming changed.

**Fix:** Restart AEON (re-runs the download with the latest release). If it persists, report the issue — a code update is needed.

---

### Redeploy from AEON's panel doesn't push code changes to Railway

**Cause:** The Railway dashboard "Redeploy" button restarts the container with the existing code — it does not push new code. Only AEON's local "Redeploy" button uploads fresh code via `railway up`.

**Fix:** Always use AEON's **Redeploy (update cloud copy)** button in the Host panel when you want code changes to go live. Use Railway's Redeploy button only to restart the existing container.

---

### Cloud AEON at railway.app wakes slowly (first visit delay)

**Cause:** Railway's free tier can suspend idle services. The first request wakes it — this takes 10–30 seconds.

**Fix:** Normal behavior. Subsequent visits are instant. If you use it daily it stays warm.

---

## AI Helper (Screenshot / Vision)

### "Your current AI provider cannot see images"

**Cause:** Groq, Ollama, and some other providers don't support image uploads. The assistant falls back through Gemini → OpenAI → Anthropic looking for a vision-capable key.

**Fix:** Add a Gemini API key in Settings (free tier, no billing required). The helper will use it for screenshots and your main provider for everything else.

---

### Screenshot uploaded but answer is wrong / ignores the image

**Cause:** The AI model is reading the image but may be an older version with weaker vision.

**Fix:** In Settings, switch to `gemini-2.5-flash` or `gpt-4o` — both have strong vision. The helper always tries your configured model first.

---

## General

### Block removed from folder but still shows in sidebar

**Cause:** Server cached the block list at boot.

**Fix:** Restart AEON (close the window and run LAUNCH.bat again). The sidebar rebuilds dynamically from live block folders.

---

### "The pg package is not installed"

**Cause:** A new dependency was added and `npm install` hasn't run yet.

**Fix:** Close AEON and run `LAUNCH.bat` — it runs `npm install` automatically before starting the server.

---

### Sync shows 0 files after setup

**Cause:** First sync after setup may show all files as "unchanged" if the journal is pre-populated. Or the scan excluded files it shouldn't have.

**Fix:** Check `data/roam/journal.json` — if it exists and is large, the journal was restored from a previous sync. This is correct behavior. Force a full push by deleting `journal.json`, then running sync again (AEON will treat everything as "new local" and push it all).
