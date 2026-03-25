export type SourceGroupKey =
  | "international"
  | "iranian_official"
  | "independent"
  | "institutions";

export type RiskId =
  | "security"
  | "travel"
  | "energy"
  | "markets"
  | "internet";

export type BriefMode = "live" | "demo" | "error";
export type Confidence = "high" | "medium" | "low";
export type Trend = "up" | "flat" | "down";

export type TopDevelopment = {
  title: string;
  summary: string;
  confidence: Confidence;
  sourceDomains: string[];
};

export type RiskScore = {
  id: RiskId;
  score: number;
  trend: Trend;
  rationale: string;
  sourceDomains: string[];
};

export type KeyMetric = {
  label: string;
  value: string;
  context: string;
};

export type BriefSource = {
  title: string;
  url: string;
  domain: string;
  group: SourceGroupKey | "other";
};

export type BriefCore = {
  dateline: string;
  executiveSummary: string;
  topDevelopments: TopDevelopment[];
  riskScores: RiskScore[];
  keyMetrics: KeyMetric[];
  uncertainties: string[];
  watchlist: string[];
  disclaimer: string;
};

export type Brief = BriefCore & {
  mode: BriefMode;
  statusNote: string;
  generatedAt: string;
  staleAfter: string;
  sources: BriefSource[];
};

export type RefreshStatus =
  | "idle"
  | "queued"
  | "in_progress"
  | "completed"
  | "failed";

export type RefreshState = {
  status: RefreshStatus;
  responseId?: string;
  startedAt?: string;
  updatedAt?: string;
  message?: string;
};
