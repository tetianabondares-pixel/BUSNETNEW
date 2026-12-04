/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_GTM_ID?: string;
  readonly VITE_META_PIXEL_ID?: string;
  readonly VITE_WEB_PUSH_PUBLIC_KEY?: string;
  readonly VITE_CONSENT_POLICY_VERSION?: string;
  readonly VITE_MARKETING_GEO_ENABLED?: string;
}

interface BusnetMarketingConfig {
  tagManagerId?: string;
  metaPixelId?: string;
  webPushPublicKey?: string;
  privacyPolicyUrl?: string;
  consentVersion?: string;
  geoEnabled?: string;
  supabaseUrl?: string;
  publishableKey?: string;
}

interface BusnetMarketingEventProperties {
  eventId?: string;
  pagePath?: string;
  fromLocationId?: string;
  toLocationId?: string;
  resultCount?: number;
  errorCode?: string;
}

interface BusnetMarketingApi {
  track: (eventName: string, properties?: BusnetMarketingEventProperties) => void;
  bookingCreated: (eventId?: string | null) => void;
  getSessionId: () => string | null;
  pageView: () => void;
  openSettings: () => void;
  refresh: () => void;
}

interface Window {
  BUSNET_MARKETING_CONFIG?: BusnetMarketingConfig;
  busnetMarketing?: BusnetMarketingApi;
  busnetMetaInitialized?: boolean;
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
  fbq?: (...args: unknown[]) => void;
  _fbq?: (...args: unknown[]) => void;
}
