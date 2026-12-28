import type { ConnectorCatalogItem, ConnectorCategory } from "@von/contracts";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { SlidersHorizontalIcon } from "lucide-react";
import { useState } from "react";

import { usePrimaryEnvironmentId } from "../../state/environments";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { SearchField } from "../page-kit";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import { SidebarInset } from "../ui/sidebar";
import { ConnectorDetailPage } from "./ConnectorDetailPage";
import {
  CATEGORY_ORDER,
  getCategoryLabel,
  type PluginCategoryFilter,
  type PluginStatusFilter,
  type PluginTypeFilter,
} from "./connectorShared";
import { ConnectorsTab } from "./ConnectorsTab";
import { SkillDetailPage } from "./SkillDetailPage";

export interface CustomizeSearch {
  readonly app?: string;
  readonly skill?: string;
}

export function CustomizePage() {
  const search = useSearch({ from: "/_chat/customize" });
  const navigate = useNavigate();
  const gt = useGT();
  const primaryEnvironmentId = usePrimaryEnvironmentId();

  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<PluginTypeFilter>("all");
  const [statusFilter, setStatusFilter] = useState<PluginStatusFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<PluginCategoryFilter>("all");
  const [selectedSeed, setSelectedSeed] = useState<ConnectorCatalogItem | null>(null);

  const activeFilterCount =
    (typeFilter !== "all" ? 1 : 0) +
    (statusFilter !== "all" ? 1 : 0) +
    (categoryFilter !== "all" ? 1 : 0);

  const openConnector = (connector: ConnectorCatalogItem) => {
    setSelectedSeed(connector);
    void navigate({
      to: "/customize",
      search: { app: connector.id },
    });
  };

  const openConnectorById = (connectorId: string) => {
    setSelectedSeed(null);
    void navigate({
      to: "/customize",
      search: { app: connectorId },
    });
  };

  const openSkill = (skillId: string) => {
    setSelectedSeed(null);
    void navigate({
      to: "/customize",
      search: { skill: skillId },
    });
  };

  const closeDetail = () => {
    setSelectedSeed(null);
    void navigate({
      to: "/customize",
      search: {},
    });
  };

  if (primaryEnvironmentId && search.skill) {
    return (
      <SkillDetailPage
        environmentId={primaryEnvironmentId}
        skillId={search.skill}
        onBack={closeDetail}
        onOpenConnector={openConnectorById}
      />
    );
  }

  if (primaryEnvironmentId && search.app) {
    return (
      <ConnectorDetailPage
        connectorId={search.app}
        environmentId={primaryEnvironmentId}
        seedConnector={selectedSeed}
        onBack={closeDetail}
        onOpenSkill={openSkill}
      />
    );
  }

  return (
    <SidebarInset className="flex h-full min-h-0 flex-col overflow-hidden">
      <WorkspacePageHeader />

      <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-3 pb-10 scrollbar-gutter-both">
        <div className="plugin-view-in mx-auto flex w-full max-w-(--chat-content-max-width) flex-col gap-5">
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <h1 className="font-semibold text-xl leading-snug text-foreground tracking-tight">
                <T>Plugins</T>
              </h1>

              <div className="flex shrink-0 items-center gap-1">
                {activeFilterCount > 0 ? (
                  <button
                    className="plugin-reset-in plugin-control inline-flex h-7 cursor-pointer items-center rounded-md px-2 font-medium text-muted-foreground text-xs hover:bg-accent/60 hover:text-foreground focus-visible:bg-accent/60 focus-visible:outline-none"
                    type="button"
                    onClick={() => {
                      setTypeFilter("all");
                      setStatusFilter("all");
                      setCategoryFilter("all");
                    }}
                  >
                    <T>Reset</T>
                  </button>
                ) : null}

                <Menu>
                  <MenuTrigger
                    render={
                      <button
                        aria-label={gt("Filter plugins")}
                        className="plugin-control inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 font-medium text-muted-foreground text-xs hover:bg-accent/60 hover:text-foreground data-popup-open:bg-accent/60 data-popup-open:text-foreground focus-visible:bg-accent/60 focus-visible:outline-none"
                        type="button"
                      />
                    }
                  >
                    <SlidersHorizontalIcon className="size-3.5" />
                    <span>
                      <T>Filters</T>
                    </span>
                    {activeFilterCount > 0 ? (
                      <span className="tabular-nums text-foreground">{activeFilterCount}</span>
                    ) : null}
                  </MenuTrigger>
                  <MenuPopup align="end" className="w-48">
                    <MenuGroup>
                      <MenuGroupLabel>
                        <T>Type</T>
                      </MenuGroupLabel>
                      <MenuRadioGroup
                        value={typeFilter}
                        onValueChange={(value) => {
                          if (value === "all" || value === "apps" || value === "skills") {
                            setTypeFilter(value);
                          }
                        }}
                      >
                        <MenuRadioItem value="all">
                          <span className="flex items-center justify-between gap-2">
                            <span>
                              <T>All</T>
                            </span>
                            <MenuRadioItemIndicator />
                          </span>
                        </MenuRadioItem>
                        <MenuRadioItem value="apps">
                          <span className="flex items-center justify-between gap-2">
                            <span>
                              <T>Apps</T>
                            </span>
                            <MenuRadioItemIndicator />
                          </span>
                        </MenuRadioItem>
                        <MenuRadioItem value="skills">
                          <span className="flex items-center justify-between gap-2">
                            <span>
                              <T>Skills</T>
                            </span>
                            <MenuRadioItemIndicator />
                          </span>
                        </MenuRadioItem>
                      </MenuRadioGroup>
                    </MenuGroup>

                    <MenuSeparator />

                    <MenuGroup>
                      <MenuGroupLabel>
                        <T>Status</T>
                      </MenuGroupLabel>
                      <MenuRadioGroup
                        value={statusFilter}
                        onValueChange={(value) => {
                          if (
                            value === "all" ||
                            value === "connected" ||
                            value === "not_connected"
                          ) {
                            setStatusFilter(value);
                          }
                        }}
                      >
                        <MenuRadioItem value="all">
                          <span className="flex items-center justify-between gap-2">
                            <span>
                              <T>All</T>
                            </span>
                            <MenuRadioItemIndicator />
                          </span>
                        </MenuRadioItem>
                        <MenuRadioItem value="connected">
                          <span className="flex items-center justify-between gap-2">
                            <span>
                              <T>Connected</T>
                            </span>
                            <MenuRadioItemIndicator />
                          </span>
                        </MenuRadioItem>
                        <MenuRadioItem value="not_connected">
                          <span className="flex items-center justify-between gap-2">
                            <span>
                              <T>Not connected</T>
                            </span>
                            <MenuRadioItemIndicator />
                          </span>
                        </MenuRadioItem>
                      </MenuRadioGroup>
                    </MenuGroup>

                    <MenuSeparator />

                    <MenuSub>
                      <MenuSubTrigger>
                        <span className="min-w-0 flex-1">
                          <T>Category</T>
                        </span>
                        <span className="truncate text-muted-foreground text-xs">
                          {categoryFilter === "all"
                            ? gt("All")
                            : getCategoryLabel(gt, categoryFilter)}
                        </span>
                      </MenuSubTrigger>
                      <MenuSubPopup className="w-48">
                        <MenuRadioGroup
                          value={categoryFilter}
                          onValueChange={(value) => {
                            if (
                              value === "all" ||
                              CATEGORY_ORDER.includes(value as ConnectorCategory)
                            ) {
                              setCategoryFilter(value as PluginCategoryFilter);
                            }
                          }}
                        >
                          <MenuRadioItem value="all">
                            <span className="flex items-center justify-between gap-2">
                              <span>
                                <T>All</T>
                              </span>
                              <MenuRadioItemIndicator />
                            </span>
                          </MenuRadioItem>
                          {CATEGORY_ORDER.map((category) => (
                            <MenuRadioItem key={category} value={category}>
                              <span className="flex items-center justify-between gap-2">
                                <span>{getCategoryLabel(gt, category)}</span>
                                <MenuRadioItemIndicator />
                              </span>
                            </MenuRadioItem>
                          ))}
                        </MenuRadioGroup>
                      </MenuSubPopup>
                    </MenuSub>

                    {activeFilterCount > 0 ? (
                      <>
                        <MenuSeparator />
                        <MenuItem
                          onClick={() => {
                            setTypeFilter("all");
                            setStatusFilter("all");
                            setCategoryFilter("all");
                          }}
                        >
                          <T>Reset filters</T>
                        </MenuItem>
                      </>
                    ) : null}
                  </MenuPopup>
                </Menu>
              </div>
            </div>

            <SearchField
              placeholder={gt("Search plugins...")}
              size="lg"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {!primaryEnvironmentId ? (
            <div className="py-12 text-center text-muted-foreground text-sm">
              <T>Connect to a Von environment to manage plugins.</T>
            </div>
          ) : (
            <ConnectorsTab
              categoryFilter={categoryFilter}
              environmentId={primaryEnvironmentId}
              searchQuery={searchQuery}
              statusFilter={statusFilter}
              typeFilter={typeFilter}
              onSelectConnector={openConnector}
              onSelectSkill={openSkill}
            />
          )}
        </div>
      </div>
    </SidebarInset>
  );
}
