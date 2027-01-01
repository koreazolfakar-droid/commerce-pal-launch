export type DashboardAiEntity = "product" | "category" | "brand" | "collection" | "seo_page";

export type DashboardAiAction = "research_fill" | "seo" | "validate";

export type DashboardAiRisk = "low" | "medium" | "high";
export type DashboardAiDecision = "allow" | "review" | "block";
export type DashboardAiEntityMatchStatus = "exact" | "partial" | "uncertain";

export type DashboardAiFieldDefinition = {
  key: string;
  label: string;
  /** The label the Arabic dashboard shows; the service never needs it. */
  labelAr?: string;
  /** The category section this field belongs to, for precise mapping. */
  section?: string;
  sectionAr?: string;
  /** Expected specification unit, never a freeform field key. */
  unit?: string;
  description?: string;
  review?: boolean;
  maxLength?: number;
};

export type DashboardAiRequest = {
  entity: DashboardAiEntity;
  action: DashboardAiAction;
  query: string;
  sourceText?: string;
  /** Explicit HTTPS public product/specification pages to read with URL Context. */
  referenceUrls?: string[];
  language?: "en" | "ar";
  fillMode?: "empty" | "all";
  currentData: Record<string, string>;
  fields: DashboardAiFieldDefinition[];
  context?: Record<string, unknown>;
};

export type DashboardAiSuggestion = {
  field: string;
  value: string;
  confidence: number;
  verified: boolean;
  reason: string;
  risk: DashboardAiRisk;
  decision: DashboardAiDecision;
  checks: string[];
  sourceUrls: string[];
  inputQuote?: string;
};

export type DashboardAiSource = {
  title: string;
  url: string;
  quality: number;
  official: boolean;
};

export type DashboardAiEntityMatch = {
  status: DashboardAiEntityMatchStatus;
  canonicalName: string;
  reason: string;
};

export type DashboardAiResponse = {
  entity: DashboardAiEntity;
  action: DashboardAiAction;
  model: string;
  grounded: boolean;
  entityMatch: DashboardAiEntityMatch;
  summary: string;
  suggestions: DashboardAiSuggestion[];
  warnings: string[];
  sources: DashboardAiSource[];
  missingFields?: { field: string; reason: string }[];
};
