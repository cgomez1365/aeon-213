/**
 * AEON 2.1.3 — Shared Frontend Utilities
 *
 * This file is loaded by every block's index.html.
 * It provides helper functions so blocks don't repeat the same boilerplate.
 *
 * AVAILABLE GLOBALLY:
 *   AEON.api(path, options)  — fetch wrapper for API calls
 *   AEON.toast(msg, type)    — show a notification (success/error/info)
 *   AEON.loading(show)       — show/hide a loading indicator
 *   AEON.nav(blockName)      — navigate to another block
 *   AEON.settings()          — get current settings from server
 *   AEON.sidebar(active)     — build the sidebar nav with active state
 *   AEON.capList(items, mapFn, shown, moreFn) — render a list capped at `shown`
 *                              items with a "Show more" button (prevents
 *                              infinite scrolling as data grows)
 */

// Inject help button + modal styles once DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  // Styles (injected once — idempotent)
  if (!document.getElementById('aeon-help-styles')) {
    const s = document.createElement('style');
    s.id = 'aeon-help-styles';
    s.textContent = `
      .aeon-help-backdrop{position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:9000;}
      .aeon-help-panel{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);
        width:min(680px,92vw);max-height:80vh;background:var(--surface);
        border:1px solid var(--border2);border-radius:var(--radius);
        display:flex;flex-direction:column;z-index:9001;box-shadow:0 12px 48px rgba(0,0,0,.6);}
      .aeon-help-head{display:flex;align-items:center;justify-content:space-between;
        padding:14px 18px;border-bottom:1px solid var(--border);font-weight:600;font-size:14px;}
      .aeon-help-body{overflow-y:auto;padding:18px 22px;font-size:13px;line-height:1.7;color:var(--text-dim);}
      .aeon-help-body h1,.aeon-help-body h2{color:var(--text);font-size:15px;margin:20px 0 6px;border-bottom:1px solid var(--border);padding-bottom:4px;}
      .aeon-help-body h3{color:var(--text);font-size:13px;margin:14px 0 4px;}
      .aeon-help-body hr{border:none;border-top:1px solid var(--border);margin:16px 0;}
      .aeon-help-body code{background:var(--surface2);padding:1px 5px;border-radius:3px;font-family:var(--mono);font-size:12px;color:var(--accent);}
      .aeon-help-body strong{color:var(--text);}
      .aeon-help-body a{color:inherit;text-decoration:none;pointer-events:none;cursor:text;}
      .aeon-help-body p{margin:2px 0;}
      .aeon-help-body br{display:block;margin:6px 0;content:"";}
    `;
    document.head.appendChild(s);
  }
  // Defer help button injection so blocks that build DOM in render() have time to run
  setTimeout(() => window.AEON?._injectHelpBtn(), 120);
});

