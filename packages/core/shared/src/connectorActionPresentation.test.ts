import { describe, expect, it } from "vite-plus/test";

import {
  formatConnectorActionPresentation,
  formatConnectorActionSummary,
  summarizeConnectorActionGroup,
} from "./connectorActionPresentation.ts";

describe("connectorActionPresentation", () => {
  it("formats Gmail label creation with label_name or name", () => {
    const fromLabelName = formatConnectorActionPresentation({
      connectorId: "gmail",
      actionSlug: "GMAIL_CREATE_LABEL",
      arguments: { label_name: "GitHub/Releases" },
    });
    expect(fromLabelName?.inProgress).toBe('Creating Gmail label "GitHub/Releases"');
    expect(fromLabelName?.completed).toBe('Created Gmail label "GitHub/Releases"');
    expect(fromLabelName?.shortLabel).toBe('Create label "GitHub/Releases"');

    const fromName = formatConnectorActionSummary({
      connectorId: "gmail",
      actionSlug: "GMAIL_CREATE_LABEL",
      arguments: { name: "Receipts" },
      status: "completed",
    });
    expect(fromName).toBe('Created Gmail label "Receipts"');
  });

  it("distinguishes archive from generic label changes on Gmail messages and threads", () => {
    expect(
      formatConnectorActionSummary({
        connectorId: "gmail",
        actionSlug: "GMAIL_ADD_LABEL_TO_EMAIL",
        arguments: { message_id: "abc", remove_label_ids: ["INBOX"] },
        status: "completed",
      }),
    ).toBe("Archived Gmail message");

    expect(
      formatConnectorActionSummary({
        connectorId: "gmail",
        actionSlug: "GMAIL_MODIFY_THREAD_LABELS",
        arguments: { thread_id: "xyz", add_label_ids: ["Label_1"] },
        status: "inProgress",
      }),
    ).toBe("Updating labels on Gmail thread");
  });

  it("summarizes grouped connector calls cleanly", () => {
    const summary = summarizeConnectorActionGroup(
      [
        { connectorId: "gmail", actionSlug: "GMAIL_CREATE_LABEL", arguments: { label_name: "A" } },
        { connectorId: "gmail", actionSlug: "GMAIL_CREATE_LABEL", arguments: { label_name: "B" } },
        { connectorId: "gmail", actionSlug: "GMAIL_CREATE_LABEL", arguments: { label_name: "C" } },
        { connectorId: "gmail", actionSlug: "GMAIL_CREATE_LABEL", arguments: { label_name: "D" } },
      ],
      true,
    );
    expect(summary).toBe("Created 4 labels in Gmail");

    const mixed = summarizeConnectorActionGroup(
      [
        { connectorId: "gmail", actionSlug: "GMAIL_LIST_LABELS", arguments: {} },
        { connectorId: "gmail", actionSlug: "GMAIL_CREATE_LABEL", arguments: { label_name: "X" } },
      ],
      true,
    );
    expect(mixed).toBe("Completed 2 actions in Gmail");
  });

  it("falls back to natural verb-noun phrasing for unlisted slugs without UPPER_SNAKE_CASE", () => {
    const summary = formatConnectorActionSummary({
      connectorId: "hubspot",
      actionSlug: "HUBSPOT_CREATE_CUSTOM_PROPERTY",
      arguments: { name: "Renewal Date" },
      status: "completed",
    });
    expect(summary).toBe('Created HubSpot custom property "Renewal Date"');
    expect(summary).not.toMatch(/[A-Z]+_[A-Z]+/);
  });

  it("handles raw MCP execute input envelopes", () => {
    const presentation = formatConnectorActionPresentation({
      connectorId: "slack",
      actionSlug: "SLACK_SEND_MESSAGE",
      arguments: JSON.stringify({ channel: "#launch", text: "Shipped!" }),
    });
    expect(presentation?.inProgress).toBe("Sending Slack message to #launch");
    expect(presentation?.completed).toBe("Sent Slack message to #launch");
  });

  it("formats Notion archive action cleanly", () => {
    const presentation = formatConnectorActionPresentation({
      connectorId: "notion",
      actionSlug: "NOTION_ARCHIVE_NOTION_PAGE",
      arguments: { page_id: "p1" },
    });
    expect(presentation?.inProgress).toBe("Archiving Notion page");
    expect(presentation?.completed).toBe("Archived Notion page");
  });
});
