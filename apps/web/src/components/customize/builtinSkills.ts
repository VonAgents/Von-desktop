import type { ConnectorCategory } from "@von/contracts";
import { msg } from "gt-react";

import { m } from "../../i18n/messages";

export interface CuratedSkillDefinition {
  readonly id: string;
  readonly skillSlug: string;
  readonly name: string;
  readonly category: ConnectorCategory;
  readonly author: string;
  readonly owner: string;
  readonly repo: string;
  readonly logoUrl: string;
  readonly sourceUrl: string;
  readonly skillsShUrl: string;
  readonly installCount: string;
  readonly description: string;
  readonly tagline: string;
  readonly summary: string;
  readonly prompts: readonly [string, string, string];
  readonly linkedConnectorIds: ReadonlyArray<string>;
}

interface RawCuratedSkill {
  readonly id: string;
  readonly skillSlug: string;
  readonly name: string;
  readonly category: ConnectorCategory;
  readonly author: string;
  readonly owner: string;
  readonly repo: string;
  readonly sourceUrl: string;
  readonly skillsShUrl: string;
  readonly installCount: string;
  readonly description: string;
  readonly tagline: string;
  readonly summary: string;
  readonly prompts: readonly [string, string, string];
  readonly linkedConnectorIds: ReadonlyArray<string>;
}

/**
 * 10 real, verified skills sourced via `npx skills find` (skills.sh).
 * Placed directly inside their matching Plugins categories alongside connectors.
 */
