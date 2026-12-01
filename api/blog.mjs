import { renderArticle, renderList, renderRss, renderSitemap } from "../src/features/blog/public-render.mjs";
import { createSupabaseBlogRepository } from "../server/supabase-blog-repository.mjs";

const locales = new Set(["uk", "en", "it"]);

function isPublic(article) {
  return article && article.status === "published" && article.postDeleted === false;
}

function unavailable(res) {
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("Retry-After", "3600");
  return res.status(503).send("Blog content is temporarily unavailable.");
}

function notFound(res) {
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  return res.status(404).send("Not found");
}

export function createBlogHandler(repository) {
  return async function handler(req, res) {
    const { kind, locale, slug } = req.query;
    res.setHeader("Cache-Control", "no-store");

    if (kind === "root") {
      res.writeHead(308, { Location: "/blog/uk" });
      return res.end();
    }

    if ((kind === "list" || kind === "article" || kind === "featured") && !locales.has(locale)) return notFound(res);
    if (!["list", "article", "featured", "sitemap", "rss"].includes(kind)) return notFound(res);
    if (!repository) return unavailable(res);

    try {
      if (kind === "article") {
        if (typeof slug !== "string") return notFound(res);
        const result = await repository.findByPath(locale, slug);
        if (!result || !isPublic(result.article) || result.article.locale !== locale) return notFound(res);
        if (result.kind === "redirect") {
          const target = result.article.slug;
          if (typeof target !== "string" || !/^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(target) || target === slug) {
            throw new Error("Invalid redirect target");
          }
          res.writeHead(308, { Location: `/blog/${locale}/${encodeURIComponent(target)}` });
          return res.end();
        }
        if (result.kind !== "article" || result.article.slug !== slug || typeof result.article.postId !== "string") {
          return notFound(res);
        }
        const translations = await repository.listTranslations(result.article.postId);
        if (!Array.isArray(translations)) throw new Error("Invalid translations");
        const alternatives = [result.article, ...translations.filter((item) =>
          isPublic(item) && item.postId === result.article.postId && item.locale !== locale)];
        if (new Set(alternatives.map((item) => item.locale)).size !== alternatives.length) {
          throw new Error("Duplicate published translation");
        }
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        return res.status(200).send(renderArticle(result.article, alternatives));
      }

      if (kind === "featured") {
        const articles = await repository.listFeaturedPublications(locale);
        if (!Array.isArray(articles)) throw new Error("Invalid featured publications");
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        return res.status(200).send(JSON.stringify({
          articles: articles
            .filter((article) => isPublic(article) && article.locale === locale)
            .slice(0, 3),
        }));
      }

      const publications = await repository.listPublications();
      if (!Array.isArray(publications)) throw new Error("Invalid publications");
      const articles = publications.filter(isPublic);
      if (kind === "sitemap") {
        res.setHeader("Content-Type", "application/xml; charset=utf-8");
        return res.status(200).send(renderSitemap(articles));
      }
      if (kind === "rss") {
        res.setHeader("Content-Type", "application/rss+xml; charset=utf-8");
        return res.status(200).send(renderRss(articles));
      }
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.status(200).send(renderList(locale, articles.filter((item) => item.locale === locale)));
    } catch (error) {
      console.error("Blog content request failed", { kind, errorType: error instanceof Error ? error.name : "unknown" });
      return unavailable(res);
    }
  };
}

let serverRepository = null;
try {
  serverRepository = createSupabaseBlogRepository();
} catch (error) {
  console.error("Blog server repository unavailable", {
    errorType: error instanceof Error ? error.name : "unknown",
  });
}

export default createBlogHandler(serverRepository);
