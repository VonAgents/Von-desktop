import type { EnvironmentId, GeneratedDocument, ScopedThreadRef } from "@von/contracts";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FolderOpenIcon,
  Maximize2Icon,
  Minimize2Icon,
  PencilIcon,
  BotIcon,
  Undo2Icon,
  XIcon,
} from "lucide-react";
import { msg } from "gt-react";
import { useState } from "react";

import {
  officeApplyRedlineAction,
  officeEditSelection,
  officeFileHash,
  officeListRedlines,
  officeListRevisions,
  officeRestoreRevision,
  officeSaveBytes,
  uint8ToBase64,
} from "~/components/files/office/officeEditState";
import { OfficeInlineEditBar } from "~/components/files/office/OfficeInlineEditBar";
import { m } from "~/i18n/messages";
import { cn } from "~/lib/utils";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";

import { DocumentFormatIcon } from "../panel/DocumentFallbackCard";
import { DocumentViewer } from "../panel/DocumentViewer";
import { useDocumentFileActions } from "../panel/useDocumentFileActions";
import { createdDocumentLineText } from "./createdDocumentLine";

const EDITABLE_FORMATS = new Set(["docx", "xlsx", "pptx", "md"]);

/**
 * A built document shown in the conversation itself, like a canvas: calm read-only preview by
 * default with toolbar hidden, Edit toggle revealing live BetterOffice / Tiptap editing,
 * pre-edit revision backup + Undo, external-modification conflict guard, floating AI edit bar,
 * and Expand-to-full-view toggle.
 */
