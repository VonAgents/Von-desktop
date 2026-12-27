import type { Element, ElementContent, Root, RootContent, Text } from "hast";
import { OC_TIMING } from "./spring";

export const OC_STREAM_WORD_CLASS = "oc-stream-word";
export const OC_STREAM_WORD_DATA_PROP = "dataOcStreamWord";

// Code, math, and raw HTML preserve exact text layout and skip word-level ink fading.
const UNWRAPPED_ELEMENTS = new Set([
  "code",
  "kbd",
  "math",
  "pre",
  "samp",
  "script",
  "style",
  "svg",
  "textarea",
]);

const TOKEN_RE = /\S+|\s+/g;

export interface WordBirthEntry {
  readonly birth: number;
  readonly end: number;
}

export interface WrapStreamingWordsOptions {
  /**
   * When true, settled words (offset <= skipBefore) stay as plain merged text instead
   * of `<span dataOcStreamWord>` elements, eliminating React-island & DOM churn on long
   * streaming blocks while preserving the exact per-chunk fade for active chunks.
   */
  readonly omitSettledSpans?: boolean;
  /**
   * Optional per-block chunk birth timestamps (`chunkStart -> { birth, end }`) used
   * together with `omitSettledSpans` so chunks whose fade animation has finished fold
   * cleanly back into plain text, leaving only the few chunks currently mid-fade as
   * keyed spans.
   */
  readonly wordBirths?: Map<number, WordBirthEntry>;
  readonly nowMs?: number;
  /** Minimum age (ms) after which a chunk span folds back into plain text (> 180ms fade). */
  readonly settleAgeMs?: number;
  /** Hard cap on concurrent fading chunk spans (default 24). */
  readonly maxActiveChunks?: number;
}

interface WrapCursor {
  offset: number;
  skipBefore: number;
  readonly omitSettledSpans: boolean;
  readonly wordBirths: Map<number, WordBirthEntry> | undefined;
  readonly nowMs: number;
  readonly settleAgeMs: number;
  readonly maxActiveChunks: number;
  readonly evictedKeys: Set<number>;
  readonly plans: Map<Text, PlannedSegment[]>;
}

type PlannedSegment =
  | { readonly kind: "text"; readonly value: string }
  | {
      readonly kind: "chunk";
      readonly key: number;
      readonly end: number;
      readonly text: string;
    };

interface TokenInfo {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

function appendText(out: ElementContent[], value: string): void {
  if (value.length === 0) return;
  const last = out.at(-1);
  if (last && last.type === "text") {
    last.value += value;
  } else {
    out.push({ type: "text", value });
  }
}

function tokenize(value: string, baseOffset: number): TokenInfo[] {
  const tokens: TokenInfo[] = [];
  TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN_RE.exec(value)) !== null) {
    const start = baseOffset + match.index;
    tokens.push({ text: match[0], start, end: start + match[0].length });
  }
  return tokens;
}

type ChunkLookup =
  | { readonly kind: "active"; readonly key: number; readonly entry: WordBirthEntry }
  | { readonly kind: "settled" }
  | null;

function lookupChunk(cursor: WrapCursor, tokenStart: number): ChunkLookup {
  const births = cursor.wordBirths;
  if (!births) return null;
  for (const [key, entry] of births) {
    if (tokenStart < key || tokenStart >= entry.end) continue;
    return cursor.nowMs - entry.birth < cursor.settleAgeMs
      ? { kind: "active", key, entry }
      : { kind: "settled" };
  }
  return null;
}

function extendChunkEntry(cursor: WrapCursor, key: number, end: number): void {
  const births = cursor.wordBirths;
  if (!births) return;
  const entry = births.get(key);
  if (!entry || end <= entry.end) return;
  births.set(key, { birth: entry.birth, end });
}

function countActiveChunks(cursor: WrapCursor): number {
  const births = cursor.wordBirths;
  if (!births) return 0;
  let active = 0;
  for (const entry of births.values()) {
    if (cursor.nowMs - entry.birth < cursor.settleAgeMs) active += 1;
  }
  return active;
}

