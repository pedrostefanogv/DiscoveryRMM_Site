import { ApiError, apiFetchResponse, parseErrorMessage } from "./client";

// ── Service Board (GET /api/v1/dashboard/service-board) ──────────────────

export type ServiceBoardItemKind = "ticket" | "automation" | "patch" | "alert";

export type ServiceBoardLens =
  | ""
  | "all"
  | "mine"
  | "unassigned"
  | "my_departments"
  | "sla_risk"
  | "ai_escalated"
  | "paused"
  | "without_worklog";

export type ServiceBoardSlaStatus = "breached" | "at_risk" | "paused" | "ok";

export interface ServiceBoardCountsDto {
  ticket: number;
  automation: number;
  patch: number;
  alert: number;
}

export interface ServiceBoardKpisDto {
  slaBreached: number;
  slaAtRisk: number;
  unassigned: number;
  aiEscalated: number;
  mine: number;
  myDepartments: number;
  paused: number;
  withoutWorklog: number;
}

export interface ServiceBoardDepartmentHealthDto {
  departmentId: string | null;
  departmentName: string;
  canExecuteOnMachines: boolean;
  openCount: number;
  slaBreachedCount: number;
  unassignedCount: number;
  withoutWorklogCount: number;
}

export interface ServiceBoardManagerSummaryDto {
  slaComplianceRatePct: number;
  openTicketsCount: number;
  slaBreachedCount: number;
  ticketsWithoutWorklogCount: number;
  aiEscalatedOpenCount: number;
  aiEscalatedResolvedLast30dCount: number;
  departments: ServiceBoardDepartmentHealthDto[];
}

export interface ServiceBoardItemDto {
  kind: ServiceBoardItemKind;
  id: string;
  title: string;
  status: string;
  priority: string | null;
  /** Idade em horas (fracionária). 0 quando não disponível (ex.: patch antigo sem FirstSeenAt). */
  ageHours: number;
  clientId?: string | null;
  clientName?: string | null;
  siteId?: string | null;
  siteName?: string | null;
  deepLink: string;
  shortCode?: string | null;
  resourceType?: string | null;
  resourceId?: string | null;
  workflowStateId?: string | null;
  workflowStateName?: string | null;
  workflowStateColor?: string | null;
  isSlaPaused?: boolean;
  departmentId?: string | null;
  departmentName?: string | null;
  assignedToUserId?: string | null;
  assignedToName?: string | null;
  requesterName?: string | null;
  agentId?: string | null;
  agentName?: string | null;
  slaDueAtUtc?: string | null;
  slaFirstResponseDueAtUtc?: string | null;
  slaStatus?: ServiceBoardSlaStatus | null;
  isAiEscalated?: boolean;
  canTreat?: boolean;
  canExecuteOnMachines?: boolean;
  hasWorklog?: boolean;
  updatedAtUtc?: string | null;
}

export interface ServiceBoardDto {
  generatedAtUtc: string;
  counts: ServiceBoardCountsDto;
  items: ServiceBoardItemDto[];
  allowedKinds?: ServiceBoardItemKind[];
  filteredTotal?: number;
  page?: number;
  pageSize?: number;
  kpis?: ServiceBoardKpisDto | null;
  managerSummary?: ServiceBoardManagerSummaryDto | null;
  eTag?: string | null;
}

export interface ServiceBoardParams {
  clientId?: string;
  siteId?: string;
  departmentId?: string;
  assignedToUserId?: string;
  lens?: ServiceBoardLens;
  kinds?: string;
  severity?: string;
  slaStatus?: string;
  search?: string;
  page?: number;
  limit?: number;
  includeManagerMetrics?: boolean;
}

const etagCache = new Map<string, { etag: string; data: ServiceBoardDto }>();

function buildCacheKey(params: ServiceBoardParams): string {
  return JSON.stringify({
    clientId: params.clientId ?? null,
    siteId: params.siteId ?? null,
    departmentId: params.departmentId ?? null,
    assignedToUserId: params.assignedToUserId ?? null,
    lens: params.lens ?? null,
    kinds: params.kinds ?? null,
    severity: params.severity ?? null,
    slaStatus: params.slaStatus ?? null,
    search: params.search ?? null,
    page: params.page ?? 1,
    limit: params.limit ?? 50,
    includeManagerMetrics: params.includeManagerMetrics ?? false,
  });
}

function buildQueryString(params: Record<string, unknown>): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    sp.set(key, String(value));
  }
  const str = sp.toString();
  return str ? `?${str}` : "";
}

export const serviceBoardApi = {
  get: async (params: ServiceBoardParams = {}): Promise<ServiceBoardDto> => {
    const queryString = buildQueryString({
      clientId: params.clientId,
      siteId: params.siteId,
      departmentId: params.departmentId,
      assignedToUserId: params.assignedToUserId,
      lens: params.lens && params.lens !== "all" ? params.lens : undefined,
      kinds: params.kinds,
      severity: params.severity,
      slaStatus: params.slaStatus,
      search: params.search,
      page: params.page && params.page > 1 ? params.page : undefined,
      limit: params.limit,
      includeManagerMetrics: params.includeManagerMetrics ? true : undefined,
    });

    const cacheKey = buildCacheKey(params);
    const cached = etagCache.get(cacheKey);
    const headers: Record<string, string> = {};
    if (cached?.etag) {
      headers["If-None-Match"] = cached.etag;
    }

    const response = await apiFetchResponse(`/api/v1/dashboard/service-board${queryString}`, {
      method: "GET",
      headers,
    });

    if (response.status === 304 && cached) {
      return cached.data;
    }

    if (!response.ok) {
      const message = await parseErrorMessage(response);
      throw new ApiError(response.status, message);
    }

    const data = (await response.json()) as ServiceBoardDto;
    const responseEtag = response.headers.get("etag") ?? data.eTag ?? null;
    if (responseEtag) {
      etagCache.set(cacheKey, { etag: responseEtag, data });
    }
    return data;
  },

  clearCache: () => {
    etagCache.clear();
  },
};
