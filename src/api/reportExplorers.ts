import { api, apiFetchResponse, ApiError, parseErrorMessage } from "./client";
import type { ReportDatasetTypeValue } from "./types";
import type {
  ExplorerThresholds,
  ThresholdColorMode,
} from "@/pages/reports/explorer/thresholdUtils";

// ── Types (UI Domain) ─────────────────────────────────────────────────────────

export type ExplorerVisibility = "private" | "team";
export type ExplorerKind = "report" | "dashboard";
export type ExplorerExportFormat = "csv" | "xlsx" | "pdf";
export type ExplorerWidgetType =
  | "kpi"
  | "bar"
  | "line"
  | "area"
  | "pie"
  | "donut"
  | "gauge"
  | "barGauge"
  | "stackedBar"
  | "timeSeries"
  | "statusMatrix"
  | "table";
export type ExplorerAggregation = "count" | "countDistinct" | "sum" | "avg" | "min" | "max";
export type ExplorerTimeBucket = "hour" | "day" | "week" | "month";
export type ExplorerJoinType = "left" | "inner";
export type ExplorerDatePreset = "7d" | "30d" | "90d" | "custom";

export interface ExplorerDataSource {
  alias: string;
  datasetType: ReportDatasetTypeValue | string;
  joinToAlias?: string;
  joinSourceKey?: string;
  joinTargetKey?: string;
  joinType?: ExplorerJoinType;
  filters?: Record<string, unknown>;
}

export interface ExplorerFilter {
  field: string;
  operator: "eq" | "neq" | "contains" | "gt" | "gte" | "lt" | "lte" | "in";
  value: string | number | boolean | Array<string | number>;
}

export interface ExplorerQueryDefinition {
  dataSources: ExplorerDataSource[];
  filters: ExplorerFilter[];
  /** Escopo opcional pré-definido e salvo junto ao modelo (cliente/site). */
  clientId?: string | null;
  siteId?: string | null;
  dateWindow?: {
    preset: ExplorerDatePreset;
    from?: string;
    to?: string;
  };
  limit?: number; // sempre <= 100
  orderBy?: {
    field: string;
    direction: "asc" | "desc";
  };
}

export interface ExplorerWidgetSpec {
  id: string;
  title: string;
  type: ExplorerWidgetType;
  colSpan: 3 | 4 | 6 | 8 | 12;
  /** Dataset específico deste widget (opcional; essencial em painéis multi-domínio). */
  datasetType?: ReportDatasetTypeValue | string;
  metricField?: string;
  aggregation?: ExplorerAggregation;
  groupByField?: string;
  timeBucket?: ExplorerTimeBucket;
  seriesField?: string;
  tone?: "primary" | "accent" | "success" | "warning";
  unit?: string;
  /** Modo de cor Grafana Stat Panel: número colorido ou fundo preenchido. */
  colorMode?: ThresholdColorMode;
  /** Ranges de cor (thresholds) configuráveis estilo Grafana. */
  thresholds?: ExplorerThresholds;
  /** Exibir valores diretamente sobre barras/linhas/fatias (útil em TVs sem mouse). */
  showValues?: boolean;
  /** Exibir percentuais (%) nos gráficos (ex.: pizza/rosca/barras). */
  showPercentages?: boolean;
  limitGroups?: number;
  columns?: string[];
  crossFilterField?: string;
  /** Filtros individuais aplicados apenas a este widget (estilo Power BI). */
  filters?: Record<string, unknown>;
}

export interface ExplorerColumnMeta {
  key: string;
  label: string;
  type: "string" | "number" | "boolean" | "date" | "guid" | "unknown";
  sourceAlias?: string;
}

export interface ExplorerAggregationPoint {
  label: string;
  value: number | null;
  bucket?: string;
  series?: string;
  count?: number;
}

export interface ExplorerAggregationResult {
  widgetId: string;
  title?: string;
  type?: string;
  mode: "sql" | "sample";
  value?: number | null;
  formattedValue?: string;
  points?: ExplorerAggregationPoint[];
  warning?: string;
}

export interface ExplorerMeta {
  sampled: boolean;
  sampleLimit: number;
  returnedRows: number;
  truncated: boolean;
  aggregationMode: "sql" | "sample" | "mixed";
  dateWindowApplied?: {
    from?: string;
    to?: string;
    preset?: string;
    label?: string;
    wasDefaulted?: boolean;
  };
  executionMs: number;
  cacheHit: boolean;
  warnings: string[];
}

export interface ReportExploreRequest {
  queryDefinition: ExplorerQueryDefinition;
  widgets: ExplorerWidgetSpec[];
  crossFilters?: ExplorerFilter[];
  clientId?: string | null;
  siteId?: string | null;
}

export interface ReportExploreResponse {
  columns: ExplorerColumnMeta[];
  rows: Record<string, unknown>[];
  aggregations: Record<string, ExplorerAggregationResult>;
  widgets?: ExplorerWidgetSpec[];
  meta: ExplorerMeta;
}

export interface ReportExploreExportRequest {
  title: string;
  subtitle?: string | null;
  format: ExplorerExportFormat;
  queryDefinition: ExplorerQueryDefinition;
  widgets: ExplorerWidgetSpec[];
  crossFilters?: ExplorerFilter[];
  clientId?: string | null;
  siteId?: string | null;
}

