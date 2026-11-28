const RECORDING_KEY = 'recording';
const SESSIONS_KEY = 'sessions';
const eventsKey = (sessionId) => `events:${sessionId}`;

let queue = Promise.resolve();
let recordingCache;

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[RECORDING_KEY]) {
    recordingCache = changes[RECORDING_KEY].newValue || null;
  }
});

function enqueue(task) {
  const run = queue.then(task);
  queue = run.catch((err) => console.error('[eventStore]', err));
  return run;
}

async function read(key, fallback) {
  const stored = await chrome.storage.local.get(key);
  return stored[key] ?? fallback;
}

async function getRecording() {
  if (recordingCache === undefined) recordingCache = await read(RECORDING_KEY, null);
  return recordingCache;
}

export function logEvent(type, data = {}) {
  const t = Date.now();
  return enqueue(async () => {
    const recording = await getRecording();
    if (!recording?.active) return;
    const key = eventsKey(recording.sessionId);
    const events = await read(key, []);
    events.push({ ...data, seq: events.length + 1, t, dt: t - recording.startedAt, type });
    await chrome.storage.local.set({ [key]: events });
  });
}

export function startRecording(label = '') {
  return enqueue(async () => {
    const current = await getRecording();
    if (current?.active) return current;

    const startedAt = Date.now();
    const sessionId = String(startedAt);
    const recording = { active: true, sessionId, startedAt, label };
    const sessions = await read(SESSIONS_KEY, []);
    sessions.push({ id: sessionId, label, startedAt, endedAt: null, eventCount: 0 });

    recordingCache = recording;
    await chrome.storage.local.set({
      [RECORDING_KEY]: recording,
      [SESSIONS_KEY]: sessions,
      [eventsKey(sessionId)]: [],
    });
    return recording;
  });
}

export function stopRecording() {
  return enqueue(async () => {
    const recording = await getRecording();
    if (!recording?.active) return null;

    const events = await read(eventsKey(recording.sessionId), []);
    const sessions = await read(SESSIONS_KEY, []);
    const entry = sessions.find((s) => s.id === recording.sessionId);
    if (entry) {
      entry.endedAt = Date.now();
      entry.eventCount = events.length;
    }

    const stopped = { ...recording, active: false };
    recordingCache = stopped;
    await chrome.storage.local.set({ [RECORDING_KEY]: stopped, [SESSIONS_KEY]: sessions });
    return stopped;
  });
}

export async function getStatus() {
  const recording = await getRecording();
  const eventCount = recording?.active ? (await read(eventsKey(recording.sessionId), [])).length : 0;
  return { recording, eventCount };
}

export function listSessions() {
  return read(SESSIONS_KEY, []);
}

export function getEvents(sessionId) {
  return read(eventsKey(sessionId), []);
}

export function deleteSession(sessionId) {
  return enqueue(async () => {
    const recording = await getRecording();
    if (recording?.active && recording.sessionId === sessionId) throw new Error('Stop recording first');
    const sessions = (await read(SESSIONS_KEY, [])).filter((s) => s.id !== sessionId);
    await chrome.storage.local.set({ [SESSIONS_KEY]: sessions });
    await chrome.storage.local.remove(eventsKey(sessionId));
  });
}
