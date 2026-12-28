import { GTProvider, initializeGT } from "gt-react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vite-plus/test";

import { AppAtomRegistryProvider } from "../../../rpc/atomRegistry";
import { ComposerDeepThinkingButton } from "./ComposerDeepThinkingButton";
import {
  readDeepThinkingEnabled,
  setDeepThinkingEnabled,
  toggleDeepThinkingEnabled,
} from "./deepThinkingArms";

beforeAll(() => {
  initializeGT({
    defaultLocale: "en",
    locales: ["en"],
  });
});

describe("ComposerDeepThinkingButton and deepThinkingArms", () => {
  it("toggles per-thread sticky deep thinking state independently", () => {
    const threadA = "env:thread-a";
    const threadB = "env:thread-b";
    setDeepThinkingEnabled(threadA, false);
    setDeepThinkingEnabled(threadB, false);
    expect(readDeepThinkingEnabled(threadA)).toBe(false);
    expect(toggleDeepThinkingEnabled(threadA)).toBe(true);
    expect(readDeepThinkingEnabled(threadA)).toBe(true);
    expect(readDeepThinkingEnabled(threadB)).toBe(false);
    expect(toggleDeepThinkingEnabled(threadA)).toBe(false);
    expect(readDeepThinkingEnabled(threadA)).toBe(false);
  });

  it("renders a brain toggle button reflecting aria-pressed state", () => {
    const threadKey = "env:thread-ui";
    setDeepThinkingEnabled(threadKey, false);
    const offHtml = renderToStaticMarkup(
      <AppAtomRegistryProvider>
        <GTProvider translations={{}} locale="en">
          <ComposerDeepThinkingButton threadKey={threadKey} />
        </GTProvider>
      </AppAtomRegistryProvider>,
    );
    expect(offHtml).toContain('aria-pressed="false"');
    expect(offHtml).toContain('data-active="false"');
    expect(offHtml).toContain('aria-label="Deep thinking"');

    setDeepThinkingEnabled(threadKey, true);
    const onHtml = renderToStaticMarkup(
      <AppAtomRegistryProvider>
        <GTProvider translations={{}} locale="en">
          <ComposerDeepThinkingButton threadKey={threadKey} />
        </GTProvider>
      </AppAtomRegistryProvider>,
    );
    expect(onHtml).toContain('aria-pressed="true"');
    expect(onHtml).toContain('data-active="true"');
    expect(onHtml).toContain("oc-deep-thinking-toggle");
    expect(onHtml).toContain('aria-label="Deep thinking on (3-10 min)"');
    setDeepThinkingEnabled(threadKey, false);
  });
});
