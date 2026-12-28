import { OrchestratorMcpFailure } from "@von/contracts";
import * as Effect from "effect/Effect";

import * as SkillRegistryService from "../../../skills/SkillRegistryService.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { SkillsToolkit } from "./tools.ts";

const toMcpFailure = (error: { readonly message: string }) =>
  new OrchestratorMcpFailure({
    code: "invalid_request",
    message: error.message,
  });

const MAX_SKILL_LIST_DESCRIPTION_CHARS = 140;
const MAX_SKILL_BODY_CHARS = 6_500;
const MAX_SKILL_FILES = 40;

function trimDescription(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= MAX_SKILL_LIST_DESCRIPTION_CHARS) return clean;
  return `${clean.slice(0, MAX_SKILL_LIST_DESCRIPTION_CHARS - 3)}...`;
}

export const layer = McpToolAccess.toLayer(SkillsToolkit, {
  skills_list: McpToolAccess.reads((input) =>
    Effect.gen(function* () {
      const skills = yield* SkillRegistryService.SkillRegistryService;
      const result = yield* skills
        .list(input.projectPath ? { projectPath: input.projectPath } : {})
        .pipe(Effect.mapError(toMcpFailure));
      return {
        skills: result.skills.map((skill) => ({
          id: skill.id,
          name: skill.name,
          description: trimDescription(skill.description),
          scope: skill.scope,
          enabled: skill.enabled,
          hasScripts: skill.hasScripts,
        })),
      };
    }),
  ),

  skills_read: McpToolAccess.reads((input) =>
    Effect.gen(function* () {
      const skills = yield* SkillRegistryService.SkillRegistryService;
      const detail = yield* skills
        .read({
          skillId: input.skillId,
          ...(input.projectPath ? { projectPath: input.projectPath } : {}),
        })
        .pipe(Effect.mapError(toMcpFailure));
      const totalChars = detail.body.length;
      const offset = Math.max(0, Math.min(totalChars, Math.floor(input.offset ?? 0)));
      const end = Math.min(totalChars, offset + MAX_SKILL_BODY_CHARS);
      const truncated = end < totalChars;
      return {
        id: detail.id,
        name: detail.name,
        description: detail.description,
        scope: detail.scope,
        enabled: detail.enabled,
        skillFilePath: detail.skillFilePath,
        files: detail.files.slice(0, MAX_SKILL_FILES).map((file) => file.relativePath),
        ...(detail.files.length > MAX_SKILL_FILES ? { totalFiles: detail.files.length } : {}),
        body: detail.body.slice(offset, end),
        offset,
        totalChars,
        truncated,
        ...(truncated ? { nextOffset: end } : {}),
      };
    }),
  ),

  skills_create: McpToolAccess.writes((input) =>
    Effect.gen(function* () {
      const skills = yield* SkillRegistryService.SkillRegistryService;
      return yield* skills
        .create({
          name: input.name,
          description: input.description,
          scope: input.scope,
          body: input.body,
          ...(input.projectPath ? { projectPath: input.projectPath } : {}),
        })
        .pipe(Effect.mapError(toMcpFailure));
    }),
  ),

  skills_install: McpToolAccess.writes((input) =>
    Effect.gen(function* () {
      const skills = yield* SkillRegistryService.SkillRegistryService;
      return yield* skills
        .importFromUrl({
          url: input.url,
          scope: input.scope,
          confirm: true,
          ...(input.projectPath ? { projectPath: input.projectPath } : {}),
        })
        .pipe(Effect.mapError(toMcpFailure));
    }),
  ),
});
