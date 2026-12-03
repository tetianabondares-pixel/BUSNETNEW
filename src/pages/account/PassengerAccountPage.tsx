import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import {
  Check,
  ChevronDown,
  LifeBuoy,
  LogOut,
  Printer,
  Search,
  Ticket,
  User,
  Users,
  X,
  Plane,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/theme";
import {
  bookingFilters,
  countdownParts,
  effectiveStatus,
  isPast,
  matchesFilter,
  pickNextTrip,
  type BookingFilter,
} from "./accountLogic";
import { printBookingConfirmation } from "./printConfirmation";
import { PassengersSection } from "./PassengersSection";
import { SecuritySection } from "./SecuritySection";
import { SupportSection } from "./SupportSection";
import "./PassengerAccountPage.css";

type Booking = {
  id: string;
  booking_number: string;
  trip_id: string;
  status: string;
  currency: string;
  total_amount: number | string;
  expires_at: string | null;
  created_at: string;
  confirmed_at: string | null;
};

type Trip = {
  id: string;
  route_id: string;
  departure_at: string;
  arrival_at: string | null;
};

type Route = {
  id: string;
  from_location_id: string;
  to_location_id: string;
};

type Location = {
  id: string;
  name_uk: string;
  name_en: string | null;
  name_it: string | null;
};

type CancellationRequest = {
  booking_id: string;
  status: "new" | "in_progress" | "resolved";
  created_at: string;
};

type AccountBooking = Booking & {
  departureAt: string | null;
  arrivalAt: string | null;
  fromName: string;
  toName: string;
  cancellationRequest: CancellationRequest | null;
  passengerNames: string[];
};

type AccountTab = "trips" | "bookings" | "passengers" | "profile" | "support";

const accountTabs: Array<{ id: AccountTab; icon: typeof Plane; labelKey: string }> = [
  { id: "trips", icon: Plane, labelKey: "account.trips.title" },
  { id: "bookings", icon: Ticket, labelKey: "account.bookings.title" },
  { id: "passengers", icon: Users, labelKey: "account.passengers.title" },
  { id: "profile", icon: User, labelKey: "account.profile.title" },
  { id: "support", icon: LifeBuoy, labelKey: "account.support.title" },
];

type ProfileForm = {
  fullName: string;
  email: string;
  phone: string;
  locale: "uk" | "en" | "it";
};

const emptyProfile: ProfileForm = {
  fullName: "",
  email: "",
  phone: "",
  locale: "uk",
};

function languageOf(language: string): ProfileForm["locale"] {
  return language.startsWith("en") ? "en" : language.startsWith("it") ? "it" : "uk";
}

function isProfileLocale(value: unknown): value is ProfileForm["locale"] {
  return value === "uk" || value === "en" || value === "it";
}

const profileLanguages: Array<{ value: ProfileForm["locale"]; labelKey: string }> = [
  { value: "uk", labelKey: "account.profile.languages.uk" },
  { value: "en", labelKey: "account.profile.languages.en" },
  { value: "it", labelKey: "account.profile.languages.it" },
];

export function PassengerAccountPage() {
  const { t, i18n } = useTranslation();
  const { tokens } = useTheme();
  const navigate = useNavigate();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const [now, setNow] = useState(() => Date.now());
  const [activeTab, setActiveTab] = useState<AccountTab>("trips");
  const [bookingFilter, setBookingFilter] = useState<BookingFilter>("all");
  const [supportBookingId, setSupportBookingId] = useState("");
  const [bookings, setBookings] = useState<AccountBooking[]>([]);
  const [profile, setProfile] = useState<ProfileForm>(emptyProfile);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState("");
  const [profileError, setProfileError] = useState("");
  const [actionError, setActionError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [cancellationBooking, setCancellationBooking] = useState<AccountBooking | null>(null);
  const [cancellationReason, setCancellationReason] = useState("");
  const [cancellationError, setCancellationError] = useState("");
  const [sendingCancellation, setSendingCancellation] = useState(false);
  const [languageMenuOpen, setLanguageMenuOpen] = useState(false);
  const cancellationReasonRef = useRef<HTMLTextAreaElement>(null);
  const languageMenuRef = useRef<HTMLDivElement>(null);
  const languageTriggerRef = useRef<HTMLButtonElement>(null);
  const languageOptionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    const refreshNow = () => setNow(Date.now());
    const intervalId = window.setInterval(refreshNow, 30_000);
    window.addEventListener("focus", refreshNow);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", refreshNow);
    };
  }, []);

  const loadAccount = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      const user = userData.user;
      if (!user) throw new Error("AUTH_REQUIRED");

      try {
        const stored = JSON.parse(localStorage.getItem("busnet_pending_claim") ?? "null");
        if (stored?.bookingId && stored?.claimToken) {
          const { data: claimed, error: claimError } = await supabase.rpc(
            "claim_guest_booking",
            {
              p_booking_id: stored.bookingId,
              p_claim_token: stored.claimToken,
            },
          );
          if (!claimError && claimed === true) {
            localStorage.removeItem("busnet_pending_claim");
          }
        }
      } catch {
        // Guest claim data is optional and may be absent or invalid.
      }

      const metadataLocale = isProfileLocale(user.user_metadata?.preferred_locale)
        ? user.user_metadata.preferred_locale
        : isProfileLocale(user.user_metadata?.preferred_language)
          ? user.user_metadata.preferred_language
          : languageOf(i18n.language);

      const { data: profileData, error: profileError } = await supabase
        .from("profiles")
        .select("full_name,email,preferred_locale,phone")
        .eq("id", user.id)
        .maybeSingle();
      if (profileError) throw profileError;

      const preferredLocale = profileData?.preferred_locale;
      const accountProfile: ProfileForm = {
        fullName: profileData?.full_name ?? "",
        email: user.email ?? profileData?.email ?? "",
        phone: String(profileData?.phone || user.user_metadata?.phone || ""),
        locale: isProfileLocale(preferredLocale)
          ? preferredLocale
          : metadataLocale,
      };
      setProfile(accountProfile);
      if (i18n.resolvedLanguage !== accountProfile.locale) {
        await i18n.changeLanguage(accountProfile.locale);
      }

      if (profileData && user.email && profileData.email !== user.email) {
        const { error } = await supabase
          .from("profiles")
          .update({ email: user.email })
          .eq("id", user.id);
        if (error) throw error;
      }

      const { data: bookingRows, error: bookingsError } = await supabase
        .from("bookings")
        .select("id,booking_number,trip_id,status,currency,total_amount,expires_at,created_at,confirmed_at")
        .eq("passenger_id", user.id)
        .order("created_at", { ascending: false });
      if (bookingsError) throw bookingsError;
      const bookingList = (bookingRows ?? []) as Booking[];
      if (bookingList.length === 0) {
        setBookings([]);
        return;
      }

      const tripIds = [...new Set(bookingList.map((booking) => booking.trip_id))];
      const { data: tripRows, error: tripsError } = await supabase
        .from("trips")
        .select("id,route_id,departure_at,arrival_at")
        .in("id", tripIds);
      if (tripsError) throw tripsError;
      const tripList = (tripRows ?? []) as Trip[];
      const routeIds = [...new Set(tripList.map((trip) => trip.route_id))];
      const { data: routeRows, error: routesError } = routeIds.length
        ? await supabase
          .from("routes")
          .select("id,from_location_id,to_location_id")
          .in("id", routeIds)
        : { data: [], error: null };
      if (routesError) throw routesError;
      const routeList = (routeRows ?? []) as Route[];
      const locationIds = [...new Set(routeList.flatMap((route) => [
        route.from_location_id,
        route.to_location_id,
      ]))];
      const { data: locationRows, error: locationsError } = locationIds.length
        ? await supabase
          .from("locations")
          .select("id,name_uk,name_en,name_it")
          .in("id", locationIds)
        : { data: [], error: null };
      if (locationsError) throw locationsError;
      const locationList = (locationRows ?? []) as Location[];

      const bookingIds = bookingList.map((booking) => booking.id);
      const { data: cancellationRows, error: cancellationsError } = await supabase
        .from("booking_cancellation_requests")
        .select("booking_id,status,created_at")
        .in("booking_id", bookingIds)
        .in("status", ["new", "in_progress"]);
      if (cancellationsError) throw cancellationsError;

      const { data: passengerRows, error: passengersError } = await supabase
        .from("booking_passengers")
        .select("booking_id,full_name")
        .in("booking_id", bookingIds);
      if (passengersError) throw passengersError;
      const passengerNamesByBooking = new Map<string, string[]>();
      for (const row of (passengerRows ?? []) as Array<{ booking_id: string; full_name: string }>) {
        passengerNamesByBooking.set(row.booking_id, [
          ...(passengerNamesByBooking.get(row.booking_id) ?? []),
          row.full_name,
        ]);
      }

      const nameOf = (id: string) => {
        const item = locationList.find((location) => location.id === id);
        if (!item) return "";
        return accountProfile.locale === "en"
          ? item.name_en ?? item.name_uk
          : accountProfile.locale === "it"
            ? item.name_it ?? item.name_en ?? item.name_uk
            : item.name_uk;
      };
      const tripById = new Map(tripList.map((trip) => [trip.id, trip]));
      const routeById = new Map(routeList.map((route) => [route.id, route]));
      const cancellationByBooking = new Map(
        ((cancellationRows ?? []) as CancellationRequest[]).map((request) => [
          request.booking_id,
          request,
        ]),
      );

      setBookings(bookingList.map((booking) => {
        const trip = tripById.get(booking.trip_id);
        const route = trip ? routeById.get(trip.route_id) : undefined;
        return {
          ...booking,
          departureAt: trip?.departure_at ?? null,
          arrivalAt: trip?.arrival_at ?? null,
          fromName: route ? nameOf(route.from_location_id) : "",
          toName: route ? nameOf(route.to_location_id) : "",
          cancellationRequest: cancellationByBooking.get(booking.id) ?? null,
          passengerNames: passengerNamesByBooking.get(booking.id) ?? [],
        };
      }));
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [i18n]);

  useEffect(() => {
    void loadAccount();
  }, [loadAccount]);

  useEffect(() => {
    if (!cancellationBooking) return;
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setCancellationBooking(null);
    };
    document.addEventListener("keydown", closeOnEscape);
    window.requestAnimationFrame(() => cancellationReasonRef.current?.focus());
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [cancellationBooking]);

  useEffect(() => {
    if (!languageMenuOpen) return;
    const selectedIndex = profileLanguages.findIndex(({ value }) => value === profile.locale);
    languageOptionRefs.current[selectedIndex]?.focus();
  }, [languageMenuOpen, profile.locale]);

  useEffect(() => {
    if (!languageMenuOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!languageMenuRef.current?.contains(event.target as Node)) {
        setLanguageMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick);
  }, [languageMenuOpen]);

  const { upcomingBookings, pastBookings } = useMemo(() => {
    const upcoming: AccountBooking[] = [];
    const past: AccountBooking[] = [];
    for (const booking of bookings) {
      if (matchesFilter(booking, "upcoming", now)) upcoming.push(booking);
      else past.push(booking);
    }
    return { upcomingBookings: upcoming, pastBookings: past };
  }, [bookings, now]);

  const nextTrip = useMemo(() => pickNextTrip(bookings, now), [bookings, now]);
  const filteredBookings = useMemo(
    () => bookings.filter((booking) => matchesFilter(booking, bookingFilter, now)),
    [bookings, bookingFilter, now],
  );
  const supportOptions = useMemo(
    () => bookings.map((booking) => ({ id: booking.id, bookingNumber: booking.booking_number })),
    [bookings],
  );

  const openSupport = (bookingId: string) => {
    setSupportBookingId(bookingId);
    setActiveTab("support");
  };

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSavingProfile(true);
    setProfileError("");
    setProfileMessage("");
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) throw new Error("AUTH_REQUIRED");

      const currentEmail = userData.user.email ?? "";
      const emailChanged = profile.email.trim().toLowerCase() !== currentEmail.toLowerCase();
      if (emailChanged) {
        const { error } = await supabase.auth.updateUser({ email: profile.email.trim() });
        if (error) throw error;
      }

      const { error } = await supabase
        .from("profiles")
        .update({
          full_name: profile.fullName.trim(),
          email: currentEmail,
          phone: profile.phone.trim() || null,
          preferred_locale: profile.locale,
        })
        .eq("id", userData.user.id);
      if (error) throw error;

      await i18n.changeLanguage(profile.locale);
      setProfileMessage(emailChanged
        ? t("account.profile.emailConfirmation")
        : t("account.profile.saved"));
    } catch {
      setProfileError(t("account.profile.saveError"));
    } finally {
      setSavingProfile(false);
    }
  };

  const submitCancellation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!cancellationBooking) return;
    setSendingCancellation(true);
    setCancellationError("");
    try {
      const { data, error } = await supabase.rpc("request_booking_cancellation", {
        p_booking_id: cancellationBooking.id,
        p_reason: cancellationReason.trim(),
      });
      if (error || !data?.length) throw error ?? new Error("REQUEST_FAILED");
      setCancellationBooking(null);
      setCancellationReason("");
      await loadAccount();
    } catch {
      setCancellationError(t("account.cancellation.error"));
    } finally {
      setSendingCancellation(false);
    }
  };

  const signOut = async () => {
    setSigningOut(true);
    const { error } = await supabase.auth.signOut();
    if (error) {
      setSigningOut(false);
      setActionError(t("account.signOutError"));
      return;
    }
    navigate("/login", { replace: true });
  };

  const selectLanguage = (nextLocale: ProfileForm["locale"]) => {
    setProfile((current) => ({ ...current, locale: nextLocale }));
    setLanguageMenuOpen(false);
    setProfileError("");
    setProfileMessage("");
    void i18n.changeLanguage(nextLocale).catch(() => {
      setProfileError(t("account.profile.languageChangeError"));
    });
    window.requestAnimationFrame(() => languageTriggerRef.current?.focus());
  };

  const handleLanguageMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const currentIndex = languageOptionRefs.current.indexOf(
      event.target as HTMLButtonElement,
    );
    if (event.key === "Escape") {
      event.preventDefault();
      setLanguageMenuOpen(false);
      languageTriggerRef.current?.focus();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      const nextIndex = (currentIndex + direction + profileLanguages.length) % profileLanguages.length;
      languageOptionRefs.current[nextIndex]?.focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const nextIndex = event.key === "Home" ? 0 : profileLanguages.length - 1;
      languageOptionRefs.current[nextIndex]?.focus();
    }
  };

  const dateTime = (value: string | null) => value
    ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value))
    : t("account.trips.notAvailable");

  const statusLabel = (status: string) => {
    const key = ["pending", "confirmed", "cancelled", "expired", "refunded"].includes(status)
      ? status
      : "unknown";
    return t(`account.trips.status.${key}`);
  };

  const printConfirmation = (booking: AccountBooking) => {
    const status = effectiveStatus(booking, now);
    const opened = printBookingConfirmation(
      {
        bookingNumber: booking.booking_number,
        route: `${booking.fromName || "—"} → ${booking.toName || "—"}`,
        departure: dateTime(booking.departureAt),
        arrival: booking.arrivalAt ? dateTime(booking.arrivalAt) : null,
        passengerNames: booking.passengerNames,
        total: `${Number(booking.total_amount).toLocaleString(locale)} ${booking.currency}`,
        status: statusLabel(status),
        created: dateTime(booking.created_at),
      },
      {
        title: t("account.confirmation.title"),
        bookingNumber: t("account.trips.bookingNumber"),
        route: t("account.trips.route"),
        departure: t("account.trips.departure"),
        arrival: t("account.trips.arrival"),
        passengers: t("account.trips.passengers"),
        total: t("account.trips.total"),
        status: t("account.trips.statusLabel"),
        created: t("account.bookings.created"),
        payment: t("account.trips.payAtBoarding"),
        note: t("account.confirmation.note"),
        print: t("account.confirmation.print"),
      },
      locale,
    );
    if (!opened) setActionError(t("account.confirmation.popupBlocked"));
  };

  const renderBooking = (booking: AccountBooking, options: { detailed?: boolean } = {}) => {
    const displayStatus = effectiveStatus(booking, now);
    const expiredPending = displayStatus === "expired" && booking.status === "pending";
    const canRequestCancellation = (booking.status === "confirmed" ||
      (booking.status === "pending" && !expiredPending)) &&
      !booking.cancellationRequest &&
      !isPast(booking, now);
    const showActions = displayStatus === "pending" || displayStatus === "confirmed";
    return (
      <article className="passenger-account__booking" key={booking.id}>
        <div className="passenger-account__booking-top">
          <div>
            <p className="passenger-account__booking-number">
              {t("account.trips.bookingNumber")}: <strong>{booking.booking_number}</strong>
            </p>
            <h3>
              {booking.fromName || "—"} <span aria-hidden="true">→</span> {booking.toName || "—"}
            </h3>
          </div>
          <span className={`passenger-account__status passenger-account__status--${displayStatus}`}>
            {statusLabel(displayStatus)}
          </span>
        </div>

        <dl className="passenger-account__trip-details">
          <div>
            <dt>{t("account.trips.departure")}</dt>
            <dd>{dateTime(booking.departureAt)}</dd>
          </div>
          {booking.arrivalAt && (
            <div>
              <dt>{t("account.trips.arrival")}</dt>
              <dd>{dateTime(booking.arrivalAt)}</dd>
            </div>
          )}
          {booking.passengerNames.length > 0 && (
            <div>
              <dt>{t("account.trips.passengers")}</dt>
              <dd>{booking.passengerNames.length}</dd>
            </div>
          )}
          <div>
            <dt>{t("account.trips.total")}</dt>
            <dd>{Number(booking.total_amount).toLocaleString(locale)} {booking.currency}</dd>
          </div>
          {options.detailed && (
            <div>
              <dt>{t("account.bookings.created")}</dt>
              <dd>{dateTime(booking.created_at)}</dd>
            </div>
          )}
        </dl>

        {options.detailed && booking.passengerNames.length > 0 && (
          <p className="passenger-account__muted">{booking.passengerNames.join(", ")}</p>
        )}
        {options.detailed && showActions && (
          <p className="passenger-account__muted">{t("account.trips.payAtBoarding")}</p>
        )}
        {booking.status === "pending" && !expiredPending && (
          <p className="passenger-account__pending-note">{t("account.trips.pendingNote")}</p>
        )}
        {booking.cancellationRequest && (
          <p className="passenger-account__request-note">
            {t(`account.cancellation.status.${booking.cancellationRequest.status}`)}
          </p>
        )}
        <div className="passenger-account__actions">
          {showActions && (
            <button className="passenger-account__text-button" onClick={() => printConfirmation(booking)} type="button">
              <Printer aria-hidden="true" size={15} />
              {t("account.confirmation.open")}
            </button>
          )}
          <button className="passenger-account__text-button" onClick={() => openSupport(booking.id)} type="button">
            <LifeBuoy aria-hidden="true" size={15} />
            {t("account.support.contact")}
          </button>
          {canRequestCancellation && (
            <button
              className="passenger-account__text-button"
              onClick={() => {
                setCancellationBooking(booking);
                setCancellationError("");
              }}
              type="button"
            >
              {t("account.cancellation.open")}
            </button>
          )}
        </div>
      </article>
    );
  };

  const renderNextTrip = (booking: AccountBooking) => {
    const parts = booking.departureAt ? countdownParts(booking.departureAt, now) : null;
    return (
      <section className="passenger-account__next" aria-labelledby="next-trip-title">
        <p className="passenger-account__eyebrow" id="next-trip-title">{t("account.trips.nextTrip")}</p>
        <h2>
          {booking.fromName || "—"} <span aria-hidden="true">→</span> {booking.toName || "—"}
        </h2>
        <p className="passenger-account__muted">{dateTime(booking.departureAt)}</p>
        {parts && (
          <div className="passenger-account__countdown" role="timer" aria-label={t("account.trips.timeLeft")}>
            {([
              [parts.days, "days"],
              [parts.hours, "hours"],
              [parts.minutes, "minutes"],
            ] as const).map(([value, unit]) => (
              <div key={unit}>
                <strong>{value}</strong>
                <span>{t(`account.trips.units.${unit}`)}</span>
              </div>
            ))}
          </div>
        )}
        {renderBooking(booking)}
      </section>
    );
  };

  return (
    <section className="passenger-account" style={{ color: tokens.colorText }}>
      <div className="passenger-account__container">
        <header className="passenger-account__header">
          <div>
            <p className="passenger-account__eyebrow">{t("account.eyebrow")}</p>
            <h1>{t("account.title")}</h1>
          </div>
          <button
            className="passenger-account__signout"
            disabled={signingOut}
            onClick={() => void signOut()}
            type="button"
          >
            <LogOut size={17} />
            {t(signingOut ? "account.signingOut" : "account.signOut")}
          </button>
        </header>
        {actionError && <p className="passenger-account__form-error" role="alert">{actionError}</p>}

        <div className="passenger-account__layout">
        <nav className="passenger-account__tabs" role="tablist" aria-label={t("account.tabsLabel")}>
          {accountTabs.map(({ id, icon: Icon, labelKey }) => (
            <button
              aria-controls={`account-panel-${id}`}
              aria-selected={activeTab === id}
              className={activeTab === id ? "is-active" : ""}
              id={`account-tab-${id}`}
              key={id}
              onClick={() => setActiveTab(id)}
              onKeyDown={(event) => {
                const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"];
                if (!keys.includes(event.key)) return;
                event.preventDefault();
                const index = accountTabs.findIndex((tab) => tab.id === id);
                const last = accountTabs.length - 1;
                const next =
                  event.key === "Home" ? 0
                  : event.key === "End" ? last
                  : event.key === "ArrowRight" || event.key === "ArrowDown" ? (index + 1) % accountTabs.length
                  : (index - 1 + accountTabs.length) % accountTabs.length;
                setActiveTab(accountTabs[next].id);
                document.getElementById(`account-tab-${accountTabs[next].id}`)?.focus();
              }}
              role="tab"
              tabIndex={activeTab === id ? 0 : -1}
              type="button"
            >
              <Icon aria-hidden="true" size={17} />
              <span>{t(labelKey)}</span>
            </button>
          ))}
        </nav>

        <div className="passenger-account__content">
        <div
          aria-labelledby="account-tab-trips"
          className="passenger-account__panel"
          hidden={activeTab !== "trips"}
          id="account-panel-trips"
          role="tabpanel"
          tabIndex={0}
        >
            {loading && <p className="passenger-account__message">{t("account.loading")}</p>}
            {!loading && loadError && (
              <div className="passenger-account__message passenger-account__message--error" role="alert">
                <p>{t("account.loadError")}</p>
                <button className="passenger-account__text-button" onClick={() => void loadAccount()} type="button">
                  {t("account.retry")}
                </button>
              </div>
            )}
            {!loading && !loadError && bookings.length === 0 && (
              <div className="passenger-account__empty passenger-account__empty--hero">
                <h2>{t("account.trips.emptyTitle")}</h2>
                <p>{t("account.trips.emptyDescription")}</p>
                <Link className="passenger-account__primary-button passenger-account__cta" to="/">
                  <Search aria-hidden="true" size={17} />
                  {t("account.trips.findTrip")}
                </Link>
                <ul className="passenger-account__perks">
                  <li>{t("account.trips.perkNoPrepay")}</li>
                  <li>{t("account.trips.perkNoFee")}</li>
                  <li>{t("account.trips.perkPayAtBoarding")}</li>
                </ul>
              </div>
            )}
            {!loading && !loadError && bookings.length > 0 && (
              <div className="passenger-account__booking-groups">
                {nextTrip && renderNextTrip(nextTrip)}
                <section aria-labelledby="upcoming-trips-title">
                  <h2 id="upcoming-trips-title">{t("account.trips.upcoming")}</h2>
                  {upcomingBookings.filter((booking) => booking !== nextTrip).length
                    ? upcomingBookings.filter((booking) => booking !== nextTrip).map((booking) => renderBooking(booking))
                    : <p className="passenger-account__muted">{t("account.trips.noUpcoming")}</p>}
                </section>
                <section aria-labelledby="past-trips-title">
                  <h2 id="past-trips-title">{t("account.trips.past")}</h2>
                  {pastBookings.length
                    ? pastBookings.map((booking) => renderBooking(booking))
                    : <p className="passenger-account__muted">{t("account.trips.noPast")}</p>}
                </section>
              </div>
            )}
        </div>
        <div
          aria-labelledby="account-tab-bookings"
          className="passenger-account__panel"
          hidden={activeTab !== "bookings"}
          id="account-panel-bookings"
          role="tabpanel"
          tabIndex={0}
        >
          <div className="passenger-account__filters" role="group" aria-label={t("account.bookings.filters")}>
            {bookingFilters.map((filter) => (
              <button
                aria-pressed={bookingFilter === filter}
                className={bookingFilter === filter ? "is-active" : ""}
                key={filter}
                onClick={() => setBookingFilter(filter)}
                type="button"
              >
                {t(`account.bookings.filter.${filter}`)}
              </button>
            ))}
          </div>
          {!loading && filteredBookings.length === 0 && (
            <p className="passenger-account__muted">{t("account.bookings.empty")}</p>
          )}
          {filteredBookings.map((booking) => renderBooking(booking, { detailed: true }))}
        </div>
        <div
          aria-labelledby="account-tab-passengers"
          className="passenger-account__panel"
          hidden={activeTab !== "passengers"}
          id="account-panel-passengers"
          role="tabpanel"
          tabIndex={0}
        >
          <PassengersSection />
        </div>
        <div
          aria-labelledby="account-tab-support"
          className="passenger-account__panel"
          hidden={activeTab !== "support"}
          id="account-panel-support"
          role="tabpanel"
          tabIndex={0}
        >
          <SupportSection bookings={supportOptions} initialBookingId={supportBookingId} />
        </div>
        <div
          aria-labelledby="account-tab-profile"
          className="passenger-account__panel"
          hidden={activeTab !== "profile"}
          id="account-panel-profile"
          role="tabpanel"
          tabIndex={0}
        >
            <form className="passenger-account__profile-form" onSubmit={saveProfile}>
              <label>
                {t("account.profile.fullName")}
                <input
                  autoComplete="name"
                  maxLength={120}
                  onChange={(event) => setProfile((current) => ({ ...current, fullName: event.target.value }))}
                  required
                  value={profile.fullName}
                />
              </label>
              <label>
                {t("account.profile.email")}
                <input
                  autoComplete="email"
                  onChange={(event) => setProfile((current) => ({ ...current, email: event.target.value }))}
                  required
                  type="email"
                  value={profile.email}
                />
              </label>
              <label>
                {t("account.profile.phone")}
                <input
                  autoComplete="tel"
                  maxLength={32}
                  onChange={(event) => setProfile((current) => ({ ...current, phone: event.target.value }))}
                  type="tel"
                  value={profile.phone}
                />
              </label>
              <div className="passenger-account__language-field">
                <span className="passenger-account__field-label" id="account-language-label">
                  {t("account.profile.language")}
                </span>
                <div className="passenger-account__language-control" ref={languageMenuRef}>
                  <button
                    aria-controls="account-language-options"
                    aria-expanded={languageMenuOpen}
                    aria-haspopup="listbox"
                    aria-labelledby="account-language-label account-language-value"
                    className="passenger-account__language-trigger"
                    id="account-language-trigger"
                    onClick={() => setLanguageMenuOpen((isOpen) => !isOpen)}
                    onKeyDown={(event) => {
                      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                        event.preventDefault();
                        setLanguageMenuOpen(true);
                      }
                    }}
                    ref={languageTriggerRef}
                    type="button"
                  >
                    <span id="account-language-value">
                      {t(`account.profile.languages.${profile.locale}`)}
                    </span>
                    <ChevronDown aria-hidden="true" size={18} />
                  </button>
                  <div
                    aria-labelledby="account-language-label"
                    className="passenger-account__language-options"
                    hidden={!languageMenuOpen}
                    id="account-language-options"
                    onBlur={(event) => {
                      const nextTarget = event.relatedTarget;
                      if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) {
                        setLanguageMenuOpen(false);
                      }
                    }}
                    onKeyDown={handleLanguageMenuKeyDown}
                    role="listbox"
                  >
                    {profileLanguages.map(({ value, labelKey }, index) => (
                      <button
                        aria-selected={profile.locale === value}
                        className="passenger-account__language-option"
                        key={value}
                        onClick={() => selectLanguage(value)}
                        ref={(element) => { languageOptionRefs.current[index] = element; }}
                        role="option"
                        type="button"
                      >
                        <span>{t(labelKey)}</span>
                        {profile.locale === value && <Check aria-hidden="true" size={16} />}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              {profileError && <p className="passenger-account__form-error" role="alert">{profileError}</p>}
              {profileMessage && <p className="passenger-account__form-success" role="status">{profileMessage}</p>}
              <button className="passenger-account__primary-button" disabled={savingProfile} type="submit">
                {t(savingProfile ? "account.profile.saving" : "account.profile.save")}
              </button>
            </form>
            <SecuritySection />
        </div>
        </div>
        </div>
      </div>

      {cancellationBooking && (
        <div className="passenger-account__modal-backdrop" onMouseDown={() => setCancellationBooking(null)}>
          <section
            aria-labelledby="cancel-request-title"
            aria-modal="true"
            className="passenger-account__modal"
            onMouseDown={(event) => event.stopPropagation()}
            role="dialog"
          >
            <button
              aria-label={t("account.cancellation.close")}
              className="passenger-account__modal-close"
              onClick={() => setCancellationBooking(null)}
              type="button"
            >
              <X size={20} />
            </button>
            <h2 id="cancel-request-title">{t("account.cancellation.title")}</h2>
            <p>{t("account.cancellation.explanation")}</p>
            <p className="passenger-account__modal-booking">
              {t("account.trips.bookingNumber")}: <strong>{cancellationBooking.booking_number}</strong>
            </p>
            <form onSubmit={submitCancellation}>
              <label>
                {t("account.cancellation.reason")}
                <textarea
                  maxLength={1000}
                  onChange={(event) => setCancellationReason(event.target.value)}
                  ref={cancellationReasonRef}
                  rows={3}
                  value={cancellationReason}
                />
              </label>
              {cancellationError && <p className="passenger-account__form-error" role="alert">{cancellationError}</p>}
              <div className="passenger-account__modal-actions">
                <button
                  className="passenger-account__secondary-button"
                  onClick={() => setCancellationBooking(null)}
                  type="button"
                >
                  {t("account.cancellation.keep")}
                </button>
                <button className="passenger-account__primary-button" disabled={sendingCancellation} type="submit">
                  {t(sendingCancellation ? "account.cancellation.sending" : "account.cancellation.submit")}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
