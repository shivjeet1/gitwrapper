import { clamp, formatShortMonth, parseDateOnly } from "./format.js";

const DAY_MS = 86_400_000;

export function addDays(date, days) {
  return new Date(date.getTime() + days * DAY_MS);
}

export function dateKey(date) {
  return date.toISOString().slice(0, 10);
}

export function levelForCount(count, max) {
  if (!count) return 0;
  if (max <= 1) return 1;
  const ratio = count / max;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

function eventLevel(count) {
  if (!count) return 0;
  if (count === 1) return 1;
  if (count <= 3) return 2;
  if (count <= 6) return 3;
  return 4;
}

export function computeStreaks(days) {
  let current = 0;
  let longest = 0;
  let run = 0;
  let activeDays = 0;
  let bestDay = null;

  for (const day of days) {
    if (day.outside) continue;
    if (day.count > 0) {
      run += 1;
      activeDays += 1;
      longest = Math.max(longest, run);
      if (!bestDay || day.count > bestDay.count) {
        bestDay = { date: day.date, count: day.count };
      }
    } else {
      run = 0;
    }
  }

  current = run;
  return { currentStreak: current, longestStreak: longest, activeDays, bestDay };
}

function monthLabelsFor(gridStart, start, end, weeks) {
  const labels = [];
  const cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
  const endMonth = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));

  while (cursor <= endMonth) {
    const weekIndex = clamp(Math.floor((cursor.getTime() - gridStart.getTime()) / (7 * DAY_MS)), 0, weeks - 1);
    const last = labels[labels.length - 1];
    const entry = { label: formatShortMonth(cursor), weekIndex };

    if (!last) {
      labels.push(entry);
    } else if (last.weekIndex === weekIndex) {
      labels[labels.length - 1] = entry;
    } else {
      labels.push(entry);
    }

    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }

  return labels;
}

export function buildCalendar(contributions) {
  if (!Array.isArray(contributions)) return null;

  const entries = contributions
    .map((entry) => {
      const date = parseDateOnly(entry?.date);
      const count = Number(entry?.count);
      if (!date || !Number.isFinite(count)) return null;
      return {
        date,
        key: dateKey(date),
        count: Math.max(0, count),
        level: Number.isInteger(entry?.level) ? clamp(entry.level, 0, 4) : null,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.date - b.date);

  if (!entries.length) return null;

  const start = entries[0].date;
  const end = entries[entries.length - 1].date;
  const gridStart = addDays(start, -start.getUTCDay());
  const gridEnd = addDays(end, 6 - end.getUTCDay());
  const weeks = Math.max(1, Math.floor((gridEnd - gridStart) / (7 * DAY_MS)) + 1);
  const byDate = new Map(entries.map((entry) => [entry.key, entry]));
  const maxCount = Math.max(...entries.map((entry) => entry.count), 1);
  const cells = [];

  for (let index = 0; index < weeks * 7; index += 1) {
    const day = addDays(gridStart, index);
    const key = dateKey(day);
    const outside = day < start || day > end;
    const entry = byDate.get(key);
    const count = entry?.count ?? 0;
    const level = outside ? 0 : entry?.level ?? levelForCount(count, maxCount);

    cells.push({
      date: key,
      count,
      level,
      outside,
    });
  }

  const dataDays = cells.filter((cell) => !cell.outside);
  const total = dataDays.reduce((sum, cell) => sum + cell.count, 0);

  return {
    mode: "contributions",
    cells,
    weeks,
    monthLabels: monthLabelsFor(gridStart, start, end, weeks),
    startDate: dateKey(start),
    endDate: dateKey(end),
    total,
    maxCount,
    ...computeStreaks(dataDays),
  };
}

export function buildEventCalendar(events, days = 90, now = Date.now()) {
  if (!Array.isArray(events)) return null;

  const nowDate = new Date(now);
  const end = new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate()));
  const start = addDays(end, -(Math.max(1, days) - 1));
  const gridStart = addDays(start, -start.getUTCDay());
  const gridEnd = addDays(end, 6 - end.getUTCDay());
  const weeks = Math.max(1, Math.floor((gridEnd - gridStart) / (7 * DAY_MS)) + 1);
  const counts = new Map();

  for (const event of events) {
    const timestamp = new Date(event?.createdAt);
    if (Number.isNaN(timestamp.getTime())) continue;
    const key = dateKey(timestamp);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const cells = [];
  for (let index = 0; index < weeks * 7; index += 1) {
    const day = addDays(gridStart, index);
    const key = dateKey(day);
    const outside = day < start || day > end;
    const count = outside ? 0 : counts.get(key) ?? 0;

    cells.push({
      date: key,
      count,
      level: outside ? 0 : eventLevel(count),
      outside,
    });
  }

  const dataDays = cells.filter((cell) => !cell.outside);

  return {
    mode: "events",
    cells,
    weeks,
    monthLabels: monthLabelsFor(gridStart, start, end, weeks),
    startDate: dateKey(start),
    endDate: dateKey(end),
    total: dataDays.reduce((sum, cell) => sum + cell.count, 0),
    maxCount: Math.max(...dataDays.map((cell) => cell.count), 1),
    ...computeStreaks(dataDays),
  };
}
