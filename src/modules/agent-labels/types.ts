// Tipos para modulo Agent Labels API

export enum AgentLabelApplyMode {
  ApplyOnly = 0,
  ApplyAndRemove = 1,
  Manual = 2,
  /** Remove labels MANUAIS que casem com o alvo enquanto a condição for verdadeira. */
  Remove = 3,
}

/** Como o alvo de uma regra no modo Remove casa com as labels do agente. */
export enum AgentLabelLabelMatch {
  Exact = 0,
  Prefix = 1,
  Regex = 2,
}

export enum AgentLabelNodeType {
  Group = 0,
  Condition = 1,
  DiskGroup = 2,
}

export enum AgentLabelLogicalOperator {
  And = 0,
  Or = 1,
}

export enum AgentLabelField {
  Hostname = 0,
  DisplayName = 1,
  IpAddress = 2,
  OperatingSystem = 3,
  OsVersion = 4,
  Status = 5,
  SoftwareName = 6,
  SoftwarePublisher = 7,
  SoftwareVersion = 8,
  SoftwareCount = 9,
  Processor = 10,
  TotalMemoryBytes = 11,
  TotalDisksCount = 12,
  ProcessorCores = 13,
  ProcessorThreads = 14,
  GpuModel = 15,
  GpuMemoryBytes = 16,
  DiskDriveLetter = 17,
  DiskFreeSpaceBytes = 18,
  DiskTotalSpaceBytes = 19,
  DiskFreeSpacePercent = 20,
  DiskFileSystem = 21,
  DiskMediaType = 22,
  MachineScore = 23,
  Platform = 24,
  AgentCustomField = 100,
  ClientCustomField = 101,
  SiteCustomField = 102,
}

export enum AgentLabelComparisonOperator {
  Contains = 0,
  NotContains = 1,
  StartsWith = 2,
  EndsWith = 3,
  Equals = 4,
  NotEquals = 5,
  Regex = 6,
  GreaterThan = 7,
  GreaterThanOrEqual = 8,
  LessThan = 9,
  LessThanOrEqual = 10,
}

export enum AgentLabelSourceType {
  Automatic = 0,
  Manual = 1,
}

export enum AgentStatus {
  Online = "Online",
  Offline = "Offline",
  Maintenance = "Maintenance",
  Error = "Error",
}

export interface AgentLabelRuleExpressionNodeDto {
  nodeType: AgentLabelNodeType;
  logicalOperator?: AgentLabelLogicalOperator | null;
  children?: AgentLabelRuleExpressionNodeDto[];
  field?: AgentLabelField | null;
  customFieldDefinitionId?: string | null;
  operator?: AgentLabelComparisonOperator | null;
  value?: string | null;
}

export interface CreateAgentLabelRuleRequest {
  name: string;
  label: string;
  description?: string | null;
  applyMode: AgentLabelApplyMode;
  labelMatch?: AgentLabelLabelMatch;
  expression: AgentLabelRuleExpressionNodeDto;
}

export interface UpdateAgentLabelRuleRequest {
  name: string;
  label: string;
  description?: string | null;
  isEnabled: boolean;
  applyMode: AgentLabelApplyMode;
  labelMatch?: AgentLabelLabelMatch;
  expression: AgentLabelRuleExpressionNodeDto;
}

export interface AgentLabelRuleResponse {
  id: string;
  name: string;
  label: string;
  description?: string | null;
  isEnabled: boolean;
  applyMode: AgentLabelApplyMode;
  labelMatch: AgentLabelLabelMatch;
  expression: AgentLabelRuleExpressionNodeDto;
  createdAt: string;
  updatedAt: string;
}

/** Label protegida: nenhuma regra Remove pode apagá-la. */
export interface AgentLabelProtectedLabel {
  id: string;
  label: string;
  createdBy: string | null;
  createdAt: string;
}

export interface AgentLabel {
  id: string;
  agentId: string;
  label: string;
  sourceType: AgentLabelSourceType;
  createdAt: string;
  updatedAt: string;
}

export interface AgentLabelRuleDryRunRequest {
  agentId: string;
  label?: string | null;
  applyMode: AgentLabelApplyMode;
  labelMatch?: AgentLabelLabelMatch;
  expression: AgentLabelRuleExpressionNodeDto;
}

export interface AgentLabelRuleDryRunResponse {
  agentId: string;
  matched: boolean;
  label?: string | null;
  wouldAddLabel: boolean;
  wouldRemoveLabel: boolean;
  currentAutomaticLabels: string[];
  currentManualLabels: string[];
  removableLabels: string[];
  /** Diagnóstico: condições avaliadas como falsas (preenchido quando não há match). */
  failedConditions: string[];
}

