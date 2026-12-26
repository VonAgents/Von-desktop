import { initWasm, openWorkbook } from "@betteroffice/xlsx";
import ExcelJS from "exceljs";
import type {
  SpreadsheetFormulaErrorCode,
  SpreadsheetFormulaIssue,
  SpreadsheetVerification,
} from "@von/contracts";

let wasmInitPromise: Promise<void> | null = null;

async function ensureBetterOfficeXlsxWasm(): Promise<void> {
  if (!wasmInitPromise) {
    wasmInitPromise = initWasm().catch((err) => {
      wasmInitPromise = null;
      throw err;
    });
  }
  await wasmInitPromise;
}

const ERROR_CODES = new Set<SpreadsheetFormulaErrorCode>([
  "#REF!",
  "#NAME?",
  "#VALUE!",
  "#DIV/0!",
  "#N/A",
  "#NUM!",
  "#ERROR!",
  "#CYCLE!",
]);

function normalizeErrorCode(raw: string | null | undefined): SpreadsheetFormulaErrorCode | null {
  if (!raw) return null;
  const trimmed = raw.trim().toUpperCase();
  if (trimmed === "#DIV/0!" || trimmed.includes("DIV/0")) return "#DIV/0!";
  if (trimmed === "#REF!" || trimmed.includes("#REF")) return "#REF!";
  if (trimmed === "#NAME?" || trimmed.includes("#NAME")) return "#NAME?";
  if (trimmed === "#VALUE!" || trimmed.includes("#VALUE")) return "#VALUE!";
  if (trimmed === "#N/A" || trimmed.includes("#N/A")) return "#N/A";
  if (trimmed === "#NUM!" || trimmed.includes("#NUM")) return "#NUM!";
  if (trimmed === "#CYCLE!" || trimmed.includes("CIRCULAR") || trimmed.includes("CYCLE")) {
    return "#CYCLE!";
  }
  if (ERROR_CODES.has(trimmed as SpreadsheetFormulaErrorCode)) {
    return trimmed as SpreadsheetFormulaErrorCode;
  }
  if (trimmed.startsWith("#") && (trimmed.endsWith("!") || trimmed.endsWith("?"))) {
    return "#ERROR!";
  }
  return null;
}

interface StructuredCell {
  readonly anchor: { readonly a1: string; readonly sheet: { readonly name: string } };
  readonly displayText?: string | null;
  readonly formula?: string | null;
  readonly formulaResult?: unknown;
  readonly value?: {
    readonly kind?: string;
    readonly value?: unknown;
    readonly code?: string;
    readonly message?: string;
  } | null;
}

interface StructuredDiagnostic {
  readonly anchor?: { readonly a1?: string; readonly sheet?: { readonly name?: string } };
  readonly code?: string;
  readonly message?: string;
  readonly severity?: string;
}

interface StructuredExport {
  readonly content?: {
    readonly sheets?: ReadonlyArray<{
      readonly anchor?: { readonly sheet?: { readonly name?: string } };
      readonly cells?: ReadonlyArray<StructuredCell>;
    }>;
    readonly diagnostics?: ReadonlyArray<StructuredDiagnostic>;
  };
}

export interface VerifySpreadsheetResult {
  readonly verification: SpreadsheetVerification;
  /** Updated .xlsx bytes with calculated formula results cached (when recalculation succeeds). */
  readonly cachedBytes: Uint8Array;
  /** Map of `SheetName!A1` -> evaluated scalar value. */
  readonly calculatedValues: ReadonlyMap<string, string | number | boolean | null>;
}

/**
 * Evaluates and verifies every formula in an `.xlsx` buffer using `@betteroffice/xlsx`
 * (Apache-2.0 Rust/WASM headless engine — zero GPL-v3 / LibreOffice dependency).
 * Also writes evaluated cached values back into `exceljs` formula cells so viewers that do
 * not recalculate on open display exact numbers immediately.
 */
