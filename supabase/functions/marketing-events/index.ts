import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import webPush from "npm:web-push@3.6.7";

const allowedOrigins = new Set([
  "https://www.busnetua.it",
  "https://busnetua.it",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);
const eventNames = new Set([
  "page_view",
  "search_submitted",
  "search_results_viewed",
  "route_viewed",
  "booking_started",
  "booking_form_interaction",
  "booking_error",
]);
const publicPagePaths = new Set([
  "/",
  "/en",
  "/it",
  "/booking",
  "/blog",
  "/blog/uk",
  "/blog/en",
  "/blog/it",
]);
const errorCodes = new Set(["provider_unavailable", "booking_failed", "validation", "network"]);
const allowedPushHosts = new Set([
  "fcm.googleapis.com",
  "push.services.mozilla.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const maxBodyBytes = 8192;

function response(body: unknown, status: number, origin: string | null) {
  const headers = new Headers({
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Vary": "Origin",
  });
  if (origin && allowedOrigins.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
  }
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
}

function validString(value: unknown, maxLength: number): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || value.length > maxLength || /[\u0000-\u001f\u007f]/.test(value)) {
    return null;
  }
  return value.trim() || null;
}

function normalizeConsent(value: Record<string, unknown>) {
  const sessionId = value.sessionId;
  const version = validString(value.consentVersion, 64);
  const analyticsConsent = value.analyticsConsent;
  const advertisingConsent = value.advertisingConsent;
  const attribution = value.attribution && typeof value.attribution === "object"
    && !Array.isArray(value.attribution)
    ? value.attribution as Record<string, unknown>
    : {};

  if (typeof sessionId !== "string" || !uuidPattern.test(sessionId)
      || !version
      || typeof analyticsConsent !== "boolean"
      || typeof advertisingConsent !== "boolean") return null;

  const fields = {
    utmSource: validString(attribution.utmSource, 120),
    utmMedium: validString(attribution.utmMedium, 120),
    utmCampaign: validString(attribution.utmCampaign, 160),
    utmContent: validString(attribution.utmContent, 160),
    fbclid: validString(attribution.fbclid, 512),
    gclid: validString(attribution.gclid, 512),
  };
  if (Object.entries(attribution).some(([key, item]) =>
    !Object.prototype.hasOwnProperty.call(fields, key)
      || (item != null && item !== "" && fields[key as keyof typeof fields] === null))) {
    return null;
  }
  return {
    sessionId,
    analyticsConsent,
    advertisingConsent,
    version,
    ...fields,
  };
}

function normalizeEvent(value: Record<string, unknown>) {
  const sessionId = value.sessionId;
  const eventId = value.eventId;
  const eventName = value.eventName;
  const pagePath = value.pagePath;
  const fromLocationId = value.fromLocationId;
  const toLocationId = value.toLocationId;
  const resultCount = value.resultCount;
  const errorCode = value.errorCode;

  if (typeof sessionId !== "string" || !uuidPattern.test(sessionId)
      || typeof eventId !== "string" || !uuidPattern.test(eventId)
      || typeof eventName !== "string" || !eventNames.has(eventName)
      || (pagePath != null && (typeof pagePath !== "string" || pagePath.length > 200
        || pagePath.includes("?") || pagePath.includes("#")
        || (!publicPagePaths.has(pagePath) && !/^\/blog\/(uk|en|it)\/[A-Za-z0-9%._~-]{1,200}$/.test(pagePath))))
      || (fromLocationId != null && (typeof fromLocationId !== "string" || !uuidPattern.test(fromLocationId)))
      || (toLocationId != null && (typeof toLocationId !== "string" || !uuidPattern.test(toLocationId)))
      || ((fromLocationId == null) !== (toLocationId == null))
      || (resultCount != null && (typeof resultCount !== "number"
        || !Number.isInteger(resultCount) || resultCount < 0 || resultCount > 1000))
      || (errorCode != null && (typeof errorCode !== "string" || !errorCodes.has(errorCode)))) {
    return null;
  }
  if ((eventName === "page_view" && (!pagePath || fromLocationId != null || resultCount != null))
      || (["search_submitted", "route_viewed", "booking_started"].includes(eventName)
        && (fromLocationId == null || resultCount != null))
      || (eventName === "search_results_viewed" && (fromLocationId == null || resultCount == null))
      || (eventName === "booking_form_interaction" && pagePath !== "/booking")
      || (eventName === "booking_error" && errorCode == null)) {
    return null;
  }
  return {
    sessionId,
    eventId,
    eventName,
    pagePath: pagePath == null ? null : pagePath as string,
    fromLocationId: fromLocationId == null ? null : fromLocationId as string,
    toLocationId: toLocationId == null ? null : toLocationId as string,
    resultCount: resultCount == null ? null : resultCount as number,
    errorCode: errorCode == null ? null : errorCode as string,
  };
}

function isAllowedPushEndpoint(endpoint: string) {
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:"
      && !url.username
      && !url.password
      && (allowedPushHosts.has(url.hostname.toLowerCase())
        || url.hostname.toLowerCase().endsWith(".notify.windows.com"));
  } catch {
    return false;
  }
}

