import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  BarChart3,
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

export function MarketingAnalyticsPage() {
  const [activeTab, setActiveTab] = useState<MarketingTab>("overview");
  const [report, setReport] = useState<MarketingReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<"denied" | "failed" | null>(null);
  const period = useMemo(getDefaultPeriod, []);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const { data, error } = await supabase.rpc("marketing_dashboard_report", {
      p_from: period.from,
      p_to: period.to,
    });
    if (error || !isReport(data)) {
      if (error) console.error("Marketing report could not be loaded", error.code);
      setReport(null);
      setLoadError(error?.code === "42501" ? "denied" : "failed");
      setLoading(false);
      return;
    }
    setReport(data);
    setLoading(false);
  }, [period.from, period.to]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const config = window.BUSNET_MARKETING_CONFIG || {};
  const metrics = report?.metrics;
  const bookingConversion = metrics && metrics.visitors > 0
    ? `${((metrics.attributedBookings / metrics.visitors) * 100).toFixed(1)}%`
    : "—";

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
            <p className="marketing-dashboard__note">
              Країни та типи пристроїв не збираються в цій версії, щоб не збільшувати обсяг персональних даних.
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
        return <SourceTable rows={report.sources.filter((row) => row.medium === "social" || ["facebook", "telegram", "whatsapp"].includes(row.source))} />;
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
          <p>Показники BUSNET · {formatDate(period.from)} — {formatDate(period.to)}</p>
        </div>
        <button type="button" className="marketing-dashboard__refresh" onClick={() => void loadReport()} disabled={loading}>
          <RefreshCw size={16} className={loading ? "is-spinning" : ""} /> Оновити
        </button>
      </header>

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
