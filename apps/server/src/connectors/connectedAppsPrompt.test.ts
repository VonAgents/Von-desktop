import { describe, expect, it } from "vite-plus/test";

import {
  extractMentionedAppNames,
  formatConnectedAppsContext,
  formatSelectedConnectorsContext,
} from "./connectedAppsPrompt.ts";

describe("connectedAppsPrompt", () => {
  it("returns an empty string when no apps are connected", () => {
    expect(formatConnectedAppsContext([])).toBe("");
  });

  it("includes connector ID, permission mode, quick actions, and fast-path rules", () => {
    const context = formatConnectedAppsContext([
      {
        connector_id: "gmail",
        composio_toolkit_slug: "gmail",
        name: "Gmail",
        permission_mode: "ask_write",
        account_label: "work@example.com\nignored",
      },
    ]);

    expect(context).toContain(
      'Gmail (connectorId: "gmail", permission: ask_write, account: "work@example.com ignored")',
    );
    expect(context).toContain("GMAIL_FETCH_EMAILS");
    expect(context).toContain("GMAIL_SEND_EMAIL");
    expect(context).toContain("Do NOT call `connectors_list`");
    expect(context).toContain("do NOT call `connectors_search_actions`");
  });

  it("includes toolkitSlug when it differs from connector_id and skips quick actions for unmapped apps", () => {
    const context = formatConnectedAppsContext([
      {
        connector_id: "custom_crm",
        composio_toolkit_slug: "acme_crm",
        name: "Acme CRM",
        permission_mode: "read_only",
        account_label: null,
      },
    ]);

    expect(context).toContain(
      'Acme CRM (connectorId: "custom_crm", toolkitSlug: "acme_crm", permission: read_only)',
    );
    expect(context).not.toContain("Actions:");
  });

  it("caps listed apps at 20 and reports overflow count", () => {
    const rows = Array.from({ length: 22 }, (_, i) => ({
      connector_id: `app_${i + 1}`,
      composio_toolkit_slug: `app_${i + 1}`,
      name: `App ${i + 1}`,
      permission_mode: "ask_write",
      account_label: null,
    }));

    const context = formatConnectedAppsContext(rows);
    expect(context).toContain("App 20");
    expect(context).not.toContain("App 21");
    expect(context).toContain("and 2 more");
  });

  it("formats explicitly selected /app connectors with full actions and execute contract", () => {
    const context = formatSelectedConnectorsContext([
      {
        connectorId: "gmail",
        toolkitSlug: "gmail",
        name: "Gmail",
        status: "connected",
        permissionMode: "ask_write",
        accountLabel: "me@example.com",
      },
      {
        connectorId: "stripe",
        toolkitSlug: "stripe",
        name: "Stripe",
        status: "connected",
        permissionMode: "read_only",
        accountLabel: null,
        dynamicActions: [
          {
            slug: "STRIPE_LIST_INVOICES",
            name: "List invoices",
            description: "List Stripe invoices for the account.",
            input_parameters: {
              required: ["limit"],
              properties: {
                limit: { type: "integer" },
                status: { type: "string" },
              },
            },
          },
        ],
      },
    ]);

    expect(context).toContain("Explicitly selected apps for this request");
    expect(context).toContain("GMAIL_FETCH_EMAILS");
    expect(context).toContain("STRIPE_LIST_INVOICES {limit:integer, status?:string}");
    expect(context).toContain("Tool contract: `connectors_execute(");
    expect(context).toContain("connectors_list.json");
  });

  it("includes wave-2 verified instant actions and app-memory synergy guidance", () => {
    const context = formatConnectedAppsContext([
      {
        connector_id: "stripe",
        composio_toolkit_slug: "stripe",
        name: "Stripe",
        permission_mode: "ask_write",
        account_label: null,
      },
      {
        connector_id: "confluence",
        composio_toolkit_slug: "confluence",
        name: "Confluence",
        permission_mode: "read_only",
        account_label: null,
      },
      {
        connector_id: "supabase",
        composio_toolkit_slug: "supabase",
        name: "Supabase",
        permission_mode: "ask_write",
        account_label: null,
      },
    ]);

    expect(context).toContain("STRIPE_LIST_INVOICES");
    expect(context).toContain("CONFLUENCE_SEARCH_CONTENT");
    expect(context).toContain("SUPABASE_BETA_RUN_SQL_QUERY");
    expect(context).toContain("App memory:");
    expect(extractMentionedAppNames("Use Gmail: check inbox and Use Slack: post summary")).toEqual([
      "Gmail",
      "Slack",
    ]);
  });
});
