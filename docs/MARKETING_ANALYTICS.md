# BUSNET Marketing & Analytics

## Current implementation

- Optional browser tracking is disabled until the privacy-policy page and consent-policy version are configured and the visitor opts in. The privacy notice is served by this app at `/privacy`.
- The consent banner offers accept, reject, and granular settings without blocking access to the site. Closing it is equivalent to rejecting optional tracking; the stored choice is requested again after six months or when its configured notice version changes.
- The banner links to the localized cookie notice. Cookie settings remain available in the footer so visitors can change or withdraw consent.
- Localized privacy, cookie, and booking-terms copy is presented without draft banners. This implementation change is not an independent legal review; confirm controller details, legal bases, international transfers, consent wording, and retention requirements before production release.
- Analytics sessions and funnel events are stored in `marketing_sessions` and `marketing_events`; passenger contact fields are not included.
- Visitor totals and alerts cover only pseudonymous sessions that accepted analytics cookies. BUSNET does not identify a visitor, and no visit is recorded when analytics consent is declined.
- The admin overview requests today's distinct consented page-view sessions from `marketing_dashboard_report` using the browser's local day; it refreshes every five minutes and links to the same period in Marketing Center. It shows unavailable when tracking configuration or the report is unavailable, rather than treating missing data as zero.
- Live Activity details are available only for unexpired analytics-consented sessions. They show the coarse device category, referring hostname, campaign fields, and up to 100 allowlisted events; they do not include a visitor name, raw IP address, full referrer URL, or precise location.
- Referring-host and device-category collection is disabled unless `VITE_MARKETING_ACTIVITY_VERSION` and the matching Edge Function `MARKETING_ACTIVITY_VERSION` are both set. The value is appended to the consent version so visitors must make a fresh choice before the added fields are stored.
- The optional visitor geography feature stores only an approximate city and country from Vercel's request headers, not an IP address or precise location. It is disabled unless `VITE_MARKETING_GEO_ENABLED=true`; enabling it adds `.geo-v1` to the consent version and requests a fresh choice. The browser requests geography only after analytics consent has been saved. A server-only shared secret authenticates the Vercel-to-Supabase request; the browser cannot submit a city directly. Geography is removed on analytics withdrawal, consent-version change, or session deletion. Locations may be absent or inaccurate, particularly with VPNs and mobile networks; historical visits cannot be backfilled.
- The geography migration caps each session's expiry at 30 days after its first recorded visit, enables `pg_cron`, and schedules cleanup every five minutes. The migration is applied in production and a scheduled run succeeded on 4 December 2026. Expiry alone does not physically delete data.
- The notification history supports text/type/date filters and per-recipient dismissal. Dismissing a notification hides it only for that recipient; withdrawing analytics consent or expiring a session removes its visitor alerts.
- Production has the business-push migration and the `marketing-events` internal dispatcher. Booking, passenger, cancellation and status notifications are created from database events. The local booking-save-error hooks are not yet deployed. A missing-route search request is classified separately and is not a booking.
- A booking is recorded as `booking_created` only after BUSNET saves the booking and passenger rows. It is not a payment confirmation.
- BUSNET currently provides booking functionality only; passengers pay the driver when boarding, and BUSNET does not receive or process those payments.
- Booking status totals come from BUSNET's booking database. Ad spend, Meta Conversions API, and Search Console data are not connected and must be shown as unavailable rather than zero.
- The admin report is available to `super_admin`, `admin`, and `marketing_analyst`; the report RPC enforces the role on the server.

## Configuration

Set these public values in the web build environment:

