import type { PptxEditOp } from "@von/contracts";
import {
  escapeXml,
  loadSafeZip,
  readZipTextSafe,
  unescapeXml,
  validateXmlWellFormed,
} from "./officeSecurity.ts";

export interface PatchPptxResult {
  readonly bytes: Uint8Array;
  readonly changesApplied: number;
  readonly warnings: ReadonlyArray<string>;
}

function getSortedSlidePaths(zip: Awaited<ReturnType<typeof loadSafeZip>>): string[] {
  return Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = Number.parseInt(a.match(/slide(\d+)\.xml/i)?.[1] ?? "0", 10);
      const nb = Number.parseInt(b.match(/slide(\d+)\.xml/i)?.[1] ?? "0", 10);
      return na - nb;
    });
}

function extractDrawingRuns(pXml: string): Array<{
  fullStart: number;
  fullEnd: number;
  text: string;
  rPrXml: string;
}> {
  const spans: Array<{ fullStart: number; fullEnd: number; text: string; rPrXml: string }> = [];
  for (const m of pXml.matchAll(/<a:r(?:\s[^>]*)?>([\s\S]*?)<\/a:r>/g)) {
    const inner = m[1] ?? "";
    const rPrXml = inner.match(/<a:rPr(?:\s[^>]*)?(?:\/>|>[\s\S]*?<\/a:rPr>)/)?.[0] ?? "";
    const tMatch = inner.match(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/);
    if (!tMatch) continue;
    spans.push({
      fullStart: m.index ?? 0,
      fullEnd: (m.index ?? 0) + m[0].length,
      text: unescapeXml(tMatch[1] ?? ""),
      rPrXml,
    });
  }
  return spans;
}

function replaceTextInDrawingParagraph(
  pXml: string,
  search: string,
  replace: string,
  matchAll: boolean,
  caseSensitive: boolean,
): { xml: string; count: number } {
  const spans = extractDrawingRuns(pXml);
  if (spans.length === 0) return { xml: pXml, count: 0 };

  const combined = spans.map((s) => s.text).join("");
  const haystack = caseSensitive ? combined : combined.toLowerCase();
  const needle = caseSensitive ? search : search.toLowerCase();
  if (!needle) return { xml: pXml, count: 0 };

  const matches: Array<{ start: number; end: number }> = [];
  let cursor = 0;
  for (;;) {
    const idx = haystack.indexOf(needle, cursor);
    if (idx < 0) break;
    matches.push({ start: idx, end: idx + needle.length });
    if (!matchAll) break;
    cursor = idx + Math.max(1, needle.length);
  }
  if (matches.length === 0) return { xml: pXml, count: 0 };

  let resultXml = pXml;
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const match = matches[i]!;
    const currentSpans = extractDrawingRuns(resultXml);
    const map: Array<{ spanIdx: number; offset: number }> = [];
    currentSpans.forEach((s, si) => {
      for (let oi = 0; oi < s.text.length; oi += 1) map.push({ spanIdx: si, offset: oi });
    });
    const startPos = map[match.start];
    const endPos = map[match.end - 1];
    if (!startPos || !endPos) continue;
    const first = currentSpans[startPos.spanIdx]!;
    const last = currentSpans[endPos.spanIdx]!;
    const prefix = first.text.slice(0, startPos.offset);
    const suffix = last.text.slice(endPos.offset + 1);
    const nextText = prefix + replace + suffix;
    const replacementRun = `<a:r>${first.rPrXml}<a:t>${escapeXml(nextText)}</a:t></a:r>`;
    resultXml =
      resultXml.slice(0, first.fullStart) + replacementRun + resultXml.slice(last.fullEnd);
  }
  return { xml: resultXml, count: matches.length };
}

/**
 * Losslessly patches an existing `.pptx` deck via `jszip` + targeted slide XML edits,
 * preserving slide masters, layouts, themes, fonts, and embedded images.
 */
