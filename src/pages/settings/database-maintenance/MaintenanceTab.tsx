import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  ErrorDisplay,
  Icon,
  Input,
  Select,
  SkeletonCard,
} from "@/components/ui";
import { formatBytes as formatBytesBase, formatDateTime as formatDateTimeCanonical } from "@/utils/format";
import {
  useDatabaseMaintenanceRunDetail,
  useUpdateDatabaseMaintenanceSettings,
} from "@/hooks";
import type {
  DatabaseMaintenanceConfig,
  DatabaseMaintenanceRun,
  DatabaseMaintenanceSettingsPayload,
  DatabaseRetentionConfig,
  ReindexScope,
  VacuumFullScope,
} from "@/api";

interface MaintenanceTabProps {
  canManage: boolean;
  runs: DatabaseMaintenanceRun[];
  runsLoading: boolean;
  runsFetching: boolean;
  runsError: boolean;
  onRefetchRuns: () => void;
  isPollingRun: boolean;
  onTriggerRun: () => void;
  isTriggerPending: boolean;
  settingsData: DatabaseMaintenanceSettingsPayload | undefined;
  settingsLoading: boolean;
  settingsError: boolean;
  onRefetchSettings: () => void;
}

const CRON_PRESETS = [
  { value: "0 0 3 ? * SUN", label: "Semanal — Domingo às 03:00 UTC (padrão)" },
  { value: "0 0 3 * * ?", label: "Diário — Todos os dias às 03:00 UTC" },
  { value: "0 0 4 ? * SAT", label: "Semanal — Sábado às 04:00 UTC" },
  { value: "0 0 2 1 * ?", label: "Mensal — Dia 1 às 02:00 UTC" },
];

const formatBytes = (value?: number | null) => formatBytesBase(value, "0 B");
const formatDateTime = (value: string) => formatDateTimeCanonical(value, "-");

