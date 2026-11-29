import assert from "node:assert/strict";
import test from "node:test";
import {
  formatEuropeanDate,
  formatEuropeanTime,
  formatTripDuration,
  getTripDurationMinutes,
  toIsoDate,
  timeZoneForCountry,
} from "../src/features/search/trip-formatting.ts";

test("formats dates and times in European numeric format", () => {
  assert.equal(formatEuropeanDate("2026-12-03"), "03.12.2026");
  assert.equal(formatEuropeanDate("03.12.2026"), "03.12.2026");
  assert.equal(toIsoDate("03.12.2026"), "2026-12-03");
  assert.equal(formatEuropeanTime("22:30:00"), "22:30");
  assert.equal(formatEuropeanDate("2026-02-30"), "—");
  assert.equal(formatEuropeanTime("24:15:00"), "—");
});

test("calculates elapsed trip duration using each endpoint's local time zone", () => {
  const minutes = getTripDurationMinutes(
    "03.12.2026",
    "22:30:00",
    timeZoneForCountry("UA"),
    "05.12.2026",
    "08:15:00",
    timeZoneForCountry("IT"),
  );

  assert.equal(minutes, 34 * 60 + 45);
  assert.equal(formatTripDuration(minutes), "34:45");
});

test("rejects invalid or reversed trip times", () => {
  assert.equal(
    getTripDurationMinutes("2026-12-03", "22:30:00", "Europe/Kyiv", "2026-12-03", "08:15:00", "Europe/Rome"),
    null,
  );
  assert.equal(formatTripDuration(null), "—");
});