| Variable | Purpose |
| --- | --- |
| `VITE_SUPABASE_URL` | BUSNET Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` or `VITE_SUPABASE_ANON_KEY` | Public key used by the consent/event endpoint |
| `VITE_CONSENT_POLICY_VERSION` | Version string changed when consent wording or purpose changes |
| `VITE_MARKETING_ACTIVITY_VERSION` | Separate opt-in gate for referring-host and coarse-device metadata; leave unset until the controller approves the purpose and privacy wording |
| `VITE_MARKETING_GEO_ENABLED` | Set to `true` only after deploying and verifying the geography and retention components and updated consent notice |
| `VITE_GTM_ID` | GTM container ID; GA4 is configured inside this container |
| `VITE_META_PIXEL_ID` | Optional Meta Pixel ID |
| `VITE_WEB_PUSH_PUBLIC_KEY` | Public VAPID key used when an admin subscribes to Web Push |

Only public IDs, the Supabase URL, and the publishable/anon key belong in the web build. Never put Meta access tokens, Google service-account credentials, or the Supabase service-role key in `VITE_*` variables or browser code.

Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` as Supabase Edge Function secrets for `marketing-events`. Use one generated VAPID key pair: the public key must match `VITE_WEB_PUSH_PUBLIC_KEY`, while the private key stays only in Supabase. `VAPID_SUBJECT` should be an owned HTTPS URL or a monitored `mailto:` address. The function also requires its standard server-side `SUPABASE_SERVICE_ROLE_KEY`; never copy it to Vercel or a `VITE_*` variable.

When approved, set the Edge Function configuration `MARKETING_ACTIVITY_VERSION` to exactly the same value as `VITE_MARKETING_ACTIVITY_VERSION`. The browser and Edge Function must both have the gate enabled, and the Edge Function forwards metadata only when the effective consent version has that matching suffix.

For geography, configure a new unique random `BUSNET_GEO_SHARED_SECRET` of at least 32 characters in both the Vercel server environment and Supabase Edge Function secrets; never put it in `VITE_*` or browser code. The Vercel Function also uses the existing `VITE_SUPABASE_URL` and public key server-side. Deploy the updated `marketing-events` function before deploying the site. Verify the cron job, consent and withdrawal flows, and real Vercel geography headers before enabling the build flag. The Vercel Function requires the public site origin and does not forward the client's IP address. Its headers must be verified to be platform-generated on the target deployment, especially if a proxy is added.

The admin must grant browser notification permission and enable push separately in Marketing Center. Subscriptions are private to the admin account. Visitor alerts are sent only after analytics consent; business alerts are created by trusted server/database events and do not depend on visitor analytics consent. The business-push migration creates a per-notification delivery log and queues dispatch through `pg_net`. These three Supabase Vault entries exist in production:

| Vault secret name | Value |
| --- | --- |
| `busnet_marketing_events_url` | Exact Edge Function URL ending in `/functions/v1/marketing-events` |
| `busnet_marketing_events_apikey` | Supabase anon/publishable API key |
| `busnet_internal_push_token` | Random internal token of 32–256 characters |

