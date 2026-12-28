import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import {
  NOTEBOOK_DEFAULT_CONNECTORS_MAX,
  NOTEBOOK_INSTRUCTIONS_MAX_LENGTH,
  type EnvironmentId,
  type NotebookMemoryMode,
} from "@von/contracts";
import { BookOpenIcon } from "lucide-react";
import { useId, useState } from "react";
import { msg, T, useGT, useMessages } from "gt-react";

import { Button } from "../../components/ui/button";
import { Dialog, DialogPortal } from "../../components/ui/dialog";
import { customizeAtoms } from "../../state/customize";
import { useEnvironmentQuery } from "../../state/query";
import { cn } from "~/lib/utils";

export interface NotebookConnectorOption {
  readonly id: string;
  readonly name: string;
}

export interface NewNotebookOptions {
  readonly title: string;
  readonly memoryMode: NotebookMemoryMode;
  readonly instructions?: string | null;
  readonly defaultConnectorIds?: ReadonlyArray<string>;
}

export interface NewNotebookDialogProps {
  readonly pending: boolean;
  readonly environmentId?: EnvironmentId | null;
  /** Optional override for tests or callers that already hold connected apps. */
  readonly connectedApps?: ReadonlyArray<NotebookConnectorOption>;
  readonly onCreate: (options: NewNotebookOptions) => void;
  readonly onOpenChange: (open: boolean) => void;
}

const MEMORY_OPTIONS = [
  {
    value: "notebook" as const,
    label: msg("This notebook only"),
    description: msg("Keep notes separate from other chats."),
  },
  {
    value: "global" as const,
    label: msg("Global memory"),
    description: msg("Use your shared preferences across Von."),
  },
  {
    value: "both" as const,
    label: msg("Both"),
    description: msg("Combine notebook notes with shared memory."),
  },
];

const STARTER_TASKS = [
  {
    label: msg("Weekly planning"),
    text: msg("Help me plan priorities, track deadlines, and summarize weekly progress."),
  },
  {
    label: msg("Research & briefs"),
    text: msg("Research topics carefully, compare sources, and write clear structured briefs."),
  },
  {
    label: msg("Email triage"),
    text: msg("Draft concise replies, organize messages with labels, and confirm before sending."),
  },
];

function LoadedConnectedAppsCheckboxes({
  environmentId,
  selectedIds,
  onToggle,
}: {
  readonly environmentId: EnvironmentId;
  readonly selectedIds: ReadonlySet<string>;
  readonly onToggle: (id: string) => void;
}) {
  const query = useEnvironmentQuery(customizeAtoms.connectorsList({ environmentId, input: {} }));
  const apps = (query.data?.connectors ?? [])
    .filter((connector) => connector.status === "connected")
    .map((connector) => ({ id: connector.id, name: connector.name }));
  if (apps.length === 0) return null;
  return <ConnectedAppsCheckboxList apps={apps} selectedIds={selectedIds} onToggle={onToggle} />;
}

