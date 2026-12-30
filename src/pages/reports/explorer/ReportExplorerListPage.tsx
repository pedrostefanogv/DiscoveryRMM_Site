import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import {
  deleteExplorer,
  listExplorers,
  updateExplorer,
  type ExplorerKind,
  type ExplorerVisibility,
  type ReportExplorerDto,
} from "@/api/reportExplorers";
import {
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorDisplay,
  Icon,
  Input,
  Loading,
  Modal,
  PageHeader,
  type Column,
} from "@/components/ui";

type KindFilter = "dashboard" | "report" | "all";
type VisibilityFilter = "all" | ExplorerVisibility;

export default function ReportExplorerListPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [kindFilter, setKindFilter] = useState<KindFilter>("dashboard");
  const [visibilityFilter, setVisibilityFilter] = useState<VisibilityFilter>("all");
  const [showArchived, setShowArchived] = useState(false);
  const [search, setSearch] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ReportExplorerDto | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const {
    data: explorers = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ["report-explorer", "saved", { showArchived }],
    queryFn: () => listExplorers({ includeArchived: showArchived }),
    staleTime: 30_000,
  });

  const counts = useMemo(() => {
    let dashboards = 0;
    let reports = 0;
    for (const item of explorers) {
      if (item.kind === "dashboard") dashboards++;
      else reports++;
    }
    return { total: explorers.length, dashboards, reports };
  }, [explorers]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return explorers.filter((item) => {
      const itemKind = item.kind ?? "report";
      if (kindFilter !== "all" && itemKind !== kindFilter) return false;
      if (visibilityFilter !== "all" && item.visibility !== visibilityFilter) return false;
      if (needle) {
        const sources = item.queryDefinition.dataSources
          .map((ds) => String(ds.datasetType))
          .join(" ");
        const hay = `${item.name} ${item.description ?? ""} ${sources}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [explorers, kindFilter, visibilityFilter, search]);

  const handleToggleKind = async (item: ReportExplorerDto) => {
    const nextKind: ExplorerKind = item.kind === "dashboard" ? "report" : "dashboard";
    setBusyId(item.id);
    try {
      await updateExplorer(item.id, { kind: nextKind });
      toast.success(
        nextKind === "dashboard"
          ? `"${item.name}" marcado como Painel TV.`
          : `"${item.name}" movido para Relatórios.`,
      );
      await queryClient.invalidateQueries({ queryKey: ["report-explorer", "saved"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao alterar tipo do modelo.");
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleArchive = async (item: ReportExplorerDto) => {
    const nextArchived = !item.isArchived;
    setBusyId(item.id);
    try {
      await updateExplorer(item.id, { isArchived: nextArchived });
      toast.success(
        nextArchived
          ? `"${item.name}" desativado (arquivado).`
          : `"${item.name}" reativado.`,
      );
      await queryClient.invalidateQueries({ queryKey: ["report-explorer", "saved"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar status do modelo.");
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteExplorer(deleteTarget.id);
      toast.success(`Modelo "${deleteTarget.name}" removido.`);
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ["report-explorer", "saved"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao excluir modelo.");
    }
  };

  const columns: Column<ReportExplorerDto>[] = [
    {
      key: "name",
      header: "Modelo",
      render: (item) => (
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate(`/reports/explorer/${item.id}`)}
              className="truncate text-left font-semibold text-foreground hover:text-primary hover:underline"
            >
              {item.name}
            </button>
            <Badge color={item.kind === "dashboard" ? "primary" : "slate"}>
              {item.kind === "dashboard" ? "Painel TV" : "Relatório"}
            </Badge>
            {item.isArchived && <Badge color="warning">Desativado</Badge>}
          </div>
          {item.description && (
            <p className="mt-0.5 line-clamp-1 text-xs text-muted">{item.description}</p>
          )}
        </div>
      ),
    },
    {
      key: "visibility",
      header: "Visibilidade",
      render: (item) => (
        <span className="inline-flex items-center gap-1 text-xs text-muted">
          <Icon name={item.visibility === "team" ? "group" : "lock"} className="h-3.5 w-3.5" />
          {item.visibility === "team" ? "Equipe" : "Pessoal"}
        </span>
      ),
    },
    {
      key: "sources",
      header: "Fontes",
      render: (item) => {
        const names = item.queryDefinition.dataSources.map((ds) => String(ds.datasetType));
        return (
          <span className="text-xs text-muted">
            {names.length > 0 ? names.join(", ") : "—"}
          </span>
        );
      },
    },
    {
      key: "widgets",
      header: "Widgets",
      render: (item) => (
        <span className="text-xs font-medium tabular-nums text-foreground">
          {item.widgets.length}
        </span>
      ),
    },
    {
      key: "updatedAt",
      header: "Atualizado em",
      render: (item) => (
        <span className="text-xs text-muted tabular-nums">
          {item.updatedAt ? new Date(item.updatedAt).toLocaleString("pt-BR") : "—"}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Ações",
      render: (item) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => navigate(`/reports/explorer/${item.id}`)}
          >
            <Icon name="edit" className="h-3.5 w-3.5" />
            Abrir
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busyId === item.id}
            onClick={() => void handleToggleKind(item)}
            title={
              item.kind === "dashboard"
                ? "Converter para Relatório"
                : "Promover para Painel TV"
            }
          >
            <Icon
              name={item.kind === "dashboard" ? "article" : "desktop_windows"}
              className="h-3.5 w-3.5"
            />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busyId === item.id}
            onClick={() => void handleToggleArchive(item)}
            title={item.isArchived ? "Reativar modelo" : "Desativar (arquivar) modelo"}
          >
            <Icon
              name={item.isArchived ? "unarchive" : "archive"}
              className="h-3.5 w-3.5"
            />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setDeleteTarget(item)}
            className="text-error hover:bg-error/10"
            title="Excluir modelo"
          >
            <Icon name="delete" className="h-3.5 w-3.5" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <PageHeader
        title="Painéis TV & Modelos Salvos"
        description="Consulte, edite, desative ou exclua os dashboards salvos para Wallboards/TVs e relatórios da Consulta Interativa."
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => navigate("/reports/displays")}>
            <Icon name="desktop_windows" className="h-4 w-4" />
            Telas / Wallboards
          </Button>
          <Button onClick={() => navigate("/reports/explorer")}>
            <Icon name="add" className="h-4 w-4" />
            Novo Painel / Consulta
          </Button>
        </div>
      </PageHeader>

      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Filtrar por tipo"
              className="inline-flex rounded-xl border border-border bg-surface-light p-1 text-xs"
            >
              <button
                type="button"
                onClick={() => setKindFilter("dashboard")}
                className={`rounded-lg px-3 py-1.5 font-medium transition-colors ${
                  kindFilter === "dashboard"
                    ? "bg-surface text-primary shadow-sm"
                    : "text-muted hover:text-foreground"
                }`}
              >
                Painéis TV ({counts.dashboards})
              </button>
              <button
                type="button"
                onClick={() => setKindFilter("report")}
                className={`rounded-lg px-3 py-1.5 font-medium transition-colors ${
                  kindFilter === "report"
                    ? "bg-surface text-foreground shadow-sm"
                    : "text-muted hover:text-foreground"
                }`}
              >
                Relatórios ({counts.reports})
              </button>
              <button
                type="button"
                onClick={() => setKindFilter("all")}
                className={`rounded-lg px-3 py-1.5 font-medium transition-colors ${
                  kindFilter === "all"
                    ? "bg-surface text-foreground shadow-sm"
                    : "text-muted hover:text-foreground"
                }`}
              >
                Todos ({counts.total})
              </button>
            </div>

            <select
              aria-label="Filtrar por visibilidade"
              value={visibilityFilter}
              onChange={(e) => setVisibilityFilter(e.target.value as VisibilityFilter)}
              className="rounded-xl border border-border bg-surface-light px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
            >
              <option value="all">Todas visibilidades</option>
              <option value="team">Equipe</option>
              <option value="private">Pessoal</option>
            </select>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-border text-primary"
              />
              Mostrar desativados
            </label>
          </div>

          <div className="w-full sm:w-72">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nome, descrição ou fonte..."
            />
          </div>
        </div>
      </Card>

      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorDisplay message={error instanceof Error ? error.message : "Erro ao carregar modelos."} onRetry={() => void refetch()} />
      ) : filtered.length === 0 ? (
        <Card className="p-8">
          <EmptyState
            icon="desktop_windows"
            title={
              kindFilter === "dashboard"
                ? "Nenhum Painel TV encontrado"
                : "Nenhum modelo encontrado"
            }
            description={
              kindFilter === "dashboard"
                ? "Crie um painel na Consulta Interativa marcando 'Painel TV' ou promova um relatório salvo na aba 'Todos'."
                : "Ajuste os filtros ou crie um novo modelo na Consulta Interativa."
            }
            action={{
              label: "Abrir Consulta Interativa",
              onClick: () => navigate("/reports/explorer"),
            }}
          />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <DataTable
            columns={columns}
            data={filtered}
            keyExtractor={(item) => item.id}
          />
        </Card>
      )}

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Excluir modelo salvo"
      >
        <div className="space-y-4">
          <p className="text-sm text-muted">
            Deseja excluir permanentemente o modelo{" "}
            <strong className="text-foreground">{deleteTarget?.name}</strong>?
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Cancelar
            </Button>
            <Button variant="danger" onClick={() => void handleConfirmDelete()}>
              Excluir
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
