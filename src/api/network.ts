import { api } from "./client";

const BASE = "/api/v1/network";

export type NetworkDeviceCategory =
  | "Firewall"
  | "Switch"
  | "AccessPoint"
  | "Printer"
  | "Ups"
  | "Hypervisor"
  | "Camera"
  | "ServerAgentless"
  | "Other";

export type NetworkDeviceStatus = "Online" | "Warning" | "Critical" | "Offline" | "Unknown";

export type NetworkProtocol = "SnmpV3" | "SnmpV2c";

export interface SiteNetworkProbeConfig {
  siteId: string;
  siteName?: string | null;
  primaryAgentId?: string | null;
  primaryAgentHostname?: string | null;
  primaryAgentOs?: string | null;
  primaryAgentOnline?: boolean;
  backupAgentId?: string | null;
  backupAgentHostname?: string | null;
  backupAgentOs?: string | null;
  backupAgentOnline?: boolean;
  activeAgentId?: string | null;
  activeAgentHostname?: string | null;
  activeLeaseExpiresAt?: string | null;
  allowedSubnetsJson: string;
  allowCgnatOverride: boolean;
  discoveryScheduleCron?: string | null;
  defaultPollIntervalSeconds: number;
  gatewayDeviceId?: string | null;
  updatedAt?: string;
}

export interface UpsertSiteProbeConfigRequest {
  primaryAgentId?: string | null;
  backupAgentId?: string | null;
  allowedSubnetsJson: string;
  allowCgnatOverride: boolean;
  discoveryScheduleCron?: string | null;
  defaultPollIntervalSeconds: number;
  gatewayDeviceId?: string | null;
}

export interface NetworkCredentialProfile {
  id: string;
  clientId: string;
  siteId?: string | null;
  name: string;
  protocol: NetworkProtocol;
  snmpPort: number;
  v3Username?: string | null;
  v3SecurityLevel?: "AuthPriv" | "AuthNoPriv" | null;
  v3AuthProtocol?: "SHA256" | "SHA512" | "SHA" | null;
  v3PrivProtocol?: "AES256" | "AES128" | null;
  createdAt: string;
}

export interface CreateNetworkCredentialProfileRequest {
  clientId: string;
  siteId?: string | null;
  name: string;
  protocol: NetworkProtocol;
  snmpPort: number;
  v2cCommunity?: string | null;
  v3Username?: string | null;
  v3SecurityLevel?: "AuthPriv" | "AuthNoPriv" | null;
  v3AuthProtocol?: "SHA256" | "SHA512" | "SHA" | null;
  v3AuthPassphrase?: string | null;
  v3PrivProtocol?: "AES256" | "AES128" | null;
  v3PrivPassphrase?: string | null;
}

