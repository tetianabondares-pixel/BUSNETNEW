import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ShieldCheck, User, Moon, Sun } from "lucide-react";
import { useTheme } from "@/theme";
import { BusnetLogo } from "@/components/BusnetLogo";
import { supabase } from "@/lib/supabase";

export function Header() {
  const { t, i18n } = useTranslation();
  const { mode, resolved, setMode, tokens } = useTheme();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const isDark = resolved === "dark";
  const isPassengerAuthPage = pathname === "/auth" || pathname === "/login" || pathname === "/register";
  const isLandingPage = ["/", "/en", "/it"].includes(pathname);

  const languages = ["ua", "en", "it"] as const;
  const currentLang = (i18n.language || "uk").toLowerCase().replace("uk", "ua");
  const blogLocale = i18n.language?.toLowerCase().startsWith("en")
    ? "en"
    : i18n.language?.toLowerCase().startsWith("it")
      ? "it"
      : "uk";

  const setLanguage = (lang: string) => {
    const target = lang === "ua" ? "uk" : lang;
    void i18n.changeLanguage(target);
    if (isLandingPage) {
      navigate(target === "uk" ? "/" : `/${target}`);
    } else {
      const legalPage = pathname.match(/^\/(?:en\/|it\/)?(privacy|cookies)$/);
      if (legalPage) {
        navigate(target === "uk" ? `/${legalPage[1]}` : `/${target}/${legalPage[1]}`);
      }
    }
  };

  useEffect(() => {
    let active = true;
    const syncSession = async (userId: string | null) => {
      if (!active) return;
      setIsSignedIn(Boolean(userId));
      if (!userId) {
        setIsAdmin(false);
        return;
      }
      const { data: profile } = await supabase
        .from("admin_profiles")
        .select("active")
        .eq("user_id", userId)
        .maybeSingle();
      if (active) setIsAdmin(Boolean(profile?.active));
    };
    supabase.auth.getSession().then(({ data }) => {
      void syncSession(data.session?.user.id ?? null);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      void syncSession(session?.user.id ?? null);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent) {
        if (event.key === "Escape") setMenuOpen(false);
      } else if (!menuRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menuOpen]);

  useEffect(() => setMenuOpen(false), [pathname]);

  const handleAccountNavigation = () => {
    if (!isSignedIn) {
      navigate("/auth");
      return;
    }
    if (isAdmin) {
      setMenuOpen((open) => !open);
      return;
    }
    navigate("/account");
  };

  const toggleTheme = () => {
    setMode(isDark ? "light" : "dark");
  };

  const navItems = [
    { label: t("nav.routes"), href: isLandingPage ? "#routes" : "/#routes" },
    { label: t("nav.blog"), href: `/blog/${blogLocale}` },
    { label: t("nav.partners"), href: "mailto:support@busnet.ua?subject=BUSNET%20partnership" },
    { label: t("nav.faq"), href: isLandingPage ? "#faq" : "/#faq" },
  ];

  return (
    <header
      className={
        isPassengerAuthPage
          ? "app-header--passenger-auth"
          : isLandingPage
            ? "app-header--landing"
            : "app-header--standard"
      }
      style={{
        position: "relative",
        zIndex: 20,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "calc(0.75rem + env(safe-area-inset-top)) 2.25rem 0.75rem",
        background: "transparent",
        color: tokens.colorText,
      }}
    >
      {/* Brand Logo */}
      <Link
        to="/"
        onClick={(event) => {
          if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
            window.scrollTo({ top: 0, behavior: "smooth" });
          }
        }}
        style={{ textDecoration: "none", color: "inherit" }}
      >
        <BusnetLogo showImage={!isLandingPage} />
      </Link>

      {/* Center Navigation */}
      <nav
        style={{
          display: "flex",
          gap: "1.75rem",
          alignItems: "center",
        }}
        aria-label="Main Navigation"
      >
        {navItems.map((item) => (
          <a
            key={item.label}
            href={item.href}
            style={{
              fontSize: "0.82rem",
              fontWeight: 500,
              color: isDark ? "#8B9AAF" : "#475467",
              textDecoration: "none",
              transition: "color 180ms ease",
              cursor: "pointer",
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = isDark ? "#38BDF8" : "#087DFF")}
            onMouseLeave={(e) => (e.currentTarget.style.color = isDark ? "#8B9AAF" : "#475467")}
          >
            {item.label}
          </a>
        ))}
      </nav>

      {/* Right Controls: Languages, Theme Switcher, Login Button */}
      <div style={{ display: "flex", alignItems: "center", gap: "1.5rem" }}>
        {/* Language Switcher */}
        <div
          aria-label={t("header.languageSelector")}
          role="group"
          style={{ display: "flex", alignItems: "center", gap: "0.85rem" }}
        >
          {languages.map((lang) => {
            const isActive = currentLang === lang;
            return (
              <button
                aria-pressed={isActive}
                key={lang}
                onClick={() => setLanguage(lang)}
                style={{
                  position: "relative",
                  padding: "0.25rem 0.1rem 0.35rem",
                  fontSize: "0.78rem",
                  fontWeight: isActive ? 600 : 400,
                  color: isActive ? (isDark ? "#FFFFFF" : "#101828") : (isDark ? "#B7C5D8" : "#68788C"),
                  cursor: "pointer",
                  transition: "color 150ms ease",
                  textTransform: "uppercase",
                }}
              >
                {lang}
                {isActive && (
                  <span
                    style={{
                      position: "absolute",
                      bottom: 0,
                      left: 0,
                      right: 0,
                      height: "2px",
                      borderRadius: "1px",
                      background: isDark ? "#38BDF8" : "#087DFF",
                      boxShadow: isDark ? "0 0 8px rgba(56, 189, 248, 0.6)" : "none",
                    }}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Theme Mode Toggle (Night 🌙 / Day ☀️) */}
        <button
          onClick={toggleTheme}
          title={t(isDark ? "header.switchToLightTheme" : "header.switchToDarkTheme")}
          aria-label={t(isDark ? "header.switchToLightTheme" : "header.switchToDarkTheme")}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: "34px",
            height: "34px",
            borderRadius: "8px",
            background: isDark ? "rgba(255, 255, 255, 0.05)" : "rgba(16, 24, 40, 0.05)",
            border: `1px solid ${tokens.colorBorderSubtle}`,
            color: isDark ? "#38BDF8" : "#087DFF",
            cursor: "pointer",
            transition: "all 180ms ease",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = isDark ? "rgba(56, 189, 248, 0.15)" : "rgba(8, 125, 255, 0.1)";
            e.currentTarget.style.borderColor = isDark ? "rgba(56, 189, 248, 0.3)" : "rgba(8, 125, 255, 0.25)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = isDark ? "rgba(255, 255, 255, 0.05)" : "rgba(16, 24, 40, 0.05)";
            e.currentTarget.style.borderColor = tokens.colorBorderSubtle;
          }}
        >
          {isDark ? <Sun size={15} /> : <Moon size={15} />}
        </button>

        {isPassengerAuthPage ? (
          <Link
            to="/"
            className="app-header__landing-link"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.45rem",
              padding: "0.45rem 0.75rem",
              borderRadius: "10px",
              fontSize: "0.78rem",
              fontWeight: 500,
              textDecoration: "none",
              whiteSpace: "nowrap",
              color: isDark ? "#F4F7FB" : "#344054",
              background: isDark ? "rgba(255, 255, 255, 0.04)" : "rgba(255, 255, 255, 0.75)",
              border: `1px solid ${isDark ? "rgba(56, 189, 248, 0.35)" : "rgba(8, 125, 255, 0.22)"}`,
              backdropFilter: "blur(8px)",
              boxShadow: isDark ? "0 0 12px rgba(8, 125, 255, 0.12)" : "0 2px 6px rgba(16, 24, 40, 0.04)",
            }}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span>{t("nav.backToLanding")}</span>
          </Link>
        ) : (
          <div ref={menuRef} style={{ position: "relative" }}>
          <button
            type="button"
            aria-haspopup={isAdmin ? "menu" : undefined}
            aria-expanded={isAdmin ? menuOpen : undefined}
            onClick={handleAccountNavigation}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.5rem",
              padding: "0.45rem 1rem",
              borderRadius: "10px",
              fontSize: "0.78rem",
              fontWeight: 500,
              textDecoration: "none",
              color: isDark ? "#F4F7FB" : "#344054",
              background: isDark ? "rgba(255, 255, 255, 0.04)" : "rgba(255, 255, 255, 0.75)",
              border: `1px solid ${isDark ? "rgba(56, 189, 248, 0.35)" : "rgba(8, 125, 255, 0.22)"}`,
              backdropFilter: "blur(8px)",
              boxShadow: isDark ? "0 0 12px rgba(8, 125, 255, 0.12)" : "0 2px 6px rgba(16, 24, 40, 0.04)",
              transition: "all 200ms ease",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = isDark ? "#38BDF8" : "#087DFF";
              e.currentTarget.style.boxShadow = isDark
                ? "0 0 16px rgba(56, 189, 248, 0.25)"
                : "0 3px 10px rgba(8, 125, 255, 0.15)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = isDark ? "rgba(56, 189, 248, 0.35)" : "rgba(8, 125, 255, 0.22)";
              e.currentTarget.style.boxShadow = isDark ? "0 0 12px rgba(8, 125, 255, 0.12)" : "0 2px 6px rgba(16, 24, 40, 0.04)";
            }}
          >
            <User size={14} color={isDark ? "#38BDF8" : "#087DFF"} />
            <span>{isSignedIn ? t("nav.account") : t("nav.passengerLogin")}</span>
          </button>
          {isAdmin && menuOpen && (
            <div
              role="menu"
              style={{
                position: "absolute",
                top: "calc(100% + 8px)",
                right: 0,
                minWidth: "220px",
                padding: "0.35rem",
                borderRadius: "12px",
                zIndex: 50,
                background: isDark ? "#0B1C31" : "#FFFFFF",
                border: `1px solid ${isDark ? "rgba(56, 189, 248, 0.35)" : "rgba(8, 125, 255, 0.22)"}`,
                boxShadow: "0 12px 28px rgba(16, 24, 40, 0.22)",
              }}
            >
              {[
                { to: "/admin", label: t("nav.adminPanel"), Icon: ShieldCheck },
                { to: "/account", label: t("nav.passengerAccount"), Icon: User },
              ].map(({ to, label, Icon }) => (
                <Link
                  key={to}
                  role="menuitem"
                  to={to}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.55rem",
                    padding: "0.6rem 0.75rem",
                    borderRadius: "8px",
                    fontSize: "0.82rem",
                    fontWeight: 500,
                    textDecoration: "none",
                    color: isDark ? "#F4F7FB" : "#344054",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = isDark ? "rgba(56, 189, 248, 0.14)" : "rgba(8, 125, 255, 0.08)")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                >
                  <Icon size={15} color={isDark ? "#38BDF8" : "#087DFF"} />
                  <span>{label}</span>
                </Link>
              ))}
            </div>
          )}
          </div>
        )}
      </div>
    </header>
  );
}