function registerNewChunk(cursor: WrapCursor, key: number, end: number): void {
  const births = cursor.wordBirths;
  if (!births) return;
  let active = countActiveChunks(cursor);
  while (active >= cursor.maxActiveChunks) {
    let oldestKey: number | null = null;
    let oldestBirth = Number.POSITIVE_INFINITY;
    for (const [candidateKey, entry] of births) {
      if (cursor.nowMs - entry.birth >= cursor.settleAgeMs) continue;
      if (candidateKey === key) continue;
      if (
        entry.birth < oldestBirth ||
        (entry.birth === oldestBirth && (oldestKey === null || candidateKey < oldestKey))
      ) {
        oldestBirth = entry.birth;
        oldestKey = candidateKey;
      }
    }
    if (oldestKey === null) break;
    const evicted = births.get(oldestKey);
    // Keep an already-expired tombstone so the next prune advances `settledThrough` past
    // this range; otherwise its tokens would be treated as fresh and replay their fade.
    births.set(oldestKey, {
      birth: cursor.nowMs - cursor.settleAgeMs - 1,
      end: evicted?.end ?? oldestKey,
    });
    cursor.evictedKeys.add(oldestKey);
    if (evicted && evicted.end > cursor.skipBefore) cursor.skipBefore = evicted.end;
    active -= 1;
  }
  births.set(key, { birth: cursor.nowMs, end });
}

interface OpenChunk {
  readonly key: number;
  readonly birth: number;
  readonly isNew: boolean;
  end: number;
  text: string;
}

function planTextNode(node: Text, cursor: WrapCursor): void {
  const value = node.value;
  if (value.length === 0) return;
  const startOffset = cursor.offset;
  const endOffset = startOffset + value.length;
  cursor.offset = endOffset;
  // Fast path: the entire text node is already settled; skip regex tokenization completely.
  if (endOffset <= cursor.skipBefore) return;

  const tokens = tokenize(value, startOffset);
  const segments: PlannedSegment[] = [];
  let plain = "";
  let pendingWs = "";
  let openChunk: OpenChunk | null = null;

  const flushPlain = () => {
    if (plain.length === 0) return;
    segments.push({ kind: "text", value: plain });
    plain = "";
  };

  const flushChunk = () => {
    if (!openChunk) return;
    const chunk = openChunk;
    openChunk = null;
    if (chunk.isNew) {
      registerNewChunk(cursor, chunk.key, chunk.end);
    }
    flushPlain();
    segments.push({ kind: "chunk", key: chunk.key, end: chunk.end, text: chunk.text });
  };

  for (const token of tokens) {
    if (token.text.trim().length === 0) {
      if (openChunk) pendingWs += token.text;
      else plain += token.text;
      continue;
    }
    if (token.end <= cursor.skipBefore) {
      flushChunk();
      plain += pendingWs + token.text;
      pendingWs = "";
      continue;
    }
    const lookup = lookupChunk(cursor, token.start);
    let joinOpen = false;
    let chunkKey = token.start;
    let chunkBirth = cursor.nowMs;
    let chunkIsNew = true;

    if (lookup?.kind === "active") {
      chunkKey = lookup.key;
      chunkBirth = lookup.entry.birth;
      chunkIsNew = false;
      if (token.end > lookup.entry.end) {
        extendChunkEntry(cursor, lookup.key, token.end);
      }
      joinOpen = openChunk !== null && !openChunk.isNew && openChunk.key === chunkKey;
    } else if (lookup?.kind === "settled") {
      flushChunk();
      plain += pendingWs + token.text;
      pendingWs = "";
      continue;
    } else {
      joinOpen = openChunk !== null && openChunk.isNew && openChunk.birth === cursor.nowMs;
    }

    if (openChunk && joinOpen) {
      openChunk.text += pendingWs + token.text;
      pendingWs = "";
      openChunk.end = token.end;
      continue;
    }
    flushChunk();
    plain += pendingWs;
    pendingWs = "";
    openChunk = {
      key: chunkKey,
      birth: chunkBirth,
      isNew: chunkIsNew,
      end: token.end,
      text: token.text,
    };
  }
  flushChunk();
  plain += pendingWs;
  flushPlain();
  if (segments.length > 0) cursor.plans.set(node, segments);
}

