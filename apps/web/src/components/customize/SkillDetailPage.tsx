import type { EnvironmentId } from "@von/contracts";
import { useNavigate } from "@tanstack/react-router";
import { msg, T, useGT } from "gt-react";
import {
  ArrowRightIcon,
  ChevronLeftIcon,
  ExternalLinkIcon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useState } from "react";

import { m } from "../../i18n/messages";
import { ensureLocalApi } from "../../localApi";
import { customizeAtoms, unwrapCommandResult } from "../../state/customize";
import { useEnvironmentQuery } from "../../state/query";
import { useAtomCommand } from "../../state/use-atom-command";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { Button } from "../ui/button";
import { SidebarInset } from "../ui/sidebar";
import { Spinner } from "../ui/spinner";
import {
  findCuratedSkill,
  isCuratedSkillInstalled,
  type CuratedSkillDefinition,
} from "./builtinSkills";
import { getCategoryLabel } from "./connectorShared";

export function SkillLogo({
  skill,
  sizeClass = "size-7",
}: {
  readonly skill: Pick<CuratedSkillDefinition, "author" | "logoUrl">;
  readonly sizeClass?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex ${sizeClass} shrink-0 items-center justify-center rounded-md border border-border bg-muted font-semibold text-foreground text-xs`}
      >
        {skill.author.charAt(0).toUpperCase()}
      </div>
    );
  }

  return (
    <img
      alt={skill.author}
      className={`${sizeClass} shrink-0 rounded-md object-cover`}
      loading="lazy"
      src={skill.logoUrl}
      onError={() => setFailed(true)}
    />
  );
}

function InfoRow({
  label,
  children,
}: {
  readonly label: React.ReactNode;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[9rem_1fr] items-center gap-4 border-t border-border py-3 text-sm sm:grid-cols-[11rem_1fr]">
      <div className="text-muted-foreground">{label}</div>
      <div className="min-w-0 text-foreground">{children}</div>
    </div>
  );
}

const CONNECTOR_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  googledrive: msg("Google Drive"),
  googledocs: msg("Google Docs"),
  googlebigquery: msg("Google BigQuery"),
  gmail: msg("Gmail"),
  outlook: msg("Microsoft Outlook"),
  github: msg("GitHub"),
  gitlab: msg("GitLab"),
  bitbucket: msg("Bitbucket"),
  hubspot: msg("HubSpot"),
  linkedin: msg("LinkedIn"),
  youtube: msg("YouTube"),
  pagerduty: msg("PagerDuty"),
};

function formatConnectorName(id: string): string {
  const known = CONNECTOR_DISPLAY_NAMES[id];
  if (known) return m(known);
  return `${id.charAt(0).toUpperCase()}${id.slice(1)}`;
}

export function SkillDetailPage({
  environmentId,
  skillId,
  onBack,
  onOpenConnector,
}: {
  readonly environmentId: EnvironmentId;
  readonly skillId: string;
  readonly onBack: () => void;
  readonly onOpenConnector: (connectorId: string) => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const skill = findCuratedSkill(skillId);
  const skillsQuery = useEnvironmentQuery(customizeAtoms.skillsList({ environmentId, input: {} }));
  const importCmd = useAtomCommand(customizeAtoms.importSkill, { label: "install skill" });
  const deleteCmd = useAtomCommand(customizeAtoms.deleteSkill, { label: "remove skill" });

  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const installedList = skillsQuery.data?.skills ?? [];
  const installedRecord = skill
    ? (installedList.find(
        (item) =>
          (item.sourceUrl && item.sourceUrl.toLowerCase() === skill.sourceUrl.toLowerCase()) ||
          item.name.trim().toLowerCase() === skill.skillSlug.toLowerCase(),
      ) ?? null)
    : null;
  const installed = skill ? isCuratedSkillInstalled(skill, installedList) : false;

  const handleInstall = async () => {
    if (!skill) return;
    setErrorMessage(null);
    setBusy(true);
    const res = unwrapCommandResult(
      await importCmd({
        environmentId,
        input: { url: skill.sourceUrl, scope: "global", confirm: true },
      }),
    );
    setBusy(false);
    if (!res.ok) setErrorMessage(res.message);
  };

  const handleRemove = async () => {
    if (!installedRecord) return;
    setErrorMessage(null);
    setBusy(true);
    const res = unwrapCommandResult(
      await deleteCmd({
        environmentId,
        input: { skillId: installedRecord.id },
      }),
    );
    setBusy(false);
    if (!res.ok) setErrorMessage(res.message);
  };

  const handleUsePrompt = (prompt: string) => {
    void navigate({
      href: `/new?prompt=${encodeURIComponent(prompt)}`,
    });
  };

  return (
    <SidebarInset className="flex h-full min-h-0 flex-col overflow-hidden">
      <WorkspacePageHeader>
        <button
          className="plugin-control inline-flex items-center gap-1 rounded-md px-1.5 py-1 font-medium text-foreground text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          type="button"
          onClick={onBack}
        >
          <ChevronLeftIcon className="size-4 text-muted-foreground" />
          <span>
            <T>Plugins</T>
          </span>
        </button>
      </WorkspacePageHeader>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-10 sm:py-14 scrollbar-gutter-both">
        <div className="plugin-view-in mx-auto flex w-full max-w-[680px] flex-col">
          {!skill ? (
            <div className="flex flex-col items-start gap-4 py-16">
              <h1 className="font-semibold text-foreground text-xl tracking-tight">
                <T>Skill not found</T>
              </h1>
              <p className="text-muted-foreground text-sm">
                <T>We could not find this skill in your Plugins list.</T>
              </p>
              <Button size="sm" variant="outline" onClick={onBack}>
                <T>Back to Plugins</T>
              </Button>
            </div>
          ) : (
            <>
              <div className="flex size-14 items-center justify-center rounded-2xl border border-border bg-card shadow-xs">
                <SkillLogo skill={skill} sizeClass="size-9" />
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <h1 className="truncate font-semibold text-2xl text-foreground tracking-tight">
                    {skill.name}
                  </h1>
                  <p className="mt-1 text-muted-foreground text-sm">{skill.tagline}</p>
                </div>

                {installed ? (
                  installedRecord ? (
                    <button
                      aria-label={gt("Remove {name}", { name: skill.name })}
                      className="plugin-control inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:bg-accent focus-visible:ring-1 focus-visible:ring-border focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-50 sm:size-7"
                      disabled={busy}
                      type="button"
                      onClick={() => void handleRemove()}
                    >
                      {busy ? (
                        <Spinner className="size-3.5" />
                      ) : (
                        <Trash2Icon className="size-3.5" />
                      )}
                    </button>
                  ) : null
                ) : (
                  <Button
                    aria-label={gt("Add {name}", { name: skill.name })}
                    disabled={busy}
                    size="sm-pill"
                    onClick={() => void handleInstall()}
                  >
                    {busy ? (
                      <Spinner className="size-4" />
                    ) : (
                      <>
                        <PlusIcon className="size-4" />
                        <span>
                          <T>Add</T>
                        </span>
                      </>
                    )}
                  </Button>
                )}
              </div>

              {errorMessage ? (
                <div className="plugin-reset-in mt-5 flex items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-error-surface px-3.5 py-2 text-destructive-foreground text-xs">
                  <span>{errorMessage}</span>
                  <Button
                    aria-label={gt("Dismiss error")}
                    size="icon-xs"
                    variant="ghost"
                    onClick={() => setErrorMessage(null)}
                  >
                    <XIcon className="size-3.5" />
                  </Button>
                </div>
              ) : null}

              <div className="connector-showcase-backdrop mt-7 overflow-hidden rounded-2xl p-6 sm:p-8">
                <div className="mx-auto flex max-w-[520px] flex-col gap-3.5">
                  {skill.prompts.map((prompt) => {
                    const cardContent = (
                      <>
                        <span className="text-foreground/90 text-sm leading-relaxed">
                          <span className="mr-1.5 inline-flex align-middle">
                            <SkillLogo skill={skill} sizeClass="size-4" />
                          </span>
                          <span className="mr-1.5 font-semibold text-foreground">{skill.name}</span>
                          <span>{prompt}</span>
                        </span>
                        {installed ? (
                          <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-accent text-muted-foreground transition-colors duration-150 group-hover:text-foreground">
                            <ArrowRightIcon className="size-3.5" />
                          </span>
                        ) : null}
                      </>
                    );

                    return installed ? (
                      <button
                        key={prompt}
                        className="connector-prompt-card group flex w-full items-center justify-between gap-4 rounded-xl px-4 py-3.5 text-left backdrop-blur-md active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        type="button"
                        onClick={() => handleUsePrompt(prompt)}
                      >
                        {cardContent}
                      </button>
                    ) : (
                      <div
                        key={prompt}
                        className="connector-prompt-card flex w-full cursor-default items-center justify-between gap-4 rounded-xl px-4 py-3.5 text-left backdrop-blur-md"
                      >
                        {cardContent}
                      </div>
                    );
                  })}
                </div>
              </div>

              <p className="mt-6 text-foreground/90 text-sm leading-relaxed">{skill.summary}</p>

              <div className="mt-8 flex flex-col gap-1.5">
                <h2 className="font-semibold text-foreground text-sm">
                  <T>Skill</T>
                </h2>
                <p className="text-foreground/85 text-sm">{skill.repo}</p>
              </div>

              <div className="mt-8 flex flex-col">
                <h2 className="mb-3 font-semibold text-foreground text-sm">
                  <T>Information</T>
                </h2>

                <div className="border-b border-border">
                  <InfoRow label={<T>Author</T>}>{skill.author}</InfoRow>

                  <InfoRow label={<T>Installs</T>}>{skill.installCount}</InfoRow>

                  <InfoRow label={<T>Category</T>}>{getCategoryLabel(gt, skill.category)}</InfoRow>

                  <InfoRow label={<T>Source</T>}>
                    <button
                      aria-label={gt("Open {name} on skills.sh", { name: skill.name })}
                      className="inline-flex items-center gap-1.5 rounded-sm text-foreground/85 transition-colors duration-150 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      type="button"
                      onClick={() => void ensureLocalApi().shell.openExternal(skill.skillsShUrl)}
                    >
                      <ExternalLinkIcon className="size-4" />
                    </button>
                  </InfoRow>

                  <InfoRow label={<T>Status</T>}>
                    {installed ? <T>Installed</T> : <T>Not installed</T>}
                  </InfoRow>

                  <InfoRow label={<T>Works with</T>}>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {skill.linkedConnectorIds.map((id) => (
                        <button
                          key={id}
                          className="rounded-full border border-border bg-transparent px-2.5 py-0.5 text-muted-foreground text-xs transition-colors duration-150 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                          type="button"
                          onClick={() => onOpenConnector(id)}
                        >
                          {formatConnectorName(id)}
                        </button>
                      ))}
                    </div>
                  </InfoRow>
                </div>
              </div>

              <p className="mt-8 pb-4 text-muted-foreground text-xs leading-relaxed">
                <T>
                  Installing adds the upstream SKILL.md from GitHub into ~/.agents/skills so your AI
                  can follow its workflow automatically across projects. You can review the source
                  link above or remove it anytime.
                </T>
              </p>
            </>
          )}
        </div>
      </div>
    </SidebarInset>
  );
}
