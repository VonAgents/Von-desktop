import {
  CreateDocumentInput,
  DocxEditOp,
  FolderDocLocator,
  GeneratedDocument,
  OrchestratorMcpFailure,
  PptxEditOp,
  SpreadsheetVerification,
  XlsxEditOp,
} from "@von/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import { ChatDocumentStore } from "../../../documents/ChatDocumentStore.ts";
import * as DocumentStorage from "../../../documents/DocumentStorage.ts";
import * as OfficeEditService from "../../../documents/OfficeEditService.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as ResearchService from "../../../research/ResearchService.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const DOCUMENT_TOOL_GUIDE = `Create a real document file in the notebook's folder (Documents/Von/<notebook>/). Builds Word (.docx), Excel (.xlsx), PowerPoint (.pptx), PDF, CSV, Markdown, HTML and ZIP archives from structured content; you never emit binary data. Excel formulas are real formulas (e.g. "=SUM(B2:B9)"), written into the workbook and verified via @betteroffice/xlsx WASM. Templates improve the output: "brief", "report", "deck", "budget".`;

const CreateDocumentTool = Tool.make("create_document", {
  description: DOCUMENT_TOOL_GUIDE,
  parameters: Schema.Struct({
    ...CreateDocumentInput.fields,
  }),
  success: Schema.Struct({
    event: Schema.Literals(["document_created", "document_rebuilt"]),
    document: GeneratedDocument,
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ChatDocumentStore,
    DocumentStorage.DocumentStorage,
    ProjectService.ProjectService,
  ],
})
  .annotate(Tool.Title, "Create document")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const InspectDocumentTool = Tool.make("inspect_document", {
  description:
    "Inspect an existing .docx, .xlsx, or .pptx file to read its exact structure (paragraphs/indices/redlines, sheets/headers/formulas/errors, slides/shape IDs/notes) before applying lossless patches.",
  parameters: Schema.Struct({
    filePath: Schema.String,
  }),
  success: Schema.Struct({
    format: Schema.String,
    outlineJson: Schema.String,
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ProjectService.ProjectService,
  ],
})
  .annotate(Tool.Title, "Inspect document")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const EditDocumentTool = Tool.make("edit_document", {
  description:
    "Losslessly edit an existing .docx, .xlsx, or .pptx file in place with typed patch ops, preserving styles, themes, headers/footers, and layouts. Automatically creates a pre-edit revision backup for one-click Undo and verifies .xlsx formulas.",
  parameters: Schema.Struct({
    filePath: Schema.String,
    trackChanges: Schema.optional(Schema.Boolean),
    docxOps: Schema.optional(Schema.Array(DocxEditOp)),
    xlsxOps: Schema.optional(Schema.Array(XlsxEditOp)),
    pptxOps: Schema.optional(Schema.Array(PptxEditOp)),
    summary: Schema.optional(Schema.String),
  }),
  success: Schema.Struct({
    ok: Schema.Boolean,
    filePath: Schema.String,
    revisionId: Schema.String,
    contentHash: Schema.String,
    summary: Schema.String,
    warnings: Schema.Array(Schema.String),
    verification: Schema.optionalKey(SpreadsheetVerification),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ProjectService.ProjectService,
    OfficeEditService.OfficeEditService,
  ],
})
  .annotate(Tool.Title, "Edit existing document")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const VerifySpreadsheetTool = Tool.make("verify_spreadsheet", {
  description:
    "Recalculate and audit an .xlsx file using the @betteroffice/xlsx Apache-2.0 WASM formula engine, returning exact cell addresses for #REF!, #NAME?, #VALUE!, #DIV/0!, #CYCLE!, and hardcoded-total warnings.",
  parameters: Schema.Struct({
    filePath: Schema.String,
  }),
  success: SpreadsheetVerification,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ProjectService.ProjectService,
  ],
})
  .annotate(Tool.Title, "Verify spreadsheet formulas")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const RestoreDocumentRevisionTool = Tool.make("restore_document_revision", {
  description: "Restore a document to a previous pre-edit revision backup (one-click Undo).",
  parameters: Schema.Struct({
    revisionId: Schema.String,
  }),
  success: Schema.Struct({
    restored: Schema.Boolean,
    filePath: Schema.String,
    contentHash: Schema.String,
    sizeBytes: Schema.Int,
    message: Schema.optionalKey(Schema.String),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ProjectService.ProjectService,
    OfficeEditService.OfficeEditService,
  ],
})
  .annotate(Tool.Title, "Restore document revision")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const ResearchToDocumentTool = Tool.make("research_to_document", {
  description:
    "Export a completed/verified Deep Research run directly into a formatted .docx, .pptx, .xlsx, .pdf, or .md file grounded in stored sources (no hallucinated URLs/dates), with inline citations and a Sources appendix/slide/sheet.",
  parameters: Schema.Struct({
    researchRunId: Schema.String,
    format: Schema.Literals(["docx", "pptx", "xlsx", "pdf", "md"]),
    fileName: Schema.String,
    title: Schema.optional(Schema.String),
    brandTemplateId: Schema.optional(Schema.String),
  }),
  success: Schema.Struct({
    saved: Schema.Boolean,
    fileName: Schema.String,
    absolutePath: Schema.optionalKey(Schema.String),
    format: Schema.optionalKey(Schema.String),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ProjectService.ProjectService,
    ResearchService.ResearchService,
  ],
})
  .annotate(Tool.Title, "Export research to document")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const QueryFolderDocumentsTool = Tool.make("query_folder_documents", {
  description:
    "Incrementally index and search a local folder of PDFs, DOCX, XLSX, PPTX, CSV, MD, and HTML files using SQLite FTS5, returning exact file + page/slide/sheet/row/heading citations.",
  parameters: Schema.Struct({
    folderPath: Schema.String,
    query: Schema.String,
    limit: Schema.optional(Schema.Int),
    fileExtensions: Schema.optional(Schema.Array(Schema.String)),
  }),
  success: Schema.Struct({
    resultsJson: Schema.String,
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ProjectService.ProjectService,
    OfficeEditService.OfficeEditService,
  ],
})
  .annotate(Tool.Title, "Query local folder documents")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const ReadDocumentLocatorTool = Tool.make("read_document_locator", {
  description:
    "Read the full extracted text of a specific page (PDF), slide (PPTX), sheet (XLSX), or paragraph (DOCX) inside the project/selected folder.",
  parameters: Schema.Struct({
    rootFolder: Schema.String,
    filePath: Schema.String,
    locator: FolderDocLocator,
  }),
  success: Schema.Struct({
    filePath: Schema.String,
    relativePath: Schema.String,
    text: Schema.String,
    untrusted: Schema.Boolean,
    warning: Schema.optionalKey(Schema.String),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    OfficeEditService.OfficeEditService,
  ],
})
  .annotate(Tool.Title, "Read document locator")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const DocumentToolkit = Toolkit.make(
  CreateDocumentTool,
  InspectDocumentTool,
  EditDocumentTool,
  VerifySpreadsheetTool,
  RestoreDocumentRevisionTool,
  ResearchToDocumentTool,
  QueryFolderDocumentsTool,
  ReadDocumentLocatorTool,
);
