import * as Schema from "effect/Schema";
import { ProjectId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const SpreadsheetFormulaErrorCode = Schema.Literals([
  "#REF!",
  "#NAME?",
  "#VALUE!",
  "#DIV/0!",
  "#N/A",
  "#NUM!",
  "#ERROR!",
  "#CYCLE!",
  "WARNING",
]);
export type SpreadsheetFormulaErrorCode = typeof SpreadsheetFormulaErrorCode.Type;

export const SpreadsheetFormulaIssue = Schema.Struct({
  sheet: Schema.String,
  cell: Schema.String,
  formula: Schema.String,
  code: SpreadsheetFormulaErrorCode,
  severity: Schema.optionalKey(Schema.Literals(["error", "warning"])),
  message: Schema.String,
});
export type SpreadsheetFormulaIssue = typeof SpreadsheetFormulaIssue.Type;

export const SpreadsheetCellChange = Schema.Struct({
  sheet: Schema.String,
  cell: Schema.String,
  before: Schema.NullOr(Schema.Union([Schema.String, Schema.Number, Schema.Boolean])),
  after: Schema.NullOr(Schema.Union([Schema.String, Schema.Number, Schema.Boolean])),
  formula: Schema.optionalKey(Schema.String),
});
export type SpreadsheetCellChange = typeof SpreadsheetCellChange.Type;

export const SpreadsheetVerification = Schema.Struct({
  ok: Schema.Boolean,
  engine: Schema.Literals(["betteroffice_wasm", "exceljs_fallback"]),
  formulaCount: Schema.Int,
  errorCount: Schema.Int,
  warningCount: Schema.Int,
  issues: Schema.Array(SpreadsheetFormulaIssue),
});
export type SpreadsheetVerification = typeof SpreadsheetVerification.Type;

export const OfficeRevision = Schema.Struct({
  revisionId: Schema.String,
  filePath: Schema.String,
  createdAt: Schema.String,
  summary: Schema.String,
  byteSize: Schema.Int,
  contentHash: Schema.optionalKey(Schema.String),
});
export type OfficeRevision = typeof OfficeRevision.Type;

export const DocxRedline = Schema.Struct({
  id: Schema.String,
  author: Schema.String,
  kind: Schema.Literals(["insert", "delete"]),
  text: Schema.String,
  paragraphIndex: Schema.Int,
  createdAt: Schema.String,
});
export type DocxRedline = typeof DocxRedline.Type;

export const DocxEditOp = Schema.Union([
  Schema.Struct({
    op: Schema.Literal("replace_text"),
    search: TrimmedNonEmptyString,
    replace: Schema.String,
    matchAll: Schema.optionalKey(Schema.Boolean),
    caseSensitive: Schema.optionalKey(Schema.Boolean),
    scope: Schema.optionalKey(Schema.Literals(["body", "headers", "footers", "all"])),
  }),
  Schema.Struct({
    op: Schema.Literal("replace_paragraph"),
    paragraphIndex: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    text: Schema.String,
  }),
  Schema.Struct({
    op: Schema.Literal("insert_paragraph_after"),
    paragraphIndex: Schema.Int.check(Schema.isGreaterThanOrEqualTo(-1)),
    text: Schema.String,
    style: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    op: Schema.Literal("delete_paragraph"),
    paragraphIndex: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  }),
  Schema.Struct({
    op: Schema.Literal("update_table_cell"),
    tableIndex: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    rowIndex: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    colIndex: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    text: Schema.String,
  }),
  Schema.Struct({
    op: Schema.Literal("append_table_row"),
    tableIndex: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    cells: Schema.Array(Schema.String),
  }),
  Schema.Struct({
    op: Schema.Literal("add_comment"),
    paragraphIndex: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    text: TrimmedNonEmptyString,
    author: Schema.optionalKey(Schema.String),
  }),
]);
export type DocxEditOp = typeof DocxEditOp.Type;

const XlsxCellValue = Schema.Union([Schema.String, Schema.Number, Schema.Boolean, Schema.Null]);

export const XlsxEditOp = Schema.Union([
  Schema.Struct({
    op: Schema.Literal("set_cell"),
    sheet: Schema.String,
    cell: TrimmedNonEmptyString,
    value: XlsxCellValue,
    numberFormat: Schema.optionalKey(Schema.String),
    bold: Schema.optionalKey(Schema.Boolean),
    fillColor: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    op: Schema.Literal("set_range"),
    sheet: Schema.String,
    startCell: TrimmedNonEmptyString,
    values: Schema.Array(Schema.Array(XlsxCellValue)),
  }),
  Schema.Struct({
    op: Schema.Literal("set_formula"),
    sheet: Schema.String,
    cell: TrimmedNonEmptyString,
    formula: TrimmedNonEmptyString,
    numberFormat: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    op: Schema.Literal("insert_rows"),
    sheet: Schema.String,
    atRow: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
    count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
    values: Schema.optionalKey(Schema.Array(Schema.Array(XlsxCellValue))),
  }),
  Schema.Struct({
    op: Schema.Literal("delete_rows"),
    sheet: Schema.String,
    atRow: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
    count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  }),
  Schema.Struct({
    op: Schema.Literal("insert_columns"),
    sheet: Schema.String,
    atCol: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
    count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  }),
  Schema.Struct({
    op: Schema.Literal("add_sheet"),
    name: TrimmedNonEmptyString,
    columns: Schema.optionalKey(Schema.Array(Schema.String)),
    rows: Schema.optionalKey(Schema.Array(Schema.Array(XlsxCellValue))),
  }),
  Schema.Struct({
    op: Schema.Literal("rename_sheet"),
    sheet: TrimmedNonEmptyString,
    newName: TrimmedNonEmptyString,
  }),
  Schema.Struct({
    op: Schema.Literal("delete_sheet"),
    sheet: TrimmedNonEmptyString,
  }),
  Schema.Struct({
    op: Schema.Literal("find_replace"),
    sheet: Schema.optionalKey(Schema.String),
    search: TrimmedNonEmptyString,
    replace: Schema.String,
    caseSensitive: Schema.optionalKey(Schema.Boolean),
  }),
  Schema.Struct({
    op: Schema.Literal("auto_format_column_widths"),
    sheet: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    op: Schema.Literal("set_conditional_format"),
    sheet: TrimmedNonEmptyString,
    range: TrimmedNonEmptyString,
    operator: Schema.Literals(["greaterThan", "lessThan", "equal", "between"]),
    values: Schema.Array(Schema.Union([Schema.Number, Schema.String])),
    fillColor: Schema.optionalKey(Schema.String),
    fontColor: Schema.optionalKey(Schema.String),
  }),
]);
export type XlsxEditOp = typeof XlsxEditOp.Type;

export const PptxEditOp = Schema.Union([
  Schema.Struct({
    op: Schema.Literal("replace_text"),
    search: TrimmedNonEmptyString,
    replace: Schema.String,
    slideIndex: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
    matchAll: Schema.optionalKey(Schema.Boolean),
    caseSensitive: Schema.optionalKey(Schema.Boolean),
  }),
  Schema.Struct({
    op: Schema.Literal("set_shape_text"),
    slideIndex: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
    shapeId: Schema.optionalKey(Schema.String),
    shapeName: Schema.optionalKey(Schema.String),
    text: Schema.String,
  }),
  Schema.Struct({
    op: Schema.Literal("set_speaker_notes"),
    slideIndex: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
    notes: Schema.String,
  }),
  Schema.Struct({
    op: Schema.Literal("update_table_cell"),
    slideIndex: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
    tableIndex: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    rowIndex: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    colIndex: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    text: Schema.String,
  }),
  Schema.Struct({
    op: Schema.Literal("duplicate_slide"),
    slideIndex: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
    insertAt: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
  }),
  Schema.Struct({
    op: Schema.Literal("reorder_slides"),
    order: Schema.Array(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
  }),
  Schema.Struct({
    op: Schema.Literal("delete_slide"),
    slideIndex: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  }),
]);
export type PptxEditOp = typeof PptxEditOp.Type;

export const BrandTemplate = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  primaryColor: Schema.String,
  accentColor: Schema.String,
  fontFamily: Schema.String,
  logoPath: Schema.optionalKey(Schema.String),
  referenceFilePath: Schema.optionalKey(Schema.String),
  createdAt: Schema.optionalKey(Schema.String),
});
export type BrandTemplate = typeof BrandTemplate.Type;

