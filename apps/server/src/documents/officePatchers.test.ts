// @effect-diagnostics nodeBuiltinImport:off -- Creates temp directory for atomic write and path confinement tests.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import {
  Document,
  Header,
  Footer,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
} from "docx";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import PptxGenJS from "pptxgenjs";
import { describe, expect, it } from "vite-plus/test";
import {
  assertPathWithinRoot,
  atomicWriteFile,
  loadSafeZip,
  validateXmlWellFormed,
} from "./officeSecurity.ts";
import { applyDocxRedlineAction, inspectDocx, listDocxRedlines, patchDocx } from "./patchDocx.ts";
import { inspectPptx, patchPptx } from "./patchPptx.ts";
import { inspectXlsx, patchXlsx } from "./patchXlsx.ts";

async function makeStyledDocxWithSplitRuns(): Promise<Uint8Array> {
  const doc = new Document({
    sections: [
      {
        headers: { default: new Header({ children: [new Paragraph("Acme Corp Confidential")] }) },
        footers: { default: new Footer({ children: [new Paragraph("Page Footer 2026")] }) },
        children: [
          new Paragraph({
            children: [
              new TextRun({ text: "Annual ", bold: true, color: "112233" }),
              new TextRun({ text: "revenue target", italics: true, color: "112233" }),
              new TextRun({ text: " is $10M." }),
            ],
          }),
          new Table({
            rows: [
              new TableRow({
                children: [
                  new TableCell({ children: [new Paragraph("Metric")] }),
                  new TableCell({ children: [new Paragraph("Value")] }),
                ],
              }),
              new TableRow({
                children: [
                  new TableCell({ children: [new Paragraph("ARR")] }),
                  new TableCell({ children: [new Paragraph("$10M")] }),
                ],
              }),
            ],
          }),
        ],
      },
    ],
  });
  return new Uint8Array(await Packer.toBuffer(doc));
}

