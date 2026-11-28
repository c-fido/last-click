import {
  logEvent,
  startRecording,
  stopRecording,
  getStatus,
  listSessions,
  getEvents,
  deleteSession,
} from './shared/eventStore.js';
import { watchCookies, affiliateCookieSnapshot } from './shared/cookieWatcher.js';
import { watchTabs } from './shared/tabWatcher.js';
import { watchRequests } from './shared/requestWatcher.js';
import { watchExtensions, extensionSnapshot } from './shared/extensionWatcher.js';

watchCookies();
watchTabs();
watchRequests();
watchExtensions();

async function setBadge(active) {
  await chrome.action.setBadgeBackgroundColor({ color: '#c62828' });
  await chrome.action.setBadgeText({ text: active ? 'REC' : '' });
}

getStatus().then((s) => setBadge(Boolean(s.recording?.active)));

const handlers = {
  async start({ label = '' }) {
    const [extensions, affiliateCookies] = await Promise.all([extensionSnapshot(), affiliateCookieSnapshot()]);
    await startRecording(label);
    await logEvent('session-start', {
      label,
      userAgent: navigator.userAgent,
      extensions,
      affiliateCookies,
    });
    await setBadge(true);
    return getStatus();
  },

  async stop() {
    await logEvent('session-stop');
    await stopRecording();
    await setBadge(false);
    return getStatus();
  },

  status: () => getStatus(),
  sessions: () => listSessions(),
  events: ({ sessionId }) => getEvents(sessionId),
  deleteSession: ({ sessionId }) => deleteSession(sessionId),
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handler = handlers[message?.type];
  if (!handler || sender.id !== chrome.runtime.id) return false;
  Promise.resolve()
    .then(() => handler(message))
    .then(
      (result) => sendResponse({ ok: true, result }),
      (err) => sendResponse({ ok: false, error: String(err?.message || err) }),
    );
  return true;
});
