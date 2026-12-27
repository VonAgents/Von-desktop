// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalJsonInEffect:off -- Folder walking, stat, hashing, timing, and JSON locator serialization.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import type {
  FolderDocChunk,
  FolderDocCitation,
  FolderDocIndexSummary,
  FolderDocLocator,
  ResearchSource,
} from "@von/contracts";
import * as NodeSqliteClient from "@von/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import { inspectUntrustedWebContent } from "../research/ResearchCitations.ts";
import { artifactFormatFromPath, isIgnoredArtifactPath } from "./ArtifactIndexer.ts";
import { extractDocxUnits } from "./extractors/extractDocx.ts";
import { extractPdfUnits, type ExtractedDocUnit } from "./extractors/extractPdf.ts";
import { extractPptxUnits } from "./extractors/extractPptx.ts";
import { extractTextUnits } from "./extractors/extractText.ts";
import { extractXlsxUnits } from "./extractors/extractXlsx.ts";
import { assertPathWithinRoot, MAX_OFFICE_FILE_BYTES, sha256Hex } from "./officeSecurity.ts";

const MAX_SCAN_FILES = 500;
const INDEXABLE_FORMATS = new Set(["pdf", "docx", "xlsx", "pptx", "csv", "md", "html"]);

function formatCitationLabel(relativePath: string, locator: FolderDocLocator): string {
  if (locator.page !== undefined) return `${relativePath} p.${locator.page}`;
  if (locator.slide !== undefined) return `${relativePath} slide ${locator.slide}`;
  if (locator.sheet !== undefined) {
    return locator.cell
      ? `${relativePath} ${locator.sheet}!${locator.cell}`
      : `${relativePath} ${locator.sheet}`;
  }
  if (locator.heading) return `${relativePath} §${locator.heading}`;
  if (locator.lineStart !== undefined) return `${relativePath}:${locator.lineStart}`;
  return relativePath;
}

function sanitizeFtsQuery(query: string): string {
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9\s_-]+/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .slice(0, 12);
  if (tokens.length === 0) return "";
  return tokens.map((t) => `"${t}"`).join(" OR ");
}

async function extractUnitsForFile(
  filePath: string,
  format: string,
  bytes: Uint8Array,
): Promise<ReadonlyArray<ExtractedDocUnit>> {
  switch (format) {
    case "pdf":
      return extractPdfUnits(bytes);
    case "docx":
      return extractDocxUnits(bytes);
    case "xlsx":
      return extractXlsxUnits(bytes);
    case "pptx":
      return extractPptxUnits(bytes);
    case "csv":
    case "md":
    case "html":
      return extractTextUnits(new TextDecoder("utf-8", { fatal: false }).decode(bytes), format);
    default: {
      const ext = NodePath.extname(filePath).toLowerCase();
      if (ext === ".txt") {
        return extractTextUnits(new TextDecoder("utf-8", { fatal: false }).decode(bytes), "txt");
      }
      return [];
    }
  }
}

async function collectCandidateFiles(rootDir: string): Promise<string[]> {
  const results: string[] = [];
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 8 || results.length >= MAX_SCAN_FILES) return;
    let entries;
    try {
      entries = await NodeFSP.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= MAX_SCAN_FILES) return;
      const fullPath = NodePath.join(dir, entry.name);
      const rel = NodePath.relative(rootDir, fullPath);
      if (entry.isDirectory()) {
        if (isIgnoredArtifactPath(entry.name)) continue;
        await walk(fullPath, depth + 1);
      } else if (entry.isFile()) {
        if (isIgnoredArtifactPath(rel)) continue;
        const fmt = artifactFormatFromPath(fullPath);
        const ext = NodePath.extname(fullPath).toLowerCase();
        if ((fmt && INDEXABLE_FORMATS.has(fmt)) || ext === ".txt") {
          results.push(fullPath);
        }
      }
    }
  };
  await walk(rootDir, 0);
  return results;
}

