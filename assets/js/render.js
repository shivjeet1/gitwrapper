import {
  clamp,
  displayHostname,
  formatAccountAge,
  formatCompact,
  formatDate,
  formatMonthYear,
  formatNumber,
  formatPercent,
  formatRelativeTime,
  initialsFor,
  pluralize,
  sanitizeHttpUrl,
} from "./format.js";

const LANGUAGE_TONES = ["var(--lang-1)", "var(--lang-2)", "var(--lang-3)", "var(--lang-4)", "var(--lang-5)", "var(--lang-6)"];
const OTHER_TONE = "var(--lang-other)";

const numberAnimations = new WeakMap();
let toastTimer = null;

function byId(id) {
  return document.getElementById(id);
}

function setText(id, value) {
  const element = byId(id);
  if (element) element.textContent = value;
}

function createIcon(name, className = "icon") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", className);
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#icon-${name}`);
  svg.append(use);
  return svg;
}

function languageTone(index) {
  return LANGUAGE_TONES[index % LANGUAGE_TONES.length];
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

function statNumber(value) {
  const number = Number(value) || 0;
  return number >= 10_000 ? formatCompact(number) : formatNumber(number);
}

function animateNumber(element, endValue, formatter) {
  const previous = numberAnimations.get(element);
  if (previous) cancelAnimationFrame(previous);

  const end = Number(endValue) || 0;
  if (prefersReducedMotion() || end === 0) {
    element.textContent = formatter(end);
    numberAnimations.delete(element);
    return;
  }

  const start = performance.now();
  const duration = 620;

  function frame(now) {
    const progress = clamp((now - start) / duration, 0, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    element.textContent = formatter(Math.round(end * eased));

    if (progress < 1) {
      numberAnimations.set(element, requestAnimationFrame(frame));
    } else {
      element.textContent = formatter(end);
      numberAnimations.delete(element);
    }
  }

  numberAnimations.set(element, requestAnimationFrame(frame));
}

function setStat(name, value, note, { animate = true } = {}) {
  const valueElement = document.querySelector(`[data-stat="${name}"]`);
  const noteElement = document.querySelector(`[data-note="${name}"]`);
  if (!valueElement) return;

  if (value === null || value === undefined || value === "—") {
    valueElement.textContent = "—";
    valueElement.removeAttribute("title");
  } else if (typeof value === "number") {
    valueElement.title = formatNumber(value);
    if (animate) {
      animateNumber(valueElement, value, statNumber);
    } else {
      valueElement.textContent = statNumber(value);
    }
  } else {
    valueElement.textContent = String(value);
    valueElement.removeAttribute("title");
  }

  if (noteElement && note) noteElement.textContent = note;
}

export function renderProfile(user) {
  const displayName = user.name || user.login;
  const avatar = byId("profile-avatar");
  const fallback = byId("profile-avatar-fallback");
  const initials = initialsFor(user.name, user.login);

  setText("profile-name", displayName);
  setText("profile-login", `@${user.login}`);
  setText("profile-followers", formatCompact(user.followers));
  setText("profile-following", formatCompact(user.following));
  byId("profile-followers").title = formatNumber(user.followers);
  byId("profile-following").title = formatNumber(user.following);

  const bio = byId("profile-bio");
  bio.textContent = user.bio || "No bio provided.";
  bio.classList.toggle("is-empty", !user.bio);

  const badge = byId("profile-badge");
  badge.hidden = !user.hireable;

  const profileLink = byId("profile-link");
  profileLink.href = user.htmlUrl;
  profileLink.setAttribute("aria-label", `Open ${displayName} on GitHub`);

  const allRepos = byId("repos-all-link");
  allRepos.href = `${user.htmlUrl}?tab=repositories`;

  if (avatar && fallback) {
    fallback.textContent = initials;
    fallback.hidden = true;
    avatar.hidden = false;
    avatar.alt = `${displayName} (@${user.login}) avatar`;

    if (user.avatarUrl) {
      avatar.onerror = () => {
        avatar.hidden = true;
        fallback.hidden = false;
      };
      avatar.onload = () => {
        avatar.hidden = false;
        fallback.hidden = true;
      };
      avatar.src = user.avatarUrl;
    } else {
      avatar.removeAttribute("src");
      avatar.hidden = true;
      fallback.hidden = false;
    }
  }

  const meta = byId("profile-meta");
  meta.replaceChildren();
  const metaFragment = document.createDocumentFragment();

  function addMeta(icon, content) {
    const item = document.createElement("li");
    item.append(createIcon(icon));
    if (typeof content === "string") {
      const span = document.createElement("span");
      span.textContent = content;
      item.append(span);
    } else {
      item.append(content);
    }
    metaFragment.append(item);
  }

  if (user.company) {
    addMeta("organization", user.company);
  }

  if (user.location) {
    addMeta("location", user.location);
  }

  if (user.blog) {
    const blogUrl = sanitizeHttpUrl(user.blog);
    if (blogUrl) {
      const link = document.createElement("a");
      link.href = blogUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = displayHostname(blogUrl);
      link.title = blogUrl;
      addMeta("link", link);
    }
  }

  if (user.twitter) {
    const link = document.createElement("a");
    link.href = `https://x.com/${encodeURIComponent(user.twitter)}`;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = `@${user.twitter}`;
    addMeta("globe", link);
  }

  if (user.createdAt) {
    addMeta("calendar", `Joined ${formatMonthYear(user.createdAt)}`);
  }

  meta.append(metaFragment);
  document.title = `${displayName} (@${user.login}) · gitwrapper`;
}

export function renderStats({
  user,
  repos,
  repoStats,
  contributions,
  calendar,
  languages,
  reposUnavailable = false,
}) {
  const fetched = repoStats.count;
  const repoNote =
    fetched < user.publicRepos ? `across ${fetched} of ${user.publicRepos}` : `across ${fetched} ${pluralize(fetched, "repo")}`;
  const noReposNote = fetched === 0 ? "no public repos" : repoNote;

  setStat("repos", user.publicRepos, "from profile");
  setStat(
    "stars",
    reposUnavailable ? "—" : repoStats.stars,
    reposUnavailable ? "repository data unavailable" : noReposNote,
  );
  setStat(
    "forks",
    reposUnavailable ? "—" : repoStats.forks,
    reposUnavailable ? "repository data unavailable" : noReposNote,
  );

  if (calendar) {
    setStat("contributions", calendar.total, calendar.mode === "events" ? "public events · 90d" : "last 365 days");
  } else {
    setStat("contributions", "—", "unavailable");
  }

  setStat(
    "languages",
    reposUnavailable ? "—" : languages.length,
    reposUnavailable ? "repository data unavailable" : "primary language",
  );

  const age = formatAccountAge(user.createdAt);
  setStat("age", age.value, age.note, { animate: false });
}

export function renderContributions({ calendar, mode = "contributions", note = "" } = {}) {
  const months = byId("heatmap-months");
  const grid = byId("heatmap-grid");
  const noteElement = byId("heatmap-note");
  const streaks = byId("heatmap-streaks");
  const total = byId("contributions-total");
  const totalLabel = byId("contributions-total-label");
  const tooltip = byId("heatmap-tooltip");

  if (tooltip) tooltip.hidden = true;
  if (months) months.replaceChildren();
  if (grid) grid.replaceChildren();
  if (streaks) streaks.replaceChildren();

  if (!calendar) {
    setText("contributions-title", "Contributions");
    setText("contributions-sub", "Public contribution calendar");
    if (total) total.textContent = "—";
    if (totalLabel) totalLabel.textContent = "total";
    if (grid) grid.setAttribute("aria-label", "Contribution data is unavailable.");
    if (noteElement) {
      noteElement.textContent = note || "Contribution data is unavailable right now.";
      noteElement.classList.add("is-warning");
      noteElement.hidden = false;
    }
    return;
  }

  const isEvents = mode === "events" || calendar.mode === "events";
  setText("contributions-title", isEvents ? "Public activity" : "Contributions");
  setText(
    "contributions-sub",
    isEvents ? "Public events · last 90 days" : "Public contribution calendar · last 365 days",
  );

  if (total) total.textContent = formatNumber(calendar.total);
  if (totalLabel) totalLabel.textContent = isEvents ? "events" : "total";

  if (months) {
    months.style.gridTemplateColumns = `repeat(${calendar.weeks}, var(--cell))`;
    const monthFragment = document.createDocumentFragment();
    for (const item of calendar.monthLabels) {
      const label = document.createElement("span");
      label.className = "heatmap__month";
      label.textContent = item.label;
      label.style.gridColumnStart = String(item.weekIndex + 1);
      monthFragment.append(label);
    }
    months.append(monthFragment);
  }

  if (grid) {
    const fragment = document.createDocumentFragment();
    let firstDataCell = true;

    for (const cell of calendar.cells) {
      const element = document.createElement("span");
      element.className = `heatmap__cell level-${cell.level}${cell.outside ? " is-outside" : ""}`;
      element.dataset.date = cell.date;
      element.dataset.count = String(cell.count);

      if (!cell.outside) {
        const label = isEvents
          ? `${formatNumber(cell.count)} ${pluralize(cell.count, "public event")} on ${formatDate(cell.date)}`
          : `${formatNumber(cell.count)} ${pluralize(cell.count, "contribution")} on ${formatDate(cell.date)}`;
        element.dataset.label = label;
        element.setAttribute("aria-label", label);
        element.setAttribute("role", "img");
        element.tabIndex = firstDataCell ? 0 : -1;
        firstDataCell = false;
      } else {
        element.setAttribute("aria-hidden", "true");
      }

      fragment.append(element);
    }

    grid.append(fragment);
    grid.setAttribute(
      "aria-label",
      `${isEvents ? "Public activity" : "Contributions"} from ${formatDate(calendar.startDate)} to ${formatDate(
        calendar.endDate,
      )}, ${formatNumber(calendar.total)} total. Use arrow keys to inspect days.`,
    );
  }

  if (streaks) {
    const fragment = document.createDocumentFragment();

    function addStreak(label, value) {
      const item = document.createElement("span");
      item.append(label);
      const strong = document.createElement("strong");
      strong.textContent = value;
      item.append(strong);
      fragment.append(item);
    }

    if (isEvents) {
      addStreak("active days", formatNumber(calendar.activeDays));
      if (calendar.bestDay) addStreak("best day", formatNumber(calendar.bestDay.count));
    } else {
      addStreak("current streak", `${formatNumber(calendar.currentStreak)}d`);
      addStreak("longest streak", `${formatNumber(calendar.longestStreak)}d`);
      if (calendar.bestDay) addStreak("best day", formatNumber(calendar.bestDay.count));
    }

    streaks.append(fragment);
  }

  if (noteElement) {
    noteElement.textContent = note;
    noteElement.classList.toggle("is-warning", Boolean(note));
    noteElement.hidden = !note;
  }
}

export function renderLanguages(languages, { unavailable = false } = {}) {
  const bar = byId("language-bar");
  const list = byId("language-list");
  const empty = byId("languages-empty");
  const meta = byId("languages-count");

  if (!bar || !list || !empty) return;
  bar.replaceChildren();
  list.replaceChildren();

  if (!languages.length) {
    meta.textContent = "—";
    bar.hidden = true;
    list.hidden = true;
    empty.textContent = unavailable ? "Language data is unavailable right now." : "No language data yet.";
    empty.hidden = false;
    return;
  }

  bar.hidden = false;
  list.hidden = false;
  empty.hidden = true;
  meta.textContent = `${languages.length} ${pluralize(languages.length, "language")}`;

  const top = languages.slice(0, 6);
  const rest = languages.slice(6);
  const rows = top.map((item, index) => ({ ...item, tone: languageTone(index) }));

  if (rest.length) {
    rows.push({
      name: "Other",
      count: rest.reduce((sum, item) => sum + item.count, 0),
      percent: rest.reduce((sum, item) => sum + item.percent, 0),
      tone: OTHER_TONE,
      other: true,
    });
  }

  const barFragment = document.createDocumentFragment();
  for (const item of rows) {
    const segment = document.createElement("span");
    segment.className = "language-bar__segment";
    segment.style.width = `${item.percent}%`;
    segment.style.backgroundColor = item.tone;
    segment.title = `${item.name} · ${formatPercent(item.percent)}`;
    barFragment.append(segment);
  }
  bar.append(barFragment);

  const listFragment = document.createDocumentFragment();
  for (const item of rows) {
    const row = document.createElement("li");
    row.className = "language-row";

    const swatch = document.createElement("span");
    swatch.className = "language-row__swatch";
    swatch.style.backgroundColor = item.tone;

    const name = document.createElement("span");
    name.className = "language-row__name";
    name.textContent = item.name;

    const count = document.createElement("span");
    count.className = "language-row__count";
    count.textContent = `${formatNumber(item.count)} · ${formatPercent(item.percent)}`;

    row.append(swatch, name, count);
    listFragment.append(row);
  }
  list.append(listFragment);
}

function renderRepoFilters(repos, state) {
  const container = byId("repo-filters");
  if (!container) return;

  const counts = new Map();
  for (const repo of repos) {
    if (!repo.language) continue;
    counts.set(repo.language, (counts.get(repo.language) ?? 0) + 1);
  }

  const languages = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8);

  if (!repos.length) {
    container.hidden = true;
    container.replaceChildren();
    return;
  }

  container.hidden = false;
  const fragment = document.createDocumentFragment();

  function addChip(value, label, count) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = `chip${state.filter === value ? " is-active" : ""}`;
    chip.dataset.filter = value;
    chip.setAttribute("aria-pressed", state.filter === value ? "true" : "false");
    chip.append(label);
    const countElement = document.createElement("span");
    countElement.className = "chip__count";
    countElement.textContent = formatNumber(count);
    chip.append(countElement);
    fragment.append(chip);
  }

  addChip("all", "All", repos.length);
  for (const [language, count] of languages) {
    addChip(language, language, count);
  }

  container.replaceChildren(fragment);
}

