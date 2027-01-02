import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  patchRingsApi,
  type AssignAgentsToRingRequest,
  type CreatePatchPackagePinRequest,
  type KillSwitchRequest,
  type PatchRingRolloutStatus,
  type PatchRingScopeType,
  type PatchRingSource,
  type RolloutActionRequest,
  type UpsertPatchRingRequest,
} from "@/api/patchRings";

const KEYS = {
  all: ["patchRings"] as const,
  list: (scopeType?: PatchRingScopeType, clientId?: string, siteId?: string) =>
    [...KEYS.all, "list", scopeType ?? "Global", clientId ?? null, siteId ?? null] as const,
  rollouts: (
    scopeType?: PatchRingScopeType,
    clientId?: string,
    siteId?: string,
    source?: PatchRingSource | "",
    status?: PatchRingRolloutStatus | "",
  ) =>
    [
      ...KEYS.all,
      "rollouts",
      scopeType ?? "Global",
      clientId ?? null,
      siteId ?? null,
      source ?? "",
      status ?? "",
    ] as const,
  audits: (rolloutId?: string) => [...KEYS.all, "audits", rolloutId ?? null] as const,
  pins: (scopeType?: PatchRingScopeType, clientId?: string, siteId?: string) =>
    [...KEYS.all, "pins", scopeType ?? "Global", clientId ?? null, siteId ?? null] as const,
};

export function usePatchRings(
  params?: {
    scopeType?: PatchRingScopeType;
    clientId?: string;
    siteId?: string;
  },
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: KEYS.list(params?.scopeType, params?.clientId, params?.siteId),
    queryFn: () => patchRingsApi.list(params),
    enabled: options?.enabled ?? true,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
}

export function useCreatePatchRing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpsertPatchRingRequest) => patchRingsApi.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function useUpdatePatchRing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<UpsertPatchRingRequest> }) =>
      patchRingsApi.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function useDeletePatchRing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => patchRingsApi.delete(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function useAssignAgentsToRing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AssignAgentsToRingRequest) => patchRingsApi.assignAgents(body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEYS.all });
      qc.invalidateQueries({ queryKey: ["agents"] });
    },
  });
}

export function usePatchRingRollouts(params?: {
  scopeType?: PatchRingScopeType;
  clientId?: string;
  siteId?: string;
  source?: PatchRingSource | "";
  status?: PatchRingRolloutStatus | "";
}) {
  return useQuery({
    queryKey: KEYS.rollouts(
      params?.scopeType,
      params?.clientId,
      params?.siteId,
      params?.source,
      params?.status,
    ),
    queryFn: () => patchRingsApi.rollouts(params),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
}

export function usePatchRingRolloutAudits(rolloutId?: string, limit = 30) {
  return useQuery({
    queryKey: KEYS.audits(rolloutId),
    queryFn: () => patchRingsApi.rolloutAudits({ rolloutId, limit }),
  });
}

export function usePromotePatchRollout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: RolloutActionRequest }) =>
      patchRingsApi.promoteRollout(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function usePausePatchRollout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: RolloutActionRequest }) =>
      patchRingsApi.pauseRollout(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function useResumePatchRollout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: RolloutActionRequest }) =>
      patchRingsApi.resumeRollout(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function usePatchKillSwitch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: KillSwitchRequest) => patchRingsApi.killSwitch(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function usePatchPackagePins(params?: {
  scopeType?: PatchRingScopeType;
  clientId?: string;
  siteId?: string;
}) {
  return useQuery({
    queryKey: KEYS.pins(params?.scopeType, params?.clientId, params?.siteId),
    queryFn: () => patchRingsApi.listPins(params),
  });
}

export function useCreatePatchPackagePin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreatePatchPackagePinRequest) => patchRingsApi.createPin(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function useDeletePatchPackagePin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => patchRingsApi.deletePin(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}