function planContent(children: Array<RootContent | ElementContent>, cursor: WrapCursor): void {
  for (const child of children) {
    if (child.type === "text") {
      planTextNode(child, cursor);
      continue;
    }
    if (child.type === "element") {
      if (UNWRAPPED_ELEMENTS.has(child.tagName)) continue;
      planContent(child.children, cursor);
    }
  }
}

function chunkContent(
  segments: PlannedSegment[],
  skipBefore: number,
  evictedKeys: ReadonlySet<number>,
): ElementContent[] {
  const out: ElementContent[] = [];
  for (const segment of segments) {
    if (segment.kind === "text") {
      appendText(out, segment.value);
      continue;
    }
    if (evictedKeys.has(segment.key) || segment.end <= skipBefore) {
      appendText(out, segment.text);
      continue;
    }
    out.push({
      type: "element",
      tagName: "span",
      properties: {
        [OC_STREAM_WORD_DATA_PROP]: String(segment.key),
        className: [OC_STREAM_WORD_CLASS],
      },
      children: [{ type: "text", value: segment.text }],
    });
  }
  return out;
}

function emitContent(
  children: Array<RootContent | ElementContent>,
  cursor: WrapCursor,
): { children: ElementContent[]; changed: boolean } {
  let changed = false;
  const wrapped: ElementContent[] = [];
  for (const child of children) {
    if (child.type === "text") {
      const plan = cursor.plans.get(child);
      if (!plan) {
        wrapped.push(child);
        continue;
      }
      const next = chunkContent(plan, cursor.skipBefore, cursor.evictedKeys);
      if (next.length === 1 && next[0] === child) {
        wrapped.push(child);
        continue;
      }
      if (next.length === 1 && next[0]!.type === "text" && next[0]!.value === child.value) {
        wrapped.push(child);
        continue;
      }
      changed = true;
      wrapped.push(...next);
      continue;
    }
    if (child.type === "element") {
      const next = emitElement(child, cursor);
      if (next !== child) changed = true;
      wrapped.push(next);
      continue;
    }
    if (child.type === "comment") {
      wrapped.push(child);
    }
  }
  return { children: changed ? wrapped : (children as ElementContent[]), changed };
}

function emitElement(element: Element, cursor: WrapCursor): Element {
  if (UNWRAPPED_ELEMENTS.has(element.tagName)) return element;
  const { children, changed } = emitContent(element.children, cursor);
  if (!changed) return element;
  return { ...element, children };
}

// Legacy non-omit path: every prose token gets its own span (settled or fading).
function isLegacyWordFading(tokenStart: number, tokenEnd: number, cursor: WrapCursor): boolean {
  if (tokenEnd <= cursor.skipBefore) return false;
  const births = cursor.wordBirths;
  if (!births) return true;
  const entry = births.get(tokenStart);
  if (entry === undefined) {
    births.set(tokenStart, { birth: cursor.nowMs, end: tokenEnd });
    return true;
  }
  return cursor.nowMs - entry.birth < cursor.settleAgeMs;
}

function wrapLegacyTextNode(node: Text, cursor: WrapCursor): ElementContent[] {
  const value = node.value;
  if (value.length === 0) return [];
  const out: ElementContent[] = [];
  let changed = false;
  TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN_RE.exec(value)) !== null) {
    const token = match[0];
    const tokenStart = cursor.offset;
    const tokenEnd = tokenStart + token.length;
    cursor.offset = tokenEnd;
    if (token.trim().length === 0) {
      out.push({ type: "text", value: token });
      continue;
    }
    const fading = isLegacyWordFading(tokenStart, tokenEnd, cursor);
    changed = true;
    out.push({
      type: "element",
      tagName: "span",
      properties: fading
        ? { [OC_STREAM_WORD_DATA_PROP]: "", className: [OC_STREAM_WORD_CLASS] }
        : { [OC_STREAM_WORD_DATA_PROP]: "" },
      children: [{ type: "text", value: token }],
    });
  }
  return changed ? out : [node];
}

