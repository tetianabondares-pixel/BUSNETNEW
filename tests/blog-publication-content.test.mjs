import assert from "node:assert/strict";
import test from "node:test";
import { materializePublicationContent, publicationMediaUrl } from "../src/features/blog/publication-content.mjs";
import { renderArticle, renderList } from "../src/features/blog/public-render.mjs";

const mediaId = "00000000-0000-4000-8000-000000000001";
const publicId = "00000000-0000-4000-8000-000000000002";
const contentHash = "a".repeat(64);
const media = new Map([[mediaId, { publicId, contentHash, privatePath: "must-not-leak" }]]);

test("published blocks use whitelisted data and verified public media URLs", () => {
  const result = materializePublicationContent([
    { type: "heading", level: 2, runs: [{ text: "Title", bold: true, internal: "secret" }] },
    { type: "paragraph", runs: [{ text: "Trip", href: "/routes" }] },
    { type: "image", mediaId, alt: "Bus", caption: "Road", url: "https://unsafe.example/image" },
  ], media);
  assert.deepEqual(result, [
    { type: "heading", level: 2, runs: [{ text: "Title", bold: true }] },
    { type: "paragraph", runs: [{ text: "Trip", href: "https://www.busnetua.it/routes" }] },
    { type: "image", url: `https://www.busnetua.it/blog-media/${publicId}/${contentHash}`, alt: "Bus", caption: "Road" },
  ]);
  assert.doesNotMatch(JSON.stringify(result), /secret|must-not-leak|unsafe\.example|mediaId/);
  const html = renderArticle({
    locale: "uk", slug: "trip", title: "Trip", excerpt: "Travel",
    publishedAt: "2026-11-30T12:00:00Z", updatedAt: "2026-11-30T12:00:00Z", content: result,
  }, []);
  assert.match(html, new RegExp(`/blog-media/${publicId}/${contentHash}`));
  assert.match(html, /<h1>Trip<\/h1>/);
  assert.doesNotMatch(html, /must-not-leak|unsafe\.example/);
});

test("publication refuses invalid headings, unsafe links, and unverified images", () => {
  const examples = [
    [{ type: "heading", level: 1, runs: [] }],
    [{ type: "paragraph", runs: [{ text: "x", href: "javascript:alert(1)" }] }],
    [{ type: "paragraph", runs: [{ text: "x", href: "" }] }],
    [{ type: "image", mediaId, alt: "", caption: "" }],
    [{ type: "image", mediaId, alt: "Bus", caption: "" }],
  ];
  for (const [index, blocks] of examples.entries()) {
    assert.throws(() => materializePublicationContent(blocks, index === 4 ? new Map() : media));
  }
  assert.throws(() => publicationMediaUrl(mediaId, new Map([[mediaId, { publicId, contentHash: "../private" }]])));
});

test("a malformed published block does not hide the rest of the article", () => {
  const html = renderArticle({
    locale: "en", slug: "trip", title: "Trip", excerpt: "Travel",
    publishedAt: "2026-11-30T12:00:00Z", updatedAt: "2026-11-30T12:00:00Z",
    content: [
      { type: "paragraph", runs: [{ text: "Before" }] },
      { type: "paragraph", runs: [{ text: "Bad link", href: "https://example.com:invalid" }] },
      { type: "paragraph", runs: [{ text: "After" }] },
    ],
  }, []);
  assert.match(html, /<p>Before<\/p>/);
  assert.match(html, /Part of this article is temporarily unavailable/);
  assert.match(html, /<p>After<\/p>/);
});

test("the public SQL unavailable marker leaves surrounding content visible", () => {
  const html = renderArticle({
    locale: "en", slug: "trip", title: "Trip", excerpt: "Travel",
    publishedAt: "2026-11-30T12:00:00Z", updatedAt: "2026-11-30T12:00:00Z",
    content: [
      { type: "paragraph", runs: [{ text: "Before" }] },
      { type: "unavailable" },
      { type: "paragraph", runs: [{ text: "After" }] },
    ],
  }, []);
  assert.match(html, /<p>Before<\/p>/);
  assert.match(html, /Part of this article is temporarily unavailable/);
  assert.match(html, /<p>After<\/p>/);
});

