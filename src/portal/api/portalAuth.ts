import { portalApi } from "./portalClient";
import type { ClientIdentityProviderType, PortalAuthMethod, PortalRole } from "@/api/types";

const BASE = "/api/v1/portal-auth";

export interface PortalDiscoveredProvider {
  id: string;
  providerType: ClientIdentityProviderType;
  displayName: string;
  isDefault?: boolean;
}

export interface PortalDiscoverResponse {
  clientId: string;
  slug: string | null;
  clientName: string;
  portalEnabled: boolean;
  providers: PortalDiscoveredProvider[];
}

export interface PortalSsoStartRequest {
  providerId: string;
  returnOrigin?: string;
  loginHint?: string;
}

export interface PortalSsoStartResponse {
  providerType: ClientIdentityProviderType;
  authorizeUrl?: string | null;
  binding?: "HTTP-Redirect" | "HTTP-POST" | string | null;
  ssoUrl?: string | null;
  samlRequest?: string | null;
  relayState?: string | null;
}

export interface PortalClientUser {
  id: string;
  clientId: string;
  email: string;
  fullName: string;
  portalRole: PortalRole | string;
  authMethod: PortalAuthMethod | string;
  amr?: string[] | string;
  lastLoginAt?: string | null;
}

export interface PortalAuthTokensResponse {
  accessToken: string;
  refreshToken: string;
  expiresAt?: string;
  expiresInSeconds?: number;
  clientUser: PortalClientUser;
}

export const portalAuthApi = {
  discover: (
    params: { email?: string; slug?: string } = {},
    options?: { timeoutMs?: number },
  ) =>
    portalApi.get<PortalDiscoverResponse>(
      `${BASE}/discover`,
      params as Record<string, unknown>,
      { auth: false, retryOnAuthError: false, timeoutMs: options?.timeoutMs },
    ),

  ssoStart: (data: PortalSsoStartRequest) =>
    portalApi.post<PortalSsoStartResponse>(`${BASE}/sso/start`, data, {
      auth: false,
      retryOnAuthError: false,
    }),

  exchange: (code: string) =>
    portalApi.post<PortalAuthTokensResponse>(
      `${BASE}/exchange`,
      { code },
      { auth: false, retryOnAuthError: false },
    ),

  refresh: (refreshToken: string) =>
    portalApi.post<PortalAuthTokensResponse>(
      `${BASE}/refresh`,
      { refreshToken },
      { auth: false, retryOnAuthError: false },
    ),

  logout: (accessToken?: string | null, refreshToken?: string | null) =>
    portalApi.post<void>(
      `${BASE}/logout`,
      refreshToken ? { refreshToken } : {},
      {
        auth: false,
        retryOnAuthError: false,
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
      },
    ),

  me: () => portalApi.get<PortalClientUser>(`${BASE}/me`),
};
