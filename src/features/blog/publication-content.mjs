import { linkUrl, origin } from "./public-render.mjs";
import { normalizeContentBlock } from "./content-blocks.mjs";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hash = /^[0-9a-f]{64}$/;

function object(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// verifiedMedia must come from the trusted publication preparation process, not the client.
export function publicationMediaUrl(mediaId, verifiedMedia) {
  if (typeof mediaId !== "string" || !uuid.test(mediaId) || !(verifiedMedia instanceof Map)) {
    throw new Error("Invalid publication media");
  }
  const entry = verifiedMedia.get(mediaId);
  if (!object(entry) || typeof entry.publicId !== "string" || !uuid.test(entry.publicId) ||
      typeof entry.contentHash !== "string" || !hash.test(entry.contentHash)) {
    throw new Error("Publication media is not verified");
  }
  return `${origin}/blog-media/${entry.publicId}/${entry.contentHash}`;
}

function textRuns(value) {
  if (!Array.isArray(value)) throw new Error("Invalid text runs");
  return value.map((run) => {
    if (!object(run) || typeof run.text !== "string" ||
        (run.bold !== undefined && typeof run.bold !== "boolean") ||
        (run.italic !== undefined && typeof run.italic !== "boolean") ||
        (run.href !== undefined && typeof run.href !== "string")) {
      throw new Error("Invalid text run");
    }
    return {
      text: run.text,
      ...(run.bold ? { bold: true } : {}),
      ...(run.italic ? { italic: true } : {}),
      ...(run.href !== undefined ? { href: linkUrl(run.href) } : {}),
    };
  });
}

export function materializePublicationContent(blocks, verifiedMedia) {
  if (!Array.isArray(blocks)) throw new Error("Invalid publication content");
  return blocks.map((block) => {
    if (!object(block)) throw new Error("Invalid publication block");
    if (block.type === "paragraph" || block.type === "quote") {
      return { type: block.type, runs: textRuns(block.runs) };
    }
    if (block.type === "heading" && (block.level === 2 || block.level === 3)) {
      return { type: "heading", level: block.level, runs: textRuns(block.runs) };
    }
    if (block.type === "separator") return { type: "separator" };
    if (block.type === "list" && typeof block.ordered === "boolean" && Array.isArray(block.items)) {
      return { type: "list", ordered: block.ordered, items: block.items.map(textRuns) };
    }
    if (["table", "callout", "faq", "steps", "checklist", "highlight"].includes(block.type)) {
      const normalized = normalizeContentBlock(block, 0);
      const base = { type: normalized.type, schemaVersion: 2 };
      if (normalized.type === "table") return { ...base, headers: normalized.headers.map(textRuns), rows: normalized.rows.map((row) => row.map(textRuns)) };
      if (normalized.type === "faq") return { ...base, items: normalized.items.map((item) => ({ question: textRuns(item.question), answer: textRuns(item.answer) })) };
      if (normalized.type === "steps" || normalized.type === "checklist") return { ...base, items: normalized.items.map(textRuns) };
      if (normalized.type === "callout") return { ...base, variant: normalized.variant, runs: textRuns(normalized.runs) };
      if (normalized.type === "highlight") return { ...base, runs: textRuns(normalized.runs) };
    }
    if (block.type === "image" && typeof block.alt === "string" && block.alt.trim() &&
        typeof block.caption === "string") {
      return {
        type: "image", url: publicationMediaUrl(block.mediaId, verifiedMedia),
        alt: block.alt, caption: block.caption,
      };
    }
    throw new Error("Unsupported publication block");
  });
}
