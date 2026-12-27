// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Fresh template IDs, reference theme files, and ISO timestamps.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import type { BrandTemplate } from "@von/contracts";
import * as NodeSqliteClient from "@von/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import { loadSafeZip, readZipTextSafe } from "./officeSecurity.ts";

function sanitizeHexColor(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const clean = raw.replace(/^#/, "").trim().toUpperCase();
  return /^[0-9A-F]{6}$/.test(clean) ? `#${clean}` : fallback;
}

/**
 * Extracts brand palette (primary accent1, secondary accent2) and major font family
 * from an existing `.pptx` (`ppt/theme/theme1.xml`) or `.docx` (`word/theme/theme1.xml`).
 */
export async function extractBrandTemplateFromOfficeBytes(
  bytes: Uint8Array,
  name: string,
  referenceFilePath?: string,
): Promise<BrandTemplate> {
  const zip = await loadSafeZip(bytes);
  const themeXml =
    (await readZipTextSafe(zip, "ppt/theme/theme1.xml")) ??
    (await readZipTextSafe(zip, "word/theme/theme1.xml"));

  let primaryColor = "#4472C4";
  let accentColor = "#ED7D31";
  let fontFamily = "Calibri";

  if (themeXml) {
    const accent1Match = themeXml.match(/<a:accent1>[\s\S]*?<a:srgbClr\s+val="([0-9A-Fa-f]{6})"/);
    const accent2Match = themeXml.match(/<a:accent2>[\s\S]*?<a:srgbClr\s+val="([0-9A-Fa-f]{6})"/);
    const dk2Match = themeXml.match(/<a:dk2>[\s\S]*?<a:srgbClr\s+val="([0-9A-Fa-f]{6})"/);
    const majorFontMatch = themeXml.match(/<a:majorFont>[\s\S]*?<a:latin\s+typeface="([^"]+)"/);

    primaryColor = sanitizeHexColor(accent1Match?.[1] ?? dk2Match?.[1], primaryColor);
    accentColor = sanitizeHexColor(accent2Match?.[1], accentColor);
    if (majorFontMatch?.[1]?.trim()) {
      fontFamily = majorFontMatch[1].trim();
    }
  }

  return {
    id: `brand_${NodeCrypto.randomUUID().slice(0, 10)}`,
    name: name.trim() || "Extracted Brand",
    primaryColor,
    accentColor,
    fontFamily,
    ...(referenceFilePath ? { referenceFilePath } : {}),
    createdAt: new Date().toISOString(),
  };
}

export async function extractBrandTemplateFromFile(
  filePath: string,
  name: string,
): Promise<BrandTemplate> {
  const bytes = new Uint8Array(await NodeFSP.readFile(filePath));
  return extractBrandTemplateFromOfficeBytes(bytes, name, filePath);
}

export function makeBrandTemplateStore(sql: SqlClient.SqlClient) {
  const save = async (template: BrandTemplate): Promise<BrandTemplate> => {
    const createdAt = template.createdAt ?? new Date().toISOString();
    await Effect.runPromise(
      sql`
        INSERT INTO brand_templates (
          id, name, primary_color, accent_color, font_family, logo_path, reference_file_path, created_at
        )
        VALUES (
          ${template.id}, ${template.name}, ${template.primaryColor}, ${template.accentColor},
          ${template.fontFamily}, ${template.logoPath ?? null}, ${template.referenceFilePath ?? null}, ${createdAt}
        )
        ON CONFLICT (id) DO UPDATE SET
          name = excluded.name,
          primary_color = excluded.primary_color,
          accent_color = excluded.accent_color,
          font_family = excluded.font_family,
          logo_path = excluded.logo_path,
          reference_file_path = excluded.reference_file_path
      `,
    );
    return { ...template, createdAt };
  };

  const list = async (): Promise<ReadonlyArray<BrandTemplate>> => {
    const rows = await Effect.runPromise(
      sql<{
        readonly id: string;
        readonly name: string;
        readonly primary_color: string;
        readonly accent_color: string;
        readonly font_family: string;
        readonly logo_path: string | null;
        readonly reference_file_path: string | null;
        readonly created_at: string;
      }>`SELECT * FROM brand_templates ORDER BY created_at DESC`.pipe(NodeSqliteClient.readOnly),
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      primaryColor: r.primary_color,
      accentColor: r.accent_color,
      fontFamily: r.font_family,
      ...(r.logo_path ? { logoPath: r.logo_path } : {}),
      ...(r.reference_file_path ? { referenceFilePath: r.reference_file_path } : {}),
      createdAt: r.created_at,
    }));
  };

  const getById = async (id: string): Promise<BrandTemplate | null> => {
    const all = await list();
    return all.find((t) => t.id === id) ?? null;
  };

  return { save, list, getById };
}
