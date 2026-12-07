import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  ErrorDisplay,
  Icon,
  Select,
  SkeletonCard,
} from "@/components/ui";
import { formatBytes as formatBytesBase } from "@/utils/format";
import { useObjectStorageSanitizationChecks, useRunObjectStorageSanitization } from "@/hooks";
import type { ObjectStorageSanitizationReport } from "@/api";
import { SamplesList } from "./SamplesList";

interface ObjectStorageTabProps {
  canManage: boolean;
}

const formatStorageBytes = (bytes?: number | null) => formatBytesBase(bytes, "0 B");

export function ObjectStorageTab({ canManage }: ObjectStorageTabProps) {
  const storageChecksQuery = useObjectStorageSanitizationChecks();
  const runStorageSanitization = useRunObjectStorageSanitization();

  const [storageReport, setStorageReport] = useState<ObjectStorageSanitizationReport | null>(null);
  const [storageMinAgeHours, setStorageMinAgeHours] = useState("24");
  const [confirmStorageOpen, setConfirmStorageOpen] = useState(false);
  const [selectedStorageChecks, setSelectedStorageChecks] = useState<string[] | null>(null);
  const [onlyPendingInReport, setOnlyPendingInReport] = useState(false);

  const availableStorageChecks = storageChecksQuery.data ?? [];
  const activeStorageChecks = useMemo(
    () => selectedStorageChecks ?? availableStorageChecks.map((check) => check.key),
    [selectedStorageChecks, availableStorageChecks],
  );
  const hasMutatingStorageCheckSelected = availableStorageChecks.some(
    (check) => !check.reportOnly && activeStorageChecks.includes(check.key),
  );

  const includesCustomAssets = activeStorageChecks.includes("object-storage-orphan-custom-assets");
  const includesFileHub = activeStorageChecks.includes("object-storage-orphan-file-hub-assets");

  const affectedPrefixesText = useMemo(() => {
    const prefixes: string[] = [];
    if (includesCustomAssets) prefixes.push("app-store/custom/");
    if (includesFileHub) prefixes.push("file-hub/ e client-uploads/");
    return prefixes.length > 0 ? prefixes.join(" e ") : "os prefixos selecionados";
  }, [includesCustomAssets, includesFileHub]);

  const toggleStorageCheck = (key: string) => {
    const current = new Set(activeStorageChecks);
    if (current.has(key)) current.delete(key);
    else current.add(key);
    setSelectedStorageChecks(Array.from(current));
  };

  const runStorage = (dryRun: boolean) => {
    const checksPayload =
      selectedStorageChecks !== null && selectedStorageChecks.length < availableStorageChecks.length
        ? selectedStorageChecks
        : undefined;
    runStorageSanitization.mutate(
      {
        dryRun,
        checks: checksPayload,
        minAgeHours: Number(storageMinAgeHours) || 24,
      },
      {
        onSuccess: (data) => {
          setStorageReport(data);
          if (dryRun) {
            toast.success("Inventário do object storage atualizado (nada foi apagado).");
            return;
          }
          toast.success(
            data.totalFixed > 0
              ? `${data.totalFixed} objeto(s) órfão(s) removido(s) do object storage.`
              : "Nenhum objeto órfão elegível para remover.",
          );
        },
        onError: (error) =>
          toast.error(
            error instanceof Error
              ? error.message
              : "Falha ao executar a limpeza do object storage.",
          ),
      },
    );
  };

  const isStorageDryRunPending =
    runStorageSanitization.isPending && runStorageSanitization.variables?.dryRun === true;
  const isStorageApplyPending =
    runStorageSanitization.isPending && runStorageSanitization.variables?.dryRun === false;

  const matchingDryRunPreview =
    storageReport &&
    storageReport.dryRun &&
    storageReport.minAgeHours === (Number(storageMinAgeHours) || 24)
      ? storageReport
      : null;

  const reportPendingCount = useMemo(
    () => (storageReport?.checks ?? []).filter((c) => c.found > 0 || Boolean(c.error)).length,
    [storageReport?.checks],
  );

  const visibleChecks = useMemo(() => {
    if (!storageReport) return [];
    if (!onlyPendingInReport || reportPendingCount === 0) return storageReport.checks;
    return storageReport.checks.filter((c) => c.found > 0 || Boolean(c.error));
  }, [storageReport, onlyPendingInReport, reportPendingCount]);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="Object storage (S3)"
          subtitle="Inventário do bucket e remoção de órfãos em app-store/custom/ e arquivos expirados da Central de Arquivos (file-hub/ e client-uploads/). Anexos de chamados, relatórios e imagens de KB (clients/) nunca são tocados."
        />

        <div className="space-y-4">
          <div className="rounded-lg border border-border bg-surface-light p-3 text-sm">
            <div className="mb-2 flex items-center gap-2 font-medium text-foreground">
              <Icon name="checklist" className="h-4 w-4 text-primary" />
              Verificações executadas
            </div>
            {storageChecksQuery.isLoading ? (
              <SkeletonCard />
            ) : storageChecksQuery.isError ? (
              <ErrorDisplay
                message="Falha ao carregar as verificações do object storage."
                onRetry={() => void storageChecksQuery.refetch()}
              />
            ) : availableStorageChecks.length === 0 ? (
              <p className="text-xs text-muted">Nenhuma verificação disponível.</p>
            ) : (
              <ul className="space-y-1.5 text-xs text-muted">
                {availableStorageChecks.map((check) => {
                  const checked = activeStorageChecks.includes(check.key);
                  return (
                    <li key={check.key}>
                      <label className="flex cursor-pointer items-start gap-2">
                        <input
                          type="checkbox"
                          className="mt-0.5 h-3.5 w-3.5 rounded border-border accent-primary"
                          checked={checked}
                          disabled={!canManage || runStorageSanitization.isPending}
                          onChange={() => toggleStorageCheck(check.key)}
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
            )}
          </div>

          <div className="w-64">
            <Select
              label="Idade mínima para considerar órfão"
              options={[
                { value: "1", label: "1 hora" },
                { value: "6", label: "6 horas" },
                { value: "24", label: "24 horas (padrão)" },
                { value: "168", label: "7 dias" },
              ]}
              value={storageMinAgeHours}
              disabled={!canManage || runStorageSanitization.isPending}
              onChange={(event) => setStorageMinAgeHours(event.target.value)}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={
                !canManage ||
                runStorageSanitization.isPending ||
                activeStorageChecks.length === 0
              }
              loading={isStorageDryRunPending}
              onClick={() => runStorage(true)}
            >
              <Icon name="search" className="h-4 w-4" />
              Analisar (sem apagar)
            </Button>
            <Button
              variant="danger"
              disabled={
                !canManage ||
                runStorageSanitization.isPending ||
                !hasMutatingStorageCheckSelected
              }
              loading={isStorageApplyPending}
              onClick={() => setConfirmStorageOpen(true)}
            >
              <Icon name="delete" className="h-4 w-4" />
              Limpar órfãos
            </Button>
          </div>

          {!canManage && (
            <p className="text-xs text-muted">
              Você não tem permissão para executar a limpeza do object storage (é necessário
              permissão de configuração do servidor).
            </p>
          )}
        </div>
      </Card>

      {storageReport && (
        <Card>
          <CardHeader
            title={
              storageReport.dryRun
                ? "Object storage — pré-visualização (nada foi alterado)"
                : "Object storage — limpeza aplicada"
            }
            subtitle={
              `Objetos no bucket: ${storageReport.totalObjects} (${formatStorageBytes(storageReport.totalBytes)})` +
              ` · órfãos: ${storageReport.totalFound} (${formatStorageBytes(storageReport.totalFoundBytes)})` +
              ` · removidos: ${storageReport.totalFixed} (${formatStorageBytes(storageReport.totalFixedBytes)})` +
              ` · idade mínima: ${storageReport.minAgeHours} h`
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
                <Badge color={storageReport.dryRun ? "warning" : "success"}>
                  {storageReport.dryRun ? "Pré-visualização" : "Aplicado"}
                </Badge>
              </div>
            }
          />

          {storageReport.truncated && (
            <p className="mb-3 rounded-lg border border-warning/40 bg-warning/10 p-2 text-xs text-warning">
              A varredura do bucket foi truncada: os totais acima são parciais. Rode novamente para
              continuar.
            </p>
          )}

          {storageReport.inventory.length > 0 && (
            <div className="mb-4 rounded-lg border border-border p-3">
              <p className="mb-2.5 text-sm font-medium text-foreground">Inventário por prefixo</p>
              <div className="space-y-2.5">
                {storageReport.inventory.map((entry) => {
                  const pct =
                    storageReport.totalBytes > 0
                      ? Math.min(
                          100,
                          Math.round((entry.bytes / storageReport.totalBytes) * 1000) / 10,
                        )
                      : 0;
                  return (
                    <div key={entry.prefix} className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-mono font-medium text-foreground">
                          {entry.prefix}
                        </span>
                        <span className="text-muted">
                          {entry.objects} objeto(s) · {formatStorageBytes(entry.bytes)} (
                          {pct.toFixed(1)}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-light">
                        <div
                          className="h-full rounded-full bg-primary transition-[width] duration-300"
                          style={{ width: `${Math.max(pct, entry.bytes > 0 ? 2 : 0)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-3">
            {visibleChecks.map((check) => (
              <div key={check.key} className="rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium text-foreground">{check.title}</span>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge color="slate">avaliados {check.examined}</Badge>
                    <Badge color={check.found > 0 ? "warning" : "slate"}>
                      órfãos {check.found} ({formatStorageBytes(check.foundBytes)})
                    </Badge>
                    <Badge color={check.fixed > 0 ? "success" : "slate"}>
                      removidos {check.fixed} ({formatStorageBytes(check.fixedBytes)})
                    </Badge>
                    {check.skipped > 0 && (
                      <Badge color="warning">preservados {check.skipped}</Badge>
                    )}
                    {check.hasMore && <Badge color="danger">truncado</Badge>}
                  </div>
                </div>

                {check.error && <p className="mt-1 text-xs text-danger">{check.error}</p>}

                <SamplesList samples={check.samples} initialLimit={10} />

                {check.found === 0 && !check.error && (
                  <p className="mt-1 text-xs text-success">Nada para limpar nesta verificação.</p>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={confirmStorageOpen}
        title="Limpar objetos órfãos do bucket"
        message={
          <span>
            Os objetos órfãos em <strong>{affectedPrefixesText}</strong> sem vínculo ativo e sem
            alteração há mais de <strong>{storageMinAgeHours} hora(s)</strong> serão apagados do
            object storage.{" "}
            {matchingDryRunPreview ? (
              <>
                Pela pré-visualização atual, serão processados{" "}
                <strong>
                  {matchingDryRunPreview.totalFound} item(ns) (
                  {formatStorageBytes(matchingDryRunPreview.totalFoundBytes)})
                </strong>
                . Esta ação é irreversível.
              </>
            ) : (
              <>
                É irreversível — rode <strong>Analisar (sem apagar)</strong> antes para ver a lista
                exata.
              </>
            )}
          </span>
        }
        confirmLabel="Limpar órfãos"
        tone="danger"
        isLoading={isStorageApplyPending}
        onClose={() => setConfirmStorageOpen(false)}
        onConfirm={() => {
          setConfirmStorageOpen(false);
          runStorage(false);
        }}
      />
    </div>
  );
}
