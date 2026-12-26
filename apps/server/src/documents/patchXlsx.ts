import ExcelJS from "exceljs";
import type { SpreadsheetCellChange, SpreadsheetVerification, XlsxEditOp } from "@von/contracts";
import { diffWorkbooks } from "./spreadsheetDiff.ts";
import { verifySpreadsheet } from "./spreadsheetVerify.ts";

export interface PatchXlsxResult {
  readonly bytes: Uint8Array;
  readonly verification: SpreadsheetVerification;
  readonly changes: ReadonlyArray<SpreadsheetCellChange>;
  readonly totalChanges: number;
  readonly warnings: ReadonlyArray<string>;
}

function colLettersToNumber(letters: string): number {
  let num = 0;
  for (const ch of letters.toUpperCase()) {
    num = num * 26 + (ch.charCodeAt(0) - 64);
  }
  return num;
}

function parseCellAddress(addr: string): { row: number; col: number } {
  const m = addr.trim().match(/^\$?([A-Za-z]+)\$?(\d+)$/);
  if (!m?.[1] || !m[2]) {
    throw new Error(`Invalid cell address: ${addr}`);
  }
  return { col: colLettersToNumber(m[1]), row: Number.parseInt(m[2], 10) };
}

function hexToArgb(hex: string | undefined): string | undefined {
  if (!hex) return undefined;
  const clean = hex.replace(/^#/, "").trim();
  if (clean.length === 6) return `FF${clean.toUpperCase()}`;
  if (clean.length === 8) return clean.toUpperCase();
  return undefined;
}

/**
 * Losslessly loads an existing `.xlsx` file with `exceljs`, applies typed patch operations
 * while preserving untouched styles, widths, merges, frozen panes, and formatting, then runs
 * Phase 2 `@betteroffice/xlsx` formula verification + cell-level diffing.
 */
export async function patchXlsx(
  originalBytes: Uint8Array,
  ops: ReadonlyArray<XlsxEditOp>,
): Promise<PatchXlsxResult> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(
    originalBytes.buffer.slice(
      originalBytes.byteOffset,
      originalBytes.byteOffset + originalBytes.byteLength,
    ) as ArrayBuffer,
  );
  const warnings: string[] = [];

  const getSheet = (name: string): ExcelJS.Worksheet => {
    const ws =
      workbook.getWorksheet(name) ??
      workbook.worksheets.find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (!ws) throw new Error(`Worksheet "${name}" not found.`);
    return ws;
  };

  for (const op of ops) {
    switch (op.op) {
      case "set_cell": {
        const ws = getSheet(op.sheet);
        const cell = ws.getCell(op.cell);
        cell.value = op.value;
        if (op.numberFormat) cell.numFmt = op.numberFormat;
        if (op.bold !== undefined) {
          cell.font = { ...cell.font, bold: op.bold };
        }
        const argb = hexToArgb(op.fillColor);
        if (argb) {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb } };
        }
        break;
      }
      case "set_range": {
        const ws = getSheet(op.sheet);
        const start = parseCellAddress(op.startCell);
        op.values.forEach((rowVals, rIdx) => {
          rowVals.forEach((val, cIdx) => {
            ws.getCell(start.row + rIdx, start.col + cIdx).value = val;
          });
        });
        break;
      }
      case "set_formula": {
        const ws = getSheet(op.sheet);
        const cell = ws.getCell(op.cell);
        cell.value = { formula: op.formula.replace(/^=/, "") };
        if (op.numberFormat) cell.numFmt = op.numberFormat;
        break;
      }
      case "insert_rows": {
        const ws = getSheet(op.sheet);
        const rowValues = op.values
          ? op.values.map((row) => [...row])
          : Array.from({ length: op.count }, () => [] as (string | number | boolean | null)[]);
        ws.spliceRows(op.atRow, 0, ...rowValues);
        warnings.push(
          `Inserted ${op.count} row(s) at row ${op.atRow} in "${op.sheet}"; formulas verified below.`,
        );
        break;
      }
      case "delete_rows": {
        const ws = getSheet(op.sheet);
        ws.spliceRows(op.atRow, op.count);
        warnings.push(
          `Deleted ${op.count} row(s) at row ${op.atRow} in "${op.sheet}"; formulas verified below.`,
        );
        break;
      }
      case "insert_columns": {
        const ws = getSheet(op.sheet);
        const blanks = Array.from({ length: op.count }, () => []);
        ws.spliceColumns(op.atCol, 0, ...blanks);
        break;
      }
      case "add_sheet": {
        const ws = workbook.addWorksheet(op.name);
        if (op.columns && op.columns.length > 0) {
          ws.addRow([...op.columns]);
          ws.getRow(1).font = { bold: true };
        }
        if (op.rows) {
          for (const row of op.rows) {
            ws.addRow([...row]);
          }
        }
        break;
      }
      case "rename_sheet": {
        const ws = getSheet(op.sheet);
        ws.name = op.newName;
        break;
      }
      case "delete_sheet": {
        const ws = getSheet(op.sheet);
        workbook.removeWorksheet(ws.id);
        break;
      }
      case "find_replace": {
        const targets = op.sheet ? [getSheet(op.sheet)] : workbook.worksheets;
        const flags = op.caseSensitive ? "g" : "gi";
        const regex = new RegExp(op.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), flags);
        for (const ws of targets) {
          ws.eachRow((row) => {
            row.eachCell((cell) => {
              if (typeof cell.value === "string" && regex.test(cell.value)) {
                regex.lastIndex = 0;
                cell.value = cell.value.replace(regex, op.replace);
              }
            });
          });
        }
        break;
      }
      case "auto_format_column_widths": {
        const targets = op.sheet ? [getSheet(op.sheet)] : workbook.worksheets;
        for (const ws of targets) {
          ws.columns.forEach((col) => {
            if (!col || typeof col.eachCell !== "function") return;
            let widest = 8;
            col.eachCell({ includeEmpty: false }, (cell) => {
              const len = String(cell.value ?? "").length;
              if (len > widest) widest = len;
            });
            col.width = Math.min(60, widest + 3);
          });
        }
        break;
      }
      case "set_conditional_format": {
        const ws = getSheet(op.sheet);
        const fillArgb = hexToArgb(op.fillColor) ?? "FFFFEB9C";
        const fontArgb = hexToArgb(op.fontColor) ?? "FF9C5700";
        ws.addConditionalFormatting({
          ref: op.range,
          rules: [
            {
              type: "cellIs",
              priority: 1,
              operator: op.operator,
              formulae: op.values.map((v) => v),
              style: {
                fill: { type: "pattern", pattern: "solid", bgColor: { argb: fillArgb } },
                font: { color: { argb: fontArgb } },
              },
            },
          ],
        });
        break;
      }
    }
  }

  const savedRaw = new Uint8Array(await workbook.xlsx.writeBuffer());
  const verified = await verifySpreadsheet(savedRaw, { writeCachedValues: true });
  const diff = await diffWorkbooks(originalBytes, verified.cachedBytes);
  return {
    bytes: verified.cachedBytes,
    verification: verified.verification,
    changes: diff.changes,
    totalChanges: diff.totalChanges,
    warnings,
  };
}