export interface ReportExplorerDto {
  id: string;
  ownerUserId?: string;
  visibility: ExplorerVisibility;
  kind: ExplorerKind;
  name: string;
  description?: string | null;
  queryDefinition: ExplorerQueryDefinition;
  widgets: ExplorerWidgetSpec[];
  linkedTemplateId?: string | null;
  isTemplateOutdated?: boolean;
  isArchived?: boolean;
  createdAt?: string;
  updatedAt?: string;
  updatedByUserId?: string | null;
}

export interface CreateReportExplorerRequest {
  name: string;
  description?: string | null;
  visibility: ExplorerVisibility;
  kind?: ExplorerKind;
  queryDefinition: ExplorerQueryDefinition;
  widgets: ExplorerWidgetSpec[];
}

export interface UpdateReportExplorerRequest {
  name?: string;
  description?: string | null;
  visibility?: ExplorerVisibility;
  kind?: ExplorerKind;
  queryDefinition?: ExplorerQueryDefinition;
  widgets?: ExplorerWidgetSpec[];
  isArchived?: boolean;
}

export interface SaveExplorerAsTemplateRequest {
  templateName?: string;
  name?: string;
  description?: string | null;
  clientId?: string | null;
  format?: number;
  isActive?: boolean;
}

export interface SaveExplorerAsTemplateResponse {
  explorerId?: string;
  templateId: string;
  templateName?: string;
  name?: string;
  updatedExisting?: boolean;
}

export interface ReportExplorerAiStatusResponse {
  enabled: boolean;
  model?: string | null;
  budgetExceeded?: boolean;
  reason?: string | null;
}

export interface AiEntityFilterCandidate {
  id: string;
  label: string;
  subtitle?: string;
}

export interface AiUnresolvedFilter {
  intentKey: string;
  entityType: "client" | "site" | "agent" | "technician" | "department" | string;
  rawTerm: string;
  field: string;
  message?: string;
  candidates: AiEntityFilterCandidate[];
}

export interface AiConversationHistoryTurn {
  role: "user" | "assistant";
  summary: string;
  timestamp?: string;
}

export interface AiExplorerProposal {
  title?: string;
  explanation: string;
  queryDefinition: ExplorerQueryDefinition;
  widgets: ExplorerWidgetSpec[];
  unresolvedFilters?: AiUnresolvedFilter[];
  changeSummary?: string[];
  warnings?: string[];
  sourceSummary?: string[];
  groupBySummary?: string | null;
  appliedFilterLabels?: string[];
}

export interface ReportExplorerAiAssistRequest {
  prompt: string;
  clientId?: string | null;
  siteId?: string | null;
  currentQueryDefinition?: ExplorerQueryDefinition;
  currentWidgets?: ExplorerWidgetSpec[];
  activeDatasets?: Array<ReportDatasetTypeValue | string>;
  conversationHistory?: AiConversationHistoryTurn[];
  mode?: "auto" | "refine" | "replace";
  personaHint?: "qbr" | "cfo" | "support" | "sysadmin";
}

export interface ReportExplorerAiAssistResponse {
  success?: boolean;
  proposal: AiExplorerProposal;
  model?: string | null;
  tokensUsed?: number;
  latencyMs?: number;
  warnings?: string[];
  errorCode?: string | null;
  errorMessage?: string | null;
}

// ── Backend Wire DTOs (Discovery.Core/DTOs/ReportExplorerDtos.cs) ─────────────

export interface BackendReportExploreDataSource {
  alias: string;
  datasetType: ReportDatasetTypeValue | string;
  joinType?: string | null;
  joinKey?: string | null;
  joinOn?: Record<string, string> | null;
  filters?: Record<string, unknown> | null;
}

export interface BackendReportExploreWidgetSpec {
  id: string;
  type: string;
  title: string;
  datasetType?: ReportDatasetTypeValue | string | null;
  groupBy?: string | null;
  dateBucket?: string | null;
  metricField?: string | null;
  aggregation?: string | null;
  limit?: number | null;
  sortDesc?: boolean | null;
  colSpan?: number | null;
  rowSpan?: number | null;
  order?: number | null;
  options?: Record<string, unknown> | null;
}

export interface BackendReportExploreRequest {
  datasetType: ReportDatasetTypeValue | string;
  dataSources?: BackendReportExploreDataSource[] | null;
  filters?: Record<string, unknown> | null;
  clientId?: string | null;
  siteId?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
  limit?: number | null;
  sortBy?: string | null;
  sortDesc?: boolean | null;
  widgets?: BackendReportExploreWidgetSpec[] | null;
}

// ── Helpers & Mappers ─────────────────────────────────────────────────────────