export function renderRepos({ repos, publicRepos, state, featuredCount = 6, unavailable = false }) {
  const grid = byId("repo-grid");
  const template = byId("repo-card-template");
  const count = byId("repos-count");
  const sub = byId("repos-sub");
  const allLink = byId("repos-all-link");
  if (!grid || !template) return;

  const available = new Set(repos.map((repo) => repo.language).filter(Boolean));
  if (state.filter !== "all" && !available.has(state.filter)) {
    state.filter = "all";
  }

  renderRepoFilters(repos, state);

  const filtered = repos.filter((repo) => state.filter === "all" || repo.language === state.filter);
  filtered.sort((a, b) => {
    if (state.sort === "updated") {
      return new Date(b.pushedAt || b.updatedAt || 0) - new Date(a.pushedAt || a.updatedAt || 0);
    }
    return b.stars - a.stars || b.forks - a.forks;
  });

  const shown = filtered.slice(0, featuredCount);
  grid.replaceChildren();

  if (!repos.length) {
    const empty = document.createElement("p");
    empty.className = "panel__empty";
    empty.textContent = unavailable
      ? "Repository data is unavailable right now."
      : "This profile has no public repositories yet.";
    grid.append(empty);
  } else if (!shown.length) {
    const empty = document.createElement("p");
    empty.className = "panel__empty";
    empty.textContent = "No repositories match this language filter.";
    grid.append(empty);
  } else {
    const fragment = document.createDocumentFragment();

    for (const repo of shown) {
      const card = template.content.firstElementChild?.cloneNode(true);
      if (!card) continue;

      card.href = repo.htmlUrl;
      card.setAttribute("aria-label", `Open ${repo.fullName} on GitHub`);

      card.querySelector(".repo-card__name").textContent = repo.name;

      const description = card.querySelector(".repo-card__desc");
      description.textContent = repo.description || "No description.";
      description.classList.toggle("is-empty", !repo.description);

      const forkBadge = card.querySelector('[data-badge="fork"]');
      const archivedBadge = card.querySelector('[data-badge="archived"]');
      forkBadge.hidden = !repo.fork;
      archivedBadge.hidden = !repo.archived;

      const language = card.querySelector(".repo-card__lang");
      const languageName = card.querySelector(".repo-card__lang-name");
      if (repo.language) {
        languageName.textContent = repo.language;
      } else {
        language.hidden = true;
      }

      const statValues = card.querySelectorAll(".repo-card__stat-value");
      statValues[0].textContent = formatCompact(repo.stars);
      statValues[0].title = formatNumber(repo.stars);
      statValues[1].textContent = formatCompact(repo.forks);
      statValues[1].title = formatNumber(repo.forks);

      const updated = card.querySelector(".repo-card__updated");
      const updatedAt = repo.pushedAt || repo.updatedAt;
      updated.textContent = `Updated ${formatRelativeTime(updatedAt)}`;
      updated.title = formatDate(updatedAt);

      fragment.append(card);
    }

    grid.append(fragment);
  }

  if (count) {
    if (!repos.length) {
      count.textContent = unavailable ? "Repository data unavailable" : "0 public repositories";
    } else if (state.filter === "all") {
      count.textContent = `Showing ${shown.length} of ${repos.length} fetched${
        publicRepos > repos.length ? ` · ${formatNumber(publicRepos)} public total` : ""
      }`;
    } else {
      count.textContent = `Showing ${shown.length} of ${filtered.length} ${state.filter} repos`;
    }
  }

  if (sub) {
    const sortLabel = state.sort === "updated" ? "recently updated" : "sorted by stars";
    sub.textContent =
      state.filter === "all"
        ? `Public repositories · ${sortLabel}`
        : `Public repositories · ${state.filter} · ${sortLabel}`;
  }

  if (allLink) {
    const label = allLink.querySelector("span");
    if (label) {
      label.textContent = publicRepos
        ? `View all ${formatNumber(publicRepos)} repositories`
        : "View on GitHub";
    }
  }
}