describe("Phase 3: Lossless Office patchers & security", () => {
  it("patches .docx cross-run text, tables, headers, comments, and preserves formatting", async () => {
    const original = await makeStyledDocxWithSplitRuns();
    const patched = await patchDocx(original, [
      { op: "replace_text", search: "Annual revenue target", replace: "FY27 revenue goal" },
      { op: "replace_text", search: "Acme Corp", replace: "Von Labs", scope: "headers" },
      { op: "update_table_cell", tableIndex: 0, rowIndex: 1, colIndex: 1, text: "$15M" },
      { op: "add_comment", paragraphIndex: 0, text: "Confirmed with Finance", author: "Reviewer" },
    ]);

    expect(patched.replacements).toBe(4);
    const inspected = await inspectDocx(patched.bytes);
    expect(inspected.paragraphs[0]?.text).toContain("FY27 revenue goal is $10M.");
    expect(inspected.tableCount).toBe(1);

    const zip = await JSZip.loadAsync(patched.bytes);
    expect(zip.file("word/comments.xml")).not.toBeNull();
    expect(await zip.file("word/comments.xml")!.async("string")).toContain(
      "Confirmed with Finance",
    );
    expect(await zip.file("word/header1.xml")!.async("string")).toContain("Von Labs");
    expect(await zip.file("word/footer1.xml")!.async("string")).toContain("Page Footer 2026");
  });

  it("emits real Word <w:ins>/<w:del> Track Changes and supports Accept & Reject", async () => {
    const original = await makeStyledDocxWithSplitRuns();
    const redlined = await patchDocx(
      original,
      [{ op: "replace_text", search: "$10M", replace: "$12.5M" }],
      { trackChanges: true, author: "Von", dateIso: "2026-12-26T00:00:00Z" },
    );

    const list = await listDocxRedlines(redlined.bytes);
    // "$10M" appeared in both the opening paragraph and the ARR table cell (2 del + 2 ins = 4)
    expect(list.length).toBe(4);
    expect(list.some((r) => r.kind === "delete" && r.text === "$10M")).toBe(true);
    expect(list.some((r) => r.kind === "insert" && r.text === "$12.5M")).toBe(true);

    // Accept all -> final text has $12.5M and no $10M
    const accepted = await applyDocxRedlineAction(redlined.bytes, "accept", "all");
    expect(accepted.remainingRedlines.length).toBe(0);
    const accInspected = await inspectDocx(accepted.bytes);
    expect(accInspected.paragraphs[0]?.text).toContain("$12.5M");
    expect(accInspected.paragraphs[0]?.text).not.toContain("$10M");

    // Reject all -> restores exact original $10M
    const rejected = await applyDocxRedlineAction(redlined.bytes, "reject", "all");
    expect(rejected.remainingRedlines.length).toBe(0);
    const rejInspected = await inspectDocx(rejected.bytes);
    expect(rejInspected.paragraphs[0]?.text).toContain("$10M");
    expect(rejInspected.paragraphs[0]?.text).not.toContain("$12.5M");
  });

  it("patches .xlsx losslessly with formulas, styles, diff highlights, and verification", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Plan");
    ws.addRow(["Item", "Cost"]);
    ws.addRow(["Servers", 100]);
    ws.addRow(["Storage", 50]);
    ws.addRow(["Total", { formula: "SUM(B2:B3)" }]);
    const orig = new Uint8Array(await wb.xlsx.writeBuffer());

    const patched = await patchXlsx(orig, [
      { op: "set_cell", sheet: "Plan", cell: "B2", value: 200, bold: true },
      { op: "auto_format_column_widths", sheet: "Plan" },
    ]);

    expect(patched.verification.ok).toBe(true);
    expect(
      patched.changes.some((c) => c.cell === "B2" && c.before === 100 && c.after === 200),
    ).toBe(true);
    const info = await inspectXlsx(patched.bytes);
    expect(info.sheets[0]?.name).toBe("Plan");
    expect(info.sheets[0]?.formulaCount).toBe(1);
  });

  it("patches .pptx slides, speaker notes, and duplicates slides while keeping theme", async () => {
    const PptxCtor = PptxGenJS as unknown as new () => {
      layout: string;
      addSlide: () => {
        addText: (text: string, opts: object) => void;
        addNotes: (notes: string) => void;
      };
      write: (opts: { outputType: "nodebuffer" }) => Promise<Buffer>;
    };
    const pptx = new PptxCtor();
    pptx.layout = "LAYOUT_16x9";
    const s1 = pptx.addSlide();
    s1.addText("Q4 Strategy Review", { x: 1, y: 1, w: 6, h: 1, fontSize: 24 });
    s1.addNotes("Initial notes");
    const orig = new Uint8Array(await pptx.write({ outputType: "nodebuffer" }));

    const patched = await patchPptx(orig, [
      { op: "replace_text", search: "Q4 Strategy", replace: "FY27 Strategy" },
      { op: "set_speaker_notes", slideIndex: 1, notes: "Updated presenter notes" },
      { op: "duplicate_slide", slideIndex: 1 },
    ]);

    expect(patched.changesApplied).toBe(3);
    const inspected = await inspectPptx(patched.bytes);
    expect(inspected.slides.length).toBe(2);
    expect(inspected.slides[0]?.shapes.some((s) => s.text.includes("FY27 Strategy Review"))).toBe(
      true,
    );
    expect(inspected.slides[0]?.notes).toContain("Updated presenter notes");
    // Theme untouched
    const zip = await JSZip.loadAsync(patched.bytes);
    expect(zip.file("ppt/theme/theme1.xml")).not.toBeNull();
  });

  it("enforces XML well-formedness, XXE blocking, ZIP limits, path confinement, and atomic writes", async () => {
    expect(() => validateXmlWellFormed('<!DOCTYPE foo [<!ENTITY xxe "boom">]><r/>')).toThrow(
      /entity/i,
    );
    expect(() => validateXmlWellFormed("<unclosed>")).toThrow(/well-formed/i);

    // ZIP entry count limit
    const zip = new JSZip();
    for (let i = 0; i < 12; i += 1) zip.file(`f${i}.txt`, "hi");
    const zipBytes = new Uint8Array(await zip.generateAsync({ type: "uint8array" }));
    await expect(loadSafeZip(zipBytes, { maxEntries: 5 })).rejects.toThrow(/too many entries/i);

    // Path confinement + atomic write
    const tmp = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "von-office-sec-"));
    try {
      await expect(assertPathWithinRoot(tmp, "../outside.docx")).rejects.toThrow(/escapes/i);
      const safeFile = await assertPathWithinRoot(tmp, "ok.txt");
      const res = await atomicWriteFile(safeFile, new TextEncoder().encode("hello"));
      expect(res.ok).toBe(true);
      expect(await NodeFSP.readFile(safeFile, "utf8")).toBe("hello");
    } finally {
      await NodeFSP.rm(tmp, { recursive: true, force: true });
    }
  });
});
