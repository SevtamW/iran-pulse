import { after } from "next/server";

import {
  ALLOWED_DOMAINS,
  CACHE_TTL_MINUTES,
  DEFAULT_MODEL,
  OPENAI_TIMEOUT_MS,
  SOURCE_GROUPS
} from "@/lib/config";
import {
  readCachedBrief,
  readRefreshState,
  writeOpenAIDebugPayload,
  writeCachedBrief,
  writeRefreshState
} from "@/lib/cache";
import { logError, logInfo, logWarn } from "@/lib/logger";
import type {
  Brief,
  BriefCore,
  BriefMode,
  BriefSource,
  Confidence,
  KeyMetric,
  RiskId,
  RiskScore,
  RefreshState,
  SourceGroupKey,
  TopDevelopment,
  Trend
} from "@/lib/types";

type JsonRecord = Record<string, unknown>;

const RISK_IDS: RiskId[] = ["security", "travel", "energy", "markets", "internet"];
/**
 * Structured output schema for the OpenAI response. Keeping this local and
 * explicit makes the payload easier to validate and safer to cache.
 */
const JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "dateline",
    "executiveSummary",
    "topDevelopments",
    "riskScores",
    "keyMetrics",
    "uncertainties",
    "watchlist",
    "disclaimer"
  ],
  properties: {
    dateline: { type: "string" },
    executiveSummary: { type: "string" },
    topDevelopments: {
      type: "array",
      minItems: 3,
      maxItems: 6,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "summary", "confidence", "sourceDomains"],
        properties: {
          title: { type: "string" },
          summary: { type: "string" },
          confidence: { type: "string", enum: ["high", "medium", "low"] },
          sourceDomains: {
            type: "array",
            items: { type: "string" }
          }
        }
      }
    },
    riskScores: {
      type: "array",
      minItems: 5,
      maxItems: 5,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "score", "trend", "rationale", "sourceDomains"],
        properties: {
          id: {
            type: "string",
            enum: RISK_IDS
          },
          score: {
            type: "integer",
            minimum: 1,
            maximum: 5
          },
          trend: {
            type: "string",
            enum: ["up", "flat", "down"]
          },
          rationale: { type: "string" },
          sourceDomains: {
            type: "array",
            items: { type: "string" }
          }
        }
      }
    },
    keyMetrics: {
      type: "array",
      minItems: 3,
      maxItems: 6,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["label", "value", "context"],
        properties: {
          label: { type: "string" },
          value: { type: "string" },
          context: { type: "string" }
        }
      }
    },
    uncertainties: {
      type: "array",
      minItems: 2,
      maxItems: 6,
      items: { type: "string" }
    },
    watchlist: {
      type: "array",
      minItems: 2,
      maxItems: 5,
      items: { type: "string" }
    },
    disclaimer: { type: "string" }
  }
} as const;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isConfidence(value: unknown): value is Confidence {
  return value === "high" || value === "medium" || value === "low";
}

function isTrend(value: unknown): value is Trend {
  return value === "up" || value === "flat" || value === "down";
}

function isRiskId(value: unknown): value is RiskId {
  return RISK_IDS.includes(value as RiskId);
}

/**
 * Collapses formatting noise without changing the visible wording.
 */
function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").replace(/\s+([,.;:!?])/g, "$1").trim();
}

/**
 * Removes citation artefacts and raw URLs that can leak out of model output or
 * tool metadata before the content reaches the UI.
 */
function sanitizeNarrativeText(value: string): string {
  return normalizeWhitespace(
    value
      .replace(/\s*\(\[[^\]]+\]\((https?:\/\/[^)\s]+)\)\)\s*/gi, " ")
      .replace(/\s*\((https?:\/\/[^)\s]+)\)\s*/gi, " ")
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/gi, "$1")
      .replace(/https?:\/\/\S+/gi, "")
  );
}

function sanitizeUrl(value: string): string {
  try {
    const url = new URL(value);
    url.searchParams.delete("utm_source");
    return url.toString();
  } catch {
    return value.trim();
  }
}

function getOpenAIApiKey(): string {
  const apiKey = process.env.OPENAI_API_KEY?.trim();

  if (!apiKey) {
    throw new Error("OPENAI_API_KEY is not configured");
  }

  return apiKey;
}