function describeEvent(event) {
  const payload = event.payload || {};
  const repo = event.repoName || "GitHub";
  let action = "was active in";
  let detail = "";
  let icon = "pulse";
  let url = event.repoUrl;

  switch (event.type) {
    case "PushEvent": {
      const commits = Array.isArray(payload.commits) ? payload.commits : [];
      const count = commits.length || Number(payload.size) || 0;
      const branch = String(payload.ref || "").replace(/^refs\/heads\//, "");
      const message = String(commits[0]?.message || "").split("\n")[0];
      action = count > 0 ? `pushed ${formatNumber(count)} ${pluralize(count, "commit")} to` : "pushed to";
      detail = [branch, message].filter(Boolean).join(" · ");
      icon = "git-commit";
      if (payload.head && /^[0-9a-f]{7,40}$/i.test(String(payload.head))) {
        url = `${event.repoUrl}/commit/${payload.head}`;
      }
      break;
    }
    case "PullRequestEvent": {
      const number = payload.number || payload.pull_request?.number;
      const merged = Boolean(payload.pull_request?.merged);
      const verb = merged ? "merged" : String(payload.action || "updated");
      action = `${verb} pull request ${number ? `#${number}` : ""} in`.replace("  ", " ");
      detail = String(payload.pull_request?.title || "");
      icon = "git-pull-request";
      url = sanitizeHttpUrl(payload.pull_request?.html_url) || event.repoUrl;
      break;
    }
    case "IssuesEvent": {
      const number = payload.issue?.number || payload.number;
      action = `${String(payload.action || "updated")} issue ${number ? `#${number}` : ""} in`.replace("  ", " ");
      detail = String(payload.issue?.title || "");
      icon = "issue-opened";
      url = sanitizeHttpUrl(payload.issue?.html_url) || event.repoUrl;
      break;
    }
    case "CreateEvent": {
      const refType = String(payload.ref_type || "ref");
      if (refType === "repository") {
        action = "created a repository";
      } else {
        action = `created ${refType} ${payload.ref || ""} in`.replace("  ", " ");
      }
      icon = refType === "tag" ? "tag" : refType === "branch" ? "git-branch" : "repo";
      break;
    }
    case "DeleteEvent": {
      action = `deleted ${payload.ref_type || "ref"} ${payload.ref || ""} in`.replace("  ", " ");
      icon = "x";
      break;
    }
    case "ForkEvent":
      action = "forked";
      detail = payload.forkee?.full_name ? `to ${payload.forkee.full_name}` : "";
      icon = "repo-forked";
      url = sanitizeHttpUrl(payload.forkee?.html_url) || event.repoUrl;
      break;
    case "WatchEvent":
      action = "starred";
      icon = "star";
      break;
    case "ReleaseEvent": {
      const tag = payload.release?.tag_name || "a release";
      action = `published ${tag} in`;
      detail = String(payload.release?.name || "");
      icon = "rocket";
      url = sanitizeHttpUrl(payload.release?.html_url) || event.repoUrl;
      break;
    }
    case "PublicEvent":
      action = "made public";
      icon = "eye";
      break;
    case "MemberEvent":
      action = "added a collaborator to";
      detail = String(payload.member?.login || "");
      icon = "people";
      break;
    case "PullRequestReviewEvent":
      action = "reviewed a pull request in";
      detail = String(payload.pull_request?.title || "");
      icon = "eye";
      url = sanitizeHttpUrl(payload.review?.html_url) || sanitizeHttpUrl(payload.pull_request?.html_url) || event.repoUrl;
      break;
    case "PullRequestReviewCommentEvent":
      action = "commented on a pull request in";
      detail = String(payload.pull_request?.title || "");
      icon = "git-pull-request";
      url = sanitizeHttpUrl(payload.comment?.html_url) || event.repoUrl;
      break;
    case "IssueCommentEvent":
      action = `commented on issue ${payload.issue?.number ? `#${payload.issue.number}` : ""} in`.replace("  ", " ");
      detail = String(payload.issue?.title || "");
      icon = "issue-opened";
      url = sanitizeHttpUrl(payload.comment?.html_url) || event.repoUrl;
      break;
    case "CommitCommentEvent":
      action = "commented on a commit in";
      detail = String(payload.comment?.body || "");
      icon = "code";
      url = sanitizeHttpUrl(payload.comment?.html_url) || event.repoUrl;
      break;
    case "GollumEvent":
      action = "updated the wiki in";
      icon = "code";
      break;
    default:
      action = "was active in";
      icon = "pulse";
  }

  return { action, detail, icon, url: sanitizeHttpUrl(url) || event.repoUrl, repo };
}

export function renderActivity(events, limit = 8, { unavailable = false } = {}) {
  const list = byId("activity-list");
  const template = byId("activity-template");
  const empty = byId("activity-empty");
  const count = byId("activity-count");
  if (!list || !template) return;

  list.replaceChildren();
  const sorted = [...events].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const shown = sorted.slice(0, limit);

  if (!shown.length) {
    if (empty) {
      empty.textContent = unavailable
        ? "Public activity is unavailable right now."
        : "No public activity in the last 90 days.";
      empty.hidden = false;
    }
    if (count) count.textContent = unavailable ? "—" : "0";
    return;
  }

  if (empty) empty.hidden = true;
  if (count) count.textContent = `last ${shown.length}`;

  const fragment = document.createDocumentFragment();
  for (const event of shown) {
    const item = template.content.firstElementChild?.cloneNode(true);
    if (!item) continue;

    const description = describeEvent(event);
    item.querySelector(".activity-item__action").textContent = description.action;

    const repoLink = item.querySelector(".activity-item__repo");
    repoLink.textContent = description.repo;
    repoLink.href = description.url;
    repoLink.title = description.repo;

    const detail = item.querySelector(".activity-item__detail");
    if (description.detail) {
      detail.textContent = description.detail;
      detail.hidden = false;
    }

    const time = item.querySelector(".activity-item__time");
    const date = new Date(event.createdAt);
    if (!Number.isNaN(date.getTime())) {
      time.dateTime = date.toISOString();
      time.textContent = formatRelativeTime(date);
      time.title = formatDate(date);
    } else {
      time.textContent = "unknown time";
    }

    fragment.append(item);
  }

  list.append(fragment);
}

export function renderRecentSearches(logins) {
  const wrap = byId("recent-wrap");
  const list = byId("recent-list");
  if (!wrap || !list) return;

  wrap.hidden = !logins.length;
  list.replaceChildren();
  if (!logins.length) return;

  const fragment = document.createDocumentFragment();
  for (const login of logins) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "recent__item";
    button.dataset.user = login;
    button.textContent = `@${login}`;
    fragment.append(button);
  }
  list.append(fragment);
}

