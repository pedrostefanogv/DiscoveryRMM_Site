import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  explore,
  type ExplorerFilter,
  type ExplorerQueryDefinition,
  type ExplorerWidgetSpec,
  type ReportExploreResponse,
} from "@/api/reportExplorers";

export interface UseExplorerQueryOptions {
  queryDefinition: ExplorerQueryDefinition;
  widgets: ExplorerWidgetSpec[];
  crossFilters: ExplorerFilter[];
  enabled?: boolean;
  debounceMs?: number;
}

export function useExplorerQuery({
  queryDefinition,
  widgets,
  crossFilters,
  enabled = true,
  debounceMs = 350,
}: UseExplorerQueryOptions) {
  const payload = useMemo(
    () => ({
      queryDefinition,
      widgets,
      crossFilters,
    }),
    [queryDefinition, widgets, crossFilters],
  );

  const payloadKey = useMemo(() => JSON.stringify(payload), [payload]);
  const [debouncedKey, setDebouncedKey] = useState(payloadKey);
  const [debouncedPayload, setDebouncedPayload] = useState(payload);

  useEffect(() => {
    if (debounceMs <= 0) {
      setDebouncedKey(payloadKey);
      setDebouncedPayload(payload);
      return;
    }

    const timer = window.setTimeout(() => {
      setDebouncedKey(payloadKey);
      setDebouncedPayload(payload);
    }, debounceMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [payloadKey, payload, debounceMs]);

  const hasDataSource = debouncedPayload.queryDefinition.dataSources.length > 0;
  const isDebouncing = debouncedKey !== payloadKey;

  const query = useQuery<ReportExploreResponse>({
    queryKey: ["report-explorer", "explore", debouncedKey],
    queryFn: ({ signal }) => explore(debouncedPayload, signal),
    enabled: enabled && hasDataSource,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    retry: (failureCount, error) => {
      const status = (error as { status?: number })?.status;
      if (status && status >= 400 && status < 500) return false;
      return failureCount < 1;
    },
  });

  return {
    ...query,
    isDebouncing,
    hasDataSource,
  };
}