function ConnectedAppsCheckboxList({
  apps,
  selectedIds,
  onToggle,
}: {
  readonly apps: ReadonlyArray<NotebookConnectorOption>;
  readonly selectedIds: ReadonlySet<string>;
  readonly onToggle: (id: string) => void;
}) {
  if (apps.length === 0) return null;
  return (
    <fieldset className="mt-5">
      <legend className="text-xs font-medium text-muted-foreground">
        <T>Preferred connected apps</T>
      </legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {apps.map((app) => {
          const checked = selectedIds.has(app.id);
          return (
            <label
              key={app.id}
              className={cn(
                "inline-flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs transition-colors",
                checked
                  ? "border-foreground/30 bg-muted text-foreground"
                  : "border-border bg-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => onToggle(app.id)}
                className="size-3.5 accent-foreground"
              />
              <span>{app.name}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function buildNewNotebookOptions(input: {
  readonly title: string;
  readonly memoryMode: NotebookMemoryMode;
  readonly instructions: string;
  readonly selectedConnectorIds: ReadonlySet<string>;
}): NewNotebookOptions | null {
  const trimmed = input.title.trim();
  if (trimmed.length === 0) return null;
  const trimmedInstructions = input.instructions.trim();
  return {
    title: trimmed,
    memoryMode: input.memoryMode,
    ...(trimmedInstructions.length > 0 ? { instructions: trimmedInstructions } : {}),
    ...(input.selectedConnectorIds.size > 0
      ? { defaultConnectorIds: Array.from(input.selectedConnectorIds) }
      : {}),
  };
}

export function NewNotebookDialogForm({
  pending,
  environmentId,
  connectedApps,
  onCreate,
  onOpenChange,
}: NewNotebookDialogProps) {
  const gt = useGT();
  const m = useMessages();
  const titleId = useId();
  const instructionsId = useId();
  const [title, setTitle] = useState("");
  const [memoryMode, setMemoryMode] = useState<NotebookMemoryMode>("both");
  const [instructions, setInstructions] = useState("");
  const [selectedConnectorIds, setSelectedConnectorIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const trimmed = title.trim();

  const toggleConnector = (connectorId: string) => {
    setSelectedConnectorIds((current) => {
      const next = new Set(current);
      if (next.has(connectorId)) next.delete(connectorId);
      else if (next.size < NOTEBOOK_DEFAULT_CONNECTORS_MAX) next.add(connectorId);
      return next;
    });
  };

  return (
    <form
      className="mx-auto w-full max-w-xl"
      onSubmit={(event) => {
        event.preventDefault();
        const options = buildNewNotebookOptions({
          title,
          memoryMode,
          instructions,
          selectedConnectorIds,
        });
        if (options === null || pending) return;
        onCreate(options);
      }}
    >
      <BookOpenIcon className="size-6 text-foreground" aria-hidden="true" />
      <label
        htmlFor={titleId}
        className="mt-4 block text-lg font-medium tracking-tight text-foreground"
      >
        <T>What are you working on?</T>
      </label>
      <input
        id={titleId}
        autoFocus
        type="text"
        value={title}
        maxLength={200}
        placeholder={gt("Weekly meal prep")}
        onChange={(event) => setTitle(event.target.value)}
        className="mt-2 w-full border-0 bg-transparent text-3xl font-normal tracking-tight text-foreground placeholder:text-muted-foreground/45 focus:outline-none sm:text-4xl"
      />

      <fieldset className="mt-6">
        <legend className="text-xs font-medium text-muted-foreground">
          <T>Memory</T>
        </legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {MEMORY_OPTIONS.map((option) => {
            const active = memoryMode === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => setMemoryMode(option.value)}
                className={cn(
                  "rounded-lg border px-3 py-2 text-left transition-colors",
                  active
                    ? "border-foreground/35 bg-muted text-foreground"
                    : "border-border bg-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                <span className="block text-xs font-medium text-foreground">{m(option.label)}</span>
                <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground">
                  {m(option.description)}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="mt-5">
        <label htmlFor={instructionsId} className="block text-xs font-medium text-muted-foreground">
          <T>What should this notebook help with?</T>
        </label>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {STARTER_TASKS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => setInstructions(m(chip.text))}
              className="rounded-full border border-border px-2.5 py-1 text-2xs text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
            >
              {m(chip.label)}
            </button>
          ))}
        </div>
        <textarea
          id={instructionsId}
          rows={3}
          value={instructions}
          maxLength={NOTEBOOK_INSTRUCTIONS_MAX_LENGTH}
          placeholder={gt("Optional standing instructions or recurring tasks")}
          onChange={(event) => setInstructions(event.target.value)}
          className="mt-2 w-full resize-none rounded-lg border border-border bg-transparent px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-foreground/40 focus:outline-none"
        />
      </div>

      {connectedApps !== undefined ? (
        <ConnectedAppsCheckboxList
          apps={connectedApps}
          selectedIds={selectedConnectorIds}
          onToggle={toggleConnector}
        />
      ) : environmentId ? (
        <LoadedConnectedAppsCheckboxes
          environmentId={environmentId}
          selectedIds={selectedConnectorIds}
          onToggle={toggleConnector}
        />
      ) : null}

      <div className="mt-6 flex items-center gap-2">
        <Button type="submit" size="sm" disabled={pending || trimmed.length === 0}>
          {pending ? gt("Creating...") : gt("Create notebook")}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
          <T>Cancel</T>
        </Button>
      </div>
    </form>
  );
}

export function NewNotebookDialog(props: NewNotebookDialogProps) {
  const gt = useGT();
  const insetContainer =
    typeof document === "undefined"
      ? null
      : document.querySelector<HTMLElement>('[data-slot="sidebar-inset"]');

  return (
    <Dialog open modal={false} onOpenChange={props.onOpenChange}>
      <DialogPortal container={insetContainer}>
        <DialogPrimitive.Popup
          aria-label={gt("New notebook")}
          className={cn(
            "scrollbar-gutter-both inset-0 z-20 flex items-center justify-center overflow-y-auto bg-background p-6 outline-none",
            insetContainer !== null ? "absolute" : "fixed",
          )}
        >
          <NewNotebookDialogForm {...props} />
        </DialogPrimitive.Popup>
      </DialogPortal>
    </Dialog>
  );
}