Set `BUSNET_INTERNAL_PUSH_SECRET` in the `marketing-events` Edge Function to the same internal token. The API key must match an active `SUPABASE_ANON_KEY` or `SUPABASE_PUBLISHABLE_KEY` in the function; a project key is not sufficient if it does not match that configuration. The function also requires `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, and its server-side `SUPABASE_SERVICE_ROLE_KEY`. Keep all private values out of the web build. A production test push was accepted by the provider; this does not verify phone delivery.

The Marketing Center can show the current browser's subscription status and connection date, disconnect that subscription, reconnect Web Push, and send a test notification. The delivery log distinguishes queued/claimed attempts, provider acceptance, partial/failed results, missing subscriptions, and configuration blocks. `accepted` means a push service accepted the request; it does **not** prove that the phone displayed or received it. Web Push provides no general device-receipt confirmation. The UI explicitly reports this limitation. Clicking a visitor push opens the fixed `/admin/marketing` route; other push types open `/admin/notifications`. The app requests a non-silent notification and vibration where supported, but sound and vibration remain controlled by browser and device settings (including mute and Focus modes). Disable push in Marketing Center to remove that browser subscription.

If `pg_net` cannot enqueue a request, the queue trigger records `dispatcher_enqueue_failed` and emits a database warning instead of aborting the originating transaction. A request accepted into the asynchronous queue is not proof that the Edge Function ran; an unfinished `queued` entry needs investigation.

The Edge Function validates the caller's `apikey` against `SUPABASE_ANON_KEY` or `SUPABASE_PUBLISHABLE_KEY`. If local, preview, or additional production origins are needed, explicitly add them to the origin allowlist in `supabase/functions/marketing-events/index.ts`.

Google tags load only through GTM after analytics consent. There is no direct `gtag.js` fallback, preventing duplicate/parallel GA4 configurations. GTM container `GTM-K5SQ7KJR` for `www.busnetua.it` has active published version 2 (`BUSNET GA4 - consent-gated events`), with the Google tag for `G-L9J3EKC18Y`, explicit `page_view` and funnel-event tags, and two custom-event triggers. Automatic page views are disabled on the Google tag; all six automatic event types and user-provided-data collection are disabled in the container. The funnel trigger includes search and booking-flow events; cancellations and payment confirmations are not forwarded to GA4.

Vercel Production now has `VITE_GTM_ID=GTM-K5SQ7KJR` and `VITE_CONSENT_POLICY_VERSION=policy-v1`. These values require a new production deployment before taking effect; the current production deployment is stale and no live GA4 data has yet been confirmed. This release revises the privacy and consent wording, so select a new `VITE_CONSENT_POLICY_VERSION` before production rollout to request a fresh choice. `VITE_MARKETING_ACTIVITY_VERSION` is a separate rollout gate and must remain unset until the controller has approved the additional data purpose and revised privacy/consent wording. When enabled, it forces a fresh consent choice by changing the effective version. Deploy only after reviewing the intended production commit and consent/privacy requirements.

The BUSNET dashboard currently reports first-party consented sessions and business booking totals. GA4-only metrics such as users, sessions, new users, country, and Google-attributed traffic remain available in GA4 itself; they are not yet imported into the BUSNET dashboard. Bringing them into the dashboard requires a separate server-side GA4 Data API integration and protected Google credentials.

## Event dictionary

| Event | Meaning |
| --- | --- |
| `page_view` | Public page viewed |
| `search_submitted` | Valid route search submitted |
| `search_results_viewed` | Search results returned |
| `route_viewed` | A bookable trip was displayed |
| `booking_started` | Passenger form opened |
| `booking_form_interaction` | First changed field in the passenger form; no field values are sent |
| `booking_error` | Booking flow error, with a low-cardinality error code |
| `booking_created` | BUSNET booking and passenger records saved successfully |
| `booking_cancelled` | BUSNET booking status changed to cancelled |
| `payment_confirmed` | Reserved in the event vocabulary; not emitted until BUSNET can verify payment |

Client-submitted events cannot create `booking_created`, `booking_cancelled`, or `payment_confirmed` database events. Those outcomes are recorded only by server-side code. `booking_cancelled` currently remains a first-party database event and is not forwarded to GA4. The browser may send a consented `Lead` event to Meta after the server confirms booking creation; no passenger PII is sent.

## Deployment and privacy gates

1. Confirm the canonical host, controller details, legal bases and international transfers, the added hostname/device-category and approximate-geography purposes, and consent wording/version before production release. The owner has confirmed a 30-day analytics retention period; this does not itself constitute legal review.
2. Verify the `busnet-marketing-retention` cron job executes successfully. Expiry timestamps alone do not delete records.
3. Back up the production database and review/apply the additive migrations, then configure the required Vault and Edge Function secrets before deploying the matching Edge Function and web app. Do not deploy the code before its migration because database writes and admin pages use the new schema and RPCs. Verify delivery first with the admin test-push control, then test on the target phone with the app closed and screen locked. Provider acceptance alone is not proof of device receipt.
4. Configure Meta CAPI and campaign-spend/Search Console integrations only after the required server-side credentials, access scopes, and data sources are approved. Do not send passenger email, phone, or booking identifiers to ad platforms.
5. Test consent acceptance/rejection/revocation, the search-to-booking flow, cancellation, report role restrictions, and the distinction between booking creation and payment. For Web Push, verify that refusal produces no visitor alert, an opted-in session can alert a subscribed admin with the Marketing Center closed, clicking opens the admin route, and disabling push removes the subscription.