test("public article sharing links carry its canonical URL and social metadata", () => {
  const articleUrl = "https://www.busnetua.it/blog/uk/trip";
  const articleTitle = "Trip & Road";
  const excerpt = "Plan a trip through Europe";
  const html = renderArticle({
    locale: "uk",
    slug: "trip",
    title: articleTitle,
    excerpt,
    ogTitle: "Trip for everyone",
    ogDescription: "A guide to choosing your next trip",
    ogImage: `https://www.busnetua.it/blog-media/${publicId}/${contentHash}`,
    cover: {
      url: `https://www.busnetua.it/blog-media/${publicId}/${contentHash}`,
      alt: "Bus on the road",
    },
    publishedAt: "2026-11-30T12:00:00Z",
    updatedAt: "2026-11-30T13:00:00Z",
    content: [],
  }, [{ locale: "en", slug: "trip-en" }]);
  const shareUrl = (platform) => {
    const match = html.match(new RegExp(`<a data-share-platform="${platform}" href="([^"]+)"`));
    assert.ok(match, `${platform} share link exists`);
    return new URL(match[1].replace(/&amp;/g, "&"));
  };

  assert.match(html, /<meta property="og:type" content="article">/);
  assert.match(html, /<meta property="og:title" content="Trip for everyone">/);
  assert.match(html, /<meta property="og:description" content="A guide to choosing your next trip">/);
  assert.match(html, new RegExp(`<meta property="og:image" content="https://www\\.busnetua\\.it/blog-media/${publicId}/${contentHash}">`));
  assert.match(html, /<meta property="og:image:alt" content="Trip &amp; Road">/);
  assert.match(html, new RegExp(`<meta property="og:url" content="${articleUrl}">`));
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
  assert.match(html, new RegExp(`<meta name="twitter:image" content="https://www\\.busnetua\\.it/blog-media/${publicId}/${contentHash}">`));
  assert.match(html, /<meta name="twitter:title" content="Trip for everyone">/);
  assert.match(html, /<meta name="twitter:description" content="A guide to choosing your next trip">/);
  assert.match(html, /<meta property="article:published_time"/);
  assert.match(html, /<script src="\/blog-share\.js" defer><\/script>/);
  assert.match(html, /<script src="\/blog-feedback\.js" defer><\/script>/);
  assert.match(html, /1 хв читання/);
  assert.equal([...html.matchAll(/data-blog-share/g)].length, 2);
  assert.match(html, /data-feedback-locale="uk" data-feedback-slug="trip"/);
  assert.match(html, /Чи була стаття корисною\?/);
  assert.match(html, /Інформація застаріла/);
  assert.match(html, /maxlength="1000"/);

  const taggedUrl = (channel) => `${articleUrl}?utm_source=${channel}&utm_medium=social&utm_campaign=blog_share`;
  assert.equal(shareUrl("facebook").searchParams.get("u"), taggedUrl("facebook"));
  assert.equal(shareUrl("telegram").searchParams.get("url"), taggedUrl("telegram"));
  assert.equal(shareUrl("telegram").searchParams.get("text"), `Рекомендую прочитати цю статтю: ${articleTitle}`);
  assert.equal(shareUrl("whatsapp").searchParams.get("text"), `Цікава стаття від BUSNET: ${articleTitle}\n${taggedUrl("whatsapp")}`);
  const nativeShare = html.match(/data-share-url="([^"]+)" data-share-tracked-url="([^"]+)"/);
  assert.ok(nativeShare);
  assert.equal(nativeShare[1], articleUrl);
  assert.equal(nativeShare[2].replace(/&amp;/g, "&"), taggedUrl("native"));
  assert.match(html, /data-share-locale="uk" data-share-slug="trip"/);
  assert.match(html, /data-share-copy/);
});

test("Telegram and WhatsApp share messages use the article locale", () => {
  const expected = {
    en: ["I recommend reading this article: Travel", "Interesting article from BUSNET: Travel"],
    it: ["Ti consiglio di leggere questo articolo: Travel", "Un articolo interessante da BUSNET: Travel"],
  };
  for (const [locale, messages] of Object.entries(expected)) {
    const html = renderArticle({
      locale, slug: "travel", title: "Travel", excerpt: "Travel tips",
      publishedAt: "2026-11-30T12:00:00Z", updatedAt: "2026-11-30T12:00:00Z", content: [],
    }, []);
    const encoded = (platform) => {
      const match = html.match(new RegExp(`<a data-share-platform="${platform}" href="([^"]+)"`));
      assert.ok(match);
      return new URL(match[1].replace(/&amp;/g, "&"));
    };
    assert.equal(encoded("telegram").searchParams.get("text"), messages[0]);
    const whatsappText = encoded("whatsapp").searchParams.get("text");
    assert.match(whatsappText, new RegExp(`^${messages[1]}\\nhttps://www\\.busnetua\\.it/`));
    assert.match(whatsappText, /utm_source=whatsapp&utm_medium=social&utm_campaign=blog_share$/);
  }
});

test("public blog pages keep the light site background regardless of OS theme", () => {
  const articleHtml = renderArticle({
    locale: "uk", slug: "trip", title: "Trip", excerpt: "Travel",
    publishedAt: "2026-11-30T12:00:00Z", updatedAt: "2026-11-30T12:00:00Z", content: [],
  }, []);
  const listHtml = renderList("uk", []);

  for (const html of [articleHtml, listHtml]) {
    assert.match(html, /body\{margin:0;background:#f4f7fb;color:#101828/);
    assert.doesNotMatch(html, /prefers-color-scheme/);
  }
});

test("public blog pages link consent controls to the first-party privacy notice", () => {
  const html = renderList("uk", []);

  assert.match(html, /privacyPolicyUrl":"https:\/\/www\.busnetua\.it\/privacy"/);
});
