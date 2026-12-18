import { api } from "@/api/client";
import type {
  AIIntegrationSettings,
  BrandingAssetDeleteResponse,
  BrandingAssetSlot,
  BrandingAssetUploadResponse,
  BrandingSettings,
  ClientConfiguration,
  ConfigurationAuditEntry,
  ConfigurationAuditReportQuery,
  ConfigurationMetadataResponse,
  ConfigurationFieldMetadata,
  NatsSettingsRequest,
  ResolvedConfiguration,
  ServerConfiguration,
  SiteConfiguration,
  TicketAttachmentSettings,
} from "@/api/types";

const CONFIG_BASE = "/api/v1/configurations";
const AUDIT_BASE = "/api/v1/configuration-audit";
const PUBLIC_BRANDING_URL = `${import.meta.env.VITE_API_URL ?? ""}/api/v1/public/branding`;

export type ServerConfigurationPayload = Partial<
  Omit<
    ServerConfiguration,
    "id" | "createdAt" | "updatedAt" | "createdBy" | "updatedBy" | "version"
  >
>;

export type ClientConfigurationPayload = Partial<
  Omit<
    ClientConfiguration,
    | "id"
    | "clientId"
    | "createdAt"
    | "updatedAt"
    | "createdBy"
    | "updatedBy"
    | "version"
  >
>;

export type SiteConfigurationPayload = Partial<
  Omit<
    SiteConfiguration,
    | "id"
    | "siteId"
    | "clientId"
    | "createdAt"
    | "updatedAt"
    | "createdBy"
    | "updatedBy"
    | "version"
  >
>;

export type ConfigurationEntityType = "Server" | "Client" | "Site";

/**
 * Campos ESCALARES de e-mail/SMTP. Vivem em colunas próprias (não no JSONB) e,
 * em Cliente/Site, são anuláveis: `null` significa "herda do nível acima".
 * Espelham o catálogo do contrato congelado (PLANO_EMAIL_SMTP_CONTRATO.md §3).
 */
export interface EmailConfigurationFields {
  EmailEnabled?: boolean | null;
  EmailTestModeEnabled?: boolean | null;
  EmailTestRecipients?: string | null;
  EmailDefaultFromAddress?: string | null;
  EmailRateLimitPerMinute?: number | null;
  EmailAllowInsecureTransport?: boolean | null;
  /** BLOB herdável serializado (mesmo caminho de AIIntegrationSettingsJson). */
  emailSettingsJson?: string | null;
}

export type ServerEmailConfigurationPayload = EmailConfigurationFields &
  Pick<ServerConfigurationPayload, never> &
  Record<string, unknown>;

export type ClientEmailConfigurationPayload = EmailConfigurationFields &
  Record<string, unknown>;

export type SiteEmailConfigurationPayload = EmailConfigurationFields &
  Record<string, unknown>;

const CANONICAL_CONFIGURATION_FIELDS: Record<string, string> = {
  // Aceita aliases legados e normaliza para o formato camelCase do contrato atual.
  aiIntegrationSettingsJson: "aiIntegrationSettingsJson",
  AiIntegrationSettingsJson: "aiIntegrationSettingsJson",
  AIIntegrationSettingsJson: "aiIntegrationSettingsJson",
  // E-mail/SMTP: os campos escalares do contrato (EmailEnabled,
  // EmailTestModeEnabled, EmailTestRecipients, EmailDefaultFromAddress,
  // EmailRateLimitPerMinute, EmailAllowInsecureTransport) ficam FORA do JSONB —
  // moram em colunas próprias para poderem ser herdados/lockados campo a campo
  // pelo console. O blob `emailSettingsJson` segue o caminho do
  // AIIntegrationSettingsJson e por isso também aceita os aliases usados pelo
  // backend (PascalCase / caixa alta).
  EmailSettingsJson: "emailSettingsJson",
  EMailSettingsJson: "emailSettingsJson",
  emailSettingsJson: "emailSettingsJson",
};

