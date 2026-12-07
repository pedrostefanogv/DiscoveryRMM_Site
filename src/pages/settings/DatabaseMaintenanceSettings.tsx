import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import {
  Badge,
  Icon,
  PageHeader,
  SkeletonStatCard,
  StatCard,
  type MaterialSymbolName,
} from "@/components/ui";
import { formatBytes as formatBytesBase, formatDateTime as formatDateTimeCanonical } from "@/utils/format";
import {
  useDatabaseHealth,
  useDatabaseMaintenanceJobStatus,
  useDatabaseMaintenanceRuns,
  useDatabaseMaintenanceSettings,
  useRunDatabaseMaintenance,
} from "@/hooks";
import { useAuthorization } from "@/auth/authorization";
import { HealthTab } from "./database-maintenance/HealthTab";
import { MaintenanceTab } from "./database-maintenance/MaintenanceTab";
import { SanitizationTab } from "./database-maintenance/SanitizationTab";
import { ObjectStorageTab } from "./database-maintenance/ObjectStorageTab";

type MaintenanceTabId = "health" | "maintenance" | "sanitization" | "storage";

const formatBytes = (value?: number | null) => formatBytesBase(value, "0 B");
const formatDateTime = (value?: string | null) =>
  value ? formatDateTimeCanonical(value, "-") : "-";

