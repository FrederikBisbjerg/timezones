// @ts-check
// Time maths in time.js: fixed edge cases (clock changes, half- and quarter-hour zones, the date line)
// and a sampled round trip over every zone the runtime knows. Expected values are the published rules for 2026.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const t = createRequire(import.meta.url)("../time.js");
const at = (iso) => new Date(iso);

test("offsets of half-hour, quarter-hour and date-line zones", () => {
  const cases = [
    ["Asia/Dubai", "2026-06-01T00:00Z", 240], ["UTC", "2026-06-01T00:00Z", 0],
    ["Asia/Kolkata", "2026-06-01T00:00Z", 330], ["Asia/Kathmandu", "2026-06-01T00:00Z", 345],
    ["Asia/Tehran", "2026-06-01T00:00Z", 210], ["Australia/Eucla", "2026-06-01T00:00Z", 525],
    ["Pacific/Marquesas", "2026-06-01T00:00Z", -570], ["Pacific/Kiritimati", "2026-06-01T00:00Z", 840],
    ["Pacific/Pago_Pago", "2026-06-01T00:00Z", -660],
    ["America/St_Johns", "2026-01-15T00:00Z", -210], ["America/St_Johns", "2026-07-15T00:00Z", -150],
    ["Australia/Adelaide", "2026-01-15T00:00Z", 630], ["Australia/Adelaide", "2026-07-15T00:00Z", 570],
    ["Pacific/Chatham", "2026-01-15T00:00Z", 825], ["Pacific/Chatham", "2026-07-15T00:00Z", 765],
    ["Australia/Lord_Howe", "2026-01-15T00:00Z", 660], ["Australia/Lord_Howe", "2026-07-15T00:00Z", 630],
  ];
  for (const [zone, iso, minutes] of cases) assert.equal(t.offsetMinutes(at(iso), zone), minutes, `${zone} at ${iso}`);
});

test("offsets either side of the 2026 clock changes", () => {
  const cases = [
    ["America/New_York", "2026-03-08T06:59Z", -300], ["America/New_York", "2026-03-08T07:00Z", -240],
    ["America/New_York", "2026-11-01T05:59Z", -240], ["America/New_York", "2026-11-01T06:00Z", -300],
    ["Europe/Copenhagen", "2026-03-29T00:59Z", 60], ["Europe/Copenhagen", "2026-03-29T01:00Z", 120],
    ["Europe/London", "2026-10-25T00:59Z", 60], ["Europe/London", "2026-10-25T01:00Z", 0],
    ["Australia/Sydney", "2026-04-04T15:59Z", 660], ["Australia/Sydney", "2026-04-04T16:00Z", 600],
    ["Australia/Sydney", "2026-10-03T15:59Z", 600], ["Australia/Sydney", "2026-10-03T16:00Z", 660],
  ];
  for (const [zone, iso, minutes] of cases) assert.equal(t.offsetMinutes(at(iso), zone), minutes, `${zone} at ${iso}`);
});

test("wall time to instant, including skipped and repeated times", () => {
  const cases = [
    ["2026-12-11T13:00", "Asia/Dubai", "2026-12-11T09:00:00.000Z", "ordinary time"],
    ["2026-12-31T23:30", "Pacific/Kiritimati", "2026-12-31T09:30:00.000Z", "date line, +14"],
    ["2026-03-08T02:30", "America/New_York", "2026-03-08T07:30:00.000Z", "skipped: moves forward to 03:30"],
    ["2026-03-29T02:30", "Europe/Copenhagen", "2026-03-29T01:30:00.000Z", "skipped: moves forward to 03:30"],
    ["2026-10-04T02:15", "Australia/Lord_Howe", "2026-10-03T15:45:00.000Z", "skipped half hour: moves to 02:45"],
    ["2026-11-01T01:30", "America/New_York", "2026-11-01T05:30:00.000Z", "repeated: first occurrence"],
    ["2026-10-25T02:30", "Europe/Copenhagen", "2026-10-25T00:30:00.000Z", "repeated: first occurrence"],
  ];
  for (const [wall, zone, iso, why] of cases) assert.equal(t.wallToInstant(wall, zone).toISOString(), iso, `${zone} ${wall} (${why})`);
});