export const EXPLORER_SAMPLE_LIMIT = 100;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function safeJsonParse<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "object") return value as T;
  if (typeof value === "string" && value.trim()) {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function clampSampleLimit(limit: number | undefined): number {
  return Math.min(Math.max(limit ?? EXPLORER_SAMPLE_LIMIT, 1), EXPLORER_SAMPLE_LIMIT);
}

function toBackendAggregation(agg?: ExplorerAggregation): string | undefined {
  if (!agg) return undefined;
  return agg === "countDistinct" ? "count_distinct" : agg;
}

function fromBackendAggregation(raw: unknown): ExplorerAggregation | undefined {
  if (typeof raw !== "string") return undefined;
  const normalized = raw.trim().toLowerCase();
  switch (normalized) {
    case "count":
      return "count";
    case "count_distinct":
    case "countdistinct":
      return "countDistinct";
    case "sum":
      return "sum";
    case "avg":
      return "avg";
    case "min":
      return "min";
    case "max":
      return "max";
    default:
      return undefined;
  }
}

function normalizeColSpan(raw: unknown, fallback: ExplorerWidgetSpec["colSpan"]): ExplorerWidgetSpec["colSpan"] {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (n === 3 || n === 4 || n === 6 || n === 8 || n === 12) return n;
  if (n === 5) return 4;
  if (n === 7) return 8;
  return fallback;
}

function normalizeWidgetType(raw: unknown): ExplorerWidgetType {
  if (typeof raw !== "string") return "kpi";
  const lower = raw.trim().toLowerCase();
  switch (lower) {
    case "kpi":
      return "kpi";
    case "bar":
    case "horizontalbar":
      return "bar";
    case "stackedbar":
      return "stackedBar";
    case "line":
      return "line";
    case "timeseries":
      return "timeSeries";
    case "area":
      return "area";
    case "pie":
      return "pie";
    case "donut":
    case "doughnut":
      return "donut";
    case "gauge":
      return "gauge";
    case "bargauge":
      return "barGauge";
    case "statusmatrix":
      return "statusMatrix";
    case "table":
      return "table";
    default:
      return "kpi";
  }
}

function parseOptionalNumber(raw: unknown): number {
  if (raw === null || raw === undefined || raw === "") return Number.NaN;
  return typeof raw === "number" ? raw : Number(raw);
}

function normalizeThresholds(raw: unknown): ExplorerThresholds | undefined {
  if (!isRecord(raw)) return undefined;
  const dir = raw.direction === "desc" ? "desc" : "asc";
  const warn = parseOptionalNumber(raw.warn);
  const critical = parseOptionalNumber(raw.critical);
  if (Number.isNaN(warn) && Number.isNaN(critical)) return undefined;
  return {
    direction: dir,
    warn: Number.isNaN(warn) ? critical : warn,
    critical: Number.isNaN(critical) ? warn : critical,
  };
}

function toBackendWidget(widget: ExplorerWidgetSpec, index: number): BackendReportExploreWidgetSpec {
  const options: Record<string, unknown> = {};
  if (widget.tone) options.tone = widget.tone;
  if (widget.unit) options.unit = widget.unit;
  if (widget.colorMode) options.colorMode = widget.colorMode;
  if (widget.thresholds) options.thresholds = widget.thresholds;
  if (widget.showValues !== undefined) options.showValues = widget.showValues;
  if (widget.showPercentages !== undefined) options.showPercentages = widget.showPercentages;
  if (widget.seriesField) options.seriesField = widget.seriesField;
  if (widget.crossFilterField) options.crossFilterField = widget.crossFilterField;
  if (widget.columns && widget.columns.length > 0) options.columns = widget.columns;

  return {
    id: widget.id,
    type: widget.type,
    title: widget.title,
    datasetType: widget.datasetType ?? null,
    groupBy: widget.groupByField ?? null,
    dateBucket: widget.timeBucket ?? null,
    metricField: widget.metricField ?? null,
    aggregation: toBackendAggregation(widget.aggregation) ?? null,
    limit: widget.limitGroups ?? null,
    colSpan: widget.colSpan,
    order: index,
    filters: widget.filters && Object.keys(widget.filters).length > 0 ? widget.filters : null,
    options: Object.keys(options).length > 0 ? options : null,
  } as BackendReportExploreWidgetSpec;
}

function fromBackendWidget(raw: Record<string, unknown>, index: number): ExplorerWidgetSpec {
  const type = normalizeWidgetType(raw.type);
  const options = isRecord(raw.options) ? raw.options : {};
  const fallbackSpan: ExplorerWidgetSpec["colSpan"] =
    type === "kpi" ? 4 : type === "table" ? 12 : 6;
  const groupByField =
    typeof raw.groupByField === "string"
      ? raw.groupByField
      : typeof raw.groupBy === "string"
        ? raw.groupBy
        : undefined;
  const timeBucketRaw = raw.timeBucket ?? raw.dateBucket;
  const timeBucket =
    timeBucketRaw === "hour" ||
    timeBucketRaw === "day" ||
    timeBucketRaw === "week" ||
    timeBucketRaw === "month"
      ? timeBucketRaw
      : undefined;
  const rawColorMode = options.colorMode ?? raw.colorMode;
  const colorMode: ThresholdColorMode | undefined =
    rawColorMode === "background" || rawColorMode === "value" ? rawColorMode : undefined;

  return {
    id: String(raw.id ?? `w-ai-${index}`),
    title: String(raw.title ?? `Widget ${index + 1}`),
    type,
    colSpan: normalizeColSpan(raw.colSpan, fallbackSpan),
    datasetType:
      raw.datasetType !== null && raw.datasetType !== undefined && raw.datasetType !== ""
        ? (raw.datasetType as ReportDatasetTypeValue | string)
        : undefined,
    metricField: typeof raw.metricField === "string" ? raw.metricField : undefined,
    aggregation: fromBackendAggregation(raw.aggregation),
    groupByField,
    timeBucket,
    seriesField: typeof options.seriesField === "string" ? options.seriesField : undefined,
    tone:
      options.tone === "primary" ||
      options.tone === "accent" ||
      options.tone === "success" ||
      options.tone === "warning"
        ? options.tone
        : raw.tone === "primary" ||
            raw.tone === "accent" ||
            raw.tone === "success" ||
            raw.tone === "warning"
          ? raw.tone
          : undefined,
    unit:
      typeof options.unit === "string"
        ? options.unit
        : typeof raw.unit === "string"
          ? raw.unit
          : undefined,
    colorMode,
    thresholds: normalizeThresholds(options.thresholds ?? raw.thresholds),
    showValues:
      typeof options.showValues === "boolean"
        ? options.showValues
        : typeof raw.showValues === "boolean"
          ? raw.showValues
          : undefined,
    showPercentages:
      typeof options.showPercentages === "boolean"
        ? options.showPercentages
        : typeof raw.showPercentages === "boolean"
          ? raw.showPercentages
          : undefined,
    limitGroups:
      typeof raw.limitGroups === "number"
        ? raw.limitGroups
        : typeof raw.limit === "number"
          ? raw.limit
          : undefined,
    columns: Array.isArray(raw.columns)
      ? raw.columns.map(String)
      : Array.isArray(options.columns)
        ? options.columns.map(String)
        : undefined,
    crossFilterField:
      typeof raw.crossFilterField === "string"
        ? raw.crossFilterField
        : typeof options.crossFilterField === "string"
          ? options.crossFilterField
          : groupByField,
    filters: isRecord(raw.filters) ? raw.filters : undefined,
  };
}

function computeDateWindowRange(dateWindow?: ExplorerQueryDefinition["dateWindow"]): {
  dateFrom?: string;
  dateTo?: string;
} {
  if (!dateWindow) return {};
  if (dateWindow.preset === "custom") {
    return {
      dateFrom: dateWindow.from || undefined,
      dateTo: dateWindow.to || undefined,
    };
  }
  const days = dateWindow.preset === "7d" ? 7 : dateWindow.preset === "90d" ? 90 : 30;
  const to = new Date();
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
  return {
    dateFrom: from.toISOString(),
    dateTo: to.toISOString(),
  };
}

function mergeFiltersToDictionary(
  baseFilters: ExplorerFilter[],
  crossFilters: ExplorerFilter[] = [],
): Record<string, unknown> {
  const dict: Record<string, unknown> = {};
  for (const f of [...baseFilters, ...crossFilters]) {
    if (!f.field) continue;
    dict[f.field] = f.value;
  }
  return dict;
}

function toBackendDataSource(ds: ExplorerDataSource): BackendReportExploreDataSource {
  const joinKey = ds.joinSourceKey || ds.joinTargetKey || null;
  const joinOn =
    ds.joinSourceKey && ds.joinTargetKey && ds.joinToAlias
      ? { [ds.joinTargetKey]: ds.joinSourceKey }
      : null;

  return {
    alias: ds.alias,
    datasetType: ds.datasetType,
    joinType: ds.joinType ?? null,
    joinKey,
    joinOn,
    filters: ds.filters ?? null,
  };
}

function fromBackendDataSource(raw: Record<string, unknown>, index: number): ExplorerDataSource {
  const joinOn = isRecord(raw.joinOn) ? raw.joinOn : null;
  const joinOnEntries = joinOn ? Object.entries(joinOn) : [];
  const joinKey = typeof raw.joinKey === "string" ? raw.joinKey : undefined;

  return {
    alias: String(raw.alias ?? `ds${index + 1}`),
    datasetType: (raw.datasetType as ReportDatasetTypeValue | string) ?? "agents",
    joinType: raw.joinType === "inner" ? "inner" : raw.joinType === "left" ? "left" : undefined,
    joinSourceKey:
      typeof raw.joinSourceKey === "string"
        ? raw.joinSourceKey
        : typeof joinOnEntries[0]?.[1] === "string"
          ? joinOnEntries[0][1]
          : joinKey,
    joinTargetKey:
      typeof raw.joinTargetKey === "string"
        ? raw.joinTargetKey
        : joinOnEntries[0]?.[0] ?? joinKey,
    joinToAlias: typeof raw.joinToAlias === "string" ? raw.joinToAlias : undefined,
    filters: isRecord(raw.filters) ? raw.filters : undefined,
  };
}

export function toBackendExploreRequest(req: ReportExploreRequest): BackendReportExploreRequest {
  const qd = req.queryDefinition;
  const primaryDs = qd.dataSources[0];
  const { dateFrom, dateTo } = computeDateWindowRange(qd.dateWindow);
  const filters = mergeFiltersToDictionary(qd.filters ?? [], req.crossFilters ?? []);

  // Remove chaves simbólicas redundantes (ex.: from: "now-30d", to: "now") quando dateFrom/dateTo ISO já existem
  if (dateFrom && typeof filters.from === "string" && filters.from.startsWith("now")) {
    delete filters.from;
  }
  if (dateTo && typeof filters.to === "string" && filters.to.startsWith("now")) {
    delete filters.to;
  }

  return {
    datasetType: primaryDs?.datasetType ?? 0,
    dataSources: qd.dataSources.length > 0 ? qd.dataSources.map(toBackendDataSource) : null,
    filters: Object.keys(filters).length > 0 ? filters : null,
    clientId: req.clientId ?? qd.clientId ?? null,
    siteId: req.siteId ?? qd.siteId ?? null,
    dateFrom: dateFrom ?? null,
    dateTo: dateTo ?? null,
    limit: clampSampleLimit(qd.limit),
    sortBy: qd.orderBy?.field ?? null,
    sortDesc: qd.orderBy ? qd.orderBy.direction === "desc" : null,
    widgets: req.widgets.map(toBackendWidget),
  };
}

function normalizeColumnType(raw: unknown): ExplorerColumnMeta["type"] {
  const lower = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (lower.includes("int") || lower.includes("double") || lower.includes("decimal") || lower === "number" || lower === "float") {
    return "number";
  }
  if (lower.includes("bool")) return "boolean";
  if (lower.includes("date") || lower.includes("time")) return "date";
  if (lower.includes("guid") || lower.includes("uuid")) return "guid";
  if (lower.includes("string") || lower.includes("text")) return "string";
  return "unknown";
}

function normalizeColumnMeta(raw: Record<string, unknown>): ExplorerColumnMeta {
  const key = String(raw.key ?? raw.field ?? "");
  return {
    key,
    label: String(raw.label ?? key),
    type: normalizeColumnType(raw.type ?? raw.dataType),
    sourceAlias: typeof raw.sourceAlias === "string" ? raw.sourceAlias : undefined,
  };
}

function normalizeAggregationResult(
  widgetId: string,
  raw: Record<string, unknown>,
): ExplorerAggregationResult {
  const rawMode = raw.mode ?? raw.aggregationMode;
  const mode: "sql" | "sample" = rawMode === "sample" ? "sample" : "sql";

  const rawValue = raw.value ?? raw.scalarValue;
  const value = typeof rawValue === "number" ? rawValue : null;

  const rawPoints = Array.isArray(raw.points)
    ? raw.points
    : Array.isArray(raw.buckets)
      ? raw.buckets
      : [];

  const points: ExplorerAggregationPoint[] = rawPoints
    .filter(isRecord)
    .map((p) => ({
      label: String(p.label ?? ""),
      value: typeof p.value === "number" ? p.value : null,
      bucket: typeof p.bucket === "string" ? p.bucket : undefined,
      series: typeof p.series === "string" ? p.series : undefined,
      count: typeof p.count === "number" ? p.count : undefined,
    }));

  const warnings = Array.isArray(raw.warnings)
    ? raw.warnings.map(String)
    : [];

  return {
    widgetId: String(raw.widgetId ?? widgetId),
    title: typeof raw.title === "string" && raw.title.trim() ? raw.title.trim() : undefined,
    type: typeof raw.type === "string" ? raw.type : undefined,
    mode,
    value,
    formattedValue: typeof raw.formattedValue === "string" ? raw.formattedValue : undefined,
    points,
    warning:
      typeof raw.warning === "string"
        ? raw.warning
        : warnings.length > 0
          ? warnings.join(" ")
          : undefined,
  };
}

function parseFilenameFromHeader(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }
  const plainMatch = /filename="?([^";]+)"?/i.exec(header);
  return plainMatch?.[1]?.trim() || fallback;
}

