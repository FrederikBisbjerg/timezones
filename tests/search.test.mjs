// @ts-check
// Search helpers: offset searches like "GMT+5" (offsetQuery in time.js) and the keywords in data.js.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const t = createRequire(import.meta.url)("../time.js");
const data = vm.runInNewContext(readFileSync(new URL("../data.js", import.meta.url), "utf8") + ";({ ZONES, EXTRA_CITIES })");

test("offsetQuery reads GMT and UTC offsets", () => {
  const cases = [
    ["gmt+5", 300], ["utc-3", -180], ["utc+5:30", 330], ["gmt +5:45", 345], ["utc+0530", 330],
    ["gmt−3", -180], ["utc+0", 0], ["gmt-0", 0], ["utc+14", 840], ["gmt-12", -720],
  ];
  for (const [text, minutes] of cases) assert.equal(t.offsetQuery(text), minutes, text);
});

test("offsetQuery leaves other searches alone", () => {
  for (const text of ["gmt", "utc", "miami", "et", "gmt+", "gmt+5:75", "gmt+999", "+5", "bst+1"]) {
    assert.equal(t.offsetQuery(text), null, text);
  }
});

test("an offset search finds the zones at that offset", () => {
  const winter = new Date("2026-12-11T09:00:00Z");
  assert.equal(t.offsetMinutes(winter, "Asia/Karachi"), t.offsetQuery("gmt+5"));
  assert.equal(t.offsetMinutes(winter, "Asia/Kolkata"), t.offsetQuery("utc+5:30"));
  assert.equal(t.offsetMinutes(winter, "America/Sao_Paulo"), t.offsetQuery("gmt-3"));
});

test("København and Kobenhavn are keywords of Copenhagen", () => {
  const entry = data.EXTRA_CITIES.find((c) => c.name === "Copenhagen");
  assert.ok(entry, "Copenhagen is not in EXTRA_CITIES");
  assert.equal(entry.zoneID, "Europe/Copenhagen");
  assert.deepEqual([...entry.keywords], ["København", "Kobenhavn"]); // copied: arrays from the vm context have another prototype
});
