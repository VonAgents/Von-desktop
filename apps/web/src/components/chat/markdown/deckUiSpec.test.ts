import { describe, expect, it } from "vite-plus/test";

import { readDeckUiSpec } from "./deckUiSpec";

describe("readDeckUiSpec", () => {
  it("reads the blocks a reply uses", () => {
    expect(
      readDeckUiSpec(
        JSON.stringify({
          title: "Bundle size",
          blocks: [
            { type: "stat", label: "Before", value: "412 kB", hint: "-18%" },
            { type: "bars", items: [{ label: "app", value: 412 }], unit: "kB" },
            { type: "table", columns: ["Route", "Time"], rows: [["/", "120 ms"]] },
          ],
        }),
      ),
    ).toEqual({
      title: "Bundle size",
      blocks: [
        { type: "stat", label: "Before", value: "412 kB", hint: "-18%" },
        { type: "bars", items: [{ label: "app", value: 412 }], unit: "kB" },
        { type: "table", columns: ["Route", "Time"], rows: [["/", "120 ms"]] },
      ],
    });
  });

  it("rejects anything that is not a usable spec", () => {
    for (const text of [
      "",
      "not json",
      "{}",
      '{"blocks":[]}',
      '{"blocks":[{"type":"sparkline"}]}',
      '{"blocks":[{"type":"stat","label":"x"}]}',
      '{"blocks":[{"type":"table","columns":["a"],"rows":[["a","b"]]}]}',
      '{"blocks":[{"type":"tabs","tabs":[{"label":"a","blocks":[{"type":"tabs","tabs":[]}]}]}]}',
    ]) {
      expect(readDeckUiSpec(text)).toBeNull();
    }
  });

  it("drops a block that exceeds the size limits", () => {
    const rows = Array.from({ length: 61 }, () => ["a"]);
    expect(
      readDeckUiSpec(JSON.stringify({ blocks: [{ type: "table", columns: ["c"], rows }] })),
    ).toBeNull();
  });

  it("coerces numeric values, numeric bar strings, and empty/boolean table cells", () => {
    expect(
      readDeckUiSpec(
        JSON.stringify({
          title: "Metrics",
          blocks: [
            { type: "stat", label: "Count", value: 42, tone: "danger" },
            { type: "bars", items: [{ label: "A", value: "12.5" }] },
            { type: "table", columns: ["Item", "N", "Note", "Ok"], rows: [["x", 3, "", true]] },
          ],
        }),
      ),
    ).toEqual({
      title: "Metrics",
      blocks: [
        { type: "stat", label: "Count", value: "42", tone: "error" },
        { type: "bars", items: [{ label: "A", value: 12.5 }] },
        { type: "table", columns: ["Item", "N", "Note", "Ok"], rows: [["x", "3", "", "true"]] },
      ],
    });
  });
});
