import type { OrchestrationV2PlanStep } from "@von/contracts";
import { useGT } from "gt-react";
import { ListTodoIcon, SquareIcon } from "lucide-react";
import { memo } from "react";

import { cn } from "~/lib/utils";
import { WorkingSquaresIcon } from "../../threads/ThreadStatusIndicators";
import { ComposerBanner } from "./ComposerBanner";

export const ComposerTasksMenu = memo(function ComposerTasksMenu(props: {
  steps: ReadonlyArray<OrchestrationV2PlanStep>;
  explanation?: string;
  minimized: boolean;
  onToggleMinimized: () => void;
  embedded?: boolean;
}) {
  const { steps, explanation, minimized, onToggleMinimized, embedded = false } = props;
  const gt = useGT();

  const done = steps.filter((step) => step.status === "completed").length;
  const total = steps.length;
  const current =
    steps.find((step) => step.status === "running") ??
    steps.find((step) => step.status === "pending");

  const list = (
    <ComposerBanner.Scroll className="flex max-h-48 flex-col">
      <ComposerBanner.Children
        render={<ul role="list" />}
        aria-label={gt("Agent tasks")}
        className="pb-1"
      >
        {explanation ? (
          <ComposerBanner.Row render={<li />}>
            <ComposerBanner.Icon />
            <ComposerBanner.Content className="whitespace-normal text-muted-foreground">
              {explanation}
            </ComposerBanner.Content>
          </ComposerBanner.Row>
        ) : null}
        {steps.map((step) => (
          <ComposerBanner.Row render={<li />} key={step.id}>
            <ComposerBanner.Icon>
              {step.status === "completed" ? (
                <svg
                  aria-hidden
                  viewBox="0 0 24 24"
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect
                    width="18"
                    height="18"
                    x="3"
                    y="3"
                    rx="2"
                    strokeWidth={2}
                    className="stroke-muted-foreground/50"
                  />
                  <path
                    d="m8.5 12.25 2.25 2.25 4.75-4.75"
                    strokeWidth={2.5}
                    className="stroke-success"
                  />
                </svg>
              ) : step.status === "running" ? (
                <WorkingSquaresIcon className="text-foreground" />
              ) : (
                <SquareIcon className="text-muted-foreground/50" />
              )}
            </ComposerBanner.Icon>
            <ComposerBanner.Content
              className={cn(
                "whitespace-normal",
                step.status === "completed"
                  ? "text-muted-foreground line-through"
                  : step.status === "running"
                    ? "font-medium text-foreground"
                    : "text-foreground/80",
              )}
            >
              {step.text}
            </ComposerBanner.Content>
          </ComposerBanner.Row>
        ))}
      </ComposerBanner.Children>
    </ComposerBanner.Scroll>
  );

  if (embedded) {
    return list;
  }

  return (
    <ComposerBanner.Attachment data-composer-tasks-drawer="true">
      <ComposerBanner.Root className="flex min-h-0 flex-col after:shrink-0">
        <ComposerBanner.Row
          render={<button type="button" />}
          aria-label={minimized ? gt("Expand tasks") : gt("Minimize tasks")}
          aria-expanded={!minimized}
          onPointerDown={(event) => event.preventDefault()}
          onClick={onToggleMinimized}
        >
          <ComposerBanner.Icon>
            <ListTodoIcon />
          </ComposerBanner.Icon>
          <ComposerBanner.Content className="text-foreground/90">
            {minimized && current
              ? gt("Tasks · {current}", { current: current.text })
              : gt("Tasks", { $context: "noun, agent task list header" })}
          </ComposerBanner.Content>
          <ComposerBanner.Actions>
            <ComposerBanner.Count>
              {done}/{total}
            </ComposerBanner.Count>
            <ComposerBanner.ToggleIcon expanded={!minimized} />
          </ComposerBanner.Actions>
        </ComposerBanner.Row>
        {!minimized ? list : null}
      </ComposerBanner.Root>
    </ComposerBanner.Attachment>
  );
});
