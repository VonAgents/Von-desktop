import { loadSafeZip, readZipTextSafe, unescapeXml } from "../officeSecurity.ts";
import type { ExtractedDocUnit } from "./extractPdf.ts";

export async function extractPptxUnits(
  bytes: Uint8Array,
): Promise<ReadonlyArray<ExtractedDocUnit>> {
  const zip = await loadSafeZip(bytes);
  const slidePaths = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = Number.parseInt(a.match(/slide(\d+)\.xml/i)?.[1] ?? "0", 10);
      const nb = Number.parseInt(b.match(/slide(\d+)\.xml/i)?.[1] ?? "0", 10);
      return na - nb;
    });

  const units: ExtractedDocUnit[] = [];
  for (const slidePath of slidePaths) {
    const slideNum = Number.parseInt(slidePath.match(/slide(\d+)\.xml/i)?.[1] ?? "0", 10);
    const xml = await readZipTextSafe(zip, slidePath);
    if (!xml) continue;
    const texts = [...xml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)]
      .map((m) => unescapeXml(m[1] ?? "").trim())
      .filter(Boolean);
    const notesXml = await readZipTextSafe(zip, `ppt/notesSlides/notesSlide${slideNum}.xml`);
    const notesTexts = notesXml
      ? [...notesXml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)]
          .map((m) => unescapeXml(m[1] ?? "").trim())
          .filter(Boolean)
      : [];
    const combined = [
      ...texts,
      ...(notesTexts.length > 0 ? [`Speaker notes: ${notesTexts.join(" ")}`] : []),
    ].join("\n");
    if (combined.trim()) {
      units.push({
        text: combined.trim(),
        locator: { slide: slideNum },
      });
    }
  }
  return units;
}