function toCanonicalConfigurationFieldName(fieldName: string): string {
  if (!fieldName) {
    return fieldName;
  }

  const known = CANONICAL_CONFIGURATION_FIELDS[fieldName];
  if (known) {
    return known;
  }

  // Mantem o nome recebido para preservar o contrato de payload em camelCase.
  return fieldName;
}

function toCanonicalConfigurationPayload<T extends Record<string, unknown>>(
  payload: T,
): Record<string, unknown> {
  const nextPayload: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    nextPayload[toCanonicalConfigurationFieldName(key)] = value;
  }
  return nextPayload;
}

function normalizeMetadata(payload: unknown): ConfigurationMetadataResponse {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { fields: {} };
  }

  const record = payload as Record<string, unknown>;
  const fieldsCandidate =
    record.fields &&
    typeof record.fields === "object" &&
    !Array.isArray(record.fields)
      ? (record.fields as Record<string, unknown>)
      : record;

  const fields: Record<string, ConfigurationFieldMetadata> = {};
  for (const [key, value] of Object.entries(fieldsCandidate)) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      fields[key] = value as ConfigurationFieldMetadata;
    }
  }

  const blockedFields = Array.isArray(record.blockedFields)
    ? (record.blockedFields as string[])
    : undefined;

  const agentHomeTabOptions = Array.isArray(record.agentHomeTabOptions)
    ? (record.agentHomeTabOptions as unknown[]).filter(
        (value): value is string => typeof value === "string" && value.length > 0,
      )
    : undefined;

  return { fields, blockedFields, agentHomeTabOptions };
}

function parseJsonObject<T>(jsonValue: string | null | undefined): T | null {
  if (!jsonValue) {
    return null;
  }

  try {
    return JSON.parse(jsonValue) as T;
  } catch {
    return null;
  }
}

export function parseAIIntegrationSettings(
  jsonValue: string | null | undefined,
): AIIntegrationSettings | null {
  const parsed = parseJsonObject<AIIntegrationSettings>(jsonValue);

  if (!parsed) {
    return null;
  }

  const sanitized = { ...parsed };
  if ("apiKey" in sanitized) {
    delete sanitized.apiKey;
  }
  if ("embeddingApiKey" in sanitized) {
    delete sanitized.embeddingApiKey;
  }

  return sanitized;
}

export function parseBrandingSettings(
  jsonValue: string | null | undefined,
): BrandingSettings | null {
  return parseJsonObject<BrandingSettings>(jsonValue);
}

/**
 * Lê o blob de configuração de e-mail.
 *
 * Diferente de parseAIIntegrationSettings, aqui NÃO há sanitização a fazer: o
 * contrato manda os segredos (password/apiToken) para colunas cifradas FORA do
 * JSONB justamente para que este blob nunca os carregue. Ainda assim, o valor
 * recebido é copiado antes de mexer, para nunca mutar o objeto do cache.
 */
export function parseEmailSettings<T extends Record<string, unknown> = Record<string, unknown>>(
  jsonValue: string | null | undefined,
): T | null {
  const parsed = parseJsonObject<T>(jsonValue);
  return parsed ? { ...parsed } : null;
}

/** Serializa o blob de e-mail; usa "{}" quando vazio, como stringifyConfigurationJson. */
export function stringifyEmailSettings(
  value: Record<string, unknown> | null | undefined,
): string {
  return stringifyConfigurationJson(value);
}

export function stringifyConfigurationJson(
  value: Record<string, unknown> | null | undefined,
): string {
  if (!value) {
    return "{}";
  }

  return JSON.stringify(value);
}

export function getServerConfig() {
  return api.get<ServerConfiguration>(`${CONFIG_BASE}/server`);
}

export function patchServerConfig(partialPayload: ServerConfigurationPayload) {
  return api.patch<ServerConfiguration>(
    `${CONFIG_BASE}/server`,
    toCanonicalConfigurationPayload(partialPayload as Record<string, unknown>),
  );
}

/**
 * Normaliza os campos escalares de e-mail para o PATCH.
 *
 * Regra do envelope: `undefined` NÃO entra no corpo (não mexe no campo) e
 * `null` entra explícito (serve para "usar o padrão do nível acima" em
 * Cliente/Site). Chaves com `undefined` são removidas aqui para que o
 * JSON.stringify não as descarte silenciosamente no meio de um payload misto —
 * o servidor precisa distinguir "não informado" de "limpar".
 */
