const $ = (id) => document.getElementById(id);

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
  if (s.kind === 'navigation') return 'Page navigation without a recorded click';
  return `${s.role} cookie ${s.name} ${s.isNew ? 'added' : 'changed'} on ${s.domain}`;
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
  item.append(
    el('strong', `${incident.shop}: ${incident.creator} → ${incident.hijacker}`),
    el('div', `${new Date(incident.t).toLocaleString()}, confidence: ${incident.confidence}`, 'muted'),
    ...incident.signals.map((s) => el('div', describeSignal(s))),
  );
  return item;
}

async function render() {
  const { credits, incidents, couponExtensions } = await send('state');
  $('coupon').hidden = couponExtensions.length === 0;
  $('coupon').textContent = `Coupon extension detected: ${couponExtensions.map((x) => x.name).join(', ')}`;
  const entries = Object.entries(credits);
  $('credits').replaceChildren(...(entries.length ? entries.map(creditItem) : [el('p', 'None yet', 'muted')]));
  $('incidents').replaceChildren(
    ...(incidents.length ? incidents.toReversed().map(incidentItem) : [el('p', 'None', 'muted')]),
  );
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

$('clear').addEventListener('click', () => run(() => send('clearIncidents')));
chrome.storage.onChanged.addListener(() => run(() => {}));
run(() => {});
