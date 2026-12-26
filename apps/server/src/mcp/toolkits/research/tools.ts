import {
  OrchestratorMcpFailure,
  ResearchDepth,
  ResearchExecuteResult,
  ResearchRunRecord,
  ResearchScope,
} from "@von/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as ResearchService from "../../../research/ResearchService.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const RESEARCH_WEB_GUIDE = `Run exhaustive, multi-round Deep Web Research (with optional local folder grounding). Decomposes the query into a scored rubric of sub-questions, searches multiple angles, fetches full HTML articles and PDFs, chases citations from secondary blogs to primary sources, rejects SEO spam, runs an adversarial counter-evidence pass, checks every claim/number/date/quote with an independent auditor (up to 2 repair loops), and checkpoints every round to SQLite. Defaults to depth="deep".`;

const ResearchWebTool = Tool.make("research_web", {
  description: RESEARCH_WEB_GUIDE,
  parameters: Schema.Struct({
    query: Schema.String,
    depth: Schema.optional(ResearchDepth),
    scope: Schema.optional(ResearchScope),
    folderPath: Schema.optional(Schema.String),
    maxMinutes: Schema.optional(Schema.Number),
    resumeRunId: Schema.optional(Schema.String),
  }),
  success: ResearchExecuteResult,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ResearchService.ResearchService,
  ],
})
  .annotate(Tool.Title, "Deep web research")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const ReadUrlTool = Tool.make("read_url", {
  description:
    "Fetch and extract the full readable content of a single HTTP/HTTPS web page or PDF (SSRF-safe, with published date, passage IDs, outbound links, and prompt-injection isolation).",
  parameters: Schema.Struct({
    url: Schema.String,
  }),
  success: Schema.Struct({
    url: Schema.String,
    finalUrl: Schema.String,
    title: Schema.String,
    wordCount: Schema.Int,
    contentType: Schema.String,
    publishedDate: Schema.optionalKey(Schema.String),
    text: Schema.String,
    outboundUrls: Schema.Array(Schema.String),
    untrustedWarning: Schema.optionalKey(Schema.String),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
  ],
})
  .annotate(Tool.Title, "Read web URL")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const GetResearchStatusTool = Tool.make("get_research_status", {
  description:
    "Fetch the live status, rubric progress, sources, and audit scorecard of a research run.",
  parameters: Schema.Struct({
    runId: Schema.String,
  }),
  success: Schema.Struct({
    found: Schema.Boolean,
    run: Schema.optionalKey(ResearchRunRecord),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ResearchService.ResearchService,
  ],
})
  .annotate(Tool.Title, "Get research status")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const ResearchToolkit = Toolkit.make(ResearchWebTool, ReadUrlTool, GetResearchStatusTool);
