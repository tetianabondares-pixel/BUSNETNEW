(() => {
  const rawConfig = window.BUSNET_MARKETING_CONFIG || {};
  const envValue = (value) => typeof value === "string" && !/^%VITE_[A-Z0-9_]+%$/.test(value)
    ? value.trim()
    : "";
  const config = Object.fromEntries(
    Object.entries(rawConfig).map(([key, value]) => [key, envValue(value)]),
  );
  const activityConsentVersion = config.consentVersion && config.activityVersion
    ? `${config.consentVersion}.${config.activityVersion}`
    : config.consentVersion;
  const geographyEnabled = config.geoEnabled === "true";
  const consentVersion = activityConsentVersion && geographyEnabled
    ? `${activityConsentVersion}.geo-v1`
    : activityConsentVersion;
  const activityMetadataEnabled = Boolean(
    config.activityVersion && consentVersion && consentVersion.length <= 64,
  );
  const storageKey = "busnet_marketing_consent";
  const sessionKey = "busnet_marketing_session";
  if (/^\/(admin|account|auth|login|register)(\/|$)/.test(window.location.pathname)) return;
  const allowedEvents = new Set([
    "page_view",
    "search_submitted",
    "search_results_viewed",
    "route_viewed",
    "booking_started",
    "booking_form_interaction",
    "booking_error",
    "booking_created",
  ]);
  const copy = {
    uk: {
      title: "Налаштування приватності",
      intro: "Необов’язкові аналітичні та рекламні технології запускаються лише за вашою згодою. Ви можете користуватися сайтом і без неї.",
      privacy: "Докладніше про cookies",
      analytics: "Аналітика сайту",
      activityNotice: "За окремої версії згоди також зберігатимуться домен джерела переходу та загальна категорія пристрою. IP-адреси й точна геолокація не зберігаються в аналітичних записах.",
      geographyNotice: "За згодою на аналітику ми також зберігаємо приблизні місто та країну, визначені за IP-адресою через Vercel. IP-адреса й точне місцезнаходження в аналітиці BUSNET не зберігаються. Дані сесії видаляються приблизно через 30 днів.",
      advertising: "Рекламна аналітика та вимірювання реклами",
      required: "Необхідне зберігання налаштувань і роботи сайту",
      requiredLabel: "Необхідні (завжди активні)",
      accept: "Прийняти всі",
      reject: "Відхилити необов’язкові",
      settings: "Налаштувати",
      save: "Зберегти вибір",
      close: "Закрити",
      unavailableTitle: "Зараз працюють лише необхідні cookies",
      unavailable: "Необов’язкове відстеження вимкнене. Ви можете й далі шукати маршрути та бронювати поїздки.",
    },
    en: {
      title: "Privacy choices",
      intro: "Optional analytics and advertising technologies run only with your consent. You can use the site without consenting.",
      privacy: "More about cookies",
      analytics: "Website analytics",
      activityNotice: "With a separately versioned consent, the referring domain and broad device category are also stored. IP addresses and precise location are not stored in analytics records.",
      geographyNotice: "With analytics consent, we also store the approximate city and country inferred from your IP address by Vercel. BUSNET analytics does not store the IP address or precise location. Session data is deleted after approximately 30 days.",
      advertising: "Advertising analytics and measurement",
      required: "Storage required for site operation and your preferences",
      requiredLabel: "Required (always active)",
      accept: "Accept all",
      reject: "Reject optional",
      settings: "Settings",
      save: "Save choices",
      close: "Close",
      unavailableTitle: "Only essential cookies are active",
      unavailable: "Optional tracking is off. You can still search routes and book trips as usual.",
    },
    it: {
      title: "Scelte sulla privacy",
      intro: "Le tecnologie facoltative di analisi e pubblicità si attivano solo con il tuo consenso. Puoi utilizzare il sito anche senza acconsentire.",
      privacy: "Maggiori informazioni sui cookie",
      analytics: "Analisi del sito",
      activityNotice: "Con una versione del consenso distinta vengono salvati anche il dominio di provenienza e la categoria generale del dispositivo. IP e posizione precisa non vengono conservati nei dati analitici.",
      geographyNotice: "Con il consenso all'analisi salviamo anche la città e il paese approssimativi ricavati dall'indirizzo IP da Vercel. L'indirizzo IP e la posizione precisa non vengono conservati nell'analisi BUSNET. I dati della sessione vengono eliminati dopo circa 30 giorni.",
      advertising: "Analisi e misurazione pubblicitaria",
      required: "Memorizzazione necessaria per il funzionamento del sito e delle preferenze",
      requiredLabel: "Necessari (sempre attivi)",
      accept: "Accetta tutti",
      reject: "Rifiuta facoltativi",
      settings: "Impostazioni",
      save: "Salva le scelte",
      close: "Chiudi",
      unavailableTitle: "Sono attivi solo i cookie necessari",
      unavailable: "Il tracciamento facoltativo è disattivato. Puoi comunque cercare itinerari e prenotare normalmente.",
    },
  };
  const getLocale = () => {
    const language = document.documentElement.lang.toLowerCase();
    if (language === "en" || language === "it") return language;
    if (/^\/it(?:\/|$)/.test(window.location.pathname)) return "it";
    if (/^\/en(?:\/|$)/.test(window.location.pathname)) return "en";
    return "uk";
  };
  let locale = getLocale();
  let text = copy[locale];
  let policyUrl = getCookiePolicyUrl(locale);
  const configured = Boolean(consentVersion && consentVersion.length <= 64
    && policyUrl && config.supabaseUrl && config.publishableKey);
  let currentConsent = readConsent();
  let pendingAttribution = readAttribution();
  let tagsReady = false;
  let pagePath = window.location.pathname;
  let lastTrackedPagePath = null;
  let sessionId = readSessionId();
  let consentWrite = null;

  function safePolicyUrl(value) {
    if (typeof value !== "string" || !value.trim()) return "";
    try {
      const url = new URL(value, window.location.origin);
      return ["https:", "http:"].includes(url.protocol) ? url.href : "";
    } catch {
      return "";
    }
  }

  function getCookiePolicyUrl(currentLocale) {
    const path = currentLocale === "it"
      ? "/it/cookies"
      : currentLocale === "en"
        ? "/en/cookies"
        : "/cookies";
    return safePolicyUrl(new URL(path, window.location.origin).href);
  }

  function readConsent() {
    try {
      const value = JSON.parse(window.localStorage.getItem(storageKey) || "null");
      if (!value || value.version !== consentVersion
          || typeof value.analytics !== "boolean"
          || typeof value.advertising !== "boolean"
          || typeof value.updatedAt !== "string") return null;
      const savedAt = new Date(value.updatedAt);
      if (!Number.isFinite(savedAt.getTime()) || savedAt.getTime() > Date.now()) return null;
      savedAt.setMonth(savedAt.getMonth() + 6);
      if (Date.now() >= savedAt.getTime()) return null;
      return value;
    } catch (error) {
      console.error("Marketing consent could not be read", error instanceof Error ? error.name : "unknown");
      return null;
    }
  }

  function readSessionId() {
    try {
      const value = window.sessionStorage.getItem(sessionKey);
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value || "")
        ? value
        : null;
    } catch (error) {
      console.error("Marketing session could not be read", error instanceof Error ? error.name : "unknown");
      return null;
    }
  }

  function newId() {
    return typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : null;
  }

  function readAttribution() {
    const params = new URLSearchParams(window.location.search);
    return {
      utmSource: trimParam(params.get("utm_source"), 120),
      utmMedium: trimParam(params.get("utm_medium"), 120),
      utmCampaign: trimParam(params.get("utm_campaign"), 160),
      utmContent: trimParam(params.get("utm_content"), 160),
      fbclid: trimParam(params.get("fbclid"), 512),
      gclid: trimParam(params.get("gclid"), 512),
      referrerHost: currentConsent?.analytics && activityMetadataEnabled ? getReferrerHost() : null,
      deviceType: currentConsent?.analytics && activityMetadataEnabled ? getDeviceType() : null,
    };
  }

  function getReferrerHost() {
    if (!document.referrer) return null;
    try {
      const url = new URL(document.referrer);
      const referrerHost = url.hostname.toLowerCase();
      const siteHost = window.location.hostname.toLowerCase();
      if (!["http:", "https:"].includes(url.protocol)
          || referrerHost.replace(/^www\./, "") === siteHost.replace(/^www\./, "")) return null;
      return referrerHost.replace(/^www\./, "").slice(0, 253) || null;
    } catch {
      return null;
    }
  }

  function getDeviceType() {
    const userAgent = typeof navigator === "undefined" ? "" : (navigator.userAgent || "").toLowerCase();
    if (/ipad|tablet|kindle|silk/.test(userAgent)
        || (/android/.test(userAgent) && !/mobile/.test(userAgent))) return "tablet";
    if (/mobi|iphone|ipod|android/.test(userAgent)) return "mobile";
    return "desktop";
  }

  function trimParam(value, maxLength) {
    if (!value) return null;
    const clean = value.trim().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, maxLength);
    return clean || null;
  }

  function safePath() {
    const path = window.location.pathname;
    if (path === "/" || path === "/en" || path === "/it" || path === "/booking"
        || path === "/blog" || /^\/blog\/(uk|en|it)(\/[\p{L}\p{N}%-]+)?$/u.test(path)) {
      return path.slice(0, 200);
    }
    return "/";
  }

  function requestMarketing(type, payload) {
    if (!configured) return Promise.resolve(false);
    return fetch(`${config.supabaseUrl.replace(/\/+$/, "")}/functions/v1/marketing-events`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: config.publishableKey,
      },
      body: JSON.stringify({ type, ...payload }),
      keepalive: true,
    }).then(async (response) => {
      if (!response.ok) {
        console.error("Marketing request failed", { type, status: response.status });
        return false;
      }
      return true;
    }).catch((error) => {
      console.error("Marketing request failed", {
        type,
        errorType: error instanceof Error ? error.name : "unknown",
      });
      return false;
    });
  }

  function writeConsent(choices, id) {
    const payload = consentPayload(choices, id);
    if (!geographyEnabled) return requestMarketing("consent", payload);
    const previous = consentWrite;
    const write = previous
      ? previous.then(() => requestMarketing("consent", payload))
      : requestMarketing("consent", payload);
    consentWrite = write;
    return write;
  }

  async function recordConsentedGeography(choices, id) {
    const recorded = await writeConsent(choices, id);
    if (!recorded || !geographyEnabled || !choices.analytics
        || currentConsent !== choices || sessionId !== id) return;
    try {
      const response = await fetch("/api/visitor-geography", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: id, consentVersion }),
        keepalive: true,
      });
      if (response.status !== 204) console.error("Visitor geography request failed", { status: response.status });
    } catch (error) {
      console.error("Visitor geography request failed", { errorType: error instanceof Error ? error.name : "unknown" });
    }
  }

  function ensureSession() {
    if (sessionId) return sessionId;
    sessionId = newId();
    if (!sessionId) return null;
    try {
      window.sessionStorage.setItem(sessionKey, sessionId);
      return sessionId;
    } catch (error) {
      sessionId = null;
      console.error("Marketing session could not be stored", error instanceof Error ? error.name : "unknown");
      return null;
    }
  }

  function consentPayload(choices, id) {
    return {
      sessionId: id,
      analyticsConsent: choices.analytics,
      advertisingConsent: choices.advertising,
      consentVersion,
      attribution: {
        utmSource: choices.analytics ? pendingAttribution.utmSource : null,
        utmMedium: choices.analytics ? pendingAttribution.utmMedium : null,
        utmCampaign: choices.analytics ? pendingAttribution.utmCampaign : null,
        utmContent: choices.analytics ? pendingAttribution.utmContent : null,
        fbclid: choices.advertising ? pendingAttribution.fbclid : null,
        gclid: choices.advertising ? pendingAttribution.gclid : null,
        referrerHost: choices.analytics && activityMetadataEnabled ? pendingAttribution.referrerHost : null,
        deviceType: choices.analytics && activityMetadataEnabled ? pendingAttribution.deviceType : null,
      },
    };
  }

  function saveConsent(analytics, advertising) {
    const previousSessionId = sessionId;
    const choices = {
      analytics: Boolean(analytics),
      advertising: Boolean(advertising),
      version: consentVersion,
      updatedAt: new Date().toISOString(),
    };
    pendingAttribution = {
      ...pendingAttribution,
      referrerHost: choices.analytics && activityMetadataEnabled ? getReferrerHost() : null,
      deviceType: choices.analytics && activityMetadataEnabled ? getDeviceType() : null,
    };
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(choices));
    } catch (error) {
      console.error("Marketing consent could not be stored", error instanceof Error ? error.name : "unknown");
      return;
    }

    currentConsent = choices;
    if (choices.analytics || choices.advertising) {
      const id = ensureSession();
      if (id) void recordConsentedGeography(choices, id);
    } else {
      sessionId = null;
      try {
        window.sessionStorage.removeItem(sessionKey);
      } catch (error) {
        console.error("Marketing session could not be removed", error instanceof Error ? error.name : "unknown");
      }
      if (previousSessionId) {
        void writeConsent(choices, previousSessionId);
      }
    }

    updateTags();
    renderBanner();
    trackPageView();
  }

  function updateTags() {
    const analytics = Boolean(currentConsent?.analytics && configured);
    const advertising = Boolean(currentConsent?.advertising && configured);
    const dataLayer = window.dataLayer || [];
    window.dataLayer = dataLayer;
    window.gtag = window.gtag || function () { dataLayer.push(arguments); };
    window.gtag("consent", "default", {
      analytics_storage: "denied",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
    });
    window.gtag("consent", "update", {
      analytics_storage: analytics ? "granted" : "denied",
      ad_storage: advertising ? "granted" : "denied",
      ad_user_data: advertising ? "granted" : "denied",
      ad_personalization: advertising ? "granted" : "denied",
    });

    if (!tagsReady && analytics) {
      const gtmId = typeof config.tagManagerId === "string" && /^GTM-[A-Z0-9]+$/.test(config.tagManagerId)
        ? config.tagManagerId
        : "";
      if (gtmId) {
        dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
        loadScript(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtmId)}`);
        tagsReady = true;
      }
    }

    if (!window.busnetMetaInitialized && advertising
        && typeof config.metaPixelId === "string"
        && /^\d{5,24}$/.test(config.metaPixelId)) {
      loadMetaPixel();
      window.fbq("init", config.metaPixelId);
      window.busnetMetaInitialized = true;
    }
    if (window.busnetMetaInitialized && typeof window.fbq === "function") {
      window.fbq("consent", advertising ? "grant" : "revoke");
    }
  }

  function loadScript(src) {
    if (document.querySelector(`script[src="${src}"]`)) return;
    const script = document.createElement("script");
    script.async = true;
    script.src = src;
    document.head.appendChild(script);
  }

  function loadMetaPixel() {
    if (window.fbq) return;
    const fbq = function () {
      fbq.callMethod ? fbq.callMethod.apply(fbq, arguments) : fbq.queue.push(arguments);
    };
    fbq.queue = [];
    fbq.loaded = true;
    fbq.version = "2.0";
    window.fbq = fbq;
    window._fbq = fbq;
    loadScript("https://connect.facebook.net/en_US/fbevents.js");
  }

  function track(name, properties = {}) {
    if (!configured || !allowedEvents.has(name)
        || (!currentConsent?.analytics && !currentConsent?.advertising)) return;
    const analytics = Boolean(currentConsent.analytics);
    const advertising = Boolean(currentConsent.advertising);
    const id = analytics ? ensureSession() : null;
    if (analytics && !id) return;
    const suppliedEventId = properties.eventId;
    const eventId = name === "booking_created" && typeof suppliedEventId === "string"
      && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(suppliedEventId)
      ? suppliedEventId
      : newId();
    if (!eventId) return;
    const payload = {
      eventId,
      sessionId: id,
      eventName: name,
      pagePath: properties.pagePath || (name === "page_view" ? safePath() : null),
      fromLocationId: properties.fromLocationId || null,
      toLocationId: properties.toLocationId || null,
      resultCount: Number.isInteger(properties.resultCount) ? properties.resultCount : null,
      errorCode: properties.errorCode || null,
    };
    if (analytics && name !== "booking_created") {
      if (geographyEnabled && consentWrite) {
        const consent = currentConsent;
        void consentWrite.then((recorded) => {
          if (recorded && currentConsent === consent && currentConsent.analytics && sessionId === id) {
            void requestMarketing("event", payload);
          }
        });
      } else {
        void requestMarketing("event", payload);
      }
    }

    const externalEvent = {
      event_id: payload.eventId,
      page_path: payload.pagePath || safePath(),
      ...(payload.resultCount === null ? {} : { result_count: payload.resultCount }),
    };
    if (analytics) window.dataLayer.push({ event: name, ...externalEvent });
    if (advertising && typeof window.fbq === "function") {
      const metaEvents = {
        page_view: "PageView",
        search_submitted: "Search",
        search_results_viewed: "Search",
        route_viewed: "ViewContent",
        booking_started: "InitiateCheckout",
        booking_error: "BookingError",
        booking_created: "Lead",
      };
      const mappedEvent = metaEvents[name];
      if (mappedEvent) {
        window.fbq(
          name === "booking_error" ? "trackCustom" : "track",
          mappedEvent,
          {},
          { eventID: payload.eventId },
        );
      }
    }
  }

  function trackPageView() {
    if (!currentConsent?.analytics && !currentConsent?.advertising) return;
    const path = safePath();
    if (lastTrackedPagePath === path) return;
    lastTrackedPagePath = path;
    track("page_view", { pagePath: path });
  }

  function createElement(tag, className, value) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (value) element.textContent = value;
    return element;
  }

  function renderBanner(showSettings = false) {
    let panel = document.querySelector(".busnet-consent");
    if (!panel) {
      panel = createElement("section", "busnet-consent");
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-live", "polite");
      panel.setAttribute("aria-labelledby", "busnet-consent-title");
      document.body.appendChild(panel);
    }
    panel.replaceChildren();

    const hasValidConsent = currentConsent?.version === consentVersion;
    panel.hidden = Boolean(hasValidConsent && !showSettings);
    if (panel.hidden) return;

    const title = createElement("h2", "", text.title);
    title.id = "busnet-consent-title";
    const heading = createElement("div", "busnet-consent__header");
    heading.appendChild(title);
    const close = createElement("button", "busnet-consent__close", "×");
    close.type = "button";
    close.setAttribute("aria-label", configured ? text.reject : text.close);
    close.title = configured ? text.reject : text.close;
    close.addEventListener("click", () => {
      if (configured) saveConsent(false, false);
      else panel.hidden = true;
    });
    heading.appendChild(close);
    panel.appendChild(heading);
    if (configured) {
      panel.appendChild(createElement("p", "", text.intro));
      if (activityMetadataEnabled) {
        panel.appendChild(createElement("p", "busnet-consent__activity-notice", text.activityNotice));
      }
      if (geographyEnabled) {
        panel.appendChild(createElement("p", "busnet-consent__activity-notice", text.geographyNotice));
      }
    } else {
      const notice = createElement("div", "busnet-consent__notice");
      notice.setAttribute("role", "status");
      notice.appendChild(createElement("strong", "", text.unavailableTitle));
      notice.appendChild(createElement("p", "", text.unavailable));
      panel.appendChild(notice);
    }

    if (policyUrl) {
      const link = createElement("a", "", text.privacy);
      link.href = policyUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      panel.appendChild(link);
    }

    if (configured && showSettings) {
      const categories = createElement("div", "busnet-consent__categories");
      categories.appendChild(makeCheckbox("required", text.requiredLabel, true, true));
      categories.appendChild(makeCheckbox("analytics", text.analytics, Boolean(currentConsent?.analytics)));
      categories.appendChild(makeCheckbox("advertising", text.advertising, Boolean(currentConsent?.advertising)));
      panel.appendChild(categories);
      const save = createElement("button", "", text.save);
      save.type = "button";
      save.dataset.primary = "true";
      save.addEventListener("click", () => {
        saveConsent(
          categories.querySelector('[name="analytics"]').checked,
          categories.querySelector('[name="advertising"]').checked,
        );
      });
      panel.appendChild(save);
      return;
    }

    if (!configured) {
      const close = createElement("button", "", text.close);
      close.type = "button";
      close.addEventListener("click", () => { panel.hidden = true; });
      panel.appendChild(close);
      return;
    }

    const actions = createElement("div", "busnet-consent__actions");
    const reject = createElement("button", "", text.reject);
    reject.type = "button";
    reject.addEventListener("click", () => saveConsent(false, false));
    const settings = createElement("button", "", text.settings);
    settings.type = "button";
    settings.addEventListener("click", () => renderBanner(true));
    const accept = createElement("button", "", text.accept);
    accept.type = "button";
    accept.dataset.primary = "true";
    accept.addEventListener("click", () => saveConsent(true, true));
    actions.append(reject, settings, accept);
    panel.appendChild(actions);
  }

  function makeCheckbox(name, labelText, checked, disabled = false) {
    const label = createElement("label", "", "");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.name = name;
    input.checked = checked;
    input.disabled = disabled;
    label.append(input, document.createTextNode(labelText));
    return label;
  }

  window.busnetMarketing = {
    track,
    bookingCreated(eventId) {
      track("booking_created", { eventId: eventId || undefined });
    },
    pageView() {
      trackPageView();
    },
    getSessionId() {
      return currentConsent?.analytics && configured ? ensureSession() : null;
    },
    openSettings() {
      renderBanner(true);
    },
    refresh() {
      locale = getLocale();
      text = copy[locale];
      policyUrl = getCookiePolicyUrl(locale);
      renderBanner();
    },
  };

  if (currentConsent?.version === consentVersion && configured) {
    const id = currentConsent.analytics || currentConsent.advertising ? ensureSession() : null;
    if (id) void recordConsentedGeography(currentConsent, id);
    updateTags();
    if (!document.getElementById("root")) trackPageView();
  } else {
    currentConsent = null;
    if (configured) renderBanner();
  }

  window.addEventListener("popstate", () => {
    if (pagePath === window.location.pathname) return;
    pagePath = window.location.pathname;
    trackPageView();
  });
})();