export function renderRate(rate) {
  const pill = byId("api-pill");
  const pillText = byId("api-pill-text");
  const rateStatus = byId("rate-status");
  if (!pill || !pillText) return;

  pill.classList.remove("is-low", "is-limit");

  if (!rate || !Number.isFinite(rate.remaining) || !Number.isFinite(rate.limit)) {
    pillText.textContent = "public data";
    pill.title = "Public GitHub API";
    if (rateStatus) rateStatus.textContent = "API —";
    return;
  }

  pillText.textContent = `API ${rate.remaining}/${rate.limit}`;
  pill.title = `GitHub API: ${rate.remaining} of ${rate.limit} requests remaining`;
  if (rateStatus) rateStatus.textContent = `${rate.remaining}/${rate.limit} left`;

  if (rate.remaining === 0) {
    pill.classList.add("is-limit");
    pillText.textContent = "API limited";
  } else if (rate.remaining <= 5) {
    pill.classList.add("is-low");
  }
}

export function renderSyncStatus(text, state = "fresh") {
  const status = byId("sync-status");
  const wrapper = byId("sync-state");
  if (status) status.textContent = text;
  if (!wrapper) return;
  wrapper.classList.toggle("is-stale", state === "stale");
  wrapper.classList.toggle("is-error", state === "error");
}

