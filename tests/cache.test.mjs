import assert from "node:assert/strict";
import test from "node:test";

const store = new Map();
const localStorage = {
  get length() {
    return store.size;
  },
  key(index) {
    return [...store.keys()][index] ?? null;
  },
  getItem(key) {
    return store.has(key) ? store.get(key) : null;
  },
  setItem(key, value) {
    store.set(key, String(value));
  },
  removeItem(key) {
    store.delete(key);
  },
  clear() {
    store.clear();
  },
};

globalThis.window = { localStorage };

const {
  addRecentSearch,
  clearRecentSearches,
  getRecentSearches,
  pruneCache,
  readContributions,
  readContributionsAny,
  readProfile,
  readProfileAny,
  writeContributions,
  writeProfile,
} = await import("../assets/js/cache.js");

const TTL = 15 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

function reset() {
  store.clear();
}

function snapshot(login) {
  return { user: { login }, repos: [], events: [], contributions: null };
}

function seed(key, age, data = snapshot(key.split(":").pop())) {
  store.set(key, JSON.stringify({ v: 1, data, fetchedAt: Date.now() - age }));
}

test("readProfile returns only entries within the TTL", () => {
  reset();
  writeProfile("TestUser", snapshot("testuser"));

  const fresh = readProfile("testuser", TTL);
  assert.ok(fresh);
  assert.ok(fresh.age < TTL);
  assert.equal(fresh.data.user.login, "testuser");
  assert.equal(readProfile("TESTUSER", TTL).data.user.login, "testuser");

  seed("gitwrap:v1:profile:staleuser", 3 * HOUR);
  assert.equal(readProfile("staleuser", TTL), null);

  const stale = readProfileAny("staleuser");
  assert.ok(stale);
  assert.ok(stale.age >= 3 * HOUR);
  assert.equal(stale.data.user.login, "staleuser");
});

test("readContributions returns only entries within the TTL", () => {
  reset();
  writeContributions("testuser", { total: 9, days: [] });
  assert.equal(readContributions("testuser", 60 * 60 * 1000).data.total, 9);

  seed("gitwrap:v1:contrib:testuser", 2 * HOUR, { total: 4, days: [] });
  assert.equal(readContributions("testuser", 60 * 60 * 1000), null);
  assert.equal(readContributionsAny("testuser").data.total, 4);
});

test("entries older than seven days are pruned on read and by pruneCache", () => {
  reset();
  seed("gitwrap:v1:profile:ancient", 8 * 24 * HOUR);
  assert.equal(readProfileAny("ancient"), null);
  assert.equal(store.has("gitwrap:v1:profile:ancient"), false);

  seed("gitwrap:v1:profile:old", 8 * 24 * HOUR);
  seed("gitwrap:v1:profile:kept", HOUR);
  store.set("gitwrap:v1:recent", JSON.stringify(["kept"]));

  pruneCache();
  assert.equal(store.has("gitwrap:v1:profile:old"), false);
  assert.equal(store.has("gitwrap:v1:profile:kept"), true);
  assert.equal(store.has("gitwrap:v1:recent"), true);
});

test("recent searches are normalized, deduped, and capped", () => {
  reset();
  addRecentSearch("Ada", 3);
  addRecentSearch("grace", 3);
  addRecentSearch("ADA", 3);
  addRecentSearch("linus", 3);

  assert.deepEqual(getRecentSearches(3), ["linus", "ada", "grace"]);
  assert.deepEqual(getRecentSearches(2), ["linus", "ada"]);

  clearRecentSearches();
  assert.deepEqual(getRecentSearches(3), []);
});

test("malformed cache entries are ignored", () => {
  reset();
  store.set("gitwrap:v1:profile:broken", "{not json");
  store.set("gitwrap:v1:profile:shape", JSON.stringify({ data: {} }));
  store.set("gitwrap:v1:profile:empty", JSON.stringify({ fetchedAt: Date.now(), data: null }));

  assert.equal(readProfileAny("broken"), null);
  assert.equal(readProfileAny("shape"), null);
  assert.equal(readProfileAny("empty"), null);
});
