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
    referrerHost: validString(attribution.referrerHost, 253),
    deviceType: validString(attribution.deviceType, 16),
  };
  if (Object.entries(attribution).some(([key, item]) =>
    !Object.prototype.hasOwnProperty.call(fields, key)
      || (item != null && item !== "" && fields[key as keyof typeof fields] === null))) {
    return null;
  }
  if (fields.referrerHost && (
    fields.referrerHost !== fields.referrerHost.toLowerCase()
      || !/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(fields.referrerHost)
      || fields.referrerHost.includes("..")
  )) return null;
  if (fields.deviceType && !["mobile", "tablet", "desktop", "unknown"].includes(fields.deviceType)) {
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

async function dispatchAdminNotificationPush(supabaseUrl: string, notificationId: string) {
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  const vapidSubject = Deno.env.get("VAPID_SUBJECT");
  if (!serviceRoleKey) {
    console.error("BUSNET Web Push service role key is missing");
    return { status: "blocked", errorCode: "push_server_not_configured" };
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: notification, error: notificationError } = await admin
    .from("admin_notifications")
    .select("id,recipient_id,type,title,message,metadata")
    .eq("id", notificationId)
    .maybeSingle();
  if (notificationError) {
    console.error("BUSNET Web Push notification could not be loaded", {
      errorCode: notificationError.code,
    });
    return { status: "failed", errorCode: "notification_lookup_failed" };
  }
  if (!notification) return { status: "failed", errorCode: "notification_not_found" };

  const eligibleTypes = new Set([
    "new_booking",
    "new_passenger",
    "cancellation_request",
    "booking_status",
    "booking_error",
    "new_visitor",
    "push_test",
  ]);
  if (!eligibleTypes.has(notification.type)) {
    return { status: "blocked", errorCode: "notification_type_not_pushable" };
  }

  const updateDeliveryLog = async (values: Record<string, unknown>) => {
    const { error } = await admin
      .from("marketing_push_delivery_log")
      .update({ ...values, updated_at: new Date().toISOString() })
      .eq("notification_id", notification.id)
      .eq("recipient_id", notification.recipient_id);
    if (error) {
      console.error("BUSNET Web Push delivery status could not be recorded", {
        errorCode: error.code,
      });
      return false;
    }
    return true;
  };

  if (!vapidPublicKey || !vapidPrivateKey || !vapidSubject) {
    console.warn("BUSNET Web Push VAPID configuration is incomplete");
    await updateDeliveryLog({
      status: "blocked",
      error_code: "vapid_configuration_missing",
      completed_at: new Date().toISOString(),
    });
    return { status: "blocked", errorCode: "vapid_configuration_missing" };
  }

  const { data: subscriptions, error: subscriptionError } = await admin
    .from("marketing_push_subscriptions")
    .select("id,endpoint,p256dh_key,auth_key")
    .eq("recipient_id", notification.recipient_id);
  if (subscriptionError) {
    console.error("BUSNET Web Push subscriptions could not be loaded", {
      errorCode: subscriptionError.code,
    });
    await updateDeliveryLog({
      status: "failed",
      error_code: "subscription_lookup_failed",
      completed_at: new Date().toISOString(),
    });
    return { status: "failed", errorCode: "subscription_lookup_failed" };
  }
  if (!subscriptions?.length) {
    await updateDeliveryLog({
      status: "not_subscribed",
      error_code: null,
      completed_at: new Date().toISOString(),
    });
    return { status: "not_subscribed", errorCode: null };
  }

  const { data: claimed, error: claimError } = await admin.rpc("claim_marketing_notification_push", {
    p_notification_id: notification.id,
  });
  if (claimError) {
    console.error("BUSNET Web Push delivery could not be claimed", {
      errorCode: claimError.code,
    });
    await updateDeliveryLog({
      status: "failed",
      error_code: "claim_failed",
      completed_at: new Date().toISOString(),
    });
    return { status: "failed", errorCode: "claim_failed" };
  }
  if (claimed !== true) {
    const { data: delivery } = await admin
      .from("marketing_push_delivery_log")
      .select("status")
      .eq("notification_id", notification.id)
      .eq("recipient_id", notification.recipient_id)
      .maybeSingle();
    return { status: delivery?.status ?? "queued", errorCode: null };
  }

  if (notification.type === "new_visitor") {
    const sessionId = notification.metadata?.marketing_session_id;
    if (typeof sessionId !== "string" || !uuidPattern.test(sessionId)) {
      await updateDeliveryLog({
        status: "suppressed",
        error_code: "invalid_visitor_session",
        completed_at: new Date().toISOString(),
      });
      return { status: "suppressed", errorCode: "invalid_visitor_session" };
    }
    const { data: visitorClaim, error: visitorClaimError } = await admin.rpc("claim_marketing_visitor_push", {
      p_recipient_id: notification.recipient_id,
      p_session_id: sessionId,
    });
    if (visitorClaimError) {
      console.error("BUSNET visitor push rate-limit claim failed", {
        errorCode: visitorClaimError.code,
      });
      await updateDeliveryLog({
        status: "failed",
        error_code: "visitor_claim_failed",
        completed_at: new Date().toISOString(),
      });
      return { status: "failed", errorCode: "visitor_claim_failed" };
    }
    if (visitorClaim !== true) {
      await updateDeliveryLog({
        status: "suppressed",
        error_code: "visitor_rate_limited",
        completed_at: new Date().toISOString(),
      });
      return { status: "suppressed", errorCode: "visitor_rate_limited" };
    }
  }

  webPush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
  const payload = JSON.stringify({
    id: notification.id,
    title: notification.title.slice(0, 100),
    body: notification.message.slice(0, 240),
    url: notification.type === "new_visitor" ? "/admin/marketing" : "/admin/notifications",
  });
  let acceptedCount = 0;
  let failedCount = 0;
  let lastErrorCode: string | null = null;
  for (const subscription of subscriptions) {
    if (!isAllowedPushEndpoint(subscription.endpoint)) {
      failedCount += 1;
      lastErrorCode ??= "invalid_endpoint";
      console.error("BUSNET Web Push subscription endpoint was rejected");
      continue;
    }
    try {
      await webPush.sendNotification({
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh_key, auth: subscription.auth_key },
      }, payload, { TTL: 60, urgency: "normal" });
      acceptedCount += 1;
    } catch (error) {
      failedCount += 1;
      const statusCode = pushStatusCode(error);
      lastErrorCode ??= statusCode ? `provider_${statusCode}` : "provider_error";
      console.error("BUSNET Web Push provider rejected a notification", { statusCode });
      if (statusCode === 404 || statusCode === 410) {
        const { error: deleteError } = await admin
          .from("marketing_push_subscriptions")
          .delete()
          .eq("id", subscription.id);
        if (deleteError) {
          console.error("Expired BUSNET Web Push subscription could not be removed", {
            errorCode: deleteError.code,
          });
        }
      }
    }
  }

  const status = failedCount === 0
    ? "accepted"
    : acceptedCount > 0
      ? "partial"
      : "failed";
  const result = {
    status,
    subscriptionCount: subscriptions.length,
    providerAcceptedCount: acceptedCount,
    failedCount,
    errorCode: lastErrorCode,
  };
  const recorded = await updateDeliveryLog({
    status,
    subscription_count: subscriptions.length,
    provider_accepted_count: acceptedCount,
    failed_count: failedCount,
    error_code: lastErrorCode,
    completed_at: new Date().toISOString(),
  });
  if (!recorded) return { ...result, errorCode: "delivery_log_update_failed" };
  return result;
}

