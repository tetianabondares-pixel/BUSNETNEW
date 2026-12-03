const extendedTypes = new Set(["table", "callout", "faq", "steps", "checklist", "highlight"]);
const knownTypes = new Set(["paragraph", "heading", "quote", "list", "separator", "image", ...extendedTypes]);

export class ContentBlockError extends Error {
  constructor(path, reason) {
    super(`${path}: ${reason}`);
    this.path = path;
    this.reason = reason;
  }
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function error(path, detail) {
  throw new ContentBlockError(path, detail);
}

function runs(value, path, input, allowEmpty = false) {
  if (input) {
    if (typeof value !== "string" || !value.trim() || value.length > 100000) error(path, "expected non-empty text");
    return [{ text: value.trim() }];
  }
  if (!Array.isArray(value) || (!allowEmpty && !value.length)) error(path, "expected non-empty text");
  let text = "";
  const result = value.map((run, index) => {
    const location = `${path}[${index}]`;
    if (!isObject(run) || typeof run.text !== "string" ||
        (run.bold !== undefined && typeof run.bold !== "boolean") ||
        (run.italic !== undefined && typeof run.italic !== "boolean") ||
        (run.href !== undefined && typeof run.href !== "string")) error(location, "invalid text run");
    if (run.href !== undefined) {
      const href = run.href;
      if (!href || /[\u0000-\u001f\u007f\\]/.test(href)) error(`${location}.href`, "invalid link");
      if (!(href.startsWith("/") && !href.startsWith("//"))) {
        let url;
        try { url = new URL(href); } catch { error(`${location}.href`, "invalid link"); }
        if (url.protocol !== "http:" && url.protocol !== "https:") error(`${location}.href`, "invalid link");
      }
    }
    text += run.text;
    return { text: run.text, ...(run.bold ? { bold: true } : {}), ...(run.italic ? { italic: true } : {}),
      ...(run.href !== undefined ? { href: run.href } : {}) };
  });
  if ((!allowEmpty && !text.trim()) || text.length > 100000) error(path, "expected non-empty text");
  return result;
}

function entries(value, path, convert, allowEmpty = false) {
  if (!Array.isArray(value) || (!allowEmpty && !value.length)) error(path, "expected a non-empty array");
  return value.map((item, index) => convert(item, `${path}[${index}]`));
}

export function normalizeContentBlock(block, index, input = false, allowLegacyEmpty = false) {
  const path = `content[${index}]`;
  if (!isObject(block) || typeof block.type !== "string") error(path, "invalid content block");
  if (block.schemaVersion !== undefined && block.schemaVersion !== 1 && block.schemaVersion !== 2) {
    error(`${path}.schemaVersion`, "unsupported schema version");
  }
  if (extendedTypes.has(block.type) && !input && block.schemaVersion !== 2) error(`${path}.schemaVersion`, "expected version 2");
  const id = input ? crypto.randomUUID() : block.id;
  const base = { ...(id !== undefined ? { id } : {}), ...(extendedTypes.has(block.type) ? { schemaVersion: 2 } : {}) };
  const allowEmpty = allowLegacyEmpty && !extendedTypes.has(block.type);
  const text = (value, field) => runs(value, `${path}.${field}`, input, allowEmpty);
  if (block.type === "paragraph" || block.type === "quote" || block.type === "highlight") {
    return { ...base, type: block.type, runs: text(input ? block.text : block.runs, input ? "text" : "runs") };
  }
  if (block.type === "callout") {
    if (!["info", "warning", "tip"].includes(block.variant)) error(`${path}.variant`, "expected info, warning or tip");
    return { ...base, type: "callout", variant: block.variant, runs: text(input ? block.text : block.runs, input ? "text" : "runs") };
  }
  if (block.type === "heading") {
    if (block.level !== 2 && block.level !== 3) error(`${path}.level`, "Invalid heading level");
    return { ...base, type: "heading", level: block.level, runs: text(input ? block.text : block.runs, input ? "text" : "runs") };
  }
  if (block.type === "separator") return { ...base, type: "separator" };
  if (block.type === "image" && !input) {
    if (typeof block.mediaId !== "string" || !block.mediaId || typeof block.alt !== "string" || !block.alt.trim() ||
        typeof block.caption !== "string") error(path, "invalid image");
    return { ...base, type: "image", mediaId: block.mediaId, alt: block.alt, caption: block.caption };
  }
  if (block.type === "list" || block.type === "steps" || block.type === "checklist") {
    if (block.type === "list" && typeof block.ordered !== "boolean") error(`${path}.ordered`, "expected boolean");
    return { ...base, type: block.type, ...(block.type === "list" ? { ordered: block.ordered } : {}),
      items: entries(block.items, `${path}.items`, (item, itemPath) => runs(item, itemPath, input, allowEmpty), allowEmpty) };
  }
  if (block.type === "faq") {
    return { ...base, type: "faq", items: entries(block.items, `${path}.items`, (item, itemPath) => {
      if (!isObject(item)) error(itemPath, "expected question and answer");
      return { question: runs(item.question, `${itemPath}.question`, input), answer: runs(item.answer, `${itemPath}.answer`, input) };
    }) };
  }
  if (block.type === "table") {
    const headers = entries(block.headers, `${path}.headers`, (item, itemPath) => runs(item, itemPath, input));
    const rows = entries(block.rows, `${path}.rows`, (row, rowPath) => {
      const cells = entries(row, rowPath, (cell, cellPath) => runs(cell, cellPath, input));
      if (cells.length !== headers.length) error(rowPath, "number of cells must match headers");
      return cells;
    });
    return { ...base, type: "table", headers, rows };
  }
  error(`${path}.type`, "Invalid content block type");
}

export function validateContentIssues(blocks) {
  if (!Array.isArray(blocks) || !blocks.length) return [{ path: "content", reason: "expected a non-empty array" }];
  const issues = [];
  blocks.forEach((block, index) => {
    try { normalizeContentBlock(block, index); } catch (reason) {
      if (!(reason instanceof ContentBlockError)) throw reason;
      issues.push({ path: reason.path, reason: reason.reason });
    }
  });
  if (blocks.every((block) => block?.type === "separator")) issues.push({ path: "content", reason: "expected at least one content block" });
  return issues;
}

export function validateContentBlocks(blocks) {
  return validateContentIssues(blocks).map(({ path, reason }) => `${path}: ${reason}`);
}

export function hasUnsupportedContentBlocks(blocks) {
  const editableRuns = (value) => {
    try { runs(value, "runs", false, true); return true; } catch (reason) {
      if (!(reason instanceof ContentBlockError)) throw reason;
      return false;
    }
  };
  const editableItems = (items) => Array.isArray(items) && items.every(editableRuns);
  return !Array.isArray(blocks) || blocks.some((block) => {
    if (!isObject(block) || !knownTypes.has(block.type) ||
        (block.schemaVersion !== undefined && block.schemaVersion !== 1 && block.schemaVersion !== 2) ||
        (extendedTypes.has(block.type) && block.schemaVersion !== 2)) return true;
    if (["paragraph", "quote", "highlight"].includes(block.type)) return !editableRuns(block.runs);
    if (block.type === "heading") return ![2, 3].includes(block.level) || !editableRuns(block.runs);
    if (block.type === "callout") return !["info", "warning", "tip"].includes(block.variant) || !editableRuns(block.runs);
    if (block.type === "list") return typeof block.ordered !== "boolean" || !editableItems(block.items);
    if (block.type === "steps" || block.type === "checklist") return !editableItems(block.items);
    if (block.type === "faq") return !Array.isArray(block.items) || block.items.some((item) =>
      !isObject(item) || !editableRuns(item.question) || !editableRuns(item.answer));
    if (block.type === "table") return !editableItems(block.headers) || !Array.isArray(block.rows) ||
      block.rows.some((row) => !editableItems(row));
    if (block.type === "image") return typeof block.mediaId !== "string" ||
      typeof block.alt !== "string" || typeof block.caption !== "string";
    return false;
  });
}
