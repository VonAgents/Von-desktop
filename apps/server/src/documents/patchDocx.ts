// @effect-diagnostics globalDate:off -- Plain async XML helper stamps default revision ISO dates outside Effect.
import type { DocxEditOp, DocxRedline } from "@von/contracts";
import {
  escapeXml,
  loadSafeZip,
  readZipTextSafe,
  unescapeXml,
  validateXmlWellFormed,
} from "./officeSecurity.ts";

export interface PatchDocxResult {
  readonly bytes: Uint8Array;
  readonly replacements: number;
  readonly redlines: ReadonlyArray<DocxRedline>;
  readonly warnings: ReadonlyArray<string>;
}

interface TextRunSpan {
  readonly fullStart: number;
  readonly fullEnd: number;
  readonly textStart: number;
  readonly textEnd: number;
  readonly text: string;
  readonly rPrXml: string;
}

function extractParagraphRuns(pXml: string): TextRunSpan[] {
  const spans: TextRunSpan[] = [];
  const runRegex = /<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g;
  for (const m of pXml.matchAll(runRegex)) {
    const runInner = m[1] ?? "";
    const rPrMatch = runInner.match(/<w:rPr(?:\s[^>]*)?>[\s\S]*?<\/w:rPr>/);
    const rPrXml = rPrMatch?.[0] ?? "";
    const tRegex = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
    for (const tm of runInner.matchAll(tRegex)) {
      const fullStart = m.index ?? 0;
      const fullEnd = fullStart + m[0].length;
      const tInnerStartInRun = (tm.index ?? 0) + tm[0].indexOf(">") + 1;
      const tInnerEndInRun = (tm.index ?? 0) + tm[0].lastIndexOf("</w:t>");
      const contentOffsetInFull = m[0].indexOf(runInner);
      const textStart = fullStart + contentOffsetInFull + tInnerStartInRun;
      const textEnd = fullStart + contentOffsetInFull + tInnerEndInRun;
      spans.push({
        fullStart,
        fullEnd,
        textStart,
        textEnd,
        text: unescapeXml(tm[1] ?? ""),
        rPrXml,
      });
    }
  }
  return spans;
}

function paragraphPlainText(pXml: string): string {
  const spans = extractParagraphRuns(pXml);
  return spans.map((s) => s.text).join("");
}

function maxRevisionId(xml: string): number {
  let max = 0;
  for (const m of xml.matchAll(/w:id="(\d+)"/g)) {
    const id = Number.parseInt(m[1] ?? "0", 10);
    if (id > max) max = id;
  }
  return max;
}

function xmlSpaceAttr(text: string): string {
  return /^\s|\s$|\s{2,}/.test(text) ? ' xml:space="preserve"' : "";
}

/**
 * Replaces text across one or more `<w:r>` runs inside a single `<w:p>` element while preserving
 * the first matched run's `<w:rPr>`. When `trackChanges` is true, emits real Word-compatible
 * `<w:del>` / `<w:ins>` revision markup.
 */
