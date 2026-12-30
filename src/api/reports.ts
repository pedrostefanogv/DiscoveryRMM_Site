import { api } from "./client";
import { ReportDatasetType } from "./types";
import type {
  ReportTemplate,
  ReportExecution,
  ReportTemplateHistory,
  ReportLibraryTemplate,
  CreateReportTemplateRequest,
  UpdateReportTemplateRequest,
  RunReportRequest,
  RunReportResponse,
  ReportDatasetTypeValue,
  DatasetCatalogItem,
  LayoutSchemaResponse,
  PreviewReportRequest,
  PreviewReportResponse,
  PreviewMode,
  ReportAutocompleteResponse,
  JoinCompatibilityResponse,
} from "./types";
import { ApiError, apiFetchResponse, parseErrorMessage } from "./client";

const DEFAULT_PREVIEW_FIELDS: Partial<Record<ReportDatasetType, string[]>> = {
  [ReportDatasetType.SoftwareInventory]: [
    "softwareName",
    "publisher",
    "version",
    "installedAt",
    "agentId",
  ],
  [ReportDatasetType.Logs]: ["level", "message", "source", "timestamp"],
  [ReportDatasetType.ConfigurationAudit]: [
    "fieldName",
    "changedBy",
    "changedAt",
    "reason",
  ],
  [ReportDatasetType.Tickets]: ["priority", "createdAt", "status"],
  [ReportDatasetType.AgentHardware]: [
    "osName",
    "processor",
    "totalMemoryBytes",
    "collectedAt",
  ],
  [ReportDatasetType.AgentInventoryComposite]: [
    "agentHostname",
    "softwareName",
    "osName",
    "totalMemoryGB",
  ],
  [ReportDatasetType.AgentLabels]: [
    "labelName",
    "labelSource",
    "agentHostname",
    "labelAppliedAt",
  ],
  [ReportDatasetType.AutomaticLabelRules]: [
    "ruleName",
    "labelName",
    "matchCount",
    "affectedAgentHostnames",
  ],
  [ReportDatasetType.AutomationExecutions]: [
    "agentHostname",
    "status",
    "exitCode",
    "createdAt",
  ],
  [ReportDatasetType.AgentMonitoringEvents]: [
    "severity",
    "title",
    "occurredAt",
    "metricKey",
  ],
  [ReportDatasetType.AgentAlerts]: ["name", "severity", "threshold", "metricKey"],
  [ReportDatasetType.P2pTelemetry]: [
    "bytesServed",
    "bytesDownloaded",
    "connectedPeers",
    "collectedAt",
  ],
  [ReportDatasetType.AgentDisks]: [
    "diskName",
    "sizeBytes",
    "freeBytes",
    "healthStatus",
  ],
  [ReportDatasetType.NetworkAdapters]: [
    "adapterName",
    "macAddress",
    "speedMbps",
    "ipAddresses",
  ],
  [ReportDatasetType.ListeningPorts]: ["port", "protocol", "processName", "state"],
  [ReportDatasetType.Printers]: ["printerName", "driverName", "isDefault"],
  [ReportDatasetType.SoftwareCatalog]: ["name", "publisher", "latestVersion", "category"],
  [ReportDatasetType.AutomationScripts]: ["name", "language", "isActive"],
  [ReportDatasetType.AppPackages]: ["name", "publisher", "version", "category"],
  [ReportDatasetType.TicketActivity]: ["ticketId", "action", "changedBy", "createdAt"],
  [ReportDatasetType.TicketEscalations]: ["name", "escalationLevel", "isActive"],
  [ReportDatasetType.CustomFields]: ["entityName", "fieldName", "valueType"],
  [ReportDatasetType.TicketAnswers]: [
    "ticketId",
    "ticketTitle",
    "questionLabel",
    "valueText",
    "createdAt",
  ],
  [ReportDatasetType.KnowledgeBase]: [
    "title",
    "category",
    "author",
    "updatedAt",
  ],
  // ── Patches do Windows (WUA) e inventário/estado dos agentes ──
  [ReportDatasetType.WindowsUpdates]: [
    "agentHostname",
    "kbIds",
    "title",
    "classification",
    "severity",
    "approvalState",
    "status",
    "requiresReboot",
    "reportedAt",
  ],
  [ReportDatasetType.PatchCompliance]: [
    "agentHostname",
    "clientName",
    "siteName",
    "osName",
    "pendingCount",
    "criticalCount",
    "deniedCount",
    "approvedCount",
    "installedCount",
    "pendingReboot",
    "scanStatus",
    "lastScanAt",
  ],
  [ReportDatasetType.PatchApprovals]: [
    "scopeType",
    "updateKey",
    "kbId",
    "action",
    "reason",
    "updatedBy",
    "updatedAt",
  ],
  [ReportDatasetType.PatchApprovalAudit]: [
    "changedAt",
    "changeType",
    "scopeType",
    "updateKey",
    "oldAction",
    "newAction",
    "reason",
    "changedBy",
    "ipAddress",
  ],
  [ReportDatasetType.Agents]: [
    "hostname",
    "clientName",
    "siteName",
    "status",
    "osName",
    "osVersion",
    "agentVersion",
    "loggedUser",
    "lastSeenAt",
    "pendingReboot",
  ],
  [ReportDatasetType.AgentSensors]: [
    "agentHostname",
    "sensorName",
    "sensorType",
    "target",
    "status",
    "severity",
    "primaryValue",
    "unit",
    "message",
    "consecutiveFailures",
    "lastRunAt",
  ],
};

