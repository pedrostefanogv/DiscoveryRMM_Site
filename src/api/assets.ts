import { api } from "./client";

const BASE = "/api/v1/assets";
const PUBLIC_BASE = "/api/v1/public/assets/qr";

export type AssetCategory =
  | "Workstation"
  | "ServerHardware"
  | "Monitor"
  | "Mobile"
  | "Peripheral"
  | "Firewall"
  | "Switch"
  | "AccessPoint"
  | "Printer"
  | "Ups"
  | "Hypervisor"
  | "LicenseM365"
  | "LicenseSoftware"
  | "Domain"
  | "SslCertificate"
  | "IspContract"
  | "Warranty"
  | "NetworkHardware"
  | "Furniture"
  | "Other"
  | (string & {});

export type AssetStatus = "Active" | "InStock" | "Maintenance" | "Retired" | "Lost";

export type AssetQrPublicMode = "AuthenticatedOnly" | "PublicMinimalTicket";
export type AssetOrigin = "manual" | "agent" | "network";
export type AssetTagFormat = "Sequential" | "RandomCode";
export type AssetOnSourceDeletePolicy = "Ask" | "Retire" | "KeepActive" | "DeleteAsset";
export type LinkedAssetDeleteAction = "Retire" | "KeepActive" | "DeleteAsset";

