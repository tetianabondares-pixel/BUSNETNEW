import { loadEnv } from "vite";

function routeForUrl(url) {
  const query = Object.fromEntries(url.searchParams.entries());
  if (url.pathname === "/api/blog") return { handler: "blog", query };
  if (url.pathname === "/api/blog-feedback") return { handler: "feedback", query };
  if (url.pathname === "/api/blog-share") return { handler: "share", query };
  if (url.pathname === "/api/blog-media") return { handler: "media", query };

  const segments = url.pathname.split("/").filter(Boolean);
  if (segments[0] === "blog") {
    if (segments.length === 1) return { handler: "blog", query: { kind: "root" } };
    if (segments.length === 2) {
      return { handler: "blog", query: { kind: "list", locale: segments[1] } };
    }
    if (segments.length === 3) {
      let slug = segments[2];
      try { slug = decodeURIComponent(slug); } catch { /* Let the API return a 404 for malformed paths. */ }
      return { handler: "blog", query: { kind: "article", locale: segments[1], slug } };
    }
    return { handler: "blog", query: { kind: "unknown" } };
  }
  if (segments[0] === "blog-media") {
    return { handler: "media", query: { publicId: segments[1], contentHash: segments[2] } };
  }
  return null;
}

export function createLocalBlogApiMiddleware(blogHandler, mediaHandler, feedbackHandler, shareHandler) {
  return (req, res, next) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const route = routeForUrl(url);
    if (!route) return next();

    req.query = route.query;
    res.status = (status) => {
      res.statusCode = status;
      return res;
    };
    res.send = (body) => {
      res.end(body);
      return res;
    };
    const handler = route.handler === "media"
      ? mediaHandler
      : route.handler === "feedback" ? feedbackHandler
        : route.handler === "share" ? shareHandler : blogHandler;
    if (!handler) return next();
    return Promise.resolve(handler(req, res)).catch(next);
  };
}

export function localBlogApiPlugin() {
  return {
    name: "busnet-local-blog-api",
    configureServer(server) {
      const env = loadEnv(server.config.mode, process.cwd(), ["SUPABASE_", "VITE_SUPABASE_"]);
      const url = env.VITE_SUPABASE_URL || env.SUPABASE_URL;
      const key = env.VITE_SUPABASE_PUBLISHABLE_KEY
        || env.VITE_SUPABASE_ANON_KEY
        || env.SUPABASE_PUBLISHABLE_KEY
        || env.SUPABASE_ANON_KEY;

      let handlerPromise;
      if (url && key) {
        process.env.SUPABASE_URL = url;
        process.env.SUPABASE_PUBLISHABLE_KEY = key;
        handlerPromise = Promise.all([
          import("../api/blog.mjs"),
          import("../api/blog-feedback.mjs"),
          import("../api/blog-media.mjs"),
          import("../api/blog-share.mjs"),
        ]).then(([blog, feedback, media, share]) => ({
          blog: blog.default,
          feedback: feedback.default,
          media: media.default,
          share: share.default,
        }));
      }
      const apiMiddleware = handlerPromise
        ? createLocalBlogApiMiddleware(
          (req, res) => handlerPromise.then(({ blog }) => blog(req, res)),
          (req, res) => handlerPromise.then(({ media }) => media(req, res)),
          (req, res) => handlerPromise.then(({ feedback }) => feedback(req, res)),
          (req, res) => handlerPromise.then(({ share }) => share(req, res)),
        )
        : null;

      server.middlewares.use((req, res, next) => {
        if (!routeForUrl(new URL(req.url ?? "/", "http://localhost"))) return next();
        if (!apiMiddleware) {
          res.statusCode = 503;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          res.end(JSON.stringify({ error: "Blog Supabase credentials are not configured for local development." }));
          return;
        }
        return apiMiddleware(req, res, next);
      });
    },
  };
}
