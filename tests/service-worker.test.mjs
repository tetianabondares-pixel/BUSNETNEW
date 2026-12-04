import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import test from "node:test";

const scriptUrl = new URL("../public/sw.js", import.meta.url);
const script = await readFile(scriptUrl, "utf8");

function createServiceWorker(fetchImpl) {
  const listeners = new Map();
  const entries = new Map();
  const getPath = (request) => new URL(
    typeof request === "string" ? request : request.url,
    "https://busnet.test",
  ).pathname;
  const cache = {
    async addAll() {},
    async put(request, response) { entries.set(getPath(request), response.clone()); },
    async match(request) { return entries.get(getPath(request))?.clone() ?? null; },
  };
  const caches = {
    async open() { return cache; },
    async keys() { return []; },
    async delete() { return true; },
    async match(request) { return cache.match(request); },
  };
  const notifications = [];
  const openedWindows = [];
  const windows = [];
  const self = {
    location: { origin: "https://busnet.test" },
    registration: {
      async showNotification(title, options) { notifications.push({ title, options }); },
    },
    clients: {
      claim() {},
      async matchAll() { return windows; },
      async openWindow(url) { openedWindows.push(url); },
    },
    skipWaiting() {},
    addEventListener(type, listener) { listeners.set(type, listener); },
  };

  runInNewContext(script, { self, caches, fetch: fetchImpl, URL, Response, console });

  return {
    cache,
    notifications,
    openedWindows,
    windows,
    async fetch(request) {
      let responsePromise;
      listeners.get("fetch")({
        request,
        respondWith(promise) { responsePromise = Promise.resolve(promise); },
      });
      return responsePromise ?? null;
    },
    async push(data) {
      let waitUntil;
      listeners.get("push")({
        data: { json: () => data },
        waitUntil(promise) { waitUntil = Promise.resolve(promise); },
      });
      await waitUntil;
    },
    async click(notification) {
      let waitUntil;
      listeners.get("notificationclick")({
        notification: { ...notification, close() {} },
        waitUntil(promise) { waitUntil = Promise.resolve(promise); },
      });
      await waitUntil;
    },
  };
}

function request(path, { mode = "cors", destination = "", method = "GET" } = {}) {
  return {
    method,
    mode,
    destination,
    url: `https://busnet.test${path}`,
  };
}

test("offline navigation returns the explicit offline page, not the cached app shell", async () => {
  const worker = createServiceWorker(async () => { throw new Error("offline"); });
  await worker.cache.put("/", new Response("app shell"));
  await worker.cache.put("/offline.html", new Response("offline page"));

  const response = await worker.fetch(request("/admin", { mode: "navigate", destination: "document" }));

  assert.equal(await response.text(), "offline page");
});

test("offline static assets use their cached copy", async () => {
  const worker = createServiceWorker(async () => { throw new Error("offline"); });
  await worker.cache.put("/assets/app.js", new Response("cached script"));

  const response = await worker.fetch(request("/assets/app.js", { destination: "script" }));

  assert.equal(await response.text(), "cached script");
});

test("API requests are not intercepted or cached by the service worker", async () => {
  let fetchCalls = 0;
  const worker = createServiceWorker(async () => {
    fetchCalls += 1;
    return new Response("api data");
  });

  const response = await worker.fetch(request("/api/bookings"));

  assert.equal(response, null);
  assert.equal(fetchCalls, 0);
});

test("push notifications use bounded text and allow only fixed internal destinations", async () => {
  const worker = createServiceWorker(async () => new Response("ok"));

  await worker.push({
    id: "notification-123",
    title: "New visitor",
    body: "A consented anonymous session started.",
    url: "https://attacker.example",
  });

  assert.equal(worker.notifications.length, 1);
  assert.equal(worker.notifications[0].title, "New visitor");
  assert.equal(worker.notifications[0].options.body, "A consented anonymous session started.");
  assert.equal(worker.notifications[0].options.tag, "busnet-notification-123");
  assert.equal(worker.notifications[0].options.silent, false);
  assert.equal(worker.notifications[0].options.renotify, true);
  assert.deepEqual(Array.from(worker.notifications[0].options.vibrate), [180, 100, 180]);
  assert.equal(worker.notifications[0].options.data.url, "/admin/notifications");
});

test("visitor pushes can open Marketing while untrusted destinations fall back to notifications", async () => {
  const worker = createServiceWorker(async () => new Response("ok"));

  await worker.push({ id: "visitor-1", title: "Visitor", body: "New visitor", url: "/admin/marketing" });
  assert.equal(worker.notifications[0].options.data.url, "/admin/marketing");

  await worker.click({ data: { url: "https://attacker.example" } });

  assert.deepEqual(worker.openedWindows, ["https://busnet.test/admin/notifications"]);
});

test("notification clicks open an allowlisted internal admin route", async () => {
  const worker = createServiceWorker(async () => new Response("ok"));

  await worker.click({ data: { url: "/admin/marketing" } });

  assert.deepEqual(worker.openedWindows, ["https://busnet.test/admin/marketing"]);
});