export interface AssetCategoryRecord {
  id: string;
  clientId?: string | null;
  key: string;
  name: string;
  defaultPrefix: string;
  icon?: string | null;
  isSystem: boolean;
  isActive: boolean;
  displayOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface UpsertAssetCategoryRequest {
  clientId?: string | null;
  key: string;
  name: string;
  defaultPrefix: string;
  icon?: string | null;
  isActive?: boolean;
  displayOrder?: number;
}

export interface AssetUntaggedSummary {
  untaggedAgents: number;
  untaggedNetworkDevices: number;
}

export interface AssetSyncManagedRequest {
  clientId: string;
  includeAgents: boolean;
  includeNetworkDevices: boolean;
}

export interface AssetSyncManagedResult {
  createdAgents: number;
  createdNetworkDevices: number;
  createdAssets: Asset[];
}

export interface Asset {
  id: string;
  clientId: string;
  clientName?: string | null;
  siteId?: string | null;
  siteName?: string | null;
  assetTag: string;
  qrToken: string;
  name: string;
  category: AssetCategory;
  status: AssetStatus;
  manufacturer?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  assignedToName?: string | null;
  assignedClientUserId?: string | null;
  purchaseDate?: string | null;
  purchaseCost?: number | null;
  warrantyExpiresAt?: string | null;
  expiresAt?: string | null;
  alertDaysJson?: string | null;
  autoTicketOnExpiry: boolean;
  agentId?: string | null;
  agentHostname?: string | null;
  networkDeviceId?: string | null;
  networkDeviceName?: string | null;
  notes?: string | null;
  metadataJson?: string | null;
  origin?: AssetOrigin | null;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertAssetRequest {
  clientId: string;
  siteId?: string | null;
  assetTag: string;
  name: string;
  category: AssetCategory;
  status: AssetStatus;
  manufacturer?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  assignedToName?: string | null;
  assignedClientUserId?: string | null;
  purchaseDate?: string | null;
  purchaseCost?: number | null;
  warrantyExpiresAt?: string | null;
  expiresAt?: string | null;
  alertDaysJson?: string | null;
  autoTicketOnExpiry?: boolean;
  agentId?: string | null;
  networkDeviceId?: string | null;
  notes?: string | null;
  metadataJson?: string | null;
}

export interface AssetExpiringSummary {
  totalAssets?: number;
  expiringIn7Days: number;
  expiringIn30Days: number;
  expiringIn60Days: number;
  expired: number;
}

export interface PublicAssetQrResponse {
  mode: "login_required" | "public_ticket";
  branding?: {
    companyName?: string | null;
    logoUrl?: string | null;
    primaryColor?: string | null;
  } | null;
  assetCodeDisplay?: string | null;
}

export interface PublicAssetQrTicketRequest {
  requesterName: string;
  requesterEmail: string;
  title: string;
  description: string;
}

export const assetsApi = {
  list: (params?: {
    clientId?: string;
    siteId?: string;
    category?: AssetCategory | string;
    status?: AssetStatus | "";
    origin?: AssetOrigin | "";
    search?: string;
    expiringWithinDays?: number;
  }) =>
    api.get<Asset[]>(BASE, {
      clientId: params?.clientId,
      siteId: params?.siteId,
      category: params?.category || undefined,
      status: params?.status || undefined,
      origin: params?.origin || undefined,
      search: params?.search || undefined,
      expiringInDays: params?.expiringWithinDays,
    }),

  getById: async (id: string): Promise<Asset> => {
    const res = await api.get<Asset | { asset: Asset; ticketLinks?: unknown[] }>(
      `${BASE}/${encodeURIComponent(id)}`,
    );
    return res && typeof res === "object" && "asset" in res ? res.asset : (res as Asset);
  },

  getByQrToken: (token: string) =>
    api.get<Asset>(`${BASE}/by-qr/${encodeURIComponent(token)}`),

  create: (body: UpsertAssetRequest) => api.post<Asset>(BASE, body),

  update: (id: string, body: Partial<UpsertAssetRequest>) =>
    api.put<Asset>(`${BASE}/${encodeURIComponent(id)}`, body),

  delete: (id: string) => api.del<void>(`${BASE}/${encodeURIComponent(id)}`),

  rotateQrToken: (id: string) =>
    api.post<{ qrToken: string }>(`${BASE}/${encodeURIComponent(id)}/rotate-qr`),

  linkTicket: (assetId: string, ticketId: string) =>
    api.post<void>(`${BASE}/${encodeURIComponent(assetId)}/tickets`, { ticketId }),

  unlinkTicket: (assetId: string, ticketId: string) =>
    api.del<void>(`${BASE}/${encodeURIComponent(assetId)}/tickets/${encodeURIComponent(ticketId)}`),

  summary: async (params?: { clientId?: string; siteId?: string }): Promise<AssetExpiringSummary> => {
    const raw = await api.get<{
      totalAssets?: number;
      expired?: number;
      expiringIn7Days?: number;
      expiringIn30Days?: number;
      expiringIn60Days?: number;
      dueIn7Days?: number;
      dueIn30Days?: number;
      dueIn60Days?: number;
    }>(`${BASE}/expirations/summary`, {
      clientId: params?.clientId,
      siteId: params?.siteId,
    });
    return {
      totalAssets: raw?.totalAssets,
      expired: raw?.expired ?? 0,
      expiringIn7Days: raw?.expiringIn7Days ?? raw?.dueIn7Days ?? 0,
      expiringIn30Days: raw?.expiringIn30Days ?? raw?.dueIn30Days ?? 0,
      expiringIn60Days: raw?.expiringIn60Days ?? raw?.dueIn60Days ?? 0,
    };
  },

  publicQrResolve: (token: string) =>
    api.get<PublicAssetQrResponse>(`${PUBLIC_BASE}/${encodeURIComponent(token)}`, undefined, {
      auth: false,
    }),

  publicQrCreateTicket: (token: string, body: PublicAssetQrTicketRequest) =>
    api.post<{ ticketId?: string; ticketNumber?: string; assetCodeDisplay?: string; message?: string }>(
      `${PUBLIC_BASE}/${encodeURIComponent(token)}/ticket`,
      body,
      { auth: false },
    ),

  listCategories: (clientId?: string) =>
    api.get<AssetCategoryRecord[]>(`${BASE}/categories`, { clientId }),

  createCategory: (body: UpsertAssetCategoryRequest) =>
    api.post<AssetCategoryRecord>(`${BASE}/categories`, body),

  updateCategory: (id: string, body: Partial<UpsertAssetCategoryRequest>) =>
    api.put<AssetCategoryRecord>(`${BASE}/categories/${encodeURIComponent(id)}`, body),

  deleteCategory: (id: string) =>
    api.del<void>(`${BASE}/categories/${encodeURIComponent(id)}`),

  getUntaggedSummary: (clientId: string) =>
    api.get<AssetUntaggedSummary>(`${BASE}/untagged-summary`, { clientId }),

  syncManaged: (body: AssetSyncManagedRequest) =>
    api.post<AssetSyncManagedResult>(`${BASE}/sync-managed`, body),
};
