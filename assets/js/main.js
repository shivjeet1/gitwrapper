import { ApiError, createApi, computeLanguageStats, computeRepoStats } from "./api.js";
import {
  addRecentSearch,
  clearRecentSearches,
  getRecentSearches,
  pruneCache,
  readContributionsAny,
  readProfile,
  readProfileAny,
  writeContributions,
  writeProfile,
} from "./cache.js";
import { formatRelativeTime, normalizeUsername, pluralize } from "./format.js";
import { buildCalendar, buildEventCalendar } from "./heatmap.js";
import {
  announce,
  clearSearchError,
  hideCacheBanner,
  initHeatmapTooltip,
  renderActivity,
  renderContributions,
  renderError,
  renderLanguages,
  renderProfile,
  renderRate,
  renderRecentSearches,
  renderRepos,
  renderStats,
  renderSyncStatus,
  setRefreshLoading,
  setSearchLoading,
  setView,
  showCacheBanner,
  showSearchError,
  showToast,
} from "./render.js";

const app = document.getElementById("main");

if (app) {
  init();
}

function init() {
  const config = readConfig();
  const api = createApi({
    apiBase: config.apiBase,
    contribApi: config.contribApi,
    repoPageCap: config.repoPageCap,
  });

  const state = {
    login: null,
    snapshot: null,
    filter: "all",
    sort: "stars",
    lastSync: 0,
    syncMode: "idle",
    controller: null,
    requestId: 0,
  };

  const dom = {
    form: document.getElementById("search-form"),
    input: document.getElementById("username"),
    recentList: document.getElementById("recent-list"),
    recentClear: document.getElementById("recent-clear"),
    refresh: document.getElementById("refresh-button"),
    share: document.getElementById("share-button"),
    cacheRetry: document.getElementById("cache-banner-retry"),
    errorRetry: document.getElementById("error-retry"),
    errorBack: document.getElementById("error-back"),
    repoFilters: document.getElementById("repo-filters"),
    sortButtons: [...document.querySelectorAll(".segmented__button[data-sort]")],
  };

  const defaultTitle = document.title;

  pruneCache();
  renderRecentSearches(getRecentSearches(config.recentLimit));
  initHeatmapTooltip();
  renderRate(null);
  setupTheme();
  bindEvents();

  const initial = normalizeUsername(new URLSearchParams(window.location.search).get("u") || "");
  if (initial.login) {
    dom.input.value = initial.login;
    loadProfile(initial.login, { push: false, replace: true });
  } else if (initial.error) {
    clearSearchError();
  }

  window.setInterval(() => {
    if (state.syncMode === "live" && state.lastSync && app.dataset.view === "ready") {
      renderSyncStatus(`Synced ${formatRelativeTime(state.lastSync)}`);
    }
  }, 30_000);

  function readConfig() {
    const data = app.dataset;
    const positive = (value, fallback) => {
      const number = Number(value);
      return Number.isFinite(number) && number > 0 ? number : fallback;
    };

    return {
      apiBase: data.api || "https://api.github.com",
      contribApi: data.contribApi || "https://github-contributions-api.jogruber.de/v4",
      cacheTtl: positive(data.cacheTtl, 900) * 1000,
      contribCacheTtl: positive(data.contribCacheTtl, 3600) * 1000,
      repoPageCap: positive(data.repoPageCap, 2),
      featuredRepos: positive(data.featuredRepos, 6),
      activityLimit: positive(data.activityLimit, 8),
      recentLimit: positive(data.recentLimit, 5),
    };
  }

  function bindEvents() {
    dom.form?.addEventListener("submit", (event) => {
      event.preventDefault();
      const result = normalizeUsername(dom.input?.value);
      if (result.error) {
        showSearchError(result.error);
        dom.input?.focus();
        return;
      }
      clearSearchError();
      loadProfile(result.login, { push: true });
    });

    dom.input?.addEventListener("input", () => {
      clearSearchError();
    });

    dom.recentList?.addEventListener("click", (event) => {
      const button = event.target.closest?.("[data-user]");
      if (!button) return;
      const result = normalizeUsername(button.dataset.user);
      if (!result.login) return;
      if (dom.input) dom.input.value = result.login;
      loadProfile(result.login, { push: true });
    });

    dom.recentClear?.addEventListener("click", () => {
      clearRecentSearches();
      renderRecentSearches([]);
      announce("Recent searches cleared.");
    });

    document.addEventListener("click", (event) => {
      const example = event.target.closest?.("[data-example]");
      if (!example) return;
      if (dom.input) dom.input.value = example.dataset.example || "";
      dom.form?.requestSubmit();
    });

    dom.refresh?.addEventListener("click", () => {
      if (!state.login) return;
      loadProfile(state.login, { push: false, force: true, toast: true });
    });

    dom.share?.addEventListener("click", shareProfile);

    dom.cacheRetry?.addEventListener("click", () => {
      if (!state.login) return;
      loadProfile(state.login, { push: false, force: true, toast: true });
    });

    dom.errorRetry?.addEventListener("click", () => {
      if (!state.login) return;
      loadProfile(state.login, { push: false, force: true });
    });

    dom.errorBack?.addEventListener("click", () => {
      goIdle({ push: true, focus: true });
    });

    for (const button of dom.sortButtons) {
      button.addEventListener("click", () => {
        const sort = button.dataset.sort;
        if (!sort || sort === state.sort) return;
        state.sort = sort;
        for (const item of dom.sortButtons) {
          const active = item.dataset.sort === sort;
          item.classList.toggle("is-active", active);
          item.setAttribute("aria-pressed", active ? "true" : "false");
        }
        if (state.snapshot) renderReposView(state.snapshot);
      });
    }

    dom.repoFilters?.addEventListener("click", (event) => {
      const chip = event.target.closest?.("[data-filter]");
      if (!chip || !state.snapshot) return;
      state.filter = chip.dataset.filter || "all";
      renderReposView(state.snapshot);
    });

    window.addEventListener("popstate", () => {
      const result = normalizeUsername(new URLSearchParams(window.location.search).get("u") || "");
      if (result.login) {
        if (dom.input) dom.input.value = result.login;
        loadProfile(result.login, { push: false });
      } else {
        goIdle({ push: false, focus: false });
      }
    });

    document.addEventListener("keydown", (event) => {
      const active = document.activeElement;
      const typing =
        active?.tagName === "INPUT" || active?.tagName === "TEXTAREA" || active?.isContentEditable;

      if (event.key === "/" && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        dom.input?.focus();
        dom.input?.select();
      }

      if (event.key === "Escape" && active === dom.input) {
        dom.input.blur();
      }
    });
  }

  function urlFor(login) {
    const url = new URL(window.location.href);
    if (login) url.searchParams.set("u", login);
    else url.searchParams.delete("u");
    url.hash = "";
    return url.href;
  }

  function rememberLogin(login, { push = false, replace = false } = {}) {
    const current = normalizeUsername(new URLSearchParams(window.location.search).get("u") || "").login;
    if (current === login) return;

    const url = urlFor(login);
    if (push && !replace) {
      window.history.pushState({ u: login }, "", url);
    } else {
      window.history.replaceState({ u: login }, "", url);
    }
  }

  function setTitle(login, name) {
    document.title = `${name || login} (@${login}) · gitwrapper`;
  }

  function snapshotWarnings(snapshot) {
    return new Set((Array.isArray(snapshot?.warnings) ? snapshot.warnings : []).map((warning) => warning.kind));
  }

  function resolveCalendar(snapshot, overrides = {}) {
    if (overrides.calendar) {
      return {
        calendar: overrides.calendar,
        mode: overrides.mode || "contributions",
        note: overrides.note || "",
      };
    }

    const contributions = snapshot?.contributions;
    const days = Array.isArray(contributions) ? contributions : contributions?.days;
    const calendar = buildCalendar(days);

    if (calendar) {
      return { calendar, mode: "contributions", note: overrides.note || "" };
    }

    const events = Array.isArray(snapshot?.events) ? snapshot.events : [];
    const fallback = buildEventCalendar(events, 90);

    if (fallback) {
      return {
        calendar: fallback,
        mode: "events",
        note:
          overrides.note ||
          "The contribution calendar is unavailable right now. Showing public event activity for the last 90 days instead.",
      };
    }

    return {
      calendar: null,
      mode: "contributions",
      note: overrides.note || "Contribution data is unavailable right now.",
    };
  }

  function renderSnapshot(snapshot, options = {}) {
    const repos = Array.isArray(snapshot?.repos) ? snapshot.repos : [];
    const events = Array.isArray(snapshot?.events) ? snapshot.events : [];
    const warnings = snapshotWarnings(snapshot);
    const reposUnavailable = options.reposUnavailable ?? warnings.has("repos");
    const eventsUnavailable = options.eventsUnavailable ?? warnings.has("events");
    const languages = computeLanguageStats(repos);
    const repoStats = computeRepoStats(repos);
    const resolved = resolveCalendar(snapshot, options);

    state.snapshot = snapshot;

    renderProfile(snapshot.user);
    renderStats({
      user: snapshot.user,
      repos,
      repoStats,
      contributions: snapshot.contributions,
      calendar: resolved.calendar,
      languages,
      reposUnavailable,
    });
    renderContributions({
      calendar: resolved.calendar,
      mode: resolved.mode,
      note: resolved.note,
    });
    renderLanguages(languages, { unavailable: reposUnavailable });
    renderRepos({
      repos,
      publicRepos: snapshot.user.publicRepos,
      state,
      featuredCount: config.featuredRepos,
      unavailable: reposUnavailable,
    });
    renderActivity(events, config.activityLimit, { unavailable: eventsUnavailable });
    renderRate(snapshot.rate || api.getRate());
    setTitle(snapshot.user.login, snapshot.user.name);
  }

  function renderReposView(snapshot) {
    const repos = Array.isArray(snapshot?.repos) ? snapshot.repos : [];
    const warnings = snapshotWarnings(snapshot);
    renderRepos({
      repos,
      publicRepos: snapshot.user.publicRepos,
      state,
      featuredCount: config.featuredRepos,
      unavailable: warnings.has("repos"),
    });
  }

  async function loadProfile(rawLogin, options = {}) {
    const result = normalizeUsername(rawLogin);
    if (result.error) {
      showSearchError(result.error);
      return;
    }

    const login = result.login;
    const requestId = ++state.requestId;
    state.controller?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    state.controller = controller;

    clearSearchError();
    if (dom.input) dom.input.value = login;
    setSearchLoading(true);
    if (options.force) setRefreshLoading(true);

    const freshCache = options.force ? null : readProfile(login, config.cacheTtl);
    const cachedProfile = freshCache || readProfileAny(login);
    const cachedContributions = readContributionsAny(login);

    if (cachedProfile) {
      const snapshot = {
        ...cachedProfile.data,
        contributions: cachedProfile.data.contributions || cachedContributions?.data || null,
      };
      state.login = login;
      state.snapshot = snapshot;
      state.syncMode = freshCache ? "cached" : "stale";
      state.lastSync = cachedProfile.fetchedAt;

      renderSnapshot(snapshot);
      setView("ready");
      renderSyncStatus(`Cached ${formatRelativeTime(cachedProfile.fetchedAt)}`, freshCache ? "fresh" : "stale");

      if (freshCache) {
        hideCacheBanner();
        rememberLogin(login, options);
        addRecentSearch(login, config.recentLimit);
        renderRecentSearches(getRecentSearches(config.recentLimit));
        setSearchLoading(false);
        setRefreshLoading(false);
        state.controller = null;
        announce(`Loaded ${snapshot.user.name || login} from cache.`);
        return;
      }

      showCacheBanner(`Cached ${formatRelativeTime(cachedProfile.fetchedAt)}. Refreshing…`);
      rememberLogin(login, options);
    } else {
      state.syncMode = "loading";
      setView("loading");
    }

    try {
      const bundle = await api.fetchBundle(login, { signal });
      if (requestId !== state.requestId || signal.aborted) return;

      let events = Array.isArray(bundle.events) ? bundle.events : [];
      let contributions = bundle.contributions;
      let contributionNote = "";
      let usedCachedContributions = false;

      if (!contributions && cachedContributions) {
        contributions = cachedContributions.data;
        usedCachedContributions = true;
        contributionNote = `Live contribution data is unavailable. Showing the cached calendar from ${formatRelativeTime(
          cachedContributions.fetchedAt,
        )}.`;
      }

      let calendar = buildCalendar(contributions?.days);
      let mode = "contributions";

      if (!calendar) {
        let fallbackEvents = events;
        try {
          fallbackEvents = await api.fetchEvents(login, { signal, pages: 3 });
        } catch (error) {
          if (error?.name === "AbortError") throw error;
        }

        if (requestId !== state.requestId || signal.aborted) return;

        if (fallbackEvents?.length) events = fallbackEvents;
        calendar = buildEventCalendar(events, 90);
        mode = "events";
        contributionNote = calendar
          ? "The contribution calendar is unavailable right now. Showing public event activity for the last 90 days instead."
          : "Contribution data is unavailable right now.";
      }

      const warnings = (Array.isArray(bundle.warnings) ? bundle.warnings : []).map((warning) => ({
        kind: warning.kind,
        message: warning.error?.message || "Unavailable",
      }));

      const snapshot = {
        user: bundle.user,
        repos: Array.isArray(bundle.repos) ? bundle.repos : [],
        events,
        contributions,
        rate: bundle.rate || api.getRate(),
        warnings,
      };

      state.login = login;
      state.syncMode = "live";
      state.lastSync = Date.now();

      renderSnapshot(snapshot, {
        calendar,
        mode,
        note: contributionNote,
        reposUnavailable: warnings.some((warning) => warning.kind === "repos"),
        eventsUnavailable: warnings.some((warning) => warning.kind === "events"),
      });
      setView("ready");
      hideCacheBanner();
      renderSyncStatus("Synced just now");
      rememberLogin(login, options);

      writeProfile(login, snapshot);
      if (bundle.contributions && !usedCachedContributions) {
        writeContributions(login, bundle.contributions);
      }

      addRecentSearch(login, config.recentLimit);
      renderRecentSearches(getRecentSearches(config.recentLimit));
      announce(`Loaded ${bundle.user.name || login}. ${bundle.user.publicRepos} public repositories.`);

      if (options.toast) showToast("Profile refreshed");
    } catch (error) {
      if (error?.name === "AbortError" || requestId !== state.requestId) return;

      const fallback = state.login === login ? state.snapshot : null;
      const fallbackTime = cachedProfile?.fetchedAt || state.lastSync;

      if (fallback) {
        state.syncMode = "error";
        const reason =
          error.kind === "rate-limit"
            ? rateLimitMessage(error)
            : error.kind === "not-found"
              ? "That profile is no longer available."
              : "Couldn't refresh from GitHub.";
        showCacheBanner(`${reason} Showing data cached ${formatRelativeTime(fallbackTime)}.`);
        renderSyncStatus("Refresh failed", "error");
        renderRate(api.getRate());
        announce("Could not refresh. Showing cached data.");
      } else {
        state.login = login;
        state.snapshot = null;
        state.syncMode = "error";
        state.lastSync = 0;
        renderError(describeError(error, login));
        renderRate(api.getRate());
        announce(describeError(error, login).title);
      }
    } finally {
      if (requestId === state.requestId) {
        setSearchLoading(false);
        setRefreshLoading(false);
        state.controller = null;
      }
    }
  }

  function goIdle({ push = false, focus = false } = {}) {
    state.requestId += 1;
    state.controller?.abort();
    state.controller = null;
    state.login = null;
    state.snapshot = null;
    state.syncMode = "idle";
    state.lastSync = 0;

    setView("idle");
    setSearchLoading(false);
    setRefreshLoading(false);
    hideCacheBanner();
    clearSearchError();
    renderRate(null);
    renderRecentSearches(getRecentSearches(config.recentLimit));
    document.title = defaultTitle;
    if (dom.input) dom.input.value = "";

    if (push) window.history.pushState({}, "", urlFor(null));
    window.scrollTo({ top: 0, behavior: "auto" });
    if (focus) dom.input?.focus({ preventScroll: true });
  }

  function rateLimitMessage(error) {
    if (!error?.resetAt) {
      return "GitHub's public API rate limit is exhausted.";
    }

    const minutes = Math.max(1, Math.ceil((error.resetAt - Date.now()) / 60_000));
    return `GitHub's public API limit is exhausted. It resets in about ${minutes} ${pluralize(
      minutes,
      "minute",
    )}.`;
  }

  function describeError(error, login) {
    if (error instanceof ApiError || error?.kind) {
      switch (error.kind) {
        case "not-found":
          return {
            kicker: "Profile not found",
            title: `No public profile for @${login}`,
            message:
              "GitHub returned 404 for that handle. Check the spelling, or try another public username.",
          };
        case "rate-limit":
          return {
            kicker: "API rate limit",
            title: "GitHub's public limit is exhausted",
            message: `${rateLimitMessage(
              error,
            )} Public requests are capped at 60 per hour per IP. Try again after the reset, or open a profile you've already loaded.`,
          };
        case "forbidden":
          return {
            kicker: "Request refused",
            title: "GitHub refused the request",
            message:
              "The public API declined this request. Wait a moment and try again. If it keeps happening, your network may be shared with other heavy users.",
          };
        case "network":
          return {
            kicker: "Network error",
            title: "Couldn't reach GitHub",
            message:
              "The dashboard reads public data directly in your browser. Check your connection and try again.",
          };
        case "parse":
          return {
            kicker: "Unexpected response",
            title: "GitHub sent something unreadable",
            message: "The response couldn't be parsed. Try again in a moment.",
          };
        case "unavailable":
          return {
            kicker: "Data unavailable",
            title: "That data isn't available",
            message: "The public data service didn't return this profile's details. Try again shortly.",
          };
        default:
          return {
            kicker: "Couldn't load profile",
            title: `Couldn't load @${login}`,
            message: error.message || "The data service returned an unexpected response. Try again.",
          };
      }
    }

    return {
      kicker: "Couldn't load profile",
      title: `Couldn't load @${login}`,
      message: "Something unexpected happened while loading this profile. Try again.",
    };
  }

  function setupTheme() {
    const root = document.documentElement;
    const button = document.getElementById("theme-toggle");
    const meta = document.querySelector('meta[name="theme-color"]');
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");

    function storedTheme() {
      try {
        const value = localStorage.getItem("gitwrap:theme");
        return value === "dark" || value === "light" ? value : null;
      } catch {
        return null;
      }
    }

    function applyTheme(theme, persist) {
      const isDark = theme === "dark";
      const label = isDark ? "Switch to light theme" : "Switch to AMOLED dark theme";
      root.dataset.theme = theme;

      if (button) {
        button.setAttribute("aria-pressed", isDark ? "true" : "false");
        button.setAttribute("aria-label", label);
        button.title = label;
      }

      if (meta) meta.setAttribute("content", isDark ? "#000000" : "#f2f2ed");

      if (persist) {
        try {
          localStorage.setItem("gitwrap:theme", theme);
        } catch {
          /* storage can be unavailable */
        }
      }
    }

    applyTheme(root.dataset.theme === "dark" ? "dark" : "light", false);

    button?.addEventListener("click", () => {
      const next = root.dataset.theme === "dark" ? "light" : "dark";
      applyTheme(next, true);
      announce(next === "dark" ? "AMOLED dark theme enabled." : "Light theme enabled.");
    });

    media?.addEventListener?.("change", (event) => {
      if (storedTheme()) return;
      applyTheme(event.matches ? "dark" : "light", false);
    });
  }

  async function shareProfile() {
    if (!state.login) return;
    const url = urlFor(state.login);

    try {
      await navigator.clipboard.writeText(url);
      showToast("Profile link copied");
      announce("Profile link copied to clipboard.");
    } catch {
      const field = document.createElement("textarea");
      field.value = url;
      field.setAttribute("readonly", "");
      field.style.position = "fixed";
      field.style.opacity = "0";
      document.body.append(field);
      field.select();

      try {
        document.execCommand("copy");
        showToast("Profile link copied");
        announce("Profile link copied to clipboard.");
      } catch {
        window.prompt("Copy this profile link", url);
      } finally {
        field.remove();
      }
    }
  }
}
