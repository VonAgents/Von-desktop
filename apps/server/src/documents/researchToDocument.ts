import type {
  BrandTemplate,
  BuildableDocumentFormat,
  DeckSlide,
  DocumentBlock,
  DocumentContent,
  DocumentTemplateId,
  ResearchRunRecord,
  SpreadsheetSheet,
} from "@von/contracts";
import { buildDocument } from "./buildDocument.ts";

/**
 * Grounded export from a verified `ResearchRunRecord` directly into `.docx`, `.pptx`, `.xlsx`,
 * `.pdf`, or `.md`. Because every URL, date, excerpt, and verification status comes directly
 * from the stored run record, citations cannot be hallucinated during export.
 */
export function researchRunToDocumentContent(
  run: ResearchRunRecord,
  options?: {
    readonly title?: string;
    readonly brandTemplate?: BrandTemplate;
  },
): DocumentContent {
  const title = options?.title?.trim() || `Research Report: ${run.query}`;
  const blocks: DocumentBlock[] = [];

  blocks.push({ type: "heading", level: 1, text: "Executive Summary" });
  const scorecardText = run.scorecard
    ? `${run.scorecard.claimsAudited} claims audited · ${run.scorecard.multiSourceVerified} multi-source verified · ${run.scorecard.conflictsFound} conflicts · ${run.scorecard.criticalDefectsOpen} critical defects.`
    : `${run.sources.length} sources gathered.`;
  blocks.push({ type: "paragraph", text: scorecardText });

  const slides: DeckSlide[] = [];
  for (const item of run.rubric) {
    const supporting = (item.supportingSourceIndices ?? [])
      .map((idx) => run.sources.find((s) => s.index === idx))
      .filter((s): s is NonNullable<typeof s> => s !== undefined);
    blocks.push({ type: "heading", level: 2, text: item.question });
    const bullets: string[] = [];
    for (const s of supporting.slice(0, 4)) {
      const excerpt = (s.passages?.[0]?.text ?? s.snippet)
        .slice(0, 220)
        .replace(/\s+/g, " ")
        .trim();
      bullets.push(
        `${s.title} (${s.domain}, ${s.publishedDate ?? "undated"}): ${excerpt} [${s.index}]`,
      );
    }
    if (bullets.length > 0) {
      blocks.push({ type: "bullets", items: [bullets[0]!, ...bullets.slice(1)] });
      slides.push({
        title: item.question.slice(0, 90),
        bullets: bullets.slice(0, 4).map((b) => b.slice(0, 180)),
        sourceIndices: supporting.slice(0, 4).map((s) => s.index),
      });
    } else {
      blocks.push({
        type: "paragraph",
        text: `Unverified gap: ${item.gapNote ?? "Insufficient independent authoritative evidence."}`,
      });
    }
  }

  // Comparison / Sources sheet for .xlsx exports with live formulas!
  const sourcesSheet: SpreadsheetSheet = {
    name: "Sources",
    columns: ["Index", "Title", "Domain", "Tier", "Published Date", "Authority", "URL", "Excerpt"],
    rows: run.sources.map((s) => [
      s.index,
      s.title,
      s.domain,
      s.sourceTier ?? "secondary",
      s.publishedDate ?? "undated",
      s.authorityScore !== undefined ? Number(s.authorityScore.toFixed(2)) : 0.5,
      s.url,
      (s.passages?.[0]?.text ?? s.snippet).slice(0, 240).replace(/\s+/g, " ").trim(),
    ]),
    formulas: run.sources.length > 0 ? [] : [],
  };
  const summarySheet: SpreadsheetSheet = {
    name: "Summary",
    columns: ["Metric", "Value"],
    rows: [
      ["Total Sources", null],
      ["Avg Authority", null],
      ["Min Authority", null],
      ["Max Authority", null],
      ["Claims Audited", run.scorecard?.claimsAudited ?? run.claims.length],
      ["Conflicts Found", run.scorecard?.conflictsFound ?? 0],
      ["Critical Defects", run.scorecard?.criticalDefectsOpen ?? 0],
    ],
    formulas:
      run.sources.length > 0
        ? [
            { row: 2, column: 2, formula: `=COUNTA(Sources!A2:A${run.sources.length + 1})` },
            { row: 3, column: 2, formula: `=AVERAGE(Sources!F2:F${run.sources.length + 1})` },
            { row: 4, column: 2, formula: `=MIN(Sources!F2:F${run.sources.length + 1})` },
            { row: 5, column: 2, formula: `=MAX(Sources!F2:F${run.sources.length + 1})` },
          ]
        : [],
  };

  return {
    title,
    subtitle: `Deep Research (${run.depth}) · ${run.sources.length} sources · ${run.completedAt?.slice(0, 10) ?? run.updatedAt.slice(0, 10)}`,
    blocks,
    sheets: [summarySheet, sourcesSheet],
    slides,
    archiveMembers: [],
    sources: [...run.sources],
    claims: [...run.claims],
    ...(options?.brandTemplate ? { brandTemplate: options.brandTemplate } : {}),
  };
}

export async function exportResearchRun(params: {
  readonly run: ResearchRunRecord;
  readonly format: Exclude<BuildableDocumentFormat, "html" | "zip" | "csv">;
  readonly fileName: string;
  readonly template?: DocumentTemplateId;
  readonly brandTemplate?: BrandTemplate;
  readonly title?: string;
}): Promise<Uint8Array> {
  if (params.format === "md") {
    return new Uint8Array(Buffer.from(params.run.answerMarkdown, "utf8"));
  }
  const content = researchRunToDocumentContent(params.run, {
    ...(params.title ? { title: params.title } : {}),
    ...(params.brandTemplate ? { brandTemplate: params.brandTemplate } : {}),
  });
  return buildDocument(
    {
      fileName: params.fileName,
      format: params.format,
      ...(params.template ? { template: params.template } : {}),
      content,
    },
    { readMember: async () => new Uint8Array(0) },
  );
}
