// @ts-check
// Shared working hours (sharedWorkSteps and stepRuns in time.js): the slider steps at which every city on
// screen is in working hours, 09:00 to 17:59 on its own clock. Cases from the 11 Dec 2026 audit.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const t = createRequire(import.meta.url)("../time.js");
const FOUR = ["Asia/Dubai", "Europe/Copenhagen", "Europe/London", "Asia/Singapore"];
const steps = (date, anchor, zones) => [...t.sharedWorkSteps(date, anchor, zones, 15)];
const runs = (list) => t.stepRuns(list, 15).map((r) => [...r]);

test("Dubai, Copenhagen, London and Singapore share 13:00 to 14:00 Dubai time", () => {
  const found = steps("2026-12-11", "Asia/Dubai", FOUR);
  assert.deepEqual(found, [780, 795, 810, 825]); // 4 of 96 steps: 13:00, 13:15, 13:30, 13:45
  assert.deepEqual(runs(found), [[780, 840]]);
});

test("adding New York leaves no shared working hours", () => {
  assert.deepEqual(steps("2026-12-11", "Asia/Dubai", [...FOUR, "America/New_York"]), []);
  assert.deepEqual(steps("2026-12-11", "Asia/Dubai", ["Asia/Dubai", "Europe/Copenhagen", "Europe/London", "America/New_York"]), []);
});

test("the steps follow the selected city's clock", () => {
  assert.deepEqual(runs(steps("2026-12-11", "Asia/Singapore", FOUR)), [[1020, 1080]]); // 17:00 to 18:00 Singapore time
});

test("one city alone works 09:00 to 18:00, also on a day the clocks change", () => {
  assert.deepEqual(runs(steps("2026-12-11", "Europe/Copenhagen", ["Europe/Copenhagen"])), [[540, 1080]]);
  assert.deepEqual(runs(steps("2027-03-28", "Europe/Copenhagen", ["Europe/Copenhagen"])), [[540, 1080]]);
});

test("stepRuns splits separate windows", () => {
  assert.deepEqual(runs([0, 15, 30, 600, 615]), [[0, 45], [600, 630]]);
  assert.deepEqual(runs([]), []);
});