function formatDuration(startIso: string, endIso: string): string {
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return "-";
  const totalSec = Math.round((end - start) / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}m ${sec}s`;
}

function RunDetailPanel({ runId }: { runId: string }) {
  const detailQuery = useDatabaseMaintenanceRunDetail(runId);

  if (detailQuery.isLoading) {
    return <p className="mt-2 text-xs text-muted">Carregando operações da execução...</p>;
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <div className="mt-2 flex items-center gap-2 text-xs text-danger">
        <span>Não foi possível carregar os detalhes das operações.</span>
        <button
          type="button"
          onClick={() => void detailQuery.refetch()}
          className="font-medium text-primary hover:underline"
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  const ops = detailQuery.data.operations;
  if (ops.length === 0) {
    return <p className="mt-2 text-xs text-muted">Nenhuma operação detalhada registrada.</p>;
  }

  return (
    <div className="mt-3 max-h-72 overflow-auto rounded-lg border border-border bg-surface-light/60">
      <table className="w-full text-left text-[11px]">
        <thead className="sticky top-0 bg-surface-light text-muted">
          <tr className="border-b border-border">
            <th className="px-2.5 py-1.5 font-medium">Fase</th>
            <th className="px-2.5 py-1.5 font-medium">Alvo</th>
            <th className="px-2.5 py-1.5 font-medium">Status</th>
            <th className="px-2.5 py-1.5 text-right font-medium">Duração</th>
            <th className="px-2.5 py-1.5 font-medium">Erro</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/50">
          {ops.map((op, idx) => (
            <tr key={`${op.phase}-${op.target}-${idx}`}>
              <td className="px-2.5 py-1.5 font-mono text-foreground">{op.phase}</td>
              <td className="px-2.5 py-1.5 font-mono text-foreground">{op.target}</td>
              <td className="px-2.5 py-1.5">
                <Badge color={op.ok ? "success" : "danger"}>{op.ok ? "ok" : "falha"}</Badge>
              </td>
              <td className="px-2.5 py-1.5 text-right tabular-nums text-muted">{op.durationMs} ms</td>
              <td className="px-2.5 py-1.5 font-mono text-danger">{op.error ?? "-"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MaintenanceTab({
  canManage,
  runs,
  runsLoading,
  runsFetching,
  runsError,
  onRefetchRuns,
  isPollingRun,
  onTriggerRun,
  isTriggerPending,
  settingsData,
  settingsLoading,
  settingsError,
  onRefetchSettings,
}: MaintenanceTabProps) {
  const [confirmMaintenanceOpen, setConfirmMaintenanceOpen] = useState(false);
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [maintenanceDraft, setMaintenanceDraft] = useState<DatabaseMaintenanceConfig | null>(null);
  const [retentionDraft, setRetentionDraft] = useState<DatabaseRetentionConfig | null>(null);

  const updateSettings = useUpdateDatabaseMaintenanceSettings();

  useEffect(() => {
    if (settingsData) {
      setMaintenanceDraft(settingsData.maintenance);
      setRetentionDraft(settingsData.retention);
    }
  }, [settingsData]);

  const isDirty = useMemo(() => {
    if (!settingsData || !maintenanceDraft || !retentionDraft) return false;
    return (
      JSON.stringify(settingsData.maintenance) !== JSON.stringify(maintenanceDraft) ||
      JSON.stringify(settingsData.retention) !== JSON.stringify(retentionDraft)
    );
  }, [settingsData, maintenanceDraft, retentionDraft]);

  const selectedCronPreset = useMemo(() => {
    if (!maintenanceDraft) return "custom";
    return CRON_PRESETS.some((p) => p.value === maintenanceDraft.schedule)
      ? maintenanceDraft.schedule
      : "custom";
  }, [maintenanceDraft]);

  const handleSaveSettings = () => {
    if (!maintenanceDraft || !retentionDraft) return;
    updateSettings.mutate(
      { maintenance: maintenanceDraft, retention: retentionDraft },
      {
        onSuccess: () => {
          toast.success("Política de manutenção e retenção salva.");
        },
        onError: (err) => {
          toast.error(err instanceof Error ? err.message : "Falha ao salvar as configurações.");
        },
      },
    );
  };

  return (
    <div className="space-y-6">
      {/* Histórico & Disparo */}
      <Card>
        <CardHeader
          title="Execuções da manutenção física (VACUUM / REINDEX / ANALYZE)"
          subtitle="Executada pelo job agendado; o disparo manual roda a mesma rotina imediatamente."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={runsFetching}
                loading={runsFetching}
                onClick={onRefetchRuns}
              >
                <Icon name="refresh" className="h-4 w-4" />
                Atualizar
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={!canManage || isTriggerPending}
                loading={isTriggerPending}
                onClick={() => setConfirmMaintenanceOpen(true)}
              >
                <Icon name="build" className="h-4 w-4" />
                Executar agora
              </Button>
            </div>
          }
        />

        {isPollingRun && (
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-xs text-foreground">
            <Icon name="refresh" className="h-4 w-4 animate-spin text-primary" />
            <span>
              Manutenção disparada em segundo plano — atualizando o histórico automaticamente...
            </span>
          </div>
        )}

        {runsLoading ? (
          <SkeletonCard />
        ) : runsError ? (
          <ErrorDisplay
            message="Falha ao carregar o histórico de manutenção."
            onRetry={onRefetchRuns}
          />
        ) : runs.length === 0 ? (
          <p className="text-xs text-muted">Nenhuma execução registrada ainda.</p>
        ) : (
          <div className="space-y-2">
            {runs.map((run) => {
              const isExpanded = expandedRunId === run.id;
              return (
                <div key={run.id} className="rounded-lg border border-border p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setExpandedRunId(isExpanded ? null : run.id)}
                      className="flex items-center gap-2 font-medium text-foreground hover:text-primary"
                    >
                      <Icon
                        name={isExpanded ? "expand_less" : "expand_more"}
                        className="h-4 w-4 text-muted"
                      />
                      <Icon name="history" className="h-4 w-4 text-muted" />
                      <span>{formatDateTime(run.startedAtUtc)}</span>
                    </button>

                    <div className="flex flex-wrap items-center gap-2">
                      <Badge color={run.succeeded ? "success" : "danger"}>
                        {run.succeeded ? "concluída" : "com falhas"}
                      </Badge>
                      <Badge color="slate">{formatDuration(run.startedAtUtc, run.finishedAtUtc)}</Badge>
                      <Badge color="slate">{run.successCount} ok</Badge>
                      {run.errorCount > 0 && (
                        <Badge color="danger">{run.errorCount} erro(s)</Badge>
                      )}
                      <Badge color="slate">{run.tableCount} tabelas</Badge>
                      {run.databaseSizeBytes > 0 && (
                        <Badge color="slate">banco {formatBytes(run.databaseSizeBytes)}</Badge>
                      )}
                      {run.reclaimedBytes > 0 ? (
                        <Badge color="success">liberado {formatBytes(run.reclaimedBytes)}</Badge>
                      ) : run.reclaimedBytes < 0 ? (
                        <Badge color="slate">+{formatBytes(Math.abs(run.reclaimedBytes))}</Badge>
                      ) : null}
                    </div>
                  </div>

                  {run.errorMessage && (
                    <p className="mt-2 font-mono text-[11px] text-danger">{run.errorMessage}</p>
                  )}

                  {isExpanded && <RunDetailPanel runId={run.id} />}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Política & Agendamento */}
      <Card>
        <CardHeader
          title="Política de manutenção e agendamento"
          subtitle="Configure a janela cron, rotinas físicas do PostgreSQL e retenção do histórico."
          action={
            <Button
              variant="primary"
              size="sm"
              disabled={!canManage || !isDirty || updateSettings.isPending}
              loading={updateSettings.isPending}
              onClick={handleSaveSettings}
            >
              <Icon name="save" className="h-4 w-4" />
              Salvar configurações
            </Button>
          }
        />

        {settingsLoading ? (
          <SkeletonCard />
        ) : settingsError || !maintenanceDraft || !retentionDraft ? (
          <ErrorDisplay
            message="Falha ao carregar as configurações de manutenção."
            onRetry={onRefetchSettings}
          />
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-border p-3.5">
                <label className="flex cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
                    checked={maintenanceDraft.enabled}
                    disabled={!canManage}
                    onChange={(e) =>
                      setMaintenanceDraft({ ...maintenanceDraft, enabled: e.target.checked })
                    }
                  />
                  <span>
                    <span className="block text-sm font-medium text-foreground">
                      Manutenção agendada ativa
                    </span>
                    <span className="block text-xs text-muted">
                      Executa automaticamente no horário definido pelo cron abaixo.
                    </span>
                  </span>
                </label>
              </div>

              <div className="space-y-2 rounded-lg border border-border p-3.5">
                <Select
                  label="Frequência do agendamento (Quartz Cron UTC)"
                  options={[
                    ...CRON_PRESETS,
                    { value: "custom", label: "Personalizado..." },
                  ]}
                  value={selectedCronPreset}
                  disabled={!canManage}
                  onChange={(e) => {
                    if (e.target.value !== "custom") {
                      setMaintenanceDraft({ ...maintenanceDraft, schedule: e.target.value });
                    }
                  }}
                />
                <Input
                  label="Expressão Cron"
                  value={maintenanceDraft.schedule}
                  disabled={!canManage}
                  onChange={(e) =>
                    setMaintenanceDraft({ ...maintenanceDraft, schedule: e.target.value })
                  }
                  placeholder="0 0 3 ? * SUN"
                />
              </div>
            </div>

            {/* Rotinas leves e seguras */}
            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
                Rotinas padrão (não bloqueiam escrita)
              </h4>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {[
                  {
                    key: "vacuumAnalyze" as const,
                    title: "VACUUM ANALYZE",
                    desc: "Libera tuplas mortas para reuso e atualiza estatísticas.",
                  },
                  {
                    key: "vacuumFreeze" as const,
                    title: "VACUUM FREEZE",
                    desc: "Previne wraparound de XID em tabelas com transações antigas.",
                  },
                  {
                    key: "analyze" as const,
                    title: "ANALYZE (estatísticas desatualizadas)",
                    desc: "Atualiza o planner apenas em tabelas sem análise recente.",
                  },
                  {
                    key: "createMissingForeignKeyIndexes" as const,
                    title: "Criar índices de FK ausentes",
                    desc: "Cria índices CONCURRENTLY para FKs sem índice.",
                  },
                  {
                    key: "reindexConcurrently" as const,
                    title: "REINDEX CONCURRENTLY",
                    desc: "Reconstrói índices sem bloquear leituras e escritas.",
                  },
                ].map((item) => (
                  <label
                    key={item.key}
                    className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border p-3 text-xs hover:bg-surface-light/40"
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
                      checked={maintenanceDraft[item.key]}
                      disabled={!canManage}
                      onChange={(e) =>
                        setMaintenanceDraft({
                          ...maintenanceDraft,
                          [item.key]: e.target.checked,
                        })
                      }
                    />
                    <span>
                      <span className="block text-sm font-medium text-foreground">{item.title}</span>
                      <span className="text-muted">{item.desc}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>

            {/* Rotinas pesadas */}
            <div className="rounded-lg border border-warning/30 bg-warning/5 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-medium text-foreground">
                    Operações intensivas (VACUUM FULL &amp; REINDEX)
                  </h4>
                  <p className="text-xs text-muted">
                    VACUUM FULL aplica lock exclusivo na tabela durante a reescrita. Use fora do horário de pico.
                  </p>
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-border accent-primary"
                    checked={maintenanceDraft.vacuumFull}
                    disabled={!canManage}
                    onChange={(e) =>
                      setMaintenanceDraft({ ...maintenanceDraft, vacuumFull: e.target.checked })
                    }
                  />
                  Habilitar VACUUM FULL
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Select
                  label="Escopo do VACUUM FULL"
                  value={maintenanceDraft.vacuumFullScope}
                  disabled={!canManage || !maintenanceDraft.vacuumFull}
                  options={[
                    { value: "bloated", label: "Apenas tabelas com bloat (recomendado)" },
                    { value: "all", label: "Todas as tabelas" },
                    { value: "none", label: "Desligado" },
                  ]}
                  onChange={(e) =>
                    setMaintenanceDraft({
                      ...maintenanceDraft,
                      vacuumFullScope: e.target.value as VacuumFullScope,
                    })
                  }
                />
                <Input
                  label="Limiar de bloat (%)"
                  type="number"
                  min={1}
                  max={1000}
                  value={maintenanceDraft.vacuumFullBloatPercent}
                  disabled={!canManage}
                  onChange={(e) =>
                    setMaintenanceDraft({
                      ...maintenanceDraft,
                      vacuumFullBloatPercent: Number(e.target.value) || 20,
                    })
                  }
                />
                <Select
                  label="Escopo do REINDEX"
                  value={maintenanceDraft.reindexScope}
                  disabled={!canManage}
                  options={[
                    { value: "invalid", label: "Somente índices inválidos (recomendado)" },
                    { value: "all", label: "Todos os índices" },
                    { value: "none", label: "Desligado (inválidos sempre são reparados)" },
                  ]}
                  onChange={(e) =>
                    setMaintenanceDraft({
                      ...maintenanceDraft,
                      reindexScope: e.target.value as ReindexScope,
                    })
                  }
                />
              </div>
            </div>

            {/* Avançado e retenção */}
            <div>
              <button
                type="button"
                onClick={() => setShowAdvanced((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
              >
                <Icon name={showAdvanced ? "expand_less" : "expand_more"} className="h-4 w-4" />
                {showAdvanced ? "Ocultar parâmetros avançados e retenção" : "Mostrar parâmetros avançados e retenção"}
              </button>

              {showAdvanced && (
                <div className="mt-3 space-y-4 rounded-lg border border-border bg-surface-light/40 p-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Input
                      label="lock_timeout (segundos)"
                      type="number"
                      min={0}
                      max={3600}
                      value={maintenanceDraft.lockTimeoutSeconds}
                      disabled={!canManage}
                      onChange={(e) =>
                        setMaintenanceDraft({
                          ...maintenanceDraft,
                          lockTimeoutSeconds: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                    />
                    <Input
                      label="maintenance_work_mem (MB)"
                      type="number"
                      min={16}
                      max={4096}
                      value={maintenanceDraft.maintenanceWorkMemMb}
                      disabled={!canManage}
                      onChange={(e) =>
                        setMaintenanceDraft({
                          ...maintenanceDraft,
                          maintenanceWorkMemMb: Number(e.target.value) || 256,
                        })
                      }
                    />
                    <Input
                      label="Máx. tabelas por execução (0 = sem limite)"
                      type="number"
                      min={0}
                      value={maintenanceDraft.maxTablesPerRun}
                      disabled={!canManage}
                      onChange={(e) =>
                        setMaintenanceDraft({
                          ...maintenanceDraft,
                          maxTablesPerRun: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                    />
                    <Input
                      label="Reanalisar após (dias)"
                      type="number"
                      min={0}
                      max={3650}
                      value={maintenanceDraft.analyzeStaleAfterDays}
                      disabled={!canManage}
                      onChange={(e) =>
                        setMaintenanceDraft({
                          ...maintenanceDraft,
                          analyzeStaleAfterDays: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                    />
                    <Input
                      label="Idade mínima de XID (FREEZE)"
                      type="number"
                      min={1000000}
                      value={maintenanceDraft.freezeMinXidAge}
                      disabled={!canManage}
                      onChange={(e) =>
                        setMaintenanceDraft({
                          ...maintenanceDraft,
                          freezeMinXidAge: Number(e.target.value) || 100000000,
                        })
                      }
                    />
                    <Input
                      label="Prefixo de índice de FK"
                      value={maintenanceDraft.foreignKeyIndexPrefix}
                      disabled={!canManage}
                      onChange={(e) =>
                        setMaintenanceDraft({
                          ...maintenanceDraft,
                          foreignKeyIndexPrefix: e.target.value,
                        })
                      }
                    />
                  </div>

                  <div className="border-t border-border pt-3">
                    <h5 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
                      Retenção automática de dados (dias)
                    </h5>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                      <Input
                        label="Histórico de manutenção"
                        type="number"
                        min={7}
                        max={3650}
                        value={retentionDraft.maintenanceRunRetentionDays}
                        disabled={!canManage}
                        onChange={(e) =>
                          setRetentionDraft({
                            ...retentionDraft,
                            maintenanceRunRetentionDays: Number(e.target.value) || 180,
                          })
                        }
                      />
                      <Input
                        label="Logs do servidor"
                        type="number"
                        min={1}
                        max={3650}
                        value={retentionDraft.logRetentionDays}
                        disabled={!canManage}
                        onChange={(e) =>
                          setRetentionDraft({
                            ...retentionDraft,
                            logRetentionDays: Number(e.target.value) || 90,
                          })
                        }
                      />
                      <Input
                        label="Amostras brutas de sensores"
                        type="number"
                        min={1}
                        max={3650}
                        value={retentionDraft.sensorRawSampleRetentionDays}
                        disabled={!canManage}
                        onChange={(e) =>
                          setRetentionDraft({
                            ...retentionDraft,
                            sensorRawSampleRetentionDays: Number(e.target.value) || 7,
                          })
                        }
                      />
                      <Input
                        label="Telemetria P2P"
                        type="number"
                        min={1}
                        max={3650}
                        value={retentionDraft.telemetryRetentionDays}
                        disabled={!canManage}
                        onChange={(e) =>
                          setRetentionDraft({
                            ...retentionDraft,
                            telemetryRetentionDays: Number(e.target.value) || 30,
                          })
                        }
                      />
                      <Input
                        label="Comandos de agentes"
                        type="number"
                        min={1}
                        max={3650}
                        value={retentionDraft.agentCommandRetentionDays}
                        disabled={!canManage}
                        onChange={(e) =>
                          setRetentionDraft({
                            ...retentionDraft,
                            agentCommandRetentionDays: Number(e.target.value) || 30,
                          })
                        }
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {!canManage && (
              <p className="text-xs text-muted">
                Você não tem permissão para alterar configurações de manutenção do servidor.
              </p>
            )}
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={confirmMaintenanceOpen}
        title="Executar manutenção física agora?"
        message={
          <span>
            Isso enfileira o job de manutenção (VACUUM/REINDEX/ANALYZE/FREEZE conforme a
            configuração atual). Operações como VACUUM FULL e REINDEX podem consumir I/O ou bloquear
            escrita brevemente — rode preferencialmente fora do horário de pico.
          </span>
        }
        confirmLabel="Executar manutenção"
        tone="danger"
        isLoading={isTriggerPending}
        onClose={() => setConfirmMaintenanceOpen(false)}
        onConfirm={() => {
          setConfirmMaintenanceOpen(false);
          onTriggerRun();
        }}
      />
    </div>
  );
}
