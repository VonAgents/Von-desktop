import { loadSafeZip, readZipTextSafe, unescapeXml } from "../officeSecurity.ts";
import type { ExtractedDocUnit } from "./extractPdf.ts";

function stripParagraphText(pXml: string): string {
  const parts = [
    ...pXml.matchAll(/<w:(?:t|delText)(?:\s[^>]*)?>([\s\S]*?)<\/w:(?:t|delText)>/g),
  ].map((m) => unescapeXml(m[1] ?? ""));
  return parts.join("").trim();
}

export async function extractDocxUnits(
  bytes: Uint8Array,
): Promise<ReadonlyArray<ExtractedDocUnit>> {
  const zip = await loadSafeZip(bytes);
  const xml = await readZipTextSafe(zip, "word/document.xml");
  if (!xml) return [];

  const units: ExtractedDocUnit[] = [];
  let currentHeading: string | undefined;
  let paragraphIndex = 0;

  for (const m of xml.matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g)) {
    const pXml = m[0];
    const text = stripParagraphText(pXml);
    const style = pXml.match(/<w:pStyle w:val="([^"]+)"/)?.[1];
    if (text) {
      if (style && /heading|title/i.test(style)) {
        currentHeading = text;
      }
      units.push({
        text,
        locator: {
          paragraphIndex,
          ...(currentHeading ? { heading: currentHeading } : {}),
        },
      });
    }
    paragraphIndex += 1;
  }
  return units;
}
