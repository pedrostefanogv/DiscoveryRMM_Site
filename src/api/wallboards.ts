import { api, ApiError, parseErrorMessage } from "./client";
import { normalizeExploreResponse, type ReportExploreResponse } from "./reportExplorers";

export const DISPLAY_TOKEN_STORAGE_KEY = "rmm_display_token";
export const DISPLAY_MIN_REFRESH_SECONDS = 30;
export const DISPLAY_MAX_VALID_DAYS = 30;

export interface DisplayPlaylistItem {
  explorerId: string;
  durationSeconds: number;
  titleOverride?: string | null;
}

export interface DisplayPublicPlaylistEntry {
  explorerId: string;
  title: string;
  durationSeconds: number;
}

export interface DisplayPublicConfig {
  displayId: string;
  name: string;
  locationLabel?: string | null;
  theme: "dark_noc" | "light";
  refreshIntervalSeconds: number;
  maskSensitiveFields: boolean;
  configVersion: number;
  expiresAt: string;
  clientId?: string | null;
  siteId?: string | null;
  primaryExplorerId?: string | null;
  playlist: DisplayPublicPlaylistEntry[];
}

export interface StartDisplayPairingResponse {
  pairingId: string;
  userCode: string;
  deviceSecret: string;
  qrUrl: string;
  expiresAt: string;
  pollIntervalSeconds: number;
}

export interface PollDisplayPairingResponse {
  status: "pending" | "approved" | "denied" | "expired";
  displayToken?: string | null;
  displayId?: string | null;
  config?: DisplayPublicConfig | null;
  message?: string | null;
}

export interface DisplayPairingPreview {
  pairingId: string;
  userCode: string;
  status: string;
  clientIp?: string | null;
  userAgent?: string | null;
  expiresAt: string;
  createdAt: string;
}

export type DisplayExpirationMode = "fixed_days" | "offline_timeout";

export const OFFLINE_REVOKE_PRESETS = [
  { minutes: 30, label: "30 min" },
  { minutes: 60, label: "1 hora" },
  { minutes: 360, label: "6 horas" },
  { minutes: 1440, label: "24 horas" },
  { minutes: 4320, label: "3 dias" },
  { minutes: 10080, label: "7 dias" },
] as const;

export interface DisplayDeviceDto {
  id: string;
  name: string;
  locationLabel?: string | null;
  tokenPrefix: string;
  status: "active" | "revoked" | "expired";
  effectiveStatus?: "active" | "revoked" | "expired";
  expirationMode?: DisplayExpirationMode;
  offlineRevokeMinutes?: number | null;
  revokeReason?: string | null;
  authorizedByUserId: string;
  authorizedByName?: string | null;
  revokedByUserId?: string | null;
  revokedByName?: string | null;
  clientId?: string | null;
  clientName?: string | null;
  siteId?: string | null;
  siteName?: string | null;
  primaryExplorerId?: string | null;
  primaryExplorerName?: string | null;
  playlist: DisplayPlaylistItem[];
  refreshIntervalSeconds: number;
  theme: "dark_noc" | "light";
  maskSensitiveFields: boolean;
  configVersion: number;
  expiresAt: string;
  lastSeenAt?: string | null;
  lastPairedAt?: string | null;
  lastIpChangedAt?: string | null;
  lastIp?: string | null;
  userAgent?: string | null;
  createdAt: string;
  updatedAt: string;
  revokedAt?: string | null;
  archivedAt?: string | null;
}

export interface ApproveDisplayPairingRequest {
  userCode: string;
  name: string;
  locationLabel?: string | null;
  clientId?: string | null;
  siteId?: string | null;
  primaryExplorerId?: string | null;
  playlist?: DisplayPlaylistItem[];
  refreshIntervalSeconds?: number;
  theme?: "dark_noc" | "light";
  maskSensitiveFields?: boolean;
  validDays: number; // 1..30
  expirationMode?: DisplayExpirationMode;
  offlineRevokeMinutes?: number | null;
}

export interface UpdateDisplayDeviceRequest {
  name?: string;
  locationLabel?: string | null;
  clientId?: string | null;
  siteId?: string | null;
  primaryExplorerId?: string | null;
  playlist?: DisplayPlaylistItem[];
  refreshIntervalSeconds?: number;
  theme?: "dark_noc" | "light";
  maskSensitiveFields?: boolean;
  expirationMode?: DisplayExpirationMode;
  offlineRevokeMinutes?: number | null;
}

export interface RenewDisplayRequest {
  validDays: number;
  expirationMode?: DisplayExpirationMode;
  offlineRevokeMinutes?: number | null;
}

export interface RepairDisplayRequest {
  userCode: string;
  expirationMode?: DisplayExpirationMode;
  validDays?: number | null;
  offlineRevokeMinutes?: number | null;
}

// ── Public TV endpoints (isolated X-Display-Token) ───────────────────────────

