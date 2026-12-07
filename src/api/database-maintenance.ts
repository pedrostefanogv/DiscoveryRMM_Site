import { api } from "./client";

const BASE = "/api/v1/admin/database-maintenance";

export interface DatabaseTableStat {
  table: string;
  totalBytes: number;
  liveTuples: number;
  deadTuples: number;
  deadPercent: number;
  lastVacuumUtc: string | null;
  lastAutovacuumUtc: string | null;
  lastAnalyzeUtc: string | null;
  xidAge: number;
}

export type DatabaseHealthSeverity = "critical" | "warning" | "info";

export interface DatabaseHealthIssue {
  key: string;
  title: string;
  severity: DatabaseHealthSeverity;
  count: number;
  samples: string[];
}

export interface DatabaseHealthReport {
  generatedAtUtc: string;
  databaseSizeBytes: number;
  totalTableSizeBytes: number;
  tables: DatabaseTableStat[];
  issues: DatabaseHealthIssue[];
  cacheHitRatioPercent: number | null;
  activeConnections: number;
  idleInTransactionConnections: number;
  maxConnections: number;
  autovacuumEnabled: boolean | null;
  activeVacuumWorkers: number;
  blockedQueriesCount: number;
}

export interface DatabaseMaintenanceOperation {
  phase: string;
  target: string;
  ok: boolean;
  durationMs: number;
  error: string | null;
}

export interface DatabaseMaintenanceRun {
  id: string;
  startedAtUtc: string;
  finishedAtUtc: string;
  succeeded: boolean;
  tableCount: number;
  successCount: number;
  errorCount: number;
  databaseSizeBytes: number;
  reclaimedBytes: number;
  errorMessage: string | null;
}

export interface DatabaseMaintenanceRunDetail extends DatabaseMaintenanceRun {
  operations: DatabaseMaintenanceOperation[];
}

export type VacuumFullScope = "bloated" | "all" | "none";
export type ReindexScope = "invalid" | "all" | "none";

export interface DatabaseMaintenanceConfig {
  enabled: boolean;
  schedule: string;
  vacuumFull: boolean;
  vacuumFullScope: VacuumFullScope;
  vacuumFullBloatPercent: number;
  reindex: boolean;
  reindexScope: ReindexScope;
  reindexConcurrently: boolean;
  analyze: boolean;
  analyzeStaleAfterDays: number;
  vacuumAnalyze: boolean;
  vacuumFreeze: boolean;
  freezeMinXidAge: number;
  lockTimeoutSeconds: number;
  maintenanceWorkMemMb: number;
  maxTablesPerRun: number;
  createMissingForeignKeyIndexes: boolean;
  foreignKeyIndexPrefix: string;
}

export interface DatabaseRetentionConfig {
  logRetentionDays: number;
  notificationRetentionDays: number;
  pushSubscriptionRetentionDays: number;
  agentCommandRetentionDays: number;
  sessionRetentionDays: number;
  tokenExpiredGraceDays: number;
  syncPingRetentionDays: number;
  telemetryRetentionDays: number;
  automationReportRetentionDays: number;
  agentLabelChangeLogRetentionDays: number;
  sensorRawSampleRetentionDays: number;
  sensorRollupRetentionDays: number;
  sensorEventRetentionDays: number;
  aiChatExpiryDays: number;
  aiChatGraceDays: number;
  maintenanceRunRetentionDays: number;
}

export interface DatabaseMaintenanceSettingsPayload {
  maintenance: DatabaseMaintenanceConfig;
  retention: DatabaseRetentionConfig;
}

export interface UpdateDatabaseMaintenanceSettingsPayload {
  maintenance?: Partial<DatabaseMaintenanceConfig>;
  retention?: Partial<DatabaseRetentionConfig>;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string {
  return value === null || value === undefined ? "" : String(value);
}

function asNullableString(value: unknown): string | null {
  const text = asString(value).trim();
  return text.length > 0 ? text : null;
}

function asNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function asBoolean(value: unknown, fallback = false): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true") return true;
    if (normalized === "false") return false;
  }
  return fallback;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => asString(item)).filter(Boolean) : [];
}

function normalizeSeverity(value: unknown): DatabaseHealthSeverity {
  const normalized = asString(value).trim().toLowerCase();
  if (normalized === "critical" || normalized === "warning") return normalized;
  return "info";
}

function normalizeTableStat(raw: unknown): DatabaseTableStat {
  const record = asRecord(raw);
  return {
    table: asString(record.table ?? record.Table),
    totalBytes: asNumber(record.totalBytes ?? record.TotalBytes),
    liveTuples: asNumber(record.liveTuples ?? record.LiveTuples),
    deadTuples: asNumber(record.deadTuples ?? record.DeadTuples),
    deadPercent: asNumber(record.deadPercent ?? record.DeadPercent),
    lastVacuumUtc: asNullableString(record.lastVacuumUtc ?? record.LastVacuumUtc),
    lastAutovacuumUtc: asNullableString(record.lastAutovacuumUtc ?? record.LastAutovacuumUtc),
    lastAnalyzeUtc: asNullableString(record.lastAnalyzeUtc ?? record.LastAnalyzeUtc),
    xidAge: asNumber(record.xidAge ?? record.XidAge),
  };
}

