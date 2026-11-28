import { analyze, describeChange, describeEvent, redactEvent, seconds, summarize, toCsv } from './analysis.js';

const $ = (id) => document.getElementById(id);
let sessions = [];
let events = [];
let analysis = { rows: [], changes: [] };
let loadToken = 0;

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

function rowClass(row) {
  const { type } = row.event;
  const kind = type.startsWith('cookie') || type === 'set-cookie-header' ? 'cookie'
    : type === 'redirect' ? 'redirect'
    : /^(tab|window|nav)-/.test(type) ? 'tab' : '';
  return [kind, row.suspicious && 'suspicious', row.creditChanged && 'changed'].filter(Boolean).join(' ');
}

function renderRows() {
  const onlyAffiliate = $('affiliate-only').checked;
  const visible = analysis.rows.filter((r) => !onlyAffiliate || r.affiliate || r.suspicious);
  $('rows').replaceChildren(...visible.map((row) => {
    const tr = el('tr', null, rowClass(row));
    const e = row.event;
    const holder = row.holders.map((h) => `${h.domain}: ${h.id}${h.basis === 'link' ? ' (inferred from link)' : ''}`);
    const holderCell = el('td');
    holderCell.append(...holder.map((text) => el('div', text)));
    tr.append(
      el('td', seconds(e.dt)),
      el('td', e.type),
      el('td', e.tabId > 0 ? `#${e.tabId}` : ''),
      el('td', describeEvent(e)),
      holderCell,
    );
    return tr;
  }));
}

function renderSummary() {
  const { changes } = analysis;
  $('summary').classList.toggle('changed', changes.length > 0);
  $('summary').replaceChildren(
    el('h2', events.length === 0 ? 'No events' : changes.length === 0 ? 'No credit changes seen' : `Credit changes seen: ${changes.length}`),
    ...changes.map((c) => el('p', describeChange(c))),
  );
}

async function loadEvents() {
  const token = ++loadToken;
  document.body.dataset.loaded = '';
  const id = $('session').value;
  const loaded = id ? await send('events', { sessionId: id }) : [];
  if (token !== loadToken) return;
  events = loaded;
  analysis = analyze(events);
  renderSummary();
  renderRows();
  document.body.dataset.loaded = id || 'none';
}

async function loadSessions() {
  const wanted = $('session').value || new URLSearchParams(location.search).get('session');
  sessions = (await send('sessions')).slice().reverse();
  $('session').replaceChildren(...sessions.map((s) => {
    const state = s.endedAt ? `${s.eventCount} events` : 'recording';
    const option = el('option', `${new Date(s.startedAt).toLocaleString()} · ${s.label || 'unlabeled'} · ${state}`);
    option.value = s.id;
    return option;
  }));
  if (sessions.some((s) => s.id === wanted)) $('session').value = wanted;
  await loadEvents();
}

function exportName(extension) {
  const session = sessions.find((s) => s.id === $('session').value);
  const label = (session?.label || 'session').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'session';
  return `${label}-${session?.id || 'none'}.${extension}`;
}

function download(text, extension, mime) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const link = el('a');
  link.href = url;
  link.download = exportName(extension);
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  $('message').textContent = `Exported ${link.download}${$('raw').checked ? ' with raw values' : ' (redacted)'}`;
}

const exportEvents = () => ($('raw').checked ? events : events.map(redactEvent));

function guarded(action) {
  return async () => {
    $('message').textContent = '';
    try {
      await action();
    } catch (err) {
      $('message').textContent = err.message;
    }
  };
}

$('session').addEventListener('change', guarded(loadEvents));
$('refresh').addEventListener('click', guarded(loadSessions));
$('affiliate-only').addEventListener('change', renderRows);
$('export-json').addEventListener('click', guarded(() => {
  const session = sessions.find((s) => s.id === $('session').value);
  const body = { session, redacted: !$('raw').checked, changes: analysis.changes, events: exportEvents() };
  download(JSON.stringify(body, null, 2), 'json', 'application/json');
}));
$('export-csv').addEventListener('click', guarded(() => download(`﻿${toCsv(exportEvents(), analysis)}`, 'csv', 'text/csv')));
$('copy-summary').addEventListener('click', guarded(async () => {
  await navigator.clipboard.writeText(summarize(analysis.changes));
  $('message').textContent = 'Summary copied';
}));
$('delete').addEventListener('click', guarded(async () => {
  const id = $('session').value;
  if (!id || !confirm('Delete this recording? This cannot be undone.')) return;
  await send('deleteSession', { sessionId: id });
  await loadSessions();
}));

guarded(loadSessions)();
