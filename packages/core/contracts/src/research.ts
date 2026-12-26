import * as Schema from "effect/Schema";
import { ProjectId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const SearchProviderKind = Schema.Literals([
  "nine_router",
  "tavily",
  "brave",
  "exa",
  "searxng",
  "provider",
]);
export type SearchProviderKind = typeof SearchProviderKind.Type;

export const ResearchDepth = Schema.Literals(["quick", "standard", "deep"]);
export type ResearchDepth = typeof ResearchDepth.Type;

export const ResearchScope = Schema.Literals(["web", "local", "both"]);
export type ResearchScope = typeof ResearchScope.Type;

export const ResearchRunStatus = Schema.Literals([
  "running",
  "paused",
  "completed",
  "failed",
  "cancelled",
]);
export type ResearchRunStatus = typeof ResearchRunStatus.Type;

export const ResearchSourceTier = Schema.Literals([
  "primary",
  "official",
  "academic",
  "reputable_press",
  "secondary",
  "low_trust",
]);
export type ResearchSourceTier = typeof ResearchSourceTier.Type;

export const ResearchSourceContentType = Schema.Literals(["html", "pdf", "text", "local"]);
export type ResearchSourceContentType = typeof ResearchSourceContentType.Type;

export const ResearchSourceDiscoveredVia = Schema.Literals(["search", "citation_chase", "local"]);
export type ResearchSourceDiscoveredVia = typeof ResearchSourceDiscoveredVia.Type;

export const ResearchPassage = Schema.Struct({
  id: Schema.String,
  text: Schema.String,
  heading: Schema.optionalKey(Schema.String),
  page: Schema.optionalKey(Schema.Int),
});
export type ResearchPassage = typeof ResearchPassage.Type;

export const ResearchLocalLocator = Schema.Struct({
  filePath: Schema.String,
  page: Schema.optionalKey(Schema.Int),
  slide: Schema.optionalKey(Schema.Int),
  sheet: Schema.optionalKey(Schema.String),
  row: Schema.optionalKey(Schema.Int),
  heading: Schema.optionalKey(Schema.String),
});
export type ResearchLocalLocator = typeof ResearchLocalLocator.Type;

export const ResearchSearchConfig = Schema.Struct({
  provider: Schema.NullOr(SearchProviderKind),
  endpoint: Schema.optionalKey(Schema.String),
  hasKey: Schema.Boolean,
  nativeAiLoopEnabled: Schema.optionalKey(Schema.Boolean),
});
export type ResearchSearchConfig = typeof ResearchSearchConfig.Type;

export const ResearchSetSearchConfigInput = Schema.Struct({
  provider: Schema.NullOr(SearchProviderKind),
  apiKey: Schema.optionalKey(Schema.String),
  endpoint: Schema.optionalKey(Schema.String),
});
export type ResearchSetSearchConfigInput = typeof ResearchSetSearchConfigInput.Type;

export const ResearchTestProviderInput = Schema.Struct({
  provider: SearchProviderKind,
  apiKey: Schema.optionalKey(Schema.String),
  endpoint: Schema.optionalKey(Schema.String),
});
export type ResearchTestProviderInput = typeof ResearchTestProviderInput.Type;

export const ResearchTestProviderResult = Schema.Struct({
  ok: Schema.Boolean,
  message: Schema.String,
});
export type ResearchTestProviderResult = typeof ResearchTestProviderResult.Type;

export const ResearchPlanStep = Schema.Struct({
  id: TrimmedNonEmptyString,
  title: TrimmedNonEmptyString,
});
export type ResearchPlanStep = typeof ResearchPlanStep.Type;

export const ResearchRubricItem = Schema.Struct({
  id: Schema.String,
  question: Schema.String,
  requiredEvidence: Schema.Literals(["primary", "quantitative", "comparative", "general"]),
  minIndependentSources: Schema.Int,
  status: Schema.Literals(["open", "partial", "satisfied", "unverified_gap"]),
  gapNote: Schema.optionalKey(Schema.String),
  supportingSourceIndices: Schema.optionalKey(Schema.Array(Schema.Int)),
});
export type ResearchRubricItem = typeof ResearchRubricItem.Type;

export const ResearchSource = Schema.Struct({
  index: Schema.Int,
  title: Schema.String,
  url: Schema.String,
  domain: Schema.String,
  snippet: Schema.String,
  untrusted: Schema.Boolean,
  warning: Schema.optionalKey(Schema.String),
  fetchedFullText: Schema.optionalKey(Schema.Boolean),
  publishedDate: Schema.optionalKey(Schema.String),
  retrievedAt: Schema.optionalKey(Schema.String),
  wordCount: Schema.optionalKey(Schema.Int),
  authorityScore: Schema.optionalKey(Schema.Number),
  sourceTier: Schema.optionalKey(ResearchSourceTier),
  discoveredVia: Schema.optionalKey(ResearchSourceDiscoveredVia),
  parentSourceIndex: Schema.optionalKey(Schema.Int),
  contentType: Schema.optionalKey(ResearchSourceContentType),
  passages: Schema.optionalKey(Schema.Array(ResearchPassage)),
  localLocator: Schema.optionalKey(ResearchLocalLocator),
  contentHash: Schema.optionalKey(Schema.String),
});
export type ResearchSource = typeof ResearchSource.Type;

export const ResearchClaimPassageRef = Schema.Struct({
  sourceIndex: Schema.Int,
  passageId: Schema.String,
  quote: Schema.String,
});
export type ResearchClaimPassageRef = typeof ResearchClaimPassageRef.Type;

export const ResearchClaim = Schema.Struct({
  id: Schema.String,
  section: Schema.String,
  text: Schema.String,
  claimType: Schema.Literals(["fact", "metric", "date", "quote", "synthesis"]),
  sourceIndices: Schema.Array(Schema.Int),
  passages: Schema.Array(ResearchClaimPassageRef),
  confidence: Schema.Literals(["high", "medium", "low", "conflicting"]),
  staleFlag: Schema.optionalKey(Schema.Boolean),
  conflictNote: Schema.optionalKey(Schema.String),
});
export type ResearchClaim = typeof ResearchClaim.Type;

export const ResearchAuditIssueKind = Schema.Literals([
  "unsupported",
  "entailment_mismatch",
  "quote_mismatch",
  "numeric_inconsistency",
  "stale_source",
  "single_source",
  "secondary_only",
  "broken_url",
]);
export type ResearchAuditIssueKind = typeof ResearchAuditIssueKind.Type;

export const ResearchAuditIssue = Schema.Struct({
  id: Schema.String,
  severity: Schema.Literals(["critical", "warning"]),
  kind: ResearchAuditIssueKind,
  claimId: Schema.optionalKey(Schema.String),
  detail: Schema.String,
  resolved: Schema.Boolean,
});
export type ResearchAuditIssue = typeof ResearchAuditIssue.Type;

export const ResearchBudget = Schema.Struct({
  maxRounds: Schema.Int,
  maxUniquePages: Schema.Int,
  maxWallClockMs: Schema.Int,
  maxTokensPerRun: Schema.Int,
  maxFailuresPerHost: Schema.Int,
  maxConcurrency: Schema.Int,
  staleThresholdMonths: Schema.Int,
});
export type ResearchBudget = typeof ResearchBudget.Type;

export const ResearchRoundRecord = Schema.Struct({
  round: Schema.Int,
  stage: Schema.String,
  queriesRun: Schema.Array(Schema.String),
  urlsEvaluated: Schema.Int,
  urlsRejectedSpam: Schema.Int,
  pagesFetched: Schema.Int,
  citationsChased: Schema.Int,
  notes: Schema.String,
  startedAt: Schema.String,
  completedAt: Schema.optionalKey(Schema.String),
});
export type ResearchRoundRecord = typeof ResearchRoundRecord.Type;

export const ResearchScorecard = Schema.Struct({
  claimsAudited: Schema.Int,
  multiSourceVerified: Schema.Int,
  singleSourceFlagged: Schema.Int,
  conflictsFound: Schema.Int,
  unresolvedGaps: Schema.Int,
  criticalDefectsOpen: Schema.Int,
  warningCount: Schema.Int,
  repairLoopsRun: Schema.Int,
  spamRejected: Schema.Int,
  primarySourcesCount: Schema.Int,
  secondarySourcesCount: Schema.Int,
});
export type ResearchScorecard = typeof ResearchScorecard.Type;

export const ResearchProgressEvent = Schema.Struct({
  runId: Schema.String,
  stage: Schema.String,
  round: Schema.Int,
  maxRounds: Schema.Int,
  rubricSatisfied: Schema.Int,
  rubricTotal: Schema.Int,
  queriesRun: Schema.Int,
  urlsEvaluated: Schema.Int,
  spamRejected: Schema.Int,
  fullPagesRead: Schema.Int,
  claimsAudited: Schema.Int,
  defectsOpen: Schema.Int,
  elapsedMs: Schema.Int,
  status: ResearchRunStatus,
  message: Schema.optionalKey(Schema.String),
});
export type ResearchProgressEvent = typeof ResearchProgressEvent.Type;

export const ResearchRunRecord = Schema.Struct({
  runId: Schema.String,
  projectId: Schema.NullOr(Schema.String),
  threadId: Schema.String,
  query: Schema.String,
  depth: ResearchDepth,
  scope: ResearchScope,
  status: ResearchRunStatus,
  budget: ResearchBudget,
  rubric: Schema.Array(ResearchRubricItem),
  rounds: Schema.Array(ResearchRoundRecord),
  sources: Schema.Array(ResearchSource),
  claims: Schema.Array(ResearchClaim),
  auditIssues: Schema.Array(ResearchAuditIssue),
  scorecard: Schema.optionalKey(ResearchScorecard),
  answerMarkdown: Schema.String,
  suspiciousWarning: Schema.optionalKey(Schema.String),
  stopReason: Schema.optionalKey(Schema.String),
  checkpointCursor: Schema.optionalKey(Schema.String),
  errorDetail: Schema.optionalKey(Schema.String),
  startedAt: Schema.String,
  updatedAt: Schema.String,
  completedAt: Schema.optionalKey(Schema.String),
});
export type ResearchRunRecord = typeof ResearchRunRecord.Type;

export const ResearchBuildPlanInput = Schema.Struct({
  query: TrimmedNonEmptyString,
  depth: Schema.optionalKey(ResearchDepth),
});
export type ResearchBuildPlanInput = typeof ResearchBuildPlanInput.Type;

export const ResearchBuildPlanResult = Schema.Struct({
  steps: Schema.Array(ResearchPlanStep),
  rubric: Schema.optionalKey(Schema.Array(ResearchRubricItem)),
});
export type ResearchBuildPlanResult = typeof ResearchBuildPlanResult.Type;

export const ResearchExecuteInput = Schema.Struct({
  threadId: ThreadId,
  projectId: Schema.optionalKey(ProjectId),
  query: TrimmedNonEmptyString,
  plan: Schema.Array(ResearchPlanStep),
  depth: Schema.optionalKey(ResearchDepth),
  scope: Schema.optionalKey(ResearchScope),
  folderPath: Schema.optionalKey(Schema.String),
  maxMinutes: Schema.optionalKey(Schema.Number),
  resumeRunId: Schema.optionalKey(Schema.String),
  reuseSources: Schema.optionalKey(Schema.Array(ResearchSource)),
  providerHasNativeSearch: Schema.optionalKey(Schema.Boolean),
});
export type ResearchExecuteInput = typeof ResearchExecuteInput.Type;

export const ResearchExecuteResult = Schema.Struct({
  missingProvider: Schema.Boolean,
  usedNativeSearch: Schema.Boolean,
  answerMarkdown: Schema.String,
  sources: Schema.Array(ResearchSource),
  suspiciousWarning: Schema.optionalKey(Schema.String),
  runId: Schema.optionalKey(Schema.String),
  status: Schema.optionalKey(ResearchRunStatus),
  rubric: Schema.optionalKey(Schema.Array(ResearchRubricItem)),
  claims: Schema.optionalKey(Schema.Array(ResearchClaim)),
  auditIssues: Schema.optionalKey(Schema.Array(ResearchAuditIssue)),
  scorecard: Schema.optionalKey(ResearchScorecard),
  stopReason: Schema.optionalKey(Schema.String),
});
export type ResearchExecuteResult = typeof ResearchExecuteResult.Type;

export const ResearchGetRunInput = Schema.Struct({
  runId: TrimmedNonEmptyString,
});
export type ResearchGetRunInput = typeof ResearchGetRunInput.Type;

export const ResearchRunControlInput = Schema.Struct({
  runId: TrimmedNonEmptyString,
});
export type ResearchRunControlInput = typeof ResearchRunControlInput.Type;

export const ResearchRunControlResult = Schema.Struct({
  ok: Schema.Boolean,
  runId: Schema.String,
  status: ResearchRunStatus,
  message: Schema.optionalKey(Schema.String),
});
export type ResearchRunControlResult = typeof ResearchRunControlResult.Type;

export const ResearchListRunsInput = Schema.Struct({
  threadId: Schema.optionalKey(ThreadId),
  projectId: Schema.optionalKey(ProjectId),
  limit: Schema.optionalKey(Schema.Int),
});
export type ResearchListRunsInput = typeof ResearchListRunsInput.Type;

export const ResearchSaveReportInput = Schema.Struct({
  projectId: ProjectId,
  threadId: ThreadId,
  title: TrimmedNonEmptyString,
  markdown: TrimmedNonEmptyString,
  runId: Schema.optionalKey(Schema.String),
  format: Schema.optionalKey(Schema.Literals(["md", "docx", "pptx", "xlsx", "pdf"])),
  brandTemplateId: Schema.optionalKey(Schema.String),
});
export type ResearchSaveReportInput = typeof ResearchSaveReportInput.Type;

export const ResearchSaveReportResult = Schema.Struct({
  saved: Schema.Boolean,
  fileName: Schema.String,
  documentId: Schema.optionalKey(Schema.String),
  absolutePath: Schema.optionalKey(Schema.String),
  format: Schema.optionalKey(Schema.String),
});
export type ResearchSaveReportResult = typeof ResearchSaveReportResult.Type;

export class ResearchRequestError extends Schema.TaggedError<
  ResearchRequestError,
  { readonly brand: unique symbol }
>()("ResearchRequestError", {
  operation: Schema.String,
  detail: Schema.String,
}) {
  override get message(): string {
    return `Research request '${this.operation}' failed: ${this.detail}`;
  }
}