function parseTopDevelopment(value: unknown): TopDevelopment {
  if (!isRecord(value)) {
    throw new Error("Invalid top development");
  }

  if (
    typeof value.title !== "string" ||
    typeof value.summary !== "string" ||
    !isConfidence(value.confidence) ||
    !isStringArray(value.sourceDomains)
  ) {
    throw new Error("Invalid top development fields");
  }

  return {
    title: sanitizeNarrativeText(value.title),
    summary: sanitizeNarrativeText(value.summary),
    confidence: value.confidence,
    sourceDomains: value.sourceDomains.map((domain) => sanitizeNarrativeText(domain))
  };
}

function parseRiskScore(value: unknown): RiskScore {
  if (!isRecord(value)) {
    throw new Error("Invalid risk score");
  }

  if (
    !isRiskId(value.id) ||
    typeof value.score !== "number" ||
    !Number.isInteger(value.score) ||
    value.score < 1 ||
    value.score > 5 ||
    !isTrend(value.trend) ||
    typeof value.rationale !== "string" ||
    !isStringArray(value.sourceDomains)
  ) {
    throw new Error("Invalid risk score fields");
  }

  return {
    id: value.id,
    score: value.score,
    trend: value.trend,
    rationale: sanitizeNarrativeText(value.rationale),
    sourceDomains: value.sourceDomains.map((domain) => sanitizeNarrativeText(domain))
  };
}

function parseKeyMetric(value: unknown): KeyMetric {
  if (!isRecord(value)) {
    throw new Error("Invalid key metric");
  }

  if (
    typeof value.label !== "string" ||
    typeof value.value !== "string" ||
    typeof value.context !== "string"
  ) {
    throw new Error("Invalid key metric fields");
  }

  return {
    label: sanitizeNarrativeText(value.label),
    value: sanitizeNarrativeText(value.value),
    context: sanitizeNarrativeText(value.context)
  };
}

function parseBriefCore(value: unknown): BriefCore {
  if (!isRecord(value)) {
    throw new Error("Invalid brief payload");
  }

  const {
    dateline,
    executiveSummary,
    topDevelopments,
    riskScores,
    keyMetrics,
    uncertainties,
    watchlist,
    disclaimer
  } = value;

  if (
    typeof dateline !== "string" ||
    typeof executiveSummary !== "string" ||
    !Array.isArray(topDevelopments) ||
    !Array.isArray(riskScores) ||
    !Array.isArray(keyMetrics) ||
    !isStringArray(uncertainties) ||
    !isStringArray(watchlist) ||
    typeof disclaimer !== "string"
  ) {
    throw new Error("Invalid brief core fields");
  }

  const parsedRiskScores = riskScores.map(parseRiskScore);
  const riskIdSet = new Set(parsedRiskScores.map((risk) => risk.id));

  if (riskIdSet.size !== RISK_IDS.length) {
    throw new Error("Risk scores must contain all five categories exactly once");
  }

  return {
    dateline: sanitizeNarrativeText(dateline),
    executiveSummary: sanitizeNarrativeText(executiveSummary),
    topDevelopments: topDevelopments.map(parseTopDevelopment),
    riskScores: parsedRiskScores,
    keyMetrics: keyMetrics.map(parseKeyMetric),
    uncertainties: uncertainties.map((item) => sanitizeNarrativeText(item)),
    watchlist: watchlist.map((item) => sanitizeNarrativeText(item)),
    disclaimer: sanitizeNarrativeText(disclaimer)
  };
}

function parseMode(value: unknown): BriefMode {
  if (value === "live" || value === "demo" || value === "error") {
    return value;
  }

  throw new Error("Invalid brief mode");
}

function parseSource(value: unknown): BriefSource {
  if (!isRecord(value)) {
    throw new Error("Invalid source");
  }

  if (
    typeof value.title !== "string" ||
    typeof value.url !== "string" ||
    typeof value.domain !== "string" ||
    typeof value.group !== "string"
  ) {
    throw new Error("Invalid source fields");
  }

  return {
    title: sanitizeNarrativeText(value.title),
    url: sanitizeUrl(value.url),
    domain: sanitizeNarrativeText(value.domain),
    group: value.group as BriefSource["group"]
  };
}

export function validateBrief(value: unknown): Brief {
  if (!isRecord(value)) {
    throw new Error("Invalid cached brief");
  }

  const core = parseBriefCore(value);

  if (
    typeof value.generatedAt !== "string" ||
    typeof value.staleAfter !== "string" ||
    typeof value.statusNote !== "string" ||
    !Array.isArray(value.sources)
  ) {
    throw new Error("Invalid brief metadata");
  }

  return {
    ...core,
    generatedAt: value.generatedAt,
    staleAfter: value.staleAfter,
    mode: parseMode(value.mode),
    statusNote: sanitizeNarrativeText(value.statusNote),
    sources: value.sources.map(parseSource)
  };
}

