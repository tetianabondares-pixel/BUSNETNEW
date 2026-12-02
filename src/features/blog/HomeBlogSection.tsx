import { useEffect, useState } from "react";
import { ArrowRight, BookOpenText } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useTheme } from "@/theme";
import "./home-blog-section.css";

type BlogLocale = "uk" | "en" | "it";

type FeaturedArticle = {
  locale: BlogLocale;
  slug: string;
  title: string;
  excerpt: string;
  publishedAt: string;
  cover: { url: string; alt: string } | null;
};

function isFeaturedArticle(value: unknown, locale: BlogLocale): value is FeaturedArticle {
  if (!value || typeof value !== "object") return false;
  const article = value as Record<string, unknown>;
  const cover = article.cover;
  const validCover = cover === null || (
    typeof cover === "object"
    && typeof (cover as Record<string, unknown>).url === "string"
    && typeof (cover as Record<string, unknown>).alt === "string"
    && Boolean(((cover as Record<string, unknown>).alt as string).trim())
  );
  return article.locale === locale
    && article.status === "published"
    && article.postDeleted === false
    && typeof article.slug === "string"
    && /^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(article.slug)
    && typeof article.title === "string"
    && Boolean(article.title.trim())
    && typeof article.excerpt === "string"
    && Boolean(article.excerpt.trim())
    && typeof article.publishedAt === "string"
    && !Number.isNaN(Date.parse(article.publishedAt))
    && validCover;
}

export function HomeBlogSection() {
  const { t, i18n } = useTranslation();
  const { resolved } = useTheme();
  const locale: BlogLocale = i18n.language?.toLowerCase().startsWith("en")
    ? "en"
    : i18n.language?.toLowerCase().startsWith("it")
      ? "it"
      : "uk";
  const [articles, setArticles] = useState<FeaturedArticle[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    const controller = new AbortController();
    setArticles([]);
    setState("loading");

    fetch(`/api/blog?kind=featured&locale=${locale}`, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Featured blog request failed: ${response.status}`);
        const payload: unknown = await response.json();
        if (!payload || typeof payload !== "object" || !Array.isArray((payload as { articles?: unknown }).articles)) {
          throw new Error("Invalid featured blog response");
        }
        return (payload as { articles: unknown[] }).articles
          .filter((article): article is FeaturedArticle => isFeaturedArticle(article, locale))
          .slice(0, 3);
      })
      .then((nextArticles) => {
        if (controller.signal.aborted) return;
        setArticles(nextArticles);
        setState("ready");
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.error("Could not load featured blog articles", error);
        setState("error");
      });

    return () => controller.abort();
  }, [locale]);

  const displayLocale = locale === "uk" ? "uk-UA" : locale === "it" ? "it-IT" : "en-GB";
  const blogHref = `/blog/${locale}`;

  return (
    <section
      aria-labelledby="home-blog-title"
      className="home-blog"
      data-theme={resolved}
      id="blog"
    >
      <div className="home-blog__content">
        <div className="home-blog__header">
          <div className="home-blog__heading">
            <p className="home-blog__eyebrow">{t("homeBlog.eyebrow")}</p>
            <h2 className="home-blog__title" id="home-blog-title">{t("homeBlog.title")}</h2>
            <p className="home-blog__subtitle">{t("homeBlog.subtitle")}</p>
          </div>
          <a className="home-blog__button" href={blogHref}>
            {t("homeBlog.readBlog")}
            <ArrowRight aria-hidden="true" size={18} />
          </a>
        </div>

        {state === "loading" && (
          <p className="home-blog__message" role="status">{t("homeBlog.loading")}</p>
        )}
        {state === "error" && (
          <p className="home-blog__message" role="status">{t("homeBlog.error")}</p>
        )}
        {state === "ready" && articles.length === 0 && (
          <p className="home-blog__message" role="status">{t("homeBlog.empty")}</p>
        )}
        {state === "ready" && articles.length > 0 && (
          <div className="home-blog__grid">
            {articles.map((article) => (
              <article className="home-blog__card" key={`${article.locale}:${article.slug}`}>
                <a
                  aria-label={`${t("homeBlog.readArticle")}: ${article.title}`}
                  className="home-blog__card-link"
                  href={`/blog/${article.locale}/${encodeURIComponent(article.slug)}`}
                >
                  <div className="home-blog__cover">
                    <BookOpenText aria-hidden="true" className="home-blog__cover-placeholder" size={30} />
                    {article.cover && (
                      <img
                        alt={article.cover.alt}
                        decoding="async"
                        fetchPriority="low"
                        loading="eager"
                        onError={(event) => {
                          event.currentTarget.hidden = true;
                        }}
                        src={article.cover.url}
                      />
                    )}
                  </div>
                  <div className="home-blog__card-body">
                    <time dateTime={article.publishedAt}>
                      {new Intl.DateTimeFormat(displayLocale, {
                        dateStyle: "medium",
                        timeZone: "UTC",
                      }).format(new Date(article.publishedAt))}
                    </time>
                    <h3>{article.title}</h3>
                    <p>{article.excerpt}</p>
                    <span className="home-blog__card-action">
                      {t("homeBlog.readArticle")}
                      <ArrowRight aria-hidden="true" size={16} />
                    </span>
                  </div>
                </a>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