test("instant to wall time and day offsets across the date line", () => {
  const i = at("2026-12-31T10:00Z");
  assert.equal(t.instantToWall(i, "Pacific/Kiritimati"), "2027-01-01T00:00");
  assert.equal(t.instantToWall(i, "Pacific/Pago_Pago"), "2026-12-30T23:00");
  assert.equal(t.dayOffset(i, "Pacific/Kiritimati", "Pacific/Pago_Pago"), 2);
  assert.equal(t.dayOffset(i, "Pacific/Pago_Pago", "Pacific/Kiritimati"), -2);
  assert.equal(t.dayOffset(i, "Asia/Dubai", "Asia/Dubai"), 0);
});

test("labels", () => {
  const june = at("2026-06-01T00:00Z");
  assert.equal(t.hoursLabel(90), "1:30");
  assert.equal(t.hoursLabel(-120), "2");
  assert.equal(t.gmtLabel(june, "UTC"), "GMT");
  assert.equal(t.gmtLabel(june, "Asia/Kathmandu"), "GMT+5:45");
  assert.equal(t.gmtLabel(at("2026-01-15T00:00Z"), "America/St_Johns"), "GMT-3:30");
  assert.equal(t.differenceLabel(june, "Asia/Kolkata", "Asia/Dubai", "Dubai"), "1:30h ahead of Dubai");
  assert.equal(t.differenceLabel(june, "Asia/Dubai", "Asia/Kolkata", "Kolkata"), "1:30h behind Kolkata");
  assert.equal(t.differenceLabel(june, "Asia/Dubai", "Asia/Dubai", "Dubai"), "same as Dubai");
  assert.match(t.timeText(at("2026-06-01T12:00Z"), "Asia/Dubai", "24"), /^16[:.]00$/);
  assert.match(t.timeText(at("2026-06-01T12:00Z"), "Asia/Dubai", "12"), /^4[:.]00\s?p\.?\s?m\.?$/i);
});

test("day parts follow the hour on the local clock", () => {
  const dubai = (hhmm) => t.dayPart(t.wallToInstant(`2026-06-01T${hhmm}`, "Asia/Dubai"), "Asia/Dubai");
  const cases = [["06:59", "night"], ["07:00", "edge"], ["08:59", "edge"], ["09:00", "work"], ["17:59", "work"],
    ["18:00", "edge"], ["21:59", "edge"], ["22:00", "night"]];
  for (const [hhmm, part] of cases) assert.equal(dubai(hhmm), part, hhmm);
});

test("zone check", () => {
  assert.equal(t.isValidZone("Asia/Dubai"), true);
  assert.equal(t.isValidZone("Mars/Olympus_Mons"), false);
});

test("sampled round trip: instant -> wall -> instant in every zone, 2026-2027", () => {
  const zones = Intl.supportedValuesOf("timeZone");
  const start = Date.UTC(2026, 0, 1), end = Date.UTC(2028, 0, 1), hour = 3600000;
  let trips = 0, repeated = 0;
  const failures = [];
  const trip = (ms, zone) => {
    const d = new Date(ms), wall = t.instantToWall(d, zone), back = t.wallToInstant(wall, zone);
    trips++;
    if (back.getTime() === ms) return;
    // Known limit: a time the clocks repeat resolves to its first occurrence.
    if (back.getTime() < ms && t.instantToWall(back, zone) === wall) { repeated++; return; }
    failures.push(`${zone} ${d.toISOString()} -> ${wall} -> ${back.toISOString()}`);
  };
  for (const zone of zones) {
    // Every 53 hours, so each hour of the day comes up; plus every 30 minutes around each clock change.
    for (let ms = start; ms < end; ms += 53 * hour) trip(ms, zone);
    let prev = t.offsetMinutes(new Date(start), zone);
    for (let ms = start + 24 * hour; ms < end; ms += 24 * hour) {
      const off = t.offsetMinutes(new Date(ms), zone);
      if (off !== prev) for (let s = ms - 48 * hour; s <= ms; s += hour / 2) trip(s, zone);
      prev = off;
    }
  }
  assert.deepEqual(failures.slice(0, 5), [], `${failures.length} of ${trips} round trips failed`);
  assert.ok(trips > 100000, `only ${trips} round trips`);
  assert.ok(repeated > 0, "the sample should include repeated times");
});
