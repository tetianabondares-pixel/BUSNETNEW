import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useTheme } from "@/theme";
import { Header } from "@/components/layout/Header";
import { SearchWidget } from "@/components/SearchWidget";
import {
  PopularDestinations,
  type PopularDestination,
} from "@/components/PopularDestinations";
import { HowItWorks } from "@/components/HowItWorks";
import { ComfortSection } from "@/components/ComfortSection";
import { FAQSection } from "@/components/FAQSection";
import { HomeBlogSection } from "@/features/blog/HomeBlogSection";

export function HomePage() {
  const { t, i18n } = useTranslation();
  const { pathname } = useLocation();
  const { resolved, tokens } = useTheme();
  const isDark = resolved === "dark";
  const locale = pathname === "/en" ? "en" : pathname === "/it" ? "it" : "uk";
  const [selectedRoute, setSelectedRoute] =
    useState<PopularDestination | null>(null);

  useEffect(() => {
    if (i18n.language !== locale) void i18n.changeLanguage(locale);
    document.documentElement.lang = locale;
    window.busnetMarketing?.refresh();
    document.title = `${i18n.t("app.name", { lng: locale })} ${i18n.t("app.nameSuffix", { lng: locale })} — ${i18n.t("app.heroTitle1", { lng: locale })}`;

    const canonicalPath = locale === "uk" ? "/" : `/${locale}`;
    const canonical = `https://www.busnetua.it${canonicalPath}`;
    const description = i18n.t("app.metaDescription", { lng: locale });
    const setMeta = (selector: string, value: string) => {
      const element = document.head.querySelector<HTMLMetaElement>(selector);
      element?.setAttribute("content", value);
    };
    const canonicalLink = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    canonicalLink?.setAttribute("href", canonical);
    setMeta('meta[name="description"]', description);
    setMeta('meta[property="og:title"]', document.title);
    setMeta('meta[property="og:description"]', description);
    setMeta('meta[property="og:url"]', canonical);

    const alternates = [
      ["uk", "https://www.busnetua.it/"],
      ["en", "https://www.busnetua.it/en"],
      ["it", "https://www.busnetua.it/it"],
      ["x-default", "https://www.busnetua.it/"],
    ];
    for (const [language, href] of alternates) {
      const link = document.head.querySelector<HTMLLinkElement>(`link[rel="alternate"][hreflang="${language}"]`);
      link?.setAttribute("href", href);
    }
  }, [i18n, locale]);

  return (
    <div
      className="home-hero"
      style={{
        minHeight: "100dvh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        padding: 0,
        backgroundColor: tokens.colorBg,
        color: tokens.colorText,
        transition: "background-color 300ms ease, color 300ms ease",
      }}
    >
      <section
        className="home-hero__stage"
        data-theme={resolved}
        aria-labelledby="home-hero-title"
      >
        <div
          className="home-hero__glow"
          aria-hidden="true"
          style={{
            backgroundImage: isDark
              ? `linear-gradient(180deg, rgba(5, 9, 18, 0.12) 0%, rgba(5, 9, 18, 0.06) 58%, ${tokens.colorBg} 100%), url("${tokens.bgImage}")`
              : `linear-gradient(180deg, rgba(244, 247, 251, 0.14) 0%, rgba(244, 247, 251, 0.04) 58%, ${tokens.colorBg} 100%), url("${tokens.bgImage}")`,
          }}
        />

        <Header />

        <div className="home-hero__content">
          <h1 id="home-hero-title">{t("app.heroTitle1")}</h1>
          <p>{t("app.heroSubtitle")}</p>
          <SearchWidget selectedRoute={selectedRoute} />
        </div>
      </section>

      <PopularDestinations
        isDark={isDark}
        onSelectDestination={(destination) =>
          setSelectedRoute({ ...destination })
        }
      />
      <HowItWorks isDark={isDark} />
      <ComfortSection isDark={isDark} />
      <HomeBlogSection />
      <FAQSection />
    </div>
  );
}
