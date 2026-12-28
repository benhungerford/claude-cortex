'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const SERVER = path.join(__dirname, '..', '..', 'mcp-servers', 'cortex-vault');

// These checks write to the vault they are given, so they refuse the vault
// Cortex is set up to use, and anything inside or around it.
function requireVaultCopy(dir) {
  if (!dir || !fs.existsSync(dir)) {
    throw new Error('Pass the folder of a COPY of your vault.');
  }
  const copy = fs.realpathSync(dir);
  let live = null;
  try {
    const config = path.join(os.homedir(), '.claude', 'cortex', 'config.json');
    live = fs.realpathSync(JSON.parse(fs.readFileSync(config, 'utf8')).vault_path);
  } catch {
    // No configured vault on this machine.
  }
  const holds = (a, b) => a === b || b.startsWith(a + path.sep);
  if (live && (holds(copy, live) || holds(live, copy))) {
    throw new Error(`${dir} is your live vault. Copy it somewhere else and pass the copy.`);
  }
  return copy;
}

module.exports = { SERVER, requireVaultCopy };