export function InlineDocumentCanvas(props: {
  readonly document: GeneratedDocument;
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef | null;
  readonly workspaceRoot: string | null;
}) {
  const { document: doc } = props;
  const [expanded, setExpanded] = useState(true);
  const [maximized, setMaximized] = useState(false);
  const [editing, setEditing] = useState(false);
  const [showAiBar, setShowAiBar] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "conflict" | "error">(
    "idle",
  );
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [lastHash, setLastHash] = useState<string | undefined>(undefined);
  const [reloadNonce, setReloadNonce] = useState(0);

  const canEdit = EDITABLE_FORMATS.has(doc.format) && props.threadRef !== null;
  const fileActions = useDocumentFileActions(props.environmentId);
  const openNative = () => fileActions.openNative(doc, props.workspaceRoot);
  const openFolder = () => fileActions.openFolder(doc, props.workspaceRoot);
  const save = () => void fileActions.download(doc);

  const hashQuery = useEnvironmentQuery(
    canEdit
      ? officeFileHash({
          environmentId: props.environmentId,
          input: { projectId: doc.projectId, filePath: doc.absolutePath },
        })
      : null,
  );
  const revisionsQuery = useEnvironmentQuery(
    canEdit
      ? officeListRevisions({
          environmentId: props.environmentId,
          input: { projectId: doc.projectId, filePath: doc.absolutePath },
        })
      : null,
  );
  const redlinesQuery = useEnvironmentQuery(
    doc.format === "docx"
      ? officeListRedlines({
          environmentId: props.environmentId,
          input: { projectId: doc.projectId, filePath: doc.absolutePath },
        })
      : null,
  );

  const saveCmd = useAtomCommand(officeSaveBytes, "Save document");
  const restoreCmd = useAtomCommand(officeRestoreRevision, "Undo document edit");
  const redlineCmd = useAtomCommand(officeApplyRedlineAction, "Apply Track Changes action");
  const editSelCmd = useAtomCommand(officeEditSelection, "Ask AI to edit selection");

  const effectiveHash = lastHash ?? hashQuery.data?.contentHash;
  const latestRevision = revisionsQuery.data?.[0];

  const handleSaveBytes = async (bytes: Uint8Array) => {
    setSaveState("saving");
    setSaveMessage(null);
    const outcome = await saveCmd({
      environmentId: props.environmentId,
      input: {
        projectId: doc.projectId,
        threadId: doc.threadId,
        filePath: doc.absolutePath,
        bytesBase64: uint8ToBase64(bytes),
        ...(effectiveHash ? { expectedHash: effectiveHash } : {}),
        summary: m(msg("Edited in chat canvas")),
      },
    });
    const res = outcome._tag === "Success" ? outcome.value : null;
    if (!res) {
      setSaveState("error");
      return;
    }
    if (res.conflict || res.locked) {
      setSaveState("conflict");
      setSaveMessage(res.message ?? m(msg("File changed externally or is open in another app.")));
      return;
    }
    if (res.saved) {
      setSaveState("saved");
      if (res.contentHash) setLastHash(res.contentHash);
      if (res.verification && !res.verification.ok) {
        setSaveMessage(
          m(msg("{count} formula issue(s) found", { count: res.verification.errorCount })),
        );
      }
      window.setTimeout(() => setSaveState("idle"), 2_000);
    } else {
      setSaveState("error");
      setSaveMessage(res.message ?? null);
    }
  };

  const handleUndo = async () => {
    if (!latestRevision) return;
    setSaveState("saving");
    const outcome = await restoreCmd({
      environmentId: props.environmentId,
      input: { projectId: doc.projectId, revisionId: latestRevision.revisionId },
    });
    const res = outcome._tag === "Success" ? outcome.value : null;
    if (res?.restored) {
      setLastHash(res.contentHash);
      setSaveState("saved");
      setReloadNonce((n) => n + 1);
      window.setTimeout(() => setSaveState("idle"), 2_000);
    } else {
      setSaveState("error");
    }
  };

  const handleRedlineAction = async (action: "accept" | "reject", redlineId: string) => {
    const outcome = await redlineCmd({
      environmentId: props.environmentId,
      input: {
        projectId: doc.projectId,
        filePath: doc.absolutePath,
        action,
        redlineId,
      },
    });
    const res = outcome._tag === "Success" ? outcome.value : null;
    if (res?.ok) {
      if (res.contentHash) setLastHash(res.contentHash);
      setReloadNonce((n) => n + 1);
    }
  };

  const handleAiEdit = async (instruction: string, trackChanges: boolean) => {
    const selectionText = window.getSelection()?.toString() ?? "";
    const outcome = await editSelCmd({
      environmentId: props.environmentId,
      input: {
        projectId: doc.projectId,
        threadId: doc.threadId,
        filePath: doc.absolutePath,
        format: doc.format as "docx" | "xlsx" | "pptx" | "csv" | "md",
        selectionText,
        instruction,
        trackChanges,
      },
    });
    const res = outcome._tag === "Success" ? outcome.value : null;
    if (res?.ok) {
      if (res.contentHash) setLastHash(res.contentHash);
      setSaveMessage(res.summary);
      setReloadNonce((n) => n + 1);
      setShowAiBar(false);
    }
  };

  if (dismissed) {
    return (
      <p className="text-sm leading-relaxed text-foreground">
        <button
          type="button"
          className="min-w-0 rounded-sm text-start underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          onClick={() => setDismissed(false)}
        >
          {createdDocumentLineText(doc)}
        </button>
      </p>
    );
  }

  return (
    <article
      data-inline-document-canvas="true"
      className={cn(
        "overflow-hidden rounded-xl border border-border bg-card shadow-sm",
        maximized && "fixed inset-4 z-50 flex flex-col shadow-2xl",
      )}
    >
      <header className="flex h-10 shrink-0 items-center gap-2 bg-muted/25 ps-3 pe-1.5">
        <DocumentFormatIcon format={doc.format} className="size-4 shrink-0 text-icon-muted" />
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={
            expanded
              ? m(msg("Collapse {fileName}", { fileName: doc.fileName }))
              : m(msg("Expand {fileName}", { fileName: doc.fileName }))
          }
          className="min-w-0 flex-1 truncate text-start text-sm font-medium text-foreground"
          onClick={() => setExpanded((value) => !value)}
        >
          {doc.fileName}
        </button>

        {saveState !== "idle" ? (
          <span
            className={cn(
              "shrink-0 rounded-full px-2 py-0.5 text-2xs font-medium",
              saveState === "saved" && "bg-success/15 text-success",
              saveState === "saving" && "bg-muted text-muted-foreground",
              (saveState === "conflict" || saveState === "error") && "bg-warning/15 text-warning",
            )}
          >
            {saveState === "saving"
              ? m(msg("Saving…"))
              : saveState === "saved"
                ? m(msg("Saved"))
                : saveState === "conflict"
                  ? m(msg("Modified externally"))
                  : m(msg("Save error"))}
          </span>
        ) : null}

        {canEdit && expanded ? (
          <>
            <CanvasAction
              label={editing ? m(msg("Preview mode")) : m(msg("Edit document"))}
              active={editing}
              icon={<PencilIcon aria-hidden className="size-3.5" />}
              onClick={() => setEditing((v) => !v)}
            />
            <CanvasAction
              label={m(msg("Ask AI to edit selection"))}
              active={showAiBar}
              icon={<BotIcon aria-hidden className="size-3.5" />}
              onClick={() => setShowAiBar((v) => !v)}
            />
            {latestRevision ? (
              <CanvasAction
                label={m(msg("Undo last edit"))}
                icon={<Undo2Icon aria-hidden className="size-3.5" />}
                onClick={() => void handleUndo()}
              />
            ) : null}
          </>
        ) : null}

        <CanvasAction
          label={maximized ? m(msg("Exit expanded view")) : m(msg("Expand view"))}
          icon={
            maximized ? (
              <Minimize2Icon aria-hidden className="size-3.5" />
            ) : (
              <Maximize2Icon aria-hidden className="size-3.5" />
            )
          }
          onClick={() => setMaximized((v) => !v)}
        />
        <CanvasAction
          label={m(msg("Export"))}
          icon={<DownloadIcon aria-hidden className="size-3.5" />}
          onClick={save}
        />
        <CanvasAction
          label={m(msg("Open in native app"))}
          icon={<ExternalLinkIcon aria-hidden className="size-3.5" />}
          disabled={!fileActions.canOpenNative}
          onClick={openNative}
        />
        <CanvasAction
          label={fileActions.revealLabel ?? m(msg("Open folder"))}
          icon={<FolderOpenIcon aria-hidden className="size-3.5" />}
          disabled={!fileActions.canOpenFolder}
          onClick={openFolder}
        />
        <CanvasAction
          label={expanded ? m(msg("Collapse preview")) : m(msg("Expand preview"))}
          icon={
            expanded ? (
              <ChevronUpIcon aria-hidden className="size-3.5" />
            ) : (
              <ChevronDownIcon aria-hidden className="size-3.5" />
            )
          }
          onClick={() => setExpanded((value) => !value)}
        />
        <CanvasAction
          label={m(msg("Close preview"))}
          icon={<XIcon aria-hidden className="size-3.5" />}
          onClick={() => {
            setMaximized(false);
            setDismissed(true);
          }}
        />
      </header>
      {saveMessage ? (
        <div className="shrink-0 border-t border-border/60 bg-warning/10 px-3 py-1.5 text-2xs text-foreground">
          {saveMessage}
        </div>
      ) : null}
      {showAiBar && canEdit && expanded ? (
        <div className="shrink-0 border-t border-border/60 bg-muted/20 p-2">
          <OfficeInlineEditBar
            format={doc.format as "docx" | "xlsx" | "pptx" | "csv" | "md"}
            selectionText={window.getSelection()?.toString() ?? ""}
            onSubmit={(instr, tc) => void handleAiEdit(instr, tc)}
            onClose={() => setShowAiBar(false)}
          />
        </div>
      ) : null}
      {expanded ? (
        <div
          className={cn(
            "flex min-h-0 flex-col border-t border-border/70 bg-background",
            maximized ? "flex-1" : "h-[clamp(20rem,55vh,38rem)]",
          )}
        >
          {props.threadRef === null ? (
            <p className="flex flex-1 items-center justify-center px-6 text-center text-xs text-muted-foreground">
              {m(msg("This document is not available right now."))}
            </p>
          ) : (
            <DocumentViewer
              key={`${doc.documentId}:${doc.buildId}:${reloadNonce}`}
              document={doc}
              environmentId={props.environmentId}
              threadRef={props.threadRef}
              workspaceRoot={props.workspaceRoot}
              canOpenNative={fileActions.canOpenNative}
              canOpenFolder={fileActions.canOpenFolder}
              editable={editing}
              {...(redlinesQuery.data ? { redlines: redlinesQuery.data } : {})}
              {...(hashQuery.data?.verification?.issues
                ? { formulaIssues: hashQuery.data.verification.issues }
                : {})}
              onSaveBytes={(bytes) => void handleSaveBytes(bytes)}
              onAcceptRedline={(id) => void handleRedlineAction("accept", id)}
              onRejectRedline={(id) => void handleRedlineAction("reject", id)}
              onDownload={save}
              onOpenNative={openNative}
              onOpenFolder={openFolder}
            />
          )}
        </div>
      ) : null}
    </article>
  );
}

function CanvasAction(props: {
  readonly label: string;
  readonly icon: React.ReactNode;
  readonly active?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={props.label}
      aria-pressed={props.active}
      disabled={props.disabled}
      onClick={props.onClick}
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors",
        "hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40",
        props.active && "bg-primary/15 text-primary hover:bg-primary/20 hover:text-primary",
      )}
    >
      {props.icon}
    </button>
  );
}