function normalizeIssue(raw: unknown): DatabaseHealthIssue {
  const record = asRecord(raw);
  return {
    key: asString(record.key ?? record.Key),
    title: asString(record.title ?? record.Title),
    severity: normalizeSeverity(record.severity ?? record.Severity),
    count: asNumber(record.count ?? record.Count),
    samples: asStringArray(record.samples ?? record.Samples),
  };
}

function asNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function asNullableBoolean(value: unknown): boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true") return true;
    if (normalized === "false") return false;
  }
  return null;
}

function normalizeHealth(raw: unknown): DatabaseHealthReport {
  const record = asRecord(raw);
  const tablesRaw = record.tables ?? record.Tables;
  const issuesRaw = record.issues ?? record.Issues;
  return {
    generatedAtUtc: asString(record.generatedAtUtc ?? record.GeneratedAtUtc),
    databaseSizeBytes: asNumber(record.databaseSizeBytes ?? record.DatabaseSizeBytes),
    totalTableSizeBytes: asNumber(record.totalTableSizeBytes ?? record.TotalTableSizeBytes),
    tables: Array.isArray(tablesRaw) ? tablesRaw.map(normalizeTableStat) : [],
    issues: Array.isArray(issuesRaw) ? issuesRaw.map(normalizeIssue) : [],
    cacheHitRatioPercent: asNullableNumber(record.cacheHitRatioPercent ?? record.CacheHitRatioPercent),
    activeConnections: asNumber(record.activeConnections ?? record.ActiveConnections),
    idleInTransactionConnections: asNumber(record.idleInTransactionConnections ?? record.IdleInTransactionConnections),
    maxConnections: asNumber(record.maxConnections ?? record.MaxConnections),
    autovacuumEnabled: asNullableBoolean(record.autovacuumEnabled ?? record.AutovacuumEnabled),
    activeVacuumWorkers: asNumber(record.activeVacuumWorkers ?? record.ActiveVacuumWorkers),
    blockedQueriesCount: asNumber(record.blockedQueriesCount ?? record.BlockedQueriesCount),
  };
}

function normalizeOperation(raw: unknown): DatabaseMaintenanceOperation {
  const record = asRecord(raw);
  return {
    phase: asString(record.phase ?? record.Phase),
    target: asString(record.target ?? record.Target),
    ok: asBoolean(record.ok ?? record.Ok),
    durationMs: asNumber(record.durationMs ?? record.DurationMs),
    error: asNullableString(record.error ?? record.Error),
  };
}

function normalizeRun(raw: unknown): DatabaseMaintenanceRun {
  const record = asRecord(raw);
  return {
    id: asString(record.id ?? record.Id),
    startedAtUtc: asString(record.startedAtUtc ?? record.StartedAtUtc),
    finishedAtUtc: asString(record.finishedAtUtc ?? record.FinishedAtUtc),
    succeeded: asBoolean(record.succeeded ?? record.Succeeded),
    tableCount: asNumber(record.tableCount ?? record.TableCount),
    successCount: asNumber(record.successCount ?? record.SuccessCount),
    errorCount: asNumber(record.errorCount ?? record.ErrorCount),
    databaseSizeBytes: asNumber(record.databaseSizeBytes ?? record.DatabaseSizeBytes),
    reclaimedBytes: asNumber(record.reclaimedBytes ?? record.ReclaimedBytes),
    errorMessage: asNullableString(record.errorMessage ?? record.ErrorMessage),
  };
}

function normalizeRunDetail(raw: unknown): DatabaseMaintenanceRunDetail {
  const record = asRecord(raw);
  const opsRaw = record.operations ?? record.Operations;
  return {
    ...normalizeRun(raw),
    operations: Array.isArray(opsRaw) ? opsRaw.map(normalizeOperation) : [],
  };
}

function normalizeVacuumScope(value: unknown): VacuumFullScope {
  const s = asString(value).trim().toLowerCase();
  if (s === "all" || s === "none") return s;
  return "bloated";
}

function normalizeReindexScope(value: unknown): ReindexScope {
  const s = asString(value).trim().toLowerCase();
  if (s === "all" || s === "none") return s;
  return "invalid";
}

