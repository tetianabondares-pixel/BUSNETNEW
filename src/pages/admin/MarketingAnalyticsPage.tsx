import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  Activity,
  BarChart3,
  Bell,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronLeft,
  CircleAlert,
  Compass,
  Plug,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import "./MarketingAnalyticsPage.css";

type MarketingTab = "overview" | "traffic" | "funnel" | "ads" | "seo" | "social" | "integrations" | "events";
type FunnelStage = { stage: string; sessions: number };
type SourceRow = {
  source: string;
  medium: string;
  campaign: string | null;
  sessions: number;
  bookings: number;
};
type EventRow = { event: string; count: number };
type Geography = { country: string | null; city: string | null };
type GeographyRow = Geography & { sessions: number };
type VisitorNotification = { id: string; title: string; message: string; sessionId: string | null };
type PushDeliveryRow = {
  notification_id: string;
  title: string;
  notification_type: string;
  status: "queued" | "claimed" | "accepted" | "partial" | "failed" | "blocked" | "not_subscribed" | "suppressed";
  attempt_count: number;
  subscription_count: number;
  provider_accepted_count: number;
  failed_count: number;
  error_code: string | null;
  created_at: string;
  attempted_at: string | null;
  completed_at: string | null;
};
type VisitorActivityEvent = {
  eventName: string;
  pagePath: string | null;
  fromLocation: string | null;
  toLocation: string | null;
  resultCount: number | null;
  createdAt: string;
};
type VisitorActivity = {
  session: {
    firstSeenAt: string;
    lastActivityAt: string;
    deviceType: string | null;
    utmSource: string | null;
    utmMedium: string | null;
    utmCampaign: string | null;
    referrerHost: string | null;
    eventCount: number;
  };
  events: VisitorActivityEvent[];
};
type MarketingReport = {
  period: { from: string; to: string };
  metrics: {
    visitors: number;
    pageViews: number;
    searches: number;
    resultsViewed: number;
    tripViews: number;
    bookingStarts: number;
    bookingFormInteractions: number;
    attributedBookings: number;
    bookingErrors: number;
    bookingCreated: number;
    bookingConfirmed: number;
    bookingCancelled: number;
    adSpend: number | null;
    costPerBooking: number | null;
  };
  funnel: FunnelStage[];
  sources: SourceRow[];
  events: EventRow[];
  adSpendState: string;
  searchConsoleState: string;
};

const tabs: Array<{ id: MarketingTab; label: string; icon: typeof Activity }> = [
  { id: "overview", label: "Огляд", icon: ChartNoAxesCombined },
  { id: "traffic", label: "Трафік", icon: Compass },
  { id: "funnel", label: "Воронка бронювання", icon: BarChart3 },
  { id: "ads", label: "Реклама", icon: Activity },
  { id: "seo", label: "SEO", icon: Search },
  { id: "social", label: "Соціальні мережі", icon: Share2 },
  { id: "integrations", label: "Інтеграції", icon: Plug },
  { id: "events", label: "Події", icon: CalendarDays },
];

const stageLabels: Record<string, string> = {
  visitors: "Відвідувачі",
  searches: "Пошуки маршрутів",
  results_viewed: "Результати переглянуто",
  trip_views: "Перегляди рейсів",
  booking_starts: "Розпочаті бронювання",
  booking_form_interactions: "Взаємодія з формою бронювання",
  attributed_bookings: "Створені бронювання з атрибуцією",
};

function getDefaultPeriod() {
  const to = new Date();
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - 30);
  return { from: from.toISOString(), to: to.toISOString() };
}

function formatNumber(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value)
    ? new Intl.NumberFormat("uk-UA").format(value)
    : "—";
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("uk-UA", { dateStyle: "medium", timeZone: "UTC" })
    .format(new Date(value));
}

function integrationState(ready: boolean) {
  return ready ? "ID встановлено" : "Не налаштовано";
}

function isReport(value: unknown): value is MarketingReport {
  return Boolean(value && typeof value === "object" && "metrics" in value && "funnel" in value);
}

function isVisitorActivity(value: unknown): value is VisitorActivity {
  return Boolean(value && typeof value === "object" && "session" in value && "events" in value
    && Array.isArray((value as { events?: unknown }).events));
}

function isSourceRows(value: unknown): value is SourceRow[] {
  return Array.isArray(value) && value.every((row) =>
    row && typeof row === "object"
      && typeof row.source === "string"
      && typeof row.medium === "string"
      && (row.campaign === null || typeof row.campaign === "string")
      && typeof row.sessions === "number"
      && typeof row.bookings === "number");
}

function isGeographyRows(value: unknown): value is GeographyRow[] {
  return Array.isArray(value) && value.every((row) =>
    row && typeof row === "object"
      && (row.city === null || typeof row.city === "string")
      && (row.country === null || typeof row.country === "string")
      && typeof row.sessions === "number");
}

