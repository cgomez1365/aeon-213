/**
 * AEON 2.1.3 — Block Auto-Loader (Brain Stem)
 *
 * This file scans the /blocks/ directory and auto-registers every block's
 * routes with Express. You never manually import blocks — just drop a folder
 * in /blocks/ with a routes.js and it gets mounted automatically.
 *
 * BLOCK CONTRACT (what every block folder must contain):
 *   blocks/
 *   └── your-block/
 *       ├── manifest.json   ← identity, metadata, required permissions
 *       ├── routes.js       ← Express router exported as module.exports
 *       └── index.html      ← UI served at /blocks/your-block
 *
 * MOUNT PATTERN:
 *   Block "files" gets its API mounted at:  /api/files/*
 *   Block "files" gets its UI served at:    /blocks/files  (index.html)
 *
 * TO ADD A NEW BLOCK:
 *   1. Create a folder in /blocks/
 *   2. Add manifest.json, routes.js, index.html
 *   3. Restart the server — it auto-discovers and mounts
 *   4. Add the block to settings/settings.json → blocks section
 *   5. Add permissions to rules/rules.json → blocks section
 */

const fs = require('fs');
const path = require('path');

const BLOCKS_DIR = path.join(__dirname, '../blocks');

function loadBlocks(app) {
  const blockNames = fs.readdirSync(BLOCKS_DIR).filter(name => {
    return fs.statSync(path.join(BLOCKS_DIR, name)).isDirectory();
  });

  console.log(`\n[AEON] Discovered ${blockNames.length} blocks:`);

  blockNames.forEach(blockName => {
    const blockPath = path.join(BLOCKS_DIR, blockName);
    const routesFile = path.join(blockPath, 'routes.js');
    const manifestFile = path.join(blockPath, 'manifest.json');
    const indexFile = path.join(blockPath, 'index.html');

    // Validate manifest exists
    if (!fs.existsSync(manifestFile)) {
      console.warn(`  ⚠  [${blockName}] Missing manifest.json — skipping`);
      return;
    }

    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    console.log(`  ✓  [${blockName}] v${manifest.version || '?'} — ${manifest.description || ''}`);

    // Mount API routes if routes.js exists
    if (fs.existsSync(routesFile)) {
      try {
        const router = require(routesFile);
        app.use(`/api/${blockName}`, (req, res, next) => {
          req.blockName = blockName;
          next();
        }, router);
      } catch (e) {
        console.error(`  ✗  [${blockName}] Failed to load routes.js:`, e.message);
      }
    }

    // Serve index.html for UI route
    if (fs.existsSync(indexFile)) {
      app.get(`/blocks/${blockName}`, (req, res) => {
        res.sendFile(indexFile);
      });
    }
  });

  console.log('');
  return blockNames;
}

module.exports = { loadBlocks };