/**
 * Guards the cached brief path so a malformed local cache file does not take
 * the whole page down.
 */
function getValidatedCachedBrief(cached: Brief | null): Brief | null {
  if (!cached) {
    return null;
  }

  try {
    return validateBrief(cached);
  } catch (error) {
    logWarn("brief", "Ignoring invalid cached brief.", {
      error: error instanceof Error ? error.message : "Unknown error"
    });
    return null;
  }
}

function isBriefStale(brief: Brief): boolean {
  const staleAfterTime = Date.parse(brief.staleAfter);

  if (Number.isNaN(staleAfterTime)) {
    logWarn("brief", "Cached brief has an invalid staleAfter value; treating it as stale.", {
      staleAfter: brief.staleAfter
    });
    return true;
  }

  return staleAfterTime <= Date.now();
}

function shouldAutoRefreshCachedBrief(brief: Brief, hasApiKey: boolean): boolean {
  if (!hasApiKey || brief.mode === "demo") {
    return false;
  }

  return isBriefStale(brief);
}

function scheduleBackgroundRefreshForStaleBrief(brief: Brief): void {
  const runRefresh = async () => {
    try {
      await startBackgroundRefresh();
      logInfo("brief", "Scheduled background refresh for stale cached brief.", {
        generatedAt: brief.generatedAt,
        staleAfter: brief.staleAfter
      });
    } catch (error) {
      logWarn("brief", "Failed to schedule background refresh for stale cached brief.", {
        error: error instanceof Error ? error.message : "Unknown error"
      });
    }
  };

  try {
    after(runRefresh);
  } catch (error) {
    logWarn("brief", "Falling back to immediate background refresh start.", {
      error: error instanceof Error ? error.message : "Unknown error"
    });
    void runRefresh();
  }
}

function inferSourceGroup(domain: string): SourceGroupKey | "other" {
  const normalized = domain.toLowerCase();

  for (const [key, group] of Object.entries(SOURCE_GROUPS) as Array<
    [SourceGroupKey, (typeof SOURCE_GROUPS)[SourceGroupKey]]
  >) {
    if (group.domains.some((candidate) => normalized.endsWith(candidate))) {
      return key;
    }
  }

  return "other";
}

function getDomainFromUrl(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "unknown";
  }
}

function collectAssistantOutputTexts(value: unknown, bucket: string[]): void {
  if (!Array.isArray(value)) {
    return;
  }

  for (const item of value) {
    if (!isRecord(item)) {
      continue;
    }

    if (item.type !== "message" || item.role !== "assistant" || !Array.isArray(item.content)) {
      continue;
    }

    for (const contentItem of item.content) {
      if (!isRecord(contentItem)) {
        continue;
      }

      if (
        (contentItem.type === "output_text" || contentItem.type === "text") &&
        typeof contentItem.text === "string"
      ) {
        bucket.push(contentItem.text);
        continue;
      }

      if (
        isRecord(contentItem.text) &&
        typeof contentItem.text.value === "string"
      ) {
        bucket.push(contentItem.text.value);
      }
    }
  }
}

function extractOutputText(value: unknown): string | null {
  const assistantTexts: string[] = [];

  if (isRecord(value) && Array.isArray(value.output)) {
    collectAssistantOutputTexts(value.output, assistantTexts);
  } else if (Array.isArray(value)) {
    collectAssistantOutputTexts(value, assistantTexts);
  }

  const jsonCandidate = assistantTexts.find((text) => {
    const trimmed = text.trim();
    return trimmed.startsWith("{") || trimmed.startsWith("[");
  });

  if (jsonCandidate) {
    return jsonCandidate;
  }

  if (assistantTexts.length > 0) {
    return assistantTexts[0];
  }

  if (!value) {
    return null;
  }

  if (typeof value === "string") {
    return value;
  }

  if (Array.isArray(value)) {
    for (const entry of value) {
      const candidate = extractOutputText(entry);
      if (candidate) {
        return candidate;
      }
    }

    return null;
  }

  if (!isRecord(value)) {
    return null;
  }

  if (typeof value.text === "string") {
    return value.text;
  }

  for (const nested of Object.values(value)) {
    const candidate = extractOutputText(nested);
    if (candidate) {
      return candidate;
    }
  }

  return null;
}