function isGeography(value: unknown): value is Geography[] {
  return Array.isArray(value) && value.length <= 1 && value.every((row) =>
    row && typeof row === "object"
      && (row.city === null || typeof row.city === "string")
      && (row.country === null || typeof row.country === "string"));
}

function isPushDeliveryRows(value: unknown): value is PushDeliveryRow[] {
  return Array.isArray(value) && value.every((row) =>
    row && typeof row === "object"
      && typeof row.notification_id === "string"
      && typeof row.title === "string"
      && typeof row.notification_type === "string"
      && ["queued", "claimed", "accepted", "partial", "failed", "blocked", "not_subscribed", "suppressed"]
        .includes(row.status)
      && typeof row.attempt_count === "number"
      && typeof row.subscription_count === "number"
      && typeof row.provider_accepted_count === "number"
      && typeof row.failed_count === "number"
      && (row.error_code === null || typeof row.error_code === "string")
      && typeof row.created_at === "string"
      && (row.attempted_at === null || typeof row.attempted_at === "string")
      && (row.completed_at === null || typeof row.completed_at === "string"));
}

function isUuid(value: unknown): value is string {
  return typeof value === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function decodeVapidPublicKey(value: string) {
  const padded = value + "=".repeat((4 - value.length % 4) % 4);
  const decoded = window.atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(decoded, (character) => character.charCodeAt(0));
}

async function loadPushSubscriptionCreatedAt(endpoint: string) {
  const { data, error } = await supabase.rpc("marketing_push_subscription_status", {
    p_endpoint: endpoint,
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : null;
  if (!row || row.subscribed !== true) return null;
  if (typeof row.connected_at !== "string") {
    throw new Error("Push subscription returned an invalid connection date");
  }
  return row.connected_at;
}

export function MarketingAnalyticsPage() {
  const location = useLocation();
  const [activeTab, setActiveTab] = useState<MarketingTab>("overview");
  const [report, setReport] = useState<MarketingReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<"denied" | "failed" | null>(null);
  const [trafficSourcesError, setTrafficSourcesError] = useState(false);
  const [geographyRows, setGeographyRows] = useState<GeographyRow[]>([]);
  const [geographyError, setGeographyError] = useState(false);
  const [visitorSessionId, setVisitorSessionId] = useState(() => {
    const state = location.state as { visitorSessionId?: unknown } | null;
    return isUuid(state?.visitorSessionId) ? state.visitorSessionId : null;
  });
  const [visitorActivity, setVisitorActivity] = useState<VisitorActivity | null>(null);
  const visitorActivityRequest = useRef(0);
  const [visitorActivityLoading, setVisitorActivityLoading] = useState(false);
  const [visitorActivityError, setVisitorActivityError] = useState(false);
  const [visitorGeography, setVisitorGeography] = useState<Geography | null>(null);
  const [visitorGeographyError, setVisitorGeographyError] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | "unsupported">(
    () => "Notification" in window ? Notification.permission : "unsupported",
  );
  const [visitorAlert, setVisitorAlert] = useState<VisitorNotification | null>(null);
  const [visitorPushSubscription, setVisitorPushSubscription] = useState<PushSubscription | null>(null);
  const [visitorPushConnectedAt, setVisitorPushConnectedAt] = useState<string | null>(null);
  const [visitorPushStatus, setVisitorPushStatus] = useState("");
  const [visitorPushBusy, setVisitorPushBusy] = useState(false);
  const [testPushBusy, setTestPushBusy] = useState(false);
  const [pushDeliveryHistory, setPushDeliveryHistory] = useState<PushDeliveryRow[]>([]);
  const [pushDeliveryHistoryLoading, setPushDeliveryHistoryLoading] = useState(true);
  const [pushDeliveryHistoryError, setPushDeliveryHistoryError] = useState(false);
  const showToday = (location.state as { overviewPeriod?: unknown } | null)?.overviewPeriod === "today";
  const period = useMemo(() => {
    if (!showToday) return getDefaultPeriod();
    const to = new Date();
    const from = new Date(to.getFullYear(), to.getMonth(), to.getDate());
    return { from: from.toISOString(), to: to.toISOString() };
  }, [showToday]);
  const config = window.BUSNET_MARKETING_CONFIG || {};
  const webPushPublicKey = config.webPushPublicKey;

  const loadReport = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const [{ data, error }, { data: sourceData, error: sourceError }, { data: geographyData, error: geographyLoadError }] = await Promise.all([
      supabase.rpc("marketing_dashboard_report", {
        p_from: period.from,
        p_to: period.to,
      }),
      supabase.rpc("marketing_traffic_sources", {
        p_from: period.from,
        p_to: period.to,
      }),
      supabase.rpc("marketing_geography_report", {
        p_from: period.from,
        p_to: period.to,
      }),
    ]);
    if (error || !isReport(data)) {
      if (error) console.error("Marketing report could not be loaded", error.code);
      setReport(null);
      setLoadError(error?.code === "42501" ? "denied" : "failed");
      setLoading(false);
      return;
    }
    if (geographyLoadError || !isGeographyRows(geographyData)) {
      console.error("Marketing geography could not be loaded", geographyLoadError?.code ?? "invalid response");
      setGeographyRows([]);
      setGeographyError(true);
    } else {
      setGeographyRows(geographyData);
      setGeographyError(false);
    }
    if (sourceError) {
      console.error("Marketing traffic sources could not be loaded", sourceError.code);
      setTrafficSourcesError(true);
      setReport({ ...data, sources: [] });
    } else if (!isSourceRows(sourceData)) {
      console.error("Marketing traffic sources returned an invalid response");
      setTrafficSourcesError(true);
      setReport({ ...data, sources: [] });
    } else {
      setTrafficSourcesError(false);
      setReport({ ...data, sources: sourceData });
    }
    setLoading(false);
  }, [period.from, period.to]);

  const loadPushDeliveryHistory = useCallback(async () => {
    setPushDeliveryHistoryLoading(true);
    setPushDeliveryHistoryError(false);
    const { data, error } = await supabase.rpc("marketing_push_delivery_history", {
      p_limit: 10,
    });
    if (error || !isPushDeliveryRows(data)) {
      if (error) console.error("BUSNET push delivery history could not be loaded", error.code);
      setPushDeliveryHistory([]);
      setPushDeliveryHistoryError(true);
      setPushDeliveryHistoryLoading(false);
      return;
    }
    setPushDeliveryHistory(data);
    setPushDeliveryHistoryLoading(false);
  }, []);

  const loadVisitorActivity = useCallback(async (sessionId: string) => {
    const requestId = ++visitorActivityRequest.current;
    setVisitorSessionId(sessionId);
    setVisitorActivityLoading(true);
    setVisitorActivityError(false);
    setVisitorGeography(null);
    setVisitorGeographyError(false);
    const [{ data, error }, { data: geography, error: geographyLoadError }] = await Promise.all([
      supabase.rpc("marketing_visitor_activity", { p_session_id: sessionId }),
      supabase.rpc("marketing_visitor_geography", { p_session_id: sessionId }),
    ]);
    if (requestId !== visitorActivityRequest.current) return;
    if (error || !isVisitorActivity(data)) {
      if (error) console.error("Marketing visitor activity could not be loaded", error.code);
      setVisitorActivity(null);
      setVisitorActivityError(true);
      setVisitorActivityLoading(false);
      return;
    }
    setVisitorActivity(data);
    if (geographyLoadError || !isGeography(geography)) {
      console.error("Visitor geography could not be loaded", geographyLoadError?.code ?? "invalid response");
      setVisitorGeographyError(true);
    } else {
      setVisitorGeography(geography[0] ?? null);
    }
    setVisitorActivityLoading(false);
  }, []);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  useEffect(() => {
    void loadPushDeliveryHistory();
  }, [loadPushDeliveryHistory]);

  useEffect(() => {
    const state = location.state as { visitorSessionId?: unknown } | null;
    if (isUuid(state?.visitorSessionId)) void loadVisitorActivity(state.visitorSessionId);
  }, [location.state, loadVisitorActivity]);

  useEffect(() => {
    let active = true;
    if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      setVisitorPushStatus("Цей браузер не підтримує Web Push.");
      return () => { active = false; };
    }
    void navigator.serviceWorker.getRegistration()
      .then(async (registration) => {
        if (!active) return;
        if (!registration) {
          setVisitorPushConnectedAt(null);
          setVisitorPushStatus(webPushPublicKey
            ? "Push стане доступним після публікації сайту."
            : "На сайті не налаштовано публічний VAPID-ключ для підключення нового пристрою.");
          return;
        }
        const subscription = await registration.pushManager.getSubscription();
        if (!active) return;
        setVisitorPushSubscription(subscription);
        if (!subscription) {
          setVisitorPushConnectedAt(null);
          if (Notification.permission === "denied") {
            setVisitorPushStatus("Дозвольте сповіщення BUSNET у налаштуваннях браузера.");
          } else if (!webPushPublicKey) {
            setVisitorPushStatus("На сайті не налаштовано публічний VAPID-ключ для підключення нового пристрою.");
          }
          return;
        }
        const savedCreatedAt = await loadPushSubscriptionCreatedAt(subscription.endpoint);
        if (active) setVisitorPushConnectedAt(savedCreatedAt);
        if (Notification.permission !== "granted") {
          setVisitorPushStatus("Дозвіл на push-сповіщення вимкнено в налаштуваннях браузера.");
          return;
        }

        const keys = subscription.toJSON().keys;
        if (!keys?.p256dh || !keys.auth) {
          throw new Error("Push subscription keys are missing");
        }
        const { error } = await supabase.rpc("save_marketing_push_subscription", {
          p_endpoint: subscription.endpoint,
          p_p256dh_key: keys.p256dh,
          p_auth_key: keys.auth,
        });
        if (error) throw error;
        const connectedAt = await loadPushSubscriptionCreatedAt(subscription.endpoint);
        if (active) {
          setVisitorPushConnectedAt(connectedAt);
          setVisitorPushStatus("Push-підписку цього браузера перевірено.");
        }
      })
      .catch((error: unknown) => {
        console.error("Marketing Web Push subscription could not be restored", error);
        if (active) setVisitorPushStatus("Не вдалося перевірити push-підписку.");
      });

    return () => { active = false; };
  }, [webPushPublicKey]);

  useEffect(() => {
    let dismissTimer: number | null = null;
    const channel = supabase
      .channel("marketing-visitor-notifications")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "admin_notifications" },
        (payload) => {
          const notification = payload.new as Partial<VisitorNotification> & {
            type?: string;
            metadata?: Record<string, unknown>;
          };
          if (notification.type !== "new_visitor" || !notification.id || !notification.title || !notification.message) {
            return;
          }

          setVisitorAlert({
            id: notification.id,
            title: notification.title,
            message: notification.message,
            sessionId: isUuid(notification.metadata?.marketing_session_id)
              ? notification.metadata.marketing_session_id
              : null,
          });
          if (dismissTimer !== null) window.clearTimeout(dismissTimer);
          dismissTimer = window.setTimeout(() => setVisitorAlert(null), 8000);
        },
      )
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error("Marketing visitor notifications could not connect", status);
        }
      });

    return () => {
      if (dismissTimer !== null) window.clearTimeout(dismissTimer);
      void supabase.removeChannel(channel);
    };
  }, []);

  const toggleVisitorPush = async () => {
    if (visitorPushBusy) return;
    setVisitorPushBusy(true);
    try {
      if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
        setNotificationPermission("unsupported");
        setVisitorPushStatus("Цей браузер не підтримує Web Push.");
        return;
      }

      if (visitorPushSubscription) {
        const { error } = await supabase.rpc("delete_marketing_push_subscription", {
          p_endpoint: visitorPushSubscription.endpoint,
        });
        if (error) throw error;
        await visitorPushSubscription.unsubscribe();
        setVisitorPushSubscription(null);
        setVisitorPushConnectedAt(null);
        setVisitorPushStatus("Push-сповіщення вимкнено для цього браузера.");
        return;
      }

      if (!webPushPublicKey) {
        setVisitorPushStatus("На сайті не налаштовано публічний VAPID-ключ для підключення нового пристрою.");
        return;
      }

      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration) {
        setVisitorPushStatus("Push стане доступним після публікації сайту.");
        return;
      }

      let permission = Notification.permission;
      if (permission === "default") permission = await Notification.requestPermission();
      setNotificationPermission(permission);
      if (permission !== "granted") {
        setVisitorPushStatus(permission === "denied"
          ? "Дозвольте сповіщення BUSNET у налаштуваннях браузера."
          : "Для push-сповіщень потрібно надати дозвіл браузеру.");
        return;
      }

      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodeVapidPublicKey(webPushPublicKey),
      });
      const keys = subscription.toJSON().keys;
      if (!keys?.p256dh || !keys.auth) {
        throw new Error("Push subscription keys are missing");
      }
      const { error } = await supabase.rpc("save_marketing_push_subscription", {
        p_endpoint: subscription.endpoint,
        p_p256dh_key: keys.p256dh,
        p_auth_key: keys.auth,
      });
      if (error) {
        await subscription.unsubscribe();
        throw error;
      }
      setVisitorPushSubscription(subscription);
      const connectedAt = await loadPushSubscriptionCreatedAt(subscription.endpoint);
      setVisitorPushConnectedAt(connectedAt);
      setVisitorPushStatus("Push-сповіщення увімкнено для цього браузера.");
    } catch (error) {
      console.error("Marketing Web Push could not be updated", error);
      setVisitorPushStatus("Не вдалося змінити push-сповіщення. Перевірте доступ і повторіть спробу.");
    } finally {
      setVisitorPushBusy(false);
    }
  };

  const sendTestPush = async () => {
    if (testPushBusy || !visitorPushSubscription) return;
    setTestPushBusy(true);
    setVisitorPushStatus("");
    try {
      const { data, error } = await supabase.functions.invoke("marketing-events", {
        body: { type: "test_push" },
      });
      if (error) {
        console.error("BUSNET test push request failed", error);
        setVisitorPushStatus("Не вдалося надіслати тестовий push. Перевірте підключення пристрою й повторіть спробу.");
        return;
      }
      if (!data || typeof data !== "object" || data.ok !== true || !isUuid(data.notificationId)) {
        console.error("BUSNET test push returned an invalid response");
        setVisitorPushStatus("Не вдалося підтвердити результат тестового push.");
        return;
      }
      await loadPushDeliveryHistory();

      const accepted = typeof data.providerAcceptedCount === "number" ? data.providerAcceptedCount : 0;
      const total = typeof data.subscriptionCount === "number" ? data.subscriptionCount : 0;
      if (data.status === "accepted") {
        setVisitorPushStatus(`Push-сервіс прийняв тестове сповіщення (${accepted}/${total}). Отримання на телефоні окремо не підтверджується.`);
      } else if (data.status === "partial") {
        setVisitorPushStatus(`Push-сервіс прийняв сповіщення для ${accepted} із ${total} підписок; частина спроб завершилася помилкою.`);
      } else if (data.status === "queued") {
        setVisitorPushStatus("Запит у черзі; підтвердження від push-сервісу ще очікується.");
      } else if (data.status === "blocked" && data.errorCode === "vapid_configuration_missing") {
        setVisitorPushStatus("Тест не відправлено: серверна VAPID-конфігурація неповна.");
      } else {
        setVisitorPushStatus("Push-сервіс не прийняв тестове сповіщення. Перевірте журнал доставки.");
      }
    } catch (error) {
      console.error("BUSNET test push request failed", error);
      setVisitorPushStatus("Не вдалося надіслати тестовий push. Повторіть спробу.");
    } finally {
      setTestPushBusy(false);
    }
  };

  const pushSupported = "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;
  const pushToggleDisabled = visitorPushBusy
    || !pushSupported
    || (!visitorPushSubscription && (!webPushPublicKey || notificationPermission === "denied"));
  const firstPartyTrackingConfigured = Boolean(
    config.privacyPolicyUrl && config.consentVersion && config.supabaseUrl && config.publishableKey,
  );
  const metrics = report?.metrics;
  const bookingConversion = metrics && metrics.visitors > 0
    ? `${((metrics.attributedBookings / metrics.visitors) * 100).toFixed(1)}%`
    : "—";
  const renderTrafficSourceError = () => trafficSourcesError && (
    <p className="marketing-dashboard__source-error" role="alert">
      Не вдалося завантажити джерела переходів. Оновіть сторінку або перевірте застосування міграції.
    </p>
  );

  const renderOverview = () => (
    <>
      <div className="marketing-dashboard__metrics">
        <Metric label="Відвідувачі з аналітичною згодою" value={formatNumber(metrics?.visitors)} />
        <Metric label="Пошуки маршрутів" value={formatNumber(metrics?.searches)} />
        <Metric label="Перегляди рейсів" value={formatNumber(metrics?.tripViews)} />
        <Metric label="Розпочаті бронювання" value={formatNumber(metrics?.bookingStarts)} />
        <Metric label="Створені бронювання" value={formatNumber(metrics?.bookingCreated)} />
        <Metric label="Підтверджені бронювання" value={formatNumber(metrics?.bookingConfirmed)} detail="Не є підтвердженням оплати" />
        <Metric label="Скасовані бронювання" value={formatNumber(metrics?.bookingCancelled)} />
        <Metric label="Конверсія з атрибутованих бронювань" value={bookingConversion} />
        <Metric label="Рекламні витрати" value="Немає даних" detail="Джерело витрат не підключено" />
      </div>
      <p className="marketing-dashboard__note">
        {firstPartyTrackingConfigured
          ? "Відвідувачі рахуються лише після згоди на аналітику. Нуль може означати, що за період не було згоджених сесій."
          : "Збір відвідувань поки вимкнений: потрібно налаштувати сторінку політики, версію згоди та підключення Supabase. Нуль не означає, що сайт ніхто не відвідував."}
      </p>
      {renderTrafficSourceError()}
      <SourceTable rows={report?.sources ?? []} />
      <p className="marketing-dashboard__note">
        Створене бронювання не означає оплату. Оплати не підтверджуються BUSNET, якщо їх приймає перевізник.
      </p>
    </>
  );

  const renderActivePanel = () => {
    if (!report || !metrics) return null;
    switch (activeTab) {
      case "overview":
        return renderOverview();
      case "traffic":
        return (
          <>
            <div className="marketing-dashboard__metrics">
              <Metric label="Відвідувачі" value={formatNumber(metrics.visitors)} />
              <Metric label="Перегляди сторінок" value={formatNumber(metrics.pageViews)} />
              <Metric label="Пошуки маршрутів" value={formatNumber(metrics.searches)} />
              <Metric label="Результати пошуку" value={formatNumber(metrics.resultsViewed)} />
            </div>
            <SourceTable rows={report.sources} />
            {renderTrafficSourceError()}
            <section className="marketing-dashboard__section">
              <h2>Звідки відвідувачі</h2>
              <p className="marketing-dashboard__note">
                Приблизні місто та країна за IP після згоди на аналітику. VPN і мобільні мережі можуть впливати на точність. Показано сесії, а не імена людей.
              </p>
              {geographyError ? <p role="alert">Не вдалося завантажити географію відвідувачів.</p> : (
                <div className="marketing-dashboard__table-wrap">
                  <table className="marketing-dashboard__table">
                    <thead><tr><th>Місто</th><th>Країна</th><th>Сесії</th></tr></thead>
                    <tbody>
                      {geographyRows.map((row) => (
                        <tr key={`${row.country ?? ""}:${row.city ?? ""}`}>
                          <td>{row.city ?? "Невідомо"}</td><td>{row.country ?? "Невідомо"}</td><td>{formatNumber(row.sessions)}</td>
                        </tr>
                      ))}
                      {!geographyRows.length && <tr><td colSpan={3}>Немає даних за вибраний період</td></tr>}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
            <p className="marketing-dashboard__note">
              IP-адреси й точна геолокація не зберігаються в аналітичних записах.
            </p>
          </>
        );
      case "funnel":
        return (
          <div className="marketing-dashboard__funnel">
            {report.funnel.map((item) => (
              <div className="marketing-dashboard__funnel-row" key={item.stage}>
                <span>{stageLabels[item.stage] ?? item.stage}</span>
                <strong>{formatNumber(item.sessions)}</strong>
              </div>
            ))}
            <p className="marketing-dashboard__note">
              Воронка показує сесії з аналітичною згодою. Бронювання без такої згоди залишаються в загальній бізнес-статистиці.
            </p>
          </div>
        );
      case "ads":
        return (
          <>
            {renderTrafficSourceError()}
            <div className="marketing-dashboard__metrics">
              <Metric label="Витрати на рекламу" value="Немає даних" detail="Рекламний API не підключено" />
              <Metric label="Вартість створеного бронювання" value="Немає даних" detail="Потрібні витрати кампаній" />
              <Metric label="Створені бронювання з атрибуцією" value={formatNumber(metrics.attributedBookings)} />
            </div>
            <SourceTable rows={report.sources} />
          </>
        );
      case "seo":
        return (
          <div className="marketing-dashboard__connection">
            <Search aria-hidden="true" />
            <div>
              <strong>Google Search Console: не підключено</strong>
              <p>Покази, кліки та позиції з’являться після налаштування доступу до ресурсу.</p>
              <p><a href="https://www.busnetua.it/sitemap.xml" target="_blank" rel="noreferrer">Переглянути sitemap</a> · <a href="https://www.busnetua.it/robots.txt" target="_blank" rel="noreferrer">robots.txt</a></p>
            </div>
          </div>
        );
      case "social":
        return (
          <>
            {renderTrafficSourceError()}
            <SourceTable rows={report.sources.filter((row) => row.medium === "social" || ["facebook", "telegram", "whatsapp"].includes(row.source))} />
          </>
        );
      case "integrations":
        return (
          <div className="marketing-dashboard__integrations">
            <Integration
              label="Consent і власні події"
              status={integrationState(Boolean(config.privacyPolicyUrl && config.consentVersion && config.supabaseUrl && config.publishableKey))}
            />
            <Integration
              label="Google Analytics 4"
              status={config.tagManagerId ? "Перевірити тег у GTM" : "Потрібно налаштувати GTM"}
            />
            <Integration label="Google Tag Manager" status={integrationState(Boolean(config.tagManagerId))} />
            <Integration label="Meta Pixel" status={integrationState(Boolean(config.metaPixelId))} />
            <Integration label="Meta Conversions API" status="Не підключено" />
            <Integration label="Google Search Console" status="Не підключено" />
            <Integration label="Рекламні витрати" status="Не підключено" />
          </div>
        );
      case "events":
        return (
          <div className="marketing-dashboard__table-wrap">
            <table className="marketing-dashboard__table">
              <thead><tr><th>Подія</th><th>Кількість</th></tr></thead>
              <tbody>
                {report.events.map((row) => <tr key={row.event}><td><code>{row.event}</code></td><td>{formatNumber(row.count)}</td></tr>)}
                {!report.events.length && <tr><td colSpan={2}>Немає подій за вибраний період</td></tr>}
              </tbody>
            </table>
          </div>
        );
    }
  };

  return (
    <main className="marketing-dashboard">
      <header className="marketing-dashboard__header">
        <div>
          <Link className="marketing-dashboard__back" to="/admin"><ChevronLeft size={16} /> До адмінпанелі</Link>
          <h1>Marketing &amp; Analytics Center</h1>
          <p>Показники BUSNET · {showToday ? `${new Date(period.from).toLocaleDateString("uk-UA")} · місцевий час` : `${formatDate(period.from)} — ${formatDate(period.to)}`}</p>
        </div>
        <div className="marketing-dashboard__header-actions">
          <button
            type="button"
            className="marketing-dashboard__notifications"
            onClick={() => void toggleVisitorPush()}
            disabled={pushToggleDisabled}
            title={!pushSupported
              ? "Цей браузер не підтримує Web Push"
              : !webPushPublicKey && !visitorPushSubscription
                ? "Немає публічного VAPID-ключа для підключення нового пристрою"
                : notificationPermission === "denied" && !visitorPushSubscription
                  ? "Дозвольте сповіщення BUSNET у налаштуваннях браузера"
                : undefined}
          >
            <Bell size={16} />
            {visitorPushBusy
              ? "Оновлення…"
              : visitorPushSubscription
                ? "Вимкнути push-сповіщення"
                : !pushSupported
                  ? "Push недоступний"
                  : !webPushPublicKey
                      ? "Немає ключа підключення"
                    : notificationPermission === "denied"
                ? "Сповіщення заблоковані"
                : "Увімкнути push-сповіщення"}
          </button>
          <button
            type="button"
            className="marketing-dashboard__notifications"
            onClick={() => void sendTestPush()}
            disabled={!visitorPushSubscription || testPushBusy || visitorPushBusy}
          >
            <Bell size={16} />
            {testPushBusy ? "Надсилання…" : "Надіслати тестове сповіщення"}
          </button>
          <button type="button" className="marketing-dashboard__refresh" onClick={() => void loadReport()} disabled={loading}>
            <RefreshCw size={16} className={loading ? "is-spinning" : ""} /> Оновити
          </button>
          {visitorPushConnectedAt && (
            <p className="marketing-dashboard__push-status">
                Цей браузер підключено: {new Date(visitorPushConnectedAt).toLocaleString("uk-UA")}
            </p>
          )}
          {visitorPushStatus && <p className="marketing-dashboard__push-status" role="status">{visitorPushStatus}</p>}
        </div>
      </header>

      {visitorAlert && (
        <aside className="marketing-dashboard__visitor-alert" role="status" key={visitorAlert.id}>
          <Bell size={18} aria-hidden="true" />
          <span><strong>{visitorAlert.title}</strong><small>{visitorAlert.message}</small></span>
          {visitorAlert.sessionId && (
            <button
              type="button"
              onClick={() => {
                if (visitorAlert.sessionId) void loadVisitorActivity(visitorAlert.sessionId);
              }}
            >
              Переглянути активність
            </button>
          )}
        </aside>
      )}

      <section className="marketing-dashboard__delivery-log" aria-labelledby="push-delivery-title">
        <div className="marketing-dashboard__delivery-log-header">
          <div>
            <h2 id="push-delivery-title">Журнал доставки push</h2>
            <p>«Прийнято» означає, що push-сервіс прийняв запит; отримання пристроєм окремо не підтверджується.</p>
          </div>
          <button
            type="button"
            className="marketing-dashboard__refresh"
            onClick={() => void loadPushDeliveryHistory()}
            disabled={pushDeliveryHistoryLoading}
          >
            <RefreshCw size={16} className={pushDeliveryHistoryLoading ? "is-spinning" : ""} />
            Оновити журнал
          </button>
        </div>
        {pushDeliveryHistoryError ? (
          <p className="marketing-dashboard__delivery-log-error" role="alert">
            Не вдалося завантажити журнал доставки. Перевірте оновлення бази даних і доступ адміністратора.
          </p>
        ) : pushDeliveryHistoryLoading ? (
          <p role="status">Завантаження журналу…</p>
        ) : pushDeliveryHistory.length === 0 ? (
          <p>Записів про push-відправлення ще немає.</p>
        ) : (
          <ol className="marketing-dashboard__delivery-list">
            {pushDeliveryHistory.map((item) => (
              <li key={item.notification_id}>
                <div>
                  <strong>{item.title}</strong>
                  <time dateTime={item.created_at}>
                    {new Date(item.created_at).toLocaleString("uk-UA")}
                  </time>
                </div>
                <span className={`marketing-dashboard__delivery-status is-${item.status}`}>
                  {{
                    queued: "У черзі",
                    claimed: "Спроба відправлення",
                    accepted: "Push-сервіс прийняв",
                    partial: "Частково прийнято",
                    failed: "Помилка відправлення",
                    blocked: "Заблоковано конфігурацією",
                    not_subscribed: "Пристрій не підключений",
                    suppressed: "Відправлення пропущено",
                  }[item.status]}
                </span>
                {item.attempt_count > 0 && (
                  <small>
                    Спроб: {item.attempt_count} · прийнято сервісом: {item.provider_accepted_count}/{item.subscription_count}
                    {item.failed_count > 0 ? ` · помилок: ${item.failed_count}` : ""}
                  </small>
                )}
                {item.error_code && <code>{item.error_code}</code>}
              </li>
            ))}
          </ol>
        )}
      </section>

      {visitorSessionId && (
        <section className="marketing-dashboard__visitor-detail" aria-labelledby="visitor-detail-title">
          <div className="marketing-dashboard__visitor-detail-header">
            <div>
              <h2 id="visitor-detail-title">Активність відвідувача</h2>
              <p>Псевдонімізована сесія з аналітичною згодою</p>
            </div>
            <button
              type="button"
              onClick={() => {
                visitorActivityRequest.current++;
                setVisitorSessionId(null);
                setVisitorActivity(null);
                setVisitorActivityError(false);
              }}
            >
              Закрити
            </button>
          </div>
          {visitorActivityLoading && <p role="status">Завантаження активності…</p>}
          {visitorActivityError && (
            <p className="marketing-dashboard__visitor-detail-error" role="alert">
              Активність недоступна: сесія могла завершитися, згоду відкликали або доступ відсутній.
            </p>
          )}
          {visitorActivity && (
            <>
              <dl className="marketing-dashboard__visitor-facts">
                <div><dt>Перший візит</dt><dd>{new Date(visitorActivity.session.firstSeenAt).toLocaleString("uk-UA")}</dd></div>
                <div><dt>Остання активність</dt><dd>{new Date(visitorActivity.session.lastActivityAt).toLocaleString("uk-UA")}</dd></div>
                <div><dt>Пристрій</dt><dd>{visitorActivity.session.deviceType ?? "Невідомо"}</dd></div>
                <div><dt>Приблизне місце</dt><dd>{visitorGeographyError ? "Не вдалося завантажити" : [visitorGeography?.city, visitorGeography?.country].filter(Boolean).join(", ") || "Невідомо"}</dd></div>
                <div><dt>Джерело</dt><dd>{visitorActivity.session.utmSource ?? visitorActivity.session.referrerHost ?? "Прямий перехід / невідомо"}</dd></div>
                <div><dt>Канал</dt><dd>{visitorActivity.session.utmMedium ?? "—"}</dd></div>
                <div><dt>Кампанія</dt><dd>{visitorActivity.session.utmCampaign ?? "—"}</dd></div>
                <div><dt>Подій</dt><dd>{formatNumber(visitorActivity.session.eventCount)}</dd></div>
              </dl>
              <ol className="marketing-dashboard__visitor-events">
                {visitorActivity.events.map((event, index) => (
                  <li key={`${event.createdAt}:${event.eventName}:${index}`}>
                    <time dateTime={event.createdAt}>{new Date(event.createdAt).toLocaleString("uk-UA")}</time>
                    <strong>{event.eventName}</strong>
                    <span>
                      {[event.pagePath, event.fromLocation, event.toLocation]
                        .filter(Boolean)
                        .join(" · ") || (event.resultCount !== null ? `Результатів: ${event.resultCount}` : "—")}
                    </span>
                  </li>
                ))}
              </ol>
              <p className="marketing-dashboard__note">
                IP-адреса, повний URL переходу та особистість відвідувача не зберігаються в аналітичних записах.
              </p>
            </>
          )}
        </section>
      )}

      <nav className="marketing-dashboard__tabs" aria-label="Розділи маркетингової аналітики">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            type="button"
            className={activeTab === id ? "is-active" : ""}
            aria-current={activeTab === id ? "page" : undefined}
            key={id}
            onClick={() => setActiveTab(id)}
          >
            <Icon size={16} /> {label}
          </button>
        ))}
      </nav>

      {loading && <p className="marketing-dashboard__state" role="status">Завантаження звіту…</p>}
      {!loading && loadError === "denied" && (
        <section className="marketing-dashboard__state is-error" role="alert">
          <ShieldCheck aria-hidden="true" />
          <div><strong>Немає доступу</strong><p>Для перегляду маркетингової аналітики потрібна роль marketing analyst, admin або super admin.</p></div>
        </section>
      )}
      {!loading && loadError === "failed" && (
        <section className="marketing-dashboard__state is-error" role="alert">
          <CircleAlert aria-hidden="true" />
          <div><strong>Не вдалося завантажити звіт</strong><p>Перевірте з’єднання та спробуйте оновити дані.</p></div>
        </section>
      )}
      {!loading && !loadError && renderActivePanel()}
    </main>
  );
}

function Metric({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <article className="marketing-dashboard__metric">
      <span>{label}</span>
      <strong>{value}</strong>
      {detail && <small>{detail}</small>}
    </article>
  );
}

function SourceTable({ rows }: { rows: SourceRow[] }) {
  return (
    <section className="marketing-dashboard__section">
      <h2>Джерела бронювань</h2>
      <div className="marketing-dashboard__table-wrap">
        <table className="marketing-dashboard__table">
          <thead><tr><th>Джерело</th><th>Канал</th><th>Кампанія</th><th>Сесії</th><th>Бронювання</th></tr></thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={`${row.source}:${row.medium}:${row.campaign ?? ""}:${index}`}>
                <td>{row.source}</td><td>{row.medium}</td><td>{row.campaign || "—"}</td>
                <td>{formatNumber(row.sessions)}</td><td>{formatNumber(row.bookings)}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={5}>Немає атрибуційних даних за вибраний період</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Integration({ label, status }: { label: string; status: string }) {
  return <article className="marketing-dashboard__integration"><Plug size={18} /><span>{label}</span><strong>{status}</strong></article>;
}
