import { api } from "./client";
import type {
  Site,
  SiteWithClient,
  CreateSiteRequest,
  UpdateSiteRequest,
  SiteRestartRequest,
  SiteShutdownRequest,
  SiteFanoutResponseDto,
  SiteWakeOnLanResponse,
} from "./types";

export const sitesApi = {
  list: (clientId: string, includeInactive = false) =>
    api.get<Site[]>(`/api/v1/clients/${clientId}/sites`, { includeInactive }),

  /** Lista global (escopada pelas permissões do usuário) — evita N+1 por cliente. */
  listAll: (includeInactive = false) =>
    api.get<SiteWithClient[]>("/api/v1/sites", { includeInactive }),

  get: (clientId: string, id: string) =>
    api.get<Site>(`/api/v1/clients/${clientId}/sites/${id}`),

  create: (clientId: string, data: CreateSiteRequest) =>
    api.post<Site>(`/api/v1/clients/${clientId}/sites`, data),

  update: (clientId: string, id: string, data: UpdateSiteRequest) =>
    api.put<Site>(`/api/v1/clients/${clientId}/sites/${id}`, data),

  delete: (clientId: string, id: string) =>
    api.del<void>(`/api/v1/clients/${clientId}/sites/${id}`),

  // ── Power management (todos os agentes do site) ─────
  restartSite: (clientId: string, siteId: string, data: SiteRestartRequest) =>
    api.post<SiteFanoutResponseDto>(`/api/v1/clients/${clientId}/sites/${siteId}/power/restart`, data),

  shutdownSite: (clientId: string, siteId: string, data: SiteShutdownRequest) =>
    api.post<SiteFanoutResponseDto>(`/api/v1/clients/${clientId}/sites/${siteId}/power/shutdown`, data),

  wakeOnLanSite: (clientId: string, siteId: string) =>
    api.post<SiteWakeOnLanResponse>(`/api/v1/clients/${clientId}/sites/${siteId}/power/wake-on-lan`),

  setMaintenance: (siteId: string, data: { enabled: boolean; reason?: string | null; untilUtc?: string | null }) =>
    api.patch<{
      affectedCount: number;
      agentIds: string[];
      maintenanceEnabled: boolean;
      changedAtUtc: string;
      untilUtc?: string | null;
      reason?: string | null;
    }>(`/api/v1/sites/${siteId}/maintenance`, data),
};
