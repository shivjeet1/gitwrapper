const compactFormatter = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});

const numberFormatter = new Intl.NumberFormat("en");

const dateFormatter = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

const monthFormatter = new Intl.DateTimeFormat("en", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const shortMonthFormatter = new Intl.DateTimeFormat("en", {
  month: "short",
  timeZone: "UTC",
});

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function formatNumber(value) {
  return numberFormatter.format(Number(value) || 0);
}

export function formatCompact(value) {
  const number = Number(value) || 0;
  return Math.abs(number) < 1000 ? formatNumber(number) : compactFormatter.format(number);
}

export function formatPercent(value, digits = 0) {
  return `${Number(value).toFixed(digits)}%`;
}

export function parseDateOnly(value) {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month, day));

  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return date;
}

export function formatDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown date";
  return dateFormatter.format(date);
}

export function formatMonthYear(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown date";
  return monthFormatter.format(date);
}

export function formatShortMonth(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return shortMonthFormatter.format(date);
}

export function formatRelativeTime(value, now = Date.now()) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "unknown";

  const seconds = Math.max(0, Math.floor((now - date.getTime()) / 1000));
  if (seconds < 45) return "just now";
  if (seconds < 90) return "1m ago";

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;

  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;

  const years = Math.floor(months / 12);
  return `${years}y ago`;
}

export function formatAccountAge(createdAt, now = Date.now()) {
  const created = new Date(createdAt);
  if (Number.isNaN(created.getTime())) {
    return { value: "—", note: "since —" };
  }

  const elapsed = Math.max(0, now - created.getTime());
  const years = elapsed / 31_557_600_000;
  if (years >= 1) {
    return {
      value: `${Math.floor(years)}y`,
      note: `since ${created.getUTCFullYear()}`,
    };
  }

  const months = Math.max(1, Math.floor(elapsed / 2_629_800_000));
  return {
    value: `${months}mo`,
    note: `since ${formatMonthYear(created)}`,
  };
}

export function normalizeUsername(raw) {
  let value = String(raw ?? "").trim();
  value = value
    .replace(/^https?:\/\/(?:www\.)?github\.com\//i, "")
    .replace(/^github\.com\//i, "")
    .replace(/^@+/, "")
    .replace(/[/?#].*$/, "")
    .trim();

  if (!value) {
    return { login: null, error: "Enter a GitHub username to load a profile." };
  }

  if (!/^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i.test(value)) {
    return {
      login: null,
      error: "That doesn't look like a GitHub username. Use letters, numbers, and single hyphens.",
    };
  }

  return { login: value.toLowerCase(), error: null };
}

export function sanitizeHttpUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const value = raw.trim();
  const candidate = /^[a-z][a-z\d+.-]*:/i.test(value) ? value : `https://${value}`;

  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.href;
  } catch {
    return null;
  }
}

export function displayHostname(raw) {
  const safe = sanitizeHttpUrl(raw);
  if (!safe) return raw;
  try {
    return new URL(safe).hostname.replace(/^www\./, "");
  } catch {
    return raw;
  }
}

export function pluralize(count, singular, plural = `${singular}s`) {
  return Number(count) === 1 ? singular : plural;
}

export function initialsFor(name, login) {
  const source = String(name || login || "?").trim();
  const words = source.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}
