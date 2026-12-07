// The parts of the extension API Guard's logic touches, in memory. Import before any guard/ module.
const event = () => {
  const listeners = [];
  return { addListener: (f) => listeners.push(f), removeListener() {}, fire: (...args) => listeners.forEach((f) => f(...args)) };
};

const onStorageChanged = event();

function storageArea(name) {
  let data = {};
  const onChanged = event();
  return {
    onChanged,
    async get(keys) {
      const list = keys == null ? Object.keys(data) : [keys].flat();
      return structuredClone(Object.fromEntries(list.filter((k) => k in data).map((k) => [k, data[k]])));
    },
    async set(items) {
      const changes = {};
      for (const [key, value] of Object.entries(items)) {
        changes[key] = { oldValue: data[key], newValue: structuredClone(value) };
        data[key] = structuredClone(value);
      }
      onStorageChanged.fire(changes, name);
      onChanged.fire(changes);
    },
    async remove(key) {
      delete data[key];
    },
    async setAccessLevel() {},
    reset() {
      data = {};
    },
  };
}

let jar = [];
const slot = (c) => `${c.domain}|${c.path}|${c.name}`;

export function putCookie({ domain, name, value, path = '/' }) {
  const cookie = {
    domain, path, name, value, hostOnly: true, httpOnly: false, secure: false, sameSite: 'lax', session: false,
    expirationDate: Date.now() / 1000 + 86400, storeId: '0',
  };
  jar = jar.filter((c) => slot(c) !== slot(cookie));
  jar.push(cookie);
  return cookie;
}

export const cookieValue = (domain, name) => jar.find((c) => c.domain === domain && c.name === name)?.value;

export const fake = { activeTabs: [], notifications: [] };

globalThis.chrome = {
  runtime: { id: 'guard-test', getURL: (p) => `chrome-extension://guard-test/${p}` },
  storage: { onChanged: onStorageChanged, local: storageArea('local'), session: storageArea('session') },
  cookies: {
    async getAll({ domain, name }) {
      return structuredClone(jar.filter((c) => (!domain || c.domain.replace(/^\./, '').endsWith(domain))
        && (!name || c.name === name)));
    },
    async set({ url, name, value, path }) {
      return putCookie({ domain: new URL(url).hostname, name, value, path });
    },
    async remove({ url, name }) {
      jar = jar.filter((c) => !(c.domain === new URL(url).hostname && c.name === name));
    },
  },
  tabs: { query: async () => fake.activeTabs },
  notifications: {
    onClicked: event(),
    async create(id, options) { fake.notifications.push({ id, ...options }); },
    clear() {},
  },
};

export function resetChrome() {
  chrome.storage.local.reset();
  chrome.storage.session.reset();
  jar = [];
  fake.activeTabs = [];
  fake.notifications = [];
}