async function dispatchVisitorPush(supabaseUrl: string, sessionId: string) {
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceRoleKey) {
    console.error("BUSNET Web Push service role key is missing");
    return;
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: notifications, error } = await admin
    .from("admin_notifications")
    .select("id")
    .eq("type", "new_visitor")
    .contains("metadata", { marketing_session_id: sessionId });
  if (error) {
    console.error("BUSNET visitor notifications could not be loaded", { errorCode: error.code });
    return;
  }

  for (const notification of notifications ?? []) {
    await dispatchAdminNotificationPush(supabaseUrl, notification.id);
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
  if (request.method !== "POST") {
    const result = response({ error: "Method not allowed" }, 405, origin && allowedOrigins.has(origin) ? origin : null);
    result.headers.set("Allow", "POST, OPTIONS");
    return result;
  }
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return response({ error: "Content-Type must be application/json" }, 415, origin && allowedOrigins.has(origin) ? origin : null);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const allowedApiKeys = [
    Deno.env.get("SUPABASE_ANON_KEY"),
    Deno.env.get("SUPABASE_PUBLISHABLE_KEY"),
  ].filter((key): key is string => Boolean(key));
  const requestApiKey = request.headers.get("apikey");
  if (!supabaseUrl || !requestApiKey || !allowedApiKeys.includes(requestApiKey)) {
    return response({ error: "Marketing event service is not configured" }, 503, origin && allowedOrigins.has(origin) ? origin : null);
  }

  let payload: Record<string, unknown>;
  try {
    const body = await request.text();
    if (new TextEncoder().encode(body).length > maxBodyBytes) {
      return response({ error: "Request body too large" }, 413, origin && allowedOrigins.has(origin) ? origin : null);
    }
    const parsed: unknown = JSON.parse(body);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return response({ error: "Invalid request" }, 400, origin && allowedOrigins.has(origin) ? origin : null);
    }
    payload = parsed as Record<string, unknown>;
  } catch {
    return response({ error: "Invalid request" }, 400, origin && allowedOrigins.has(origin) ? origin : null);
  }

  const internalToken = request.headers.get("x-busnet-internal-token");
  if (internalToken !== null) {
    const expectedToken = Deno.env.get("BUSNET_INTERNAL_PUSH_SECRET");
    if (origin !== null || !expectedToken || internalToken !== expectedToken) {
      return response({ error: "Internal authorization failed" }, 401, null);
    }
    if (payload.type !== "dispatch_notification" || typeof payload.notificationId !== "string"
        || !uuidPattern.test(payload.notificationId)) {
      return response({ error: "Invalid dispatch request" }, 400, null);
    }
    const result = await dispatchAdminNotificationPush(supabaseUrl, payload.notificationId);
    return response({ ok: true, ...result }, 200, null);
  }

  const geographySecret = request.headers.get("x-busnet-geo-secret");
  if (geographySecret !== null) {
    const expectedSecret = Deno.env.get("BUSNET_GEO_SHARED_SECRET");
    if (origin !== null || !expectedSecret || expectedSecret.length < 32 || geographySecret !== expectedSecret) {
      return response({ error: "Geography authorization failed" }, 401, null);
    }
    const sessionId = payload.sessionId;
    const version = validString(payload.consentVersion, 64);
    const country = payload.country;
    const city = payload.city;
    if (payload.type !== "visitor_geography"
        || typeof sessionId !== "string" || !uuidPattern.test(sessionId)
        || !version || !version.endsWith(".geo-v1")
        || (country !== null && (typeof country !== "string" || !/^[A-Z]{2}$/.test(country)))
        || (city !== null && (typeof city !== "string" || validString(city, 100) !== city))
        || (country === null && city === null)) {
      return response({ error: "Invalid geography request" }, 400, null);
    }
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!serviceRoleKey) {
      console.error("Visitor geography service role key is missing");
      return response({ error: "Geography unavailable" }, 503, null);
    }
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data, error } = await admin.rpc("marketing_record_geography", {
      p_session_id: sessionId, p_consent_version: version, p_country: country, p_city: city,
    });
    if (error) {
      console.error("Visitor geography write failed", { errorCode: error.code });
      return response({ error: "Geography unavailable" }, 503, null);
    }
    if (data !== true) return response({ error: "Analytics consent is unavailable or changed" }, 409, null);
    return response({ ok: true }, 200, null);
  }

  if (!origin || !allowedOrigins.has(origin)) return response({ error: "Origin not allowed" }, 403, null);

  const client = createClient(supabaseUrl, requestApiKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  if (payload.type === "test_push") {
    const authorization = request.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) {
      return response({ error: "Authentication required" }, 401, origin);
    }

    const userClient = createClient(supabaseUrl, requestApiKey, {
      global: { headers: { Authorization: authorization } },
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) {
      return response({ error: "Authentication required" }, 401, origin);
    }

    const { data: notificationId, error: testError } = await userClient.rpc(
      "create_admin_push_test_notification",
    );
    if (testError || typeof notificationId !== "string" || !uuidPattern.test(notificationId)) {
      if (testError?.code === "P0002") {
        return response({ error: "No active push subscription", errorCode: "NO_ACTIVE_SUBSCRIPTION" }, 409, origin);
      }
      if (testError?.code === "42501") {
        return response({ error: "Authorization denied", errorCode: "NOT_AUTHORIZED" }, 403, origin);
      }
      console.error("BUSNET test push notification could not be created", {
        errorCode: testError?.code ?? "invalid_notification_id",
      });
      return response({ error: "Test push could not be created" }, 503, origin);
    }

    const result = await dispatchAdminNotificationPush(supabaseUrl, notificationId);
    return response({ ok: true, notificationId, ...result }, 200, origin);
  }

  if (payload.type === "consent") {
    const consent = normalizeConsent(payload);
    if (!consent) return response({ error: "Invalid consent request" }, 400, origin);
    const activityVersion = validString(Deno.env.get("MARKETING_ACTIVITY_VERSION"), 32);
    const activityMetadataEnabled = Boolean(
      activityVersion
        && consent.analyticsConsent
        && (consent.version.endsWith(`.${activityVersion}`)
          || consent.version.endsWith(`.${activityVersion}.geo-v1`)),
    );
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
      p_referrer_host: activityMetadataEnabled ? consent.referrerHost : null,
      p_device_type: activityMetadataEnabled ? consent.deviceType : null,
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
