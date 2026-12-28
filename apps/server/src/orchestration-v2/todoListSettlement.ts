import {
  isOrchestrationV2WorkActive,
  type EventId,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2ExecutionNode,
  type OrchestrationV2PlanArtifact,
  type OrchestrationV2PlanStep,
  type OrchestrationV2Run,
  type OrchestrationV2TurnItem,
  type PlanId,
} from "@von/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

export type TodoListPlan = Extract<OrchestrationV2PlanArtifact, { readonly kind: "todo_list" }>;
export type TodoListTurnItem = Extract<OrchestrationV2TurnItem, { readonly type: "todo_list" }>;

export interface RunTodoLists {
  readonly plans: ReadonlyArray<TodoListPlan>;
  readonly nodes: ReadonlyArray<OrchestrationV2ExecutionNode>;
  readonly turnItems: ReadonlyArray<OrchestrationV2TurnItem>;
}

export type RunTodoListTerminalStatus = Extract<
  OrchestrationV2Run["status"],
  "completed" | "failed" | "interrupted" | "cancelled"
>;

function settlePlanStep(
  step: OrchestrationV2PlanStep,
  terminalStatus: RunTodoListTerminalStatus,
  completedAtMs: number,
): OrchestrationV2PlanStep {
  const base = { id: step.id, text: step.text };
  if (step.status === "completed") {
    return step.durationMs === undefined
      ? { ...base, status: "completed" }
      : { ...base, status: "completed", durationMs: step.durationMs };
  }
  if (step.status === "running") {
    if (terminalStatus === "completed") {
      const anchorMs =
        step.durationAnchorAt === undefined ? completedAtMs : Date.parse(step.durationAnchorAt);
      const durationMs = Number.isFinite(anchorMs) ? Math.max(0, completedAtMs - anchorMs) : 0;
      return durationMs > 0
        ? { ...base, status: "completed", durationMs }
        : { ...base, status: "completed" };
    }
    return { ...base, status: "pending" };
  }
  return { ...base, status: "pending" };
}

function stepsEqual(
  left: ReadonlyArray<OrchestrationV2PlanStep>,
  right: ReadonlyArray<OrchestrationV2PlanStep>,
): boolean {
  return (
    left.length === right.length &&
    left.every((step, index) => {
      const other = right[index];
      return (
        other !== undefined &&
        step.id === other.id &&
        step.text === other.text &&
        step.status === other.status &&
        step.durationMs === other.durationMs &&
        step.durationAnchorAt === other.durationAnchorAt
      );
    })
  );
}

/**
 * Settles a run's `todo_list` plans, nodes, and turn items when the run terminates.
 * Completed runs close active lists and complete `running` steps; non-completed runs
 * supersede active lists and demote `running` steps to `pending`.
 */
export const settleRunTodoLists = Effect.fn("todoListSettlement.settleRunTodoLists")(function* <
  E,
>(input: {
  readonly run: Pick<OrchestrationV2Run, "id" | "threadId" | "providerInstanceId">;
  readonly todoLists: RunTodoLists;
  readonly status: RunTodoListTerminalStatus;
  readonly completedAt: DateTime.Utc;
  readonly allocateEventId: () => Effect.Effect<EventId, E>;
}): Effect.fn.Return<ReadonlyArray<OrchestrationV2DomainEvent>, E> {
  const { run, todoLists, status, completedAt, allocateEventId } = input;
  const completedAtMs = DateTime.toEpochMillis(completedAt);
  const nextPlanStatus = status === "completed" ? ("completed" as const) : ("superseded" as const);
  const events: Array<OrchestrationV2DomainEvent> = [];
  const settledStepsByPlanId = new Map<PlanId, ReadonlyArray<OrchestrationV2PlanStep>>();

  for (const plan of todoLists.plans) {
    if (plan.runId !== run.id || (plan.status !== "active" && plan.status !== "draft")) continue;
    const steps = plan.steps.map((step) => settlePlanStep(step, status, completedAtMs));
    settledStepsByPlanId.set(plan.id, steps);
    events.push({
      id: yield* allocateEventId(),
      type: "plan.updated",
      threadId: plan.threadId,
      runId: run.id,
      nodeId: plan.nodeId,
      providerInstanceId: run.providerInstanceId,
      occurredAt: completedAt,
      payload: { ...plan, status: nextPlanStatus, steps },
    });
  }

  for (const node of todoLists.nodes) {
    if (
      node.runId !== run.id ||
      node.kind !== "todo_list" ||
      !isOrchestrationV2WorkActive(node.status)
    ) {
      continue;
    }
    events.push({
      id: yield* allocateEventId(),
      type: "node.updated",
      threadId: node.threadId,
      runId: run.id,
      nodeId: node.id,
      providerInstanceId: run.providerInstanceId,
      occurredAt: completedAt,
      payload: { ...node, status, completedAt },
    });
  }

  for (const item of todoLists.turnItems) {
    if (item.runId !== run.id || item.type !== "todo_list") continue;
    const itemIsActive = isOrchestrationV2WorkActive(item.status);
    const settledSteps =
      settledStepsByPlanId.get(item.planId) ??
      (itemIsActive
        ? item.steps.map((step) => settlePlanStep(step, status, completedAtMs))
        : undefined);
    const stepsChanged = settledSteps !== undefined && !stepsEqual(item.steps, settledSteps);
    if (!itemIsActive && !stepsChanged) continue;
    events.push({
      id: yield* allocateEventId(),
      type: "turn-item.updated",
      threadId: item.threadId,
      runId: run.id,
      ...(item.nodeId === null ? {} : { nodeId: item.nodeId }),
      providerInstanceId: run.providerInstanceId,
      occurredAt: completedAt,
      payload: {
        ...item,
        status: itemIsActive ? status : item.status,
        completedAt: item.completedAt ?? completedAt,
        updatedAt: completedAt,
        ...(stepsChanged && settledSteps !== undefined ? { steps: settledSteps } : {}),
      },
    });
  }

  return events;
});