function collectSources(
  value: unknown,
  bucket: Array<{ title: string; url: string; domain: string }>
): void {
  if (!value) {
    return;
  }

  if (Array.isArray(value)) {
    for (const entry of value) {
      collectSources(entry, bucket);
    }
    return;
  }

  if (!isRecord(value)) {
    return;
  }

  if (typeof value.url === "string") {
    bucket.push({
      title: typeof value.title === "string" ? value.title : getDomainFromUrl(value.url),
      url: value.url,
      domain: getDomainFromUrl(value.url)
    });
  }

  for (const nested of Object.values(value)) {
    collectSources(nested, bucket);
  }
}

function uniqueSources(rawSources: Array<{ title: string; url: string; domain: string }>): BriefSource[] {
  const seen = new Set<string>();

  return rawSources
    .filter((source) => {
      const normalizedUrl = sanitizeUrl(source.url);

      if (seen.has(normalizedUrl)) {
        return false;
      }

      seen.add(normalizedUrl);
      return true;
    })
    .map((source) => {
      const url = sanitizeUrl(source.url);
      const domain = getDomainFromUrl(url);

      return {
        title: sanitizeNarrativeText(source.title),
        url,
        domain,
        group: inferSourceGroup(domain)
      };
    });
}

function createPrompt(nowIso: string): string {
  return [
    "Create a concise, genuinely useful Iran situation overview for public readers.",
    "Focus on what changed recently, what is verified, and what remains uncertain.",
    "Use only information supported by the retrieved sources.",
    "Prefer direct factual synthesis over speculation.",
    "Treat international reporting as the primary verification layer, but compare with Iranian official and independent sources where relevant.",
    "If sources conflict, state that explicitly in the uncertainties section.",
    `Assume the report timestamp is ${nowIso}.`,
    "Keep the output readable for someone scanning quickly on a single page.",
    "The dateline must be plain language, never a raw ISO timestamp.",
    "Executive summary should be 2 to 4 short sentences.",
    "Top development titles must be short and specific.",
    "Top development summaries must be short plain-language explanations.",
    "Do not include inline citations, markdown links, bare URLs, or source URLs inside any text field.",
    "Use the sections distinctly: top developments are new or newly confirmed changes, key metrics are stable context or concrete reference points, and the watchlist is only for signals that could change next.",
    "Use confidence carefully: high only when the point is well confirmed, medium when partly confirmed, low when still emerging or disputed.",
    "Key metrics must be understandable at a glance: label 2 to 5 words, value short and concrete, context one sentence max.",
    "Watchlist items must clearly describe what to watch next.",
    "Do not use internal-sounding labels or jargon."
  ].join(" ");
}

function createResearchQuestion(): string {
  return [
    "Build a current Iran situation overview.",
    "Cover major developments from roughly the last 24 to 72 hours where possible.",
    "Include regional security, travel advisories, sanctions or official institutional notices, energy or shipping implications, market implications, and internet or misinformation risks.",
    "Return 3 to 6 top developments, five risk scores, 3 to 6 key metrics, uncertainties, and a short watchlist.",
    "Use only allowed domains and do not invent URLs or unsupported claims."
  ].join(" ");
}

function createBaseBrief(
  mode: BriefMode,
  statusNote: string,
  core: BriefCore,
  sources: BriefSource[]
): Brief {
  const generatedAt = new Date().toISOString();
  const sanitizedCore = parseBriefCore(core);
  const sanitizedSources = sources.map(parseSource);

  return {
    ...sanitizedCore,
    mode,
    statusNote: sanitizeNarrativeText(statusNote),
    generatedAt,
    staleAfter: new Date(Date.now() + CACHE_TTL_MINUTES * 60_000).toISOString(),
    sources: sanitizedSources
  };
}