/** Previa de uma regra para varios agentes em uma unica chamada. */
export interface AgentLabelRuleDryRunBatchRequest {
  agentIds: string[];
  label?: string | null;
  applyMode: AgentLabelApplyMode;
  labelMatch?: AgentLabelLabelMatch;
  expression: AgentLabelRuleExpressionNodeDto;
}

/** Item do historico de aplicacao/remocao de labels de um agente. */
export interface AgentLabelChangeLog {
  id: string;
  agentId: string;
  label: string;
  sourceType: AgentLabelSourceType;
  action: string;
  reason: string | null;
  actor: string | null;
  /** Regra que causou a mudança (quando identificável). */
  ruleId: string | null;
  ruleName: string | null;
  occurredAt: string;
}

/** Snapshot de configuracao de uma regra (auditoria/versionamento). */
export interface AgentLabelRuleVersion {
  id: string;
  ruleId: string;
  name: string;
  label: string;
  description: string | null;
  isEnabled: boolean;
  applyMode: string;
  labelMatch: string;
  expression: AgentLabelRuleExpressionNodeDto;
  changedBy: string | null;
  changedAt: string;
}

/** Regra em formato portavel para export/import. */
export interface AgentLabelRuleExport {
  name: string;
  label: string;
  description?: string | null;
  applyMode: string;
  labelMatch?: string;
  isEnabled: boolean;
  expression: AgentLabelRuleExpressionNodeDto;
}

export interface AgentLabelRuleImportResult {
  created: number;
  updated: number;
  skipped: number;
  errors: string[];
}

export interface AgentLabelRuleAgentItem {
  agentId: string;
  hostname: string | null;
  displayName: string | null;
  status: string | null;
  matchedAt: string | null;
  lastEvaluatedAt: string | null;
}

/** Escopos suportados em regras de label: Cliente, Site e Agente. */
export type AgentLabelCustomFieldScopeType = 1 | 2 | 3;

export interface AgentLabelAvailableCustomField {
  id: string;
  name: string;
  label: string;
  description: string | null;
  scopeType: AgentLabelCustomFieldScopeType;
  dataType: number;
  options: string[];
}

export interface AgentLabelRuleAgentsResponse {
  ruleId: string;
  ruleName: string;
  label: string;
  description: string | null;
  totalAgents: number;
  agents: AgentLabelRuleAgentItem[];
}

export interface AgentLabelRuleImpactRequest {
  label?: string | null;
  applyMode: AgentLabelApplyMode;
  labelMatch?: AgentLabelLabelMatch;
  expression: AgentLabelRuleExpressionNodeDto;
  clientId?: string | null;
  siteId?: string | null;
  sampleSize?: number;
}

export interface AgentLabelRuleImpactSample {
  agentId: string;
  hostname: string;
  displayName: string | null;
  matched: boolean;
  wouldAddLabel: boolean;
  wouldRemoveLabel: boolean;
  currentAutomaticLabels: string[];
  currentManualLabels: string[];
  removableLabels: string[];
}

export interface AgentLabelRuleImpactResponse {
  sampled: number;
  matched: number;
  wouldAddLabel: number;
  wouldRemoveLabel: number;
  estimatedTotalAgents: number;
  estimatedMatched: number;
  truncated: boolean;
  samples: AgentLabelRuleImpactSample[];
}

export interface AgentLabelReprocessStatus {
  jobId: string;
  state: string;
  processed: number;
  total: number;
  percent: number;
  isCompleted: boolean;
  message: string | null;
}

export interface AgentLabelSuppression {
  id: string;
  agentId: string;
  label: string;
  suppressedAt: string;
  suppressedBy: string | null;
  ruleName: string | null;
}

export interface AgentLabelUsage {
  label: string;
  agentCount: number;
}

export interface AgentIdsByLabelResponse {
  label: string;
  total: number;
  agentIds: string[];
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
}

export interface ApiValidationError {
  errors: string[];
}

export interface ApiNotFoundError {
  error: string;
}

const APPLY_MODE_NAMES: Record<string, AgentLabelApplyMode> = {
  ApplyOnly: AgentLabelApplyMode.ApplyOnly,
  ApplyAndRemove: AgentLabelApplyMode.ApplyAndRemove,
  Manual: AgentLabelApplyMode.Manual,
  Remove: AgentLabelApplyMode.Remove,
};

const LABEL_MATCH_NAMES: Record<string, AgentLabelLabelMatch> = {
  Exact: AgentLabelLabelMatch.Exact,
  Prefix: AgentLabelLabelMatch.Prefix,
  Regex: AgentLabelLabelMatch.Regex,
};

