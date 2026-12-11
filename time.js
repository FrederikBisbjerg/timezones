// @ts-check
// Time maths for the page, loaded before app.js as a plain script (no build step).
// Every offset comes from the browser's own IANA database through Intl.DateTimeFormat.
// Node tests load the same file through the guarded module.exports at the end.
"use strict";

(() => {
  const partsFormatters = new Map();

  /**
   * Wall-clock parts of an instant in a zone.
   * @param {Date} date
   * @param {string} zone IANA zone ID
   * @returns {{y: number, m: number, d: number, h: number, mi: number, s: number}}
   */
  function partsIn(date, zone) {
    let f = partsFormatters.get(zone);
    if (!f) {
      f = new Intl.DateTimeFormat("en-US", {
        timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit",
      });
      partsFormatters.set(zone, f);
    }
    const o = {};
    for (const p of f.formatToParts(date)) o[p.type] = p.value;
    return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, s: +o.second };
  }

  /**
   * Minutes a zone is ahead of UTC at an instant.
   * @param {Date} date
   * @param {string} zone
   * @returns {number}
   */
  function offsetMinutes(date, zone) {
    const p = partsIn(date, zone);
    const asUTC = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
    return Math.round((asUTC - Math.floor(date.getTime() / 1000) * 1000) / 60000);
  }

  /** @param {number} n */
  const pad = (n) => String(n).padStart(2, "0");

  /**
   * "2026-11-11T16:07" as read on a clock in `zone` -> the instant it refers to.
   * @param {string} wall
   * @param {string} zone
   * @returns {Date}
   */
  function wallToInstant(wall, zone) {
    const [Y, M, D, h, mi] = wall.match(/\d+/g).map(Number);
    const guess = Date.UTC(Y, M - 1, D, h, mi);
    // The zone's offset a day either side; they differ only around a clock change.
    const before = offsetMinutes(new Date(guess - 86400000), zone);
    const after = offsetMinutes(new Date(guess + 86400000), zone);
    const first = new Date(guess - before * 60000);
    if (before === after || instantToWall(first, zone) === wall.slice(0, 16)) return first;
    const second = new Date(guess - after * 60000);
    if (instantToWall(second, zone) === wall.slice(0, 16)) return second;
    return first; // a time skipped by the clocks going forward: move it forward, as iOS does
  }

  /**
   * An instant -> "2026-11-11T16:07" as read on a clock in `zone`.
   * @param {Date} date
   * @param {string} zone
   * @returns {string}
   */
  function instantToWall(date, zone) {
    const p = partsIn(date, zone);
    return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}`;
  }

  /**
   * Calendar days between the date in `zone` and the date in `source` at one instant.
   * @param {Date} date
   * @param {string} zone
   * @param {string} source
   * @returns {number}
   */
  function dayOffset(date, zone, source) {
    const a = partsIn(date, zone), b = partsIn(date, source);
    return Math.round((Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(b.y, b.m - 1, b.d)) / 86400000);
  }

  /**
   * 90 -> "1:30", -120 -> "2" (no sign).
   * @param {number} minutes
   * @returns {string}
   */
  function hoursLabel(minutes) {
    const abs = Math.abs(minutes), h = Math.floor(abs / 60), m = abs % 60;
    return m === 0 ? `${h}` : `${h}:${pad(m)}`;
  }

  /**
   * "GMT", "GMT+4" or "GMT-3:30" for a zone at an instant.
   * @param {Date} date
   * @param {string} zone
   * @returns {string}
   */
  function gmtLabel(date, zone) {
    const off = offsetMinutes(date, zone);
    return off === 0 ? "GMT" : `GMT${off < 0 ? "-" : "+"}${hoursLabel(off)}`;
  }

  /**
   * "3h ahead of Dubai", "same as Dubai".
   * @param {Date} date
   * @param {string} zone
   * @param {string} source
   * @param {string} sourceName
   * @returns {string}
   */
  function differenceLabel(date, zone, source, sourceName) {
    const diff = offsetMinutes(date, zone) - offsetMinutes(date, source);
    if (diff === 0) return `same as ${sourceName}`;
    return `${hoursLabel(diff)}h ${diff > 0 ? "ahead of" : "behind"} ${sourceName}`;
  }

  /**
   * Whether the browser knows the IANA zone ID.
   * @param {string} zone
   * @returns {boolean}
   */
  function isValidZone(zone) {
    try { new Intl.DateTimeFormat("en-US", { timeZone: zone }); return true; } catch { return false; }
  }

  const textFormatters = new Map();
  /**
   * Cached Intl.DateTimeFormat in the device locale.
   * @param {string} kind
   * @param {string} zone
   * @param {Intl.DateTimeFormatOptions} options
   * @returns {Intl.DateTimeFormat}
   */
  function formatter(kind, zone, options) {
    const key = kind + "|" + zone;
    let f = textFormatters.get(key);
    if (!f) { f = new Intl.DateTimeFormat(undefined, { timeZone: zone, ...options }); textFormatters.set(key, f); }
    return f;
  }
  /**
   * "4:00 PM" or "16:00", following the 12/24-hour setting ("auto" uses the device's own).
   * @param {Date} date
   * @param {string} zone
   * @param {"auto" | "12" | "24"} [clock]
   * @returns {string}
   */
  function timeText(date, zone, clock = "auto") {
    const options = clock === "24" ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
      : clock === "12" ? { hour: "numeric", minute: "2-digit", hour12: true }
      : { hour: "numeric", minute: "2-digit" };
    return formatter("time" + clock, zone, options).format(date);
  }
  /**
   * "Fri 11 Dec" in the device locale.
   * @param {Date} date
   * @param {string} zone
   * @returns {string}
   */
  function dayText(date, zone) {
    return formatter("day", zone, { weekday: "short", day: "numeric", month: "short" }).format(date);
  }
  /**
   * Whether the device's own format is 24-hour.
   * @returns {boolean}
   */
  function deviceUses24h() {
    return !/[AP]M/i.test(new Intl.DateTimeFormat(undefined, { hour: "numeric" }).format(new Date(2020, 0, 1, 15)));
  }

  /**
   * "work" 09:00-17:59, "edge" 07:00-08:59 and 18:00-21:59, otherwise "night".
   * @param {Date} date
   * @param {string} zone
   * @returns {"work" | "edge" | "night"}
   */
  function dayPart(date, zone) {
    const h = partsIn(date, zone).h;
    if (h >= 9 && h < 18) return "work";
    if ((h >= 7 && h < 9) || (h >= 18 && h < 22)) return "edge";
    return "night";
  }

  /**
   * The offset a search like "GMT+5", "UTC-3" or "utc+5:30" asks for, in minutes ahead of UTC.
   * @param {string} text search text, lower case
   * @returns {number | null} null when the text is not an offset
   */
  function offsetQuery(text) {
    const m = text.trim().match(/^(?:gmt|utc)\s*([+\-−])\s*(\d{1,2})(?::?(\d{2}))?$/);
    if (!m || Number(m[3] || 0) >= 60) return null;
    return (m[1] === "+" ? 1 : -1) * (Number(m[2]) * 60 + Number(m[3] || 0)) || 0; // "|| 0": no -0 for "gmt-0"
  }

  /**
   * Start minutes of the slider steps of one day, read in `anchor`, at which every zone is in working hours
   * ("work" in dayPart). The steps follow the wall clock in `anchor`, as the slider does.
   * @param {string} date "YYYY-MM-DD" as read on a clock in `anchor`
   * @param {string} anchor IANA zone the slider follows
   * @param {string[]} zones every zone on screen
   * @param {number} [step] minutes per slider step
   * @returns {number[]}
   */
  function sharedWorkSteps(date, anchor, zones, step = 15) {
    const out = [];
    for (let m = 0; m < 1440; m += step) {
      const t = wallToInstant(`${date}T${pad(Math.floor(m / 60))}:${pad(m % 60)}`, anchor);
      if (zones.every((z) => dayPart(t, z) === "work")) out.push(m);
    }
    return out;
  }

  /**
   * Consecutive steps joined into [start, end) minute ranges.
   * @param {number[]} steps sorted start minutes
   * @param {number} [step] minutes per slider step
   * @returns {Array<[number, number]>}
   */
  function stepRuns(steps, step = 15) {
    /** @type {Array<[number, number]>} */
    const runs = [];
    for (const m of steps) {
      const last = runs[runs.length - 1];
      if (last && last[1] === m) last[1] = m + step; else runs.push([m, m + step]);
    }
    return runs;
  }

  const api = {
    partsIn, offsetMinutes, pad, wallToInstant, instantToWall, dayOffset, hoursLabel, gmtLabel, differenceLabel,
    isValidZone, formatter, timeText, dayText, deviceUses24h, dayPart, offsetQuery, sharedWorkSteps, stepRuns,
  };
  // Globals for app.js, set as plain properties rather than top-level declarations: right after a deploy a
  // browser can still hold the older app.js, which declares these same names, and must be able to run it.
  Object.assign(globalThis, api);
  /* global module */
  if (typeof module === "object" && module.exports) module.exports = api;
})();
