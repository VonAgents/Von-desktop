import type { ResearchProgressEvent, ResearchScorecard, ResearchSource } from "@von/contracts";
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  ExternalLinkIcon,
  FileTextIcon,
  PauseIcon,
  PlayIcon,
  ShieldAlertIcon,
  SquareIcon,
  ZapIcon,
} from "lucide-react";
import { useState } from "react";
import { T, useGT } from "gt-react";

import { Button } from "../ui/button";

export type ResearchExportFormat = "md" | "docx" | "pptx" | "xlsx" | "pdf";

const TIER_LABELS: Readonly<Record<string, string>> = {
  official: "Official",
  academic: "Academic",
  primary: "Primary",
  reputable_press: "Press",
  secondary: "Secondary",
  low_trust: "Low trust",
};

function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return min > 0 ? `${min}m ${sec}s` : `${sec}s`;
}

export function ResearchSourcesPanel({
  sources,
  suspiciousWarning,
  scorecard,
  progress,
  onSaveReport,
  onPause,
  onResume,
  onFinishEarly,
  onCancel,
  savingReport = false,
}: {
  readonly sources: ReadonlyArray<ResearchSource>;
  readonly suspiciousWarning?: string;
  readonly scorecard?: ResearchScorecard;
  readonly progress?: ResearchProgressEvent;
  readonly onSaveReport?: (format?: ResearchExportFormat) => void;
  readonly onPause?: () => void;
  readonly onResume?: () => void;
  readonly onFinishEarly?: () => void;
  readonly onCancel?: () => void;
  readonly savingReport?: boolean;
}) {
  const gt = useGT();
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [expandedSource, setExpandedSource] = useState<number | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  if (sources.length === 0 && !progress) return null;

  const handleCopyCitation = (source: ResearchSource) => {
    const citation = `[${source.index}] ${source.title}${source.publishedDate ? ` (${source.publishedDate})` : ""}: ${source.url}`;
    void navigator.clipboard.writeText(citation);
    setCopiedIndex(source.index);
    window.setTimeout(() => setCopiedIndex(null), 1_500);
  };

  const isRunning = progress?.status === "running";
  const isPaused = progress?.status === "paused";

  return (
    <div className="space-y-3 border-t border-border/60 pt-3" data-research-sources-panel="true">
      {progress && (isRunning || isPaused) ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/70 bg-muted/30 px-2.5 py-2 text-xs">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span
              className={`size-2 shrink-0 rounded-full ${isPaused ? "bg-warning" : "animate-pulse bg-primary"}`}
            />
            <span className="truncate font-medium text-foreground">
              {gt("Deep Research · Round {round}/{maxRounds}", {
                round: progress.round,
                maxRounds: progress.maxRounds,
              })}
            </span>
            <span className="hidden text-muted-foreground sm:inline">
              · {gt("{count} full pages", { count: progress.fullPagesRead })} ·{" "}
              {formatElapsed(progress.elapsedMs)}
            </span>
          </div>
          <div className="flex items-center gap-1">
            {isRunning && onPause ? (
              <Button size="micro" variant="ghost-muted" onClick={onPause}>
                <PauseIcon className="mr-1 size-3" aria-hidden="true" />
                <T>Pause</T>
              </Button>
            ) : null}
            {isPaused && onResume ? (
              <Button size="micro" variant="outline" onClick={onResume}>
                <PlayIcon className="mr-1 size-3" aria-hidden="true" />
                <T>Resume</T>
              </Button>
            ) : null}
            {(isRunning || isPaused) && onFinishEarly ? (
              <Button size="micro" variant="ghost-muted" onClick={onFinishEarly}>
                <ZapIcon className="mr-1 size-3" aria-hidden="true" />
                <T>Finish now</T>
              </Button>
            ) : null}
            {(isRunning || isPaused) && onCancel ? (
              <Button size="micro" variant="ghost-muted" onClick={onCancel}>
                <SquareIcon className="mr-1 size-3" aria-hidden="true" />
                <T>Stop</T>
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-foreground">
            {gt("Research sources ({count})", { count: sources.length })}
          </span>
          {scorecard ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 text-2xs text-muted-foreground">
              {scorecard.criticalDefectsOpen === 0 ? (
                <CheckCircle2Icon className="size-3 text-success" aria-hidden="true" />
              ) : (
                <ShieldAlertIcon className="size-3 text-warning" aria-hidden="true" />
              )}
              {gt("{verified} verified · {conflicts} conflicts · {defects} critical", {
                verified: scorecard.multiSourceVerified,
                conflicts: scorecard.conflictsFound,
                defects: scorecard.criticalDefectsOpen,
              })}
            </span>
          ) : null}
        </div>
        {onSaveReport ? (
          <div className="relative flex items-center gap-1">
            <Button
              size="xs"
              variant="outline"
              disabled={savingReport}
              onClick={() => onSaveReport("md")}
            >
              <FileTextIcon className="mr-1 size-3" aria-hidden="true" />
              <T>Save report</T>
            </Button>
            <Button
              size="icon-xs"
              variant="outline"
              disabled={savingReport}
              aria-label={gt("Export report format")}
              onClick={() => setExportMenuOpen((v) => !v)}
            >
              <ChevronDownIcon className="size-3" aria-hidden="true" />
            </Button>
            {exportMenuOpen ? (
              <div className="absolute right-0 top-full z-20 mt-1 min-w-36 rounded-md border border-border bg-popover p-1 shadow-md">
                {(
                  [
                    ["md", "Markdown (.md)"],
                    ["docx", "Word (.docx)"],
                    ["pptx", "Slides (.pptx)"],
                    ["xlsx", "Excel (.xlsx)"],
                    ["pdf", "PDF (.pdf)"],
                  ] as const
                ).map(([fmt, label]) => (
                  <button
                    key={fmt}
                    type="button"
                    className="flex w-full items-center rounded px-2 py-1 text-left text-xs text-foreground hover:bg-accent"
                    onClick={() => {
                      setExportMenuOpen(false);
                      onSaveReport(fmt);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {suspiciousWarning ? (
        <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-xs text-foreground">
          <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
          <span>{suspiciousWarning}</span>
        </div>
      ) : null}

      <div className="space-y-2">
        {sources.map((source) => {
          const isExpanded = expandedSource === source.index;
          const passage = source.passages?.[0];
          const tierLabel = source.sourceTier ? TIER_LABELS[source.sourceTier] : undefined;
          return (
            <div
              key={source.index}
              className="space-y-1 rounded-md border border-border/60 bg-background p-2.5 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-start gap-1 text-left font-medium text-foreground hover:underline"
                  onClick={() => setExpandedSource(isExpanded ? null : source.index)}
                >
                  {isExpanded ? (
                    <ChevronDownIcon className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRightIcon className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
                  )}
                  <span className="truncate">
                    [{source.index}] {source.title}
                  </span>
                </button>
                <span className="shrink-0 text-2xs text-muted-foreground">{source.domain}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 pl-4 text-2xs text-muted-foreground">
                {tierLabel ? (
                  <span className="rounded bg-muted px-1.5 py-0.5 font-medium text-foreground/80">
                    {tierLabel}
                  </span>
                ) : null}
                {source.publishedDate ? <span>{source.publishedDate}</span> : null}
                {source.fetchedFullText ? (
                  <span className="rounded bg-muted px-1.5 py-0.5">
                    {source.contentType === "pdf" ? "PDF" : gt("Full page")}
                  </span>
                ) : null}
                {source.discoveredVia === "citation_chase" ? (
                  <span className="rounded bg-primary/10 px-1.5 py-0.5 text-primary">
                    <T>Chased primary</T>
                  </span>
                ) : null}
                {source.warning ? (
                  <span className="rounded bg-warning/15 px-1.5 py-0.5 text-warning">
                    <T>Untrusted text isolated</T>
                  </span>
                ) : null}
              </div>
              <p className="line-clamp-3 pl-4 text-muted-foreground">{source.snippet}</p>
              {isExpanded && passage ? (
                <blockquote className="ml-4 rounded border-l-2 border-primary/40 bg-muted/30 px-2.5 py-1.5 text-2xs text-foreground/90">
                  <span className="font-medium text-muted-foreground">
                    {passage.heading ? `${passage.heading} · ` : ""}
                    {passage.page ? `p.${passage.page} · ` : ""}
                    {passage.id}:{" "}
                  </span>
                  {passage.text}
                </blockquote>
              ) : null}
              <div className="flex items-center justify-between gap-2 pl-4 pt-1">
                <span className="text-2xs text-muted-foreground">
                  <T>Untrusted web content</T>
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    size="micro"
                    variant="ghost-muted"
                    onClick={() => handleCopyCitation(source)}
                  >
                    <CopyIcon className="mr-1 size-3" aria-hidden="true" />
                    {copiedIndex === source.index ? gt("Copied") : gt("Copy citation")}
                  </Button>
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-2xs font-medium text-primary hover:underline"
                  >
                    <ExternalLinkIcon className="size-3" aria-hidden="true" />
                    <T>Open</T>
                  </a>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
