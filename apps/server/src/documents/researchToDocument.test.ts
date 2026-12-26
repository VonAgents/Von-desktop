import type { ResearchRunRecord } from "@von/contracts";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import PptxGenJS from "pptxgenjs";
import { describe, expect, it } from "vite-plus/test";
import { extractBrandTemplateFromOfficeBytes } from "./BrandTemplateService.ts";
import { exportResearchRun } from "./researchToDocument.ts";
import { verifySpreadsheet } from "./spreadsheetVerify.ts";

function makeSampleRun(): ResearchRunRecord {
  return {
    runId: "res_test_1",
    projectId: "proj-1",
    threadId: "thread-1",
    query: "Vector database pricing 2026",
    depth: "deep",
    scope: "web",
    status: "completed",
    budget: {
      maxRounds: 8,
      maxUniquePages: 80,
      maxWallClockMs: 1_800_000,
      maxTokensPerRun: 600_000,
      maxFailuresPerHost: 2,
      maxConcurrency: 4,
      staleThresholdMonths: 18,
    },
    rubric: [
      {
        id: "r1",
        question: "Pricing comparison across providers",
        requiredEvidence: "quantitative",
        minIndependentSources: 2,
        status: "satisfied",
        supportingSourceIndices: [1, 2],
      },
    ],
    rounds: [],
    sources: [
      {
        index: 1,
        title: "AcmeVec Pricing",
        url: "https://acmevec.dev/pricing",
        domain: "acmevec.dev",
        snippet: "Starter tier is $25/mo with 1M vectors.",
        untrusted: true,
        fetchedFullText: true,
        publishedDate: "2026-10-01",
        authorityScore: 0.9,
        sourceTier: "official",
        passages: [{ id: "p1", text: "Starter tier is $25/mo with 1M vectors." }],
      },
      {
        index: 2,
        title: "Benchmark Study",
        url: "https://arxiv.org/abs/2605.12345",
        domain: "arxiv.org",
        snippet: "Latency averaged 12 ms at p95.",
        untrusted: true,
        fetchedFullText: true,
        publishedDate: "2026-05-12",
        authorityScore: 0.95,
        sourceTier: "academic",
        passages: [{ id: "p1", text: "Latency averaged 12 ms at p95 across 1M vectors." }],
      },
    ],
    claims: [],
    auditIssues: [],
    scorecard: {
      claimsAudited: 2,
      multiSourceVerified: 2,
      singleSourceFlagged: 0,
      conflictsFound: 0,
      unresolvedGaps: 0,
      criticalDefectsOpen: 0,
      warningCount: 0,
      repairLoopsRun: 0,
      spamRejected: 1,
      primarySourcesCount: 2,
      secondarySourcesCount: 0,
    },
    answerMarkdown: "# Vector database pricing 2026\n\nStarter tier is $25/mo [1].",
    startedAt: "2026-12-26T00:00:00Z",
    updatedAt: "2026-12-26T00:05:00Z",
    completedAt: "2026-12-26T00:05:00Z",
  };
}

describe("Phase 4: Brand templates & Research-to-Document export", () => {
  it("extracts a brand palette & font from a .pptx theme and applies it to exported docs", async () => {
    const PptxCtor = PptxGenJS as unknown as new () => {
      addSlide: () => { addText: (t: string, o: object) => void };
      write: (o: { outputType: "nodebuffer" }) => Promise<Buffer>;
    };
    const pptx = new PptxCtor();
    pptx.addSlide().addText("Brand Deck", { x: 1, y: 1, w: 4, h: 1 });
    const rawPptx = new Uint8Array(await pptx.write({ outputType: "nodebuffer" }));

    const brand = await extractBrandTemplateFromOfficeBytes(rawPptx, "Acme Brand");
    expect(brand.primaryColor).toMatch(/^#[0-9A-F]{6}$/);
    expect(brand.fontFamily.length).toBeGreaterThan(0);

    const run = makeSampleRun();
    const customBrand = { ...brand, primaryColor: "#0F766E", fontFamily: "Georgia" };

    const docx = await exportResearchRun({
      run,
      format: "docx",
      fileName: "pricing-report",
      brandTemplate: customBrand,
    });
    const docxZip = await JSZip.loadAsync(docx);
    const docXml = await docxZip.file("word/document.xml")!.async("string");
    expect(docXml).toContain("0F766E");
    expect(docXml).toContain("Sources &amp; Verification");
    expect(docXml).toContain("acmevec.dev");

    // PPTX
    const deck = await exportResearchRun({
      run,
      format: "pptx",
      fileName: "pricing-deck",
      brandTemplate: customBrand,
    });
    const deckZip = await JSZip.loadAsync(deck);
    const allSlideXml = (
      await Promise.all(
        Object.keys(deckZip.files)
          .filter((n) => /^ppt\/slides\/slide\d+\.xml$/i.test(n))
          .map((n) => deckZip.file(n)!.async("string")),
      )
    ).join("\n");
    expect(allSlideXml).toContain("0F766E");
    expect(allSlideXml).toContain("Sources:");
    expect(allSlideXml).toContain("References");

    // XLSX (must pass Phase 2 formula verification with zero errors!)
    const xlsx = await exportResearchRun({
      run,
      format: "xlsx",
      fileName: "pricing-sheet",
      brandTemplate: customBrand,
    });
    const check = await verifySpreadsheet(xlsx);
    expect(check.verification.ok).toBe(true);
    expect(check.verification.errorCount).toBe(0);
    expect(check.calculatedValues.get("Summary!B2")).toBe(2);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsx.buffer as ArrayBuffer);
    expect(wb.getWorksheet("Sources")).toBeDefined();
    expect(wb.getWorksheet("Summary")).toBeDefined();

    const pdf = await exportResearchRun({
      run,
      format: "pdf",
      fileName: "pricing-report",
      brandTemplate: customBrand,
    });
    expect(new TextDecoder().decode(pdf.subarray(0, 5))).toBe("%PDF-");

    const md = await exportResearchRun({ run, format: "md", fileName: "pricing-report" });
    expect(new TextDecoder().decode(md)).toContain("Starter tier is $25/mo");
  });
});
