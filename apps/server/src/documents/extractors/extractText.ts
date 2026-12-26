import type { ExtractedDocUnit } from "./extractPdf.ts";

const LINES_PER_CHUNK = 40;

export function extractTextUnits(
  rawText: string,
  format: "md" | "csv" | "txt" | "html",
): ReadonlyArray<ExtractedDocUnit> {
  let text = rawText;
  if (format === "html") {
    text = rawText
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/[ \t]+/g, " ");
  }
  const lines = text.split(/\r?\n/);
  const units: ExtractedDocUnit[] = [];
  let currentHeading: string | undefined;
  let chunkLines: string[] = [];
  let lineStart = 1;

  const flush = (lineEnd: number) => {
    const joined = chunkLines.join("\n").trim();
    if (!joined) {
      chunkLines = [];
      return;
    }
    units.push({
      text: joined,
      locator: {
        lineStart,
        lineEnd,
        ...(currentHeading ? { heading: currentHeading } : {}),
      },
    });
    chunkLines = [];
  };

  lines.forEach((line, i) => {
    const lineNum = i + 1;
    if (format === "md") {
      const h = line.match(/^(#{1,4})\s+(.+)$/);
      if (h?.[2]) {
        if (chunkLines.length > 0) flush(lineNum - 1);
        currentHeading = h[2].trim();
        lineStart = lineNum;
        chunkLines.push(line);
        return;
      }
    }
    if (chunkLines.length === 0) lineStart = lineNum;
    chunkLines.push(line);
    if (chunkLines.length >= LINES_PER_CHUNK) flush(lineNum);
  });
  flush(lines.length);
  return units;
}
