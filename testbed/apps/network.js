const express = require('express');
const cookieParser = require('cookie-parser');
const crypto = require('crypto');
const { page, esc } = require('../lib/views');
const { ORIGINS } = require('../lib/urls');

const app = express();
app.use(cookieParser());

const clicks = [];

app.get('/click', (req, res) => {
  const aff = String(req.query.aff || '').trim();
  const destRaw = String(req.query.dest || `${ORIGINS.shop}/landing`);

  if (!/^[A-Za-z0-9_-]{1,40}$/.test(aff)) {
    return res.status(400).send('Missing or invalid aff parameter');
  }

  let dest;
  try {
    dest = new URL(destRaw);
  } catch {
    return res.status(400).send('Invalid dest');
  }
  if (dest.origin !== ORIGINS.shop) {
    return res.status(400).send('dest must be on the shop');
  }

  const clickId = crypto.randomUUID();
  const click = {
    clickId,
    time: new Date().toISOString(),
    aff,
    ip: req.ip,
    userAgent: req.get('user-agent') || '',
    referer: req.get('referer') || '',
  };
  clicks.push(click);
  console.log(`[network] click ${aff} (referer: ${click.referer || 'none'})`);

  res.cookie('net_click', `${aff}:${clickId}`, {
    maxAge: 30 * 24 * 60 * 60 * 1000,
    sameSite: 'lax',
    path: '/',
  });

  dest.searchParams.set('ref', aff);
  res.redirect(302, dest.toString());
});

// Stand-in for a coupon extension's own redirect (real Honey uses o.honey.io): forwards to the affiliate link.
app.get('/ext', (req, res) => res.redirect(302, req.url.replace(/^\/ext/, '/click')));

app.get('/clicks', (req, res) => {
  res.json(clicks);
});

app.get('/', (req, res) => {
  const rows = clicks
    .slice()
    .reverse()
    .map((c) => `<tr><td>${esc(c.time)}</td><td>${esc(c.aff)}</td><td>${esc(c.referer || '(none)')}</td></tr>`)
    .join('');
  res.send(page({
    site: 'network',
    title: 'AffNet click log',
    body: `
<header><span class="brand">AffNet</span><a href="/clicks">JSON</a></header>
<main>
  <div class="card">
    <h1>Click log</h1>
    <table>
      <tr><th>Time</th><th>Affiliate</th><th>Referer</th></tr>
      ${rows || '<tr><td colspan="3" class="muted">No clicks yet</td></tr>'}
    </table>
  </div>
</main>`,
  }));
});

module.exports = app;