export async function patchPptx(
  originalBytes: Uint8Array,
  ops: ReadonlyArray<PptxEditOp>,
): Promise<PatchPptxResult> {
  const zip = await loadSafeZip(originalBytes);
  const warnings: string[] = [];
  let changesApplied = 0;

  for (const op of ops) {
    const slidePaths = getSortedSlidePaths(zip);
    switch (op.op) {
      case "replace_text": {
        const targets = op.slideIndex
          ? slidePaths.filter((p) => p.endsWith(`/slide${op.slideIndex}.xml`))
          : slidePaths;
        for (const slidePath of targets) {
          const xml = await readZipTextSafe(zip, slidePath);
          if (!xml) continue;
          const updated = xml.replace(/<a:p(?:\s[^>]*)?>[\s\S]*?<\/a:p>/g, (pXml) => {
            const res = replaceTextInDrawingParagraph(
              pXml,
              op.search,
              op.replace,
              op.matchAll ?? true,
              op.caseSensitive ?? true,
            );
            changesApplied += res.count;
            return res.xml;
          });
          validateXmlWellFormed(updated, slidePath);
          zip.file(slidePath, updated);
        }
        break;
      }
      case "set_shape_text": {
        const slidePath = `ppt/slides/slide${op.slideIndex}.xml`;
        const xml = await readZipTextSafe(zip, slidePath);
        if (!xml) {
          warnings.push(`Slide ${op.slideIndex} not found.`);
          break;
        }
        let found = false;
        const updated = xml.replace(/<p:sp(?:\s[^>]*)?>[\s\S]*?<\/p:sp>/g, (spXml) => {
          const idMatch = spXml.match(/<p:cNvPr\b[^>]*\bid="([^"]+)"/);
          const nameMatch = spXml.match(/<p:cNvPr\b[^>]*\bname="([^"]+)"/);
          const matchesId = op.shapeId !== undefined && idMatch?.[1] === op.shapeId;
          const matchesName =
            op.shapeName !== undefined &&
            nameMatch?.[1]?.toLowerCase() === op.shapeName.toLowerCase();
          if (!matchesId && !matchesName) return spXml;
          found = true;
          changesApplied += 1;
          const rPr = spXml.match(/<a:rPr(?:\s[^>]*)?(?:\/>|>[\s\S]*?<\/a:rPr>)/)?.[0] ?? "";
          const newBody = `<a:p><a:r>${rPr}<a:t>${escapeXml(op.text)}</a:t></a:r></a:p>`;
          return spXml.replace(
            /(<p:txBody(?:\s[^>]*)?>[\s\S]*?<a:lstStyle[^>]*\/?>)[\s\S]*?(<\/p:txBody>)/,
            `$1${newBody}$2`,
          );
        });
        if (!found) {
          warnings.push(
            `Shape ${op.shapeId ?? op.shapeName ?? "?"} not found on slide ${op.slideIndex}.`,
          );
        } else {
          validateXmlWellFormed(updated, slidePath);
          zip.file(slidePath, updated);
        }
        break;
      }
      case "set_speaker_notes": {
        const notesPath = `ppt/notesSlides/notesSlide${op.slideIndex}.xml`;
        const existingNotes = await readZipTextSafe(zip, notesPath);
        if (existingNotes) {
          const rPr =
            existingNotes.match(/<a:rPr(?:\s[^>]*)?(?:\/>|>[\s\S]*?<\/a:rPr>)/)?.[0] ?? "";
          const updated = existingNotes.replace(
            /(<p:txBody(?:\s[^>]*)?>[\s\S]*?<a:lstStyle[^>]*\/?>)[\s\S]*?(<\/p:txBody>)/,
            `$1<a:p><a:r>${rPr}<a:t>${escapeXml(op.notes)}</a:t></a:r></a:p>$2`,
          );
          validateXmlWellFormed(updated, notesPath);
          zip.file(notesPath, updated);
          changesApplied += 1;
        } else {
          // Create a minimal notes slide XML linked to slideN.xml
          const newNotesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes Placeholder"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>${escapeXml(op.notes)}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>`;
          validateXmlWellFormed(newNotesXml, notesPath);
          zip.file(notesPath, newNotesXml);
          const ctXml = await readZipTextSafe(zip, "[Content_Types].xml");
          if (ctXml && !ctXml.includes(`/ppt/notesSlides/notesSlide${op.slideIndex}.xml`)) {
            zip.file(
              "[Content_Types].xml",
              ctXml.replace(
                "</Types>",
                `<Override PartName="/ppt/notesSlides/notesSlide${op.slideIndex}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/></Types>`,
              ),
            );
          }
          changesApplied += 1;
        }
        break;
      }
      case "update_table_cell": {
        const slidePath = `ppt/slides/slide${op.slideIndex}.xml`;
        const xml = await readZipTextSafe(zip, slidePath);
        if (!xml) {
          warnings.push(`Slide ${op.slideIndex} not found.`);
          break;
        }
        let tIdx = 0;
        let updated = false;
        const nextXml = xml.replace(/<a:tbl(?:\s[^>]*)?>[\s\S]*?<\/a:tbl>/g, (tblXml) => {
          if (tIdx++ !== op.tableIndex) return tblXml;
          let rIdx = 0;
          return tblXml.replace(/<a:tr(?:\s[^>]*)?>[\s\S]*?<\/a:tr>/g, (trXml) => {
            if (rIdx++ !== op.rowIndex) return trXml;
            let cIdx = 0;
            return trXml.replace(/<a:tc(?:\s[^>]*)?>[\s\S]*?<\/a:tc>/g, (tcXml) => {
              if (cIdx++ !== op.colIndex) return tcXml;
              updated = true;
              changesApplied += 1;
              const rPr = tcXml.match(/<a:rPr(?:\s[^>]*)?(?:\/>|>[\s\S]*?<\/a:rPr>)/)?.[0] ?? "";
              return tcXml.replace(
                /(<a:txBody(?:\s[^>]*)?>[\s\S]*?<a:lstStyle[^>]*\/?>)[\s\S]*?(<\/a:txBody>)/,
                `$1<a:p><a:r>${rPr}<a:t>${escapeXml(op.text)}</a:t></a:r></a:p>$2`,
              );
            });
          });
        });
        if (!updated) {
          warnings.push(
            `Table cell (${op.tableIndex}, ${op.rowIndex}, ${op.colIndex}) not found on slide ${op.slideIndex}.`,
          );
        } else {
          validateXmlWellFormed(nextXml, slidePath);
          zip.file(slidePath, nextXml);
        }
        break;
      }
      case "duplicate_slide": {
        const srcPath = `ppt/slides/slide${op.slideIndex}.xml`;
        const srcXml = await readZipTextSafe(zip, srcPath);
        if (!srcXml) {
          warnings.push(`Slide ${op.slideIndex} not found to duplicate.`);
          break;
        }
        const maxNum = Math.max(
          0,
          ...slidePaths.map((p) => Number.parseInt(p.match(/slide(\d+)\.xml/i)?.[1] ?? "0", 10)),
        );
        const newNum = maxNum + 1;
        const dstPath = `ppt/slides/slide${newNum}.xml`;
        zip.file(dstPath, srcXml);
        const srcRels = await readZipTextSafe(
          zip,
          `ppt/slides/_rels/slide${op.slideIndex}.xml.rels`,
        );
        if (srcRels) {
          zip.file(`ppt/slides/_rels/slide${newNum}.xml.rels`, srcRels);
        }
        const ctXml = await readZipTextSafe(zip, "[Content_Types].xml");
        if (ctXml) {
          zip.file(
            "[Content_Types].xml",
            ctXml.replace(
              "</Types>",
              `<Override PartName="/ppt/slides/slide${newNum}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>`,
            ),
          );
        }
        const presXml = await readZipTextSafe(zip, "ppt/presentation.xml");
        const presRels = await readZipTextSafe(zip, "ppt/_rels/presentation.xml.rels");
        if (presXml && presRels) {
          let maxRid = 0;
          for (const m of presRels.matchAll(/Id="rId(\d+)"/g)) {
            const n = Number.parseInt(m[1] ?? "0", 10);
            if (n > maxRid) maxRid = n;
          }
          const newRid = `rId${maxRid + 1}`;
          let maxSldId = 256;
          for (const m of presXml.matchAll(/<p:sldId\s+id="(\d+)"/g)) {
            const n = Number.parseInt(m[1] ?? "256", 10);
            if (n >= maxSldId) maxSldId = n + 1;
          }
          zip.file(
            "ppt/_rels/presentation.xml.rels",
            presRels.replace(
              "</Relationships>",
              `<Relationship Id="${newRid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${newNum}.xml"/></Relationships>`,
            ),
          );
          zip.file(
            "ppt/presentation.xml",
            presXml.replace(
              "</p:sldIdLst>",
              `<p:sldId id="${maxSldId}" r:id="${newRid}"/></p:sldIdLst>`,
            ),
          );
        }
        changesApplied += 1;
        break;
      }
      case "reorder_slides": {
        const presXml = await readZipTextSafe(zip, "ppt/presentation.xml");
        if (!presXml) break;
        const sldIdMatches = [...presXml.matchAll(/<p:sldId\b[^>]*\/>/g)].map((m) => m[0]);
        if (sldIdMatches.length === 0) break;
        const reordered: string[] = [];
        for (const oneBased of op.order) {
          const entry = sldIdMatches[oneBased - 1];
          if (entry && !reordered.includes(entry)) reordered.push(entry);
        }
        for (const entry of sldIdMatches) {
          if (!reordered.includes(entry)) reordered.push(entry);
        }
        const nextPres = presXml.replace(
          /<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>/,
          `<p:sldIdLst>${reordered.join("")}</p:sldIdLst>`,
        );
        validateXmlWellFormed(nextPres, "ppt/presentation.xml");
        zip.file("ppt/presentation.xml", nextPres);
        changesApplied += 1;
        break;
      }
      case "delete_slide": {
        const target = `ppt/slides/slide${op.slideIndex}.xml`;
        if (!zip.file(target)) {
          warnings.push(`Slide ${op.slideIndex} not found.`);
          break;
        }
        zip.remove(target);
        zip.remove(`ppt/slides/_rels/slide${op.slideIndex}.xml.rels`);
        const presRels = await readZipTextSafe(zip, "ppt/_rels/presentation.xml.rels");
        const presXml = await readZipTextSafe(zip, "ppt/presentation.xml");
        if (presRels && presXml) {
          const ridMatch = presRels.match(
            new RegExp(`Id="(rId\\d+)"[^>]*Target="slides/slide${op.slideIndex}\\.xml"`),
          );
          if (ridMatch?.[1]) {
            const rid = ridMatch[1];
            zip.file(
              "ppt/presentation.xml",
              presXml.replace(new RegExp(`<p:sldId\\b[^>]*r:id="${rid}"[^>]*/>`), ""),
            );
          }
        }
        changesApplied += 1;
        break;
      }
    }
  }

  const out = new Uint8Array(await zip.generateAsync({ type: "uint8array" }));
  return { bytes: out, changesApplied, warnings };
}

