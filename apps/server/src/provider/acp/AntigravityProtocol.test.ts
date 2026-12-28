import { describe, expect, it } from "@effect/vitest";
import type * as EffectAcpSchema from "effect-acp/compat";

import { makeAntigravityUpdateStepsPlans } from "./AntigravityProtocol.ts";

describe("makeAntigravityUpdateStepsPlans", () => {
  it("maps done, in_progress, pending, and skipped update_steps statuses into ACP plan entries", () => {
    const transform = makeAntigravityUpdateStepsPlans();
    const result = transform({
      sessionId: "sess-1",
      update: {
        sessionUpdate: "tool_call",
        toolCallId: "call-1",
        title: "Run update_steps",
        kind: "other",
        status: "completed",
        rawInput: {
          steps: [
            { title: "Gather sources", status: "done" },
            { title: "Draft summary", status: "in_progress" },
            { title: "Review citations", status: "pending" },
            { title: "Optional appendix", status: "skipped" },
          ],
        },
      },
    } as EffectAcpSchema.SessionNotification);

    expect(result?.update).toEqual({
      sessionUpdate: "plan",
      entries: [
        { content: "Gather sources", priority: "medium", status: "completed" },
        { content: "Draft summary", priority: "medium", status: "in_progress" },
        { content: "Review citations", priority: "medium", status: "pending" },
        { content: "Optional appendix", priority: "medium", status: "cancelled" },
      ],
    });
  });

  it("drops step-less updates for tracked update_steps tool calls and passes unrelated calls through", () => {
    const transform = makeAntigravityUpdateStepsPlans();
    expect(
      transform({
        sessionId: "sess-1",
        update: {
          sessionUpdate: "tool_call",
          toolCallId: "call-2",
          title: "Run update_steps",
          kind: "other",
          status: "in_progress",
        },
      } as EffectAcpSchema.SessionNotification),
    ).toBeUndefined();

    expect(
      transform({
        sessionId: "sess-1",
        update: {
          sessionUpdate: "tool_call_update",
          toolCallId: "call-2",
          status: "completed",
        },
      } as EffectAcpSchema.SessionNotification),
    ).toBeUndefined();

    const other: EffectAcpSchema.SessionNotification = {
      sessionId: "sess-1",
      update: {
        sessionUpdate: "tool_call",
        toolCallId: "call-3",
        title: "Read file",
        kind: "read",
        status: "in_progress",
      },
    } as EffectAcpSchema.SessionNotification;
    expect(transform(other)).toBe(other);
  });
});
