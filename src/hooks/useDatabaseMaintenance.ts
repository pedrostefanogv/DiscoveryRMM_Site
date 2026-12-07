import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  databaseMaintenanceApi,
  jobsApi,
  type UpdateDatabaseMaintenanceSettingsPayload,
} from "@/api";

const KEYS = {
  health: ["database-maintenance", "health"] as const,
  runs: ["database-maintenance", "runs"] as const,
  runDetail: (id: string) => ["database-maintenance", "runs", id] as const,
  settings: ["database-maintenance", "settings"] as const,
  jobStatus: ["database-maintenance", "job-status"] as const,
};

export interface DatabaseMaintenanceJobStatus {
  previousFireTimeUtc: string | null;
  nextFireTimeUtc: string | null;
  description: string | null;
}

/** Diagnóstico físico do banco (índices inválidos, bloat, XID, estatísticas). */
export function useDatabaseHealth(enabled = true) {
  return useQuery({
    queryKey: KEYS.health,
    queryFn: () => databaseMaintenanceApi.health(),
    enabled,
    staleTime: 60_000,
  });
}

/** Histórico persistido das execuções da manutenção física. */
export function useDatabaseMaintenanceRuns(enabled = true, refetchInterval: number | false = false) {
  return useQuery({
    queryKey: KEYS.runs,
    queryFn: () => databaseMaintenanceApi.runs(20),
    enabled,
    staleTime: 30_000,
    refetchInterval,
  });
}

/** Detalhe de uma execução específica com todas as operações. */
export function useDatabaseMaintenanceRunDetail(id: string | null) {
  return useQuery({
    queryKey: KEYS.runDetail(id ?? ""),
    queryFn: () => databaseMaintenanceApi.runDetail(id!),
    enabled: Boolean(id),
    staleTime: 300_000,
  });
}

/** Configurações de manutenção física e retenção de dados. */
export function useDatabaseMaintenanceSettings(enabled = true) {
  return useQuery({
    queryKey: KEYS.settings,
    queryFn: () => databaseMaintenanceApi.getSettings(),
    enabled,
    staleTime: 60_000,
  });
}

/** Atualiza as configurações de manutenção física e retenção. */
export function useUpdateDatabaseMaintenanceSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: UpdateDatabaseMaintenanceSettingsPayload) =>
      databaseMaintenanceApi.updateSettings(payload),
    onSuccess: (data) => {
      queryClient.setQueryData(KEYS.settings, data);
      void queryClient.invalidateQueries({ queryKey: KEYS.jobStatus });
      void queryClient.invalidateQueries({ queryKey: KEYS.health });
    },
  });
}

/** Próxima execução agendada do job Quartz de manutenção. */
export function useDatabaseMaintenanceJobStatus(enabled = true) {
  return useQuery({
    queryKey: KEYS.jobStatus,
    queryFn: async (): Promise<DatabaseMaintenanceJobStatus> => {
      const raw = (await jobsApi.get("maintenance", "database-maintenance")) as Record<
        string,
        unknown
      > | null;
      const triggers = Array.isArray(raw?.triggers)
        ? (raw.triggers as Array<Record<string, unknown>>)
        : [];
      const first = triggers[0] ?? {};
      return {
        previousFireTimeUtc:
          typeof first.previousFireTimeUtc === "string" ? first.previousFireTimeUtc : null,
        nextFireTimeUtc:
          typeof first.nextFireTimeUtc === "string" ? first.nextFireTimeUtc : null,
        description: typeof raw?.description === "string" ? raw.description : null,
      };
    },
    enabled,
    staleTime: 60_000,
    retry: 1,
  });
}

/** Dispara a manutenção física (job Quartz) imediatamente. */
export function useRunDatabaseMaintenance() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (options?: { force?: boolean }) =>
      jobsApi.trigger("maintenance", "database-maintenance", options?.force ?? true),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: KEYS.runs });
      void queryClient.invalidateQueries({ queryKey: KEYS.health });
      void queryClient.invalidateQueries({ queryKey: KEYS.jobStatus });
    },
  });
}
