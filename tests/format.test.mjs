import assert from "node:assert/strict";
import test from "node:test";

import {
  displayHostname,
  formatAccountAge,
  formatCompact,
  formatDate,
  formatMonthYear,
  formatNumber,
  formatPercent,
  formatRelativeTime,
  initialsFor,
  normalizeUsername,
  parseDateOnly,
  pluralize,
  sanitizeHttpUrl,
} from "../assets/js/format.js";

test("normalizeUsername accepts handles, @mentions, and profile URLs", () => {
  assert.equal(normalizeUsername("Torvalds").login, "torvalds");
  assert.equal(normalizeUsername("@octocat").login, "octocat");
  assert.equal(normalizeUsername("  sindresorhus  ").login, "sindresorhus");
  assert.equal(normalizeUsername("https://github.com/gaearon").login, "gaearon");
  assert.equal(normalizeUsername("http://www.github.com/yyx990803/repo").login, "yyx990803");
  assert.equal(normalizeUsername("github.com/foo?tab=repositories").login, "foo");
  assert.equal(normalizeUsername("user-name").login, "user-name");
});

test("normalizeUsername rejects empty and malformed handles", () => {
  assert.match(normalizeUsername("").error, /Enter a GitHub username/);
  assert.match(normalizeUsername(null).error, /Enter a GitHub username/);
  assert.match(normalizeUsername("-leading").error, /doesn't look like/);
  assert.match(normalizeUsername("trailing-").error, /doesn't look like/);
  assert.match(normalizeUsername("two--hyphens").error, /doesn't look like/);
  assert.match(normalizeUsername("has space").error, /doesn't look like/);
  assert.match(normalizeUsername("a".repeat(40)).error, /doesn't look like/);
  assert.equal(normalizeUsername("a".repeat(39)).login, "a".repeat(39));
});

test("sanitizeHttpUrl only allows http and https", () => {
  assert.equal(sanitizeHttpUrl("https://example.com/path"), "https://example.com/path");
  assert.equal(sanitizeHttpUrl("example.com"), "https://example.com/");
  assert.equal(sanitizeHttpUrl("javascript:alert(1)"), null);
  assert.equal(sanitizeHttpUrl("data:text/html,<script>alert(1)</script>"), null);
  assert.equal(sanitizeHttpUrl("mailto:person@example.com"), null);
  assert.equal(sanitizeHttpUrl(""), null);
  assert.equal(sanitizeHttpUrl(null), null);
});

test("displayHostname strips protocol and www", () => {
  assert.equal(displayHostname("https://www.example.com/a"), "example.com");
  assert.equal(displayHostname("example.com"), "example.com");
});

test("number and percent formatting", () => {
  assert.equal(formatNumber(1234567), "1,234,567");
  assert.equal(formatNumber("42"), "42");
  assert.equal(formatNumber(undefined), "0");
  assert.equal(formatCompact(999), "999");
  assert.equal(formatCompact(1234), "1.2K");
  assert.equal(formatCompact(2_500_000), "2.5M");
  assert.equal(formatPercent(42.4), "42%");
  assert.equal(formatPercent(42.44, 1), "42.4%");
});

test("relative time buckets are stable against a fixed clock", () => {
  const now = Date.UTC(2026, 11, 3, 12, 0, 0);
  const ago = (ms) => formatRelativeTime(new Date(now - ms), now);

  assert.equal(ago(10_000), "just now");
  assert.equal(ago(60_000), "1m ago");
  assert.equal(ago(5 * 60_000), "5m ago");
  assert.equal(ago(3 * 3_600_000), "3h ago");
  assert.equal(ago(5 * 86_400_000), "5d ago");
  assert.equal(ago(90 * 86_400_000), "3mo ago");
  assert.equal(ago(2 * 365 * 86_400_000), "2y ago");
  assert.equal(formatRelativeTime("not a date"), "unknown");
});

test("account age reports years and months", () => {
  const now = Date.UTC(2026, 11, 3, 12, 0, 0);
  const older = formatAccountAge("2011-09-01T00:00:00Z", now);
  assert.equal(older.value, "15y");
  assert.equal(older.note, "since 2011");

  const newer = formatAccountAge("2026-06-03T00:00:00Z", now);
  assert.equal(newer.value, "6mo");
  assert.equal(newer.note, "since Jun 2026");

  assert.deepEqual(formatAccountAge("nope", now), { value: "—", note: "since —" });
});

test("dates parse as UTC calendar days", () => {
  const date = parseDateOnly("2024-02-29");
  assert.ok(date instanceof Date);
  assert.equal(date.toISOString(), "2024-02-29T00:00:00.000Z");
  assert.equal(parseDateOnly("2024-02-30"), null);
  assert.equal(parseDateOnly("29-02-2024"), null);
  assert.equal(formatDate("2024-02-29T00:00:00Z"), "Feb 29, 2024");
  assert.equal(formatMonthYear("2024-02-29T00:00:00Z"), "Feb 2024");
});

test("small display helpers", () => {
  assert.equal(initialsFor("Ada Lovelace", "ada"), "AL");
  assert.equal(initialsFor("", "torvalds"), "TO");
  assert.equal(initialsFor("", ""), "?");
  assert.equal(pluralize(1, "repo"), "repo");
  assert.equal(pluralize(0, "repo"), "repos");
  assert.equal(pluralize(2, "commit", "commits"), "commits");
});
