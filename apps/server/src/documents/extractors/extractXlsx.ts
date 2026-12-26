import ExcelJS from "exceljs";
import type { ExtractedDocUnit } from "./extractPdf.ts";

const ROWS_PER_CHUNK = 25;

export async function extractXlsxUnits(
  bytes: Uint8Array,
): Promise<ReadonlyArray<ExtractedDocUnit>> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  );
  const units: ExtractedDocUnit[] = [];

  for (const ws of wb.worksheets) {
    const headers: string[] = [];
    const headerRow = ws.getRow(1);
    for (let c = 1; c <= Math.min(ws.columnCount, 50); c += 1) {
      headers.push(String(headerRow.getCell(c).value ?? `Col${c}`).trim());
    }
    const headerLine = headers.filter(Boolean).join(" | ");
    const buffer: string[] = [];
    let chunkStart = 2;

    const flush = (endRow: number) => {
      if (buffer.length === 0) return;
      units.push({
        text: `Sheet: ${ws.name}\nColumns: ${headerLine}\n${buffer.join("\n")}`,
        locator: {
          sheet: ws.name,
          rowStart: chunkStart,
          rowEnd: endRow,
          cell: `A${chunkStart}`,
        },
      });
      buffer.length = 0;
    };

    for (let r = 2; r <= Math.min(ws.rowCount, 5000); r += 1) {
      const row = ws.getRow(r);
      const cells: string[] = [];
      let nonEmpty = false;
      for (let c = 1; c <= Math.min(ws.columnCount, 50); c += 1) {
        const cell = row.getCell(c);
        const v = cell.value;
        let text = "";
        if (v !== null && v !== undefined) {
          if (typeof v === "object" && "formula" in v) {
            const res = v.result !== undefined && v.result !== null ? String(v.result) : "";
            text = `${res} (=${v.formula})`.trim();
          } else {
            text = String(v).trim();
          }
        }
        if (text) nonEmpty = true;
        cells.push(`${headers[c - 1] || cell.address}: ${text}`);
      }
      if (!nonEmpty) continue;
      if (buffer.length === 0) chunkStart = r;
      buffer.push(`Row ${r}: ${cells.join(", ")}`);
      if (buffer.length >= ROWS_PER_CHUNK) flush(r);
    }
    flush(ws.rowCount);
  }
  return units;
}