export function renderError({ kicker = "Couldn't load profile", title, message }) {
  setText("error-kicker", kicker);
  setText("error-title", title);
  setText("error-message", message);
  setView("error");
}

export function setView(view) {
  const app = byId("main");
  const dashboard = byId("dashboard");
  const skeleton = byId("skeleton");
  const errorPanel = byId("error-panel");

  if (app) app.dataset.view = view;
  if (dashboard) dashboard.hidden = view !== "ready";
  if (skeleton) skeleton.hidden = view !== "loading";
  if (errorPanel) errorPanel.hidden = view !== "error";
  if (view !== "ready") hideCacheBanner();
}

export function setSearchLoading(isLoading) {
  const button = byId("search-submit");
  const label = byId("search-submit-label");
  const form = byId("search-form");
  if (!button || !label) return;

  button.classList.toggle("is-loading", isLoading);
  button.disabled = isLoading;
  button.setAttribute("aria-label", isLoading ? "Reading profile" : "Read profile");
  label.textContent = isLoading ? "Reading" : "Read profile";
  if (form) form.setAttribute("aria-busy", isLoading ? "true" : "false");
}

export function showSearchError(message) {
  const error = byId("search-error");
  const input = byId("username");
  if (!error) return;
  error.textContent = message;
  error.hidden = false;
  if (input) input.setAttribute("aria-invalid", "true");
}