function replaceInParagraphXml(
  pXml: string,
  search: string,
  replace: string,
  options: {
    readonly matchAll: boolean;
    readonly caseSensitive: boolean;
    readonly trackChanges: boolean;
    readonly author: string;
    readonly dateIso: string;
    readonly nextId: () => number;
  },
): { readonly xml: string; readonly count: number } {
  const spans = extractParagraphRuns(pXml);
  if (spans.length === 0) return { xml: pXml, count: 0 };

  // Build concatenated text + char-to-span map
  let combined = "";
  const map: Array<{ spanIdx: number; offset: number }> = [];
  spans.forEach((span, spanIdx) => {
    for (let i = 0; i < span.text.length; i += 1) {
      map.push({ spanIdx, offset: i });
    }
    combined += span.text;
  });

  const haystack = options.caseSensitive ? combined : combined.toLowerCase();
  const needle = options.caseSensitive ? search : search.toLowerCase();
  if (!needle) return { xml: pXml, count: 0 };

  const matches: Array<{ start: number; end: number }> = [];
  let cursor = 0;
  for (;;) {
    const idx = haystack.indexOf(needle, cursor);
    if (idx < 0) break;
    matches.push({ start: idx, end: idx + needle.length });
    if (!options.matchAll) break;
    cursor = idx + Math.max(1, needle.length);
  }
  if (matches.length === 0) return { xml: pXml, count: 0 };

  // Apply matches from end to start so offsets stay valid
  let resultXml = pXml;
  for (let mIdx = matches.length - 1; mIdx >= 0; mIdx -= 1) {
    const match = matches[mIdx]!;
    const currentSpans = extractParagraphRuns(resultXml);
    const currentMap: Array<{ spanIdx: number; offset: number }> = [];
    for (let si = 0; si < currentSpans.length; si += 1) {
      for (let oi = 0; oi < currentSpans[si]!.text.length; oi += 1) {
        currentMap.push({ spanIdx: si, offset: oi });
      }
    }
    const startPos = currentMap[match.start];
    const endPos = currentMap[match.end - 1];
    if (!startPos || !endPos) continue;

    const firstSpan = currentSpans[startPos.spanIdx]!;
    const lastSpan = currentSpans[endPos.spanIdx]!;
    const matchedExact = combined.slice(match.start, match.end);
    const prefix = firstSpan.text.slice(0, startPos.offset);
    const suffix = lastSpan.text.slice(endPos.offset + 1);
    const rPr = firstSpan.rPrXml;

    if (options.trackChanges) {
      const delId = options.nextId();
      const insId = options.nextId();
      const parts: string[] = [];
      if (prefix) {
        parts.push(`<w:r>${rPr}<w:t${xmlSpaceAttr(prefix)}>${escapeXml(prefix)}</w:t></w:r>`);
      }
      parts.push(
        `<w:del w:id="${delId}" w:author="${escapeXml(options.author)}" w:date="${options.dateIso}"><w:r>${rPr}<w:delText${xmlSpaceAttr(matchedExact)}>${escapeXml(matchedExact)}</w:delText></w:r></w:del>`,
      );
      if (replace) {
        parts.push(
          `<w:ins w:id="${insId}" w:author="${escapeXml(options.author)}" w:date="${options.dateIso}"><w:r>${rPr}<w:t${xmlSpaceAttr(replace)}>${escapeXml(replace)}</w:t></w:r></w:ins>`,
        );
      }
      if (suffix) {
        parts.push(
          `<w:r>${lastSpan.rPrXml}<w:t${xmlSpaceAttr(suffix)}>${escapeXml(suffix)}</w:t></w:r>`,
        );
      }
      resultXml =
        resultXml.slice(0, firstSpan.fullStart) +
        parts.join("") +
        resultXml.slice(lastSpan.fullEnd);
    } else {
      const replacementParts: string[] = [];
      const mergedFirst = prefix + replace;
      if (startPos.spanIdx === endPos.spanIdx) {
        const merged = prefix + replace + suffix;
        replacementParts.push(
          `<w:r>${rPr}<w:t${xmlSpaceAttr(merged)}>${escapeXml(merged)}</w:t></w:r>`,
        );
      } else {
        if (mergedFirst) {
          replacementParts.push(
            `<w:r>${rPr}<w:t${xmlSpaceAttr(mergedFirst)}>${escapeXml(mergedFirst)}</w:t></w:r>`,
          );
        }
        if (suffix) {
          replacementParts.push(
            `<w:r>${lastSpan.rPrXml}<w:t${xmlSpaceAttr(suffix)}>${escapeXml(suffix)}</w:t></w:r>`,
          );
        }
      }
      resultXml =
        resultXml.slice(0, firstSpan.fullStart) +
        replacementParts.join("") +
        resultXml.slice(lastSpan.fullEnd);
    }
  }

  return { xml: resultXml, count: matches.length };
}

