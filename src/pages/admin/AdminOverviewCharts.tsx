import React from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Compass,
  MapPin,
  RefreshCw,
  Route,
  ShieldCheck,
  Users,
  XCircle,
  Zap,
} from "lucide-react";

export type AdminOverviewChartsProps = {
  stats: {
    bookings: number | null;
    pending: number | null;
    confirmed: number | null;
    cancelled: number | null;
    expired: number | null;
    refunded: number | null;
    passengers: number | null;
    cancellations: number | null;
    locations: number | null;
    routes: number | null;
    schedules: number | null;
    providerErrors: number | null;
  };
  bookingSummary: {
    total_count: number;
    attention_count: number;
    upcoming_count: number;
    completed_count: number;
    pending_count: number;
    confirmed_count: number;
    cancelled_count: number;
    cancellation_request_count: number;
  } | null;
  t: (key: string, options?: Record<string, unknown>) => string;
};

export const AdminOverviewCharts: React.FC<AdminOverviewChartsProps> = ({
  stats,
  bookingSummary,
  t,
}) => {
  const confirmed = stats.confirmed ?? bookingSummary?.confirmed_count ?? 0;
  const pending = stats.pending ?? bookingSummary?.pending_count ?? 0;
  const cancelled = stats.cancelled ?? bookingSummary?.cancelled_count ?? 0;
  const expired = stats.expired ?? 0;
  const refunded = stats.refunded ?? 0;
  const totalBookings = stats.bookings ?? (confirmed + pending + cancelled + expired + refunded);

  const routes = stats.routes ?? 0;
  const locations = stats.locations ?? 0;
  const schedules = stats.schedules ?? 0;
  const providerErrors = stats.providerErrors ?? 0;
  const passengers = stats.passengers ?? 0;
  const cancellationRequests = stats.cancellations ?? bookingSummary?.cancellation_request_count ?? 0;

  // Donut chart math
  const radius = 64;
  const circumference = 2 * Math.PI * radius; // ~402.12

  const statusItems = [
    { key: "confirmed", label: t("admin.stats.confirmed"), count: confirmed, color: "#10b981", glowClass: "glow-emerald" },
    { key: "pending", label: t("admin.stats.pending"), count: pending, color: "#f59e0b", glowClass: "glow-amber" },
    { key: "cancelled", label: t("admin.stats.cancelled"), count: cancelled, color: "#f43f5e", glowClass: "glow-rose" },
    { key: "expired", label: t("admin.stats.expired"), count: expired, color: "#64748b", glowClass: "glow-slate" },
    { key: "refunded", label: t("admin.stats.refunded"), count: refunded, color: "#a855f7", glowClass: "glow-purple" },
  ];

  const sumValues = statusItems.reduce((acc, item) => acc + item.count, 0);
  const effectiveTotal = sumValues > 0 ? sumValues : (totalBookings > 0 ? totalBookings : 0);

  let accumulatedPercent = 0;
  const slices = statusItems.map((item) => {
    const percent = effectiveTotal > 0 ? item.count / effectiveTotal : 0;
    const strokeDasharray = `${percent * circumference} ${circumference}`;
    const strokeDashoffset = -accumulatedPercent * circumference;
    accumulatedPercent += percent;
    return {
      ...item,
      percent: Math.round(percent * 100),
      strokeDasharray,
      strokeDashoffset,
    };
  });

  // Calculate infrastructure relative percentages for visually pleasing gauges
  const maxRoutesScale = Math.max(10000, routes * 1.15);
  const routePercent = Math.min(100, Math.round((routes / maxRoutesScale) * 100));
  const locationPercent = Math.min(100, Math.round((locations / 100) * 100));
  const schedulePercent = Math.min(100, Math.round((schedules / 50) * 100));

  return (
    <section className="admin-dashboard__charts-container" aria-label={t("admin.overviewAnalyticsTitle") || "Аналітика та операційний статус"}>
      <div className="admin-dashboard__charts-header">
        <div className="admin-dashboard__charts-header-left">
          <span className="admin-dashboard__charts-pulse-badge">
            <span className="admin-dashboard__charts-pulse-dot" />
            <Zap size={13} className="admin-dashboard__charts-pulse-icon" />
            {t("admin.overviewAnalyticsBadge") || "Real-time телеметрія"}
          </span>
          <h3 className="admin-dashboard__charts-title">
            {t("admin.overviewAnalyticsTitle") || "Операційний статус та аналітика"}
          </h3>
        </div>
        <div className="admin-dashboard__charts-header-stats">
          <span className="admin-dashboard__charts-tag">
            <ShieldCheck size={14} /> AL-TRANS API v1
          </span>
          <span className="admin-dashboard__charts-tag is-cyan">
            <Users size={14} /> {passengers} {t("admin.registeredPassengersLabel") || "пасажирів"}
          </span>
        </div>
      </div>

      <div className="admin-dashboard__charts-grid">
        {/* CHART CARD 1: Booking Status Donut */}
        <div className="admin-dashboard__chart-card admin-dashboard__chart-card--donut">
          <div className="admin-dashboard__chart-card-top">
            <div>
              <span className="admin-dashboard__chart-card-eyebrow">
                {t("admin.bookingDistributionTitle") || "Операційний стан бронювань"}
              </span>
              <h4 className="admin-dashboard__chart-card-heading">
                {totalBookings} {t("admin.stats.bookings")}
              </h4>
            </div>
            <div className="admin-dashboard__chart-card-icon is-emerald">
              <Activity size={18} />
            </div>
          </div>

          <div className="admin-dashboard__donut-wrap">
            <div className="admin-dashboard__donut-visual">
              <svg
                viewBox="0 0 160 160"
                className="admin-dashboard__donut-svg"
                role="img"
                aria-label={t("admin.bookingDistributionTitle") || "Статус бронювань"}
              >
                <defs>
                  <linearGradient id="neon-cyan-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#38bdf8" />
                    <stop offset="100%" stopColor="#0284c7" />
                  </linearGradient>
                  <linearGradient id="neon-standby-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.8" />
                    <stop offset="50%" stopColor="#818cf8" stopOpacity="0.4" />
                    <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0.1" />
                  </linearGradient>
                  <filter id="neon-glow-filter" x="-20%" y="-20%" width="140%" height="140%">
                    <feGaussianBlur stdDeviation="4" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>

                {/* Base track */}
                <circle
                  cx="80"
                  cy="80"
                  r={radius}
                  className="admin-dashboard__donut-track"
                />

                {effectiveTotal === 0 ? (
                  /* Standby pulsating radar ring when 0 bookings */
                  <circle
                    cx="80"
                    cy="80"
                    r={radius}
                    fill="none"
                    stroke="url(#neon-standby-gradient)"
                    strokeWidth="12"
                    strokeDasharray="90 312"
                    className="admin-dashboard__donut-standby-ring"
                    filter="url(#neon-glow-filter)"
                  />
                ) : (
                  /* Dynamic neon slices */
                  slices.map((slice) =>
                    slice.count > 0 ? (
                      <circle
                        key={slice.key}
                        cx="80"
                        cy="80"
                        r={radius}
                        fill="none"
                        stroke={slice.color}
                        strokeWidth="14"
                        strokeDasharray={slice.strokeDasharray}
                        strokeDashoffset={slice.strokeDashoffset}
                        strokeLinecap="round"
                        className={`admin-dashboard__donut-slice ${slice.glowClass}`}
                      />
                    ) : null,
                  )
                )}
              </svg>

              <div className="admin-dashboard__donut-center">
                <span className="admin-dashboard__donut-center-num">
                  {effectiveTotal > 0 ? effectiveTotal : "0"}
                </span>
                <span className="admin-dashboard__donut-center-label">
                  {effectiveTotal > 0
                    ? t("admin.bookingCategories.all") || "Всього"
                    : t("admin.bookingDistributionReady") || "Очікуємо"}
                </span>
              </div>
            </div>

            <div className="admin-dashboard__donut-legend">
              {slices.map((item) => (
                <div key={item.key} className="admin-dashboard__donut-legend-row">
                  <div className="admin-dashboard__donut-legend-info">
                    <span
                      className="admin-dashboard__donut-legend-dot"
                      style={{ backgroundColor: item.color, boxShadow: `0 0 8px ${item.color}` }}
                    />
                    <span className="admin-dashboard__donut-legend-name">{item.label}</span>
                  </div>
                  <div className="admin-dashboard__donut-legend-counts">
                    <strong className="admin-dashboard__donut-legend-count">{item.count}</strong>
                    <span className="admin-dashboard__donut-legend-percent">{item.percent}%</span>
                  </div>
                  <div className="admin-dashboard__donut-legend-bar-wrap">
                    <div
                      className="admin-dashboard__donut-legend-bar"
                      style={{
                        width: `${effectiveTotal > 0 ? item.percent : 0}%`,
                        backgroundColor: item.color,
                        boxShadow: `0 0 6px ${item.color}80`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* CHART CARD 2: Network & Infrastructure Telemetry */}
        <div className="admin-dashboard__chart-card admin-dashboard__chart-card--telemetry">
          <div className="admin-dashboard__chart-card-top">
            <div>
              <span className="admin-dashboard__chart-card-eyebrow">
                {t("admin.networkTelemetryTitle") || "Екосистема та інфраструктура AL-TRANS"}
              </span>
              <h4 className="admin-dashboard__chart-card-heading">
                {routes.toLocaleString()} {t("admin.stats.routes")}
              </h4>
            </div>
            <div className={`admin-dashboard__chart-card-icon ${providerErrors > 0 ? "is-rose" : "is-cyan"}`}>
              {providerErrors > 0 ? <AlertTriangle size={18} /> : <Compass size={18} />}
            </div>
          </div>

          <div className="admin-dashboard__telemetry-bars">
            {/* Route network meter */}
            <div className="admin-dashboard__telemetry-item">
              <div className="admin-dashboard__telemetry-label-row">
                <span className="admin-dashboard__telemetry-name">
                  <Route size={15} className="admin-dashboard__telemetry-icon is-cyan" />
                  {t("admin.activeRoutesLabel") || "Маршрутна мережа"}
                </span>
                <span className="admin-dashboard__telemetry-val">
                  <strong>{routes.toLocaleString()}</strong> / {maxRoutesScale.toLocaleString()}
                </span>
              </div>
              <div className="admin-dashboard__telemetry-track">
                <div
                  className="admin-dashboard__telemetry-fill is-cyan"
                  style={{ width: `${routePercent}%` }}
                />
              </div>
            </div>

            {/* Cities / Locations meter */}
            <div className="admin-dashboard__telemetry-item">
              <div className="admin-dashboard__telemetry-label-row">
                <span className="admin-dashboard__telemetry-name">
                  <MapPin size={15} className="admin-dashboard__telemetry-icon is-blue" />
                  {t("admin.citiesCoveredLabel") || "Міста та вузли"}
                </span>
                <span className="admin-dashboard__telemetry-val">
                  <strong>{locations}</strong> {t("admin.stats.locations")}
                </span>
              </div>
              <div className="admin-dashboard__telemetry-track">
                <div
                  className="admin-dashboard__telemetry-fill is-blue"
                  style={{ width: `${locationPercent}%` }}
                />
              </div>
            </div>

            {/* Schedules meter */}
            <div className="admin-dashboard__telemetry-item">
              <div className="admin-dashboard__telemetry-label-row">
                <span className="admin-dashboard__telemetry-name">
                  <RefreshCw size={15} className="admin-dashboard__telemetry-icon is-purple" />
                  {t("admin.weeklySchedulesLabel") || "Діючі графіки руху"}
                </span>
                <span className="admin-dashboard__telemetry-val">
                  <strong>{schedules}</strong> {t("admin.stats.schedules")}
                </span>
              </div>
              <div className="admin-dashboard__telemetry-track">
                <div
                  className="admin-dashboard__telemetry-fill is-purple"
                  style={{ width: `${schedulePercent}%` }}
                />
              </div>
            </div>

            {/* Gateway status */}
            <div className="admin-dashboard__telemetry-status-box">
              <div className="admin-dashboard__telemetry-status-left">
                <span className={`admin-dashboard__status-beacon ${providerErrors > 0 ? "is-error" : "is-active"}`} />
                <div>
                  <span className="admin-dashboard__status-caption">
                    {t("admin.providerGatewayLabel") || "Стан синхронізації AL-TRANS"}
                  </span>
                  <p className="admin-dashboard__status-message">
                    {providerErrors > 0
                      ? (t("admin.providerGatewayAttention", { count: providerErrors }) || `Потребує уваги: ${providerErrors} помилок`)
                      : (t("admin.providerGatewayOk") || "Шлюз працює в штатному режимі")}
                  </p>
                </div>
              </div>
              <div className="admin-dashboard__telemetry-status-badge">
                {cancellationRequests > 0 ? (
                  <span className="admin-dashboard__badge is-amber">
                    <Clock3 size={13} /> {cancellationRequests} {t("admin.cancellationQueueLabel") || "на розгляд"}
                  </span>
                ) : (
                  <span className="admin-dashboard__badge is-green">
                    <CheckCircle2 size={13} /> Стабільно
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