export async function inspectXlsx(bytes: Uint8Array): Promise<{
  readonly sheets: ReadonlyArray<{
    readonly name: string;
    readonly rowCount: number;
    readonly columnCount: number;
    readonly headers: ReadonlyArray<string>;
    readonly sampleRows: ReadonlyArray<ReadonlyArray<string>>;
    readonly formulaCount: number;
  }>;
  readonly verification: SpreadsheetVerification;
}> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  );
  const verified = await verifySpreadsheet(bytes, { writeCachedValues: false });
  const sheets = wb.worksheets.map((ws) => {
    const headerRow = ws.getRow(1);
    const headers: string[] = [];
    for (let c = 1; c <= Math.min(ws.columnCount, 50); c += 1) {
      headers.push(String(headerRow.getCell(c).value ?? ""));
    }
    const sampleRows: string[][] = [];
    for (let r = 2; r <= Math.min(ws.rowCount, 11); r += 1) {
      const row = ws.getRow(r);
      const vals: string[] = [];
      for (let c = 1; c <= Math.min(ws.columnCount, 50); c += 1) {
        const v = row.getCell(c).value;
        if (v && typeof v === "object" && "formula" in v) {
          vals.push(`=${v.formula}`);
        } else {
          vals.push(String(v ?? ""));
        }
      }
      sampleRows.push(vals);
    }
    let formulaCount = 0;
    ws.eachRow((row) => {
      row.eachCell((cell) => {
        if (cell.value && typeof cell.value === "object" && "formula" in cell.value) {
          formulaCount += 1;
        }
      });
    });
    return {
      name: ws.name,
      rowCount: ws.rowCount,
      columnCount: ws.columnCount,
      headers,
      sampleRows,
      formulaCount,
    };
  });
  return { sheets, verification: verified.verification };
}
