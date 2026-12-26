import ExcelJS from "exceljs";
import { describe, expect, it } from "vite-plus/test";
import { diffWorkbooks } from "./spreadsheetDiff.ts";
import { verifySpreadsheet } from "./spreadsheetVerify.ts";

describe("spreadsheetVerify & spreadsheetDiff (Phase 2)", () => {
  it("evaluates formulas via @betteroffice/xlsx WASM and writes cached values back", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Budget");
    ws.addRow(["Item", "Amount", "Flag"]);
    ws.addRow(["Hosting", 120, { formula: 'IF(B2>100,"High","Low")' }]);
    ws.addRow(["Domain", 20, { formula: 'IF(B3>100,"High","Low")' }]);
    ws.addRow(["Total", { formula: "SUM(B2:B3)" }, ""]);
    const raw = new Uint8Array(await wb.xlsx.writeBuffer());

    const result = await verifySpreadsheet(raw);
    expect(result.verification.engine).toBe("betteroffice_wasm");
    expect(result.verification.ok).toBe(true);
    expect(result.verification.errorCount).toBe(0);
    expect(result.calculatedValues.get("Budget!B4")).toBe(140);
    expect(result.calculatedValues.get("Budget!C2")).toBe("High");
    expect(result.calculatedValues.get("Budget!C3")).toBe("Low");

    // Verify cached value persisted into returned bytes
    const reloaded = new ExcelJS.Workbook();
    await reloaded.xlsx.load(result.cachedBytes.buffer as ArrayBuffer);
    const totalCell = reloaded.getWorksheet("Budget")!.getCell("B4").value;
    expect(totalCell).toMatchObject({ formula: "SUM(B2:B3)", result: 140 });
  });

  it("catches #DIV/0!, #NAME?, and circular reference errors with exact cell addresses", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Errors");
    ws.addRow(["Label", "Value"]);
    ws.addRow(["DivZero", { formula: "1/0" }]);
    ws.addRow(["UnknownFn", { formula: "TOTALLY_FAKE_FN(42)" }]);
    ws.addRow(["CycleA", { formula: "B5+1" }]);
    ws.addRow(["CycleB", { formula: "B4+1" }]);
    ws.addRow(["Total", 999]); // hardcoded total warning
    const raw = new Uint8Array(await wb.xlsx.writeBuffer());

    const result = await verifySpreadsheet(raw);
    expect(result.verification.ok).toBe(false);
    expect(result.verification.errorCount).toBeGreaterThanOrEqual(2);
    expect(result.verification.issues.some((i) => i.code === "#DIV/0!" && i.cell === "B2")).toBe(
      true,
    );
    expect(result.verification.issues.some((i) => i.code === "#NAME?" && i.cell === "B3")).toBe(
      true,
    );
    expect(result.verification.issues.some((i) => i.code === "#CYCLE!")).toBe(true);
    expect(result.verification.issues.some((i) => i.code === "WARNING" && i.cell === "B6")).toBe(
      true,
    );
  });

  it("computes accurate cell-level diffs between workbooks", async () => {
    const makeWb = async (price: number, formula?: string) => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Sheet1");
      ws.addRow(["Item", "Price"]);
      ws.addRow(["Widget", formula ? { formula, result: price } : price]);
      return new Uint8Array(await wb.xlsx.writeBuffer());
    };
    const before = await makeWb(10);
    const after = await makeWb(25, "5*5");
    const diff = await diffWorkbooks(before, after);
    expect(diff.totalChanges).toBe(1);
    expect(diff.changes[0]).toMatchObject({
      sheet: "Sheet1",
      cell: "B2",
      before: 10,
      after: 25,
      formula: "=5*5",
    });
  });
});
