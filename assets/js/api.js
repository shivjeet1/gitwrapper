import { clamp, sanitizeHttpUrl } from "./format.js";

export class ApiError extends Error {
  constructor(kind, message, details = {}) {
    super(message);
    this.name = "ApiError";
    this.kind = kind;
    this.status = details.status ?? null;
    this.resetAt = details.resetAt ?? null;
    this.remaining = details.remaining ?? null;
    this.limit = details.limit ?? null;
    this.cause = details.cause ?? null;
  }
}

export function createApi(config = {}) {
  const apiBase = String(config.apiBase || "https://api.github.com").replace(/\/+$/, "");
  const contribApi = String(config.contribApi || "https://github-contributions-api.jogruber.de/v4").replace(/\/+$/, "");
  const repoPageCap = clamp(Number(config.repoPageCap) || 2, 1, 3);
  const fetchImpl = config.fetchImpl || ((...args) => fetch(...args));

  let rate = null;

  function headerNumber(headers, name) {
    const raw = headers.get(name);
    if (raw === null || raw === "") return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  }

  function updateRate(headers) {
    const limit = headerNumber(headers, "x-ratelimit-limit");
    const remaining = headerNumber(headers, "x-ratelimit-remaining");
    const reset = headerNumber(headers, "x-ratelimit-reset");

    if (limit !== null && remaining !== null && reset !== null) {
      rate = {
        limit,
        remaining,
        resetAt: reset * 1000,
      };
    }
  }

  async function requestJson(url, { signal, github = false } = {}) {
    let response;

    try {
      response = await fetchImpl(url, {
        signal,
        cache: "default",
        headers: github
          ? { Accept: "application/vnd.github+json" }
          : { Accept: "application/json" },
      });
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      throw new ApiError("network", "Could not reach the data service.", { cause: error });
    }

    if (github) updateRate(response.headers);

    if (!response.ok) {
      const remaining = headerNumber(response.headers, "x-ratelimit-remaining");
      const limit = headerNumber(response.headers, "x-ratelimit-limit");
      const reset = headerNumber(response.headers, "x-ratelimit-reset");
      const resetAt = reset !== null ? reset * 1000 : null;

      if ((response.status === 403 || response.status === 429) && remaining === 0) {
        throw new ApiError("rate-limit", "GitHub's public API rate limit has been reached.", {
          status: response.status,
          remaining,
          limit,
          resetAt,
        });
      }

      if (response.status === 404) {
        throw new ApiError("not-found", "GitHub could not find that public profile.", {
          status: 404,
        });
      }

      if (response.status === 403) {
        throw new ApiError("forbidden", "GitHub refused the public request.", {
          status: 403,
          remaining,
          limit,
          resetAt,
        });
      }

      throw new ApiError("http", `The data service returned ${response.status}.`, {
        status: response.status,
        remaining,
        limit,
        resetAt,
      });
    }

    try {
      return await response.json();
    } catch (error) {
      throw new ApiError("parse", "The data service returned an unreadable response.", { cause: error });
    }
  }

  function normalizeUser(raw) {
    return {
      login: String(raw.login || ""),
      name: String(raw.name || raw.login || ""),
      avatarUrl: sanitizeHttpUrl(raw.avatar_url) || "",
      htmlUrl: sanitizeHttpUrl(raw.html_url) || `https://github.com/${raw.login}`,
      bio: String(raw.bio || "").trim(),
      company: String(raw.company || "").trim(),
      location: String(raw.location || "").trim(),
      blog: String(raw.blog || "").trim(),
      twitter: String(raw.twitter_username || "").trim(),
      followers: Number(raw.followers) || 0,
      following: Number(raw.following) || 0,
      publicRepos: Number(raw.public_repos) || 0,
      createdAt: raw.created_at || null,
      updatedAt: raw.updated_at || null,
      hireable: Boolean(raw.hireable),
      type: String(raw.type || "User"),
    };
  }

  function normalizeRepo(raw, login) {
    const htmlUrl = sanitizeHttpUrl(raw.html_url) || `https://github.com/${login}/${raw.name}`;
    return {
      id: raw.id,
      name: String(raw.name || ""),
      fullName: String(raw.full_name || `${login}/${raw.name}`),
      htmlUrl,
      description: String(raw.description || "").trim(),
      language: String(raw.language || ""),
      stars: Number(raw.stargazers_count) || 0,
      forks: Number(raw.forks_count) || 0,
      updatedAt: raw.updated_at || null,
      pushedAt: raw.pushed_at || raw.updated_at || null,
      archived: Boolean(raw.archived),
      fork: Boolean(raw.fork),
      topics: Array.isArray(raw.topics) ? raw.topics.slice(0, 8) : [],
      size: Number(raw.size) || 0,
      defaultBranch: String(raw.default_branch || ""),
    };
  }

  function normalizeEvent(raw) {
    const repoName = typeof raw?.repo?.name === "string" ? raw.repo.name : "";
    const repoUrl = /^[\w.-]+\/[\w.-]+$/.test(repoName) ? `https://github.com/${repoName}` : "https://github.com";

    return {
      id: raw?.id,
      type: String(raw?.type || "UnknownEvent"),
      createdAt: raw?.created_at || null,
      repoName,
      repoUrl,
      payload: raw?.payload && typeof raw.payload === "object" ? raw.payload : {},
    };
  }

  async function fetchUser(login, { signal } = {}) {
    const raw = await requestJson(`${apiBase}/users/${encodeURIComponent(login)}`, {
      signal,
      github: true,
    });
    return normalizeUser(raw);
  }

  async function fetchRepos(login, publicRepos, { signal } = {}) {
    const pageCount = clamp(Math.ceil((Number(publicRepos) || 0) / 100) || 1, 1, repoPageCap);
    const requests = Array.from({ length: pageCount }, (_, index) => {
      const page = index + 1;
      return requestJson(
        `${apiBase}/users/${encodeURIComponent(login)}/repos?per_page=100&page=${page}&sort=pushed&direction=desc`,
        { signal, github: true },
      );
    });

    const results = await Promise.all(requests);
    return results
      .flat()
      .filter((repo) => repo && typeof repo === "object")
      .map((repo) => normalizeRepo(repo, login));
  }

  async function fetchEvents(login, { signal, pages = 1 } = {}) {
    const pageCount = clamp(Number(pages) || 1, 1, 3);
    const requests = Array.from({ length: pageCount }, (_, index) => {
      const page = index + 1;
      return requestJson(
        `${apiBase}/users/${encodeURIComponent(login)}/events/public?per_page=100&page=${page}`,
        { signal, github: true },
      );
    });

    const results = await Promise.allSettled(requests);
    const events = [];
    let firstError = null;

    for (const result of results) {
      if (result.status === "fulfilled" && Array.isArray(result.value)) {
        events.push(...result.value.map(normalizeEvent));
      } else if (result.status === "rejected" && !firstError && result.reason?.name !== "AbortError") {
        firstError = result.reason;
      }
    }

    if (!events.length && firstError) throw firstError;

    return events.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }

  async function fetchContributions(login, { signal } = {}) {
    const raw = await requestJson(`${contribApi}/${encodeURIComponent(login)}?y=last`, { signal });

    if (!raw || !Array.isArray(raw.contributions)) {
      throw new ApiError("unavailable", "The contribution calendar is unavailable.");
    }

    const days = raw.contributions
      .filter((day) => day && typeof day.date === "string")
      .map((day) => ({
        date: day.date,
        count: Number(day.count) || 0,
        level: Number.isInteger(day.level) ? day.level : null,
      }));

    if (!days.length) {
      throw new ApiError("unavailable", "The contribution calendar is empty.");
    }

    return {
      total: Number(raw.total?.lastYear) || days.reduce((sum, day) => sum + day.count, 0),
      days,
    };
  }

  async function fetchBundle(login, { signal } = {}) {
    const user = await fetchUser(login, { signal });
    const [reposResult, eventsResult, contributionsResult] = await Promise.allSettled([
      fetchRepos(login, user.publicRepos, { signal }),
      fetchEvents(login, { signal, pages: 1 }),
      fetchContributions(login, { signal }),
    ]);

    if (signal?.aborted) {
      throw new DOMException("The request was cancelled.", "AbortError");
    }

    const warnings = [];
    let repos = [];
    let events = [];
    let contributions = null;

    if (reposResult.status === "fulfilled") {
      repos = reposResult.value;
    } else {
      warnings.push({ kind: "repos", error: reposResult.reason });
    }

    if (eventsResult.status === "fulfilled") {
      events = eventsResult.value;
    } else {
      warnings.push({ kind: "events", error: eventsResult.reason });
    }

    if (contributionsResult.status === "fulfilled") {
      contributions = contributionsResult.value;
    } else {
      warnings.push({ kind: "contributions", error: contributionsResult.reason });
    }

    return {
      user,
      repos,
      events,
      contributions,
      warnings,
      rate: getRate(),
    };
  }

  function getRate() {
    return rate ? { ...rate } : null;
  }

  return {
    fetchUser,
    fetchRepos,
    fetchEvents,
    fetchContributions,
    fetchBundle,
    getRate,
  };
}

export function computeLanguageStats(repos) {
  const counts = new Map();

  for (const repo of repos) {
    if (!repo.language) continue;
    counts.set(repo.language, (counts.get(repo.language) ?? 0) + 1);
  }

  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  return [...counts.entries()]
    .map(([name, count]) => ({
      name,
      count,
      percent: total ? (count / total) * 100 : 0,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function computeRepoStats(repos) {
  const languages = new Set();

  for (const repo of repos) {
    if (repo.language) languages.add(repo.language);
  }

  return {
    count: repos.length,
    stars: repos.reduce((sum, repo) => sum + repo.stars, 0),
    forks: repos.reduce((sum, repo) => sum + repo.forks, 0),
    languages: languages.size,
  };
}