export async function verifySpreadsheet(
  inputBytes: Uint8Array,
  options?: { readonly writeCachedValues?: boolean },
): Promise<VerifySpreadsheetResult> {
  const writeCached = options?.writeCachedValues ?? true;
  const issues: SpreadsheetFormulaIssue[] = [];
  const calculatedValues = new Map<string, string | number | boolean | null>();
  const seenIssueKeys = new Set<string>();
  let formulaCount = 0;

  const pushIssue = (issue: SpreadsheetFormulaIssue) => {
    const key = `${issue.sheet}!${issue.cell}:${issue.code}`;
    if (seenIssueKeys.has(key)) return;
    seenIssueKeys.add(key);
    issues.push(issue);
  };

  let engine: SpreadsheetVerification["engine"] = "betteroffice_wasm";
  try {
    await ensureBetterOfficeXlsxWasm();
    const handle = openWorkbook(new Uint8Array(inputBytes));
    try {
      handle.recalculate();
      const status = handle.calculationStatus() as {
        limitedCells?: ReadonlyArray<{ address?: string; sheet?: string } | string>;
        unevaluatedCells?: ReadonlyArray<{
          address?: string;
          sheet?: string;
          functions?: ReadonlyArray<string>;
        }>;
      };
      const sheetInfo = handle.sheetInfo();
      const defaultSheetName = sheetInfo.sheetNames[0] ?? "Sheet1";

      // Parse structured export (handles every sheet, formula, value, and diagnostic)
      const exported = handle.exportStructured() as StructuredExport;
      const sheets = exported.content?.sheets ?? [];
      for (const sheet of sheets) {
        const sheetName = sheet.anchor?.sheet?.name ?? defaultSheetName;
        for (const cell of sheet.cells ?? []) {
          const a1 = cell.anchor.a1;
          const formula = cell.formula ?? "";
          if (formula) {
            formulaCount += 1;
          }
          const val = cell.value;
          const valKind = val?.kind;
          if (valKind === "error") {
            const code =
              normalizeErrorCode(val?.code) ?? normalizeErrorCode(cell.displayText) ?? "#ERROR!";
            pushIssue({
              sheet: sheetName,
              cell: a1,
              formula,
              code,
              severity: "error",
              message: val?.message ?? `Formula ${formula} evaluated to ${code}.`,
            });
          } else {
            const displayErr = normalizeErrorCode(cell.displayText);
            if (displayErr && formula) {
              pushIssue({
                sheet: sheetName,
                cell: a1,
                formula,
                code: displayErr,
                severity: "error",
                message: `Formula ${formula} evaluated to ${displayErr}.`,
              });
            }
          }

          if (formula) {
            const scalar =
              valKind === "number" && typeof val?.value === "number"
                ? val.value
                : valKind === "text" && typeof val?.value === "string"
                  ? val.value
                  : valKind === "boolean" && typeof val?.value === "boolean"
                    ? val.value
                    : valKind === "error"
                      ? (cell.displayText ?? "#ERROR!")
                      : null;
            if (scalar !== null) {
              calculatedValues.set(`${sheetName}!${a1}`, scalar);
            }
          }
        }
      }

      // Inspect calculation diagnostics (circular references & evaluation limits)
      for (const diag of exported.content?.diagnostics ?? []) {
        if (diag.code === "calculation-failure") {
          const sheetName = diag.anchor?.sheet?.name ?? defaultSheetName;
          const a1 = diag.anchor?.a1 ?? "";
          const isCycle = /circular|cycle/i.test(diag.message ?? "");
          pushIssue({
            sheet: sheetName,
            cell: a1,
            formula: "",
            code: isCycle ? "#CYCLE!" : "#ERROR!",
            severity: "error",
            message: diag.message ?? "Formula calculation failed (possible circular reference).",
          });
        }
      }

      // Inspect unevaluatedCells (unknown functions -> #NAME?)
      for (const uneval of status.unevaluatedCells ?? []) {
        const addr = uneval.address ?? "";
        const sheetName = uneval.sheet ?? defaultSheetName;
        const funcs = (uneval.functions ?? []).join(", ");
        pushIssue({
          sheet: sheetName,
          cell: addr,
          formula: funcs ? `=${funcs}(...)` : "",
          code: "#NAME?",
          severity: "error",
          message: funcs
            ? `Unknown or unsupported function(s): ${funcs}`
            : `Formula at ${addr} could not be evaluated.`,
        });
      }

      for (const limited of status.limitedCells ?? []) {
        const addr = typeof limited === "string" ? limited : (limited.address ?? "");
        const sheetName =
          typeof limited === "string" ? defaultSheetName : (limited.sheet ?? defaultSheetName);
        pushIssue({
          sheet: sheetName,
          cell: addr,
          formula: "",
          code: "#CYCLE!",
          severity: "error",
          message: `Cell ${addr} hit evaluation limit or circular reference.`,
        });
      }
    } finally {
      handle.dispose();
    }
  } catch {
    engine = "exceljs_fallback";
  }

  // Heuristic quality checks & cached value write-back via exceljs
  let cachedBytes = inputBytes;
  try {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(
      inputBytes.buffer.slice(
        inputBytes.byteOffset,
        inputBytes.byteOffset + inputBytes.byteLength,
      ) as ArrayBuffer,
    );
    let mutatedCache = false;

    for (const worksheet of workbook.worksheets) {
      const sheetName = worksheet.name;
      if (engine === "exceljs_fallback") {
        // Count formulas & detect obvious static error strings when WASM fallback triggers
        worksheet.eachRow((row) => {
          row.eachCell((cell) => {
            const v = cell.value;
            if (v && typeof v === "object" && "formula" in v) {
              formulaCount += 1;
              const f = String(v.formula ?? "");
              if (/\/0\b/.test(f)) {
                pushIssue({
                  sheet: sheetName,
                  cell: cell.address,
                  formula: `=${f}`,
                  code: "#DIV/0!",
                  severity: "error",
                  message: `Potential division by zero in =${f}.`,
                });
              }
              if (v.result && typeof v.result === "object" && "error" in v.result) {
                const code = normalizeErrorCode(String(v.result.error)) ?? "#ERROR!";
                pushIssue({
                  sheet: sheetName,
                  cell: cell.address,
                  formula: `=${f}`,
                  code,
                  severity: "error",
                  message: `Cached formula error ${code}.`,
                });
              }
            }
          });
        });
      }

      // Check for hardcoded totals row when row label is "Total" / "Totals"
      worksheet.eachRow((row) => {
        const label = String(row.getCell(1).value ?? "")
          .trim()
          .toLowerCase();
        if (label === "total" || label === "totals") {
          row.eachCell((cell, colNumber) => {
            if (colNumber === 1) return;
            if (typeof cell.value === "number") {
              pushIssue({
                sheet: sheetName,
                cell: cell.address,
                formula: "",
                code: "WARNING",
                severity: "warning",
                message: `Hardcoded numeric total (${cell.value}) in Total row; consider using a =SUM(...) formula.`,
              });
            }
          });
        }
      });

      // Write calculated cached results back into formula cells
      if (writeCached && calculatedValues.size > 0) {
        worksheet.eachRow((row) => {
          row.eachCell((cell) => {
            const v = cell.value;
            if (v && typeof v === "object" && "formula" in v && typeof v.formula === "string") {
              const key = `${sheetName}!${cell.address}`;
              const computed = calculatedValues.get(key);
              if (computed !== undefined && computed !== null) {
                const isErrStr =
                  typeof computed === "string" && normalizeErrorCode(computed) !== null;
                if (!isErrStr && v.result !== computed) {
                  cell.value = { formula: v.formula, result: computed };
                  mutatedCache = true;
                }
              }
            }
          });
        });
      }
    }

    if (mutatedCache) {
      cachedBytes = new Uint8Array(await workbook.xlsx.writeBuffer());
    }
  } catch {
    // If exceljs cannot re-save complex vendor OOXML, preserve original bytes untouched.
  }

  const errorCount = issues.filter((i) => (i.severity ?? "error") === "error").length;
  const warningCount = issues.filter((i) => i.severity === "warning").length;
  return {
    verification: {
      ok: errorCount === 0,
      engine,
      formulaCount,
      errorCount,
      warningCount,
      issues,
    },
    cachedBytes,
    calculatedValues,
  };
}
