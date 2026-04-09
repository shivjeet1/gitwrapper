const PREFIX = "gitwrap:v1:";
const PROFILE_PREFIX = `${PREFIX}profile:`;
const CONTRIB_PREFIX = `${PREFIX}contrib:`;
const RECENT_KEY = `${PREFIX}recent`;
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;

function storage() {
  try {
    const store = window.localStorage;
    const probe = `${PREFIX}probe`;
    store.setItem(probe, "1");
    store.removeItem(probe);
    return store;
  } catch {
    return null;
  }
}

function readJSON(key) {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJSON(key, value) {
  const store = storage();
  if (!store) return false;
  try {
    store.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function remove(key) {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(key);
  } catch {
    /* storage can be unavailable in private mode */
  }
}

function readEntry(prefix, login) {
  const key = `${prefix}${String(login).toLowerCase()}`;
  const entry = readJSON(key);
  if (!entry || typeof entry.fetchedAt !== "number" || !entry.data) return null;

  const age = Date.now() - entry.fetchedAt;
  if (age > MAX_AGE) {
    remove(key);
    return null;
  }

  return {
    data: entry.data,
    fetchedAt: entry.fetchedAt,
    age,
  };
}

function readWithin(prefix, login, ttl) {
  const entry = readEntry(prefix, login);
  return entry && entry.age <= ttl ? entry : null;
}

export function readProfile(login, ttl) {
  return readWithin(PROFILE_PREFIX, login, ttl);
}

export function readProfileAny(login) {
  return readEntry(PROFILE_PREFIX, login);
}

export function writeProfile(login, data) {
  return writeJSON(`${PROFILE_PREFIX}${String(login).toLowerCase()}`, {
    v: 1,
    data,
    fetchedAt: Date.now(),
  });
}

export function readContributions(login, ttl) {
  return readWithin(CONTRIB_PREFIX, login, ttl);
}

export function readContributionsAny(login) {
  return readEntry(CONTRIB_PREFIX, login);
}

export function writeContributions(login, data) {
  return writeJSON(`${CONTRIB_PREFIX}${String(login).toLowerCase()}`, {
    v: 1,
    data,
    fetchedAt: Date.now(),
  });
}

export function getRecentSearches(limit = 5) {
  const list = readJSON(RECENT_KEY);
  if (!Array.isArray(list)) return [];
  return list.filter((item) => typeof item === "string").slice(0, limit);
}

export function addRecentSearch(login, limit = 5) {
  const normalized = String(login).toLowerCase();
  const list = [normalized, ...getRecentSearches(limit).filter((item) => item !== normalized)].slice(0, limit);
  writeJSON(RECENT_KEY, list);
  return list;
}

export function clearRecentSearches() {
  remove(RECENT_KEY);
}

export function pruneCache() {
  const store = storage();
  if (!store) return;

  try {
    for (let index = store.length - 1; index >= 0; index -= 1) {
      const key = store.key(index);
      if (!key || !key.startsWith(PREFIX) || key === RECENT_KEY) continue;

      const entry = readJSON(key);
      if (!entry || typeof entry.fetchedAt !== "number" || Date.now() - entry.fetchedAt > MAX_AGE) {
        store.removeItem(key);
      }
    }
  } catch {
    /* storage can be unavailable in private mode */
  }
}
