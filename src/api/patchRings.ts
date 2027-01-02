import { api } from "./client";

const BASE = "/api/v1/patches/rings";

export type PatchRingScopeType = "Global" | "Client" | "Site";

export type PatchRingRolloutStatus =
  | "Pending"
  | "Deploying"
  | "Soaking"
  | "AwaitingManualGate"
  | "Promoted"
  | "PausedByHealth"
  | "PausedByOperator"
  | "Killed";

export type PatchRingSource = "os" | "winget";

export type PatchRingRebootPolicy = "Never" | "Notify" | "MaintenanceWindow";

export interface PatchRing {
  id: string;
  scopeType: PatchRingScopeType;
  clientId?: string | null;
  siteId?: string | null;
  name: string;
  ringOrder: number;
  isDefault: boolean;
  deferralDays: number;
  soakHours: number;
  maxFailureRatePercent: number;
  postRebootOfflineMinutes: number;
  autoPauseOnBreach: boolean;
  requireManualPromotion: boolean;
  maintenanceWindowOverrideJson?: string | null;
  rebootPolicyOverride?: PatchRingRebootPolicy | null;
  autoAssignLabelId?: string | null;
  autoAssignLabelName?: string | null;
  isActive: boolean;
  agentCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface UpsertPatchRingRequest {
  scopeType: PatchRingScopeType;
  clientId?: string | null;
  siteId?: string | null;
  name: string;
  ringOrder: number;
  isDefault?: boolean;
  deferralDays: number;
  soakHours: number;
  maxFailureRatePercent: number;
  postRebootOfflineMinutes: number;
  autoPauseOnBreach: boolean;
  requireManualPromotion: boolean;
  maintenanceWindowOverrideJson?: string | null;
  rebootPolicyOverride?: PatchRingRebootPolicy | null;
  autoAssignLabelId?: string | null;
  isActive: boolean;
}

export interface PatchRingRollout {
  id: string;
  scopeType: PatchRingScopeType;
  clientId?: string | null;
  siteId?: string | null;
  groupKey: string;
  title?: string | null;
  source: PatchRingSource;
  currentRingId: string;
  currentRingName?: string | null;
  currentRingOrder?: number;
  status: PatchRingRolloutStatus;
  soakStartedAt?: string | null;
  soakEndsAt?: string | null;
  eligibleAgents: number;
  succeededAgents: number;
  failedAgents: number;
  offlinePostRebootAgents: number;
  pauseReason?: string | null;
  updatedBy?: string | null;
  updatedAt: string;
}

export interface PatchRingRolloutAudit {
  id: string;
  rolloutId: string;
  groupKey: string;
  action: string;
  fromStatus?: string | null;
  toStatus?: string | null;
  reason?: string | null;
  actorUserId?: string | null;
  actorName?: string | null;
  remoteIp?: string | null;
  createdAt: string;
}

export interface PatchPackagePin {
  id: string;
  scopeType: PatchRingScopeType;
  clientId?: string | null;
  siteId?: string | null;
  agentId?: string | null;
  packageId: string;
  pinnedVersion?: string | null;
  reason?: string | null;
  createdBy?: string | null;
  createdAt: string;
}

export interface CreatePatchPackagePinRequest {
  scopeType: PatchRingScopeType;
  clientId?: string | null;
  siteId?: string | null;
  agentId?: string | null;
  packageId: string;
  pinnedVersion?: string | null;
  reason?: string | null;
}

export interface AssignAgentsToRingRequest {
  agentIds: string[];
  ringId: string | null;
  manualOverride?: boolean;
}

export interface RolloutActionRequest {
  reason: string;
  targetRingId?: string | null;
}

export interface KillSwitchRequest {
  groupKey: string;
  scopeType?: PatchRingScopeType;
  clientId?: string | null;
  siteId?: string | null;
  reason: string;
}

export const patchRingsApi = {
  list: (params?: { scopeType?: PatchRingScopeType; clientId?: string; siteId?: string }) =>
    api.get<PatchRing[]>(BASE, {
      scopeType: params?.scopeType,
      clientId: params?.clientId,
      siteId: params?.siteId,
    }),

  create: (body: UpsertPatchRingRequest) => api.post<PatchRing>(BASE, body),

  update: (id: string, body: Partial<UpsertPatchRingRequest>) =>
    api.put<PatchRing>(`${BASE}/${encodeURIComponent(id)}`, body),

  delete: (id: string) => api.del<void>(`${BASE}/${encodeURIComponent(id)}`),

  assignAgents: (body: AssignAgentsToRingRequest) =>
    api.post<{ updated: number }>(`${BASE}/assign-agents`, body),

  rollouts: (params?: {
    scopeType?: PatchRingScopeType;
    clientId?: string;
    siteId?: string;
    source?: PatchRingSource | "";
    status?: PatchRingRolloutStatus | "";
  }) =>
    api.get<PatchRingRollout[]>(`${BASE}/rollouts`, {
      scopeType: params?.scopeType,
      clientId: params?.clientId,
      siteId: params?.siteId,
      source: params?.source || undefined,
      status: params?.status || undefined,
    }),

  rolloutAudits: (params?: { rolloutId?: string; limit?: number }) =>
    api.get<PatchRingRolloutAudit[]>(`${BASE}/rollouts/audits`, {
      rolloutId: params?.rolloutId,
      limit: params?.limit,
    }),

  promoteRollout: (id: string, body: RolloutActionRequest) =>
    api.post<PatchRingRollout>(`${BASE}/rollouts/${encodeURIComponent(id)}/promote`, body),

  pauseRollout: (id: string, body: RolloutActionRequest) =>
    api.post<PatchRingRollout>(`${BASE}/rollouts/${encodeURIComponent(id)}/pause`, body),

  resumeRollout: (id: string, body: RolloutActionRequest) =>
    api.post<PatchRingRollout>(`${BASE}/rollouts/${encodeURIComponent(id)}/resume`, body),

  killSwitch: (body: KillSwitchRequest) =>
    api.post<PatchRingRollout | { affectedRollouts: number }>(`${BASE}/kill-switch`, body),

  listPins: (params?: { scopeType?: PatchRingScopeType; clientId?: string; siteId?: string }) =>
    api.get<PatchPackagePin[]>(`${BASE}/pins`, {
      scopeType: params?.scopeType,
      clientId: params?.clientId,
      siteId: params?.siteId,
    }),

  createPin: (body: CreatePatchPackagePinRequest) =>
    api.post<PatchPackagePin>(`${BASE}/pins`, body),

  deletePin: (id: string) =>
    api.del<void>(`${BASE}/pins/${encodeURIComponent(id)}`),
};