function getDemoBrief(): Brief {
  return createBaseBrief(
    "demo",
    "Add an API key to switch from sample content to a live situation update.",
    {
      dateline: "Sample view",
      executiveSummary:
        "This is the sample layout. Once an OpenAI key is configured, the page will pull current reporting from curated domains, summarize the main developments, and score several risk areas.",
      topDevelopments: [
        {
          title: "Built around verification",
          summary:
            "The product compares curated international, Iranian official, independent, and institutional sources instead of acting like a generic news feed.",
          confidence: "high",
          sourceDomains: ["local"]
        },
        {
          title: "Designed for repeat checking",
          summary:
            "The layout is meant to answer the big questions first: what changed, how risky it looks, and which links were used.",
          confidence: "high",
          sourceDomains: ["local"]
        },
        {
          title: "Manual refresh is available",
          summary:
            "The page loads quickly from cache and can fetch a fresh update on demand.",
          confidence: "high",
          sourceDomains: ["local"]
        }
      ],
      riskScores: [
        {
          id: "security",
          score: 3,
          trend: "flat",
          rationale: "Placeholder until live retrieval is enabled.",
          sourceDomains: ["local"]
        },
        {
          id: "travel",
          score: 3,
          trend: "flat",
          rationale: "Placeholder until live retrieval is enabled.",
          sourceDomains: ["local"]
        },
        {
          id: "energy",
          score: 2,
          trend: "flat",
          rationale: "Placeholder until live retrieval is enabled.",
          sourceDomains: ["local"]
        },
        {
          id: "markets",
          score: 2,
          trend: "flat",
          rationale: "Placeholder until live retrieval is enabled.",
          sourceDomains: ["local"]
        },
        {
          id: "internet",
          score: 3,
          trend: "flat",
          rationale: "Placeholder until live retrieval is enabled.",
          sourceDomains: ["local"]
        }
      ],
      keyMetrics: [
        {
          label: "Refresh interval",
          value: `${CACHE_TTL_MINUTES} min cache`,
          context: "The saved update is reused for this amount of time unless you refresh manually."
        },
        {
          label: "Source mix",
          value: "4 source groups",
          context: "International, Iranian official, independent, and institutional sources are shown separately."
        },
        {
          label: "Main goal",
          value: "Fast orientation",
          context: "The page prioritizes clarity over volume so the most important points stand out quickly."
        }
      ],
      uncertainties: [
        "No live source retrieval has run yet in sample mode.",
        "Risk scores are placeholders until live updates are enabled."
      ],
      watchlist: [
        "Add OPENAI_API_KEY to enable live updates",
        "Decide later whether social media should become a second-phase feature"
      ],
      disclaimer:
        "This page summarizes reporting and official notices. It is not legal, travel, investment, or safety advice."
    },
    []
  );
}

function getReadyToRefreshBrief(): Brief {
  return createBaseBrief(
    "demo",
    "The app is ready. Click refresh to generate the first live update from current sources.",
    {
      dateline: "Ready for live coverage",
      executiveSummary:
        "The app is configured and ready. The page renders immediately so you can start from a usable overview, then trigger the first live update when you want it.",
      topDevelopments: [
        {
          title: "Live updates are enabled",
          summary:
            "An API key is present, so the next manual refresh will attempt a real web-backed update.",
          confidence: "high",
          sourceDomains: ["local"]
        },
        {
          title: "The first run can take longer",
          summary:
            "Web search plus structured synthesis can take longer than a normal page render, especially on the first request.",
          confidence: "high",
          sourceDomains: ["local"]
        },
        {
          title: "The page stays usable while loading",
          summary:
            "You do not need to wait on a long request before seeing the dashboard layout.",
          confidence: "high",
          sourceDomains: ["local"]
        }
      ],
      riskScores: [
        {
          id: "security",
          score: 3,
          trend: "flat",
          rationale: "Placeholder until the first live brief is generated.",
          sourceDomains: ["local"]
        },
        {
          id: "travel",
          score: 3,
          trend: "flat",
          rationale: "Placeholder until the first live brief is generated.",
          sourceDomains: ["local"]
        },
        {
          id: "energy",
          score: 2,
          trend: "flat",
          rationale: "Placeholder until the first live brief is generated.",
          sourceDomains: ["local"]
        },
        {
          id: "markets",
          score: 2,
          trend: "flat",
          rationale: "Placeholder until the first live brief is generated.",
          sourceDomains: ["local"]
        },
        {
          id: "internet",
          score: 3,
          trend: "flat",
          rationale: "Placeholder until the first live brief is generated.",
          sourceDomains: ["local"]
        }
      ],
      keyMetrics: [
        {
          label: "Live setup",
          value: "API key detected",
          context: "The page can try a live update whenever you click refresh."
        },
        {
          label: "Next step",
          value: "Click refresh",
          context: "Use the button to start the first live research run."
        },
        {
          label: "Loading style",
          value: "Fast first load",
          context: "The landing page no longer blocks on the first long OpenAI request."
        }
      ],
      uncertainties: [
        "No live brief has been generated yet for this installation.",
        "The first live run may still fail if the network or API response is blocked or malformed."
      ],
      watchlist: [
        "Click refresh to start the first live update",
        "If it still feels slow, keep OPENAI_MODEL on gpt-5-mini for testing"
      ],
      disclaimer:
        "This page summarizes reporting and official notices. It is not legal, travel, investment, or safety advice."
    },
    []
  );
}

