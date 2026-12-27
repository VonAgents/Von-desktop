import type { OrchestrationV2PlanStep } from "@von/contracts";
import { useGT } from "gt-react";
import { CheckCircle2Icon, CircleIcon, ListTodoIcon, Loader2Icon } from "lucide-react";
import { memo } from "react";

import { cn } from "~/lib/utils";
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
    <ComposerBanner.Scroll className="flex max-h-48 flex-col px-1 py-1">
      <ComposerBanner.Children render={<ul role="list" />} aria-label={gt("Agent tasks")}>
        {explanation ? (
          <ComposerBanner.Row render={<li />}>
            <ComposerBanner.Icon />
            <ComposerBanner.Content className="whitespace-normal text-muted-foreground">
              {explanation}
            </ComposerBanner.Content>
          </ComposerBanner.Row>
        ) : null}
        {steps.map((step) => (
          <ComposerBanner.Row render={<li />} key={`${step.status}:${step.text}`}>
            <ComposerBanner.Icon>
              {step.status === "completed" ? (
                <CheckCircle2Icon className="text-success" />
              ) : step.status === "running" ? (
                <Loader2Icon className="animate-spin text-primary" />
              ) : (
                <CircleIcon className="text-muted-foreground/60" />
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

  if (embedded) return list;

  return (
    <div
      data-composer-top-tray="true"
      data-composer-tasks-drawer="true"
      className="oc-composer-radius oc-composer-raised oc-composer-outline relative z-10 mb-2 flex min-h-0 w-full flex-col overflow-hidden bg-(--chat-composer-glass-surface) text-foreground text-xs/4 [--composer-banner-icon-column:--spacing(6)] after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit]"
    >
      <ComposerBanner.Row
        render={<button type="button" />}
        aria-label={minimized ? gt("Expand tasks") : gt("Minimize tasks")}
        aria-expanded={!minimized}
        className={cn(
          "px-2 py-1.5 transition-colors hover:bg-foreground/4 [&:is(button)]:rounded-none",
          !minimized && "border-b border-border/60",
        )}
        onPointerDown={(event) => event.preventDefault()}
        onClick={onToggleMinimized}
      >
        <ComposerBanner.Icon>
          <ListTodoIcon />
        </ComposerBanner.Icon>
        <ComposerBanner.Content className="font-medium text-foreground/90">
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
    </div>
  );
});
