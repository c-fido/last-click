const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'config.json');

const VARIANTS = ['bgTab', 'popup', 'iframe', 'fetch', 'sameTab'];
const ATTRIBUTION_MODES = ['cookie', 'server'];
const DEFAULTS = { variant: 'bgTab', attribution: 'cookie' };

function readConfig() {
  try {
    const saved = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return {
      variant: VARIANTS.includes(saved.variant) ? saved.variant : DEFAULTS.variant,
      attribution: ATTRIBUTION_MODES.includes(saved.attribution) ? saved.attribution : DEFAULTS.attribution,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

function writeConfig(update) {
  const next = { ...readConfig() };
  if (VARIANTS.includes(update.variant)) next.variant = update.variant;
  if (ATTRIBUTION_MODES.includes(update.attribution)) next.attribution = update.attribution;
  fs.writeFileSync(FILE, JSON.stringify(next, null, 2) + '\n');
  return next;
}

module.exports = { VARIANTS, ATTRIBUTION_MODES, readConfig, writeConfig };
