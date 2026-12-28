import { createFileRoute } from "@tanstack/react-router";

import { CustomizePage, type CustomizeSearch } from "../components/customize/CustomizePage";

export const Route = createFileRoute("/_chat/customize")({
  validateSearch: (raw: Record<string, unknown>): CustomizeSearch => ({
    ...(typeof raw.app === "string" && raw.app.trim() ? { app: raw.app.trim() } : {}),
    ...(typeof raw.skill === "string" && raw.skill.trim() ? { skill: raw.skill.trim() } : {}),
  }),
  component: CustomizePage,
});