export const FolderDocLocator = Schema.Struct({
  page: Schema.optionalKey(Schema.Int),
  slide: Schema.optionalKey(Schema.Int),
  sheet: Schema.optionalKey(Schema.String),
  rowStart: Schema.optionalKey(Schema.Int),
  rowEnd: Schema.optionalKey(Schema.Int),
  cell: Schema.optionalKey(Schema.String),
  heading: Schema.optionalKey(Schema.String),
  paragraphIndex: Schema.optionalKey(Schema.Int),
  lineStart: Schema.optionalKey(Schema.Int),
  lineEnd: Schema.optionalKey(Schema.Int),
});
export type FolderDocLocator = typeof FolderDocLocator.Type;

export const FolderDocChunk = Schema.Struct({
  id: Schema.String,
  filePath: Schema.String,
  relativePath: Schema.String,
  format: Schema.String,
  text: Schema.String,
  locator: FolderDocLocator,
  score: Schema.optionalKey(Schema.Number),
  untrusted: Schema.optionalKey(Schema.Boolean),
  warning: Schema.optionalKey(Schema.String),
});
export type FolderDocChunk = typeof FolderDocChunk.Type;

export const FolderDocCitation = Schema.Struct({
  label: Schema.String,
  filePath: Schema.String,
  relativePath: Schema.String,
  format: Schema.String,
  locator: FolderDocLocator,
  excerpt: Schema.String,
});
export type FolderDocCitation = typeof FolderDocCitation.Type;

