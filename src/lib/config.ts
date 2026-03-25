import type { RiskId, SourceGroupKey } from "@/lib/types";

export const DEFAULT_MODEL = process.env.OPENAI_MODEL || "gpt-5-mini";
export const CACHE_TTL_MINUTES = Number(process.env.CACHE_TTL_MINUTES || "60");
export const OPENAI_TIMEOUT_MS = Number(process.env.OPENAI_TIMEOUT_MS || "45000");

export const SOURCE_GROUPS: Record<
  SourceGroupKey,
  { label: string; domains: string[]; description: string }
> = {
  international: {
    label: "International Reporting",
    description: "Widely used reporting outlets used as the main cross-checking layer.",
    domains: ["reuters.com", "apnews.com", "bbc.com", "npr.org", "aljazeera.com"]
  },
  iranian_official: {
    label: "Iranian Official Outlets",
    description: "Official or state-aligned Iranian outlets used to compare claims and framing.",
    domains: ["irna.ir", "tasnimnews.com", "mehrnews.com", "en.mehrnews.com", "presstv.ir"]
  },
  independent: {
    label: "Independent / Exile Reporting",
    description: "Independent or exile reporting that can surface claims absent in official channels.",
    domains: ["iranintl.com"]
  },
  institutions: {
    label: "Authorities / Institutions",
    description: "Official institutions for nuclear, travel, sanctions, or aviation context.",
    domains: ["iaea.org", "travel.state.gov", "gov.uk", "eda.admin.ch", "auswaertiges-amt.de"]
  }
};

export const ALLOWED_DOMAINS = Object.values(SOURCE_GROUPS).flatMap(
  (group) => group.domains
);

export const RISK_LABELS: Record<RiskId, string> = {
  security: "Security",
  travel: "Travel",
  energy: "Energy / Shipping",
  markets: "Markets",
  internet: "Information Space"
};
