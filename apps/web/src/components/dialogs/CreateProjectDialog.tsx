import { canCreateProjectInEnvironment } from "@von/client-runtime/operations/projects";
import { inferProjectTitleFromPath } from "@von/client-runtime/state/projects";
import { type EnvironmentId, resolveEnvironmentMachineKind } from "@von/contracts";
import { T, useGT } from "gt-react";
import { FolderIcon, PlusIcon, XIcon } from "lucide-react";
import { useId, useState } from "react";
import { create } from "zustand";

import { useAddProjectFolder } from "../../hooks/useAddProjectFolder";
import { useEnvironments, usePrimaryEnvironmentId } from "../../state/environments";
import { openCommandPalette } from "../../stores/commandPaletteBus";
import type { DraftId } from "../../stores/composerDraftStore";
import { EnvironmentMachineIcon } from "../project/EnvironmentMachineIcon";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";

interface CreateProjectRequest {
  readonly draftId: DraftId | null;
}

interface PickedFolder {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly rawCwd: string;
  readonly platform: string;
}

const useRequest = create<{ request: CreateProjectRequest | null; session: number }>(() => ({
  request: null,
  session: 0,
}));

export function openCreateProjectDialog(input?: { readonly draftId?: DraftId | null }) {
  const draftId = input?.draftId ?? null;
  if (!window.desktopBridge) {
    openCommandPalette({ open: "add-project", ...(draftId ? { draftId } : {}) });
    return;
  }
  useRequest.setState((state) => ({ request: { draftId }, session: state.session + 1 }));
}

function close() {
  useRequest.setState({ request: null });
}

export function CreateProjectDialogHost() {
  const request = useRequest((state) => state.request);
  const session = useRequest((state) => state.session);
  return request ? <CreateProjectDialog key={session} request={request} /> : null;
}

function folderKey(environmentId: EnvironmentId, rawCwd: string, platform: string) {
  const normalized = platform === "Windows" ? rawCwd.toLowerCase() : rawCwd;
  return `${environmentId}:${normalized}`;
}