/**
 * Campos de preview/colunas padrao de um dataset.
 *
 * Exposto para teste: a paridade com o enum ReportDatasetType e verificada em
 * reports.datasets.test.ts, que falha quando um dataset novo entra no enum e
 * ninguem mapeia os campos (o wizard abriria a tabela de campos vazia).
 */
export function getDefaultPreviewFields(
  datasetType: ReportDatasetType | undefined | null,
): string[] {
  if (datasetType === undefined || datasetType === null) return [];
  return DEFAULT_PREVIEW_FIELDS[datasetType] ?? [];
}

/** Datasets do enum que ainda NAO tem campos de preview mapeados. */
export function getDatasetsMissingPreviewFields(): ReportDatasetType[] {
  return Object.values(ReportDatasetType)
    .filter((value): value is ReportDatasetType => typeof value === "number")
    .filter((value) => getDefaultPreviewFields(value).length === 0);
}

/**
 * O titulo do relatorio chega percent-encoded em X-Report-Title (headers HTTP
 * nao aceitam acentos). Decodifica com fallback para backends antigos.
 */
function decodeHeaderValue(value: string | null): string | undefined {
  if (!value) return undefined;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function buildPreviewLayoutJson(fields: string[]) {
  return JSON.stringify({
    title: "Previa dos Dados",
    columns: fields.map((field) => ({
      field,
      header: field,
    })),
  });
}

function parsePreviewHtmlTable(
  html: string,
  limit: number,
): Record<string, string>[] {
  if (typeof DOMParser === "undefined") {
    return [];
  }

  const document = new DOMParser().parseFromString(html, "text/html");
  const rows = Array.from(document.querySelectorAll("table tbody tr"));
  const headers = Array.from(document.querySelectorAll("table thead th")).map(
    (cell, index) => cell.textContent?.trim() || `column${index + 1}`,
  );

  return rows.slice(0, limit).map((row) => {
    const cells = Array.from(row.querySelectorAll("th, td"));
    const record: Record<string, string> = {};

    cells.forEach((cell, index) => {
      const key = headers[index] ?? `column${index + 1}`;
      record[key] = cell.textContent?.trim() ?? "";
    });

    return record;
  });
}

/**
 * A API devolve o schema de execucao como executionSchemaJson (string). O
 * formulario/execucao esperam executionSchema (objeto) — sem isso os filtros
 * dinamicos, presets e validacao de obrigatorios ficavam inertes.
 */
function withExecutionSchema<T extends { executionSchema?: unknown; executionSchemaJson?: unknown }>(template: T): T {
  if (template.executionSchema) return template;

  const raw = template.executionSchemaJson;
  if (typeof raw !== "string" || !raw.trim()) return template;

  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      return { ...template, executionSchema: parsed };
    }
  } catch {
    // JSON invalido: mantem o template como veio.
  }

  return template;
}