const NODE_TYPE_NAMES: Record<string, AgentLabelNodeType> = {
  Group: AgentLabelNodeType.Group,
  Condition: AgentLabelNodeType.Condition,
  DiskGroup: AgentLabelNodeType.DiskGroup,
};

const LOGICAL_OPERATOR_NAMES: Record<string, AgentLabelLogicalOperator> = {
  And: AgentLabelLogicalOperator.And,
  Or: AgentLabelLogicalOperator.Or,
};

const FIELD_NAMES: Record<string, AgentLabelField> = {
  Hostname: AgentLabelField.Hostname,
  DisplayName: AgentLabelField.DisplayName,
  IpAddress: AgentLabelField.IpAddress,
  OperatingSystem: AgentLabelField.OperatingSystem,
  OsVersion: AgentLabelField.OsVersion,
  Status: AgentLabelField.Status,
  SoftwareName: AgentLabelField.SoftwareName,
  SoftwarePublisher: AgentLabelField.SoftwarePublisher,
  SoftwareVersion: AgentLabelField.SoftwareVersion,
  SoftwareCount: AgentLabelField.SoftwareCount,
  Processor: AgentLabelField.Processor,
  TotalMemoryBytes: AgentLabelField.TotalMemoryBytes,
  TotalDisksCount: AgentLabelField.TotalDisksCount,
  ProcessorCores: AgentLabelField.ProcessorCores,
  ProcessorThreads: AgentLabelField.ProcessorThreads,
  GpuModel: AgentLabelField.GpuModel,
  GpuMemoryBytes: AgentLabelField.GpuMemoryBytes,
  DiskDriveLetter: AgentLabelField.DiskDriveLetter,
  DiskFreeSpaceBytes: AgentLabelField.DiskFreeSpaceBytes,
  DiskTotalSpaceBytes: AgentLabelField.DiskTotalSpaceBytes,
  DiskFreeSpacePercent: AgentLabelField.DiskFreeSpacePercent,
  DiskFileSystem: AgentLabelField.DiskFileSystem,
  DiskMediaType: AgentLabelField.DiskMediaType,
  MachineScore: AgentLabelField.MachineScore,
  Platform: AgentLabelField.Platform,
  AgentCustomField: AgentLabelField.AgentCustomField,
  ClientCustomField: AgentLabelField.ClientCustomField,
  SiteCustomField: AgentLabelField.SiteCustomField,
};

const COMPARISON_OPERATOR_NAMES: Record<string, AgentLabelComparisonOperator> = {
  Contains: AgentLabelComparisonOperator.Contains,
  NotContains: AgentLabelComparisonOperator.NotContains,
  StartsWith: AgentLabelComparisonOperator.StartsWith,
  EndsWith: AgentLabelComparisonOperator.EndsWith,
  Equals: AgentLabelComparisonOperator.Equals,
  NotEquals: AgentLabelComparisonOperator.NotEquals,
  Regex: AgentLabelComparisonOperator.Regex,
  GreaterThan: AgentLabelComparisonOperator.GreaterThan,
  GreaterThanOrEqual: AgentLabelComparisonOperator.GreaterThanOrEqual,
  LessThan: AgentLabelComparisonOperator.LessThan,
  LessThanOrEqual: AgentLabelComparisonOperator.LessThanOrEqual,
};

const SOURCE_TYPE_NAMES: Record<string, AgentLabelSourceType> = {
  Automatic: AgentLabelSourceType.Automatic,
  Manual: AgentLabelSourceType.Manual,
};

function normalizeEnumValue<T extends number>(
  value: unknown,
  byName: Record<string, T>,
  fallback: T,
): T {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value as T;
  }

  if (typeof value === "string") {
    const numeric = Number(value);
    if (!Number.isNaN(numeric)) {
      return numeric as T;
    }

    const normalized = value.trim();
    if (normalized in byName) {
      return byName[normalized];
    }
  }

  return fallback;
}

export function normalizeAgentLabelApplyMode(value: unknown): AgentLabelApplyMode {
  return normalizeEnumValue(value, APPLY_MODE_NAMES, AgentLabelApplyMode.ApplyOnly);
}

export function normalizeAgentLabelLabelMatch(value: unknown): AgentLabelLabelMatch {
  return normalizeEnumValue(value, LABEL_MATCH_NAMES, AgentLabelLabelMatch.Exact);
}

export function getAgentLabelLabelMatchLabel(value: AgentLabelLabelMatch): string {
  switch (value) {
    case AgentLabelLabelMatch.Prefix:
      return 'Prefixo';
    case AgentLabelLabelMatch.Regex:
      return 'Regex';
    default:
      return 'Exata';
  }
}

export function normalizeAgentLabelNodeType(value: unknown): AgentLabelNodeType {
  return normalizeEnumValue(value, NODE_TYPE_NAMES, AgentLabelNodeType.Condition);
}