function toEmailConfigurationPayload(
  fields: EmailConfigurationFields,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) {
      payload[key] = value;
    }
  }
  return toCanonicalConfigurationPayload(payload);
}

export function buildServerEmailPayload(
  fields: EmailConfigurationFields,
): ServerConfigurationPayload {
  return toEmailConfigurationPayload(fields) as ServerConfigurationPayload;
}

export function buildClientEmailPayload(
  fields: EmailConfigurationFields,
): ClientConfigurationPayload {
  return toEmailConfigurationPayload(fields) as ClientConfigurationPayload;
}

export function buildSiteEmailPayload(
  fields: EmailConfigurationFields,
): SiteConfigurationPayload {
  return toEmailConfigurationPayload(fields) as SiteConfigurationPayload;
}

export function patchServerNatsConfig(payload: NatsSettingsRequest) {
  return api.patch<ServerConfiguration>(
    `${CONFIG_BASE}/server/nats`,
    payload as Record<string, unknown>,
  );
}

export function resetServerConfig() {
  return api.post<void>(`${CONFIG_BASE}/server/reset`);
}

export function getClientConfig(clientId: string) {
  return api.get<ClientConfiguration>(`${CONFIG_BASE}/clients/${clientId}`);
}

export function getClientEffectiveConfig(clientId: string) {
  return api.get<ResolvedConfiguration>(
    `${CONFIG_BASE}/clients/${clientId}/effective`,
  );
}

export function upsertClientConfig(
  clientId: string,
  payload: ClientConfigurationPayload,
) {
  return api.put<ClientConfiguration>(
    `${CONFIG_BASE}/clients/${clientId}`,
    toCanonicalConfigurationPayload(payload as Record<string, unknown>),
  );
}

export function patchClientConfig(
  clientId: string,
  partialPayload: ClientConfigurationPayload,
) {
  return api.patch<ClientConfiguration>(
    `${CONFIG_BASE}/clients/${clientId}`,
    toCanonicalConfigurationPayload(partialPayload as Record<string, unknown>),
  );
}

export function deleteClientConfig(clientId: string) {
  return api.del<void>(`${CONFIG_BASE}/clients/${clientId}`);
}

export function resetClientProperty(clientId: string, propertyName: string) {
  return api.post<void>(
    `${CONFIG_BASE}/clients/${clientId}/reset/${encodeURIComponent(toCanonicalConfigurationFieldName(propertyName))}`,
  );
}

export async function getServerMetadata() {
  return normalizeMetadata(
    await api.get<unknown>(`${CONFIG_BASE}/server/metadata`),
  );
}

export async function getClientMetadata(clientId: string) {
  return normalizeMetadata(
    await api.get<unknown>(`${CONFIG_BASE}/clients/${clientId}/metadata`),
  );
}

export function getSiteConfig(siteId: string) {
  return api.get<SiteConfiguration>(`${CONFIG_BASE}/sites/${siteId}`);
}

export function getSiteEffectiveConfig(siteId: string) {
  return api.get<ResolvedConfiguration>(
    `${CONFIG_BASE}/sites/${siteId}/effective`,
  );
}

export function upsertSiteConfig(
  siteId: string,
  payload: SiteConfigurationPayload,
) {
  return api.put<SiteConfiguration>(
    `${CONFIG_BASE}/sites/${siteId}`,
    toCanonicalConfigurationPayload(payload as Record<string, unknown>),
  );
}

export function patchSiteConfig(
  siteId: string,
  partialPayload: SiteConfigurationPayload,
) {
  return api.patch<SiteConfiguration>(
    `${CONFIG_BASE}/sites/${siteId}`,
    toCanonicalConfigurationPayload(partialPayload as Record<string, unknown>),
  );
}

export function deleteSiteConfig(siteId: string) {
  return api.del<void>(`${CONFIG_BASE}/sites/${siteId}`);
}