function getErrorBrief(message: string): Brief {
  return createBaseBrief(
    "error",
    `Live refresh failed. ${message}`,
    {
      dateline: "Update unavailable",
      executiveSummary:
        "A fresh live update could not be generated right now, so the page falls back to the last usable state and makes the failure explicit.",
      topDevelopments: [
        {
          title: "The latest update failed",
          summary: "The backend could not complete the current OpenAI request.",
          confidence: "high",
          sourceDomains: ["local"]
        },
        {
          title: "The page still stays readable",
          summary:
            "Summary, risks, open questions, and sources remain visible so the failure mode is understandable.",
          confidence: "high",
          sourceDomains: ["local"]
        },
        {
          title: "You can retry later",
          summary:
            "The issue may be temporary, related to configuration, or caused by the upstream API call.",
          confidence: "medium",
          sourceDomains: ["local"]
        }
      ],
      riskScores: [
        {
          id: "security",
          score: 3,
          trend: "flat",
          rationale: "Fallback placeholder while live data is unavailable.",
          sourceDomains: ["local"]
        },
        {
          id: "travel",
          score: 3,
          trend: "flat",
          rationale: "Fallback placeholder while live data is unavailable.",
          sourceDomains: ["local"]
        },
        {
          id: "energy",
          score: 2,
          trend: "flat",
          rationale: "Fallback placeholder while live data is unavailable.",
          sourceDomains: ["local"]
        },
        {
          id: "markets",
          score: 2,
          trend: "flat",
          rationale: "Fallback placeholder while live data is unavailable.",
          sourceDomains: ["local"]
        },
        {
          id: "internet",
          score: 3,
          trend: "flat",
          rationale: "Fallback placeholder while live data is unavailable.",
          sourceDomains: ["local"]
        }
      ],
      keyMetrics: [
        {
          label: "Current mode",
          value: "Fallback view",
          context: "The page shows the problem instead of silently hiding it."
        },
        {
          label: "How to retry",
          value: "Manual refresh",
          context: "Use the refresh control to retry once configuration or connectivity is fixed."
        },
        {
          label: "Cache window",
          value: `${CACHE_TTL_MINUTES} min`,
          context: "A successful future run will restore the normal cached flow."
        }
      ],
      uncertainties: [
        "No live summary could be generated for the current request.",
        "The root cause may be missing configuration, temporary API failure, or response validation."
      ],
      watchlist: [
        "Check OPENAI_API_KEY and OPENAI_MODEL",
        "Try a manual refresh once the issue is resolved"
      ],
      disclaimer:
        "This page summarizes reporting and official notices. It is not legal, travel, investment, or safety advice."
    },
    []
  );
}

function createOpenAIRequestBody(generatedAt: string, background: boolean): JsonRecord {
  return {
    model: DEFAULT_MODEL,
    reasoning: { effort: "low" },
    tools: [
      {
        type: "web_search",
        filters: {
          allowed_domains: ALLOWED_DOMAINS
        }
      }
    ],
    tool_choice: "auto",
    include: ["web_search_call.action.sources"],
    input: `${createPrompt(generatedAt)}\n\n${createResearchQuestion()}`,
    text: {
      format: {
        type: "json_schema",
        name: "iran_brief",
        schema: JSON_SCHEMA,
        strict: true
      }
    },
    background,
    store: true
  };
}

function createRequestHeaders(): HeadersInit {
  return {
    "Content-Type": "application/json",
    Accept: "application/json",
    Authorization: `Bearer ${getOpenAIApiKey()}`
  };
}

/**
 * Applies the configured OpenAI timeout consistently across synchronous and
 * background refresh requests.
 */
async function fetchOpenAI(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), OPENAI_TIMEOUT_MS);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(`The OpenAI request timed out after ${OPENAI_TIMEOUT_MS} ms`);
    }

    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function parseOpenAIResponsePayload(response: Response): Promise<JsonRecord> {
  const raw = await response.text();

  try {
    return JSON.parse(raw) as JsonRecord;
  } catch {
    if (/^(resp|rs)_[a-zA-Z0-9]+/.test(raw.trim())) {
      return {
        id: raw.trim(),
        status: "queued"
      };
    }

    throw new Error(`Unexpected non-JSON response from OpenAI: ${raw.slice(0, 200)}`);
  }
}

/**
 * Converts the raw OpenAI response plus tool metadata into the single cached
 * brief format used by the page and API route.
 */
