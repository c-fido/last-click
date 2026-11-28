const statusEl = document.getElementById('status');
const countEl = document.getElementById('count');
const labelEl = document.getElementById('label');
const toggleEl = document.getElementById('toggle');
const errorEl = document.getElementById('error');

async function send(type, data = {}) {
  const reply = await chrome.runtime.sendMessage({ type, ...data });
  if (!reply?.ok) throw new Error(reply?.error || 'No reply from background');
  return reply.result;
}

function render({ recording, eventCount }) {
  const active = Boolean(recording?.active);
  statusEl.textContent = active ? 'Recording' : 'Not recording';
  statusEl.classList.toggle('recording', active);
  countEl.textContent = active
    ? `${eventCount} events${recording.label ? ` · ${recording.label}` : ''}`
    : '';
  toggleEl.textContent = active ? 'Stop recording' : 'Start recording';
  toggleEl.classList.toggle('stop', active);
  labelEl.disabled = active;
}

async function refresh() {
  try {
    render(await send('status'));
  } catch (err) {
    errorEl.hidden = false;
    errorEl.textContent = err.message;
  }
}

toggleEl.addEventListener('click', async () => {
  toggleEl.disabled = true;
  errorEl.hidden = true;
  try {
    const { recording } = await send('status');
    render(recording?.active ? await send('stop') : await send('start', { label: labelEl.value.trim() }));
  } catch (err) {
    errorEl.hidden = false;
    errorEl.textContent = err.message;
  } finally {
    toggleEl.disabled = false;
  }
});

document.getElementById('open-timeline').addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('timeline.html') });
});

refresh();
setInterval(refresh, 1000);