export const FolderDocQueryInput = Schema.Struct({
  folderPath: TrimmedNonEmptyString,
  query: TrimmedNonEmptyString,
  limit: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
  fileExtensions: Schema.optionalKey(Schema.Array(Schema.String)),
});
export type FolderDocQueryInput = typeof FolderDocQueryInput.Type;

export const FolderDocIndexSummary = Schema.Struct({
  rootPath: Schema.String,
  filesIndexed: Schema.Int,
  filesSkipped: Schema.Int,
  filesUnchanged: Schema.Int,
  chunksCreated: Schema.Int,
  skippedReasons: Schema.Array(Schema.Struct({ path: Schema.String, reason: Schema.String })),
  durationMs: Schema.Int,
});
export type FolderDocIndexSummary = typeof FolderDocIndexSummary.Type;

export const OfficeSaveBytesInput = Schema.Struct({
  projectId: Schema.optionalKey(ProjectId),
  threadId: Schema.optionalKey(ThreadId),
  filePath: TrimmedNonEmptyString,
  bytesBase64: Schema.String,
  expectedHash: Schema.optionalKey(Schema.String),
  summary: Schema.optionalKey(Schema.String),
});
export type OfficeSaveBytesInput = typeof OfficeSaveBytesInput.Type;

export const OfficeSaveBytesResult = Schema.Struct({
  saved: Schema.Boolean,
  conflict: Schema.optionalKey(Schema.Boolean),
  locked: Schema.optionalKey(Schema.Boolean),
  message: Schema.optionalKey(Schema.String),
  contentHash: Schema.optionalKey(Schema.String),
  sizeBytes: Schema.optionalKey(Schema.Int),
  revisionId: Schema.optionalKey(Schema.String),
  verification: Schema.optionalKey(SpreadsheetVerification),
});
export type OfficeSaveBytesResult = typeof OfficeSaveBytesResult.Type;

export const OfficeListRevisionsInput = Schema.Struct({
  projectId: Schema.optionalKey(ProjectId),
  filePath: TrimmedNonEmptyString,
});
export type OfficeListRevisionsInput = typeof OfficeListRevisionsInput.Type;

