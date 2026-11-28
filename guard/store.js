const MERGE_MS = 5000;
const MAX_INCIDENTS = 200;

let queue = Promise.resolve();

export function serialize(task) {
  const run = queue.then(task);
  queue = run.catch((err) => console.error('[guard]', err));
  return run;
}

async function read(key, fallback) {
  return (await chrome.storage.local.get(key))[key] ?? fallback;
}

export const getCredits = () => read('credits', {});
export const setCredits = (credits) => chrome.storage.local.set({ credits });
export const getIncidents = () => read('incidents', []);
export const clearIncidents = () => chrome.storage.local.set({ incidents: [] });

export function confidence(signals) {
  if (signals.some((s) => s.kind === 'tab' || s.kind === 'frame')) return 'high';
  if (signals.some((s) => s.kind === 'navigation')) return 'unverified';
  if (signals.some((s) => s.kind === 'cookie' && s.role === 'shop')) return 'high';
  return 'possible';
}

const identity = (s) => [s.kind, s.tabId, s.slot, s.claimed].join('|');

export async function addSignal(shop, credit, signal) {
  const incidents = await getIncidents();
  let incident = incidents.findLast((i) => i.shop === shop
    && i.creator === credit.affiliateId
    && Math.abs(signal.t - i.lastT) <= MERGE_MS);

  if (!incident) {
    incident = {
      id: crypto.randomUUID(),
      shop,
      creator: credit.affiliateId,
      hijacker: signal.claimed,
      t: signal.t,
      lastT: signal.t,
      signals: [],
    };
    incidents.push(incident);
  }

  if (incident.signals.some((s) => identity(s) === identity(signal))) return;
  incident.signals.push(signal);
  incident.lastT = Math.max(incident.lastT, signal.t);
  incident.confidence = confidence(incident.signals);
  await chrome.storage.local.set({ incidents: incidents.slice(-MAX_INCIDENTS) });
}
