// @effect-diagnostics globalDate:off -- Plain helper reads current year for recency query planning.
import type { ResearchBudget, ResearchDepth, ResearchRubricItem } from "@von/contracts";

export const DEPTH_BUDGETS: Readonly<Record<ResearchDepth, ResearchBudget>> = {
  quick: {
    maxRounds: 2,
    maxUniquePages: 10,
    maxWallClockMs: 90_000,
    maxTokensPerRun: 60_000,
    maxFailuresPerHost: 2,
    maxConcurrency: 2,
    staleThresholdMonths: 18,
  },
  standard: {
    maxRounds: 3,
    maxUniquePages: 25,
    maxWallClockMs: 5 * 60_000,
    maxTokensPerRun: 180_000,
    maxFailuresPerHost: 2,
    maxConcurrency: 3,
    staleThresholdMonths: 18,
  },
  deep: {
    maxRounds: 8,
    maxUniquePages: 80,
    maxWallClockMs: 30 * 60_000,
    maxTokensPerRun: 600_000,
    maxFailuresPerHost: 2,
    maxConcurrency: 4,
    staleThresholdMonths: 18,
  },
};

export function resolveBudget(depth: ResearchDepth, maxMinutes?: number): ResearchBudget {
  const base = DEPTH_BUDGETS[depth];
  if (maxMinutes !== undefined && Number.isFinite(maxMinutes) && maxMinutes > 0) {
    return {
      ...base,
      maxWallClockMs: Math.max(5_000, Math.round(maxMinutes * 60_000)),
    };
  }
  return base;
}

export function extractCoreTopic(query: string): string {
  return query
    .trim()
    .replace(/^(?:please\s+)?(?:deep(?:ly)?\s+)?research\s+/i, "")
    .replace(/\?+$/, "")
    .slice(0, 120);
}

export function buildRubric(query: string, depth: ResearchDepth): ResearchRubricItem[] {
  const topic = extractCoreTopic(query);
  const minSourcesCore = depth === "deep" ? 3 : 2;
  const minSourcesGeneral = depth === "deep" ? 2 : 1;

  const items: ResearchRubricItem[] = [
    {
      id: "r1-overview",
      question: `Core definition, current state, and scope of ${topic}`,
      requiredEvidence: "primary",
      minIndependentSources: minSourcesGeneral,
      status: "open",
      supportingSourceIndices: [],
    },
    {
      id: "r2-primary-evidence",
      question: `Primary documentation, specifications, papers, or official data for ${topic}`,
      requiredEvidence: "primary",
      minIndependentSources: minSourcesCore,
      status: "open",
      supportingSourceIndices: [],
    },
  ];

  if (depth === "standard" || depth === "deep") {
    items.push(
      {
        id: "r3-quantitative",
        question: `Quantitative metrics, benchmarks, pricing, dates, or numbers for ${topic}`,
        requiredEvidence: "quantitative",
        minIndependentSources: minSourcesCore,
        status: "open",
        supportingSourceIndices: [],
      },
      {
        id: "r4-comparison",
        question: `Key alternatives, trade-offs, and comparative context for ${topic}`,
        requiredEvidence: "comparative",
        minIndependentSources: minSourcesGeneral,
        status: "open",
        supportingSourceIndices: [],
      },
      {
        id: "r5-counter-evidence",
        question: `Criticisms, limitations, failures, risks, and counter-evidence regarding ${topic}`,
        requiredEvidence: "comparative",
        minIndependentSources: minSourcesGeneral,
        status: "open",
        supportingSourceIndices: [],
      },
    );
  }

  if (depth === "deep") {
    items.push(
      {
        id: "r6-recent-updates",
        question: `Latest developments, corrections, deprecations, and recent changes for ${topic}`,
        requiredEvidence: "primary",
        minIndependentSources: minSourcesGeneral,
        status: "open",
        supportingSourceIndices: [],
      },
      {
        id: "r7-real-world",
        question: `Real-world adoption, case studies, production issues, and independent reviews of ${topic}`,
        requiredEvidence: "general",
        minIndependentSources: minSourcesGeneral,
        status: "open",
        supportingSourceIndices: [],
      },
    );
  }

  return items;
}

export function normalizeQueryKey(query: string): string {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function generateMultiAngleQueries(params: {
  readonly baseQuery: string;
  readonly rubricItem: ResearchRubricItem;
  readonly round: number;
  readonly alreadyRunKeys: Set<string>;
  readonly currentYear?: number;
}): string[] {
  const topic = extractCoreTopic(params.baseQuery);
  const year = params.currentYear ?? new Date().getFullYear();

  const candidates: string[] = [];
  switch (params.rubricItem.id) {
    case "r1-overview":
      candidates.push(topic, `${topic} official documentation overview`);
      break;
    case "r2-primary-evidence":
      candidates.push(
        `${topic} primary study paper specification filetype:pdf`,
        `${topic} official report whitepaper`,
        `${topic} technical documentation`,
      );
      break;
    case "r3-quantitative":
      candidates.push(
        `${topic} benchmark statistics numbers data ${year}`,
        `${topic} pricing metrics performance comparison`,
      );
      break;
    case "r4-comparison":
      candidates.push(
        `${topic} vs alternatives comparison trade-offs`,
        `${topic} pros and cons evaluation`,
      );
      break;
    case "r5-counter-evidence":
      candidates.push(
        `${topic} criticism limitations failure risks`,
        `${topic} controversy outage retraction problems`,
      );
      break;
    case "r6-recent-updates":
      candidates.push(
        `${topic} latest updates release notes ${year}`,
        `${topic} deprecated changes correction ${year}`,
      );
      break;
    case "r7-real-world":
      candidates.push(
        `${topic} case study production experience review`,
        `${topic} independent analysis postmortem`,
      );
      break;
    default:
      candidates.push(`${topic} ${params.rubricItem.question}`);
  }

  if (params.round >= 3) {
    candidates.push(`${topic} ${params.rubricItem.requiredEvidence} source evidence ${year}`);
  }

  const fresh: string[] = [];
  for (const candidate of candidates) {
    const key = normalizeQueryKey(candidate);
    if (!params.alreadyRunKeys.has(key)) {
      params.alreadyRunKeys.add(key);
      fresh.push(candidate);
    }
    if (fresh.length >= 2) break;
  }
  return fresh;
}

export function generateAdversarialQueries(
  baseQuery: string,
  alreadyRunKeys: Set<string>,
): string[] {
  const topic = extractCoreTopic(baseQuery);
  const candidates = [
    `${topic} counter-argument critique debunked`,
    `${topic} hidden costs security issues limitations`,
    `${topic} dissenting expert analysis problems`,
  ];
  const fresh: string[] = [];
  for (const candidate of candidates) {
    const key = normalizeQueryKey(candidate);
    if (!alreadyRunKeys.has(key)) {
      alreadyRunKeys.add(key);
      fresh.push(candidate);
    }
  }
  return fresh;
}