const RAW_CURATED_SKILLS: ReadonlyArray<RawCuratedSkill> = [
  // Design (2) -> Design & Analytics
  {
    id: "frontend-design",
    skillSlug: "frontend-design",
    name: msg("Frontend Design"),
    category: "design_media",
    author: "Anthropic",
    owner: "anthropics",
    repo: "anthropics/skills",
    sourceUrl: "https://github.com/anthropics/skills/tree/main/skills/frontend-design",
    skillsShUrl: "https://skills.sh/anthropics/skills/frontend-design",
    installCount: "1.3M",
    description: msg(
      "Distinctive visual design direction, typography, and non-templated UI craft.",
    ),
    tagline: msg("Intentional UI design by Anthropic"),
    summary: msg(
      "Guides aesthetic direction, typography, color, and layout when building new UI or reshaping an existing one so it avoids generic templates",
    ),
    prompts: [
      msg(
        "Use the frontend-design skill to redesign [page or component] with a distinctive visual direction, strong typography, and clean hierarchy",
      ),
      msg(
        "Use the frontend-design skill to build a landing page for [product] that feels crafted and original",
      ),
      msg(
        "Use the frontend-design skill to critique [screen] and sharpen spacing, type scale, and visual balance",
      ),
    ],
    linkedConnectorIds: ["figma", "canva"],
  },
  {
    id: "design-taste-frontend",
    skillSlug: "design-taste-frontend",
    name: msg("Design Taste Frontend"),
    category: "design_media",
    author: "leonxlnx",
    owner: "leonxlnx",
    repo: "leonxlnx/taste-skill",
    sourceUrl: "https://github.com/leonxlnx/taste-skill/tree/main/skills/taste-skill",
    skillsShUrl: "https://skills.sh/leonxlnx/taste-skill/design-taste-frontend",
    installCount: "936K",
    description: msg(
      "Build or critique distinctive websites, product pages, portfolios, and dashboards.",
    ),
    tagline: msg("High-taste frontend craft and critique"),
    summary: msg(
      "Helps design, build, or critique websites, landing pages, product pages, portfolios, and working dashboards when UI feels generic",
    ),
    prompts: [
      msg(
        "Use design-taste-frontend to review [page] for anything that looks generic or templated and propose concrete upgrades",
      ),
      msg(
        "Use design-taste-frontend to build a crisp dashboard layout for [use case] matching our design tokens",
      ),
      msg(
        "Use design-taste-frontend to polish the visual rhythm, spacing, and polish across [component]",
      ),
    ],
    linkedConnectorIds: ["figma", "canva", "miro"],
  },

  // Video Editing (1) -> Design & Analytics
  {
    id: "remotion-best-practices",
    skillSlug: "remotion-best-practices",
    name: msg("Remotion Video"),
    category: "design_media",
    author: "Remotion",
    owner: "remotion-dev",
    repo: "remotion-dev/skills",
    sourceUrl: "https://github.com/remotion-dev/skills/tree/main/skills/remotion-best-practices",
    skillsShUrl: "https://skills.sh/remotion-dev/skills/remotion-best-practices",
    installCount: "1.2M",
    description: msg(
      "Official Remotion router covering video creation, editing, captions, and rendering.",
    ),
    tagline: msg("Programmatic video & captions by Remotion"),
    summary: msg(
      "Official Remotion skill covering video compositions, captions, trimming, motion graphics, markup, and rendering workflows",
    ),
    prompts: [
      msg(
        "Use remotion-best-practices to create a 30-second vertical (9:16) promo video with animated captions for [topic]",
      ),
      msg(
        "Use remotion-best-practices to add clean styled subtitles and smooth transitions to [video or project]",
      ),
      msg(
        "Use remotion-best-practices to set up a product walkthrough composition and render it to MP4",
      ),
    ],
    linkedConnectorIds: ["youtube", "googledrive", "dropbox"],
  },

  // Sales (3) -> Sales & Marketing
  {
    id: "sales-enablement",
    skillSlug: "sales-enablement",
    name: msg("Sales Enablement"),
    category: "crm_marketing",
    author: "coreyhaines31",
    owner: "coreyhaines31",
    repo: "coreyhaines31/marketingskills",
    sourceUrl: "https://github.com/coreyhaines31/marketingskills/tree/main/skills/sales-enablement",
    skillsShUrl: "https://skills.sh/coreyhaines31/marketingskills/sales-enablement",
    installCount: "156K",
    description: msg(
      "Decks, one-pagers, objection handling, demo scripts, battle cards, and proposals.",
    ),
    tagline: msg("Collateral, objections, and demo scripts"),
    summary: msg(
      "Builds buyer-facing sales assets including decks, one-pagers, objection-handling talk tracks, demo scripts, battle cards, and proposals",
    ),
    prompts: [
      msg("Use sales-enablement to write a crisp one-pager for [product] tailored to [buyer role]"),
      msg(
        "Use sales-enablement to build a battle card comparing us against [competitor] with objection replies",
      ),
      msg("Use sales-enablement to draft a 15-minute discovery and demo talk track for [prospect]"),
    ],
    linkedConnectorIds: ["hubspot", "salesforce", "pipedrive", "attio", "googledocs"],
  },
  {
    id: "revops",
    skillSlug: "revops",
    name: msg("RevOps"),
    category: "crm_marketing",
    author: "coreyhaines31",
    owner: "coreyhaines31",
    repo: "coreyhaines31/marketingskills",
    sourceUrl: "https://github.com/coreyhaines31/marketingskills/tree/main/skills/revops",
    skillsShUrl: "https://skills.sh/coreyhaines31/marketingskills/revops",
    installCount: "147K",
    description: msg(
      "Lifecycle stages, MQL/SQL scoring, lead routing, pipeline stages, and CRM automation.",
    ),
    tagline: msg("Pipeline stages, scoring, and CRM hygiene"),
    summary: msg(
      "Designs revenue operations across lifecycle stages, lead scoring, routing, sales-to-marketing handoffs, pipeline definitions, and CRM automation",
    ),
    prompts: [
      msg(
        "Use revops to audit our CRM pipeline stages and suggest cleaner exit criteria and handoff rules",
      ),
      msg(
        "Use revops to design a simple MQL-to-SQL lead scoring model for [product and target buyer]",
      ),
      msg(
        "Use revops to spot stalled deals and missing follow-ups in our CRM data and recommend automations",
      ),
    ],
    linkedConnectorIds: ["hubspot", "salesforce", "pipedrive", "attio"],
  },
  {
    id: "prospecting",
    skillSlug: "prospecting",
    name: msg("Prospecting"),
    category: "crm_marketing",
    author: "coreyhaines31",
    owner: "coreyhaines31",
    repo: "coreyhaines31/marketingskills",
    sourceUrl: "https://github.com/coreyhaines31/marketingskills/tree/main/skills/prospecting",
    skillsShUrl: "https://skills.sh/coreyhaines31/marketingskills/prospecting",
    installCount: "102K",
    description: msg(
      "Find and qualify outbound prospects using buying signals, enrichment, and research.",
    ),
    tagline: msg("Account research and buyer qualification"),
    summary: msg(
      "Identifies who to target first, surfaces buying signals, verifies contacts, and structures account research for outbound sales",
    ),
    prompts: [
      msg(
        "Use prospecting to define our ideal buyer criteria and top buying signals for [product]",
      ),
      msg(
        "Use prospecting to research [company] and prepare an account brief with likely pain points and triggers",
      ),
      msg(
        "Use prospecting to prioritize this list of target accounts and draft tailored outreach angles for each",
      ),
    ],
    linkedConnectorIds: ["hubspot", "salesforce", "linkedin", "gmail", "outlook"],
  },

  // Development (4) -> Development
  {
    id: "code-review",
    skillSlug: "code-review",
    name: msg("Code Review"),
    category: "dev_infra",
    author: "Matt Pocock",
    owner: "mattpocock",
    repo: "mattpocock/skills",
    sourceUrl: "https://github.com/mattpocock/skills/tree/main/skills/engineering/code-review",
    skillsShUrl: "https://skills.sh/mattpocock/skills/code-review",
    installCount: "1.1M",
    description: msg(
      "Review diffs along two axes: repo coding standards and originating spec match.",
    ),
    tagline: msg("Standards and spec review by Matt Pocock"),
    summary: msg(
      "Reviews changes since a commit, branch, tag, or merge-base for both repository coding standards and fidelity to the originating spec",
    ),
    prompts: [
      msg(
        "Use code-review to review all changes on my current branch against main for bugs, standards, and spec match",
      ),
      msg(
        "Use code-review to check PR [number or URL] and summarize the highest-impact issues with concrete fixes",
      ),
      msg(
        "Use code-review on my latest commit and flag any edge cases or unnecessary complexity before pushing",
      ),
    ],
    linkedConnectorIds: ["github", "gitlab", "bitbucket"],
  },
  {
    id: "vercel-react-best-practices",
    skillSlug: "vercel-react-best-practices",
    name: msg("React Best Practices"),
    category: "dev_infra",
    author: "Vercel Labs",
    owner: "vercel-labs",
    repo: "vercel-labs/agent-skills",
    sourceUrl: "https://github.com/vercel-labs/agent-skills/tree/main/skills/react-best-practices",
    skillsShUrl: "https://skills.sh/vercel-labs/agent-skills/vercel-react-best-practices",
    installCount: "1M",
    description: msg(
      "React and Next.js performance optimization guidelines from Vercel Engineering.",
    ),
    tagline: msg("React & Next.js performance by Vercel Labs"),
    summary: msg(
      "Applies Vercel Engineering patterns for React and Next.js performance, bundle size, data fetching, rendering, and clean refactors",
    ),
    prompts: [
      msg(
        "Use vercel-react-best-practices to audit [component or page] for unnecessary re-renders, waterfalls, and bundle bloat",
      ),
      msg(
        "Use vercel-react-best-practices to refactor [feature] following optimal React and data-fetching patterns",
      ),
      msg("Use vercel-react-best-practices to review my current frontend diff before merging"),
    ],
    linkedConnectorIds: ["github", "gitlab"],
  },
  {
    id: "supabase-postgres-best-practices",
    skillSlug: "supabase-postgres-best-practices",
    name: msg("Supabase Postgres"),
    category: "dev_infra",
    author: "Supabase",
    owner: "supabase",
    repo: "supabase/agent-skills",
    sourceUrl:
      "https://github.com/supabase/agent-skills/tree/main/skills/supabase-postgres-best-practices",
    skillsShUrl: "https://skills.sh/supabase/agent-skills/supabase-postgres-best-practices",
    installCount: "532K",
    description: msg(
      "Official Postgres schema, indexing, RLS, query, and migration best practices.",
    ),
    tagline: msg("Postgres best practices by Supabase"),
    summary: msg(
      "Provides official Supabase guidance for Postgres table design, constraints, indexes, queries, migrations, and security policies anywhere Postgres runs",
    ),
    prompts: [
      msg(
        "Use supabase-postgres-best-practices to review my schema and migrations for missing indexes, RLS gaps, or slow queries",
      ),
      msg(
        "Use supabase-postgres-best-practices to design a clean normalized schema and migration for [feature]",
      ),
      msg("Use supabase-postgres-best-practices to optimize this slow SQL query [paste query]"),
    ],
    linkedConnectorIds: ["supabase", "prisma", "googlebigquery"],
  },
  {
    id: "systematic-debugging",
    skillSlug: "systematic-debugging",
    name: msg("Systematic Debugging"),
    category: "dev_infra",
    author: "obra",
    owner: "obra",
    repo: "obra/superpowers",
    sourceUrl: "https://github.com/obra/superpowers/tree/main/skills/systematic-debugging",
    skillsShUrl: "https://skills.sh/obra/superpowers/systematic-debugging",
    installCount: "391K",
    description: msg(
      "Structured root-cause debugging workflow before proposing or applying any fix.",
    ),
    tagline: msg("Find the root cause first, fix once"),
    summary: msg(
      "Guides disciplined root-cause investigation for bugs, failing tests, CI errors, and unexpected behavior before touching code",
    ),
    prompts: [
      msg(
        "Use systematic-debugging to find the root cause of [bug or failing test] before applying a minimal fix",
      ),
      msg(
        "Use systematic-debugging on this Sentry error or CI log [paste log] and trace what broke",
      ),
      msg(
        "Use systematic-debugging to isolate why [feature] behaves differently in production than locally",
      ),
    ],
    linkedConnectorIds: ["github", "gitlab", "sentry", "pagerduty"],
  },
];