function normalizeExplorerDto(raw: Record<string, unknown>): ReportExplorerDto {
  const queryDefinition = safeJsonParse<ExplorerQueryDefinition>(
    raw.queryDefinition ?? raw.queryDefinitionJson,
    { dataSources: [], filters: [], limit: EXPLORER_SAMPLE_LIMIT },
  );
  const widgets = safeJsonParse<ExplorerWidgetSpec[]>(raw.widgets ?? raw.widgetsJson, []);

  return {
    id: String(raw.id ?? ""),
    ownerUserId: raw.ownerUserId ? String(raw.ownerUserId) : undefined,
    visibility: raw.visibility === "team" ? "team" : "private",
    kind: raw.kind === "dashboard" ? "dashboard" : "report",
    name: String(raw.name ?? "Consulta sem título"),
    description: raw.description ? String(raw.description) : null,
    queryDefinition: {
      dataSources: Array.isArray(queryDefinition.dataSources) ? queryDefinition.dataSources : [],
      filters: Array.isArray(queryDefinition.filters) ? queryDefinition.filters : [],
      clientId: queryDefinition.clientId ?? null,
      siteId: queryDefinition.siteId ?? null,
      dateWindow: queryDefinition.dateWindow,
      limit: clampSampleLimit(queryDefinition.limit),
      orderBy: queryDefinition.orderBy,
    },
    widgets: Array.isArray(widgets) ? widgets : [],
    linkedTemplateId: raw.linkedTemplateId ? String(raw.linkedTemplateId) : null,
    isTemplateOutdated: Boolean(raw.isTemplateOutdated),
    isArchived: Boolean(raw.isArchived),
    createdAt: raw.createdAt ? String(raw.createdAt) : undefined,
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : undefined,
    updatedByUserId: raw.updatedByUserId ? String(raw.updatedByUserId) : null,
  };
}