export function resetSiteProperty(siteId: string, propertyName: string) {
  return api.post<void>(
    `${CONFIG_BASE}/sites/${siteId}/reset/${encodeURIComponent(toCanonicalConfigurationFieldName(propertyName))}`,
  );
}

export async function getSiteMetadata(siteId: string) {
  return normalizeMetadata(
    await api.get<unknown>(`${CONFIG_BASE}/sites/${siteId}/metadata`),
  );
}

export function getTicketAttachmentSettings() {
  return api.get<TicketAttachmentSettings>(`${CONFIG_BASE}/server/ticket-attachments`);
}

export function putTicketAttachmentSettings(data: TicketAttachmentSettings) {
  return api.put<TicketAttachmentSettings>(
    `${CONFIG_BASE}/server/ticket-attachments`,
    data as unknown as Record<string, unknown>,
  );
}

export interface ObjectStorageTestResult {
  success: boolean;
  configurationValid: boolean;
  bucketReachable: boolean;
  errors: string[];
  latencyMs: number;
}

export interface NatsTestResult {
  ok: boolean;
  errors?: string[];
  latencyMs?: number;
}

export interface ObjectStorageDraftPayload {
  internal?: boolean;
  endpoint?: string;
  bucketName?: string;
  region?: string;
  accessKey?: string;
  secretKey?: string;
  urlTtlHours?: number;
  usePathStyle?: boolean;
  sslVerify?: boolean;
}

export interface ObjectStorageCorsProbeResult {
  objectKey: string;
  uploadUrl: string;
}

export function testObjectStorage(draft?: ObjectStorageDraftPayload) {
  if (draft) {
    return api.post<ObjectStorageTestResult>(
      `${CONFIG_BASE}/server/object-storage/test`,
      draft as unknown as Record<string, unknown>,
    );
  }
  return api.post<ObjectStorageTestResult>(`${CONFIG_BASE}/server/object-storage/test`);
}

export function beginObjectStorageCorsProbe() {
  return api.post<ObjectStorageCorsProbeResult>(`${CONFIG_BASE}/server/object-storage/cors-probe`);
}

export function cleanupObjectStorageCorsProbe(objectKey: string) {
  return api.del<void>(
    `${CONFIG_BASE}/server/object-storage/cors-probe?objectKey=${encodeURIComponent(objectKey)}`,
  );
}

export function testNatsServer(payload: { url: string; user?: string; password?: string }) {
  return api.post<NatsTestResult>(`${CONFIG_BASE}/server/nats/test`, payload as unknown as Record<string, unknown>);
}

export function listOpenRouterModels(params: { modality?: string; refresh?: boolean } = {}) {
  return api.get<Record<string, unknown>>(
    `${CONFIG_BASE}/ai/openrouter/models`,
    params as Record<string, unknown>,
  );
}

export function validateApiKey(payload: { apiKey: string; provider?: string; baseUrl?: string }) {
  return api.post<Record<string, unknown>>(`${CONFIG_BASE}/ai/validate-key`, payload as unknown as Record<string, unknown>);
}

export function getRecentAudit(days = 30, limit = 200) {
  return api.get<ConfigurationAuditEntry[]>(AUDIT_BASE, { days, limit });
}

export function getEntityAudit(
  entityType: ConfigurationEntityType,
  entityId: string,
  limit?: number,
) {
  return api.get<ConfigurationAuditEntry[]>(
    `${AUDIT_BASE}/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}`,
    { limit },
  );
}

export function getFieldAudit(
  entityType: ConfigurationEntityType,
  entityId: string,
  fieldName: string,
) {
  return api.get<ConfigurationAuditEntry[]>(
    `${AUDIT_BASE}/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}/field/${encodeURIComponent(fieldName)}`,
  );
}

export function getAuditByUser(username: string, limit?: number) {
  return api.get<ConfigurationAuditEntry[]>(
    `${AUDIT_BASE}/by-user/${encodeURIComponent(username)}`,
    { limit },
  );
}

export function getAuditReport(startDate: string, endDate: string) {
  const query: ConfigurationAuditReportQuery = { startDate, endDate };
  return api.get<ConfigurationAuditEntry[]>(`${AUDIT_BASE}/report`, {
    ...query,
  });
}

