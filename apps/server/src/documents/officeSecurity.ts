// @effect-diagnostics nodeBuiltinImport:off -- File locking, hashing, symlink resolution, and atomic temp+rename require node built-ins.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import JSZip from "jszip";
import { SaxesParser } from "saxes";

export const MAX_ZIP_ENTRIES = 2_000;
export const MAX_ZIP_UNCOMPRESSED_BYTES = 100 * 1024 * 1024; // 100 MB
export const MAX_OFFICE_FILE_BYTES = 50 * 1024 * 1024; // 50 MB

export function sha256Hex(bytes: Uint8Array): string {
  return NodeCrypto.createHash("sha256").update(bytes).digest("hex");
}

export function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function unescapeXml(text: string): string {
  return text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

/**
 * Validates that an XML string is strictly well-formed using `saxes`.
 * Also rejects DOCTYPE entity expansion (XXE) attempts.
 */
export function validateXmlWellFormed(xml: string, label = "XML"): void {
  if (/<!ENTITY\s+/i.test(xml)) {
    throw new Error(`${label} rejected: XML entity declarations are not permitted.`);
  }
  const parser = new SaxesParser({ xmlns: false });
  let firstError: Error | null = null;
  parser.on("error", (err) => {
    if (!firstError) firstError = err;
  });
  parser.write(xml).close();
  if (firstError) {
    throw new Error(`${label} is not well-formed: ${(firstError as Error).message}`);
  }
}

/**
 * Loads a `.docx`/`.xlsx`/`.pptx` ZIP archive with ZIP-bomb guards
 * (entry count limit and total uncompressed byte limit).
 */
export async function loadSafeZip(
  bytes: Uint8Array,
  options?: { readonly maxEntries?: number; readonly maxUncompressedBytes?: number },
): Promise<JSZip> {
  if (bytes.byteLength > MAX_OFFICE_FILE_BYTES) {
    throw new Error(
      `Office file (${Math.round(bytes.byteLength / (1024 * 1024))} MB) exceeds the 50 MB safety limit.`,
    );
  }
  const maxEntries = options?.maxEntries ?? MAX_ZIP_ENTRIES;
  const maxBytes = options?.maxUncompressedBytes ?? MAX_ZIP_UNCOMPRESSED_BYTES;
  const zip = await JSZip.loadAsync(bytes);
  const entryNames = Object.keys(zip.files);
  if (entryNames.length > maxEntries) {
    throw new Error(`Archive rejected: too many entries (${entryNames.length} > ${maxEntries}).`);
  }
  let totalUncompressed = 0;
  for (const name of entryNames) {
    const file = zip.files[name];
    if (!file || file.dir) continue;
    // Check declared size if present (fast path), then verify safely on read
    const internal = file as unknown as { _data?: { uncompressedSize?: number } };
    const declared = internal._data?.uncompressedSize;
    if (typeof declared === "number" && declared > 0) {
      totalUncompressed += declared;
      if (totalUncompressed > maxBytes) {
        throw new Error(
          `Archive rejected: uncompressed size exceeds ${Math.round(maxBytes / (1024 * 1024))} MB safety limit.`,
        );
      }
    }
  }
  return zip;
}

export async function readZipTextSafe(
  zip: JSZip,
  entryPath: string,
  maxBytes: number = 25 * 1024 * 1024,
): Promise<string | null> {
  const file = zip.file(entryPath);
  if (!file) return null;
  const content = await file.async("uint8array");
  if (content.byteLength > maxBytes) {
    throw new Error(`Entry ${entryPath} exceeds max uncompressed size limit.`);
  }
  return new TextDecoder("utf-8").decode(content);
}

/**
 * Ensures `targetPath` is strictly inside `rootDir` (including resolving symlinks when present).
 */
export async function assertPathWithinRoot(rootDir: string, targetPath: string): Promise<string> {
  const resolvedRoot = NodePath.resolve(rootDir);
  const resolvedTarget = NodePath.isAbsolute(targetPath)
    ? NodePath.resolve(targetPath)
    : NodePath.resolve(resolvedRoot, targetPath);

  const checkRel = (base: string, candidate: string) => {
    const rel = NodePath.relative(base, candidate);
    return !rel.startsWith("..") && !NodePath.isAbsolute(rel);
  };

  if (!checkRel(resolvedRoot, resolvedTarget)) {
    throw new Error(`Access denied: path "${targetPath}" escapes allowed root directory.`);
  }

  // Resolve symlinks on root and target (or nearest existing parent) to stop symlink escapes
  let realRoot = resolvedRoot;
  try {
    realRoot = await NodeFSP.realpath(resolvedRoot);
  } catch {
    // root may not exist yet
  }

  let checkPath = resolvedTarget;
  const tail: string[] = [];
  for (;;) {
    try {
      const real = await NodeFSP.realpath(checkPath);
      const effectiveTarget = tail.length > 0 ? NodePath.join(real, ...tail.reverse()) : real;
      if (!checkRel(realRoot, effectiveTarget)) {
        throw new Error(
          `Access denied: symlink target for "${targetPath}" escapes root directory.`,
        );
      }
      return effectiveTarget;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== "ENOENT") throw err;
      const parent = NodePath.dirname(checkPath);
      if (parent === checkPath) break;
      tail.push(NodePath.basename(checkPath));
      checkPath = parent;
    }
  }
  return resolvedTarget;
}

export function isFileLockError(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException)?.code;
  return code === "EBUSY" || code === "EPERM" || code === "EACCES" || code === "TXTBSY";
}

/**
 * Atomic temp-file + rename write with friendly Windows file-lock handling.
 * Never leaves half-written temp files behind on error.
 */
export async function atomicWriteFile(
  targetPath: string,
  bytes: Uint8Array,
): Promise<{ readonly ok: boolean; readonly locked?: boolean; readonly message?: string }> {
  const dir = NodePath.dirname(targetPath);
  const tmpPath = NodePath.join(
    dir,
    `.${NodePath.basename(targetPath)}.tmp-${NodeCrypto.randomUUID().slice(0, 8)}`,
  );
  try {
    await NodeFSP.mkdir(dir, { recursive: true });
    await NodeFSP.writeFile(tmpPath, bytes);
    await NodeFSP.rename(tmpPath, targetPath);
    return { ok: true };
  } catch (err) {
    await NodeFSP.unlink(tmpPath).catch(() => undefined);
    if (isFileLockError(err)) {
      const ext = NodePath.extname(targetPath).toLowerCase();
      const appName =
        ext === ".xlsx" || ext === ".csv"
          ? "Excel"
          : ext === ".docx"
            ? "Word"
            : ext === ".pptx"
              ? "PowerPoint"
              : "another app";
      return {
        ok: false,
        locked: true,
        message: `This file is currently open in ${appName}. Close it in ${appName} to save changes, or save as a copy.`,
      };
    }
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}
