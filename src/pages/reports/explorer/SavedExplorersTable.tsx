import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import {
  deleteExplorer,
  listExplorers,
  saveExplorerAsTemplate,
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
  type Column,
} from "@/components/ui";

type VisibilityFilter = "all" | ExplorerVisibility;

interface RowMenuState {
  item: ReportExplorerDto;
  x: number;
  y: number;
}

const MENU_WIDTH = 240;
const MENU_ESTIMATED_HEIGHT = 236;

export interface SavedExplorersTableProps {
  kind: ExplorerKind;
  emptyTitle?: string;
  emptyDescription?: string;
}

export function SavedExplorersTable({
  kind,
  emptyTitle,
  emptyDescription,
}: SavedExplorersTableProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const menuRef = useRef<HTMLDivElement | null>(null);

  const [visibilityFilter, setVisibilityFilter] = useState<VisibilityFilter>("all");
  const [showArchived, setShowArchived] = useState(false);
  const [search, setSearch] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ReportExplorerDto | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [menu, setMenu] = useState<RowMenuState | null>(null);

  const {
    data: explorers = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ["report-explorer", "saved", { kind, showArchived }],
    queryFn: () => listExplorers({ kind, includeArchived: showArchived }),
    staleTime: 30_000,
  });

  useEffect(() => {
    if (!menu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return;
      setMenu(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(null);
    };
    const handleScroll = () => setMenu(null);

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [menu]);

  const openMenuAt = (item: ReportExplorerDto, clientX: number, clientY: number) => {
    const pad = 12;
    const x = Math.min(Math.max(pad, clientX), Math.max(pad, window.innerWidth - MENU_WIDTH - pad));
    const y = Math.min(Math.max(pad, clientY), Math.max(pad, window.innerHeight - MENU_ESTIMATED_HEIGHT - pad));
    setMenu({ item, x, y });
  };

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return explorers.filter((item) => {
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
  }, [explorers, visibilityFilter, search]);

  const invalidateAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ["report-explorer", "saved"] });
  };

  const handleToggleKind = async (item: ReportExplorerDto) => {
    const nextKind: ExplorerKind = item.kind === "dashboard" ? "report" : "dashboard";
    setBusyId(item.id);
    try {
      await updateExplorer(item.id, { kind: nextKind });
      toast.success(
        nextKind === "dashboard"
          ? `"${item.name}" promovido para Painéis TV.`
          : `"${item.name}" movido para Consultas BI Salvas.`,
      );
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao alterar tipo do modelo.");
    } finally {
      setBusyId(null);
    }
  };

  const handleSyncTemplate = async (item: ReportExplorerDto) => {
    setBusyId(item.id);
    try {
      const res = await saveExplorerAsTemplate(item.id, { name: item.name });
      toast.success(
        res.updatedExisting
          ? `Template vinculado "${res.templateName ?? item.name}" atualizado!`
          : `Template "${res.templateName ?? item.name}" criado para agendamento!`,
      );
      await invalidateAll();
      await queryClient.invalidateQueries({ queryKey: ["report-templates"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao publicar/sincronizar template.");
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
        nextArchived ? `"${item.name}" desativado (arquivado).` : `"${item.name}" reativado.`,
      );
      await invalidateAll();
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
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao excluir modelo.");
    }
  };

  const columns: Column<ReportExplorerDto>[] = [
    {
      key: "name",
      header: kind === "dashboard" ? "Painel TV" : "Consulta BI",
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
            {kind === "report" && <Badge color="primary">Ao vivo</Badge>}
            {item.linkedTemplateId && (
              <Badge color={item.isTemplateOutdated ? "warning" : "success"}>
                {item.isTemplateOutdated ? "Template desatualizado" : "Template vinculado"}
              </Badge>
            )}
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
      header: "",
      className: "w-12 text-right",
      render: (item) => (
        <button
          type="button"
          aria-label={`Opções de ${item.name}`}
          title="Mais opções (ou clique com o botão direito na linha)"
          onClick={(e) => {
            e.stopPropagation();
            const rect = e.currentTarget.getBoundingClientRect();
            openMenuAt(item, rect.right - MENU_WIDTH, rect.bottom + 6);
          }}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-light hover:text-foreground"
        >
          <Icon name="more_vert" className="h-4 w-4" />
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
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
        <ErrorDisplay
          message={error instanceof Error ? error.message : "Erro ao carregar modelos."}
          onRetry={() => void refetch()}
        />
      ) : filtered.length === 0 ? (
        <Card className="p-8">
          <EmptyState
            icon={kind === "dashboard" ? "tv" : "insert_chart"}
            title={
              emptyTitle ??
              (kind === "dashboard"
                ? "Nenhum Painel TV cadastrado"
                : "Nenhuma Consulta BI salva")
            }
            description={
              emptyDescription ??
              (kind === "dashboard"
                ? "Crie um painel na Consulta Interativa marcando 'Painel TV' para vinculá-lo às suas telas."
                : "Crie análises interativas na Consulta Interativa e salve como 'Relatório' para reabri-las aqui.")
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
            onRowContextMenu={(event, item) => {
              event.preventDefault();
              openMenuAt(item, event.clientX, event.clientY);
            }}
          />
        </Card>
      )}

      {menu &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{ top: menu.y, left: menu.x, width: MENU_WIDTH }}
            className="fixed z-[130] rounded-xl border border-border bg-surface p-1.5 text-xs shadow-2xl"
          >
            <div className="mb-1 truncate border-b border-border/60 px-2.5 pb-1.5 pt-1 font-semibold text-foreground">
              {menu.item.name}
            </div>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const id = menu.item.id;
                setMenu(null);
                navigate(`/reports/explorer/${id}`);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-foreground hover:bg-surface-light"
            >
              <Icon name="edit" className="h-4 w-4 text-primary" />
              Editar / Abrir no Explorer
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={busyId === menu.item.id}
              onClick={() => {
                const target = menu.item;
                setMenu(null);
                void handleSyncTemplate(target);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-foreground hover:bg-surface-light disabled:opacity-50"
            >
              <Icon name="schedule" className="h-4 w-4 text-muted" />
              {menu.item.linkedTemplateId
                ? menu.item.isTemplateOutdated
                  ? "Sincronizar Template (desatualizado)"
                  : "Atualizar Template vinculado"
                : "Publicar como Template"}
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={busyId === menu.item.id}
              onClick={() => {
                const target = menu.item;
                setMenu(null);
                void handleToggleKind(target);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-foreground hover:bg-surface-light disabled:opacity-50"
            >
              <Icon
                name={menu.item.kind === "dashboard" ? "article" : "tv"}
                className="h-4 w-4 text-muted"
              />
              {menu.item.kind === "dashboard"
                ? "Mover para Consultas BI"
                : "Promover para Painel TV"}
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={busyId === menu.item.id}
              onClick={() => {
                const target = menu.item;
                setMenu(null);
                void handleToggleArchive(target);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-foreground hover:bg-surface-light disabled:opacity-50"
            >
              <Icon
                name={menu.item.isArchived ? "unarchive" : "archive"}
                className="h-4 w-4 text-muted"
              />
              {menu.item.isArchived ? "Reativar modelo" : "Desativar (arquivar)"}
            </button>
            <div className="my-1 border-t border-border/60" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = menu.item;
                setMenu(null);
                setDeleteTarget(target);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-error hover:bg-error/10"
            >
              <Icon name="delete" className="h-4 w-4" />
              Excluir modelo
            </button>
          </div>,
          document.body,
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
