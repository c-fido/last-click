const express = require('express');
const cookieParser = require('cookie-parser');
const session = require('express-session');
const { page, esc } = require('../lib/views');
const { readOrders, addOrder, resetOrders } = require('../lib/orders');
const { VARIANTS, ATTRIBUTION_MODES, readConfig, writeConfig } = require('../lib/config');

const AFF_COOKIE = 'aff_id';
const AFF_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const COMMISSION_RATE = 0.05;

const PRODUCT = { id: 'ultrabook-14', name: 'UltraBook 14', price: 1000 };

const app = express();
app.use(cookieParser());
app.use(express.urlencoded({ extended: false }));
app.use(session({
  name: 'shop_sid',
  secret: 'testbed-only-not-a-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { sameSite: 'lax' },
}));

function currentAffiliate(req) {
  if (readConfig().attribution === 'server') return req.session.aff || null;
  return req.cookies[AFF_COOKIE] || null;
}

function shopPage(req, title, main) {
  const aff = currentAffiliate(req);
  const { attribution } = readConfig();
  const source = attribution === 'server' ? 'server session' : `${AFF_COOKIE} cookie`;
  return page({
    site: 'shop',
    title: `${title} | TestShop`,
    body: `
<header>
  <a class="brand" href="/product">TestShop</a>
  <a href="/product">Laptops</a>
  <a href="/cart">Cart (${req.session.cartQty || 0})</a>
  <a href="/ledger">Ledger</a>
  <a href="/settings">Settings</a>
</header>
<main>${main}</main>`,
    footer: `<div class="debug" id="debug-bar">testbed debug · credit from ${source}: <b id="debug-aff">${esc(aff || '(none)')}</b></div>`,
  });
}

const money = (n) => `$${n.toFixed(2)}`;

app.get('/landing', (req, res) => {
  const ref = String(req.query.ref || '').trim();
  if (/^[A-Za-z0-9_-]{1,40}$/.test(ref)) {
    if (readConfig().attribution === 'server') {
      req.session.aff = ref;
      console.log(`[shop] session affiliate set to ${ref}`);
    } else {
      res.cookie(AFF_COOKIE, ref, { maxAge: AFF_MAX_AGE_MS, sameSite: 'lax', path: '/' });
      console.log(`[shop] ${AFF_COOKIE} set to ${ref}`);
    }
  }
  res.redirect(302, req.query.next === '/checkout' ? '/checkout' : '/product');
});

app.get('/config', (req, res) => res.json(readConfig()));

app.get('/settings', (req, res) => {
  const config = readConfig();
  const options = (values, selected) => values
    .map((v) => `<option value="${v}"${v === selected ? ' selected' : ''}>${v}</option>`)
    .join('');
  res.send(shopPage(req, 'Settings', `
<div class="card">
  <h1>Testbed settings</h1>
  <form method="post" action="/settings">
    <p><label>Fake Honey hijack variant<br>
      <select name="variant" id="variant">${options(VARIANTS, config.variant)}</select></label></p>
    <p><label>Attribution mode<br>
      <select name="attribution" id="attribution">${options(ATTRIBUTION_MODES, config.attribution)}</select></label></p>
    <button class="btn" id="save-settings">Save</button>
  </form>
  <p class="muted">bgTab: background tab · popup: tiny popup window · iframe: hidden frame on the checkout page · fetch: request from the extension, no tab · sameTab: the checkout tab itself goes through the extension's redirect, like real Honey.<br>
  cookie: credit comes from the aff_id cookie · server: credit is stored in the server session, the browser only holds shop_sid.</p>
</div>
<div class="card">
  <h2>Clear credit</h2>
  <p class="muted">Removes the aff_id cookie and the session affiliate so the next run starts clean.</p>
  <form method="post" action="/settings/clear-credit"><button class="btn secondary" id="clear-credit">Clear credit</button></form>
</div>`));
});

app.post('/settings', (req, res) => {
  const saved = writeConfig({ variant: req.body.variant, attribution: req.body.attribution });
  console.log(`[shop] settings: variant=${saved.variant} attribution=${saved.attribution}`);
  res.redirect(303, '/settings');
});

app.post('/settings/clear-credit', (req, res) => {
  res.clearCookie(AFF_COOKIE, { path: '/' });
  delete req.session.aff;
  res.redirect(303, '/settings');
});

app.get('/', (req, res) => res.redirect('/product'));

app.get('/product', (req, res) => {
  res.send(shopPage(req, PRODUCT.name, `
<div class="card">
  <h1>${PRODUCT.name}</h1>
  <p class="muted">14-inch, 16 GB RAM, 1 TB SSD, all-day battery.</p>
  <p class="price">${money(PRODUCT.price)}</p>
  <form method="post" action="/cart/add">
    <button class="btn" id="add-to-cart">Add to cart</button>
  </form>
</div>`));
});

