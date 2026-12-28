import {
  DEEP_THINKING_DEFAULT_MAX_MINUTES,
  DEEP_THINKING_MAX_MINUTES,
  DEEP_THINKING_MIN_MINUTES,
  OrchestratorMcpFailure,
} from "@von/contracts";
import * as Effect from "effect/Effect";

import { readFullPage } from "../../../research/pageReader.ts";
import * as ResearchService from "../../../research/ResearchService.ts";
import { CHAT_DEEP_THINKING_MCP_CAPABILITY } from "../../chatToolPolicy.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { loadCaller } from "../../threadAccess.ts";
import { ResearchToolkit } from "./tools.ts";

const handlers = {
  research_web: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const context = yield* loadCaller();
      const caller = context.caller;
      if (caller === undefined) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "research_web requires an active chat thread.",
        });
      }
      const research = yield* ResearchService.ResearchService;
      const depth = input.depth ?? "deep";
      const plan = yield* research
        .buildPlan(input.query, depth)
        .pipe(
          Effect.mapError(
            (err) =>
              new OrchestratorMcpFailure({ code: "orchestration_error", message: err.message }),
          ),
        );
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const isChatDeepThinking =
        scope.projectKind === "chat" && scope.capabilities.has(CHAT_DEEP_THINKING_MCP_CAPABILITY);
      const effectiveMaxMinutes = isChatDeepThinking
        ? Math.min(
            DEEP_THINKING_MAX_MINUTES,
            Math.max(
              DEEP_THINKING_MIN_MINUTES,
              input.maxMinutes ?? DEEP_THINKING_DEFAULT_MAX_MINUTES,
            ),
          )
        : input.maxMinutes;
      return yield* research
        .executeResearch({
          threadId: caller.id,
          projectId: caller.projectId,
          query: input.query,
          plan: plan.steps,
          depth,
          scope: input.scope ?? "web",
          ...(input.folderPath ? { folderPath: input.folderPath } : {}),
          ...(effectiveMaxMinutes !== undefined ? { maxMinutes: effectiveMaxMinutes } : {}),
          ...(input.resumeRunId ? { resumeRunId: input.resumeRunId } : {}),
        })
        .pipe(
          Effect.mapError(
            (err) =>
              new OrchestratorMcpFailure({ code: "orchestration_error", message: err.message }),
          ),
        );
    }),
  ),
  read_url: McpToolAccess.actsAsCaller((input) =>
    Effect.tryPromise({
      try: async () => {
        const page = await readFullPage(input.url);
        return {
          url: page.url,
          finalUrl: page.finalUrl,
          title: page.title,
          wordCount: page.wordCount,
          contentType: page.contentType,
          ...(page.publishedDate ? { publishedDate: page.publishedDate } : {}),
          text: page.text.slice(0, 40_000),
          outboundUrls: [...page.outboundUrls],
          ...(page.untrustedWarning ? { untrustedWarning: page.untrustedWarning } : {}),
        };
      },
      catch: (err) =>
        new OrchestratorMcpFailure({
          code: "orchestration_error",
          message: err instanceof Error ? err.message : String(err),
        }),
    }),
  ),
  get_research_status: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const research = yield* ResearchService.ResearchService;
      const run = yield* research
        .getRun(input.runId)
        .pipe(
          Effect.mapError(
            (err) =>
              new OrchestratorMcpFailure({ code: "orchestration_error", message: err.message }),
          ),
        );
      return run ? { found: true, run } : { found: false };
    }),
  ),
} satisfies McpToolAccess.Handlers<typeof ResearchToolkit.tools>;

export const layer = McpToolAccess.toLayer(ResearchToolkit, {
  research_web: handlers.research_web,
  read_url: handlers.read_url,
  get_research_status: handlers.get_research_status,
});