export default function DatabaseMaintenanceSettings() {
  const { hasAnyPermission } = useAuthorization();
  const canManage = hasAnyPermission(["settings.*", "admin.*"]);

  const [activeTab, setActiveTab] = useState<MaintenanceTabId>("health");
  const [pollingSinceMs, setPollingSinceMs] = useState<number | null>(null);

  const isPollingRun = pollingSinceMs !== null;

  const healthQuery = useDatabaseHealth();
  const runsQuery = useDatabaseMaintenanceRuns(true, isPollingRun ? 3000 : false);
  const settingsQuery = useDatabaseMaintenanceSettings();
  const jobStatusQuery = useDatabaseMaintenanceJobStatus();
  const runMaintenance = useRunDatabaseMaintenance();

  const health = healthQuery.data;
  const runs = runsQuery.data ?? [];
  const latestRun = runs[0] ?? null;

  // Para o polling assim que surgir uma nova execução posterior ao disparo (ou após 2 min).
  useEffect(() => {
    if (pollingSinceMs === null) return;

    const hasNewRun = runs.some((r) => {
      const started = Date.parse(r.startedAtUtc);
      return Number.isFinite(started) && started >= pollingSinceMs - 5000;
    });

    if (hasNewRun) {
      setPollingSinceMs(null);
      toast.success("Execução de manutenção concluída e registrada no histórico.");
      void healthQuery.refetch();
      void jobStatusQuery.refetch();
      return;
    }

    const timer = window.setTimeout(() => {
      setPollingSinceMs(null);
    }, 120_000);
    return () => window.clearTimeout(timer);
  }, [pollingSinceMs, runs, healthQuery, jobStatusQuery]);

  const issueCounts = useMemo(() => {
    const issues = health?.issues ?? [];
    const critical = issues.filter((i) => i.count > 0 && i.severity === "critical").length;
    const warning = issues.filter((i) => i.count > 0 && i.severity === "warning").length;
    const info = issues.filter((i) => i.count > 0 && i.severity === "info").length;
    return { critical, warning, info, total: critical + warning + info };
  }, [health?.issues]);

  const handleTriggerMaintenance = () => {
    const nowMs = Date.now();
    runMaintenance.mutate(
      { force: true },
      {
        onSuccess: () => {
          setPollingSinceMs(nowMs);
          toast.success("Manutenção disparada. Acompanhando o resultado em tempo real...");
        },
        onError: () => toast.error("Falha ao disparar a manutenção."),
      },
    );
  };

  const tabs: Array<{
    id: MaintenanceTabId;
    label: string;
    icon: MaterialSymbolName;
    badge?: string;
    badgeColor?: "danger" | "warning" | "slate" | "success";
  }> = [
    {
      id: "health",
      label: "Saúde Física & Tabelas",
      icon: "monitoring",
      badge:
        issueCounts.critical > 0
          ? `${issueCounts.critical} crítico(s)`
          : issueCounts.warning > 0
            ? `${issueCounts.warning} aviso(s)`
            : health
              ? "OK"
              : undefined,
      badgeColor:
        issueCounts.critical > 0
          ? "danger"
          : issueCounts.warning > 0
            ? "warning"
            : "success",
    },
    {
      id: "maintenance",
      label: "Manutenção & Agendamento",
      icon: "build",
      badge: isPollingRun ? "Em andamento" : undefined,
      badgeColor: "warning",
    },
    {
      id: "sanitization",
      label: "Sanitização de Dados",
      icon: "fact_check",
    },
    {
      id: "storage",
      label: "Object Storage (S3)",
      icon: "storage",
    },
  ];

  const isMaintenanceScheduledEnabled = settingsQuery.data?.maintenance.enabled ?? true;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Manutenção do Banco de Dados"
        description="Diagnóstico físico do PostgreSQL, agendamento de VACUUM/REINDEX/ANALYZE, sanitização de inconsistências e limpeza do Object Storage (S3)."
        breadcrumb={
          <Link to="/settings" className="transition-colors hover:text-foreground">
            Configurações
          </Link>
        }
      />

      {/* Faixa de KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {healthQuery.isLoading ? (
          <>
            <SkeletonStatCard />
            <SkeletonStatCard />
          </>
        ) : (
          <>
            <StatCard
              icon="database"
              label="Tamanho do Banco"
              value={health ? formatBytes(health.databaseSizeBytes) : "-"}
              trend={
                health
                  ? `${health.tables.length} tabelas · cache hit ${health.cacheHitRatioPercent !== null ? `${health.cacheHitRatioPercent.toFixed(1)}%` : "-"}`
                  : "Diagnóstico indisponível"
              }
              tone="primary"
              onClick={() => setActiveTab("health")}
              active={activeTab === "health"}
            />
            <StatCard
              icon={issueCounts.critical > 0 || issueCounts.warning > 0 ? "warning" : "check_circle"}
              label="Saúde Física"
              value={
                health
                  ? issueCounts.total === 0
                    ? "Saudável"
                    : `${issueCounts.total} achado(s)`
                  : "-"
              }
              trend={
                health
                  ? `${issueCounts.critical} crítico(s) · ${issueCounts.warning} aviso(s) · ${issueCounts.info} info`
                  : "Falha ao consultar"
              }
              tone={issueCounts.critical > 0 || issueCounts.warning > 0 ? "warning" : "success"}
              onClick={() => setActiveTab("health")}
              active={activeTab === "health"}
            />
          </>
        )}

        {runsQuery.isLoading ? (
          <SkeletonStatCard />
        ) : (
          <StatCard
            icon="history"
            label="Última Manutenção"
            value={
              latestRun
                ? latestRun.succeeded
                  ? "Concluída"
                  : "Com falhas"
                : "Sem histórico"
            }
            trend={
              latestRun
                ? `${formatDateTime(latestRun.startedAtUtc)}${latestRun.reclaimedBytes > 0 ? ` · liberado ${formatBytes(latestRun.reclaimedBytes)}` : ""}`
                : "Nenhuma execução registrada"
            }
            tone={latestRun && !latestRun.succeeded ? "warning" : "accent"}
            onClick={() => setActiveTab("maintenance")}
            active={activeTab === "maintenance"}
          />
        )}

        {settingsQuery.isLoading && jobStatusQuery.isLoading ? (
          <SkeletonStatCard />
        ) : (
          <StatCard
            icon="schedule"
            label="Próxima Execução"
            value={
              !isMaintenanceScheduledEnabled
                ? "Desativada"
                : jobStatusQuery.data?.nextFireTimeUtc
                  ? formatDateTime(jobStatusQuery.data.nextFireTimeUtc)
                  : "Agendada"
            }
            trend={
              settingsQuery.data?.maintenance.schedule
                ? `Cron: ${settingsQuery.data.maintenance.schedule}`
                : "Domingo às 03:00 UTC"
            }
            tone={isMaintenanceScheduledEnabled ? "primary" : "warning"}
            onClick={() => setActiveTab("maintenance")}
            active={activeTab === "maintenance"}
          />
        )}
      </div>

      {/* Navegação por abas */}
      <div
        role="tablist"
        aria-label="Seções de manutenção do banco de dados"
        className="flex flex-wrap gap-2 border-b border-border pb-2"
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                isActive
                  ? "bg-primary/15 text-primary ring-1 ring-primary/30"
                  : "text-muted hover:bg-surface-light hover:text-foreground"
              }`}
            >
              <Icon name={tab.icon} className="h-4 w-4" />
              <span>{tab.label}</span>
              {tab.badge && (
                <Badge color={tab.badgeColor ?? "slate"} className="ml-0.5">
                  {tab.badge}
                </Badge>
              )}
            </button>
          );
        })}
      </div>

      {/* Conteúdo da aba ativa */}
      <div role="tabpanel">
        {activeTab === "health" && (
          <HealthTab
            health={health}
            isLoading={healthQuery.isLoading}
            isFetching={healthQuery.isFetching}
            isError={healthQuery.isError}
            onRefetch={() => void healthQuery.refetch()}
            onGoToMaintenanceConfig={() => setActiveTab("maintenance")}
          />
        )}

        {activeTab === "maintenance" && (
          <MaintenanceTab
            canManage={canManage}
            runs={runs}
            runsLoading={runsQuery.isLoading}
            runsFetching={runsQuery.isFetching}
            runsError={runsQuery.isError}
            onRefetchRuns={() => void runsQuery.refetch()}
            isPollingRun={isPollingRun}
            onTriggerRun={handleTriggerMaintenance}
            isTriggerPending={runMaintenance.isPending}
            settingsData={settingsQuery.data}
            settingsLoading={settingsQuery.isLoading}
            settingsError={settingsQuery.isError}
            onRefetchSettings={() => void settingsQuery.refetch()}
          />
        )}

        {activeTab === "sanitization" && (
          <SanitizationTab
            canManage={canManage}
            onRefreshHealth={() => void healthQuery.refetch()}
          />
        )}

        {activeTab === "storage" && <ObjectStorageTab canManage={canManage} />}
      </div>
    </div>
  );
}