function entityTypeToFilterField(entityType: string): string {
  switch (entityType.toLowerCase()) {
    case "client":
      return "clientId";
    case "site":
      return "siteId";
    case "agent":
      return "agentId";
    case "technician":
      return "assignedToUserId";
    case "department":
      return "departmentId";
    default:
      return `${entityType}Id`;
  }
}

function parseDatePresetFromWindow(raw: unknown): ExplorerDatePreset {
  if (typeof raw !== "string") return "30d";
  const lower = raw.toLowerCase();
  if (lower.includes("7")) return "7d";
  if (lower.includes("90")) return "90d";
  return "30d";
}

// ── API Calls ─────────────────────────────────────────────────────────────────

export function normalizeExploreResponse(raw: Record<string, unknown>): ReportExploreResponse {
  const columns = Array.isArray(raw?.columns)
    ? raw.columns.filter(isRecord).map(normalizeColumnMeta)
    : [];
  const rows = Array.isArray(raw?.rows)
    ? (raw.rows as Record<string, unknown>[]).slice(0, EXPLORER_SAMPLE_LIMIT)
    : [];
  const aggregations: Record<string, ExplorerAggregationResult> = {};
  if (isRecord(raw?.aggregations)) {
    for (const [id, val] of Object.entries(raw.aggregations)) {
      if (isRecord(val)) {
        aggregations[id] = normalizeAggregationResult(id, val);
      }
    }
  }
  const metaRaw = isRecord(raw?.meta) ? raw.meta : {};

  let dateWindowApplied: ExplorerMeta["dateWindowApplied"];
  if (typeof metaRaw.dateWindowApplied === "string") {
    dateWindowApplied = { label: metaRaw.dateWindowApplied, preset: metaRaw.dateWindowApplied };
  } else if (isRecord(metaRaw.dateWindowApplied)) {
    dateWindowApplied = metaRaw.dateWindowApplied as ExplorerMeta["dateWindowApplied"];
  }

  const widgets = Array.isArray(raw?.widgets)
    ? raw.widgets.filter(isRecord).map((w, idx) => fromBackendWidget(w, idx))
    : undefined;

  return {
    columns,
    rows,
    aggregations,
    widgets,
    meta: {
      sampled: metaRaw.sampled !== false,
      sampleLimit: typeof metaRaw.sampleLimit === "number" ? metaRaw.sampleLimit : EXPLORER_SAMPLE_LIMIT,
      returnedRows: typeof metaRaw.returnedRows === "number" ? metaRaw.returnedRows : rows.length,
      truncated: Boolean(metaRaw.truncated),
      aggregationMode:
        metaRaw.aggregationMode === "sql" ||
        metaRaw.aggregationMode === "sample" ||
        metaRaw.aggregationMode === "mixed"
          ? metaRaw.aggregationMode
          : "sql",
      dateWindowApplied,
      executionMs: typeof metaRaw.executionMs === "number" ? metaRaw.executionMs : 0,
      cacheHit: Boolean(metaRaw.cacheHit),
      warnings: Array.isArray(metaRaw.warnings)
        ? metaRaw.warnings.map((w) => String(w))
        : [],
    },
  };
}

