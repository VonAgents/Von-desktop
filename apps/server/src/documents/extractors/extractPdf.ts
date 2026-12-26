import type { FolderDocLocator } from "@von/contracts";
import { extractPdfPages } from "../../research/pageReader.ts";

export interface ExtractedDocUnit {
  readonly text: string;
  readonly locator: FolderDocLocator;
}

export async function extractPdfUnits(bytes: Uint8Array): Promise<ReadonlyArray<ExtractedDocUnit>> {
  const pdf = await extractPdfPages(bytes);
  const units: ExtractedDocUnit[] = [];
  for (const p of pdf.pages) {
    const trimmed = p.text.trim();
    if (!trimmed) continue;
    units.push({
      text: trimmed,
      locator: { page: p.page },
    });
  }
  return units;
}
