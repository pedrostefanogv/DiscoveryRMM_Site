import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  ErrorDisplay,
  Icon,
  SkeletonCard,
} from "@/components/ui";
import { useRunSanitization, useSanitizationChecks } from "@/hooks";
import type { SanitizationCheckDescriptor, SanitizationReport } from "@/api";
import { SamplesList } from "./SamplesList";

interface SanitizationTabProps {
  canManage: boolean;
  onRefreshHealth: () => void;
}

function groupCategory(key: string): string {
  if (key.startsWith("appstore-")) return "Loja de Apps";
  if (key.startsWith("workflow-") || key.startsWith("department-")) return "Workflow & Departamentos";
  if (key.startsWith("agent-") || key.startsWith("attachment-")) return "Ativos & Anexos";
  return "Chamados & SLA";
}

export function SanitizationTab({ canManage, onRefreshHealth }: SanitizationTabProps) {
  const queryClient = useQueryClient();
  const checksQuery = useSanitizationChecks();
  const runSanitization = useRunSanitization();

  const [selectedChecks, setSelectedChecks] = useState<string[] | null>(null);
  const [checksExpanded, setChecksExpanded] = useState(false);
  const [onlyPendingInReport, setOnlyPendingInReport] = useState(true);
  const [report, setReport] = useState<SanitizationReport | null>(null);
  const [reportSelectionKey, setReportSelectionKey] = useState<string>("");
  const [confirmOpen, setConfirmOpen] = useState(false);

  const availableChecks = checksQuery.data ?? [];
  const activeChecks = useMemo(
    () => selectedChecks ?? availableChecks.map((c) => c.key),
    [selectedChecks, availableChecks],
  );
  const selectionKey = useMemo(() => [...activeChecks].sort().join(","), [activeChecks]);

  const hasMutatingSelected = useMemo(
    () => availableChecks.some((c) => !c.reportOnly && activeChecks.includes(c.key)),
    [availableChecks, activeChecks],
  );

  const groupedChecks = useMemo(() => {
    const groups = new Map<string, SanitizationCheckDescriptor[]>();
    for (const check of availableChecks) {
      const cat = groupCategory(check.key);
      const list = groups.get(cat) ?? [];
      list.push(check);
      groups.set(cat, list);
    }
    return Array.from(groups.entries());
  }, [availableChecks]);

  const toggleCheck = (key: string) => {
    const current = new Set(activeChecks);
    if (current.has(key)) current.delete(key);
    else current.add(key);
    setSelectedChecks(Array.from(current));
  };

  const run = (dryRun: boolean) => {
    const checksPayload =
      selectedChecks !== null && selectedChecks.length < availableChecks.length
        ? selectedChecks
        : undefined;
    const currentKey = selectionKey;

    runSanitization.mutate(
      { dryRun, checks: checksPayload },
      {
        onSuccess: (data) => {
          setReport(data);
          setReportSelectionKey(currentKey);
          if (dryRun) {
            toast.success("Pré-visualização concluída (nada foi alterado).");
            return;
          }
          toast.success(
            data.totalFixed > 0
              ? `${data.totalFixed} registro(s) corrigido(s).`
              : "Nenhuma inconsistência para corrigir.",
          );
          if (data.totalFixed > 0) {
            void queryClient.invalidateQueries({ queryKey: ["tickets"] });
            onRefreshHealth();
          }
        },
        onError: (error) =>
          toast.error(
            error instanceof Error ? error.message : "Falha ao executar a sanitização.",
          ),
      },
    );
  };

  const isDryRunPending = runSanitization.isPending && runSanitization.variables?.dryRun === true;
  const isApplyPending = runSanitization.isPending && runSanitization.variables?.dryRun === false;

  const matchingDryRunPreview =
    report && report.dryRun && reportSelectionKey === selectionKey ? report : null;

  const reportPendingCount = useMemo(
    () => (report?.checks ?? []).filter((c) => c.found > 0 || Boolean(c.error)).length,
    [report?.checks],
  );

  const visibleReportChecks = useMemo(() => {
    if (!report) return [];
    if (!onlyPendingInReport || reportPendingCount === 0) return report.checks;
    return report.checks.filter((c) => c.found > 0 || Boolean(c.error));
  }, [report, onlyPendingInReport, reportPendingCount]);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="Sanitização de dados"
          subtitle="Detecta e corrige inconsistências lógicas (ex.: chamado sem estado, SLA incoerente, regras órfãs). As correções são idempotentes."
        />

        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={!canManage || runSanitization.isPending || activeChecks.length === 0}
              loading={isDryRunPending}
              onClick={() => run(true)}
            >
              <Icon name="search" className="h-4 w-4" />
              Verificar (sem alterar)
            </Button>
            <Button
              variant="danger"
              disabled={
                !canManage ||
                runSanitization.isPending ||
                activeChecks.length === 0 ||
                !hasMutatingSelected
              }
              loading={isApplyPending}
              onClick={() => setConfirmOpen(true)}
            >
              <Icon name="play_arrow" className="h-4 w-4" />
              Aplicar correções
            </Button>
          </div>

          <div className="rounded-lg border border-border bg-surface-light p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-medium text-foreground">
                <Icon name="fact_check" className="h-4 w-4 text-primary" />
                <span>Verificações selecionadas</span>
                <Badge color="slate">
                  {activeChecks.length} de {availableChecks.length}
                </Badge>
              </div>
              {availableChecks.length > 0 && (
                <button
                  type="button"
                  onClick={() => setChecksExpanded((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  <Icon
                    name={checksExpanded ? "expand_less" : "expand_more"}
                    className="h-4 w-4"
                  />
                  {checksExpanded ? "Recolher lista" : "Selecionar verificações"}
                </button>
              )}
            </div>

            {checksQuery.isLoading ? (
              <div className="mt-2">
                <SkeletonCard />
              </div>
            ) : checksQuery.isError ? (
              <ErrorDisplay
                message="Falha ao carregar as verificações de sanitização."
                onRetry={() => void checksQuery.refetch()}
              />
            ) : checksExpanded ? (
              <div className="mt-3 space-y-3">
                <div className="flex flex-wrap gap-2 text-xs">
                  <button
                    type="button"
                    className="font-medium text-primary hover:underline"
                    onClick={() => setSelectedChecks(availableChecks.map((c) => c.key))}
                  >
                    Selecionar todas
                  </button>
                  <span className="text-muted">·</span>
                  <button
                    type="button"
                    className="font-medium text-primary hover:underline"
                    onClick={() =>
                      setSelectedChecks(
                        availableChecks.filter((c) => !c.reportOnly).map((c) => c.key),
                      )
                    }
                  >
                    Somente corrigíveis
                  </button>
                  <span className="text-muted">·</span>
                  <button
                    type="button"
                    className="font-medium text-muted hover:text-foreground"
                    onClick={() => setSelectedChecks([])}
                  >
                    Limpar seleção
                  </button>
                </div>

                <div className="space-y-3">
                  {groupedChecks.map(([category, checks]) => (
                    <div key={category} className="space-y-1.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                        {category}
                      </p>
                      <ul className="space-y-1.5 text-xs text-muted">
                        {checks.map((check) => {
                          const checked = activeChecks.includes(check.key);
                          return (
                            <li key={check.key}>
                              <label className="flex cursor-pointer items-start gap-2">
                                <input
                                  type="checkbox"
                                  className="mt-0.5 h-3.5 w-3.5 rounded border-border accent-primary"
                                  checked={checked}
                                  disabled={!canManage || runSanitization.isPending}
                                  onChange={() => toggleCheck(check.key)}
                                />
                                <span>
                                  <span className="font-medium text-foreground">{check.title}</span> —{" "}
                                  {check.description}
                                  {check.reportOnly && (
                                    <Badge color="slate" className="ml-2">
                                      somente relatório
                                    </Badge>
                                  )}
                                </span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {!canManage && (
            <p className="text-xs text-muted">
              Você não tem permissão para executar a sanitização (é necessário permissão de
              configuração do servidor).
            </p>
          )}
        </div>
      </Card>

      {report && (
        <Card>
          <CardHeader
            title={report.dryRun ? "Pré-visualização (nada foi alterado)" : "Resultado da sanitização"}
            subtitle={
              `Avaliados: ${report.totalExamined} · encontrados: ${report.totalFound} · corrigidos: ${report.totalFixed}`
            }
            action={
              <div className="flex flex-wrap items-center gap-2">
                {reportPendingCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setOnlyPendingInReport((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-light px-2.5 py-1 text-xs font-medium text-foreground hover:bg-surface-hover"
                  >
                    {onlyPendingInReport
                      ? `Apenas pendências (${reportPendingCount})`
                      : "Mostrar todas"}
                  </button>
                )}
                <Badge color={report.dryRun ? "warning" : "success"}>
                  {report.dryRun ? "Pré-visualização" : "Aplicado"}
                </Badge>
              </div>
            }
          />
          {report.truncated && (
            <p className="mb-3 rounded-lg border border-warning/40 bg-warning/10 p-2 text-xs text-warning">
              A varredura foi truncada pelo teto por verificação. Rode novamente para continuar a
              partir do que sobrou.
            </p>
          )}
          <div className="space-y-3">
            {visibleReportChecks.map((check) => (
              <div key={check.key} className="rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium text-foreground">{check.title}</span>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge color="slate">avaliados {check.examined}</Badge>
                    <Badge color={check.found > 0 ? "warning" : "slate"}>
                      encontrados {check.found}
                    </Badge>
                    <Badge color={check.fixed > 0 ? "success" : "slate"}>
                      corrigidos {check.fixed}
                    </Badge>
                    {check.skipped > 0 && <Badge color="warning">ignorados {check.skipped}</Badge>}
                    {check.hasMore && <Badge color="danger">truncado</Badge>}
                  </div>
                </div>

                {check.error && <p className="mt-1 text-xs text-danger">{check.error}</p>}

                <SamplesList samples={check.samples} initialLimit={8} />

                {check.found === 0 && !check.error && (
                  <p className="mt-1 text-xs text-success">Nenhuma inconsistência encontrada.</p>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Aplicar correções no banco?"
        message={
          <span>
            Isso vai gravar alterações nos registros inconsistentes das verificações selecionadas e
            registrar a auditoria. A ação é idempotente. Verificações &quot;somente relatório&quot;
            nunca alteram dados.{" "}
            {matchingDryRunPreview ? (
              <>
                Pela pré-visualização atual, há{" "}
                <strong>{matchingDryRunPreview.totalFound} inconsistência(s)</strong> encontradas.
              </>
            ) : (
              <>
                Dica: rode <strong>Verificar (sem alterar)</strong> antes para conferir o impacto
                exato.
              </>
            )}
          </span>
        }
        confirmLabel="Aplicar correções"
        tone="danger"
        isLoading={isApplyPending}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          run(false);
        }}
      />
    </div>
  );
}