export interface NetworkDiscoveryCandidate {
  id: string;
  siteId: string;
  ipAddress: string;
  macAddress?: string | null;
  hostname?: string | null;
  vendor?: string | null;
  sysObjectId?: string | null;
  sysDescr?: string | null;
  detectedCategory: NetworkDeviceCategory;
  openPortsJson?: string | null;
  snmpReachable: boolean;
  matchedCredentialId?: string | null;
  status: "Pending" | "Approved" | "Ignored";
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface NetworkDeviceSummary {
  tonerCyan?: number | null;
  tonerMagenta?: number | null;
  tonerYellow?: number | null;
  tonerBlack?: number | null;
  pageCount?: number | null;
  upsStatus?: string | null;
  batteryPercent?: number | null;
  runtimeMinutes?: number | null;
  outputLoadPercent?: number | null;
  cpuPercent?: number | null;
  ramPercent?: number | null;
  temperatureC?: number | null;
  [key: string]: unknown;
}

export interface NetworkDevice {
  id: string;
  clientId: string;
  clientName?: string | null;
  siteId: string;
  siteName?: string | null;
  name: string;
  ipAddress: string;
  macAddress?: string | null;
  category: NetworkDeviceCategory;
  vendor?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  firmwareVersion?: string | null;
  profileKey: string;
  credentialProfileId?: string | null;
  parentDeviceId?: string | null;
  pollIntervalSeconds: number;
  icmpEnabled: boolean;
  tcpPortsJson?: string | null;
  isEnabled: boolean;
  status: NetworkDeviceStatus;
  lastSeenAt?: string | null;
  lastLatencyMs?: number | null;
  packetLossPct?: number | null;
  uptimeSeconds?: number | null;
  consecutiveFailures: number;
  autoTicketEnabled: boolean;
  summaryJson?: string | null;
  summary?: NetworkDeviceSummary | null;
}

export interface CreateNetworkDeviceRequest {
  clientId: string;
  siteId: string;
  name: string;
  ipAddress: string;
  macAddress?: string | null;
  category: NetworkDeviceCategory;
  vendor?: string | null;
  model?: string | null;
  profileKey: string;
  credentialProfileId?: string | null;
  parentDeviceId?: string | null;
  pollIntervalSeconds?: number;
  icmpEnabled?: boolean;
  tcpPortsJson?: string | null;
  autoTicketEnabled?: boolean;
}

export interface NetworkDeviceInterface {
  id: string;
  networkDeviceId: string;
  ifIndex: number;
  name: string;
  alias?: string | null;
  macAddress?: string | null;
  speedMbps?: number | null;
  adminStatus?: string | null;
  operStatus?: string | null;
  isMonitored: boolean;
  isUplink: boolean;
  lastInBps?: number | null;
  lastOutBps?: number | null;
  lastErrorsIn?: number | null;
  lastErrorsOut?: number | null;
}

export interface NetworkMetricPoint {
  collectedAt: string;
  metricKey: string;
  value: number;
  interfaceIndex?: number | null;
  minVal?: number | null;
  maxVal?: number | null;
}

export interface NetworkDeviceEvent {
  id: string;
  networkDeviceId: string;
  severity: "Info" | "Warning" | "Critical";
  eventType: string;
  message: string;
  createdAt: string;
}

export function parseDeviceSummary(device: NetworkDevice): NetworkDeviceSummary {
  if (device.summary) return device.summary;
  if (!device.summaryJson) return {};
  try {
    return JSON.parse(device.summaryJson) as NetworkDeviceSummary;
  } catch {
    return {};
  }
}

export const networkApi = {
  getSiteProbeConfig: (siteId: string) =>
    api.get<SiteNetworkProbeConfig>(`${BASE}/sites/${encodeURIComponent(siteId)}/probe`),

  updateSiteProbeConfig: (siteId: string, body: UpsertSiteProbeConfigRequest) =>
    api.put<SiteNetworkProbeConfig>(`${BASE}/sites/${encodeURIComponent(siteId)}/probe`, body),

  triggerDiscovery: (siteId: string, subnets?: string[]) =>
    api.post<{ queued: boolean; message?: string }>(
      `${BASE}/sites/${encodeURIComponent(siteId)}/discover`,
      { subnets },
    ),

  listCredentials: (clientId?: string, siteId?: string) =>
    api.get<NetworkCredentialProfile[]>(`${BASE}/credentials`, { clientId, siteId }),

  createCredential: (body: CreateNetworkCredentialProfileRequest) =>
    api.post<NetworkCredentialProfile>(`${BASE}/credentials`, body),

  deleteCredential: (id: string) =>
    api.del<void>(`${BASE}/credentials/${encodeURIComponent(id)}`),

  listCandidates: (siteId: string, status?: "Pending" | "Approved" | "Ignored") =>
    api.get<NetworkDiscoveryCandidate[]>(
      `${BASE}/sites/${encodeURIComponent(siteId)}/candidates`,
      { status },
    ),

  approveCandidate: async (
    id: string,
    body?: { name?: string; createCmdbAsset?: boolean; credentialProfileId?: string | null },
  ): Promise<{ device: NetworkDevice; assetId?: string | null }> => {
    const res = await api.post<NetworkDevice | { device: NetworkDevice; assetId?: string | null }>(
      `${BASE}/candidates/${encodeURIComponent(id)}/approve`,
      body ?? {},
    );
    if (res && typeof res === "object" && "device" in res) {
      return res;
    }
    return { device: res as NetworkDevice, assetId: null };
  },

  ignoreCandidate: (id: string) =>
    api.post<void>(`${BASE}/candidates/${encodeURIComponent(id)}/ignore`),

  listDevices: (params?: {
    clientId?: string;
    siteId?: string;
    category?: NetworkDeviceCategory | "";
    status?: NetworkDeviceStatus | "";
    search?: string;
  }) =>
    api.get<NetworkDevice[]>(`${BASE}/devices`, {
      clientId: params?.clientId,
      siteId: params?.siteId,
      category: params?.category || undefined,
      status: params?.status || undefined,
      search: params?.search || undefined,
    }),

  createDevice: (body: CreateNetworkDeviceRequest) =>
    api.post<NetworkDevice>(`${BASE}/devices`, body),

  updateDevice: (id: string, body: Partial<CreateNetworkDeviceRequest> & { isEnabled?: boolean }) =>
    api.put<NetworkDevice>(`${BASE}/devices/${encodeURIComponent(id)}`, body),

  deleteDevice: (id: string, linkedAssetAction?: "Retire" | "KeepActive" | "DeleteAsset") => {
    const query = linkedAssetAction ? `?linkedAssetAction=${encodeURIComponent(linkedAssetAction)}` : "";
    return api.del<void>(`${BASE}/devices/${encodeURIComponent(id)}${query}`);
  },

  listInterfaces: (deviceId: string) =>
    api.get<NetworkDeviceInterface[]>(`${BASE}/devices/${encodeURIComponent(deviceId)}/interfaces`),

  toggleInterfaceMonitor: (deviceId: string, ifIndex: number | string, isMonitored: boolean, isUplink?: boolean) =>
    api.patch<NetworkDeviceInterface>(
      `${BASE}/devices/${encodeURIComponent(deviceId)}/interfaces/${encodeURIComponent(String(ifIndex))}`,
      { isMonitored, isUplink },
    ),

  listMetrics: (deviceId: string, params?: { metricKey?: string; range?: "24h" | "7d" | "30d" }) => {
    const hours = params?.range === "30d" ? 720 : params?.range === "7d" ? 168 : 24;
    return api.get<NetworkMetricPoint[]>(`${BASE}/devices/${encodeURIComponent(deviceId)}/metrics`, {
      metricKey: params?.metricKey,
      hours,
    });
  },

  listEvents: (deviceId: string, limit = 30) =>
    api.get<NetworkDeviceEvent[]>(`${BASE}/devices/${encodeURIComponent(deviceId)}/events`, {
      limit,
    }),
};