app.post('/cart/add', (req, res) => {
  req.session.cartQty = (req.session.cartQty || 0) + 1;
  res.redirect(303, '/cart');
});

app.post('/cart/clear', (req, res) => {
  req.session.cartQty = 0;
  res.redirect(303, '/cart');
});

app.get('/cart', (req, res) => {
  const qty = req.session.cartQty || 0;
  const body = qty === 0
    ? `<div class="card"><h1>Your cart is empty</h1><a class="btn" href="/product">Shop laptops</a></div>`
    : `
<div class="card">
  <h1>Cart</h1>
  <table>
    <tr><th>Item</th><th>Qty</th><th>Price</th></tr>
    <tr><td>${PRODUCT.name}</td><td>${qty}</td><td>${money(PRODUCT.price * qty)}</td></tr>
  </table>
  <p style="margin-top:20px; display:flex; gap:10px">
    <a class="btn" id="go-checkout" href="/checkout">Checkout</a>
    <form method="post" action="/cart/clear"><button class="btn secondary">Empty cart</button></form>
  </p>
</div>`;
  res.send(shopPage(req, 'Cart', body));
});

app.get('/checkout', (req, res) => {
  const qty = req.session.cartQty || 0;
  if (qty === 0) return res.redirect('/cart');
  res.send(shopPage(req, 'Checkout', `
<div class="card" id="checkout">
  <h1>Checkout</h1>
  <p>${qty} × ${PRODUCT.name}</p>
  <p class="price">Total: ${money(PRODUCT.price * qty)}</p>
  <p class="muted">Test shop: no payment is taken.</p>
  <form method="post" action="/order">
    <button class="btn" id="place-order">Place order</button>
  </form>
</div>`));
});

app.post('/order', (req, res) => {
  const qty = req.session.cartQty || 0;
  if (qty === 0) return res.redirect(303, '/cart');

  const total = PRODUCT.price * qty;
  const creditedTo = currentAffiliate(req);
  const commission = creditedTo ? +(total * COMMISSION_RATE).toFixed(2) : 0;
  const { variant, attribution } = readConfig();
  const order = addOrder({ item: PRODUCT.name, qty, total, creditedTo, commission, variant, attribution });
  req.session.cartQty = 0;
  console.log(`[shop] order #${order.orderId} credited to ${creditedTo || '(none)'}`);

  res.send(shopPage(req, 'Order placed', `
<div class="card" id="confirmation">
  <h1>Order #${order.orderId} placed</h1>
  <p class="price">${money(total)}</p>
  <p id="credit-line">${creditedTo
    ? `${money(commission)} commission credited to <b>${esc(creditedTo)}</b>.`
    : 'No affiliate credited for this order.'}</p>
  <a class="btn" href="/ledger">View ledger</a>
</div>`));
});

app.get('/ledger', (req, res) => {
  const orders = readOrders();
  const rows = orders.map((o) => {
    const cls = o.creditedTo === 'HONEY' ? 'hijacked' : (o.creditedTo ? '' : 'none');
    return `<tr class="${cls}"><td>#${o.orderId}</td><td>${esc(o.time)}</td><td>${esc(o.variant || '')} / ${esc(o.attribution || '')}</td>
      <td>${money(o.total)}</td><td>${esc(o.creditedTo || '(none)')}</td><td>${money(o.commission)}</td></tr>`;
  }).join('');

  const totals = {};
  for (const o of orders) {
    if (o.creditedTo) totals[o.creditedTo] = (totals[o.creditedTo] || 0) + o.commission;
  }
  const totalRows = Object.entries(totals)
    .map(([aff, sum]) => `<tr class="${aff === 'HONEY' ? 'hijacked' : ''}"><td>${esc(aff)}</td><td>${money(sum)}</td></tr>`)
    .join('');

  res.send(shopPage(req, 'Ledger', `
<div class="card">
  <h1>Commission ledger</h1>
  <table id="ledger">
    <tr><th>Order</th><th>Time</th><th>Variant / mode</th><th>Total</th><th>Credited to</th><th>Commission</th></tr>
    ${rows || '<tr class="none"><td colspan="6">No orders yet</td></tr>'}
  </table>
</div>
<div class="card">
  <h2>Payouts by affiliate</h2>
  <table>${totalRows || '<tr class="none"><td>Nothing paid yet</td></tr>'}</table>
  <form method="post" action="/ledger/reset" style="margin-top:16px">
    <button class="btn secondary" id="reset-ledger">Reset ledger</button>
  </form>
</div>`));
});

app.get('/ledger.json', (req, res) => res.json(readOrders()));

app.post('/ledger/reset', (req, res) => {
  resetOrders();
  console.log('[shop] ledger reset');
  res.redirect(303, '/ledger');
});

module.exports = app;
