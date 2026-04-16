import assert from "node:assert/strict";
import test from "node:test";

import { ApiError, computeLanguageStats, computeRepoStats, createApi } from "../assets/js/api.js";

const rateHeaders = {
  "x-ratelimit-limit": "60",
  "x-ratelimit-remaining": "59",
  "x-ratelimit-reset": "2000000000",
};

function jsonResponse(body, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function fixtureFetch(overrides = {}) {
  return async (url) => {
    if (overrides[url]) return overrides[url]();
    if (url.endsWith("/users/test")) {
      return jsonResponse(
        {
          login: "test",
          name: "Test User",
          avatar_url: "https://avatars.githubusercontent.com/u/1?v=4",
          html_url: "https://github.com/test",
          bio: "Hello",
          company: "Acme",
          location: "Earth",
          blog: "example.com",
          twitter_username: "test",
          followers: 12,
          following: 3,
          public_repos: 1,
          created_at: "2020-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
          hireable: true,
          type: "User",
        },
        { headers: rateHeaders },
      );
    }
    if (url.includes("/users/test/repos?")) {
      return jsonResponse(
        [
          {
            id: 10,
            name: "demo",
            full_name: "test/demo",
            html_url: "https://github.com/test/demo",
            description: "A demo",
            language: "JavaScript",
            stargazers_count: 42,
            forks_count: 7,
            updated_at: "2026-01-02T00:00:00Z",
            pushed_at: "2026-01-03T00:00:00Z",
            archived: false,
            fork: false,
            topics: ["demo"],
            size: 100,
            default_branch: "main",
          },
        ],
        { headers: rateHeaders },
      );
    }
    if (url.includes("/users/test/events/public")) {
      return jsonResponse(
        [
          {
            id: "1",
            type: "PushEvent",
            created_at: "2026-01-03T00:00:00Z",
            repo: { name: "test/demo" },
            payload: { ref: "refs/heads/main", head: "abcdef1234567" },
          },
        ],
        { headers: rateHeaders },
      );
    }
    if (url.includes("contrib.test/test")) {
      return jsonResponse(
        {
          total: { lastYear: 5 },
          contributions: [
            { date: "2026-01-02", count: 2, level: 2 },
            { date: "2026-01-03", count: 3, level: 3 },
          ],
        },
        { headers: { "access-control-allow-origin": "*" } },
      );
    }
    throw new Error(`Unexpected URL: ${url}`);
  };
}

test("fetchBundle normalizes profile, repos, events, contributions, and rate", async () => {
  const api = createApi({
    apiBase: "https://api.test",
    contribApi: "https://contrib.test",
    fetchImpl: fixtureFetch(),
  });

  const bundle = await api.fetchBundle("test");

  assert.equal(bundle.user.login, "test");
  assert.equal(bundle.user.name, "Test User");
  assert.equal(bundle.user.followers, 12);
  assert.equal(bundle.user.hireable, true);
  assert.equal(bundle.repos.length, 1);
  assert.equal(bundle.repos[0].fullName, "test/demo");
  assert.equal(bundle.repos[0].stars, 42);
  assert.equal(bundle.events.length, 1);
  assert.equal(bundle.events[0].repoName, "test/demo");
  assert.equal(bundle.contributions.total, 5);
  assert.equal(bundle.contributions.days.length, 2);
  assert.deepEqual(bundle.rate, { limit: 60, remaining: 59, resetAt: 2_000_000_000_000 });
  assert.deepEqual(bundle.warnings, []);
});

test("403 without exposed rate headers is forbidden, not a rate limit", async () => {
  const api = createApi({
    apiBase: "https://api.test",
    fetchImpl: async () =>
      jsonResponse({ message: "Forbidden" }, { status: 403, headers: { "access-control-allow-origin": "*" } }),
  });

  await assert.rejects(api.fetchUser("test"), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.kind, "forbidden");
    assert.equal(error.resetAt, null);
    return true;
  });
  assert.equal(api.getRate(), null);
});

test("403 with remaining zero is classified as a rate limit", async () => {
  const api = createApi({
    apiBase: "https://api.test",
    fetchImpl: async () =>
      jsonResponse(
        { message: "API rate limit exceeded" },
        {
          status: 403,
          headers: {
            "x-ratelimit-limit": "60",
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": "2000000000",
          },
        },
      ),
  });

  await assert.rejects(api.fetchUser("test"), (error) => {
    assert.equal(error.kind, "rate-limit");
    assert.equal(error.remaining, 0);
    assert.equal(error.resetAt, 2_000_000_000_000);
    return true;
  });
  assert.deepEqual(api.getRate(), { limit: 60, remaining: 0, resetAt: 2_000_000_000_000 });
});

test("404 becomes a not-found error", async () => {
  const api = createApi({
    apiBase: "https://api.test",
    fetchImpl: async () => jsonResponse({ message: "Not Found" }, { status: 404 }),
  });

  await assert.rejects(api.fetchUser("missing"), (error) => {
    assert.equal(error.kind, "not-found");
    assert.equal(error.status, 404);
    return true;
  });
});

test("invalid contribution payload becomes unavailable", async () => {
  const api = createApi({
    apiBase: "https://api.test",
    contribApi: "https://contrib.test",
    fetchImpl: async () => jsonResponse({ total: {} }),
  });

  await assert.rejects(api.fetchContributions("test"), (error) => {
    assert.equal(error.kind, "unavailable");
    return true;
  });
});

test("fetchEvents tolerates one failed page", async () => {
  const api = createApi({
    apiBase: "https://api.test",
    fetchImpl: async (url) => {
      if (new URL(url).searchParams.get("page") === "1") {
        return jsonResponse(
          [
            {
              id: "1",
              type: "WatchEvent",
              created_at: "2026-01-01T00:00:00Z",
              repo: { name: "test/demo" },
              payload: {},
            },
          ],
          { headers: rateHeaders },
        );
      }
      return jsonResponse({ message: "Server error" }, { status: 500 });
    },
  });

  const events = await api.fetchEvents("test", { pages: 2 });
  assert.equal(events.length, 1);
  assert.equal(events[0].type, "WatchEvent");
});

test("language and repo stats", () => {
  const repos = [
    { language: "C", stars: 10, forks: 2 },
    { language: "C", stars: 5, forks: 1 },
    { language: "Go", stars: 1, forks: 0 },
    { language: "", stars: 3, forks: 4 },
  ];

  const languages = computeLanguageStats(repos);
  assert.equal(languages.length, 2);
  assert.equal(languages[0].name, "C");
  assert.equal(languages[0].count, 2);
  assert.ok(Math.abs(languages[0].percent - 66.666) < 0.01);
  assert.equal(languages[1].name, "Go");

  assert.deepEqual(computeRepoStats(repos), {
    count: 4,
    stars: 19,
    forks: 7,
    languages: 2,
  });
});
