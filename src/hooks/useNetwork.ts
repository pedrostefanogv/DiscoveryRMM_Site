import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  networkApi,
  type CreateNetworkCredentialProfileRequest,
  type CreateNetworkDeviceRequest,
  type NetworkDeviceCategory,
  type NetworkDeviceStatus,
  type UpsertSiteProbeConfigRequest,
} from "@/api/network";

const KEYS = {
  all: ["network"] as const,
  probe: (siteId: string) => [...KEYS.all, "probe", siteId] as const,
  credentials: (clientId?: string, siteId?: string) =>
    [...KEYS.all, "credentials", clientId ?? null, siteId ?? null] as const,
  candidates: (siteId: string, status?: string) =>
    [...KEYS.all, "candidates", siteId, status ?? "Pending"] as const,
  devices: (params?: {
    clientId?: string;
    siteId?: string;
    category?: NetworkDeviceCategory | "";
    status?: NetworkDeviceStatus | "";
    search?: string;
  }) => [...KEYS.all, "devices", params ?? {}] as const,
  interfaces: (deviceId: string) => [...KEYS.all, "interfaces", deviceId] as const,
  metrics: (deviceId: string, metricKey?: string, range?: string) =>
    [...KEYS.all, "metrics", deviceId, metricKey ?? null, range ?? "24h"] as const,
  events: (deviceId: string) => [...KEYS.all, "events", deviceId] as const,
};

export function useSiteProbeConfig(siteId?: string) {
  return useQuery({
    queryKey: KEYS.probe(siteId ?? ""),
    queryFn: () => networkApi.getSiteProbeConfig(siteId!),
    enabled: Boolean(siteId),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
}

export function useUpdateSiteProbeConfig(siteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpsertSiteProbeConfigRequest) =>
      networkApi.updateSiteProbeConfig(siteId, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.probe(siteId) }),
  });
}

export function useTriggerNetworkDiscovery() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ siteId, subnets }: { siteId: string; subnets?: string[] }) =>
      networkApi.triggerDiscovery(siteId, subnets),
    onSuccess: (_d, vars) =>
      qc.invalidateQueries({ queryKey: KEYS.candidates(vars.siteId, "Pending") }),
  });
}

export function useNetworkCredentials(clientId?: string, siteId?: string) {
  return useQuery({
    queryKey: KEYS.credentials(clientId, siteId),
    queryFn: () => networkApi.listCredentials(clientId, siteId),
  });
}

export function useCreateNetworkCredential() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateNetworkCredentialProfileRequest) =>
      networkApi.createCredential(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function useDeleteNetworkCredential() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => networkApi.deleteCredential(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function useNetworkCandidates(siteId?: string, status: "Pending" | "Approved" | "Ignored" = "Pending") {
  return useQuery({
    queryKey: KEYS.candidates(siteId ?? "", status),
    queryFn: () => networkApi.listCandidates(siteId!, status),
    enabled: Boolean(siteId),
  });
}

export function useApproveNetworkCandidate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      body,
    }: {
      id: string;
      body?: { name?: string; createCmdbAsset?: boolean; credentialProfileId?: string | null };
    }) => networkApi.approveCandidate(id, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEYS.all });
      qc.invalidateQueries({ queryKey: ["assets"] });
    },
  });
}

export function useIgnoreNetworkCandidate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => networkApi.ignoreCandidate(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function useNetworkDevices(params?: {
  clientId?: string;
  siteId?: string;
  category?: NetworkDeviceCategory | "";
  status?: NetworkDeviceStatus | "";
  search?: string;
}) {
  return useQuery({
    queryKey: KEYS.devices(params),
    queryFn: () => networkApi.listDevices(params),
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
}

export function useCreateNetworkDevice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateNetworkDeviceRequest) => networkApi.createDevice(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function useDeleteNetworkDevice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      input: string | { id: string; linkedAssetAction?: "Retire" | "KeepActive" | "DeleteAsset" },
    ) =>
      typeof input === "string"
        ? networkApi.deleteDevice(input)
        : networkApi.deleteDevice(input.id, input.linkedAssetAction),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEYS.all });
      qc.invalidateQueries({ queryKey: ["assets"] });
    },
  });
}

export function useNetworkDeviceInterfaces(deviceId?: string) {
  return useQuery({
    queryKey: KEYS.interfaces(deviceId ?? ""),
    queryFn: () => networkApi.listInterfaces(deviceId!),
    enabled: Boolean(deviceId),
  });
}

export function useToggleInterfaceMonitor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      deviceId,
      interfaceId,
      isMonitored,
    }: {
      deviceId: string;
      interfaceId: string;
      isMonitored: boolean;
    }) => networkApi.toggleInterfaceMonitor(deviceId, interfaceId, isMonitored),
    onSuccess: (_d, vars) =>
      qc.invalidateQueries({ queryKey: KEYS.interfaces(vars.deviceId) }),
  });
}

export function useNetworkDeviceMetrics(deviceId?: string, metricKey?: string, range: "24h" | "7d" | "30d" = "24h") {
  return useQuery({
    queryKey: KEYS.metrics(deviceId ?? "", metricKey, range),
    queryFn: () => networkApi.listMetrics(deviceId!, { metricKey, range }),
    enabled: Boolean(deviceId),
  });
}

export function useNetworkDeviceEvents(deviceId?: string) {
  return useQuery({
    queryKey: KEYS.events(deviceId ?? ""),
    queryFn: () => networkApi.listEvents(deviceId!),
    enabled: Boolean(deviceId),
  });
}