export const OfficeRestoreRevisionInput = Schema.Struct({
  projectId: Schema.optionalKey(ProjectId),
  revisionId: TrimmedNonEmptyString,
});
export type OfficeRestoreRevisionInput = typeof OfficeRestoreRevisionInput.Type;

export const OfficeRestoreRevisionResult = Schema.Struct({
  restored: Schema.Boolean,
  filePath: Schema.String,
  contentHash: Schema.String,
  sizeBytes: Schema.Int,
  message: Schema.optionalKey(Schema.String),
});
export type OfficeRestoreRevisionResult = typeof OfficeRestoreRevisionResult.Type;

export const OfficeListRedlinesInput = Schema.Struct({
  projectId: Schema.optionalKey(ProjectId),
  filePath: TrimmedNonEmptyString,
});
export type OfficeListRedlinesInput = typeof OfficeListRedlinesInput.Type;

export const OfficeApplyRedlineActionInput = Schema.Struct({
  projectId: Schema.optionalKey(ProjectId),
  filePath: TrimmedNonEmptyString,
  action: Schema.Literals(["accept", "reject"]),
  redlineId: Schema.String, // specific id or "all"
});
export type OfficeApplyRedlineActionInput = typeof OfficeApplyRedlineActionInput.Type;

export const OfficeApplyRedlineActionResult = Schema.Struct({
  ok: Schema.Boolean,
  appliedCount: Schema.Int,
  remainingRedlines: Schema.Array(DocxRedline),
  revisionId: Schema.optionalKey(Schema.String),
  contentHash: Schema.optionalKey(Schema.String),
});
export type OfficeApplyRedlineActionResult = typeof OfficeApplyRedlineActionResult.Type;

export const OfficeEditSelectionInput = Schema.Struct({
  projectId: Schema.optionalKey(ProjectId),
  threadId: Schema.optionalKey(ThreadId),
  filePath: TrimmedNonEmptyString,
  format: Schema.Literals(["docx", "xlsx", "pptx", "csv", "md"]),
  selectionText: Schema.String,
  instruction: TrimmedNonEmptyString,
  trackChanges: Schema.optionalKey(Schema.Boolean),
  locator: Schema.optionalKey(FolderDocLocator),
});
export type OfficeEditSelectionInput = typeof OfficeEditSelectionInput.Type;

export const OfficeEditSelectionResult = Schema.Struct({
  ok: Schema.Boolean,
  summary: Schema.String,
  proposedText: Schema.optionalKey(Schema.String),
  revisionId: Schema.optionalKey(Schema.String),
  contentHash: Schema.optionalKey(Schema.String),
  changes: Schema.optionalKey(Schema.Array(SpreadsheetCellChange)),
  verification: Schema.optionalKey(SpreadsheetVerification),
  redlines: Schema.optionalKey(Schema.Array(DocxRedline)),
});
export type OfficeEditSelectionResult = typeof OfficeEditSelectionResult.Type;

export const OfficeFileHashInput = Schema.Struct({
  projectId: Schema.optionalKey(ProjectId),
  filePath: TrimmedNonEmptyString,
});
export type OfficeFileHashInput = typeof OfficeFileHashInput.Type;

export const OfficeFileHashResult = Schema.Struct({
  exists: Schema.Boolean,
  contentHash: Schema.optionalKey(Schema.String),
  sizeBytes: Schema.optionalKey(Schema.Int),
  mtimeMs: Schema.optionalKey(Schema.Number),
  verification: Schema.optionalKey(SpreadsheetVerification),
});
export type OfficeFileHashResult = typeof OfficeFileHashResult.Type;

export class OfficeRequestError extends Schema.TaggedError<
  OfficeRequestError,
  { readonly brand: unique symbol }
>()("OfficeRequestError", {
  operation: Schema.String,
  detail: Schema.String,
}) {
  override get message(): string {
    return `Office request '${this.operation}' failed: ${this.detail}`;
  }
}
