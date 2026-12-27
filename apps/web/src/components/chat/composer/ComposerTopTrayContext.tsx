import { createContext } from "react";

export type ComposerTopTrayTab = "tasks" | "queued";

export interface ComposerTopTrayContextValue {
  readonly embedded: boolean;
  readonly collapsedForMenu?: boolean;
  readonly onReportQueuedCount?: (count: number) => void;
  readonly onRequestQueuedExpand?: () => void;
}

const DEFAULT_COMPOSER_TOP_TRAY_CONTEXT: ComposerTopTrayContextValue = {
  embedded: false,
};

export const ComposerTopTrayContext = createContext<ComposerTopTrayContextValue>(
  DEFAULT_COMPOSER_TOP_TRAY_CONTEXT,
);