export async function inspectPptx(bytes: Uint8Array): Promise<{
  readonly slides: ReadonlyArray<{
    readonly index: number;
    readonly shapes: ReadonlyArray<{
      readonly id: string;
      readonly name: string;
      readonly text: string;
    }>;
    readonly notes: string;
  }>;
}> {
  const zip = await loadSafeZip(bytes);
  const slidePaths = getSortedSlidePaths(zip);
  const slides: Array<{
    index: number;
    shapes: Array<{ id: string; name: string; text: string }>;
    notes: string;
  }> = [];

  for (const slidePath of slidePaths) {
    const idx = Number.parseInt(slidePath.match(/slide(\d+)\.xml/i)?.[1] ?? "0", 10);
    const xml = await readZipTextSafe(zip, slidePath);
    if (!xml) continue;
    const shapes: Array<{ id: string; name: string; text: string }> = [];
    for (const sp of xml.matchAll(/<p:sp(?:\s[^>]*)?>[\s\S]*?<\/p:sp>/g)) {
      const spXml = sp[0];
      const id = spXml.match(/<p:cNvPr\b[^>]*\bid="([^"]+)"/)?.[1] ?? "";
      const name = spXml.match(/<p:cNvPr\b[^>]*\bname="([^"]+)"/)?.[1] ?? "";
      const texts = [...spXml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((t) =>
        unescapeXml(t[1] ?? ""),
      );
      if (texts.length > 0 || name) {
        shapes.push({ id, name, text: texts.join(" ").trim() });
      }
    }
    const notesXml = await readZipTextSafe(zip, `ppt/notesSlides/notesSlide${idx}.xml`);
    const notes = notesXml
      ? [...notesXml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)]
          .map((t) => unescapeXml(t[1] ?? ""))
          .join(" ")
          .trim()
      : "";
    slides.push({ index: idx, shapes, notes });
  }
  return { slides };
}