function listRedlinesInXml(xml: string): DocxRedline[] {
  const redlines: DocxRedline[] = [];
  const paragraphs = [...xml.matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g)];
  paragraphs.forEach((pMatch, paragraphIndex) => {
    const pXml = pMatch[0];
    for (const m of pXml.matchAll(/<w:(ins|del)\b([^>]*)>([\s\S]*?)<\/w:\1>/g)) {
      const kind: "insert" | "delete" = m[1] === "ins" ? "insert" : "delete";
      const attrs = m[2] ?? "";
      const inner = m[3] ?? "";
      const id = attrs.match(/w:id="([^"]+)"/)?.[1] ?? `redline-${redlines.length + 1}`;
      const author = attrs.match(/w:author="([^"]+)"/)?.[1] ?? "Unknown";
      const createdAt = attrs.match(/w:date="([^"]+)"/)?.[1] ?? "";
      const textParts = [
        ...inner.matchAll(
          kind === "insert"
            ? /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g
            : /<w:delText(?:\s[^>]*)?>([\s\S]*?)<\/w:delText>/g,
        ),
      ].map((t) => unescapeXml(t[1] ?? ""));
      redlines.push({
        id,
        author: unescapeXml(author),
        kind,
        text: textParts.join(""),
        paragraphIndex,
        createdAt,
      });
    }
  });
  return redlines;
}

export async function listDocxRedlines(bytes: Uint8Array): Promise<ReadonlyArray<DocxRedline>> {
  const zip = await loadSafeZip(bytes);
  const docXml = await readZipTextSafe(zip, "word/document.xml");
  if (!docXml) return [];
  return listRedlinesInXml(docXml);
}

/**
 * Applies accept or reject to a specific `<w:ins>`/`<w:del>` redline id (or `"all"`).
 * - Accept: unwrap `<w:ins>` (keep inserted text); remove `<w:del>` (drop deleted text).
 * - Reject: remove `<w:ins>` (drop inserted text); unwrap `<w:del>` converting `<w:delText>` -> `<w:t>`.
 */
export async function applyDocxRedlineAction(
  bytes: Uint8Array,
  action: "accept" | "reject",
  redlineId: string,
): Promise<{
  readonly bytes: Uint8Array;
  readonly appliedCount: number;
  readonly remainingRedlines: ReadonlyArray<DocxRedline>;
}> {
  const zip = await loadSafeZip(bytes);
  let docXml = await readZipTextSafe(zip, "word/document.xml");
  if (!docXml) {
    throw new Error("Invalid DOCX: missing word/document.xml.");
  }

  let appliedCount = 0;
  const targetAll = redlineId === "all";
  const regex = /<w:(ins|del)\b([^>]*)>([\s\S]*?)<\/w:\1>/g;

  docXml = docXml.replace(regex, (full, tag: string, attrs: string, inner: string) => {
    const id = attrs.match(/w:id="([^"]+)"/)?.[1] ?? "";
    if (!targetAll && id !== redlineId) return full;
    appliedCount += 1;
    if (tag === "ins") {
      return action === "accept" ? inner : "";
    }
    // tag === "del"
    if (action === "accept") {
      return "";
    }
    // reject delete -> restore deleted text as normal <w:t>
    return inner.replace(/<w:delText\b/g, "<w:t").replace(/<\/w:delText>/g, "</w:t>");
  });

  validateXmlWellFormed(docXml, "word/document.xml");
  zip.file("word/document.xml", docXml);
  const out = new Uint8Array(await zip.generateAsync({ type: "uint8array" }));
  return {
    bytes: out,
    appliedCount,
    remainingRedlines: listRedlinesInXml(docXml),
  };
}

