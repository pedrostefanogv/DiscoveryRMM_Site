import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  assetsApi,
  type AssetCategory,
  type AssetOrigin,
  type AssetStatus,
  type AssetSyncManagedRequest,
  type PublicAssetQrTicketRequest,
  type UpsertAssetCategoryRequest,
  type UpsertAssetRequest,
} from "@/api/assets";

const KEYS = {
  all: ["assets"] as const,
  list: (params?: {
    clientId?: string;
    siteId?: string;
    category?: AssetCategory | string;
    status?: AssetStatus | "";
    origin?: AssetOrigin | "";
    search?: string;
    expiringWithinDays?: number;
  }) => [...KEYS.all, "list", params ?? {}] as const,
  detail: (id: string) => [...KEYS.all, "detail", id] as const,
  byQr: (token: string) => [...KEYS.all, "qr", token] as const,
  summary: (clientId?: string, siteId?: string) =>
    [...KEYS.all, "summary", clientId ?? null, siteId ?? null] as const,
  categories: (clientId?: string) => [...KEYS.all, "categories", clientId ?? null] as const,
  untagged: (clientId?: string) => [...KEYS.all, "untagged", clientId ?? null] as const,
  publicQr: (token: string) => [...KEYS.all, "public-qr", token] as const,
};

export function useAssets(params?: {
  clientId?: string;
  siteId?: string;
  category?: AssetCategory | string;
  status?: AssetStatus | "";
  origin?: AssetOrigin | "";
  search?: string;
  expiringWithinDays?: number;
}) {
  return useQuery({
    queryKey: KEYS.list(params),
    queryFn: () => assetsApi.list(params),
  });
}

export function useAsset(id?: string) {
  return useQuery({
    queryKey: KEYS.detail(id ?? ""),
    queryFn: () => assetsApi.getById(id!),
    enabled: Boolean(id),
  });
}

export function useAssetByQrToken(token?: string, enabled = true) {
  return useQuery({
    queryKey: KEYS.byQr(token ?? ""),
    queryFn: () => assetsApi.getByQrToken(token!),
    enabled: Boolean(token) && enabled,
    retry: false,
  });
}

export function useAssetSummary(clientId?: string, siteId?: string) {
  return useQuery({
    queryKey: KEYS.summary(clientId, siteId),
    queryFn: () => assetsApi.summary({ clientId, siteId }),
  });
}

export function useCreateAsset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpsertAssetRequest) => assetsApi.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function useUpdateAsset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<UpsertAssetRequest> }) =>
      assetsApi.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function useDeleteAsset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => assetsApi.delete(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function useRotateAssetQrToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => assetsApi.rotateQrToken(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function usePublicAssetQr(token?: string) {
  return useQuery({
    queryKey: KEYS.publicQr(token ?? ""),
    queryFn: () => assetsApi.publicQrResolve(token!),
    enabled: Boolean(token),
    retry: false,
  });
}

export function useCreatePublicAssetTicket() {
  return useMutation({
    mutationFn: ({ token, body }: { token: string; body: PublicAssetQrTicketRequest }) =>
      assetsApi.publicQrCreateTicket(token, body),
  });
}

export function useAssetCategories(clientId?: string, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: KEYS.categories(clientId),
    queryFn: () => assetsApi.listCategories(clientId),
    enabled: options?.enabled ?? true,
  });
}

export function useCreateAssetCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpsertAssetCategoryRequest) => assetsApi.createCategory(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: [...KEYS.all, "categories"] }),
  });
}

export function useUpdateAssetCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<UpsertAssetCategoryRequest> }) =>
      assetsApi.updateCategory(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: [...KEYS.all, "categories"] }),
  });
}

export function useDeleteAssetCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => assetsApi.deleteCategory(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: [...KEYS.all, "categories"] }),
  });
}

export function useAssetUntaggedSummary(clientId?: string, enabled = true) {
  return useQuery({
    queryKey: KEYS.untagged(clientId),
    queryFn: () => assetsApi.getUntaggedSummary(clientId!),
    enabled: Boolean(clientId) && enabled,
  });
}

export function useSyncManagedAssets() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AssetSyncManagedRequest) => assetsApi.syncManaged(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}
