import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DatabaseMaintenanceSettings from "./DatabaseMaintenanceSettings";

const mocks = vi.hoisted(() => ({
  hasAnyPermission: vi.fn(() => true),
  healthQuery: {
    data: undefined as any,
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  },
  runsQuery: {
    data: [] as any[],
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  },
  runDetailQuery: {
    data: undefined as any,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  },
  settingsQuery: {
    data: undefined as any,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  },
  jobStatusQuery: {
    data: undefined as any,
    isLoading: false,
    refetch: vi.fn(),
  },
  checksQuery: {
    data: [] as any[],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  },
  storageChecksQuery: {
    data: [] as any[],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  },
  runMaintenanceMutate: vi.fn(),
  updateSettingsMutate: vi.fn(),
  runSanitizationMutate: vi.fn(),
  runStorageMutate: vi.fn(),
}));

vi.mock("@/auth/authorization", () => ({
  useAuthorization: () => ({
    hasAnyPermission: mocks.hasAnyPermission,
  }),
}));

vi.mock("@/hooks", () => ({
  useDatabaseHealth: () => mocks.healthQuery,
  useDatabaseMaintenanceRuns: () => mocks.runsQuery,
  useDatabaseMaintenanceRunDetail: () => mocks.runDetailQuery,
  useDatabaseMaintenanceSettings: () => mocks.settingsQuery,
  useDatabaseMaintenanceJobStatus: () => mocks.jobStatusQuery,
  useRunDatabaseMaintenance: () => ({
    mutate: mocks.runMaintenanceMutate,
    isPending: false,
  }),
  useUpdateDatabaseMaintenanceSettings: () => ({
    mutate: mocks.updateSettingsMutate,
    isPending: false,
  }),
  useSanitizationChecks: () => mocks.checksQuery,
  useRunSanitization: () => ({
    mutate: mocks.runSanitizationMutate,
    isPending: false,
    variables: undefined,
  }),
  useObjectStorageSanitizationChecks: () => mocks.storageChecksQuery,
  useRunObjectStorageSanitization: () => ({
    mutate: mocks.runStorageMutate,
    isPending: false,
    variables: undefined,
  }),
}));

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <DatabaseMaintenanceSettings />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("DatabaseMaintenanceSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasAnyPermission.mockReturnValue(true);
    mocks.healthQuery = {
      data: {
        generatedAtUtc: "2026-12-06T12:00:00Z",
        databaseSizeBytes: 512 * 1024 * 1024,
        totalTableSizeBytes: 400 * 1024 * 1024,
        cacheHitRatioPercent: 99.65,
        activeConnections: 4,
        idleInTransactionConnections: 0,
        maxConnections: 100,
        autovacuumEnabled: true,
        activeVacuumWorkers: 0,
        blockedQueriesCount: 0,
        tables: [
          {
            table: "tickets",
            totalBytes: 100 * 1024 * 1024,
            liveTuples: 5000,
            deadTuples: 20,
            deadPercent: 0.4,
            lastVacuumUtc: null,
            lastAutovacuumUtc: "2026-12-06T10:00:00Z",
            lastAnalyzeUtc: "2026-12-06T10:00:00Z",
            xidAge: 10000,
          },
        ],
        issues: [
          {
            key: "invalid-indexes",
            title: "Índices inválidos",
            severity: "critical",
            count: 0,
            samples: [],
          },
        ],
      },
      isLoading: false,
      isFetching: false,
      isError: false,
      refetch: vi.fn(),
    };
    mocks.runsQuery = {
      data: [
        {
          id: "run-1",
          startedAtUtc: "2026-12-06T03:00:00Z",
          finishedAtUtc: "2026-12-06T03:00:12Z",
          succeeded: true,
          tableCount: 12,
          successCount: 12,
          errorCount: 0,
          databaseSizeBytes: 512 * 1024 * 1024,
          reclaimedBytes: 1024 * 1024,
          errorMessage: null,
        },
      ],
      isLoading: false,
      isFetching: false,
      isError: false,
      refetch: vi.fn(),
    };
    mocks.settingsQuery = {
      data: {
        maintenance: {
          enabled: true,
          schedule: "0 0 3 ? * SUN",
          vacuumFull: false,
          vacuumFullScope: "bloated",
          vacuumFullBloatPercent: 20,
          reindex: true,
          reindexScope: "invalid",
          reindexConcurrently: true,
          analyze: true,
          analyzeStaleAfterDays: 3,
          vacuumAnalyze: true,
          vacuumFreeze: true,
          freezeMinXidAge: 100000000,
          lockTimeoutSeconds: 5,
          maintenanceWorkMemMb: 256,
          maxTablesPerRun: 0,
          createMissingForeignKeyIndexes: true,
          foreignKeyIndexPrefix: "ix",
        },
        retention: {
          logRetentionDays: 90,
          notificationRetentionDays: 60,
          pushSubscriptionRetentionDays: 120,
          agentCommandRetentionDays: 30,
          sessionRetentionDays: 30,
          tokenExpiredGraceDays: 7,
          syncPingRetentionDays: 7,
          telemetryRetentionDays: 30,
          automationReportRetentionDays: 30,
          agentLabelChangeLogRetentionDays: 90,
          sensorRawSampleRetentionDays: 7,
          sensorRollupRetentionDays: 400,
          sensorEventRetentionDays: 90,
          aiChatExpiryDays: 180,
          aiChatGraceDays: 30,
          maintenanceRunRetentionDays: 180,
        },
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    };
    mocks.jobStatusQuery = {
      data: {
        previousFireTimeUtc: "2026-12-06T03:00:00Z",
        nextFireTimeUtc: "2026-12-13T03:00:00Z",
        description: null,
      },
      isLoading: false,
      refetch: vi.fn(),
    };
    mocks.checksQuery = {
      data: [
        {
          key: "ticket-invalid-workflow-state",
          title: "Chamados sem estado",
          description: "Aplica estado inicial.",
          reportOnly: false,
        },
        {
          key: "ticket-state-consistency",
          title: "Coerência de estado",
          description: "Somente relatório.",
          reportOnly: true,
        },
      ],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    };
    mocks.storageChecksQuery = {
      data: [
        {
          key: "object-storage-orphan-custom-assets",
          title: "Assets custom órfãos",
          description: "Remove assets da loja.",
          reportOnly: false,
        },
        {
          key: "object-storage-orphan-file-hub-assets",
          title: "Arquivos órfãos da Central de Arquivos",
          description: "Remove arquivos expirados.",
          reportOnly: false,
        },
      ],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    };
  });

  it("exibe KPIs e não mostra badge vermelho para issue com count 0", () => {
    renderPage();

    expect(screen.getByText("Tamanho do Banco")).toBeTruthy();
    expect(screen.getByText("Saudável")).toBeTruthy();
    expect(screen.getByText("0 · OK")).toBeTruthy();
    expect(screen.getByText("99.65%")).toBeTruthy();
  });

  it("exibe erro com botão Tentar novamente quando o diagnóstico falha", () => {
    mocks.healthQuery.isError = true;
    mocks.healthQuery.data = undefined;

    renderPage();

    const retryBtn = screen.getByRole("button", { name: "Tentar novamente" });
    fireEvent.click(retryBtn);
    expect(mocks.healthQuery.refetch).toHaveBeenCalledTimes(1);
  });

  it("permite alternar abas e salvar configurações alteradas na aba de Manutenção", () => {
    renderPage();

    fireEvent.click(screen.getByRole("tab", { name: /Manutenção & Agendamento/i }));
    const toggle = screen.getByLabelText(/Manutenção agendada ativa/i);
    fireEvent.click(toggle);

    const saveBtn = screen.getByRole("button", { name: /Salvar configurações/i });
    fireEvent.click(saveBtn);

    expect(mocks.updateSettingsMutate).toHaveBeenCalledTimes(1);
    const payload = mocks.updateSettingsMutate.mock.calls[0][0];
    expect(payload.maintenance.enabled).toBe(false);
  });

  it("na aba Object Storage, reflete os prefixos corretos no diálogo de confirmação", () => {
    renderPage();

    fireEvent.click(screen.getByRole("tab", { name: /Object Storage/i }));
    fireEvent.click(screen.getByRole("button", { name: /Limpar órfãos/i }));

    expect(screen.getByText(/app-store\/custom\/ e file-hub\/ e client-uploads\//i)).toBeTruthy();
  });

  it("na aba Sanitização, permite seleção granular e exibe diálogo de confirmação", () => {
    renderPage();

    fireEvent.click(screen.getByRole("tab", { name: /Sanitização de Dados/i }));
    fireEvent.click(screen.getByRole("button", { name: /Selecionar verificações/i }));

    expect(screen.getByText("Chamados sem estado")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Aplicar correções/i }));
    expect(screen.getByText("Aplicar correções no banco?")).toBeTruthy();
  });
});