function buildPlainParagraphXml(text: string, style?: string): string {
  const pPr = style ? `<w:pPr><w:pStyle w:val="${escapeXml(style)}"/></w:pPr>` : "";
  return `<w:p>${pPr}<w:r><w:t${xmlSpaceAttr(text)}>${escapeXml(text)}</w:t></w:r></w:p>`;
}

async function addCommentToZip(
  zip: Awaited<ReturnType<typeof loadSafeZip>>,
  docXml: string,
  paragraphIndex: number,
  text: string,
  author: string,
  dateIso: string,
): Promise<string> {
  const existingComments = await readZipTextSafe(zip, "word/comments.xml");
  let nextCommentId = 0;
  if (existingComments) {
    for (const m of existingComments.matchAll(/w:id="(\d+)"/g)) {
      const id = Number.parseInt(m[1] ?? "0", 10);
      if (id >= nextCommentId) nextCommentId = id + 1;
    }
  }
  const commentNode = `<w:comment w:id="${nextCommentId}" w:author="${escapeXml(author)}" w:date="${dateIso}"><w:p><w:r><w:t${xmlSpaceAttr(text)}>${escapeXml(text)}</w:t></w:r></w:p></w:comment>`;
  const updatedComments = existingComments
    ? existingComments.replace("</w:comments>", `${commentNode}</w:comments>`)
    : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${commentNode}</w:comments>`;
  validateXmlWellFormed(updatedComments, "word/comments.xml");
  zip.file("word/comments.xml", updatedComments);

  // Ensure Content_Types & document.xml.rels know about comments.xml
  const ctXml = await readZipTextSafe(zip, "[Content_Types].xml");
  if (ctXml && !ctXml.includes("/word/comments.xml")) {
    const nextCt = ctXml.replace(
      "</Types>",
      '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/></Types>',
    );
    zip.file("[Content_Types].xml", nextCt);
  }
  const relsXml = await readZipTextSafe(zip, "word/_rels/document.xml.rels");
  if (relsXml && !relsXml.includes("comments.xml")) {
    let maxRid = 0;
    for (const m of relsXml.matchAll(/Id="rId(\d+)"/g)) {
      const n = Number.parseInt(m[1] ?? "0", 10);
      if (n > maxRid) maxRid = n;
    }
    const nextRels = relsXml.replace(
      "</Relationships>",
      `<Relationship Id="rId${maxRid + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/></Relationships>`,
    );
    zip.file("word/_rels/document.xml.rels", nextRels);
  }

  // Attach comment markers to target paragraph
  let currentIdx = 0;
  return docXml.replace(/<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g, (full, inner: string) => {
    if (currentIdx++ !== paragraphIndex) return full;
    const openEnd = full.indexOf(">") + 1;
    const openTag = full.slice(0, openEnd);
    return `${openTag}<w:commentRangeStart w:id="${nextCommentId}"/>${inner}<w:commentRangeEnd w:id="${nextCommentId}"/><w:r><w:commentReference w:id="${nextCommentId}"/></w:r></w:p>`;
  });
}

/**
 * Losslessly patches an existing `.docx` via `jszip` + targeted XML edits,
 * preserving styles, themes, numbering, headers, footers, images, and relationships.
 */