function hydrateSkill(raw: RawCuratedSkill): CuratedSkillDefinition {
  return {
    id: raw.id,
    skillSlug: raw.skillSlug,
    name: m(raw.name),
    category: raw.category,
    author: raw.author,
    owner: raw.owner,
    repo: raw.repo,
    logoUrl: `https://github.com/${encodeURIComponent(raw.owner)}.png?size=64`,
    sourceUrl: raw.sourceUrl,
    skillsShUrl: raw.skillsShUrl,
    installCount: raw.installCount,
    description: m(raw.description),
    tagline: m(raw.tagline),
    summary: m(raw.summary),
    prompts: [m(raw.prompts[0]), m(raw.prompts[1]), m(raw.prompts[2])],
    linkedConnectorIds: raw.linkedConnectorIds,
  };
}

export function getCuratedSkills(): ReadonlyArray<CuratedSkillDefinition> {
  return RAW_CURATED_SKILLS.map(hydrateSkill);
}

export function findCuratedSkill(skillId: string): CuratedSkillDefinition | null {
  const lower = skillId.trim().toLowerCase();
  const raw = RAW_CURATED_SKILLS.find((item) => item.id.toLowerCase() === lower);
  return raw ? hydrateSkill(raw) : null;
}

export function getCuratedSkillsForConnector(
  connectorId: string,
): ReadonlyArray<CuratedSkillDefinition> {
  const lower = connectorId.trim().toLowerCase();
  return RAW_CURATED_SKILLS.filter((item) =>
    item.linkedConnectorIds.some((id) => id.toLowerCase() === lower),
  ).map(hydrateSkill);
}

export function isCuratedSkillInstalled(
  skill: CuratedSkillDefinition,
  installedSkills: ReadonlyArray<{
    readonly name: string;
    readonly sourceUrl: string | null;
  }>,
): boolean {
  const slugLower = skill.skillSlug.toLowerCase();
  const sourceLower = skill.sourceUrl.toLowerCase();
  return installedSkills.some((item) => {
    if (item.sourceUrl && item.sourceUrl.toLowerCase() === sourceLower) return true;
    return item.name.trim().toLowerCase() === slugLower;
  });
}
