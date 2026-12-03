import type { BlogBlock } from "./blog-types";

export class ContentBlockError extends Error {
  path: string;
  reason: string;
  constructor(path: string, reason: string);
}
export function normalizeContentBlock(block: unknown, index: number, input?: boolean, allowLegacyEmpty?: boolean): BlogBlock;
export function validateContentBlocks(blocks: unknown): string[];
export function validateContentIssues(blocks: unknown): { path: string; reason: string }[];
export function hasUnsupportedContentBlocks(blocks: unknown): boolean;