export async function patchDocx(
  originalBytes: Uint8Array,
  ops: ReadonlyArray<DocxEditOp>,
  options?: {
    readonly trackChanges?: boolean;
    readonly author?: string;
    readonly dateIso?: string;
  },
): Promise<PatchDocxResult> {
  const zip = await loadSafeZip(originalBytes);
  const rawDocXml = await readZipTextSafe(zip, "word/document.xml");
  if (!rawDocXml) {
    throw new Error("Invalid DOCX archive: missing word/document.xml.");
  }
  let docXml: string = rawDocXml;
  const trackChanges = options?.trackChanges ?? false;
  const author = options?.author ?? "Von";
  const dateIso = options?.dateIso ?? new Date().toISOString();
  let revCounter = maxRevisionId(docXml) + 1;
  const nextId = () => revCounter++;
  let replacements = 0;
  const warnings: string[] = [];

  for (const op of ops) {
    switch (op.op) {
      case "replace_text": {
        const scope = op.scope ?? "body";
        const targets: string[] = [];
        if (scope === "body" || scope === "all") targets.push("word/document.xml");
        if (scope === "headers" || scope === "all") {
          for (const name of Object.keys(zip.files)) {
            if (/^word\/header\d*\.xml$/i.test(name)) targets.push(name);
          }
        }
        if (scope === "footers" || scope === "all") {
          for (const name of Object.keys(zip.files)) {
            if (/^word\/footer\d*\.xml$/i.test(name)) targets.push(name);
          }
        }
        for (const target of targets) {
          const isMain = target === "word/document.xml";
          const currentXml: string | null = isMain ? docXml : await readZipTextSafe(zip, target);
          if (!currentXml) continue;
          const updatedXml: string = currentXml.replace(
            /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g,
            (pXml: string) => {
              const r = replaceInParagraphXml(pXml, op.search, op.replace, {
                matchAll: op.matchAll ?? true,
                caseSensitive: op.caseSensitive ?? true,
                trackChanges,
                author,
                dateIso,
                nextId,
              });
              replacements += r.count;
              return r.xml;
            },
          );
          validateXmlWellFormed(updatedXml, target);
          if (isMain) docXml = updatedXml;
          else zip.file(target, updatedXml);
        }
        break;
      }
      case "replace_paragraph": {
        let idx = 0;
        let replaced = false;
        docXml = docXml.replace(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g, (pXml) => {
          if (idx++ !== op.paragraphIndex) return pXml;
          replaced = true;
          replacements += 1;
          const pPrMatch = pXml.match(/<w:pPr(?:\s[^>]*)?>[\s\S]*?<\/w:pPr>/);
          const pPr = pPrMatch?.[0] ?? "";
          const spans = extractParagraphRuns(pXml);
          const rPr = spans[0]?.rPrXml ?? "";
          if (trackChanges) {
            const oldText = spans.map((s) => s.text).join("");
            return `<w:p>${pPr}<w:del w:id="${nextId()}" w:author="${escapeXml(author)}" w:date="${dateIso}"><w:r>${rPr}<w:delText${xmlSpaceAttr(oldText)}>${escapeXml(oldText)}</w:delText></w:r></w:del><w:ins w:id="${nextId()}" w:author="${escapeXml(author)}" w:date="${dateIso}"><w:r>${rPr}<w:t${xmlSpaceAttr(op.text)}>${escapeXml(op.text)}</w:t></w:r></w:ins></w:p>`;
          }
          return `<w:p>${pPr}<w:r>${rPr}<w:t${xmlSpaceAttr(op.text)}>${escapeXml(op.text)}</w:t></w:r></w:p>`;
        });
        if (!replaced) warnings.push(`Paragraph index ${op.paragraphIndex} not found.`);
        break;
      }
      case "insert_paragraph_after": {
        const newPara = buildPlainParagraphXml(op.text, op.style);
        if (op.paragraphIndex === -1) {
          docXml = docXml.replace(/<w:body>/, `<w:body>${newPara}`);
          replacements += 1;
        } else {
          let idx = 0;
          let inserted = false;
          docXml = docXml.replace(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g, (pXml) => {
            if (idx++ !== op.paragraphIndex) return pXml;
            inserted = true;
            replacements += 1;
            return `${pXml}${newPara}`;
          });
          if (!inserted)
            warnings.push(`Paragraph index ${op.paragraphIndex} not found for insert.`);
        }
        break;
      }
      case "delete_paragraph": {
        let idx = 0;
        let deleted = false;
        docXml = docXml.replace(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g, (pXml) => {
          if (idx++ !== op.paragraphIndex) return pXml;
          deleted = true;
          replacements += 1;
          return "";
        });
        if (!deleted) warnings.push(`Paragraph index ${op.paragraphIndex} not found for delete.`);
        break;
      }
      case "update_table_cell": {
        let tIdx = 0;
        let updated = false;
        docXml = docXml.replace(/<w:tbl(?:\s[^>]*)?>[\s\S]*?<\/w:tbl>/g, (tblXml) => {
          if (tIdx++ !== op.tableIndex) return tblXml;
          let rIdx = 0;
          return tblXml.replace(/<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g, (trXml) => {
            if (rIdx++ !== op.rowIndex) return trXml;
            let cIdx = 0;
            return trXml.replace(/<w:tc(?:\s[^>]*)?>[\s\S]*?<\/w:tc>/g, (tcXml) => {
              if (cIdx++ !== op.colIndex) return tcXml;
              updated = true;
              replacements += 1;
              const tcPrMatch = tcXml.match(/<w:tcPr(?:\s[^>]*)?>[\s\S]*?<\/w:tcPr>/);
              const tcPr = tcPrMatch?.[0] ?? "";
              return `<w:tc>${tcPr}${buildPlainParagraphXml(op.text)}</w:tc>`;
            });
          });
        });
        if (!updated) {
          warnings.push(`Table cell (${op.tableIndex}, ${op.rowIndex}, ${op.colIndex}) not found.`);
        }
        break;
      }
      case "append_table_row": {
        let tIdx = 0;
        let appended = false;
        docXml = docXml.replace(/<w:tbl(?:\s[^>]*)?>[\s\S]*?<\/w:tbl>/g, (tblXml) => {
          if (tIdx++ !== op.tableIndex) return tblXml;
          appended = true;
          replacements += 1;
          const cellsXml = op.cells
            .map((cellText) => `<w:tc>${buildPlainParagraphXml(cellText)}</w:tc>`)
            .join("");
          return tblXml.replace(/<\/w:tbl>/, `<w:tr>${cellsXml}</w:tr></w:tbl>`);
        });
        if (!appended) warnings.push(`Table index ${op.tableIndex} not found.`);
        break;
      }
      case "add_comment": {
        docXml = await addCommentToZip(
          zip,
          docXml,
          op.paragraphIndex,
          op.text,
          op.author ?? author,
          dateIso,
        );
        replacements += 1;
        break;
      }
    }
  }

  validateXmlWellFormed(docXml, "word/document.xml");
  zip.file("word/document.xml", docXml);
  const out = new Uint8Array(await zip.generateAsync({ type: "uint8array" }));
  return {
    bytes: out,
    replacements,
    redlines: listRedlinesInXml(docXml),
    warnings,
  };
}

export async function inspectDocx(bytes: Uint8Array): Promise<{
  readonly paragraphs: ReadonlyArray<{
    readonly index: number;
    readonly text: string;
    readonly style?: string;
  }>;
  readonly tableCount: number;
  readonly redlines: ReadonlyArray<DocxRedline>;
}> {
  const zip = await loadSafeZip(bytes);
  const docXml = await readZipTextSafe(zip, "word/document.xml");
  if (!docXml) return { paragraphs: [], tableCount: 0, redlines: [] };
  const paragraphs: Array<{ index: number; text: string; style?: string }> = [];
  let idx = 0;
  for (const m of docXml.matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g)) {
    const pXml = m[0];
    const style = pXml.match(/<w:pStyle w:val="([^"]+)"/)?.[1];
    const text = paragraphPlainText(pXml);
    paragraphs.push({ index: idx++, text, ...(style ? { style } : {}) });
  }
  const tableCount = (docXml.match(/<w:tbl(?:\s[^>]*)?>/g) ?? []).length;
  return {
    paragraphs,
    tableCount,
    redlines: listRedlinesInXml(docXml),
  };
}