function parseBriefFromResponsePayload(payload: JsonRecord, generatedAt: string): Brief {
  const outputText =
    typeof payload.output_text === "string"
      ? payload.output_text
      : extractOutputText(payload);

  if (!outputText) {
    throw new Error("The OpenAI response did not contain structured output text");
  }

  let parsedOutput: unknown;

  try {
    parsedOutput = JSON.parse(outputText);
  } catch (error) {
    void writeOpenAIDebugPayload(payload);
    logWarn("openai", "Model output was not valid JSON; wrote debug payload.", {
      error: error instanceof Error ? error.message : "Unknown error"
    });
    throw new Error(
      error instanceof Error
        ? `Failed to parse model JSON output: ${error.message}`
        : "Failed to parse model JSON output"
    );
  }

  const core = parseBriefCore(parsedOutput);
  const rawSources: Array<{ title: string; url: string; domain: string }> = [];
  collectSources(payload, rawSources);
  const sources = uniqueSources(rawSources);
  const brief = createBaseBrief(
    "live",
    "Live brief generated from curated web search results and cached for the next visit.",
    core,
    sources
  );

  logInfo("brief", "Built live brief from OpenAI response.", {
    sourceCount: brief.sources.length,
    generatedAt
  });

  return {
    ...brief,
    generatedAt
  };
}

async function generateLiveBrief(): Promise<Brief> {
  const generatedAt = new Date().toISOString();
  const response = await fetchOpenAI("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: createRequestHeaders(),
    body: JSON.stringify(createOpenAIRequestBody(generatedAt, false)),
    cache: "no-store"
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`OpenAI request failed (${response.status}): ${body}`);
  }

  const payload = await parseOpenAIResponsePayload(response);
  return parseBriefFromResponsePayload(payload, generatedAt);
}

function normalizeRefreshStatus(value: unknown): RefreshState["status"] {
  if (
    value === "queued" ||
    value === "in_progress" ||
    value === "completed" ||
    value === "failed"
  ) {
    return value;
  }

  return "failed";
}

export async function startBackgroundRefresh(): Promise<RefreshState> {
  const existingState = await readRefreshState();

  if (
    existingState?.responseId &&
    (existingState.status === "queued" || existingState.status === "in_progress")
  ) {
    logInfo("refresh", "Reusing existing background refresh.", {
      responseId: existingState.responseId,
      status: existingState.status
    });
    return existingState;
  }

  const generatedAt = new Date().toISOString();
  const response = await fetchOpenAI("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: createRequestHeaders(),
    body: JSON.stringify(createOpenAIRequestBody(generatedAt, true)),
    cache: "no-store"
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`OpenAI background request failed (${response.status}): ${body}`);
  }

  const payload = await parseOpenAIResponsePayload(response);
  const state: RefreshState = {
    status: normalizeRefreshStatus(payload.status),
    responseId: typeof payload.id === "string" ? payload.id : undefined,
    startedAt: generatedAt,
    updatedAt: new Date().toISOString(),
    message: "Background refresh started."
  };

  await writeRefreshState(state);
  logInfo("refresh", "Started background refresh.", {
    responseId: state.responseId,
    model: DEFAULT_MODEL
  });
  return state;
}

/**
 * Returns the most recently persisted refresh state without polling OpenAI.
 */
export async function getRefreshState(): Promise<RefreshState> {
  const state = await readRefreshState();

  return (
    state || {
      status: "idle",
      updatedAt: new Date().toISOString()
    }
  );
}

/**
 * Polls a previously started background response and persists the finished
 * brief once OpenAI marks the job as completed.
 */