export interface FolderDocumentIndexApi {
  readonly indexFolder: (folderPath: string) => Promise<FolderDocIndexSummary>;
  readonly queryFolder: (params: {
    readonly folderPath: string;
    readonly query: string;
    readonly limit?: number;
    readonly fileExtensions?: ReadonlyArray<string>;
  }) => Promise<{
    readonly chunks: ReadonlyArray<FolderDocChunk>;
    readonly citations: ReadonlyArray<FolderDocCitation>;
  }>;
  readonly readDocumentLocator: (params: {
    readonly rootFolder: string;
    readonly filePath: string;
    readonly locator: FolderDocLocator;
  }) => Promise<{
    readonly filePath: string;
    readonly relativePath: string;
    readonly text: string;
    readonly untrusted: boolean;
    readonly warning?: string;
  }>;
  readonly asResearchSources: (
    folderPath: string,
    query: string,
    limit?: number,
  ) => Promise<ReadonlyArray<ResearchSource>>;
}

export function makeFolderDocumentIndex(sql: SqlClient.SqlClient): FolderDocumentIndexApi {
  const indexFolder: FolderDocumentIndexApi["indexFolder"] = async (folderPath) => {
    const startMs = Date.now();
    const rootPath = NodePath.resolve(folderPath);
    const candidateFiles = await collectCandidateFiles(rootPath);
    const seenRelative = new Set<string>();
    let filesIndexed = 0;
    let filesSkipped = 0;
    let filesUnchanged = 0;
    let chunksCreated = 0;
    const skippedReasons: Array<{ path: string; reason: string }> = [];

    const existingRows = await Effect.runPromise(
      sql<{
        readonly file_id: string;
        readonly relative_path: string;
        readonly mtime_ms: number;
        readonly size_bytes: number;
        readonly content_hash: string;
      }>`SELECT file_id, relative_path, mtime_ms, size_bytes, content_hash FROM folder_doc_files WHERE root_path = ${rootPath}`.pipe(
        NodeSqliteClient.readOnly,
      ),
    );
    const existingByRel = new Map(existingRows.map((r) => [r.relative_path, r]));

    for (const fullPath of candidateFiles) {
      const relativePath = NodePath.relative(rootPath, fullPath).split(NodePath.sep).join("/");
      seenRelative.add(relativePath);

      let safePath: string;
      try {
        safePath = await assertPathWithinRoot(rootPath, fullPath);
      } catch {
        filesSkipped += 1;
        skippedReasons.push({ path: relativePath, reason: "Escapes folder root (symlink)." });
        continue;
      }

      let stat;
      try {
        stat = await NodeFSP.stat(safePath);
      } catch {
        filesSkipped += 1;
        skippedReasons.push({ path: relativePath, reason: "Could not stat file." });
        continue;
      }

      if (stat.size > MAX_OFFICE_FILE_BYTES) {
        filesSkipped += 1;
        skippedReasons.push({ path: relativePath, reason: "Exceeds 50 MB size cap." });
        continue;
      }

      const prev = existingByRel.get(relativePath);
      if (prev && Math.abs(prev.mtime_ms - stat.mtimeMs) < 1 && prev.size_bytes === stat.size) {
        filesUnchanged += 1;
        continue;
      }

      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await NodeFSP.readFile(safePath));
      } catch {
        filesSkipped += 1;
        skippedReasons.push({ path: relativePath, reason: "Could not read file." });
        continue;
      }

      const contentHash = sha256Hex(bytes);
      if (prev && prev.content_hash === contentHash) {
        filesUnchanged += 1;
        continue;
      }

      const format = artifactFormatFromPath(safePath) ?? "txt";
      let units: ReadonlyArray<ExtractedDocUnit> = [];
      try {
        units = await extractUnitsForFile(safePath, format, bytes);
      } catch (err) {
        filesSkipped += 1;
        skippedReasons.push({
          path: relativePath,
          reason: err instanceof Error ? err.message : "Extraction failed.",
        });
        continue;
      }

      if (units.length === 0 && format === "pdf") {
        filesSkipped += 1;
        skippedReasons.push({
          path: relativePath,
          reason: "No selectable text found (scanned image-only PDF; OCR is unavailable).",
        });
        continue;
      }

      const fileId = prev?.file_id ?? `fdoc_${NodeCrypto.randomUUID().slice(0, 12)}`;
      const nowIso = new Date().toISOString();

      await Effect.runPromise(
        Effect.gen(function* () {
          yield* sql`DELETE FROM folder_doc_chunks WHERE file_id = ${fileId}`;
          yield* sql`
            INSERT INTO folder_doc_files (
              file_id, root_path, relative_path, absolute_path, format, mtime_ms,
              size_bytes, content_hash, unit_count, skipped_reason, indexed_at
            )
            VALUES (
              ${fileId}, ${rootPath}, ${relativePath}, ${safePath}, ${format}, ${stat.mtimeMs},
              ${stat.size}, ${contentHash}, ${units.length}, ${null}, ${nowIso}
            )
            ON CONFLICT (root_path, relative_path) DO UPDATE SET
              mtime_ms = excluded.mtime_ms,
              size_bytes = excluded.size_bytes,
              content_hash = excluded.content_hash,
              unit_count = excluded.unit_count,
              indexed_at = excluded.indexed_at
          `;
          for (const unit of units) {
            const check = inspectUntrustedWebContent(unit.text);
            const chunkId = `fchk_${NodeCrypto.randomUUID().slice(0, 12)}`;
            yield* sql`
              INSERT INTO folder_doc_chunks (
                chunk_id, file_id, root_path, relative_path, absolute_path,
                format, locator_json, text, untrusted, warning
              )
              VALUES (
                ${chunkId}, ${fileId}, ${rootPath}, ${relativePath}, ${safePath},
                ${format}, ${JSON.stringify(unit.locator)}, ${unit.text},
                ${check.suspicious ? 1 : 0}, ${check.warning ?? null}
              )
            `;
          }
        }),
      );

      filesIndexed += 1;
      chunksCreated += units.length;
    }

    // Prune deleted files
    for (const old of existingRows) {
      if (!seenRelative.has(old.relative_path)) {
        await Effect.runPromise(
          Effect.gen(function* () {
            yield* sql`DELETE FROM folder_doc_chunks WHERE file_id = ${old.file_id}`;
            yield* sql`DELETE FROM folder_doc_files WHERE file_id = ${old.file_id}`;
          }),
        );
      }
    }

    return {
      rootPath,
      filesIndexed,
      filesSkipped,
      filesUnchanged,
      chunksCreated,
      skippedReasons,
      durationMs: Date.now() - startMs,
    };
  };

  const queryFolder: FolderDocumentIndexApi["queryFolder"] = async (params) => {
    const rootPath = NodePath.resolve(params.folderPath);
    await indexFolder(rootPath);
    const limit = Math.max(1, Math.min(params.limit ?? 12, 50));
    const ftsQuery = sanitizeFtsQuery(params.query);
    if (!ftsQuery) return { chunks: [], citations: [] };

    const rows = await Effect.runPromise(
      sql<{
        readonly chunk_id: string;
        readonly absolute_path: string;
        readonly relative_path: string;
        readonly format: string;
        readonly locator_json: string;
        readonly text: string;
        readonly untrusted: number;
        readonly warning: string | null;
        readonly score: number;
      }>`
        SELECT
          c.chunk_id, c.absolute_path, c.relative_path, c.format, c.locator_json,
          c.text, c.untrusted, c.warning, bm25(folder_doc_chunks_fts) AS score
        FROM folder_doc_chunks_fts f
        JOIN folder_doc_chunks c ON c.chunk_rowid = f.rowid
        WHERE folder_doc_chunks_fts MATCH ${ftsQuery}
          AND c.root_path = ${rootPath}
        ORDER BY score ASC
        LIMIT ${limit * 2}
      `.pipe(NodeSqliteClient.readOnly),
    );

    const extSet =
      params.fileExtensions && params.fileExtensions.length > 0
        ? new Set(params.fileExtensions.map((e) => e.replace(/^\./, "").toLowerCase()))
        : null;

    const chunks: FolderDocChunk[] = [];
    const citations: FolderDocCitation[] = [];

    for (const r of rows) {
      if (extSet && !extSet.has(r.format.toLowerCase())) continue;
      let locator: FolderDocLocator = {};
      try {
        locator = JSON.parse(r.locator_json) as FolderDocLocator;
      } catch {
        // ignore
      }
      chunks.push({
        id: r.chunk_id,
        filePath: r.absolute_path,
        relativePath: r.relative_path,
        format: r.format,
        text: r.text,
        locator,
        score: Number((-r.score).toFixed(4)),
        untrusted: r.untrusted !== 0,
        ...(r.warning ? { warning: r.warning } : {}),
      });
      citations.push({
        label: formatCitationLabel(r.relative_path, locator),
        filePath: r.absolute_path,
        relativePath: r.relative_path,
        format: r.format,
        locator,
        excerpt: r.text.slice(0, 220).replace(/\s+/g, " ").trim(),
      });
      if (chunks.length >= limit) break;
    }

    return { chunks, citations };
  };

  const readDocumentLocator: FolderDocumentIndexApi["readDocumentLocator"] = async (params) => {
    const safePath = await assertPathWithinRoot(params.rootFolder, params.filePath);
    const relativePath = NodePath.relative(NodePath.resolve(params.rootFolder), safePath)
      .split(NodePath.sep)
      .join("/");
    const bytes = new Uint8Array(await NodeFSP.readFile(safePath));
    const format = artifactFormatFromPath(safePath) ?? "txt";
    const units = await extractUnitsForFile(safePath, format, bytes);
    const matched = units.filter((u) => {
      if (params.locator.page !== undefined && u.locator.page !== params.locator.page) return false;
      if (params.locator.slide !== undefined && u.locator.slide !== params.locator.slide) {
        return false;
      }
      if (
        params.locator.sheet !== undefined &&
        u.locator.sheet?.toLowerCase() !== params.locator.sheet.toLowerCase()
      ) {
        return false;
      }
      if (
        params.locator.paragraphIndex !== undefined &&
        u.locator.paragraphIndex !== params.locator.paragraphIndex
      ) {
        return false;
      }
      return true;
    });
    const text = (matched.length > 0 ? matched : units.slice(0, 3)).map((u) => u.text).join("\n\n");
    const check = inspectUntrustedWebContent(text);
    return {
      filePath: safePath,
      relativePath,
      text,
      untrusted: check.suspicious,
      ...(check.warning ? { warning: check.warning } : {}),
    };
  };

  const asResearchSources: FolderDocumentIndexApi["asResearchSources"] = async (
    folderPath,
    query,
    limit = 10,
  ) => {
    const res = await queryFolder({ folderPath, query, limit });
    return res.chunks.map((c, idx) => ({
      index: idx + 1,
      title: formatCitationLabel(c.relativePath, c.locator),
      url: `file://${c.filePath.replace(/\\/g, "/")}`,
      domain: "local-folder",
      snippet: c.text.slice(0, 360),
      untrusted: Boolean(c.untrusted),
      ...(c.warning ? { warning: c.warning } : {}),
      fetchedFullText: true,
      sourceTier: "primary" as const,
      discoveredVia: "local" as const,
      contentType: "local" as const,
      authorityScore: 0.9,
      wordCount: c.text.split(/\s+/).length,
      passages: [
        {
          id: c.id,
          text: c.text,
          ...(c.locator.heading ? { heading: c.locator.heading } : {}),
          ...(c.locator.page !== undefined ? { page: c.locator.page } : {}),
        },
      ],
      localLocator: {
        filePath: c.filePath,
        ...(c.locator.page !== undefined ? { page: c.locator.page } : {}),
        ...(c.locator.slide !== undefined ? { slide: c.locator.slide } : {}),
        ...(c.locator.sheet !== undefined ? { sheet: c.locator.sheet } : {}),
        ...(c.locator.rowStart !== undefined ? { row: c.locator.rowStart } : {}),
        ...(c.locator.heading ? { heading: c.locator.heading } : {}),
      },
    }));
  };

  return { indexFolder, queryFolder, readDocumentLocator, asResearchSources };
}