function wrapLegacyContent(
  children: Array<RootContent | ElementContent>,
  cursor: WrapCursor,
): { children: ElementContent[]; changed: boolean } {
  let changed = false;
  const wrapped: ElementContent[] = [];
  for (const child of children) {
    if (child.type === "text") {
      const next = wrapLegacyTextNode(child, cursor);
      if (next.length === 1 && next[0] === child) {
        wrapped.push(child);
      } else {
        changed = true;
        wrapped.push(...next);
      }
      continue;
    }
    if (child.type === "element") {
      const next = wrapLegacyElement(child, cursor);
      if (next !== child) changed = true;
      wrapped.push(next);
      continue;
    }
    if (child.type === "comment") {
      wrapped.push(child);
    }
  }
  return { children: changed ? wrapped : (children as ElementContent[]), changed };
}

function wrapLegacyElement(element: Element, cursor: WrapCursor): Element {
  if (UNWRAPPED_ELEMENTS.has(element.tagName)) return element;
  const { children, changed } = wrapLegacyContent(element.children, cursor);
  if (!changed) return element;
  return { ...element, children };
}

function countProseContent(children: Array<RootContent | ElementContent>): number {
  let total = 0;
  for (const child of children) {
    if (child.type === "text") {
      total += child.value.length;
    } else if (child.type === "element" && !UNWRAPPED_ELEMENTS.has(child.tagName)) {
      total += countProseContent(child.children);
    }
  }
  return total;
}

/** Counts prose characters in the same traversal order as `wrapStreamingWords`. */
export function countProseChars(tree: Root): number {
  return countProseContent(tree.children);
}

/**
 * Prunes settled chunk birth entries and advances the contiguous `settledThrough` offset
 * so expired chunks never get re-treated as newly arrived (which would replay their fade).
 */
export function pruneWordBirths(
  births: Map<number, WordBirthEntry>,
  nowMs: number,
  settleAgeMs: number,
  currentSettledThrough = 0,
): number {
  let minActiveStart = Number.POSITIVE_INFINITY;
  for (const [offset, entry] of births) {
    if (nowMs - entry.birth >= settleAgeMs) continue;
    if (offset < minActiveStart) minActiveStart = offset;
  }
  let nextSettled = currentSettledThrough;
  for (const [offset, entry] of births) {
    if (nowMs - entry.birth < settleAgeMs) continue;
    // Only delete & advance when this expired chunk ends at or before every still-fading chunk.
    if (entry.end <= minActiveStart) {
      births.delete(offset);
      if (entry.end > nextSettled) nextSettled = entry.end;
    }
  }
  return nextSettled;
}

/**
 * OpenCode's per-word ink fade (`experiments.rs:17`, `WORD_FADE_S = 0.18s`), chunked so
 * contiguous tokens revealed in the same commit tick share one fading `<span>` while
 * keeping the active fading chunk count strictly bounded.
 */
export function wrapStreamingWords(
  tree: Root,
  skipBefore = 0,
  options?: WrapStreamingWordsOptions,
): Root {
  const omitSettledSpans = options?.omitSettledSpans === true;
  const cursor: WrapCursor = {
    offset: 0,
    skipBefore: Math.max(0, skipBefore),
    omitSettledSpans,
    wordBirths: options?.wordBirths,
    nowMs: options?.nowMs ?? 0,
    settleAgeMs: options?.settleAgeMs ?? 260,
    maxActiveChunks: Math.max(1, options?.maxActiveChunks ?? OC_TIMING.DRIP_MAX_ACTIVE_CHUNKS),
    evictedKeys: new Set(),
    plans: new Map(),
  };
  if (!omitSettledSpans) {
    const { children, changed } = wrapLegacyContent(tree.children, cursor);
    if (!changed) return tree;
    return { ...tree, children };
  }
  planContent(tree.children, cursor);
  const { children, changed } = emitContent(tree.children, cursor);
  if (!changed) return tree;
  return { ...tree, children };
}
