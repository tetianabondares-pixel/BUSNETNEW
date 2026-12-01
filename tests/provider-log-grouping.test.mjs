import assert from "node:assert/strict";
import test from "node:test";
import { groupProviderLogs } from "../src/lib/providerLogGrouping.ts";

function log(id, overrides = {}) {
  return {
    id,
    provider: "AL-TRANS",
    operation: "/api/v2/references/route_details_key",
    status: "success",
    response_code: 200,
    cache_hit: false,
    error_code: null,
    requested_at: "2026-11-30T12:00:00.000Z",
    request_fingerprint: "request-a",
    response_fingerprint: "response-a",
    ...overrides,
  };
}

test("groups matching requests and reports the newest request and count", () => {
  const groups = groupProviderLogs([
    log("old", { requested_at: "2026-11-30T12:00:02.000Z" }),
    log("new", { requested_at: "2026-11-30T12:00:05.000Z" }),
    log("middle", { requested_at: "2026-11-30T12:00:03.000Z" }),
  ]);

  assert.equal(groups.length, 1);
  assert.equal(groups[0].count, 3);
  assert.equal(groups[0].latest.id, "new");
  assert.deepEqual(groups[0].logs.map((entry) => entry.id), ["new", "middle", "old"]);
});

test("keeps different request parameters, results, and statuses separate", () => {
  const groups = groupProviderLogs([
    log("base"),
    log("other-provider", { provider: "OTHER" }),
    log("other-operation", { operation: "/api/v3/cache/routes" }),
    log("other-request", { request_fingerprint: "request-b" }),
    log("other-result", { response_fingerprint: "response-b" }),
    log("other-response-code", { response_code: 503 }),
    log("error", { status: "error", error_code: "ALTRANS_UNAVAILABLE" }),
  ]);

  assert.equal(groups.length, 7);
  assert.ok(groups.every((group) => group.count === 1));
});

test("does not merge requests outside the time window or legacy rows without fingerprints", () => {
  const groups = groupProviderLogs([
    log("recent", { requested_at: "2026-11-30T12:00:20.000Z" }),
    log("older", { requested_at: "2026-11-30T12:00:09.999Z" }),
    log("legacy-a", { request_fingerprint: null, response_fingerprint: null }),
    log("legacy-b", { request_fingerprint: null, response_fingerprint: null }),
  ]);

  assert.equal(groups.length, 4);
});