function pushStatusCode(error: unknown): number | null {
  if (!error || typeof error !== "object" || !("statusCode" in error)) return null;
  const statusCode = error.statusCode;
  return typeof statusCode === "number" ? statusCode : null;
}

async function dispatchVisitorPush(supabaseUrl: string, sessionId: string) {
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  const vapidSubject = Deno.env.get("VAPID_SUBJECT");
  if (!serviceRoleKey || !vapidPublicKey || !vapidPrivateKey || !vapidSubject) {
    console.warn("Marketing Web Push is not configured");
    return;
  }

  webPush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: notifications, error: notificationError } = await admin
    .from("admin_notifications")
    .select("recipient_id,title,message")
    .eq("type", "new_visitor")
    .contains("metadata", { marketing_session_id: sessionId });
  if (notificationError) {
    console.error("Marketing Web Push notifications could not be loaded", {
      errorCode: notificationError.code,
    });
    return;
  }
  if (!notifications?.length) return;

  const recipientIds = [...new Set(notifications.map((notification) => notification.recipient_id))];
  const { data: subscriptions, error: subscriptionError } = await admin
    .from("marketing_push_subscriptions")
    .select("id,recipient_id,endpoint,p256dh_key,auth_key")
    .in("recipient_id", recipientIds);
  if (subscriptionError) {
    console.error("Marketing Web Push subscriptions could not be loaded", {
      errorCode: subscriptionError.code,
    });
    return;
  }

  const subscriptionsByRecipient = new Map<string, NonNullable<typeof subscriptions>>();
  for (const subscription of subscriptions ?? []) {
    const current = subscriptionsByRecipient.get(subscription.recipient_id) ?? [];
    current.push(subscription);
    subscriptionsByRecipient.set(subscription.recipient_id, current);
  }

  for (const notification of notifications) {
    const recipientSubscriptions = subscriptionsByRecipient.get(notification.recipient_id) ?? [];
    if (!recipientSubscriptions.length) continue;

    const { data: claimed, error: claimError } = await admin.rpc("claim_marketing_visitor_push", {
      p_recipient_id: notification.recipient_id,
      p_session_id: sessionId,
    });
    if (claimError) {
      console.error("Marketing Web Push delivery could not be claimed", {
        errorCode: claimError.code,
      });
      continue;
    }
    if (claimed !== true) continue;

    const payload = JSON.stringify({
      title: notification.title.slice(0, 100),
      body: notification.message.slice(0, 240),
    });
    for (const subscription of recipientSubscriptions) {
      if (!isAllowedPushEndpoint(subscription.endpoint)) {
        console.error("Marketing Web Push subscription endpoint was rejected");
        continue;
      }
      try {
        await webPush.sendNotification({
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh_key, auth: subscription.auth_key },
        }, payload, { TTL: 60, urgency: "normal" });
      } catch (error) {
        const statusCode = pushStatusCode(error);
        console.error("Marketing Web Push delivery failed", { statusCode });
        if (statusCode === 404 || statusCode === 410) {
          const { error: deleteError } = await admin
            .from("marketing_push_subscriptions")
            .delete()
            .eq("id", subscription.id);
          if (deleteError) {
            console.error("Expired Marketing Web Push subscription could not be removed", {
              errorCode: deleteError.code,
            });
          }
        }
      }
    }
  }
}

