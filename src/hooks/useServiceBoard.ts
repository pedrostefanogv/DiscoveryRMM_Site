import { useQuery } from "@tanstack/react-query";
import { serviceBoardApi, type ServiceBoardParams } from "@/api/serviceBoard";

export const SERVICE_BOARD_KEYS = {
  all: ["service-board"] as const,
  get: (params: ServiceBoardParams) =>
    [
      ...SERVICE_BOARD_KEYS.all,
      params.clientId ?? null,
      params.siteId ?? null,
      params.departmentId ?? null,
      params.assignedToUserId ?? null,
      params.lens ?? null,
      params.kinds ?? null,
      params.severity ?? null,
      params.slaStatus ?? null,
      params.search ?? null,
      params.page ?? 1,
      params.limit ?? 50,
      Boolean(params.includeManagerMetrics),
    ] as const,
};

/** Polling de 30s com ETag (304 Not Modified quando nada mudou). */
export const SERVICE_BOARD_REFETCH_INTERVAL_MS = 30_000;

export function useServiceBoard(params: ServiceBoardParams = {}) {
  return useQuery({
    queryKey: SERVICE_BOARD_KEYS.get(params),
    queryFn: () => serviceBoardApi.get(params),
    staleTime: 15_000,
    refetchInterval: SERVICE_BOARD_REFETCH_INTERVAL_MS,
    refetchIntervalInBackground: false,
    placeholderData: (previous) => previous,
  });
}