export function getStoredDisplayToken(): string | null {
  try {
    return window.localStorage.getItem(DISPLAY_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredDisplayToken(token: string): void {
  try {
    window.localStorage.setItem(DISPLAY_TOKEN_STORAGE_KEY, token);
  } catch {
    // ignore storage errors
  }
}

export function clearStoredDisplayToken(): void {
  try {
    window.localStorage.removeItem(DISPLAY_TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export async function startDisplayPairing(): Promise<StartDisplayPairingResponse> {
  const res = await fetch("/api/v1/displays/pair/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorMessage(res));
  }
  return (await res.json()) as StartDisplayPairingResponse;
}

export async function pollDisplayPairing(
  pairingId: string,
  deviceSecret: string,
): Promise<PollDisplayPairingResponse> {
  const res = await fetch("/api/v1/displays/pair/poll", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pairingId, deviceSecret }),
  });

  if (res.status === 202 || res.status === 200 || res.status === 410 || res.status === 403) {
    return (await res.json()) as PollDisplayPairingResponse;
  }
  throw new ApiError(res.status, await parseErrorMessage(res));
}

export async function fetchMyDisplayConfig(
  token: string,
  signal?: AbortSignal,
): Promise<DisplayPublicConfig> {
  const res = await fetch("/api/v1/displays/me", {
    method: "GET",
    headers: { "X-Display-Token": token },
    signal,
  });
  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorMessage(res));
  }
  return (await res.json()) as DisplayPublicConfig;
}

export interface DisplayDataConditionalResult {
  notModified: boolean;
  etag?: string | null;
  data?: ReportExploreResponse;
}

export async function fetchMyDisplayData(
  token: string,
  explorerId: string,
  signal?: AbortSignal,
): Promise<ReportExploreResponse> {
  const res = await fetchMyDisplayDataConditional(token, explorerId, null, signal);
  return res.data!;
}

export async function fetchMyDisplayDataConditional(
  token: string,
  explorerId: string,
  etag?: string | null,
  signal?: AbortSignal,
): Promise<DisplayDataConditionalResult> {
  const headers: Record<string, string> = { "X-Display-Token": token };
  if (etag) headers["If-None-Match"] = etag;

  const res = await fetch(`/api/v1/displays/me/data/${encodeURIComponent(explorerId)}`, {
    method: "GET",
    headers,
    signal,
  });
  if (res.status === 304) {
    return { notModified: true, etag: res.headers.get("etag") ?? etag ?? null };
  }
  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorMessage(res));
  }
  const raw = (await res.json()) as Record<string, unknown>;
  return {
    notModified: false,
    etag: res.headers.get("etag"),
    data: normalizeExploreResponse(raw),
  };
}

// ── Admin / Management endpoints (JWT + Displays.* RBAC) ─────────────────────

export async function listDisplays(clientId?: string | null): Promise<DisplayDeviceDto[]> {
  const qs = clientId ? `?clientId=${encodeURIComponent(clientId)}` : "";
  return api.get<DisplayDeviceDto[]>(`/api/v1/displays${qs}`);
}

export async function previewDisplayPairing(userCode: string): Promise<DisplayPairingPreview> {
  return api.get<DisplayPairingPreview>(
    `/api/v1/displays/pair/${encodeURIComponent(userCode.trim().toUpperCase())}`,
  );
}

export async function approveDisplayPairing(
  data: ApproveDisplayPairingRequest,
): Promise<DisplayDeviceDto> {
  return api.post<DisplayDeviceDto>("/api/v1/displays/pair/approve", data);
}

export async function updateDisplay(
  id: string,
  data: UpdateDisplayDeviceRequest,
): Promise<DisplayDeviceDto> {
  return api.put<DisplayDeviceDto>(`/api/v1/displays/${encodeURIComponent(id)}`, data);
}

export async function renewDisplay(
  id: string,
  payload: number | RenewDisplayRequest = 30,
): Promise<DisplayDeviceDto> {
  const body =
    typeof payload === "number"
      ? { validDays: Math.min(DISPLAY_MAX_VALID_DAYS, Math.max(1, payload)) }
      : {
          ...payload,
          validDays: Math.min(DISPLAY_MAX_VALID_DAYS, Math.max(1, payload.validDays)),
        };
  return api.post<DisplayDeviceDto>(`/api/v1/displays/${encodeURIComponent(id)}/renew`, body);
}

export async function repairDisplay(
  id: string,
  data: RepairDisplayRequest,
): Promise<DisplayDeviceDto> {
  return api.post<DisplayDeviceDto>(`/api/v1/displays/${encodeURIComponent(id)}/repair`, data);
}

export async function revokeDisplay(id: string): Promise<void> {
  await api.post(`/api/v1/displays/${encodeURIComponent(id)}/revoke`, {});
}

export async function archiveDisplay(id: string): Promise<void> {
  await api.del(`/api/v1/displays/${encodeURIComponent(id)}`);
}