export async function explore(
  request: ReportExploreRequest,
  signal?: AbortSignal,
): Promise<ReportExploreResponse> {
  const payload = toBackendExploreRequest(request);
  const raw = await api.post<Record<string, unknown>>("/api/v1/reports/explore", payload, {
    signal,
    timeoutMs: 15_000,
  });

  return normalizeExploreResponse(raw);
}

export async function exportExplorer(
  request: ReportExploreExportRequest,
  signal?: AbortSignal,
): Promise<{ blob: Blob; filename: string; contentType: string }> {
  const payload = {
    format: request.format,
    title: request.title,
    subtitle: request.subtitle ?? null,
    query: toBackendExploreRequest({
      queryDefinition: request.queryDefinition,
      widgets: request.widgets,
      crossFilters: request.crossFilters,
      clientId: request.clientId,
      siteId: request.siteId,
    }),
  };

  const res = await apiFetchResponse("/api/v1/reports/explore/export", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
    timeoutMs: 60_000,
  });

  if (!res.ok) {
    const message = await parseErrorMessage(res);
    throw new ApiError(res.status, message);
  }

  const blob = await res.blob();
  const contentType = res.headers.get("content-type") ?? "application/octet-stream";
  const slug =
    request.title
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/gi, "-")
      .replace(/^-+|-+$/g, "") || "consulta-bi";
  const fallbackName = `${slug}.${request.format}`;
  const filename = parseFilenameFromHeader(res.headers.get("content-disposition"), fallbackName);

  return { blob, filename, contentType };
}

export async function listExplorers(params?: {
  visibility?: ExplorerVisibility;
  kind?: ExplorerKind;
  includeArchived?: boolean;
  search?: string;
}): Promise<ReportExplorerDto[]> {
  const qs = new URLSearchParams();
  if (params?.visibility) qs.set("visibility", params.visibility);
  if (params?.kind) qs.set("kind", params.kind);
  if (params?.includeArchived) qs.set("includeArchived", "true");
  if (params?.search?.trim()) qs.set("search", params.search.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const raw = await api.get<unknown>(`/api/v1/reports/explorers${suffix}`);
  const items = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw.items)
      ? raw.items
      : [];
  return items.filter(isRecord).map(normalizeExplorerDto);
}

export async function getExplorer(id: string): Promise<ReportExplorerDto> {
  const raw = await api.get<Record<string, unknown>>(`/api/v1/reports/explorers/${encodeURIComponent(id)}`);
  return normalizeExplorerDto(raw);
}

