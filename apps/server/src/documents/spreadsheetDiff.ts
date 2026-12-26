import ExcelJS from "exceljs";
import type { SpreadsheetCellChange } from "@von/contracts";

const MAX_DIFF_CHANGES = 200;

type ScalarCellValue = string | number | boolean | null;

function extractCellInfo(cell: ExcelJS.Cell): {
  readonly scalar: ScalarCellValue;
  readonly formula?: string;
} {
  const v = cell.value;
  if (v === null || v === undefined) return { scalar: null };
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
    return { scalar: v };
  }
  if (v instanceof Date) {
    return { scalar: v.toISOString() };
  }
  if (typeof v === "object") {
    if ("formula" in v && typeof v.formula === "string") {
      const res = v.result;
      const scalar =
        typeof res === "string" || typeof res === "number" || typeof res === "boolean"
          ? res
          : res instanceof Date
            ? res.toISOString()
            : null;
      return { scalar, formula: `=${v.formula}` };
    }
    if ("richText" in v && Array.isArray(v.richText)) {
      return { scalar: v.richText.map((r) => r.text).join("") };
    }
    if ("text" in v && typeof v.text === "string") {
      return { scalar: v.text };
    }
  }
  return { scalar: String(v) };
}

export interface SpreadsheetDiffResult {
  readonly changes: ReadonlyArray<SpreadsheetCellChange>;
  readonly totalChanges: number;
  readonly truncated: boolean;
}

/**
 * Compares two `.xlsx` buffers cell-by-cell across all worksheets.
 * Returns up to `maxChanges` (default 200) structured diffs plus total count.
 */
export async function diffWorkbooks(
  beforeBytes: Uint8Array,
  afterBytes: Uint8Array,
  maxChanges: number = MAX_DIFF_CHANGES,
): Promise<SpreadsheetDiffResult> {
  const beforeWb = new ExcelJS.Workbook();
  const afterWb = new ExcelJS.Workbook();
  await beforeWb.xlsx.load(
    beforeBytes.buffer.slice(
      beforeBytes.byteOffset,
      beforeBytes.byteOffset + beforeBytes.byteLength,
    ) as ArrayBuffer,
  );
  await afterWb.xlsx.load(
    afterBytes.buffer.slice(
      afterBytes.byteOffset,
      afterBytes.byteOffset + afterBytes.byteLength,
    ) as ArrayBuffer,
  );

  const sheetNames = new Set<string>([
    ...beforeWb.worksheets.map((w) => w.name),
    ...afterWb.worksheets.map((w) => w.name),
  ]);

  const changes: SpreadsheetCellChange[] = [];
  let totalChanges = 0;

  for (const name of sheetNames) {
    const beforeSheet = beforeWb.getWorksheet(name);
    const afterSheet = afterWb.getWorksheet(name);
    const maxRow = Math.max(beforeSheet?.rowCount ?? 0, afterSheet?.rowCount ?? 0);
    const maxCol = Math.max(beforeSheet?.columnCount ?? 0, afterSheet?.columnCount ?? 0);

    for (let r = 1; r <= maxRow; r += 1) {
      for (let c = 1; c <= maxCol; c += 1) {
        const bCell = beforeSheet?.getCell(r, c);
        const aCell = afterSheet?.getCell(r, c);
        const bInfo = bCell ? extractCellInfo(bCell) : { scalar: null };
        const aInfo = aCell ? extractCellInfo(aCell) : { scalar: null };
        if (bInfo.scalar === aInfo.scalar && (bInfo.formula ?? "") === (aInfo.formula ?? "")) {
          continue;
        }
        totalChanges += 1;
        if (changes.length < maxChanges) {
          const addr = aCell?.address ?? bCell?.address ?? `R${r}C${c}`;
          changes.push({
            sheet: name,
            cell: addr,
            before: bInfo.scalar,
            after: aInfo.scalar,
            ...(aInfo.formula ? { formula: aInfo.formula } : {}),
          });
        }
      }
    }
  }

  return {
    changes,
    totalChanges,
    truncated: totalChanges > changes.length,
  };
}
