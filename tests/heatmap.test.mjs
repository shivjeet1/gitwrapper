import assert from "node:assert/strict";
import test from "node:test";

import {
  addDays,
  buildCalendar,
  buildEventCalendar,
  computeStreaks,
  dateKey,
  levelForCount,
} from "../assets/js/heatmap.js";

const day = (count, outside = false, date = "2024-01-01") => ({ count, outside, date });

test("levelForCount maps counts into five buckets", () => {
  assert.equal(levelForCount(0, 100), 0);
  assert.equal(levelForCount(1, 100), 1);
  assert.equal(levelForCount(25, 100), 1);
  assert.equal(levelForCount(26, 100), 2);
  assert.equal(levelForCount(50, 100), 2);
  assert.equal(levelForCount(51, 100), 3);
  assert.equal(levelForCount(75, 100), 3);
  assert.equal(levelForCount(76, 100), 4);
  assert.equal(levelForCount(1, 1), 1);
});

test("computeStreaks finds current, longest, active days, and best day", () => {
  const days = [
    day(1, false, "2024-01-01"),
    day(2, false, "2024-01-02"),
    day(0, false, "2024-01-03"),
    day(4, false, "2024-01-04"),
    day(3, false, "2024-01-05"),
    day(5, false, "2024-01-06"),
    day(1, true, "2024-01-07"),
  ];

  const streaks = computeStreaks(days);
  assert.equal(streaks.currentStreak, 3);
  assert.equal(streaks.longestStreak, 3);
  assert.equal(streaks.activeDays, 5);
  assert.deepEqual(streaks.bestDay, { date: "2024-01-06", count: 5 });
});

test("computeStreaks handles a trailing zero", () => {
  const streaks = computeStreaks([
    day(2, false, "2024-01-01"),
    day(2, false, "2024-01-02"),
    day(0, false, "2024-01-03"),
  ]);
  assert.equal(streaks.currentStreak, 0);
  assert.equal(streaks.longestStreak, 2);
});

test("buildCalendar lays a short range into a Sunday-first grid", () => {
  const calendar = buildCalendar([
    { date: "2024-01-01", count: 1, level: 1 },
    { date: "2024-01-02", count: 2, level: 2 },
    { date: "2024-01-03", count: 3, level: 3 },
  ]);

  assert.ok(calendar);
  assert.equal(calendar.mode, "contributions");
  assert.equal(calendar.weeks, 1);
  assert.equal(calendar.cells.length, 7);
  assert.equal(calendar.startDate, "2024-01-01");
  assert.equal(calendar.endDate, "2024-01-03");
  assert.equal(calendar.total, 6);
  assert.equal(calendar.maxCount, 3);
  assert.equal(calendar.activeDays, 3);
  assert.equal(calendar.currentStreak, 3);
  assert.equal(calendar.longestStreak, 3);
  assert.deepEqual(calendar.bestDay, { date: "2024-01-03", count: 3 });

  assert.equal(calendar.cells[0].outside, true);
  assert.equal(calendar.cells[0].date, "2023-12-31");
  assert.equal(calendar.cells[1].date, "2024-01-01");
  assert.equal(calendar.cells[1].level, 1);
  assert.equal(calendar.cells[3].date, "2024-01-03");
  assert.equal(calendar.cells[3].level, 3);
  assert.equal(calendar.cells[6].outside, true);
  assert.equal(calendar.monthLabels[0].label, "Jan");
  assert.equal(calendar.monthLabels[0].weekIndex, 0);
});

test("buildCalendar sorts input and preserves API levels", () => {
  const calendar = buildCalendar([
    { date: "2024-01-03", count: 1, level: 4 },
    { date: "2024-01-01", count: 9, level: 1 },
  ]);

  assert.ok(calendar);
  assert.equal(calendar.cells[1].date, "2024-01-01");
  assert.equal(calendar.cells[1].level, 1);
  assert.equal(calendar.cells[3].date, "2024-01-03");
  assert.equal(calendar.cells[3].level, 4);
  assert.equal(calendar.total, 10);
});

test("buildCalendar derives levels when the API omits them", () => {
  const calendar = buildCalendar([
    { date: "2024-01-01", count: 1 },
    { date: "2024-01-02", count: 2 },
    { date: "2024-01-03", count: 4 },
  ]);

  assert.ok(calendar);
  assert.equal(calendar.cells[1].level, 1);
  assert.equal(calendar.cells[2].level, 2);
  assert.equal(calendar.cells[3].level, 4);
});

test("buildCalendar rejects empty and invalid input", () => {
  assert.equal(buildCalendar(null), null);
  assert.equal(buildCalendar([]), null);
  assert.equal(buildCalendar([{ date: "not-a-date", count: 1 }]), null);
  assert.equal(buildCalendar([{ date: "2024-01-01", count: "x" }]), null);
});

test("buildCalendar prefers the later month when two labels share a week", () => {
  const calendar = buildCalendar([
    { date: "2025-11-30", count: 1 },
    { date: "2025-12-01", count: 1 },
  ]);

  assert.ok(calendar);
  assert.equal(calendar.monthLabels.length, 1);
  assert.equal(calendar.monthLabels[0].label, "Dec");
  assert.equal(calendar.monthLabels[0].weekIndex, 0);
});

test("buildEventCalendar aggregates public events by UTC day", () => {
  const now = Date.UTC(2024, 0, 10, 12, 0, 0);
  const calendar = buildEventCalendar(
    [
      { createdAt: "2024-01-08T01:00:00Z" },
      { createdAt: "2024-01-08T22:00:00Z" },
      { createdAt: "2024-01-10T09:00:00Z" },
      { createdAt: "2024-01-01T09:00:00Z" },
      { createdAt: "bad-date" },
    ],
    3,
    now,
  );

  assert.ok(calendar);
  assert.equal(calendar.mode, "events");
  assert.equal(calendar.weeks, 1);
  assert.equal(calendar.startDate, "2024-01-08");
  assert.equal(calendar.endDate, "2024-01-10");
  assert.equal(calendar.total, 3);
  assert.equal(calendar.activeDays, 2);
  assert.deepEqual(calendar.bestDay, { date: "2024-01-08", count: 2 });
  assert.equal(calendar.cells[2].date, "2024-01-09");
  assert.equal(calendar.cells[2].count, 0);
  assert.equal(calendar.cells[3].date, "2024-01-10");
  assert.equal(calendar.cells[3].level, 1);
});

test("buildEventCalendar handles no events without crashing", () => {
  const calendar = buildEventCalendar([], 90, Date.UTC(2024, 0, 10, 12, 0, 0));
  assert.ok(calendar);
  assert.equal(calendar.total, 0);
  assert.equal(calendar.activeDays, 0);
  assert.equal(calendar.bestDay, null);
  assert.equal(calendar.cells.length, calendar.weeks * 7);
});

test("addDays and dateKey stay in UTC", () => {
  const date = new Date(Date.UTC(2024, 0, 1));
  assert.equal(dateKey(addDays(date, 31)), "2024-02-01");
  assert.equal(dateKey(addDays(date, -1)), "2023-12-31");
});