export async function getDatasetCatalog(): Promise<DatasetCatalogItem[]> {
  return api.get<DatasetCatalogItem[]>("/api/v1/reports/datasets");
}

export async function getReportLayoutSchema(): Promise<LayoutSchemaResponse> {
  return api.get<LayoutSchemaResponse>("/api/v1/reports/layout-schema");
}

export async function getJoinCompatibility(): Promise<JoinCompatibilityResponse> {
  return api.get<JoinCompatibilityResponse>(
    "/api/v1/reports/join-compatibility",
  );
}

export async function getReportAutocomplete(params: {
  term: string;
  datasetType: ReportDatasetTypeValue;
  alias?: string;
}): Promise<ReportAutocompleteResponse> {
  return api.get<ReportAutocompleteResponse>(
    "/api/v1/reports/autocomplete",
    params,
  );
}

export async function createReportTemplate(
  request: CreateReportTemplateRequest,
): Promise<ReportTemplate> {
  return api.post<ReportTemplate>("/api/v1/reports/templates", request);
}

export async function getReportTemplates(params?: {
  datasetType?: ReportDatasetTypeValue;
  isActive?: boolean;
}): Promise<ReportTemplate[]> {
  const templates = await api.get<ReportTemplate[]>("/api/v1/reports/templates", params ?? {});
  return Array.isArray(templates)
    ? templates.map((template) => withExecutionSchema(template))
    : templates;
}

export async function getReportTemplateById(
  id: string,
  clientId?: string,
): Promise<ReportTemplate> {
  const template = await api.get<ReportTemplate>(`/api/v1/reports/templates/${id}`, {
    clientId,
  });
  return withExecutionSchema(template);
}

export async function updateReportTemplate(
  id: string,
  request: UpdateReportTemplateRequest,
): Promise<ReportTemplate> {
  return api.put<ReportTemplate>(`/api/v1/reports/templates/${id}`, request);
}

export async function deleteReportTemplate(id: string): Promise<void> {
  return api.del<void>(`/api/v1/reports/templates/${id}`);
}

export async function getReportTemplateHistory(
  id: string,
  limit?: number,
): Promise<ReportTemplateHistory[]> {
  return api.get<ReportTemplateHistory[]>(
    `/api/v1/reports/templates/${id}/history`,
    { limit },
  );
}

// â   Library Templates                  ”

export async function getLibraryTemplates(params?: {
  datasetType?: ReportDatasetTypeValue;
}): Promise<ReportLibraryTemplate[]> {
  return api.get<ReportLibraryTemplate[]>(
    "/api/v1/reports/templates/library",
    params ?? {},
  );
}

export async function installLibraryTemplate(
  id: string,
  createdBy?: string,
): Promise<ReportTemplate> {
  const params = new URLSearchParams();
  if (createdBy) params.set("createdBy", createdBy);
  const query = params.toString();
  const path = `/api/v1/reports/templates/library/${id}/install${query ? `?${query}` : ""}`;
  return api.post<ReportTemplate>(path);
}

// â   Executions  ”      ”

export async function runReport(
  request: RunReportRequest,
): Promise<RunReportResponse> {
  // Geracao (XLSX de inventarios grandes) pode exceder o timeout default.
  return api.post<RunReportResponse>("/api/v1/reports/run", request, {
    timeoutMs: 0,
  });
}

export async function getReportExecution(
  id: string,
  clientId?: string,
): Promise<ReportExecution> {
  return api.get<ReportExecution>(`/api/v1/reports/executions/${id}`, {
    clientId,
  });
}

export async function getReportExecutions(params?: {
  clientId?: string;
  limit?: number;
}): Promise<ReportExecution[]> {
  return api.get<ReportExecution[]>("/api/v1/reports/executions", params ?? {});
}

