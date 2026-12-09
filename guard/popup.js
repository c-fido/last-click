const $ = (id) => document.getElementById(id);
let focusedId = location.hash.slice(1);
let focusedAt = 0;
let scrollPending = Boolean(focusedId);
const FOCUS_MAX_AGE_MS = 10000;

async function send(type, data = {}) {
  const reply = await chrome.runtime.sendMessage({ type, ...data });
  if (!reply?.ok) throw new Error(reply?.error || 'No reply from background');
  return reply.result;
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function describeSignal(s) {
  if (s.kind === 'tab') return `Hidden tab (${s.reasons.join(', ')})`;
  if (s.kind === 'frame') return 'Frame inside a page';
  if (s.kind === 'navigation') return s.viaExtension ? "Page sent through a coupon extension's link" : 'Page navigation without a recorded click';
  return `${s.role} cookie ${s.name} ${s.isNew ? 'added' : 'changed'} on ${s.domain}`;
}

function describeAction(a) {
  switch (a.type) {
    case 'tab-stopped': return 'Closed the hidden tab';
    case 'cookie-restored': return `Put ${a.name} back`;
    case 'cookie-removed': return `Removed the added ${a.name}`;
    case 'cookie-failed': return `Couldn't restore ${a.name}: ${a.error}`;
    case 'link-reloaded': return "Reloaded the creator's link";
    case 'reload-failed': return `Couldn't reload the creator's link${a.error ? `: ${a.error}` : ''}`;
    case 'contested': return `Gave up: ${a.reason}`;
    case 'requested-by-user': return 'You asked to restore';
    default: return a.type;
  }
}

function creditItem([shop, credit]) {
  const item = el('div', null, 'item');
  const button = el('button', 'Forget');
  button.addEventListener('click', () => run(() => send('forget', { shop })));
  item.append(
    el('strong', `${shop}: ${credit.affiliateId}`),
    el('div', `${credit.network}, clicked ${new Date(credit.clickedAt).toLocaleString()}`, 'muted'),
    button,
  );
  return item;
}

function incidentItem(incident) {
  const item = el('div', null, `item ${incident.confidence}`);
  item.dataset.id = incident.id;
  item.classList.toggle('focused', incident.id === focusedId);
  item.append(
    el('strong', `${incident.shop}: ${incident.creator} → ${incident.hijacker}`),
    el('div', `${new Date(incident.t).toLocaleString()}, confidence: ${incident.confidence}`, 'muted'),
    ...incident.signals.map((s) => el('div', describeSignal(s))),
    ...incident.actions.map((a) => el('div', describeAction(a), 'action')),
  );
  if (!incident.reloadStartedAt && ['unverified', 'possible'].includes(incident.confidence)) {
    const button = el('button', `Restore ${incident.creator}`, 'restore');
    button.addEventListener('click', () => run(() => send('restore', { incidentId: incident.id })));
    item.append(button);
  }
  return item;
}

async function takeFocus() {
  const { focusIncident } = await chrome.storage.session.get('focusIncident');
  if (!focusIncident || focusIncident.t <= focusedAt || Date.now() - focusIncident.t > FOCUS_MAX_AGE_MS) return;
  focusedId = focusIncident.id;
  focusedAt = focusIncident.t;
  scrollPending = true;
}

async function render() {
  await takeFocus();
  const { credits, incidents, settings, couponExtensions } = await send('state');
  $('coupon').hidden = couponExtensions.length === 0;
  $('coupon').textContent = `Coupon extension detected: ${couponExtensions.map((x) => x.name).join(', ')}`;
  for (const box of document.querySelectorAll('input[name]')) box.checked = settings[box.name];
  const entries = Object.entries(credits);
  $('credits').replaceChildren(...(entries.length ? entries.map(creditItem) : [el('p', 'None yet', 'muted')]));
  $('incidents').replaceChildren(
    ...(incidents.length ? incidents.toReversed().map(incidentItem) : [el('p', 'None', 'muted')]),
  );
  if (scrollPending) {
    scrollPending = false;
    document.querySelector('.item.focused')?.scrollIntoView({ block: 'center' });
  }
}

async function run(action) {
  try {
    await action();
    await render();
    $('error').textContent = '';
  } catch (err) {
    $('error').textContent = err.message;
  }
}

for (const box of document.querySelectorAll('input[name]')) {
  box.addEventListener('change', () => run(() => send('settings', { update: { [box.name]: box.checked } })));
}
$('clear').addEventListener('click', () => run(() => send('clearIncidents')));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' || changes.focusIncident) run(() => {});
});
run(() => {});
