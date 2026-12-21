import { ApiError, api, apiFetchResponse, parseErrorMessage } from "./client";
import type {
  ClientIdentityProviderDto,
  ClientPortalSettingsDto,
  PagedClientUsersResponseDto,
  RevokeClientUserSessionsResponse,
  TestSsoDiscoveryResult,
  UpdateClientPortalSettingsRequest,
  UpdateClientUserStatusResponse,
  UpsertClientIdentityProviderRequest,
} from "./types";

function providersBase(clientId: string) {
  return `/api/v1/clients/${encodeURIComponent(clientId)}/sso-providers`;
}

function portalUsersBase(clientId: string) {
  return `/api/v1/clients/${encodeURIComponent(clientId)}/portal-users`;
}

export interface ListClientPortalUsersParams {
  search?: string;
  isActive?: boolean;
  page?: number;
  pageSize?: number;
}

export const clientSsoApi = {
  listProviders: (clientId: string) =>
    api.get<ClientIdentityProviderDto[]>(providersBase(clientId)),

  createProvider: (clientId: string, data: UpsertClientIdentityProviderRequest) =>
    api.post<ClientIdentityProviderDto>(providersBase(clientId), data),

  updateProvider: (
    clientId: string,
    providerId: string,
    data: UpsertClientIdentityProviderRequest,
  ) =>
    api.put<ClientIdentityProviderDto>(
      `${providersBase(clientId)}/${encodeURIComponent(providerId)}`,
      data,
    ),

  deleteProvider: (clientId: string, providerId: string, force = false) =>
    api.del<void>(
      `${providersBase(clientId)}/${encodeURIComponent(providerId)}${force ? "?force=true" : ""}`,
    ),

  testDiscovery: (clientId: string, providerId: string) =>
    api.post<TestSsoDiscoveryResult>(
      `${providersBase(clientId)}/${encodeURIComponent(providerId)}/test-discovery`,
      {},
    ),

  downloadSamlMetadata: async (
    clientId: string,
    providerId: string,
  ): Promise<{ xml: string; fileName: string }> => {
    const response = await apiFetchResponse(
      `${providersBase(clientId)}/${encodeURIComponent(providerId)}/saml-metadata`,
      { method: "GET" },
    );

    if (!response.ok) {
      const message = await parseErrorMessage(response);
      throw new ApiError(response.status, message);
    }

    const xml = await response.text();
    const disposition = response.headers.get("content-disposition") ?? "";
    const quotedMatch = disposition.match(/filename="([^"]+)"/i);
    const fileName = quotedMatch?.[1] ?? `sp-metadata-${providerId.slice(0, 8)}.xml`;
    return { xml, fileName };
  },

  getPortalSettings: (clientId: string) =>
    api.get<ClientPortalSettingsDto>(`${providersBase(clientId)}/portal-settings`),

  updatePortalSettings: (clientId: string, data: UpdateClientPortalSettingsRequest) =>
    api.put<ClientPortalSettingsDto>(`${providersBase(clientId)}/portal-settings`, data),

  listPortalUsers: (clientId: string, params: ListClientPortalUsersParams = {}) =>
    api.get<PagedClientUsersResponseDto>(
      portalUsersBase(clientId),
      params as Record<string, unknown>,
    ),

  setPortalUserStatus: (clientId: string, clientUserId: string, isActive: boolean) =>
    api.patch<UpdateClientUserStatusResponse>(
      `${portalUsersBase(clientId)}/${encodeURIComponent(clientUserId)}/status`,
      { isActive },
    ),

  revokePortalUserSessions: (clientId: string, clientUserId: string) =>
    api.post<RevokeClientUserSessionsResponse>(
      `${portalUsersBase(clientId)}/${encodeURIComponent(clientUserId)}/revoke-sessions`,
      {},
    ),
};
