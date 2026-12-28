import type { EnvironmentId } from "@von/contracts";
import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { CameraIcon, ChevronRightIcon, LogOutIcon, ShuffleIcon } from "lucide-react";
import { useRef, useState } from "react";

import { customizeAtoms } from "../../../state/customize";
import { useEnvironmentQuery } from "../../../state/query";
import { primaryServerConfigAtom } from "../../../state/server";
import { supabaseAuthAtoms } from "../../../state/supabaseAuth";
import { useAtomCommand } from "../../../state/use-atom-command";
import {
  processAvatarImageFile,
  randomizeUserAvatar,
  saveUserAvatar,
  UserAvatar,
} from "../../common/UserAvatar";
import {
  ConnectorLogo,
  getPermissionLabel,
  readableAccountLabel,
} from "../../customize/connectorShared";
import { readOnboardingSurveyProfile } from "../../onboarding/OnboardingSurvey";
import { Button } from "../../ui/button";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "../layout/settingsLayout";
import { AccountUsageSection } from "./AccountUsageSection";

export function AccountSettingsPanel() {
  return (
    <SettingsPageContainer>
      <SupabaseAccountPanel />
      <AccountUsageSection />
      <AccountConnectedAppsSection />
    </SettingsPageContainer>
  );
}

export function SupabaseAccountPanel() {
  const serverConfig = useAtomValue(primaryServerConfigAtom);
  const environmentId = serverConfig?.environment.environmentId ?? null;
  if (!environmentId) {
    return null;
  }
  return <SupabaseAccountPanelInner environmentId={environmentId} />;
}

function SupabaseAccountPanelInner({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const sessionQuery = useEnvironmentQuery(supabaseAuthAtoms.session({ environmentId, input: {} }));
  const signOut = useAtomCommand(supabaseAuthAtoms.signOut, {
    label: "supabase sign out",
  });
  const [signingOut, setSigningOut] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const user = sessionQuery.data?.user;
  if (!sessionQuery.data?.authenticated || !user) {
    return (
      <SettingsSection title={gt("Account")}>
        <SettingsRow
          title={gt("Not signed in")}
          description={gt("Sign in to manage your account.")}
        />
      </SettingsSection>
    );
  }

  const surveyProfile = readOnboardingSurveyProfile(user.id) ?? readOnboardingSurveyProfile(null);
  const displayName =
    surveyProfile?.username.trim() ||
    user.displayName?.trim() ||
    user.email?.split("@")[0] ||
    gt("Signed-in user");

  const handleAvatarFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setAvatarError(null);
    try {
      const dataUrl = await processAvatarImageFile(file);
      saveUserAvatar(user.id, { kind: "image", dataUrl });
    } catch (error) {
      setAvatarError(
        error instanceof Error ? error.message : gt("Could not update profile picture."),
      );
    }
  };

  const handleRandomizeAvatar = () => {
    setAvatarError(null);
    randomizeUserAvatar(user.id);
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut({ environmentId, input: {} });
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <SettingsSection title={gt("Account")}>
      <div className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            aria-label={gt("Upload profile picture")}
            onChange={(event) => void handleAvatarFileChange(event)}
          />
          <SharedTooltipTrigger
            label={gt("Change profile picture")}
            render={
              <button
                type="button"
                aria-label={gt("Change profile picture")}
                onClick={() => fileInputRef.current?.click()}
                className="group relative size-11 shrink-0 cursor-pointer overflow-hidden rounded-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <UserAvatar
                  userId={user.id}
                  avatarUrl={user.avatarUrl}
                  alt={displayName}
                  className="size-full"
                />
                <span
                  aria-hidden="true"
                  className="absolute inset-0 flex items-center justify-center rounded-full bg-black/45 text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
                >
                  <CameraIcon className="size-4" />
                </span>
              </button>
            }
          />
          <div className="min-w-0 space-y-0.5">
            <h3 className="truncate text-base font-semibold leading-tight tracking-tight text-foreground">
              {displayName}
            </h3>
            <p className="truncate text-xs text-muted-foreground">{user.email ?? user.id}</p>
            {avatarError ? (
              <p className="text-xs text-destructive" role="alert">
                {avatarError}
              </p>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 self-start sm:self-center">
          <SharedTooltipTrigger
            label={gt("New random avatar")}
            render={
              <Button
                size="icon-sm"
                variant="ghost-muted"
                aria-label={gt("New random avatar")}
                onClick={handleRandomizeAvatar}
              >
                <ShuffleIcon className="size-3.5" />
              </Button>
            }
          />
          <Button
            size="sm"
            variant="outline"
            disabled={signingOut}
            onClick={() => void handleSignOut()}
          >
            <LogOutIcon className="size-3.5" />
            <T>Sign out</T>
          </Button>
        </div>
      </div>
    </SettingsSection>
  );
}

function AccountConnectedAppsSection() {
  const serverConfig = useAtomValue(primaryServerConfigAtom);
  const environmentId = serverConfig?.environment.environmentId ?? null;
  if (!environmentId) {
    return null;
  }
  return <AccountConnectedAppsSectionInner environmentId={environmentId} />;
}

function AccountConnectedAppsSectionInner({
  environmentId,
}: {
  readonly environmentId: EnvironmentId;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const connectorsQuery = useEnvironmentQuery(
    customizeAtoms.connectorsList({ environmentId, input: {} }),
  );
  const connected = (connectorsQuery.data?.connectors ?? []).filter(
    (connector) => connector.status === "connected",
  );

  return (
    <SettingsSection
      id="account-connected-apps"
      title={gt("Connected apps")}
      headerAction={
        <Button size="xs" variant="ghost-muted" onClick={() => void navigate({ to: "/customize" })}>
          {connected.length > 0
            ? gt("Manage ({count})", { count: connected.length })
            : gt("Browse plugins")}
        </Button>
      }
    >
      {connected.length === 0 ? (
        <SettingsRow
          title={gt("No connected apps yet")}
          description={gt("Connect Gmail, Calendar, Slack, Notion, or other tools from Plugins.")}
          control={
            <Button size="xs" variant="outline" onClick={() => void navigate({ to: "/customize" })}>
              <T>Open Plugins</T>
            </Button>
          }
        />
      ) : (
        connected.map((connector) => {
          const accountLabel = readableAccountLabel(connector.accountLabel);
          return (
            <button
              key={connector.id}
              type="button"
              onClick={() => void navigate({ to: "/customize", search: { app: connector.id } })}
              className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            >
              <span className="flex min-w-0 items-center gap-3">
                <ConnectorLogo
                  connector={connector}
                  sizeClass="size-6"
                  fallbackIconClass="size-3.5"
                />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-foreground">
                    {connector.name}
                  </span>
                  {accountLabel ? (
                    <span className="block truncate text-xs text-muted-foreground">
                      {accountLabel}
                    </span>
                  ) : null}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                <span>{getPermissionLabel(gt, connector.permissionMode)}</span>
                <ChevronRightIcon className="size-3.5 opacity-60" aria-hidden="true" />
              </span>
            </button>
          );
        })
      )}
    </SettingsSection>
  );
}