export async function previewReport(
  request: PreviewReportRequest,
): Promise<PreviewReportResponse> {
  const previewMode: PreviewMode = request.previewMode ?? "document";

  const res = await apiFetchResponse(`/api/v1/reports/preview`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(request),
    timeoutMs: 0,
  });

  if (!res.ok) {
    const message = await parseErrorMessage(res);
    throw new ApiError(res.status, message);
  }

  const rowCountHeader = res.headers.get("X-Report-RowCount");
  const rowCount = rowCountHeader ? Number(rowCountHeader) : undefined;
  const isPreviewHeader = res.headers.get("X-Report-Preview");

  const base: PreviewReportResponse = {
    mode: previewMode,
    contentType: res.headers.get("Content-Type") ?? "application/octet-stream",
    headers: {
      rowCount: Number.isFinite(rowCount) ? rowCount : undefined,
      title: decodeHeaderValue(res.headers.get("X-Report-Title")),
      format: res.headers.get("X-Report-Format") ?? undefined,
      isPreview: isPreviewHeader === "true",
      disposition: res.headers.get("Content-Disposition"),
    },
  };

  if (previewMode === "html") {
    return {
      ...base,
      html: await res.text(),
    };
  }

  return {
    ...base,
    blob: await res.blob(),
  };
}

function getReportDownloadPath(id: string, clientId?: string): string {
  const params = new URLSearchParams();
  if (clientId) {
    params.set("clientId", clientId);
  }

  const query = params.toString();
  return query
    ? `/api/v1/reports/executions/${id}/download?${query}`
    : `/api/v1/reports/executions/${id}/download`;
}

function parseContentDispositionFileName(
  contentDisposition: string | null,
  fallback: string,
) {
  if (!contentDisposition) return fallback;

  const utf8Match = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1]);
    } catch {
      return utf8Match[1];
    }
  }

  const quotedMatch = contentDisposition.match(/filename="([^"]+)"/i);
  if (quotedMatch?.[1]) return quotedMatch[1];

  const plainMatch = contentDisposition.match(/filename=([^;]+)/i);
  return plainMatch?.[1]?.trim() || fallback;
}

// â   Download Helper                    ”

export interface ReportFileBlobResult {
  blob: Blob;
  contentType: string;
  fileName: string;
}

/**
 * Fetches a completed report execution file as a Blob (for inline viewing or download).
 */
export async function fetchReportFileBlob(
  executionId: string,
  fileName?: string,
  clientId?: string,
): Promise<ReportFileBlobResult> {
  const response = await apiFetchResponse(
    getReportDownloadPath(executionId, clientId),
    {
      method: "GET",
      timeoutMs: 0,
    },
  );

  if (!response.ok) {
    const message = await parseErrorMessage(response);
    throw new ApiError(response.status, message);
  }

  const blob = await response.blob();
  const contentType = response.headers.get("Content-Type") || blob.type || "application/octet-stream";
  const resolvedName = parseContentDispositionFileName(
    response.headers.get("Content-Disposition"),
    fileName ?? `report-${executionId}`,
  );

  return {
    blob,
    contentType,
    fileName: resolvedName,
  };
}

/**
 * Downloads a report file using direct redirect for better browser handling
 */
export async function downloadReportFile(
  executionId: string,
  fileName?: string,
  clientId?: string,
): Promise<void> {
  const { blob, fileName: downloadName } = await fetchReportFileBlob(
    executionId,
    fileName,
    clientId,
  );

  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = downloadName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(blobUrl);
  }, 10_000);
}

// â   Preview (fallback local)          ”

export async function previewReportData(
  datasetType: ReportDatasetType,
  filters?: string,
  limit: number = 10,
  selectedFields?: string[],
): Promise<Record<string, string>[]> {
  const fields = (selectedFields ?? DEFAULT_PREVIEW_FIELDS[datasetType] ?? [])
    .map((field) => field.trim())
    .filter(Boolean);

  if (fields.length === 0) {
    throw new Error("Selecione ao menos um campo para visualizar a previa.");
  }

  const response = await previewReport({
    template: {
      name: "Previa temporaria",
      datasetType,
      defaultFormat: "markdown",
      layoutJson: buildPreviewLayoutJson(fields),
    },
    filtersJson: filters ?? null,
    previewMode: "html",
    responseDisposition: "inline",
    fileName: "preview-dados",
  });

  if (!response.html) {
    return [];
  }

  return parsePreviewHtmlTable(response.html, limit);
}
