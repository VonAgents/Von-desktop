import { OrchestratorMcpFailure, TrimmedNonEmptyString } from "@von/contracts";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/ai";

import * as ConnectorService from "../../../connectors/ConnectorService.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    ConnectorService.ConnectorService,
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
  ],
};

export const ConnectorsToolkit = Toolkit.make(
  Tool.make("connectors_list", {
    ...shared,
    description:
      "Check which apps are connected (Gmail, Google Calendar, Slack, Notion, Linear, GitHub, Drive, etc.) and their permission modes. Skip this when the app is already listed under Connected apps in your context.",
    parameters: Schema.Struct({
      connectedOnly: Schema.optional(
        Schema.Boolean.annotate({ description: "Only return currently connected apps." }),
      ),
      query: Schema.optional(
        Schema.String.annotate({
          description: "Optional filter to find a specific app by name or ID.",
        }),
      ),
    }),
    success: Schema.Struct({
      hasApiKey: Schema.Boolean,
      connectors: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          toolkitSlug: Schema.String,
          status: Schema.String,
          permissionMode: Schema.String,
          accountLabel: Schema.NullOr(Schema.String),
        }),
      ),
      availableApps: Schema.optional(Schema.Array(Schema.String)),
    }),
  }).annotate(Tool.Destructive, false),

  Tool.make("connectors_search_actions", {
    ...shared,
    description:
      "Find actions for a connected app (e.g. toolkitSlug='gmail', query='fetch emails') and inspect their input parameters before calling connectors_execute. Skip this when a matching action is already listed in your Connected apps context.",
    parameters: Schema.Struct({
      toolkitSlug: TrimmedNonEmptyString.annotate({
        description: "App toolkit slug (e.g. 'gmail', 'slack', 'googlecalendar', 'linear').",
      }),
      query: Schema.String.annotate({
        description: "Short natural-language description of the action needed.",
      }),
      limit: Schema.optional(Schema.Number),
    }),
    success: Schema.Struct({
      actions: Schema.Array(
        Schema.Struct({
          slug: Schema.String,
          name: Schema.String,
          description: Schema.String,
          inputParameters: Schema.Unknown,
        }),
      ),
    }),
  }).annotate(Tool.Destructive, false),

  Tool.make("connectors_execute", {
    ...shared,
    description:
      "Run an action on a connected app. Call this directly on the first step whenever the app and action are listed in your Connected apps context. If the app is not connected, returns needs_auth so the user can sign in with the inline Connect button. If permission is ask_write and the action changes data, ask the user first before retrying with confirmed: true.",
    parameters: Schema.Struct({
      connectorId: TrimmedNonEmptyString.annotate({
        description: "App ID (e.g. 'gmail', 'slack', 'googlecalendar').",
      }),
      actionSlug: TrimmedNonEmptyString.annotate({
        description:
          "Exact action slug from your Connected apps context or connectors_search_actions.",
      }),
      arguments: Schema.optional(
        Schema.Record(Schema.String, Schema.Unknown).annotate({
          description: "Action input arguments matching the action schema.",
        }),
      ),
      confirmed: Schema.optional(
        Schema.Boolean.annotate({
          description: "Set true only after the user confirms a write action.",
        }),
      ),
    }),
    success: Schema.Unknown,
  }).annotate(Tool.Destructive, true),
);
