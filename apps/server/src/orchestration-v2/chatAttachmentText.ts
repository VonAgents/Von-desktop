import type { ChatAttachment } from "@von/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import { extractPdfUnits } from "../documents/extractors/extractPdf.ts";
import type * as DocumentText from "../provider/DocumentText.ts";
import { resolveAttachmentPath } from "../storage/attachmentStore.ts";

class ChatAttachmentExtractError extends Schema.TaggedError<
  ChatAttachmentExtractError,
  { readonly brand: unique symbol }
>()("ChatAttachmentExtractError", {
  cause: Schema.Defect(),
}) {}

export const CHAT_ATTACHMENT_MAX_CHARS_PER_FILE = 24 * 1024;
export const CHAT_ATTACHMENT_MAX_TOTAL_CHARS = 48 * 1024;
const CHAT_ATTACHMENT_MAX_READ_BYTES = 16 * 1024 * 1024;

const DIRECT_TEXT_EXTENSIONS = new Set([".txt", ".md", ".csv", ".json"]);
const OFFICE_DOCUMENT_EXTENSIONS = new Set([
  ".docx",
  ".xlsx",
  ".pptx",
  ".odt",
  ".ods",
  ".odp",
  ".rtf",
  ".epub",
  ".ipynb",
]);

/** Remove unsafe control characters and prevent embedded closing tags from breaking context framing. */
export function sanitizeChatAttachmentText(raw: string): string {
  const cleaned = raw
    .replace(/\u0000/g, "")
    .replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/<\/attached_file>/gi, "<\\/attached_file>");
  return cleaned.trim();
}

function escapeAttribute(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .trim();
}

function truncateText(
  text: string,
  maxChars: number,
): { readonly text: string; readonly truncated: boolean } {
  if (text.length <= maxChars) return { text, truncated: false };
  return {
    text: text.slice(0, maxChars).trimEnd(),
    truncated: true,
  };
}

export function formatAttachedFileBlock(input: {
  readonly name: string;
  readonly text: string;
  readonly truncated: boolean;
}): string {
  const safeName = escapeAttribute(input.name) || "attachment";
  const suffix = input.truncated ? "\n[truncated]" : "";
  return `<attached_file name="${safeName}">\n${input.text}${suffix}\n</attached_file>`;
}

const readBoundedUtf8 = Effect.fn("chatAttachmentText.readBoundedUtf8")(function* (
  fileSystem: FileSystem.FileSystem,
  filePath: string,
  maxBytes: number,
) {
  const chunks = yield* fileSystem
    .stream(filePath, { bytesToRead: maxBytes })
    .pipe(Stream.runCollect);
  const bytes = Buffer.concat(chunks);
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
});

const extractSingleAttachmentText = Effect.fn("chatAttachmentText.extractSingle")(
  function* (input: {
    readonly fileSystem: FileSystem.FileSystem;
    readonly path: Path.Path;
    readonly documentText: DocumentText.DocumentText["Service"] | undefined;
    readonly filePath: string;
    readonly attachment: ChatAttachment;
  }) {
    const ext = input.path.extname(input.attachment.name || input.filePath).toLowerCase();
    const info = yield* input.fileSystem.stat(input.filePath);
    if (info.type !== "File" || Number(info.size) <= 0) return undefined;

    if (DIRECT_TEXT_EXTENSIONS.has(ext)) {
      return yield* readBoundedUtf8(
        input.fileSystem,
        input.filePath,
        Math.min(Number(info.size), CHAT_ATTACHMENT_MAX_CHARS_PER_FILE * 4),
      );
    }

    if (ext === ".pdf") {
      if (Number(info.size) > CHAT_ATTACHMENT_MAX_READ_BYTES) return undefined;
      const chunks = yield* input.fileSystem
        .stream(input.filePath, { bytesToRead: CHAT_ATTACHMENT_MAX_READ_BYTES })
        .pipe(Stream.runCollect);
      const bytes = new Uint8Array(Buffer.concat(chunks));
      const units = yield* Effect.tryPromise({
        try: () => extractPdfUnits(bytes),
        catch: (cause) => new ChatAttachmentExtractError({ cause }),
      });
      return units
        .map((unit) =>
          "page" in unit.locator && typeof unit.locator.page === "number"
            ? `[Page ${unit.locator.page}]\n${unit.text}`
            : unit.text,
        )
        .join("\n\n");
    }

    if (OFFICE_DOCUMENT_EXTENSIONS.has(ext)) {
      const sidecarPath =
        input.documentText !== undefined
          ? yield* input.documentText.ensure(input.filePath)
          : (yield* input.fileSystem.exists(`${input.filePath}.txt`))
            ? `${input.filePath}.txt`
            : undefined;
      if (sidecarPath === undefined) return undefined;
      return yield* readBoundedUtf8(
        input.fileSystem,
        sidecarPath,
        CHAT_ATTACHMENT_MAX_CHARS_PER_FILE * 4,
      );
    }

    return undefined;
  },
);

/**
 * Extract bounded plain text from user-attached documents for Chat-mode turns so the model can
 * read attachments directly from prompt context without filesystem or shell tools.
 */
export const buildChatAttachmentTextContext = Effect.fn(
  "chatAttachmentText.buildChatAttachmentTextContext",
)(function* (input: {
  readonly attachments: ReadonlyArray<ChatAttachment>;
  readonly attachmentsDir: string;
  readonly documentText: DocumentText.DocumentText["Service"] | undefined;
}): Effect.fn.Return<string, never, FileSystem.FileSystem | Path.Path> {
  if (input.attachments.length === 0) return "";
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const blocks: Array<string> = [];
  let remaining = CHAT_ATTACHMENT_MAX_TOTAL_CHARS;

  for (const attachment of input.attachments) {
    if (attachment.type !== "file" || remaining <= 0) continue;
    const filePath = resolveAttachmentPath({
      attachmentsDir: input.attachmentsDir,
      attachment,
    });
    if (filePath === null) continue;
    const raw = yield* extractSingleAttachmentText({
      fileSystem,
      path,
      documentText: input.documentText,
      filePath,
      attachment,
    }).pipe(Effect.orElseSucceed(() => undefined));
    if (raw === undefined) continue;
    const sanitized = sanitizeChatAttachmentText(raw);
    if (sanitized.length === 0) continue;
    const limit = Math.min(CHAT_ATTACHMENT_MAX_CHARS_PER_FILE, remaining);
    const { text, truncated } = truncateText(sanitized, limit);
    blocks.push(formatAttachedFileBlock({ name: attachment.name, text, truncated }));
    remaining -= text.length;
  }

  return blocks.join("\n\n");
});
