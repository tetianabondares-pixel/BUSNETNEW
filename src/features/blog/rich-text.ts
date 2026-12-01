import type { JSONContent } from "@tiptap/core";
import type { TextRun } from "./blog-types";

export function isAllowedBlogLink(value: string): boolean {
  const url = value.trim();
  if (!url || /[\u0000-\u001f\u007f\\]/.test(url)) return false;
  if (url.startsWith("/") && !url.startsWith("//")) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function splitPastedParagraphs(value: string): string[] {
  return value
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((paragraph) => paragraph.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

export function runsToDocument(runs: TextRun[]): JSONContent {
  return {
    type: "doc",
    content: [{
      type: "paragraph",
      content: runs.filter((run) => run.text.length > 0).map((run) => {
        const marks: NonNullable<JSONContent["marks"]> = [];
        if (run.bold) marks.push({ type: "bold" });
        if (run.italic) marks.push({ type: "italic" });
        if (run.href) {
          if (!isAllowedBlogLink(run.href)) throw new Error("Invalid link");
          marks.push({ type: "link", attrs: { href: run.href } });
        }
        return { type: "text", text: run.text, marks };
      }),
    }],
  };
}

export function documentToRuns(document: JSONContent): TextRun[] {
  if (document.type !== "doc" || document.content?.length !== 1 || document.content[0].type !== "paragraph") {
    throw new Error("Invalid text block");
  }
  return (document.content[0].content ?? []).map((node) => {
    if (node.type !== "text" || typeof node.text !== "string") throw new Error("Invalid text node");
    const run: TextRun = { text: node.text };
    for (const mark of node.marks ?? []) {
      if (mark.type === "bold") run.bold = true;
      else if (mark.type === "italic") run.italic = true;
      else if (mark.type === "link" && typeof mark.attrs?.href === "string" && isAllowedBlogLink(mark.attrs.href)) {
        run.href = mark.attrs.href;
      } else {
        throw new Error("Unsupported text format");
      }
    }
    return run;
  });
}
