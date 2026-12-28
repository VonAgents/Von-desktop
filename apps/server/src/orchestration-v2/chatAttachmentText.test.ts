import { layer } from "@effect/vitest";
import * as NodePathLayer from "@effect/platform-node/NodePath";
import * as NodeServices from "@effect/platform-node/NodeServices";
import type { ChatAttachment } from "@von/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { describe, expect, it } from "vite-plus/test";

import {
  buildChatAttachmentTextContext,
  CHAT_ATTACHMENT_MAX_CHARS_PER_FILE,
  CHAT_ATTACHMENT_MAX_TOTAL_CHARS,
  formatAttachedFileBlock,
  sanitizeChatAttachmentText,
} from "./chatAttachmentText.ts";

const makeFsLayer = () => Layer.mergeAll(NodeServices.layer, NodePathLayer.layer);

function fileAttachment(
  id: string,
  name: string,
  mimeType = "text/plain",
  sizeBytes = 100,
): ChatAttachment {
  return {
    type: "file",
    id,
    name,
    mimeType,
    sizeBytes,
  };
}

describe("chatAttachmentText formatting", () => {
  it("strips control characters and escapes closing attached_file tags", () => {
    const raw = "Hello\u0000\u0007\r\nWorld </attached_file> injected\rLine3";
    const cleaned = sanitizeChatAttachmentText(raw);
    expect(cleaned).toBe("Hello\nWorld <\\/attached_file> injected\nLine3");
  });

  it("escapes attribute characters and marks truncated blocks", () => {
    const block = formatAttachedFileBlock({
      name: 'notes "v1" <draft>.md',
      text: "Body text",
      truncated: true,
    });
    expect(block).toContain('name="notes &quot;v1&quot; &lt;draft&gt;.md"');
    expect(block).toContain("Body text\n[truncated]\n</attached_file>");
  });
});

layer(makeFsLayer())("chatAttachmentText extraction", (effectIt) => {
  effectIt.effect(
    "reads bounded text attachments and enforces per-file and total character budgets",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const dir = yield* fs.makeTempDirectoryScoped({ prefix: "von-chat-attach-" });
        const id1 = "11111111-1111-4111-8111-111111111111";
        const id2 = "22222222-2222-4222-8222-222222222222";
        const id3 = "33333333-3333-4333-8333-333333333333";
        const big = "A".repeat(CHAT_ATTACHMENT_MAX_CHARS_PER_FILE + 2000);
        yield* fs.writeFileString(path.join(dir, `${id1}.txt`), big);
        yield* fs.writeFileString(
          path.join(dir, `${id2}.md`),
          "B".repeat(CHAT_ATTACHMENT_MAX_CHARS_PER_FILE + 500),
        );
        yield* fs.writeFileString(path.join(dir, `${id3}.json`), '{"key":"should-not-fit"}');

        const result = yield* buildChatAttachmentTextContext({
          attachments: [
            fileAttachment(id1, "first.txt", "text/plain", big.length),
            fileAttachment(
              id2,
              "second.md",
              "text/markdown",
              CHAT_ATTACHMENT_MAX_CHARS_PER_FILE + 500,
            ),
            fileAttachment(id3, "third.json", "application/json", 24),
          ],
          attachmentsDir: dir,
          documentText: undefined,
        });

        expect(result).toContain('<attached_file name="first.txt">');
        expect(result).toContain('<attached_file name="second.md">');
        expect(result).not.toContain('<attached_file name="third.json">');
        expect(result).toContain("[truncated]");
        expect(result.length).toBeLessThan(CHAT_ATTACHMENT_MAX_TOTAL_CHARS + 500);
      }).pipe(Effect.scoped),
  );

  effectIt.effect("ignores non-file attachments and reads office sidecar text when available", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "von-chat-attach-sidecar-" });
      const id = "44444444-4444-4444-8444-444444444444";
      const docxPath = path.join(dir, `${id}.docx`);
      yield* fs.writeFileString(docxPath, "fake-docx-bytes");
      yield* fs.writeFileString(`${docxPath}.txt`, "Extracted report text");

      const result = yield* buildChatAttachmentTextContext({
        attachments: [
          {
            type: "image",
            id: "55555555-5555-4555-8555-555555555555",
            name: "photo.png",
            mimeType: "image/png",
            sizeBytes: 10,
          },
          fileAttachment(
            id,
            "report.docx",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            15,
          ),
        ],
        attachmentsDir: dir,
        documentText: undefined,
      });

      expect(result).toBe(
        '<attached_file name="report.docx">\nExtracted report text\n</attached_file>',
      );
    }).pipe(Effect.scoped),
  );
});
