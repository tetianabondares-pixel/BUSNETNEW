import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import test from "node:test";

const scriptUrl = new URL("../public/marketing-consent.js", import.meta.url);
const script = await readFile(scriptUrl, "utf8");

class Element {
  constructor(tagName, className = "") {
    this.tagName = tagName;
    this.className = className;
    this.children = [];
    this.dataset = {};
    this.listeners = {};
    this.hidden = false;
  }

  append(...children) { this.children.push(...children); }
  appendChild(child) { this.children.push(child); return child; }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this[name] = value; }
  addEventListener(name, callback) { this.listeners[name] = callback; }
  click() { this.listeners.click?.(); }
}

function createBrowser() {
  const body = new Element("body");
  const head = new Element("head");
  const root = new Element("div");
  const localStorage = new Map();
  const sessionStorage = new Map();
  const requests = [];
  let nextId = 1;
  const document = {
    body,
    head,
    documentElement: { lang: "uk" },
    referrer: "",
    createElement: (tagName) => new Element(tagName),
    createTextNode: (text) => ({ textContent: text }),
    getElementById: (id) => id === "root" ? root : null,
    querySelector(selector) {
      if (selector === ".busnet-consent") {
        return body.children.find((child) => child.className === "busnet-consent") ?? null;
      }
      return null;
    },
  };
  const window = {
    BUSNET_MARKETING_CONFIG: {
      analyticsId: "G-AB1234",
      tagManagerId: "GTM-AB1234",
      metaPixelId: "123456789012345",
      privacyPolicyUrl: "https://www.busnetua.it/privacy",
      consentVersion: "policy-v1",
      supabaseUrl: "https://example.supabase.co",
      publishableKey: "sb_publishable_public_test_key",
    },
    location: { pathname: "/", search: "", origin: "https://www.busnetua.it", hostname: "www.busnetua.it" },
    localStorage: {
      getItem: (key) => localStorage.get(key) ?? null,
      setItem: (key, value) => localStorage.set(key, value),
      removeItem: (key) => localStorage.delete(key),
    },
    sessionStorage: {
      getItem: (key) => sessionStorage.get(key) ?? null,
      setItem: (key, value) => sessionStorage.set(key, value),
      removeItem: (key) => sessionStorage.delete(key),
    },
    addEventListener() {},
  };
  const context = {
    window,
    document,
    navigator: { userAgent: "" },
    URL,
    URLSearchParams,
    console,
    crypto: { randomUUID: () => `123e4567-e89b-12d3-a456-4266141740${String(nextId++).padStart(2, "0")}` },
    fetch: (url, options) => {
      requests.push({ url, options });
      return Promise.resolve({ ok: true, status: url === "/api/visitor-geography" ? 204 : 200 });
    },
  };
  return { context, body, head, requests, localStorage };
}

function runConsentScript(browser) {
  runInNewContext(script, browser.context);
}

function consentPanel(browser) {
  return browser.body.children.find((child) => child.className === "busnet-consent");
}

function findElement(root, predicate) {
  for (const child of root.children ?? []) {
    if (predicate(child)) return child;
    const nested = findElement(child, predicate);
    if (nested) return nested;
  }
  return null;
}

test("marketing tags and event requests remain dormant before consent", () => {
  const browser = createBrowser();
  runConsentScript(browser);

  assert.ok(consentPanel(browser));
  assert.equal(browser.head.children.length, 0);
  assert.equal(browser.requests.length, 0);
});