/**
 * Extrai TicketAttachmentSettings de um valor JSON (string ou objeto) com
 * fallback para os defaults quando ausente/inválido.
 */
export function parseTicketAttachmentSettings(jsonValue: unknown): TicketAttachmentSettings {
  const defaults: TicketAttachmentSettings = {
    enabled: true,
    filterMode: "allowlist",
    maxFileSizeBytes: 10485760,
    maxLargeFileSizeBytes: 2147483648,
    allowedContentTypes: ["image/jpeg", "image/png", "image/webp", "application/pdf"],
    blockedContentTypes: [],
    presignedUploadUrlTtlMinutes: 15,
  };

  if (!jsonValue) return defaults;

  if (typeof jsonValue === "string") {
    try {
      return { ...defaults, ...(JSON.parse(jsonValue) as Partial<TicketAttachmentSettings>) };
    } catch {
      return defaults;
    }
  }

  if (typeof jsonValue === "object" && !Array.isArray(jsonValue)) {
    return { ...defaults, ...(jsonValue as Partial<TicketAttachmentSettings>) };
  }

  return defaults;
}

// ── Ferramentas do servidor: locks, export/import e saúde ───────────────

export interface ConfigurationLockImpactField {
  field: string;
  clients: number;
  sites: number;
}

export interface ConfigurationLockImpact {
  fields: ConfigurationLockImpactField[];
  affectedClients: number;
  affectedSites: number;
}

export interface ServerConfigurationExport {
  schemaVersion: string;
  exportedAt: string;
  configurationVersion: number;
  settings: Record<string, unknown>;
}

export interface ServerConfigurationImportResult {
  dryRun: boolean;
  appliedFields: string[];
  unknownFields: string[];
  version: number;
}

export interface StoredAiKeyTestResult {
  ok: boolean;
  provider?: string | null;
  error?: string | null;
  model?: string | null;
  latencyMs?: number | null;
  chatOk?: boolean | null;
  embeddingOk?: boolean | null;
  embeddingError?: string | null;
}

export function getServerLocksImpact(fields: string[]) {
  return api.post<ConfigurationLockImpact>(`${CONFIG_BASE}/server/locks/impact`, { fields });
}

export function exportServerConfig() {
  return api.get<ServerConfigurationExport>(`${CONFIG_BASE}/server/export`);
}

export function importServerConfig(settings: Record<string, unknown>, dryRun: boolean) {
  return api.post<ServerConfigurationImportResult>(`${CONFIG_BASE}/server/import`, {
    settings,
    dryRun,
  } as Record<string, unknown>);
}

export function testStoredAiKey() {
  return api.post<StoredAiKeyTestResult>(`${CONFIG_BASE}/server/ai/test`);
}

/**
 * Busca o branding público sem autenticação usando `fetch` padrão (sem header
 * manual `If-None-Match`), permitindo que o cache HTTP do navegador gerencie
 * `ETag` e respostas `304 Not Modified` nativamente.
 */
export async function getPublicBranding(): Promise<BrandingSettings> {
  if (typeof fetch !== "function") {
    throw new Error("Fetch indisponível neste ambiente.");
  }

  const res = await fetch(PUBLIC_BRANDING_URL, {
    headers: {
      Accept: "application/json",
    },
  });

  if (!res.ok) {
    throw new Error(`Erro HTTP ${res.status}`);
  }

  return (await res.json()) as BrandingSettings;
}

export function uploadBrandingAsset(
  slot: BrandingAssetSlot,
  file: File,
): Promise<BrandingAssetUploadResponse> {
  const formData = new FormData();
  formData.append("file", file);
  return api.post<BrandingAssetUploadResponse>(
    `${CONFIG_BASE}/server/branding/assets/${encodeURIComponent(slot)}`,
    formData,
  );
}

export function deleteBrandingAsset(
  slot: BrandingAssetSlot,
): Promise<BrandingAssetDeleteResponse> {
  return api.del<BrandingAssetDeleteResponse>(
    `${CONFIG_BASE}/server/branding/assets/${encodeURIComponent(slot)}`,
  );
}