function CreateProjectDialog({ request }: { request: CreateProjectRequest }) {
  const gt = useGT();
  const nameInputId = useId();
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const { isPickingProjectFolder, pickProjectFolder, addProjectAtPath } = useAddProjectFolder();

  const availableEnvironments = environments.filter((env) =>
    canCreateProjectInEnvironment(env.connection.phase),
  );
  const defaultEnvironmentId =
    availableEnvironments.find((env) => env.environmentId === primaryEnvironmentId)
      ?.environmentId ??
    availableEnvironments[0]?.environmentId ??
    null;

  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState<EnvironmentId | null>(
    defaultEnvironmentId,
  );
  const [projectName, setProjectName] = useState("");
  const [nameEdited, setNameEdited] = useState(false);
  const [folders, setFolders] = useState<readonly PickedFolder[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const selectedEnvironment =
    availableEnvironments.find((env) => env.environmentId === selectedEnvironmentId) ??
    availableEnvironments[0] ??
    null;
  const singleFolder = folders.length === 1;

  const handleAddFolder = async () => {
    if (submitting || selectedEnvironment === null) return;
    const picked = await pickProjectFolder(selectedEnvironment.environmentId);
    if (!picked) return;
    const key = folderKey(picked.environmentId, picked.rawCwd, picked.platform);
    setFolders((current) => {
      if (current.some((entry) => entry.key === key)) return current;
      const next = [...current, { ...picked, key }];
      if (next.length === 1 && !nameEdited) {
        setProjectName(inferProjectTitleFromPath(picked.rawCwd));
      }
      return next;
    });
  };

  const handleRemoveFolder = (key: string) => {
    setFolders((current) => {
      const next = current.filter((entry) => entry.key !== key);
      if (!nameEdited) {
        setProjectName(next.length === 1 ? inferProjectTitleFromPath(next[0]!.rawCwd) : "");
      }
      return next;
    });
  };

  const handleSubmit = async () => {
    if (folders.length === 0 || submitting) return;
    setSubmitting(true);
    let createdAny = false;
    const customTitle = singleFolder ? projectName.trim() : "";
    for (let index = 0; index < folders.length; index += 1) {
      const folder = folders[index]!;
      const isLast = index === folders.length - 1;
      const ok = await addProjectAtPath({
        environmentId: folder.environmentId,
        rawCwd: folder.rawCwd,
        platform: folder.platform,
        draftId: isLast ? request.draftId : null,
        ...(customTitle ? { title: customTitle } : {}),
        openAfter: isLast,
      });
      if (ok) createdAny = true;
    }
    setSubmitting(false);
    if (createdAny) {
      close();
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting) close();
      }}
    >
      <DialogPopup className="sm:max-w-lg" showCloseButton={false}>
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void handleSubmit();
          }}
        >
          <div className="flex items-center justify-between gap-3 px-7 pt-6 pb-5">
            <DialogTitle>
              <T>Create project</T>
            </DialogTitle>
            <button
              type="button"
              aria-label={gt("Close", { $context: "button, closes the dialog" })}
              disabled={submitting}
              onClick={close}
              className="-me-1.5 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none transition-colors duration-150 ease-out hover:bg-foreground/8 hover:text-foreground focus-visible:bg-foreground/8 focus-visible:text-foreground disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none"
            >
              <XIcon className="size-4" />
            </button>
          </div>

          <div className="space-y-5 px-7 pb-2">
            {folders.length <= 1 ? (
              <div className="space-y-2">
                <label htmlFor={nameInputId} className="block text-muted-foreground text-sm">
                  <T>Name</T>
                </label>
                <input
                  id={nameInputId}
                  data-slot="dialog-action"
                  type="text"
                  value={projectName}
                  placeholder={gt("Project name")}
                  disabled={submitting}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => {
                    setProjectName(event.target.value);
                    setNameEdited(event.target.value.trim().length > 0);
                  }}
                  className="h-11 w-full rounded-xl border border-border/70 bg-foreground/[0.03] px-3.5 text-foreground text-sm outline-none transition-[border-color,background-color] duration-150 ease-out placeholder:text-muted-foreground/60 hover:border-border focus:border-foreground/30 focus:bg-foreground/[0.05] disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none"
                />
              </div>
            ) : null}

            {availableEnvironments.length > 1 ? (
              <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
                <span className="text-muted-foreground text-sm">
                  <T>Location</T>
                </span>
                <Select
                  value={selectedEnvironment?.environmentId ?? null}
                  onValueChange={(value) => {
                    if (!value) return;
                    setSelectedEnvironmentId(value);
                    if (value !== selectedEnvironment?.environmentId) {
                      setFolders([]);
                      if (!nameEdited) setProjectName("");
                    }
                  }}
                  items={availableEnvironments.map((env) => ({
                    value: env.environmentId,
                    label: env.label,
                  }))}
                >
                  <SelectTrigger size="sm" aria-label={gt("Location")}>
                    {selectedEnvironment ? (
                      <EnvironmentMachineIcon
                        kind={resolveEnvironmentMachineKind(
                          selectedEnvironment.serverConfig ?? null,
                        )}
                        className="size-3.5 text-muted-foreground"
                      />
                    ) : null}
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {availableEnvironments.map((env) => (
                      <SelectItem key={env.environmentId} value={env.environmentId}>
                        <span className="inline-flex items-center gap-1.5">
                          <EnvironmentMachineIcon
                            kind={resolveEnvironmentMachineKind(env.serverConfig ?? null)}
                            className="size-3.5 text-muted-foreground"
                          />
                          {env.label}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>
            ) : null}

            <div className="space-y-2">
              <span className="block text-muted-foreground text-sm">
                <T>Folder(s)</T>
              </span>
              {folders.length > 0 ? (
                <ul className="max-h-48 space-y-1 overflow-y-auto">
                  {folders.map((folder) => {
                    const folderName = inferProjectTitleFromPath(folder.rawCwd);
                    return (
                      <li
                        key={folder.key}
                        className="animate-von-tab-fade flex h-9 min-w-0 items-center gap-2.5 px-1"
                      >
                        <FolderIcon
                          strokeWidth={1.75}
                          className="size-4 shrink-0 text-muted-foreground"
                          aria-hidden
                        />
                        <span className="min-w-0 flex-1 truncate text-foreground text-sm">
                          {folderName}
                        </span>
                        <button
                          type="button"
                          aria-label={gt("Remove folder")}
                          disabled={submitting}
                          onClick={() => handleRemoveFolder(folder.key)}
                          className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground/60 outline-none transition-colors duration-150 ease-out hover:text-foreground focus-visible:text-foreground disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none"
                        >
                          <XIcon className="size-3.5" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              <button
                type="button"
                disabled={isPickingProjectFolder || submitting || selectedEnvironment === null}
                onClick={() => void handleAddFolder()}
                className="flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-border/70 bg-foreground/[0.04] px-3 font-medium text-foreground text-sm outline-none transition-[background-color,border-color,transform] duration-150 ease-out hover:border-border hover:bg-foreground/[0.08] focus-visible:bg-foreground/[0.08] active:scale-[0.99] disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none"
              >
                <PlusIcon className="size-3.5 text-muted-foreground" aria-hidden />
                <span>
                  {isPickingProjectFolder ? gt("Opening folder picker…") : gt("Add folder")}
                </span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 px-7 pt-5 pb-6">
            <button
              type="button"
              disabled={submitting}
              onClick={close}
              className="inline-flex h-8 cursor-pointer items-center justify-center rounded-md px-3 font-medium text-muted-foreground text-xs outline-none transition-colors duration-150 ease-out hover:bg-foreground/[0.06] hover:text-foreground focus-visible:bg-foreground/[0.06] focus-visible:text-foreground disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none"
            >
              <T>Cancel</T>
            </button>
            <button
              type="submit"
              disabled={folders.length === 0 || submitting || isPickingProjectFolder}
              className="inline-flex h-8 cursor-pointer items-center justify-center rounded-md bg-foreground px-3 font-medium text-background text-xs outline-none transition-[background-color,color,transform,opacity] duration-150 ease-out hover:bg-foreground/90 focus-visible:bg-foreground/90 active:scale-[0.98] disabled:pointer-events-none disabled:bg-foreground/10 disabled:text-muted-foreground/70 motion-reduce:transition-none"
            >
              {submitting
                ? gt("Creating…")
                : folders.length > 1
                  ? gt("Create {count} projects", { count: folders.length })
                  : gt("Create project")}
            </button>
          </div>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
