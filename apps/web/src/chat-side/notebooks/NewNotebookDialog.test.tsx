import { GTProvider, initializeGT } from "gt-react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { buildNewNotebookOptions, NewNotebookDialogForm } from "./NewNotebookDialog";

beforeAll(() => {
  initializeGT({
    defaultLocale: "en",
    locales: ["en"],
  });
});

describe("NewNotebookDialog", () => {
  it("builds full notebook options with memoryMode, instructions, and connected apps", () => {
    expect(
      buildNewNotebookOptions({
        title: "  Inbox Helper  ",
        memoryMode: "notebook",
        instructions:
          "  Draft concise replies, organize messages with labels, and confirm before sending.  ",
        selectedConnectorIds: new Set(["gmail", "slack"]),
      }),
    ).toEqual({
      title: "Inbox Helper",
      memoryMode: "notebook",
      instructions:
        "Draft concise replies, organize messages with labels, and confirm before sending.",
      defaultConnectorIds: ["gmail", "slack"],
    });
  });

  it("omits empty optional fields and rejects blank titles", () => {
    expect(
      buildNewNotebookOptions({
        title: "   ",
        memoryMode: "both",
        instructions: "",
        selectedConnectorIds: new Set(),
      }),
    ).toBeNull();

    expect(
      buildNewNotebookOptions({
        title: "Daily Notes",
        memoryMode: "both",
        instructions: "   ",
        selectedConnectorIds: new Set(),
      }),
    ).toEqual({
      title: "Daily Notes",
      memoryMode: "both",
    });
  });

  it("renders memory options, starter task chips, instructions input, and connected app checkboxes", () => {
    const html = renderToStaticMarkup(
      <GTProvider translations={{}} locale="en">
        <NewNotebookDialogForm
          pending={false}
          connectedApps={[
            { id: "gmail", name: "Gmail" },
            { id: "slack", name: "Slack" },
          ]}
          onCreate={vi.fn()}
          onOpenChange={vi.fn()}
        />
      </GTProvider>,
    );

    expect(html).toContain("What are you working on?");
    expect(html).toContain("This notebook only");
    expect(html).toContain("Global memory");
    expect(html).toContain("Both");
    expect(html).toContain("What should this notebook help with?");
    expect(html).toContain("Weekly planning");
    expect(html).toContain("Research &amp; briefs");
    expect(html).toContain("Email triage");
    expect(html).toContain("Preferred connected apps");
    expect(html).toContain("Gmail");
    expect(html).toContain("Slack");
  });
});