test("geography requires fresh consent and is not requested after refusal", async () => {
  const refused = createBrowser();
  refused.context.window.BUSNET_MARKETING_CONFIG.geoEnabled = "true";
  runConsentScript(refused);
  assert.equal(refused.requests.length, 0);
  findElement(consentPanel(refused), (child) => child.textContent === "Відхилити необов’язкові").click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(refused.requests.some(({ url }) => url === "/api/visitor-geography"), false);

  const accepted = createBrowser();
  accepted.context.window.BUSNET_MARKETING_CONFIG.geoEnabled = "true";
  accepted.context.window.BUSNET_MARKETING_CONFIG.activityVersion = "activity-v1";
  accepted.localStorage.set("busnet_marketing_consent", JSON.stringify({
    version: "policy-v1.activity-v1", analytics: true, advertising: false, updatedAt: new Date().toISOString(),
  }));
  runConsentScript(accepted);
  assert.equal(accepted.requests.length, 0);
  const panel = consentPanel(accepted);
  assert.equal(panel.hidden, false);
  findElement(panel, (child) => child.textContent === "Прийняти всі").click();
  await new Promise((resolve) => setImmediate(resolve));
  const geo = accepted.requests.find(({ url }) => url === "/api/visitor-geography");
  assert.ok(geo);
  assert.equal(JSON.parse(geo.options.body).consentVersion, "policy-v1.activity-v1.geo-v1");
});

test("withdrawal before the consent request completes prevents geography collection", async () => {
  const browser = createBrowser();
  browser.context.window.BUSNET_MARKETING_CONFIG.geoEnabled = "true";
  let finishConsent;
  const originalFetch = browser.context.fetch;
  browser.context.fetch = (url, options) => {
    if (JSON.parse(options.body).type === "consent"
        && JSON.parse(options.body).analyticsConsent) {
      browser.requests.push({ url, options });
      return new Promise((resolve) => { finishConsent = resolve; });
    }
    return originalFetch(url, options);
  };
  runConsentScript(browser);
  findElement(consentPanel(browser), (child) => child.textContent === "Прийняти всі").click();
  browser.context.window.busnetMarketing.openSettings();
  findElement(consentPanel(browser), (child) => child.className === "busnet-consent__close").click();
  assert.equal(browser.requests.filter(({ options }) => JSON.parse(options.body).type === "consent").length, 1);
  finishConsent({ ok: true });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(browser.requests.some(({ url }) => url === "/api/visitor-geography"), false);
  const consentRequests = browser.requests.filter(({ options }) => JSON.parse(options.body).type === "consent");
  assert.equal(consentRequests.length, 2);
  assert.equal(JSON.parse(consentRequests[1].options.body).analyticsConsent, false);
  assert.equal(browser.requests.some(({ options }) => JSON.parse(options.body).type === "event"), false);
});

test("first page view waits for the geography consent to be saved", async () => {
  const browser = createBrowser();
  browser.context.window.BUSNET_MARKETING_CONFIG.geoEnabled = "true";
  let finishConsent;
  const originalFetch = browser.context.fetch;
  browser.context.fetch = (url, options) => {
    if (JSON.parse(options.body).type === "consent") {
      browser.requests.push({ url, options });
      return new Promise((resolve) => { finishConsent = resolve; });
    }
    return originalFetch(url, options);
  };
  runConsentScript(browser);
  findElement(consentPanel(browser), (child) => child.textContent === "Прийняти всі").click();
  assert.equal(browser.requests.some(({ options }) => JSON.parse(options.body).type === "event"), false);
  finishConsent({ ok: true });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(browser.requests.filter(({ options }) => JSON.parse(options.body).eventName === "page_view").length, 1);
  assert.equal(browser.requests.some(({ url }) => url === "/api/visitor-geography"), true);
});