export async function createExplorer(
  request: CreateReportExplorerRequest,
): Promise<ReportExplorerDto> {
  const body = {
    name: request.name,
    description: request.description ?? null,
    visibility: request.visibility,
    kind: request.kind ?? "report",
    queryDefinitionJson: JSON.stringify(request.queryDefinition),
    widgetsJson: JSON.stringify(request.widgets),
  };
  const raw = await api.post<Record<string, unknown>>("/api/v1/reports/explorers", body);
  return normalizeExplorerDto(raw);
}

export async function updateExplorer(
  id: string,
  request: UpdateReportExplorerRequest,
): Promise<ReportExplorerDto> {
  const body: Record<string, unknown> = {};
  if (request.name !== undefined) body.name = request.name;
  if (request.description !== undefined) body.description = request.description;
  if (request.visibility !== undefined) body.visibility = request.visibility;
  if (request.kind !== undefined) body.kind = request.kind;
  if (request.queryDefinition !== undefined) {
    body.queryDefinitionJson = JSON.stringify(request.queryDefinition);
  }
  if (request.widgets !== undefined) {
    body.widgetsJson = JSON.stringify(request.widgets);
  }
  if (request.isArchived !== undefined) {
    body.isArchived = request.isArchived;
  }
  const raw = await api.put<Record<string, unknown>>(
    `/api/v1/reports/explorers/${encodeURIComponent(id)}`,
    body,
  );
  return normalizeExplorerDto(raw);
}

export async function deleteExplorer(id: string): Promise<void> {
  await api.del(`/api/v1/reports/explorers/${encodeURIComponent(id)}`);
}

export async function saveExplorerAsTemplate(
  id: string,
  request?: SaveExplorerAsTemplateRequest,
): Promise<SaveExplorerAsTemplateResponse> {
  const body = {
    templateName: request?.templateName ?? request?.name ?? undefined,
    description: request?.description ?? null,
    clientId: request?.clientId ?? null,
    format: request?.format ?? 4, // ReportFormat.PdfV2
    isActive: request?.isActive ?? true,
  };
  const raw = await api.post<Record<string, unknown>>(
    `/api/v1/reports/explorers/${encodeURIComponent(id)}/save-as-template`,
    body,
  );
  const templateName = raw.templateName
    ? String(raw.templateName)
    : raw.name
      ? String(raw.name)
      : undefined;
  return {
    explorerId: raw.explorerId ? String(raw.explorerId) : undefined,
    templateId: String(raw.templateId ?? raw.id ?? ""),
    templateName,
    name: templateName,
    updatedExisting: Boolean(raw.updatedExisting),
  };
}

export async function getExplorerAiStatus(signal?: AbortSignal): Promise<ReportExplorerAiStatusResponse> {
  try {
    const raw = await api.get<Record<string, unknown>>("/api/v1/reports/explorer/ai-status", {
      signal,
      timeoutMs: 8_000,
    });
    return {
      enabled: Boolean(raw?.enabled),
      model: raw?.model ? String(raw.model) : null,
      budgetExceeded: Boolean(raw?.budgetExceeded),
      reason: raw?.reason ? String(raw.reason) : null,
    };
  } catch {
    // Fail-closed: quando não é possível confirmar disponibilidade, ocultamos a UI de IA.
    return { enabled: false };
  }
}