export async function pollBackgroundRefresh(): Promise<{
  refreshState: RefreshState;
  brief?: Brief;
}> {
  const state = await readRefreshState();

  if (!state?.responseId) {
    return {
      refreshState: {
        status: "idle",
        updatedAt: new Date().toISOString()
      }
    };
  }

  const responseUrl = new URL(`https://api.openai.com/v1/responses/${state.responseId}`);
  responseUrl.searchParams.append("include[]", "web_search_call.action.sources");

  const response = await fetchOpenAI(responseUrl.toString(), {
    method: "GET",
    headers: createRequestHeaders(),
    cache: "no-store"
  });

  if (!response.ok) {
    const body = await response.text();
    const failedState: RefreshState = {
      ...state,
      status: "failed",
      updatedAt: new Date().toISOString(),
      message: `Status check failed (${response.status}): ${body}`
    };
    await writeRefreshState(failedState);
    return { refreshState: failedState };
  }

  const payload = await parseOpenAIResponsePayload(response);
  const status = normalizeRefreshStatus(payload.status);

  if (status === "queued" || status === "in_progress") {
    const nextState: RefreshState = {
      ...state,
      status,
      updatedAt: new Date().toISOString(),
      message: "Background refresh is still running."
    };
    await writeRefreshState(nextState);
    logInfo("refresh", "Background refresh still running.", {
      responseId: state.responseId,
      status
    });
    return { refreshState: nextState };
  }

  if (status === "completed") {
    try {
      const brief = parseBriefFromResponsePayload(
        payload,
        typeof payload.created_at === "number"
          ? new Date(payload.created_at * 1000).toISOString()
          : state.startedAt || new Date().toISOString()
      );
      await writeCachedBrief(brief);

      const idleState: RefreshState = {
        status: "idle",
        updatedAt: new Date().toISOString(),
        message: "No refresh currently running."
      };
      await writeRefreshState(idleState);
      logInfo("refresh", "Background refresh completed.", {
        responseId: state.responseId,
        sourceCount: brief.sources.length
      });

      const completedState: RefreshState = {
        status: "completed",
        responseId: state.responseId,
        startedAt: state.startedAt,
        updatedAt: new Date().toISOString(),
        message: "Background refresh completed."
      };
      return { refreshState: completedState, brief };
    } catch (error) {
      const failedState: RefreshState = {
        ...state,
        status: "failed",
        updatedAt: new Date().toISOString(),
        message: error instanceof Error ? error.message : "Failed to parse completed response"
      };
      await writeRefreshState(failedState);
      logError("refresh", "Background refresh completed but parsing failed.", {
        responseId: state.responseId,
        error: failedState.message
      });
      return { refreshState: failedState };
    }
  }

  const failureMessage =
    isRecord(payload.error) && typeof payload.error.message === "string"
      ? payload.error.message
      : typeof payload.incomplete_details === "object" && payload.incomplete_details !== null
        ? "The background response did not complete successfully."
        : "Background refresh failed.";

  const failedState: RefreshState = {
    ...state,
    status: "failed",
    updatedAt: new Date().toISOString(),
    message: failureMessage
  };
  await writeRefreshState(failedState);
  logWarn("refresh", "Background refresh failed.", {
    responseId: state.responseId,
    message: failureMessage
  });
  return { refreshState: failedState };
}

/**
 * Entry point used by the page and API route. It prefers a cached brief and
 * falls back to demo, ready, live, or error states depending on configuration.
 */
export async function getBrief(options?: { forceRefresh?: boolean }): Promise<Brief> {
  const cached = await readCachedBrief();
  const normalizedCached = getValidatedCachedBrief(cached);
  const hasApiKey = Boolean(process.env.OPENAI_API_KEY);
  const canUseCached = Boolean(normalizedCached);

  if (!options?.forceRefresh && canUseCached) {
    if (normalizedCached && shouldAutoRefreshCachedBrief(normalizedCached, hasApiKey)) {
      scheduleBackgroundRefreshForStaleBrief(normalizedCached);
      logInfo("brief", "Serving stale cached brief while scheduling background refresh.", {
        generatedAt: normalizedCached.generatedAt,
        staleAfter: normalizedCached.staleAfter
      });
    } else {
      logInfo("brief", "Serving cached brief.", {
        generatedAt: normalizedCached?.generatedAt,
        mode: normalizedCached?.mode
      });
    }

    return normalizedCached as Brief;
  }

  if (!hasApiKey) {
    const demo = getDemoBrief();
    await writeCachedBrief(demo);
    logInfo("brief", "Serving demo brief because no API key is configured.");
    return demo;
  }

  if (!options?.forceRefresh && !normalizedCached) {
    const ready = getReadyToRefreshBrief();
    await writeCachedBrief(ready);
    logInfo("brief", "Serving ready-to-refresh brief before the first live run.");
    return ready;
  }

  try {
    const brief = await generateLiveBrief();
    await writeCachedBrief(brief);
    return brief;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";

    logError("brief", "Live brief refresh failed.", { error: message });

    if (normalizedCached) {
      const fallback = {
        ...normalizedCached,
        mode: "error" as const,
        statusNote: `Refresh failed, showing the last cached brief instead. ${message}`
      };
      await writeCachedBrief(fallback);
      logWarn("brief", "Returned cached brief after live refresh failure.", {
        generatedAt: normalizedCached.generatedAt
      });
      return fallback;
    }

    const errorBrief = getErrorBrief(message);
    await writeCachedBrief(errorBrief);
    logWarn("brief", "Returned error brief because no cached brief was available.");
    return errorBrief;
  }
}
