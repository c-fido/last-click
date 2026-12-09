// Reruns the end-to-end proof in report/: Guard's result matrix and the Logger exports.
// Usage: node scripts/harness.js [all|matrix|logger] [--out <dir>]
// Uses Puppeteer's Chrome for Testing. CHROME=<path> picks another build; extensions are
// loaded with CDP Extensions.loadUnpacked, since branded Chrome 137+ ignores --load-extension.
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const puppeteer = require('puppeteer');

const root = path.join(__dirname, '..');
const CREATOR = 'http://creator.localhost:3001';
const SHOP = 'http://shop.localhost:3003';
const SHOP_API = 'http://127.0.0.1:3003';
const PORTS = [3001, 3002, 3003];
const VARIANTS = ['bgTab', 'popup', 'iframe', 'fetch', 'sameTab'];
const MODES = ['cookie', 'server'];
const RESPONSES = {
  none: { stopTab: false, restoreCookie: false, reloadLink: false, strict: false },
  stop: { stopTab: true, restoreCookie: false, reloadLink: false, strict: false },
  cookie: { stopTab: false, restoreCookie: true, reloadLink: false, strict: false },
  reload: { stopTab: false, restoreCookie: false, reloadLink: true, strict: false },
  all: { stopTab: true, restoreCookie: true, reloadLink: true, strict: false },
};
const BROWSE_MS = 2000; // time on the shop before checkout, as in the recorded runs
const GUARD_SETTLE_MS = 6000; // reload delay + reload + load wait, with room to spare
const WAIT_MS = 20000;

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

function portInUse(port) {
  return new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
  });
}

async function startTestbed() {
  if (!fs.existsSync(path.join(root, 'testbed', 'node_modules'))) {
    throw new Error('Run "npm install" in testbed/ first');
  }
  for (const port of PORTS) {
    if (await portInUse(port)) throw new Error(`Port ${port} is in use. Stop the testbed first: the harness runs its own copy`);
  }
  // A scratch copy, so the harness never touches your ledger or settings.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'last-click-testbed-'));
  fs.cpSync(path.join(root, 'testbed'), dir, {
    recursive: true,
    filter: (src) => !/[\\/](node_modules|data|config\.json)$/.test(src),
  });
  fs.symlinkSync(path.join(root, 'testbed', 'node_modules'), path.join(dir, 'node_modules'), 'junction');
  const server = spawn(process.execPath, ['server.js'], { cwd: dir, stdio: 'ignore' });

  const until = Date.now() + WAIT_MS;
  while (Date.now() < until) {
    const ready = await Promise.all(PORTS.map(portInUse));
    if (ready.every(Boolean)) return { stop: () => { server.kill(); fs.rmSync(dir, { recursive: true, force: true }); } };
    await sleep(100);
  }
  server.kill();
  throw new Error('Testbed did not start');
}

async function configure(variant, attribution) {
  const res = await fetch(`${SHOP_API}/settings`, {
    method: 'POST',
    body: new URLSearchParams({ variant, attribution }),
    redirect: 'manual',
  });
  if (res.status !== 303) throw new Error(`Testbed settings failed: ${res.status}`);
}

async function launch(extensions) {
  const browser = await puppeteer.launch({
    headless: true,
    pipe: true,
    enableExtensions: true,
    executablePath: process.env.CHROME || undefined,
    defaultViewport: { width: 1300, height: 950 },
  });
  const ids = {};
  for (const name of extensions) {
    const { id } = await browser.installExtension(path.join(root, name));
    ids[name] = id;
    if (name !== 'fake-honey') {
      await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().startsWith(`chrome-extension://${id}/`));
    }
  }
  return { browser, ids };
}

// An extension page of the given extension, for talking to its service worker.
async function extensionPage(browser, id, file = 'popup.html') {
  const page = await browser.newPage();
  await page.goto(`chrome-extension://${id}/${file}`);
  return page;
}

async function send(page, type, data = {}) {
  const reply = await page.evaluate((message) => chrome.runtime.sendMessage(message), { type, ...data });
  if (!reply?.ok) throw new Error(`${type}: ${reply?.error || 'no reply'}`);
  return reply.result;
}

async function clickAndWait(page, selector) {
  await Promise.all([page.waitForNavigation({ timeout: WAIT_MS }), page.click(selector)]);
}

const clicks = {
  creator: (page) => clickAndWait(page, '#creator-link'),
  async twoCreators(page) {
    await clickAndWait(page, '#creator-link');
    await sleep(BROWSE_MS);
    await page.goto(CREATOR);
    await clickAndWait(page, '#creator-link-2');
  },
  async background(page) {
    const key = process.platform === 'darwin' ? 'Meta' : 'Control';
    await page.keyboard.down(key);
    await page.click('#creator-link');
    await page.keyboard.up(key);
    await sleep(1000);
  },
};

async function checkout(page, { click = clicks.creator, findCoupons = true } = {}) {
  await page.goto(CREATOR);
  await click(page);
  await page.goto(`${SHOP}/product`);
  await clickAndWait(page, '#add-to-cart');
  await sleep(BROWSE_MS);
  await page.goto(`${SHOP}/checkout`);
  await page.bringToFront();
  if (!findCoupons) return;
  await page.waitForSelector('#fake-honey-find', { timeout: WAIT_MS });
  await page.click('#fake-honey-find');
  await page.waitForSelector('#fake-honey-panel[data-state="done"]', { timeout: WAIT_MS });
}

async function placeOrder(page) {
  await page.bringToFront();
  await clickAndWait(page, '#place-order');
  const orders = await (await fetch(`${SHOP_API}/ledger.json`)).json();
  return orders.at(-1)?.creditedTo ?? '(none)';
}

