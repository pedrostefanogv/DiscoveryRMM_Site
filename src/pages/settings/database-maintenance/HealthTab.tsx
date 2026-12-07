import { useMemo, useState } from "react";
import { Badge, Button, Card, CardHeader, ErrorDisplay, Icon, Input, SkeletonCard } from "@/components/ui";
import { formatBytes as formatBytesBase, formatDateTime as formatDateTimeCanonical } from "@/utils/format";
import type { DatabaseHealthReport, DatabaseHealthSeverity, DatabaseTableStat } from "@/api";
import { SamplesList } from "./SamplesList";

interface HealthTabProps {
  health: DatabaseHealthReport | undefined;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  onRefetch: () => void;
  onGoToMaintenanceConfig: () => void;
}

type SortKey = "totalBytes" | "liveTuples" | "deadTuples" | "deadPercent" | "xidAge" | "table";

const formatBytes = (value?: number | null) => formatBytesBase(value, "0 B");
const formatDateTime = (value?: string | null) => (value ? formatDateTimeCanonical(value, "-") : "nunca");

function severityColor(severity: DatabaseHealthSeverity) {
  if (severity === "critical") return "danger" as const;
  if (severity === "warning") return "warning" as const;
  return "slate" as const;
}

export function HealthTab({
  health,
  isLoading,
  isFetching,
  isError,
  onRefetch,
  onGoToMaintenanceConfig,
}: HealthTabProps) {
  const [onlyPending, setOnlyPending] = useState(true);
  const [tableSearch, setTableSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("totalBytes");
  const [sortDesc, setSortDesc] = useState(true);
  const [showAllTables, setShowAllTables] = useState(false);

  const pendingCount = useMemo(
    () => (health?.issues ?? []).filter((i) => i.count > 0).length,
    [health?.issues],
  );

  const visibleIssues = useMemo(() => {
    if (!health) return [];
    if (!onlyPending || pendingCount === 0) return health.issues;
    return health.issues.filter((i) => i.count > 0);
  }, [health, onlyPending, pendingCount]);

  const filteredTables = useMemo(() => {
    if (!health) return [];
    const term = tableSearch.trim().toLowerCase();
    const list = term
      ? health.tables.filter((t) => t.table.toLowerCase().includes(term))
      : [...health.tables];

    list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === "table") cmp = a.table.localeCompare(b.table);
      else cmp = (a[sortKey] as number) - (b[sortKey] as number);
      return sortDesc ? -cmp : cmp;
    });
    return list;
  }, [health, tableSearch, sortKey, sortDesc]);

  const visibleTables = showAllTables ? filteredTables : filteredTables.slice(0, 25);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDesc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortDesc(key !== "table");
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  if (isError || !health) {
    return (
      <Card>
        <ErrorDisplay
          message="Falha ao consultar o diagnóstico físico do PostgreSQL."
          onRetry={onRefetch}
        />
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Métricas operacionais de runtime */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-surface p-3.5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Cache Hit Ratio</span>
            <Icon name="speed" className="h-4 w-4 text-primary" />
          </div>
          <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">
            {health.cacheHitRatioPercent !== null ? `${health.cacheHitRatioPercent.toFixed(2)}%` : "-"}
          </p>
          <p className="text-[11px] text-muted">Ideal acima de 99%</p>
        </div>

        <div className="rounded-xl border border-border bg-surface p-3.5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Conexões</span>
            <Icon name="monitoring" className="h-4 w-4 text-accent" />
          </div>
          <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">
            {health.activeConnections}
            <span className="text-xs font-normal text-muted">
              {health.maxConnections > 0 ? ` / ${health.maxConnections} máx` : " ativas"}
            </span>
          </p>
          <p className="text-[11px] text-muted">
            {health.idleInTransactionConnections} idle in transaction
          </p>
        </div>

        <div className="rounded-xl border border-border bg-surface p-3.5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Autovacuum</span>
            <Icon name="cleaning_services" className="h-4 w-4 text-success" />
          </div>
          <p className="mt-1 text-lg font-semibold text-foreground">
            {health.autovacuumEnabled === null
              ? "Desconhecido"
              : health.autovacuumEnabled
                ? "Ativo"
                : "Desativado"}
          </p>
          <p className="text-[11px] text-muted">
            {health.activeVacuumWorkers} worker(s) em execução
          </p>
        </div>

        <div className="rounded-xl border border-border bg-surface p-3.5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Locks bloqueantes</span>
            <Icon
              name={health.blockedQueriesCount > 0 ? "warning" : "check_circle"}
              className={`h-4 w-4 ${health.blockedQueriesCount > 0 ? "text-warning" : "text-success"}`}
            />
          </div>
          <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">
            {health.blockedQueriesCount}
          </p>
          <p className="text-[11px] text-muted">Consultas aguardando lock</p>
        </div>
      </div>

      {/* Diagnóstico físico */}
      <Card>
        <CardHeader
          title="Diagnóstico físico do banco"
          subtitle="Somente leitura: índices inválidos, bloat, estatísticas velhas, FKs sem índice, wraparound de XID e locks."
          action={
            <div className="flex flex-wrap items-center gap-2">
              {pendingCount > 0 && (
                <button
                  type="button"
                  onClick={() => setOnlyPending((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-light px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-surface-hover"
                >
                  <Icon name={onlyPending ? "check_circle" : "checklist"} className="h-3.5 w-3.5 text-primary" />
                  {onlyPending ? `Apenas pendências (${pendingCount})` : "Mostrar todas"}
                </button>
              )}
              <Button
                variant="secondary"
                size="sm"
                disabled={isFetching}
                loading={isFetching}
                onClick={onRefetch}
              >
                <Icon name="refresh" className="h-4 w-4" />
                Atualizar
              </Button>
            </div>
          }
        />

        <div className="space-y-3">
          <div className="flex flex-wrap gap-2 text-xs">
            <Badge color="slate">
              <Icon name="database" className="mr-1 h-3 w-3" /> banco {formatBytes(health.databaseSizeBytes)}
            </Badge>
            <Badge color="slate">tabelas {formatBytes(health.totalTableSizeBytes)}</Badge>
            <Badge color="slate">{health.tables.length} tabelas</Badge>
            {health.generatedAtUtc && (
              <Badge color="slate">atualizado em {formatDateTime(health.generatedAtUtc)}</Badge>
            )}
          </div>

          {visibleIssues.map((issue) => (
            <div key={issue.key} className="rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-foreground">{issue.title}</span>
                <Badge color={issue.count === 0 ? "success" : severityColor(issue.severity)}>
                  {issue.count === 0 ? "0 · OK" : issue.count}
                </Badge>
              </div>
              {issue.count === 0 ? (
                <p className="mt-1 text-xs text-success">Nada a reportar.</p>
              ) : (
                <>
                  <SamplesList samples={issue.samples} initialLimit={6} />
                  {issue.key === "foreign-keys-without-index" && (
                    <p className="mt-2 text-[11px] text-muted">
                      A manutenção cria esses índices automaticamente (<code>CONCURRENTLY IF NOT EXISTS</code>).
                      Você pode ajustar isso em{" "}
                      <button
                        type="button"
                        onClick={onGoToMaintenanceConfig}
                        className="font-medium text-primary hover:underline"
                      >
                        Manutenção &amp; Agendamento
                      </button>
                      .
                    </p>
                  )}
                  {issue.key === "foreign-keys-without-leading-index" && (
                    <p className="mt-2 text-[11px] text-muted">
                      Existe índice contendo a coluna, mas ela não é a primeira — o lookup do FK não o
                      aproveita. Criar outro índice pode ser redundante; avalie caso a caso.
                    </p>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      </Card>

      {/* Explorador de tabelas */}
      <Card>
        <CardHeader
          title="Maiores tabelas e bloat"
          subtitle={`Mostrando ${visibleTables.length} de ${filteredTables.length} tabela(s) do schema public.`}
          action={
            <div className="w-56">
              <Input
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="Filtrar tabela..."
                aria-label="Filtrar tabela"
              />
            </div>
          }
        />

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border text-[11px] uppercase tracking-wider text-muted">
                <SortHeader label="Tabela" active={sortKey === "table"} desc={sortDesc} onClick={() => toggleSort("table")} />
                <SortHeader label="Tamanho" active={sortKey === "totalBytes"} desc={sortDesc} onClick={() => toggleSort("totalBytes")} align="right" />
                <SortHeader label="Vivas" active={sortKey === "liveTuples"} desc={sortDesc} onClick={() => toggleSort("liveTuples")} align="right" />
                <SortHeader label="Mortas" active={sortKey === "deadTuples"} desc={sortDesc} onClick={() => toggleSort("deadTuples")} align="right" />
                <SortHeader label="Bloat %" active={sortKey === "deadPercent"} desc={sortDesc} onClick={() => toggleSort("deadPercent")} align="right" />
                <th className="px-2 py-2 font-medium">Último Vacuum</th>
                <th className="px-2 py-2 font-medium">Último Analyze</th>
                <SortHeader label="Idade XID" active={sortKey === "xidAge"} desc={sortDesc} onClick={() => toggleSort("xidAge")} align="right" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {visibleTables.map((t: DatabaseTableStat) => {
                const lastVacuum = t.lastVacuumUtc ?? t.lastAutovacuumUtc;
                return (
                  <tr key={t.table} className="hover:bg-surface-light/50">
                    <td className="px-2 py-2 font-mono font-medium text-foreground">{t.table}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-foreground">{formatBytes(t.totalBytes)}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-muted">{t.liveTuples.toLocaleString("pt-BR")}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-muted">{t.deadTuples.toLocaleString("pt-BR")}</td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      <span className={t.deadPercent >= 20 && t.deadTuples >= 1000 ? "font-semibold text-warning" : "text-muted"}>
                        {t.deadPercent.toFixed(1)}%
                      </span>
                    </td>
                    <td className="px-2 py-2 text-muted">{formatDateTime(lastVacuum)}</td>
                    <td className="px-2 py-2 text-muted">{formatDateTime(t.lastAnalyzeUtc)}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-muted">{t.xidAge.toLocaleString("pt-BR")}</td>
                  </tr>
                );
              })}
              {visibleTables.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-2 py-6 text-center text-muted">
                    Nenhuma tabela encontrada para o filtro atual.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {filteredTables.length > 25 && (
          <div className="mt-3 flex justify-center">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowAllTables((prev) => !prev)}
            >
              {showAllTables ? "Mostrar apenas top 25" : `Mostrar todas (${filteredTables.length})`}
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}

function SortHeader({
  label,
  active,
  desc,
  onClick,
  align = "left",
}: {
  label: string;
  active: boolean;
  desc: boolean;
  onClick: () => void;
  align?: "left" | "right";
}) {
  return (
    <th className={`px-2 py-2 font-medium ${align === "right" ? "text-right" : "text-left"}`}>
      <button
        type="button"
        onClick={onClick}
        className={`inline-flex items-center gap-1 hover:text-foreground ${active ? "text-foreground" : ""}`}
      >
        {label}
        {active && (
          <Icon name={desc ? "expand_more" : "expand_less"} className="h-3.5 w-3.5" />
        )}
      </button>
    </th>
  );
}
