import test from "node:test";
import assert from "node:assert/strict";
import {
  countdownParts,
  matchesFilter,
  pickNextTrip,
} from "../src/pages/account/accountLogic.ts";

const now = Date.parse("2026-12-10T12:00:00Z");
const booking = (status, departureAt, expires_at = null) => ({ status, departureAt, expires_at });

test("filters bookings by real status and departure time", () => {
  const future = "2026-12-12T08:00:00Z";
  const past = "2026-12-01T08:00:00Z";
  assert.equal(matchesFilter(booking("confirmed", future), "upcoming", now), true);
  assert.equal(matchesFilter(booking("confirmed", past), "completed", now), true);
  assert.equal(matchesFilter(booking("confirmed", past), "upcoming", now), false);
  assert.equal(matchesFilter(booking("cancelled", future), "upcoming", now), false);
  assert.equal(matchesFilter(booking("pending", future, "2026-12-09T00:00:00Z"), "pending", now), false);
  assert.equal(matchesFilter(booking("pending", future, "2026-12-09T00:00:00Z"), "cancelled", now), true);
});

test("picks the nearest active future trip", () => {
  const items = [
    booking("confirmed", "2026-12-20T08:00:00Z"),
    booking("pending", "2026-12-11T08:00:00Z"),
    booking("cancelled", "2026-12-10T18:00:00Z"),
    booking("confirmed", "2026-12-05T08:00:00Z"),
  ];
  assert.equal(pickNextTrip(items, now), items[1]);
  assert.equal(pickNextTrip([items[2], items[3]], now), null);
});

test("splits time to departure into days, hours and minutes", () => {
  assert.deepEqual(countdownParts("2026-12-12T14:30:00Z", now), { days: 2, hours: 2, minutes: 30 });
  assert.deepEqual(countdownParts("2026-12-01T00:00:00Z", now), { days: 0, hours: 0, minutes: 0 });
});
