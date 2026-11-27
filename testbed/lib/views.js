function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const THEMES = {
  creator: { accent: '#6b3fa0', font: 'Georgia, serif', bg: '#faf7f2' },
  network: { accent: '#2f6f4f', font: 'Consolas, monospace', bg: '#f3f6f4' },
  shop: { accent: '#1f5fbf', font: 'Segoe UI, Arial, sans-serif', bg: '#f5f7fb' },
};

function page({ site, title, body, footer = '' }) {
  const t = THEMES[site];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: ${t.font}; background: ${t.bg}; color: #1d1d1f; }
  header { background: ${t.accent}; color: #fff; padding: 14px 24px; display: flex; gap: 24px; align-items: center; }
  header a { color: #fff; text-decoration: none; opacity: .9; }
  header .brand { font-weight: 700; font-size: 1.2rem; margin-right: auto; }
  main { max-width: 760px; margin: 32px auto; padding: 0 16px; }
  .card { background: #fff; border-radius: 10px; padding: 24px; box-shadow: 0 1px 4px rgba(0,0,0,.08); margin-bottom: 20px; }
  .btn { display: inline-block; background: ${t.accent}; color: #fff; border: 0; border-radius: 6px;
         padding: 10px 18px; font-size: 1rem; cursor: pointer; text-decoration: none; }
  .btn.secondary { background: #888; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #e5e5e5; }
  tr.hijacked td { background: #fde8e8; color: #9b1c1c; font-weight: 600; }
  tr.none td { color: #777; }
  .debug { position: fixed; left: 0; right: 0; bottom: 0; background: #222; color: #9fe39f;
           font: 12px Consolas, monospace; padding: 6px 12px; }
  .price { font-size: 1.4rem; font-weight: 700; }
  .muted { color: #666; }
</style>
</head>
<body>
${body}
${footer}
</body>
</html>`;
}

module.exports = { esc, page };