window.AEON = {

  // ── API HELPER ─────────────────────────────────────────────────────────────
  // Makes API calls to /api/* and returns parsed JSON.
  // Handles errors uniformly — always throws on non-2xx.
  async api(path, options = {}) {
    const url = path.startsWith('/') ? path : `/api/${path}`;
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...options.headers },
      credentials: 'include',
      ...options,
      body: options.body && typeof options.body === 'object' && !(options.body instanceof FormData)
        ? JSON.stringify(options.body)
        : options.body
    });

    if (!res.ok) {
      let err;
      try { err = await res.json(); }
      catch { err = { error: `HTTP ${res.status}` }; }
      throw new Error(err.error || err.message || `Request failed: ${res.status}`);
    }

    const text = await res.text();
    return text ? JSON.parse(text) : {};
  },

  // ── CAPPED LIST ────────────────────────────────────────────────────────────
  // Standard compaction for every block: render only the first `shown` items,
  // then a "Show more" button that calls the named global function to expand.
  //   AEON.capList(drafts, d => `<div>...</div>`, shownDrafts, 'moreDrafts')
  capList(items, mapFn, shown, moreFnName, step = 30) {
    const html = items.slice(0, shown).map(mapFn).join('');
    const remaining = items.length - shown;
    if (remaining <= 0) return html;
    return html + `<button class="btn btn-ghost" style="margin:6px auto;display:block;font-size:11px;"
      onclick="${moreFnName}()">Show ${Math.min(step, remaining)} more (${remaining} remaining)</button>`;
  },

  // ── TOAST NOTIFICATIONS ────────────────────────────────────────────────────
  // Shows a small notification in the bottom-right corner.
  // type: 'success' | 'error' | 'info' | 'warn'
  toast(message, type = 'info', duration = 3500) {
    let container = document.getElementById('aeon-toasts');
    if (!container) {
      container = document.createElement('div');
      container.id = 'aeon-toasts';
      Object.assign(container.style, {
        position: 'fixed', bottom: '24px', right: '24px',
        display: 'flex', flexDirection: 'column', gap: '8px',
        zIndex: '9999', pointerEvents: 'none'
      });
      document.body.appendChild(container);
    }

    const colors = {
      success: '#4caf50', error: '#f44336',
      warn: '#ffc107', info: '#7c6aff'
    };

    const toast = document.createElement('div');
    toast.textContent = message;
    Object.assign(toast.style, {
      background: '#16161f',
      border: `1px solid ${colors[type] || colors.info}`,
      borderLeft: `3px solid ${colors[type] || colors.info}`,
      color: '#e0e0e0',
      padding: '10px 16px',
      borderRadius: '4px',
      fontSize: '13px',
      maxWidth: '320px',
      opacity: '0',
      transition: 'opacity 0.2s ease',
      pointerEvents: 'auto'
    });

    container.appendChild(toast);
    requestAnimationFrame(() => { toast.style.opacity = '1'; });
    setTimeout(() => {
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 200);
    }, duration);
  },

  // ── LOADING STATE ──────────────────────────────────────────────────────────
  // Shows/hides a spinner overlay. Call with true to show, false to hide.
  loading(show) {
    let overlay = document.getElementById('aeon-loading');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'aeon-loading';
      overlay.innerHTML = '<div class="spinner"></div>';
      Object.assign(overlay.style, {
        position: 'fixed', inset: '0',
        background: 'rgba(10,10,15,0.7)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        zIndex: '8888', display: 'none'
      });
      document.body.appendChild(overlay);
    }
    overlay.style.display = show ? 'flex' : 'none';
  },

  // ── NAVIGATION ─────────────────────────────────────────────────────────────
  nav(blockName) {
    window.location.href = `/blocks/${blockName}`;
  },

  // ── GET SETTINGS ───────────────────────────────────────────────────────────
  async settings() {
    try { return await this.api('/api/settings'); }
    catch { return {}; }
  },

  // ── HELP MODAL ─────────────────────────────────────────────────────────────
  // Fetches TROUBLESHOOTING.md for the current block and renders it in a modal.
  // Called automatically on DOMContentLoaded — injects a ? button into .page-title.
  async openHelp(blockName) {
    // Remove any existing modal
    document.getElementById('aeon-help-modal')?.remove();

    const data = await this.api(`/api/help/${blockName}`).catch(() => ({ found: false }));

    const body = data.found
      ? this._renderMd(data.markdown)
      : `<p style="color:var(--text-dim)">No troubleshooting guide found for <b>${blockName}</b> yet.</p>`;

    const modal = document.createElement('div');
    modal.id = 'aeon-help-modal';
    modal.innerHTML = `
      <div class="aeon-help-backdrop" onclick="document.getElementById('aeon-help-modal').remove()"></div>
      <div class="aeon-help-panel">
        <div class="aeon-help-head">
          <span>📖 Troubleshooting — ${blockName}</span>
          <button class="btn btn-ghost" style="padding:2px 8px;" onclick="document.getElementById('aeon-help-modal').remove()">✕</button>
        </div>
        <div class="aeon-help-body">${body}</div>
      </div>`;
    document.body.appendChild(modal);
  },

  // Minimal markdown → HTML (headings, bold, inline code, hr, paragraphs)
  _renderMd(md) {
    return md
      .split('\n')
      .reduce((acc, line) => {
        if (/^### /.test(line)) return acc + `<h3>${line.slice(4)}</h3>`;
        if (/^## /.test(line))  return acc + `<h2>${line.slice(3)}</h2>`;
        if (/^# /.test(line))   return acc + `<h1>${line.slice(2)}</h1>`;
        if (/^---+$/.test(line.trim())) return acc + '<hr>';
        const inline = line
          .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
          .replace(/`([^`]+)`/g, '<code>$1</code>');
        return acc + (line.trim() === '' ? '<br>' : `<p>${inline}</p>`);
      }, '');
  },

  // Auto-inject help button — called once on DOMContentLoaded
  _injectHelpBtn() {
    const match = location.pathname.match(/^\/blocks\/([a-z0-9-]+)/);
    if (!match) return;
    const block = match[1];
    const titleEl = document.querySelector('.page-title');
    if (!titleEl) return;
    titleEl.style.display = 'flex';
    titleEl.style.alignItems = 'center';
    titleEl.style.gap = '10px';
    const btn = document.createElement('button');
    btn.title = 'Troubleshooting guide';
    btn.className = 'btn btn-ghost';
    btn.style.cssText = 'margin-left:auto;font-size:13px;padding:4px 10px;flex-shrink:0;';
    btn.innerHTML = '📖 Help';
    btn.onclick = () => AEON.openHelp(block);
    titleEl.appendChild(btn);
  },

  _openMobileNav() {
    document.querySelector('.aeon-sidebar')?.classList.add('open');
    document.getElementById('aeon-sidebar-backdrop')?.classList.add('open');
    document.body.style.overflow = 'hidden';
  },

  _closeMobileNav() {
    document.querySelector('.aeon-sidebar')?.classList.remove('open');
    document.getElementById('aeon-sidebar-backdrop')?.classList.remove('open');
    document.body.style.overflow = '';
  },

  // ── BUILD SIDEBAR NAV ──────────────────────────────────────────────────────
  // Returns the sidebar HTML including the mobile topbar and backdrop.
  // Both are part of the template so they survive every block render() call.
  sidebar(active) {
    Promise.all([
      fetch('/api/blocks').then(r => r.json()),
      fetch('/api/health').then(r => r.json())
    ]).then(([blocks, health]) => {
        const name = health.aeonName || 'AEON';
        const el = document.getElementById('aeon-sidebar-nav');
        if (el) {
          el.innerHTML = blocks.map(b => `
            <a href="/blocks/${b.name}" class="nav-item ${active === b.name ? 'active' : ''}"
               onclick="AEON._closeMobileNav()">
              <span class="icon">${b.icon}</span>
              ${b.label}
            </a>
          `).join('');
        }
        document.querySelectorAll('.aeon-brand-name').forEach(el => el.textContent = name);
      })
      .catch(() => {});

    return `
      <!-- Mobile: fixed top bar — hidden on desktop via CSS -->
      <div class="aeon-topbar">
        <button class="aeon-hamburger" aria-label="Open menu" onclick="AEON._openMobileNav()">
          <span></span><span></span><span></span>
        </button>
        <span class="aeon-topbar-logo aeon-brand-name">AEON</span>
      </div>

      <!-- Mobile: backdrop behind open drawer -->
      <div class="aeon-sidebar-backdrop" onclick="AEON._closeMobileNav()"></div>

      <aside class="aeon-sidebar">
        <div class="aeon-logo">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <div>
              <div class="name aeon-brand-name">AEON</div>
              <div class="version">v2.1.3</div>
            </div>
            <!-- Mobile only: close button inside drawer -->
            <button class="aeon-close-btn" onclick="AEON._closeMobileNav()" title="Close menu">✕</button>
          </div>
        </div>
        <div id="aeon-sidebar-nav">
          <div style="font-size:11px;color:var(--text-muted);padding:8px 12px;">Loading...</div>
        </div>
      </aside>
    `;
  }
};