function normalizeSettingsPayload(raw: unknown): DatabaseMaintenanceSettingsPayload {
  const root = asRecord(raw);
  const m = asRecord(root.maintenance ?? root.Maintenance);
  const r = asRecord(root.retention ?? root.Retention);
  return {
    maintenance: {
      enabled: asBoolean(m.enabled ?? m.Enabled, true),
      schedule: asString(m.schedule ?? m.Schedule) || "0 0 3 ? * SUN",
      vacuumFull: asBoolean(m.vacuumFull ?? m.VacuumFull, false),
      vacuumFullScope: normalizeVacuumScope(m.vacuumFullScope ?? m.VacuumFullScope),
      vacuumFullBloatPercent: asNumber(m.vacuumFullBloatPercent ?? m.VacuumFullBloatPercent, 20),
      reindex: asBoolean(m.reindex ?? m.Reindex, true),
      reindexScope: normalizeReindexScope(m.reindexScope ?? m.ReindexScope),
      reindexConcurrently: asBoolean(m.reindexConcurrently ?? m.ReindexConcurrently, true),
      analyze: asBoolean(m.analyze ?? m.Analyze, true),
      analyzeStaleAfterDays: asNumber(m.analyzeStaleAfterDays ?? m.AnalyzeStaleAfterDays, 3),
      vacuumAnalyze: asBoolean(m.vacuumAnalyze ?? m.VacuumAnalyze, true),
      vacuumFreeze: asBoolean(m.vacuumFreeze ?? m.VacuumFreeze, true),
      freezeMinXidAge: asNumber(m.freezeMinXidAge ?? m.FreezeMinXidAge, 100_000_000),
      lockTimeoutSeconds: asNumber(m.lockTimeoutSeconds ?? m.LockTimeoutSeconds, 5),
      maintenanceWorkMemMb: asNumber(m.maintenanceWorkMemMb ?? m.MaintenanceWorkMemMb, 256),
      maxTablesPerRun: asNumber(m.maxTablesPerRun ?? m.MaxTablesPerRun, 0),
      createMissingForeignKeyIndexes: asBoolean(
        m.createMissingForeignKeyIndexes ?? m.CreateMissingForeignKeyIndexes,
        true,
      ),
      foreignKeyIndexPrefix: asString(m.foreignKeyIndexPrefix ?? m.ForeignKeyIndexPrefix) || "ix",
    },
    retention: {
      logRetentionDays: asNumber(r.logRetentionDays ?? r.LogRetentionDays, 90),
      notificationRetentionDays: asNumber(r.notificationRetentionDays ?? r.NotificationRetentionDays, 60),
      pushSubscriptionRetentionDays: asNumber(r.pushSubscriptionRetentionDays ?? r.PushSubscriptionRetentionDays, 120),
      agentCommandRetentionDays: asNumber(r.agentCommandRetentionDays ?? r.AgentCommandRetentionDays, 30),
      sessionRetentionDays: asNumber(r.sessionRetentionDays ?? r.SessionRetentionDays, 30),
      tokenExpiredGraceDays: asNumber(r.tokenExpiredGraceDays ?? r.TokenExpiredGraceDays, 7),
      syncPingRetentionDays: asNumber(r.syncPingRetentionDays ?? r.SyncPingRetentionDays, 7),
      telemetryRetentionDays: asNumber(r.telemetryRetentionDays ?? r.TelemetryRetentionDays, 30),
      automationReportRetentionDays: asNumber(r.automationReportRetentionDays ?? r.AutomationReportRetentionDays, 30),
      agentLabelChangeLogRetentionDays: asNumber(r.agentLabelChangeLogRetentionDays ?? r.AgentLabelChangeLogRetentionDays, 90),
      sensorRawSampleRetentionDays: asNumber(r.sensorRawSampleRetentionDays ?? r.SensorRawSampleRetentionDays, 7),
      sensorRollupRetentionDays: asNumber(r.sensorRollupRetentionDays ?? r.SensorRollupRetentionDays, 400),
      sensorEventRetentionDays: asNumber(r.sensorEventRetentionDays ?? r.SensorEventRetentionDays, 90),
      aiChatExpiryDays: asNumber(r.aiChatExpiryDays ?? r.AiChatExpiryDays, 180),
      aiChatGraceDays: asNumber(r.aiChatGraceDays ?? r.AiChatGraceDays, 30),
      maintenanceRunRetentionDays: asNumber(r.maintenanceRunRetentionDays ?? r.MaintenanceRunRetentionDays, 180),
    },
  };
}

export const databaseMaintenanceApi = {
  async health(): Promise<DatabaseHealthReport> {
    const raw = await api.get<unknown>(BASE + "/health");
    return normalizeHealth(raw);
  },

  async runs(limit = 10): Promise<DatabaseMaintenanceRun[]> {
    const raw = await api.get<unknown>(BASE + "/runs?limit=" + limit);
    if (!Array.isArray(raw)) return [];
    return raw.map(normalizeRun);
  },

  async runDetail(id: string): Promise<DatabaseMaintenanceRunDetail> {
    const raw = await api.get<unknown>(BASE + "/runs/" + encodeURIComponent(id));
    return normalizeRunDetail(raw);
  },

  async getSettings(): Promise<DatabaseMaintenanceSettingsPayload> {
    const raw = await api.get<unknown>(BASE + "/settings");
    return normalizeSettingsPayload(raw);
  },

  async updateSettings(
    payload: UpdateDatabaseMaintenanceSettingsPayload,
  ): Promise<DatabaseMaintenanceSettingsPayload> {
    const raw = await api.put<unknown>(BASE + "/settings", payload);
    return normalizeSettingsPayload(raw);
  },
};