test("accepting consent enables only configured tags and sends minimal events", () => {
  const browser = createBrowser();
  runConsentScript(browser);

  const panel = consentPanel(browser);
  const acceptButton = findElement(panel, (child) => child.textContent === "Прийняти всі");
  assert.ok(acceptButton);
  assert.equal(acceptButton.dataset.primary, "true");
  acceptButton.click();

  assert.equal(panel.hidden, true);
  assert.equal(browser.body.children.find((child) =>
    child.className === "busnet-consent__reopen"), undefined);
  assert.equal(browser.head.children.length, 2);
  assert.equal(browser.head.children.some((scriptElement) =>
    scriptElement.src.includes("googletagmanager.com/gtm.js")), true);
  assert.equal(browser.head.children.some((scriptElement) =>
    scriptElement.src.includes("googletagmanager.com/gtag/js")), false);
  assert.equal(browser.head.children.some((scriptElement) =>
    scriptElement.src.includes("connect.facebook.net")), true);

  const eventRequest = browser.requests
    .map(({ options }) => JSON.parse(options.body))
    .find((payload) => payload.type === "event");
  assert.equal(eventRequest.eventName, "page_view");
  assert.deepEqual(Object.keys(eventRequest).sort(), [
    "eventId",
    "eventName",
    "errorCode",
    "fromLocationId",
    "pagePath",
    "resultCount",
    "sessionId",
    "toLocationId",
    "type",
  ].sort());
  const consentRequest = browser.requests
    .map(({ options }) => JSON.parse(options.body))
    .find((payload) => payload.type === "consent");
  assert.equal(consentRequest.attribution.referrerHost, null);
  assert.equal(consentRequest.attribution.deviceType, null);

  const requestsBeforeBookingEvent = browser.requests.length;
  const pixelCalls = [];
  const originalPixel = browser.context.window.fbq;
  browser.context.window.fbq = (...args) => {
    pixelCalls.push(args);
    return originalPixel(...args);
  };
  const eventId = "123e4567-e89b-12d3-a456-426614174099";
  browser.context.window.busnetMarketing.bookingCreated(eventId);
  assert.equal(browser.requests.length, requestsBeforeBookingEvent);
  assert.equal(browser.context.window.dataLayer.some((event) => event.event === "booking_created"), true);
  assert.equal(pixelCalls.some((args) =>
    args[0] === "track" && args[1] === "Lead" && args[3]?.eventID === eventId), true);
});

test("activity metadata is sent only with the separately versioned analytics consent", () => {
  const browser = createBrowser();
  browser.context.window.BUSNET_MARKETING_CONFIG.activityVersion = "activity-v1";
  browser.context.document.referrer = "https://l.facebook.com/path?private=value";
  browser.context.navigator.userAgent = "Mozilla/5.0 (Linux; Android 14; Mobile)";
  runConsentScript(browser);

  const panel = consentPanel(browser);
  findElement(panel, (child) => child.textContent === "Прийняти всі").click();

  const consentRequest = browser.requests
    .map(({ options }) => JSON.parse(options.body))
    .find((payload) => payload.type === "consent");
  assert.equal(consentRequest.consentVersion, "policy-v1.activity-v1");
  assert.equal(consentRequest.attribution.referrerHost, "l.facebook.com");
  assert.equal(consentRequest.attribution.deviceType, "mobile");
  assert.equal(JSON.stringify(consentRequest).includes("private=value"), false);
});

test("a new activity consent version invalidates the previously saved choice", () => {
  const browser = createBrowser();
  browser.context.window.BUSNET_MARKETING_CONFIG.activityVersion = "activity-v1";
  browser.localStorage.set("busnet_marketing_consent", JSON.stringify({
    version: "policy-v1",
    analytics: true,
    advertising: false,
    updatedAt: new Date().toISOString(),
  }));
  runConsentScript(browser);

  assert.ok(consentPanel(browser));
  assert.equal(browser.head.children.length, 0);
  assert.equal(browser.requests.length, 0);
});

test("rejecting optional tracking keeps external tags unloaded", () => {
  const browser = createBrowser();
  runConsentScript(browser);

  const panel = consentPanel(browser);
  const rejectButton = findElement(panel, (child) => child.textContent === "Відхилити необов’язкові");
  assert.ok(rejectButton);
  rejectButton.click();

  assert.equal(browser.head.children.length, 0);
  assert.equal(browser.requests.length, 0);
  const savedConsent = JSON.parse(browser.localStorage.get("busnet_marketing_consent"));
  assert.equal(savedConsent.analytics, false);
  assert.equal(savedConsent.advertising, false);
  assert.equal(savedConsent.version, "policy-v1");
  assert.equal(typeof savedConsent.updatedAt, "string");
  assert.equal(browser.body.children.find((child) =>
    child.className === "busnet-consent__reopen"), undefined);
});

