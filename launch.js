#!/usr/bin/env node
'use strict';

const { execSync, spawn } = require('child_process');
const fs   = require('fs');
const path = require('path');
const os   = require('os');

// ── ANSI colors (work on Windows Terminal, macOS Terminal, iTerm2) ─────────────
const PU = '\x1b[38;5;141m';
const LP = '\x1b[38;5;183m';
const DG = '\x1b[38;5;240m';
const GR = '\x1b[38;5;245m';
const RD = '\x1b[31m';
const RS = '\x1b[0m';

const p = (line, color = '') => process.stdout.write((color || '') + line + RS + '\n');

// ── SPLASH ────────────────────────────────────────────────────────────────────
process.stdout.write('\x1b[2J\x1b[H'); // clear screen
p('');
p('__________                     __                 __          _____', PU);
p('╲______   ╲_______   ____     │__│  ____   ____ _╱  │_       ╱  _  ╲    ____   ____    ____', PU);
p(' │     ___╱╲_  __ ╲ ╱  _ ╲    │  │_╱ __ ╲_╱ ___╲╲   __╲     ╱  ╱_╲  ╲ _╱ __ ╲ ╱  _ ╲  ╱    ╲', PU);
p(' │    │     │  │ ╲╱(  <_> )   │  │╲  ___╱╲  ╲___ │  │      ╱    │    ╲╲  ___╱(  <_> )│   │  ╲', PU);
p(' │____│     │__│    ╲____╱╱╲__│  │ ╲___  >╲___  >│__│      ╲____│__  ╱ ╲___  >╲____╱ │___│  ╱', PU);
p('                          ╲______│     ╲╱     ╲╱                   ╲╱      ╲╱             ╲╱', LP);
p('');
p('  ──────────────────────────────────────────────────────────────────────────────', DG);
p('                     Brought to you by  Broken Gear Industries', GR);
p('  ──────────────────────────────────────────────────────────────────────────────', DG);
p('');

// ── CHECK .ENV ────────────────────────────────────────────────────────────────
const root    = __dirname;
const envPath = path.join(root, '.env');
const envEx   = path.join(root, '.env.example');

if (!fs.existsSync(envPath)) {
  p('[SETUP] No .env found — creating from template...', LP);
  fs.copyFileSync(envEx, envPath);
  p('');
  p('  ACTION REQUIRED:', PU);
  p('    1. Open the .env file that just appeared');
  p('    2. Add your API key  (Gemini is free: aistudio.google.com)');
  p('    3. Save it, then run LAUNCH again');
  p('');
  try {
    const cmd = os.platform() === 'win32'  ? `notepad "${envPath}"`
              : os.platform() === 'darwin' ? `open -t "${envPath}"`
              : `xdg-open "${envPath}"`;
    execSync(cmd, { stdio: 'ignore' });
  } catch {}
  process.exit(0);
}
p('[OK] .env file found', PU);

// ── OLLAMA ────────────────────────────────────────────────────────────────────
try {
  execSync('ollama --version', { stdio: 'ignore', timeout: 3000 });
  const running = (() => {
    try {
      if (os.platform() === 'win32') {
        return execSync('tasklist', { encoding: 'utf8' }).toLowerCase().includes('ollama');
      }
      execSync('pgrep -x ollama', { stdio: 'ignore' }); return true;
    } catch { return false; }
  })();
  if (running) {
    p('[OK] Ollama already running', PU);
  } else {
    p('[OK] Ollama detected — starting in background...', PU);
    spawn('ollama', ['serve'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  }
} catch {
  p('[--] Ollama not installed — skipping (local models unavailable)', DG);
}

// ── NPM INSTALL ───────────────────────────────────────────────────────────────
p('');
p('[SETUP] Checking dependencies...', GR);
try {
  execSync('npm install --prefer-offline', { cwd: root, stdio: 'inherit' });
} catch {
  try { execSync('npm install', { cwd: root, stdio: 'inherit' }); }
  catch { p('\n[ERROR] npm install failed. Check your internet connection.', RD); process.exit(1); }
}
p('[OK] Dependencies ready', PU);

// ── START SERVER ──────────────────────────────────────────────────────────────
p('');
p('[LAUNCH] Starting AEON...', GR);
p('');

const server = spawn('node', ['server/server.js'], { cwd: root, stdio: 'inherit' });

setTimeout(() => {
  const url = 'http://localhost:3000';
  try {
    const cmd = os.platform() === 'win32'  ? `start ${url}`
              : os.platform() === 'darwin' ? `open ${url}`
              : `xdg-open ${url}`;
    execSync(cmd, { stdio: 'ignore' });
  } catch {}
  p('[OK] Opening in your browser...', PU);
  p('');
  p('  ----------------------------------------', DG);
  p('  [?]  AEON IS RUNNING  ->  http://localhost:3000', PU);
  p('  ----------------------------------------', DG);
  p('');
}, 3000);

server.on('exit', () => process.exit(0));