export function clearSearchError() {
  const error = byId("search-error");
  const input = byId("username");
  if (error) {
    error.textContent = "";
    error.hidden = true;
  }
  if (input) input.removeAttribute("aria-invalid");
}

export function showCacheBanner(message) {
  const banner = byId("cache-banner");
  const text = byId("cache-banner-text");
  if (!banner || !text) return;
  text.textContent = message;
  banner.hidden = false;
}

export function hideCacheBanner() {
  const banner = byId("cache-banner");
  if (banner) banner.hidden = true;
}

export function setRefreshLoading(isLoading) {
  const button = byId("refresh-button");
  if (!button) return;
  button.classList.toggle("is-loading", isLoading);
  button.disabled = isLoading;
  button.setAttribute("aria-busy", isLoading ? "true" : "false");
}

export function showToast(message) {
  const toast = byId("toast");
  if (!toast) return;
  if (toastTimer) window.clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add("is-visible");
  toastTimer = window.setTimeout(() => {
    toast.classList.remove("is-visible");
  }, 2400);
}

export function announce(message) {
  const status = byId("sr-status");
  if (!status) return;
  status.textContent = "";
  window.setTimeout(() => {
    status.textContent = message;
  }, 30);
}

export function initHeatmapTooltip() {
  const heatmap = byId("heatmap");
  const grid = byId("heatmap-grid");
  const tooltip = byId("heatmap-tooltip");
  if (!heatmap || !grid || !tooltip || heatmap.dataset.tooltipBound === "true") return;
  heatmap.dataset.tooltipBound = "true";

  function hide() {
    tooltip.hidden = true;
    tooltip.classList.remove("is-below");
  }

  function show(cell) {
    const label = cell.dataset.label;
    if (!label) return;

    const heatmapRect = heatmap.getBoundingClientRect();
    const cellRect = cell.getBoundingClientRect();
    const left = clamp(
      cellRect.left - heatmapRect.left + cellRect.width / 2,
      72,
      Math.max(72, heatmapRect.width - 72),
    );
    const below = cellRect.top - heatmapRect.top < 34;
    const top = below ? cellRect.bottom - heatmapRect.top : cellRect.top - heatmapRect.top;

    tooltip.textContent = label;
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
    tooltip.classList.toggle("is-below", below);
    tooltip.hidden = false;
  }

  grid.addEventListener("pointerover", (event) => {
    const cell = event.target.closest?.(".heatmap__cell[data-label]");
    if (cell) show(cell);
  });

  grid.addEventListener("pointerout", (event) => {
    const cell = event.target.closest?.(".heatmap__cell[data-label]");
    if (!cell) return;
    const next = event.relatedTarget?.closest?.(".heatmap__cell[data-label]");
    if (next !== cell) hide();
  });

  grid.addEventListener("focusin", (event) => {
    const cell = event.target.closest?.(".heatmap__cell[data-label]");
    if (cell) show(cell);
  });

  grid.addEventListener("focusout", (event) => {
    const next = event.relatedTarget?.closest?.(".heatmap__cell[data-label]");
    if (!next) hide();
  });

  grid.addEventListener("keydown", (event) => {
    const cell = event.target.closest?.(".heatmap__cell[data-label]");
    if (!cell) return;

    const cells = [...grid.querySelectorAll(".heatmap__cell[data-label]")];
    const index = cells.indexOf(cell);
    let nextIndex = null;

    if (event.key === "ArrowRight") nextIndex = index + 1;
    if (event.key === "ArrowLeft") nextIndex = index - 1;
    if (event.key === "ArrowDown") nextIndex = index + 7;
    if (event.key === "ArrowUp") nextIndex = index - 7;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = cells.length - 1;

    if (nextIndex === null) return;
    event.preventDefault();
    const next = cells[clamp(nextIndex, 0, cells.length - 1)];
    if (!next) return;
    for (const item of cells) item.tabIndex = item === next ? 0 : -1;
    next.focus();
  });

  heatmap.addEventListener("pointerleave", hide);
  window.addEventListener("scroll", hide, { passive: true });
  window.addEventListener("resize", hide, { passive: true });
}