async function guardRun(variant, mode, responses) {
  await configure(variant, mode);
  const { browser, ids } = await launch(['fake-honey', 'guard']);
  try {
    const settings = await extensionPage(browser, ids.guard);
    await send(settings, 'settings', { update: RESPONSES[responses] });
    await settings.close();
    const page = await browser.newPage();
    await checkout(page);
    await sleep(GUARD_SETTLE_MS);
    return { paid: await placeOrder(page), version: await browser.version() };
  } finally {
    await browser.close();
  }
}

async function runMatrix(out) {
  const rows = [];
  let version = '';
  let failed = 0;
  for (const mode of MODES) {
    for (const variant of VARIANTS) {
      const row = { run: `${variant}/${mode}` };
      for (const responses of Object.keys(RESPONSES)) {
        const result = await guardRun(variant, mode, responses);
        row[responses] = result.paid;
        version = result.version;
      }
      // The two columns that must hold: no responses lets HONEY win, all responses keep CREATOR123.
      const ok = row.none === 'HONEY' && row.all === 'CREATOR123';
      if (!ok) failed++;
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${JSON.stringify(row)}`);
      rows.push(row);
    }
  }
  const major = version.match(/\/(\d+)\./)?.[1] ?? 'unknown';
  const file = path.join(out, 'captures', `guard-matrix-chrome${major}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(rows, null, 2)}\n`);
  console.log(`${version}: wrote ${path.relative(root, file)}`);
  return failed;
}

const LOGGER_RUNS = [
  ...MODES.flatMap((mode) => VARIANTS.map((variant) => ({ name: `${variant}-${mode}`, variant, mode, paid: 'HONEY' }))),
  { name: 'control-cookie', mode: 'cookie', findCoupons: false, paid: 'CREATOR123', changes: 0 },
  { name: 'control-server', mode: 'server', findCoupons: false, paid: 'CREATOR123', changes: 0 },
  { name: 'ctrl-click-cookie', mode: 'cookie', findCoupons: false, click: clicks.background, paid: 'CREATOR123', changes: 0 },
  { name: 'two-creators-cookie', mode: 'cookie', findCoupons: false, click: clicks.twoCreators, paid: 'CREATOR456' },
];

async function waitForFile(file) {
  const until = Date.now() + WAIT_MS;
  while (!fs.existsSync(file)) {
    if (Date.now() > until) throw new Error(`No download: ${file}`);
    await sleep(100);
  }
}

async function loggerRun(run, out) {
  await configure(run.variant || 'bgTab', run.mode);
  const { browser, ids } = await launch(['fake-honey', 'logger']);
  const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'last-click-downloads-'));
  try {
    const ext = await extensionPage(browser, ids.logger);
    const page = await browser.newPage();
    const label = `testbed-${run.name}`;
    await send(ext, 'start', { label });
    await checkout(page, run);
    const paid = await placeOrder(page);
    await send(ext, 'stop');
    const session = (await send(ext, 'sessions')).at(-1);

    const cdp = await browser.target().createCDPSession();
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
    await ext.goto(`chrome-extension://${ids.logger}/timeline.html?session=${session.id}`);
    await ext.bringToFront();
    await ext.waitForSelector(`body[data-loaded="${session.id}"]`, { timeout: WAIT_MS });
    await ext.click('#affiliate-only');
    for (const type of ['json', 'csv']) {
      await ext.click(`#export-${type}`);
      const saved = path.join(downloads, `${label}-${session.id}.${type}`);
      await waitForFile(saved);
      fs.copyFileSync(saved, path.join(out, 'captures', `${label}.${type}`));
    }
    await ext.screenshot({ path: path.join(out, 'screenshots', `${label}.png`) });

    const { changes } = JSON.parse(fs.readFileSync(path.join(out, 'captures', `${label}.json`), 'utf8'));
    const ok = paid === run.paid && (run.changes == null || changes.length === run.changes);
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: paid ${paid}, ${changes.length} credit changes`);
    return ok;
  } finally {
    await browser.close();
    fs.rmSync(downloads, { recursive: true, force: true });
  }
}

async function ruleTests() {
  const { browser, ids } = await launch(['logger']);
  try {
    const page = await extensionPage(browser, ids.logger, 'tests.html');
    await page.waitForSelector('body[data-total]', { timeout: WAIT_MS });
    const { passed, total } = await page.evaluate(() => ({ ...document.body.dataset }));
    const ok = passed === total;
    console.log(`${ok ? 'ok  ' : 'FAIL'} logger/tests.html: ${passed} / ${total} affiliate rule tests passed`);
    return ok;
  } finally {
    await browser.close();
  }
}

async function runLogger(out) {
  fs.mkdirSync(path.join(out, 'captures'), { recursive: true });
  fs.mkdirSync(path.join(out, 'screenshots'), { recursive: true });
  let failed = (await ruleTests()) ? 0 : 1;
  for (const run of LOGGER_RUNS) {
    if (!(await loggerRun(run, out))) failed++;
  }
  return failed;
}

async function main() {
  const args = process.argv.slice(2);
  const outAt = args.indexOf('--out');
  const out = path.resolve(outAt >= 0 ? args.splice(outAt, 2)[1] : path.join(root, 'report'));
  const suite = args[0] || 'all';
  if (!['all', 'matrix', 'logger'].includes(suite)) throw new Error(`Unknown suite "${suite}". Use all, matrix or logger`);

  const testbed = await startTestbed();
  let failed = 0;
  try {
    if (suite !== 'matrix') failed += await runLogger(out);
    if (suite !== 'logger') failed += await runMatrix(out);
  } finally {
    testbed.stop();
  }
  console.log(failed ? `${failed} check(s) failed` : 'All checks passed');
  process.exitCode = failed ? 1 : 0;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
