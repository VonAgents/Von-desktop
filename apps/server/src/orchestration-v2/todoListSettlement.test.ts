import { describe, expect, it } from "@effect/vitest";
import {
  EventId,
  NodeId,
  PlanId,
  ProviderInstanceId,
  ProviderThreadId,
  ProviderTurnId,
  RunId,
  ThreadId,
  TurnItemId,
  type OrchestrationV2ExecutionNode,
} from "@von/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import {
  settleRunTodoLists,
  type TodoListPlan,
  type TodoListTurnItem,
} from "./todoListSettlement.ts";

const threadId = ThreadId.make("thread-1");
const runId = RunId.make("run-1");
const nodeId = NodeId.make("node-todo-1");
const rootNodeId = NodeId.make("node-root-1");
const planId = PlanId.make("plan-todo-1");
const itemId = TurnItemId.make("item-todo-1");
const providerInstanceId = ProviderInstanceId.make("antigravity");
const providerThreadId = ProviderThreadId.make("provider-thread-1");
const providerTurnId = ProviderTurnId.make("provider-turn-1");
const startedAt = DateTime.makeUnsafe("2026-12-28T10:30:00.000Z");
const completedAt = DateTime.makeUnsafe("2026-12-28T10:30:10.000Z");

const makeAllocator = () => {
  let seq = 0;
  return () => Effect.succeed(EventId.make(`event-${++seq}`));
};

const makeNode = (
  status: OrchestrationV2ExecutionNode["status"],
): OrchestrationV2ExecutionNode => ({
  id: nodeId,
  threadId,
  runId,
  parentNodeId: rootNodeId,
  rootNodeId,
  kind: "todo_list",
  status,
  countsForRun: false,
  providerThreadId,
  providerTurnId,
  nativeItemRef: null,
  runtimeRequestId: null,
  checkpointScopeId: null,
  startedAt,
  completedAt: status === "running" ? null : completedAt,
});

const makeTurnItem = (
  status: TodoListTurnItem["status"],
  steps: TodoListTurnItem["steps"],
): TodoListTurnItem => ({
  id: itemId,
  threadId,
  runId,
  nodeId,
  providerThreadId,
  providerTurnId,
  nativeItemRef: null,
  parentItemId: null,
  ordinal: 1,
  type: "todo_list",
  planId,
  status,
  title: null,
  startedAt,
  completedAt: status === "running" ? null : startedAt,
  updatedAt: startedAt,
  steps,
});

describe("todoListSettlement", () => {
  it.live(
    "completes active plan, running step with duration, node, and turn item on run completion",
    () =>
      Effect.gen(function* () {
        const steps: TodoListPlan["steps"] = [
          { id: "step-1", text: "Research folklore", status: "completed", durationMs: 2500 },
          {
            id: "step-2",
            text: "Compile report",
            status: "running",
            durationAnchorAt: "2026-12-28T10:30:04.000Z",
          },
          {
            id: "step-3",
            text: "Optional appendix",
            status: "pending",
            durationAnchorAt: "2026-12-28T10:30:04.000Z",
          },
        ];
        const plan: TodoListPlan = {
          id: planId,
          threadId,
          runId,
          nodeId,
          kind: "todo_list",
          status: "active",
          steps,
        };
        const events = yield* settleRunTodoLists({
          run: { id: runId, threadId, providerInstanceId },
          todoLists: {
            plans: [plan],
            nodes: [makeNode("running")],
            turnItems: [makeTurnItem("completed", steps)],
          },
          status: "completed",
          completedAt,
          allocateEventId: makeAllocator(),
        });

        expect(events).toHaveLength(3);
        const planEvent = events.find((event) => event.type === "plan.updated");
        const nodeEvent = events.find((event) => event.type === "node.updated");
        const itemEvent = events.find((event) => event.type === "turn-item.updated");

        expect(planEvent?.payload).toMatchObject({
          status: "completed",
          steps: [
            { id: "step-1", text: "Research folklore", status: "completed", durationMs: 2500 },
            { id: "step-2", text: "Compile report", status: "completed", durationMs: 6000 },
            { id: "step-3", text: "Optional appendix", status: "pending" },
          ],
        });
        if (planEvent?.type === "plan.updated" && planEvent.payload.kind === "todo_list") {
          expect(planEvent.payload.steps[2]?.durationAnchorAt).toBeUndefined();
        }
        expect(nodeEvent?.payload).toMatchObject({ status: "completed", completedAt });
        // Even when the provider marked the snapshot item completed early, its steps must settle.
        expect(itemEvent?.payload).toMatchObject({
          status: "completed",
          steps: [
            { id: "step-1", text: "Research folklore", status: "completed", durationMs: 2500 },
            { id: "step-2", text: "Compile report", status: "completed", durationMs: 6000 },
            { id: "step-3", text: "Optional appendix", status: "pending" },
          ],
        });
      }),
  );

  it.live(
    "supersedes active plan and demotes running steps on interrupted/failed/cancelled runs",
    () =>
      Effect.gen(function* () {
        const steps: TodoListPlan["steps"] = [
          { id: "step-1", text: "Research folklore", status: "completed", durationMs: 1200 },
          {
            id: "step-2",
            text: "Compile report",
            status: "running",
            durationAnchorAt: "2026-12-28T10:30:05.000Z",
          },
        ];
        const plan: TodoListPlan = {
          id: planId,
          threadId,
          runId,
          nodeId,
          kind: "todo_list",
          status: "active",
          steps,
        };
        const events = yield* settleRunTodoLists({
          run: { id: runId, threadId, providerInstanceId },
          todoLists: {
            plans: [plan],
            nodes: [makeNode("running")],
            turnItems: [makeTurnItem("running", steps)],
          },
          status: "interrupted",
          completedAt,
          allocateEventId: makeAllocator(),
        });

        const planEvent = events.find((event) => event.type === "plan.updated");
        const nodeEvent = events.find((event) => event.type === "node.updated");
        const itemEvent = events.find((event) => event.type === "turn-item.updated");

        expect(planEvent?.payload).toMatchObject({
          status: "superseded",
          steps: [
            { id: "step-1", text: "Research folklore", status: "completed", durationMs: 1200 },
            { id: "step-2", text: "Compile report", status: "pending" },
          ],
        });
        expect(nodeEvent?.payload).toMatchObject({ status: "interrupted", completedAt });
        expect(itemEvent?.payload).toMatchObject({
          status: "interrupted",
          completedAt,
          steps: [
            { id: "step-1", text: "Research folklore", status: "completed", durationMs: 1200 },
            { id: "step-2", text: "Compile report", status: "pending" },
          ],
        });
      }),
  );

  it.live("skips already-settled plans while closing any lingering open node or turn item", () =>
    Effect.gen(function* () {
      const steps: TodoListPlan["steps"] = [{ id: "step-1", text: "Done", status: "completed" }];
      const plan: TodoListPlan = {
        id: planId,
        threadId,
        runId,
        nodeId,
        kind: "todo_list",
        status: "completed",
        steps,
      };
      const events = yield* settleRunTodoLists({
        run: { id: runId, threadId, providerInstanceId },
        todoLists: {
          plans: [plan],
          nodes: [makeNode("completed")],
          turnItems: [makeTurnItem("completed", steps)],
        },
        status: "completed",
        completedAt,
        allocateEventId: makeAllocator(),
      });

      expect(events).toEqual([]);
    }),
  );
});