export async function assistExplorerAi(
  request: ReportExplorerAiAssistRequest,
  signal?: AbortSignal,
): Promise<ReportExplorerAiAssistResponse> {
  const currentQuery = request.currentQueryDefinition
    ? toBackendExploreRequest({
        queryDefinition: request.currentQueryDefinition,
        widgets: request.currentWidgets ?? [],
        clientId: request.clientId,
        siteId: request.siteId,
      })
    : null;

  const backendBody = {
    prompt: request.prompt,
    clientId: request.clientId ?? request.currentQueryDefinition?.clientId ?? null,
    siteId: request.siteId ?? request.currentQueryDefinition?.siteId ?? null,
    activeDatasets:
      request.activeDatasets ??
      request.currentQueryDefinition?.dataSources.map((ds) => ds.datasetType) ??
      null,
    currentWidgets: request.currentWidgets?.map(toBackendWidget) ?? null,
    currentQuery,
    conversationHistory: request.conversationHistory?.slice(-6) ?? null,
    mode: request.mode ?? "auto",
  };

  const raw = await api.post<Record<string, unknown>>(
    "/api/v1/reports/explorer/ai-assist",
    backendBody,
    { signal, timeoutMs: 45_000 },
  );

  if (raw?.success === false) {
    const code = raw.errorCode ? String(raw.errorCode) : "ai_assist_failed";
    const message = raw.errorMessage
      ? String(raw.errorMessage)
      : "Não foi possível gerar uma proposta no momento.";
    throw new ApiError(code === "ai_budget_exceeded" ? 429 : 400, `${code}: ${message}`);
  }

  const proposalRaw = isRecord(raw?.proposal) ? raw.proposal : raw;

  // Backend envia primaryDatasetType + dataSources + filters + widgets + dateWindow
  let queryDefinition: ExplorerQueryDefinition;
  if (isRecord(proposalRaw.queryDefinition)) {
    const parsedQd = proposalRaw.queryDefinition as unknown as ExplorerQueryDefinition;
    queryDefinition = {
      dataSources: Array.isArray(parsedQd.dataSources) ? parsedQd.dataSources : [],
      filters: Array.isArray(parsedQd.filters) ? parsedQd.filters : [],
      dateWindow: parsedQd.dateWindow,
      limit: clampSampleLimit(parsedQd.limit),
      orderBy: parsedQd.orderBy,
    };
  } else {
    const rawDataSources = Array.isArray(proposalRaw.dataSources)
      ? proposalRaw.dataSources.filter(isRecord).map(fromBackendDataSource)
      : [];
    const dataSources =
      rawDataSources.length > 0
        ? rawDataSources
        : proposalRaw.primaryDatasetType !== undefined
          ? [{ alias: "base", datasetType: proposalRaw.primaryDatasetType as ReportDatasetTypeValue | string }]
          : [];

    const rawFilters = isRecord(proposalRaw.filters) ? proposalRaw.filters : {};
    const filters: ExplorerFilter[] = Object.entries(rawFilters)
      .filter(([, v]) => v !== null && v !== undefined && v !== "")
      .map(([field, value]) => ({
        field,
        operator: "eq" as const,
        value: value as string | number | boolean | Array<string | number>,
      }));

    queryDefinition = {
      dataSources,
      filters,
      dateWindow: { preset: parseDatePresetFromWindow(proposalRaw.dateWindow) },
      limit: EXPLORER_SAMPLE_LIMIT,
    };
  }

  const widgets = Array.isArray(proposalRaw.widgets)
    ? proposalRaw.widgets.filter(isRecord).map(fromBackendWidget)
    : [];

  // Unresolved filters podem vir na raiz (backend real) ou dentro de proposal (mocks antigos).
  const rawUnresolved = Array.isArray(raw?.unresolvedFilters)
    ? raw.unresolvedFilters
    : Array.isArray(proposalRaw.unresolvedFilters)
      ? proposalRaw.unresolvedFilters
      : [];

  const unresolvedFilters: AiUnresolvedFilter[] = rawUnresolved
    .filter(isRecord)
    .map((uf, idx) => {
      const entityType = String(uf.entityType ?? "entity");
      const rawCandidates = Array.isArray(uf.candidates) ? uf.candidates : [];
      return {
        intentKey: String(uf.intentKey ?? uf.intent ?? `${entityType}-${idx}`),
        entityType,
        rawTerm: String(uf.rawTerm ?? uf.query ?? ""),
        field: typeof uf.field === "string" ? uf.field : entityTypeToFilterField(entityType),
        message: typeof uf.message === "string" ? uf.message : undefined,
        candidates: rawCandidates.filter(isRecord).map((c) => ({
          id: String(c.id ?? ""),
          label: String(c.label ?? c.name ?? ""),
          subtitle: typeof c.subtitle === "string" ? c.subtitle : undefined,
        })),
      };
    });

  const filterLabels = queryDefinition.filters.map((f) => `${f.field} = ${String(f.value)}`);

  return {
    success: raw?.success !== false,
    proposal: {
      title: proposalRaw.title ? String(proposalRaw.title) : undefined,
      explanation: String(
        proposalRaw.explanation ?? raw?.explanation ?? "Proposta gerada pelo Assistente de IA.",
      ),
      queryDefinition,
      widgets,
      unresolvedFilters,
      changeSummary: Array.isArray(proposalRaw.changeSummary)
        ? proposalRaw.changeSummary.map(String)
        : undefined,
      warnings: Array.isArray(proposalRaw.warnings)
        ? proposalRaw.warnings.map(String)
        : Array.isArray(raw?.warnings)
          ? raw.warnings.map(String)
          : [],
      sourceSummary: queryDefinition.dataSources.map((ds) => String(ds.datasetType)),
      groupBySummary:
        typeof proposalRaw.suggestedGroupBy === "string"
          ? proposalRaw.suggestedGroupBy
          : typeof proposalRaw.groupBySummary === "string"
            ? proposalRaw.groupBySummary
            : null,
      appliedFilterLabels: filterLabels.length > 0 ? filterLabels : undefined,
    },
    model: raw?.model ? String(raw.model) : null,
    tokensUsed: typeof raw?.tokensUsed === "number" ? raw.tokensUsed : undefined,
    latencyMs: typeof raw?.latencyMs === "number" ? raw.latencyMs : undefined,
    warnings: Array.isArray(raw?.warnings) ? raw.warnings.map(String) : undefined,
    errorCode: raw?.errorCode ? String(raw.errorCode) : null,
    errorMessage: raw?.errorMessage ? String(raw.errorMessage) : null,
  };
}

export function isAiBudgetOrRateLimitError(error: unknown): boolean {
  if (error instanceof ApiError) {
    if (error.status === 429) return true;
    const msg = error.message.toLowerCase();
    return (
      msg.includes("ai_budget_exceeded") ||
      msg.includes("budget") ||
      msg.includes("orçamento") ||
      msg.includes("limite") ||
      msg.includes("quota") ||
      msg.includes("rate limit")
    );
  }
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    return (
      msg.includes("ai_budget_exceeded") ||
      msg.includes("429") ||
      msg.includes("budget") ||
      msg.includes("quota")
    );
  }
  return false;
}
