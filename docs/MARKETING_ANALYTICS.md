# BUSNET Marketing & Analytics

## Current implementation

- Optional browser tracking is disabled until the privacy-policy page and consent-policy version are configured and the visitor opts in. The privacy notice is served by this app at `/privacy`.
- The consent banner offers accept, reject, and granular settings without blocking access to the site. Closing it is equivalent to rejecting optional tracking; the stored choice is requested again after six months or when its configured notice version changes.
- The banner links to the localized cookie notice. Cookie settings remain available in the footer so visitors can change or withdraw consent.
- Localized privacy, cookie, and booking-terms copy is presented without draft banners. This implementation change is not an independent legal review; confirm controller details, legal bases, international transfers, consent wording, and retention requirements before production release.
- Analytics sessions and funnel events are stored in `marketing_sessions` and `marketing_events`; passenger contact fields are not included.
- Visitor totals and alerts cover only anonymous sessions that accepted analytics cookies. BUSNET does not identify a visitor, and no visit is recorded when analytics consent is declined.
- The Marketing Center shows in-app alerts for new consented sessions. Web Push is implemented for background delivery, but requires the Web Push migration, an Edge Function deployment, and VAPID configuration before it can work while the admin page is closed.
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
| `VITE_GTM_ID` | GTM container ID; GA4 is configured inside this container |
| `VITE_META_PIXEL_ID` | Optional Meta Pixel ID |
| `VITE_WEB_PUSH_PUBLIC_KEY` | Public VAPID key used when an admin subscribes to Web Push |

Only public IDs, the Supabase URL, and the publishable/anon key belong in the web build. Never put Meta access tokens, Google service-account credentials, or the Supabase service-role key in `VITE_*` variables or browser code.

Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` as Supabase Edge Function secrets for `marketing-events`. Use one generated VAPID key pair: the public key must match `VITE_WEB_PUSH_PUBLIC_KEY`, while the private key stays only in Supabase. `VAPID_SUBJECT` should be an owned HTTPS URL or a monitored `mailto:` address. The function also requires its standard server-side `SUPABASE_SERVICE_ROLE_KEY`; never copy it to Vercel or a `VITE_*` variable.

The admin must grant browser notification permission and enable push separately in Marketing Center. Subscriptions are private to the admin account, and the server sends a generic, non-identifying visitor alert only after analytics consent. Database claims deduplicate by recipient/session and limit delivery to one alert per recipient every five minutes; expired provider subscriptions are removed. Clicking a push opens the fixed `/admin/marketing` route. Disable push in Marketing Center to remove that browser subscription.

The Edge Function validates the caller's `apikey` against `SUPABASE_ANON_KEY` or `SUPABASE_PUBLISHABLE_KEY`. If local, preview, or additional production origins are needed, explicitly add them to the origin allowlist in `supabase/functions/marketing-events/index.ts`.

Google tags load only through GTM after analytics consent. There is no direct `gtag.js` fallback, preventing duplicate/parallel GA4 configurations. GTM container `GTM-K5SQ7KJR` for `www.busnetua.it` has active published version 2 (`BUSNET GA4 - consent-gated events`), with the Google tag for `G-L9J3EKC18Y`, explicit `page_view` and funnel-event tags, and two custom-event triggers. Automatic page views are disabled on the Google tag; all six automatic event types and user-provided-data collection are disabled in the container. The funnel trigger includes search and booking-flow events; cancellations and payment confirmations are not forwarded to GA4.

Vercel Production now has `VITE_GTM_ID=GTM-K5SQ7KJR` and `VITE_CONSENT_POLICY_VERSION=policy-v1`. These values require a new production deployment before taking effect; the current production deployment is stale and no live GA4 data has yet been confirmed. Change the consent version whenever the wording or processing purpose changes, and deploy only after reviewing the intended production commit and consent/privacy requirements.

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

1. Confirm the canonical host, controller details, legal bases and international transfers, consent wording/version, and retention periods before production release. The current 30-day analytics expiry is provisional and is not an approved policy.
2. Before production, add automated cleanup for expired analytics rows and verify the retention behavior; expiry timestamps alone do not delete records until a cleanup/report operation runs.
3. Back up the production database, review and apply the additive migration, then configure the VAPID secrets, deploy the Edge Function, and build/deploy the web app with the matching public key. Do not deploy the code before its migration because database writes use the new schema.
4. Configure Meta CAPI and campaign-spend/Search Console integrations only after the required server-side credentials, access scopes, and data sources are approved. Do not send passenger email, phone, or booking identifiers to ad platforms.
5. Test consent acceptance/rejection/revocation, the search-to-booking flow, cancellation, report role restrictions, and the distinction between booking creation and payment. For Web Push, verify that refusal produces no visitor alert, an opted-in session can alert a subscribed admin with the Marketing Center closed, clicking opens the admin route, and disabling push removes the subscription.