Deno.serve(async (request) => {
  const origin = request.headers.get("Origin");
  if (request.method === "OPTIONS") {
    if (!origin || !allowedOrigins.has(origin)) return response({ error: "Origin not allowed" }, 403, null);
    const preflight = response(null, 204, origin);
    preflight.headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    preflight.headers.set("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info");
    preflight.headers.set("Access-Control-Max-Age", "600");
    return preflight;
  }
  if (!origin || !allowedOrigins.has(origin)) return response({ error: "Origin not allowed" }, 403, null);
  if (request.method !== "POST") {
    const result = response({ error: "Method not allowed" }, 405, origin);
    result.headers.set("Allow", "POST, OPTIONS");
    return result;
  }
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return response({ error: "Content-Type must be application/json" }, 415, origin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const allowedApiKeys = [
    Deno.env.get("SUPABASE_ANON_KEY"),
    Deno.env.get("SUPABASE_PUBLISHABLE_KEY"),
  ].filter((key): key is string => Boolean(key));
  const requestApiKey = request.headers.get("apikey");
  if (!supabaseUrl || !requestApiKey || !allowedApiKeys.includes(requestApiKey)) {
    return response({ error: "Marketing event service is not configured" }, 503, origin);
  }

  let payload: Record<string, unknown>;
  try {
    const body = await request.text();
    if (new TextEncoder().encode(body).length > maxBodyBytes) {
      return response({ error: "Request body too large" }, 413, origin);
    }
    const parsed: unknown = JSON.parse(body);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return response({ error: "Invalid request" }, 400, origin);
    }
    payload = parsed as Record<string, unknown>;
  } catch {
    return response({ error: "Invalid request" }, 400, origin);
  }

  const client = createClient(supabaseUrl, requestApiKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  if (payload.type === "consent") {
    const consent = normalizeConsent(payload);
    if (!consent) return response({ error: "Invalid consent request" }, 400, origin);
    const { data, error } = await client.rpc("marketing_record_consent", {
      p_session_id: consent.sessionId,
      p_analytics_consent: consent.analyticsConsent,
      p_advertising_consent: consent.advertisingConsent,
      p_consent_version: consent.version,
      p_utm_source: consent.utmSource,
      p_utm_medium: consent.utmMedium,
      p_utm_campaign: consent.utmCampaign,
      p_utm_content: consent.utmContent,
      p_fbclid: consent.fbclid,
      p_gclid: consent.gclid,
    });
    if (error) {
      console.error("Marketing consent write failed", { errorCode: error.code });
      return response({ error: "Consent service unavailable" }, 503, origin);
    }
    if (data === true && consent.analyticsConsent) {
      try {
        await dispatchVisitorPush(supabaseUrl, consent.sessionId);
      } catch (pushError) {
        console.error("Marketing Web Push dispatch failed", {
          statusCode: pushStatusCode(pushError),
        });
      }
    }
    return response({ accepted: data === true }, 200, origin);
  }

  if (payload.type === "event") {
    const event = normalizeEvent(payload);
    if (!event) return response({ error: "Invalid event request" }, 400, origin);
    const { data, error } = await client.rpc("marketing_record_event", {
      p_event_id: event.eventId,
      p_session_id: event.sessionId,
      p_event_name: event.eventName,
      p_page_path: event.pagePath,
      p_from_location_id: event.fromLocationId,
      p_to_location_id: event.toLocationId,
      p_result_count: event.resultCount,
      p_error_code: event.errorCode,
    });
    if (error) {
      console.error("Marketing event write failed", { errorCode: error.code });
      return response({ error: "Event service unavailable" }, 503, origin);
    }
    return response({ accepted: data === true }, 202, origin);
  }

  return response({ error: "Invalid request type" }, 400, origin);
});