test("the banner close control records refusal and keeps optional tags disabled", () => {
  const browser = createBrowser();
  runConsentScript(browser);

  const panel = consentPanel(browser);
  const closeButton = findElement(panel, (child) => child.className === "busnet-consent__close");
  assert.equal(closeButton["aria-label"], "Відхилити необов’язкові");
  closeButton.click();

  const savedConsent = JSON.parse(browser.localStorage.get("busnet_marketing_consent"));
  assert.equal(savedConsent.analytics, false);
  assert.equal(savedConsent.advertising, false);
  assert.equal(panel.hidden, true);
  assert.equal(browser.head.children.length, 0);
  assert.equal(browser.requests.length, 0);
});

test("expired consent is requested again after six months", () => {
  const browser = createBrowser();
  const savedAt = new Date();
  savedAt.setMonth(savedAt.getMonth() - 7);
  browser.localStorage.set("busnet_marketing_consent", JSON.stringify({
    version: "policy-v1",
    analytics: true,
    advertising: true,
    updatedAt: savedAt.toISOString(),
  }));
  runConsentScript(browser);

  assert.equal(consentPanel(browser).hidden, false);
  assert.equal(browser.head.children.length, 0);
  assert.equal(browser.requests.length, 0);
});

test("unconfigured tracking stays disabled and settings explain this clearly to visitors", () => {
  const browser = createBrowser();
  delete browser.context.window.BUSNET_MARKETING_CONFIG.consentVersion;
  runConsentScript(browser);

  assert.equal(consentPanel(browser), undefined);
  assert.equal(browser.head.children.length, 0);
  assert.equal(browser.requests.length, 0);

  browser.context.window.busnetMarketing.openSettings();
  const panel = consentPanel(browser);
  assert.equal(panel.hidden, false);
  assert.ok(findElement(panel, (child) => child.textContent === "Зараз працюють лише необхідні cookies"));
  assert.ok(findElement(panel, (child) =>
    child.textContent === "Необов’язкове відстеження вимкнене. Ви можете й далі шукати маршрути та бронювати поїздки."));
  assert.equal(findElement(panel, (child) => child.name === "analytics"), null);
  assert.equal(findElement(panel, (child) => child.textContent === "Прийняти всі"), null);
  assert.equal(browser.head.children.length, 0);
  assert.equal(browser.requests.length, 0);
});

test("the first-layer cookie information follows the Italian page locale", () => {
  const browser = createBrowser();
  browser.context.window.location.pathname = "/it";
  runConsentScript(browser);

  const panel = consentPanel(browser);
  const policyLink = findElement(panel, (child) => child.tagName === "a");
  assert.equal(policyLink.href, "https://www.busnetua.it/it/cookies");
  assert.equal(policyLink.textContent, "Maggiori informazioni sui cookie");
});

test("the public marketing API reopens granular consent settings", () => {
  const browser = createBrowser();
  runConsentScript(browser);
  const panel = consentPanel(browser);
  findElement(panel, (child) => child.textContent === "Прийняти всі").click();
  assert.equal(panel.hidden, true);
  assert.equal(browser.body.children.find((child) =>
    child.className === "busnet-consent__reopen"), undefined);

  browser.context.window.busnetMarketing.openSettings();

  assert.equal(panel.hidden, false);
  const policyLink = findElement(panel, (child) => child.tagName === "a");
  assert.equal(policyLink.href, "https://www.busnetua.it/cookies");
  assert.equal(findElement(panel, (child) => child.name === "analytics").type, "checkbox");
  assert.equal(findElement(panel, (child) => child.name === "advertising").type, "checkbox");
  assert.equal(findElement(panel, (child) => child.textContent === "Зберегти вибір") !== null, true);
});