export function normalizeAgentLabelLogicalOperator(value: unknown): AgentLabelLogicalOperator {
  return normalizeEnumValue(value, LOGICAL_OPERATOR_NAMES, AgentLabelLogicalOperator.And);
}

export function normalizeAgentLabelField(value: unknown): AgentLabelField {
  return normalizeEnumValue(value, FIELD_NAMES, AgentLabelField.Hostname);
}

export function normalizeAgentLabelComparisonOperator(value: unknown): AgentLabelComparisonOperator {
  return normalizeEnumValue(value, COMPARISON_OPERATOR_NAMES, AgentLabelComparisonOperator.Equals);
}

export function normalizeAgentLabelSourceType(value: unknown): AgentLabelSourceType {
  return normalizeEnumValue(value, SOURCE_TYPE_NAMES, AgentLabelSourceType.Automatic);
}

export function isCustomFieldAgentLabelField(field: AgentLabelField): boolean {
  return (
    field === AgentLabelField.AgentCustomField ||
    field === AgentLabelField.ClientCustomField ||
    field === AgentLabelField.SiteCustomField
  );
}

export function isDiskAgentLabelField(field: AgentLabelField): boolean {
  return field >= AgentLabelField.DiskDriveLetter && field <= AgentLabelField.DiskMediaType;
}

export function isDiskNodeType(nodeType: AgentLabelNodeType): boolean {
  return nodeType === AgentLabelNodeType.DiskGroup;
}

export function getAgentLabelFieldLabel(field: AgentLabelField): string {
  switch (field) {
    case AgentLabelField.Hostname:
      return "Hostname";
    case AgentLabelField.DisplayName:
      return "Display Name";
    case AgentLabelField.IpAddress:
      return "IP Address";
    case AgentLabelField.OperatingSystem:
      return "Sistema Operacional";
    case AgentLabelField.OsVersion:
      return "Versão do SO";
    case AgentLabelField.Status:
      return "Status";
    case AgentLabelField.SoftwareName:
      return "Nome do Software";
    case AgentLabelField.SoftwarePublisher:
      return "Fabricante do Software";
    case AgentLabelField.SoftwareVersion:
      return "Versão do Software";
    case AgentLabelField.SoftwareCount:
      return "Quantidade de Softwares";
    case AgentLabelField.Processor:
      return "Processador";
    case AgentLabelField.TotalMemoryBytes:
      return "Memória Total (bytes)";
    case AgentLabelField.TotalDisksCount:
      return "Quantidade de Discos";
    case AgentLabelField.ProcessorCores:
      return "Núcleos da CPU";
    case AgentLabelField.ProcessorThreads:
      return "Threads da CPU";
    case AgentLabelField.GpuModel:
      return "Modelo da GPU";
    case AgentLabelField.GpuMemoryBytes:
      return "VRAM (bytes)";
    case AgentLabelField.DiskDriveLetter:
      return "Letra da Unidade";
    case AgentLabelField.DiskFreeSpaceBytes:
      return "Espaço Livre (bytes)";
    case AgentLabelField.DiskTotalSpaceBytes:
      return "Capacidade Total (bytes)";
    case AgentLabelField.DiskFreeSpacePercent:
      return "% Livre";
    case AgentLabelField.DiskFileSystem:
      return "Sistema de Arquivos";
    case AgentLabelField.DiskMediaType:
      return "Tipo de Mídia";
    case AgentLabelField.MachineScore:
      return "MachineScore";
    case AgentLabelField.Platform:
      return "Plataforma";
    case AgentLabelField.AgentCustomField:
      return "Custom Field do Agente";
    case AgentLabelField.ClientCustomField:
      return "Custom Field do Cliente";
    case AgentLabelField.SiteCustomField:
      return "Custom Field do Site";
    default:
      return String(field);
  }
}

export function getAgentLabelApplyModeLabel(mode: AgentLabelApplyMode): string {
  switch (mode) {
    case AgentLabelApplyMode.ApplyAndRemove:
      return "Aplicar e remover";
    case AgentLabelApplyMode.Manual:
      return "Manual";
    case AgentLabelApplyMode.Remove:
      return "Remover labels manuais";
    default:
      return "Aplicar apenas";
  }
}

export function getAgentLabelLogicalOperatorLabel(value: AgentLabelLogicalOperator): string {
  return value === AgentLabelLogicalOperator.Or ? "OU" : "E";
}

export function getAgentLabelComparisonOperatorLabel(value: AgentLabelComparisonOperator): string {
  const entry = Object.entries(COMPARISON_OPERATOR_NAMES).find(([, item]) => item === value);
  return entry?.[0] ?? String(value);
}
