import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { getDatasetCatalog } from "@/api/reports";
import {
  createExplorer,
  deleteExplorer,
  EXPLORER_SAMPLE_LIMIT,
  exportExplorer,
  getExplorer,
  getExplorerAiStatus,
  listExplorers,
  saveExplorerAsTemplate,
  updateExplorer,
  type AiExplorerProposal,
  type ExplorerDataSource,
  type ExplorerDatePreset,
  type ExplorerExportFormat,
  type ExplorerFilter,
  type ExplorerKind,
  type ExplorerQueryDefinition,
  type ExplorerVisibility,
  type ExplorerWidgetSpec,
} from "@/api/reportExplorers";
import { MobileFilterDrawer } from "@/components/ui";
import { useExplorerQuery } from "./hooks/useExplorerQuery";
import { ExplorerTopBar } from "./ExplorerTopBar";
import { ExplorerFilterBar } from "./ExplorerFilterBar";
import { ExplorerSourcesPanel } from "./ExplorerSourcesPanel";
import { ExplorerCanvas } from "./ExplorerCanvas";
import {
  ExplorerInspectorPanel,
  type InspectorTab,
} from "./ExplorerInspectorPanel";
import { EXPLORER_RECIPES, type ExplorerRecipe } from "./explorerRecipes";

interface ExplorerSnapshot {
  name: string;
  visibility: ExplorerVisibility;
  queryDefinition: ExplorerQueryDefinition;
  widgets: ExplorerWidgetSpec[];
}

const DEFAULT_QUERY_DEFINITION: ExplorerQueryDefinition = {
  dataSources: [],
  filters: [],
  dateWindow: { preset: "30d" },
  limit: EXPLORER_SAMPLE_LIMIT,
};

function createWidgetId(): string {
  return `w-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function ReportExplorerPage() {
  const { id: routeId } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [explorerId, setExplorerId] = useState<string | null>(routeId ?? null);
  const [name, setName] = useState("Nova consulta BI");
  const [visibility, setVisibility] = useState<ExplorerVisibility>("private");
  const [kind, setKind] = useState<ExplorerKind>("report");
  const [queryDefinition, setQueryDefinition] = useState<ExplorerQueryDefinition>(
    DEFAULT_QUERY_DEFINITION,
  );
  const [widgets, setWidgets] = useState<ExplorerWidgetSpec[]>([]);
  const [crossFilters, setCrossFilters] = useState<ExplorerFilter[]>([]);
  const [selectedWidgetId, setSelectedWidgetId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("inspector");
  const [mobileSourcesOpen, setMobileSourcesOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);

  const [undoStack, setUndoStack] = useState<ExplorerSnapshot[]>([]);
  const loadedRouteIdRef = useRef<string | null>(null);

  const pushUndoSnapshot = useCallback(() => {
    setUndoStack((prev) => [
      ...prev.slice(-19),
      {
        name,
        visibility,
        queryDefinition: structuredClone(queryDefinition),
        widgets: structuredClone(widgets),
      },
    ]);
  }, [name, visibility, queryDefinition, widgets]);

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setName(last.name);
      setVisibility(last.visibility);
      setQueryDefinition(last.queryDefinition);
      setWidgets(last.widgets);
      toast.success("Alteração desfeita");
      return prev.slice(0, -1);
    });
  }, []);

  // Catálogo de datasets
  const { data: catalog = [] } = useQuery({
    queryKey: ["reports", "dataset-catalog"],
    queryFn: getDatasetCatalog,
    staleTime: 5 * 60_000,
  });

  // Lista de modelos salvos
  const { data: savedExplorers = [] } = useQuery({
    queryKey: ["report-explorer", "saved"],
    queryFn: () => listExplorers(),
    staleTime: 30_000,
  });

  // Status do Assistente de IA (fail-closed: default enabled=false)
  const { data: aiStatus = { enabled: false } } = useQuery({
    queryKey: ["report-explorer", "ai-status"],
    queryFn: ({ signal }) => getExplorerAiStatus(signal),
    staleTime: 60_000,
  });

  // Carrega modelo por ID na rota /reports/explorer/:id
  useEffect(() => {
    if (!routeId) {
      loadedRouteIdRef.current = null;
      return;
    }
    if (loadedRouteIdRef.current === routeId) return;
    loadedRouteIdRef.current = routeId;

    let cancelled = false;
    void getExplorer(routeId)
      .then((dto) => {
        if (cancelled) return;
        setExplorerId(dto.id);
        setName(dto.name);
        setVisibility(dto.visibility);
        setKind(dto.kind ?? "report");
        setQueryDefinition(dto.queryDefinition);
        setWidgets(dto.widgets);
        setSelectedWidgetId(dto.widgets[0]?.id ?? null);
        setCrossFilters([]);
        setUndoStack([]);
      })
      .catch((err) => {
        if (cancelled) return;
        toast.error(err instanceof Error ? err.message : "Erro ao carregar consulta salva.");
      });

    return () => {
      cancelled = true;
    };
  }, [routeId]);

  // Atalhos de teclado: Ctrl+K (SOMENTE quando IA habilitada!) e Ctrl+Z (Desfazer)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const isMod = event.ctrlKey || event.metaKey;
      if (!isMod) return;

      const key = event.key.toLowerCase();
      if (key === "k" && aiStatus.enabled) {
        event.preventDefault();
        setInspectorOpen(true);
        setInspectorTab("ai");
        return;
      }

      if (key === "z" && !event.shiftKey) {
        const tag = (event.target as HTMLElement | null)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        if (undoStack.length > 0) {
          event.preventDefault();
          handleUndo();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [aiStatus.enabled, undoStack.length, handleUndo]);

  // Query principal com debounce 350ms, AbortController e keepPreviousData
  const exploreQuery = useExplorerQuery({
    queryDefinition,
    widgets,
    crossFilters,
    debounceMs: 350,
  });

  const data = exploreQuery.data;
  const columns = data?.columns ?? [];
  const rows = data?.rows ?? [];
  const aggregations = data?.aggregations ?? {};
  const meta = data?.meta;

  const selectedWidget = useMemo(
    () => widgets.find((w) => w.id === selectedWidgetId) ?? null,
    [widgets, selectedWidgetId],
  );

  // Manipulação de fontes
  const handleAddSource = (source: ExplorerDataSource) => {
    if (queryDefinition.dataSources.length >= 3) return;
    pushUndoSnapshot();
    setQueryDefinition((prev) => ({
      ...prev,
      dataSources: [...prev.dataSources, source],
    }));
    if (widgets.length === 0) {
      const tableId = createWidgetId();
      setWidgets([
        {
          id: createWidgetId(),
          title: "Total de Registros",
          type: "kpi",
          colSpan: 4,
          aggregation: "count",
          tone: "primary",
        },
        {
          id: tableId,
          title: "Amostra de Dados",
          type: "table",
          colSpan: 12,
        },
      ]);
      setSelectedWidgetId(tableId);
    }
  };

  const handleRemoveSource = (alias: string) => {
    pushUndoSnapshot();
    setQueryDefinition((prev) => {
      const remaining = prev.dataSources.filter((ds) => ds.alias !== alias);
      return {
        ...prev,
        dataSources: remaining.map((ds, idx) =>
          idx === 0
            ? { alias: ds.alias, datasetType: ds.datasetType, filters: ds.filters }
            : ds.joinToAlias === alias
              ? { ...ds, joinToAlias: remaining[0]?.alias }
              : ds,
        ),
      };
    });
    setCrossFilters([]);
  };

  const handleSelectRecipe = (recipe: ExplorerRecipe) => {
    pushUndoSnapshot();
    setName(recipe.title);
    setQueryDefinition(structuredClone(recipe.queryDefinition));
    setWidgets(structuredClone(recipe.widgets));
    setSelectedWidgetId(recipe.widgets[0]?.id ?? null);
    setCrossFilters([]);
    setMobileSourcesOpen(false);
    toast.success(`Receita "${recipe.title}" carregada`);
  };

  const handleAddWidget = (type: ExplorerWidgetSpec["type"], groupByField?: string, title?: string) => {
    pushUndoSnapshot();
    const newWidget: ExplorerWidgetSpec = {
      id: createWidgetId(),
      title:
        title ??
        (type === "kpi"
          ? "Novo KPI"
          : type === "table"
            ? "Amostra de Dados"
            : `Gráfico (${type})`),
      type,
      colSpan: type === "kpi" ? 4 : type === "table" ? 12 : 6,
      aggregation: type === "table" ? undefined : "count",
      groupByField,
      crossFilterField: groupByField,
      tone: type === "kpi" ? "primary" : undefined,
    };
    setWidgets((prev) => [...prev, newWidget]);
    setSelectedWidgetId(newWidget.id);
    setInspectorOpen(true);
    setInspectorTab("inspector");
  };

  const handleUpdateWidget = (updated: ExplorerWidgetSpec) => {
    setWidgets((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
  };

  const handleRemoveWidget = (id: string) => {
    pushUndoSnapshot();
    setWidgets((prev) => prev.filter((w) => w.id !== id));
    if (selectedWidgetId === id) setSelectedWidgetId(null);
  };

  // Cross-filtering por clique
  const handleCrossFilter = (field: string, value: string) => {
    setCrossFilters((prev) => {
      const existing = prev.find((cf) => cf.field === field && String(cf.value) === value);
      if (existing) {
        return prev.filter((cf) => cf !== existing);
      }
      const withoutSameField = prev.filter((cf) => cf.field !== field);
      return [...withoutSameField, { field, operator: "eq", value }];
    });
  };

  const handleApplyAiProposal = (proposal: AiExplorerProposal, mode: "replace" | "append") => {
    pushUndoSnapshot();
    if (mode === "replace") {
      if (proposal.title) setName(proposal.title);
      setQueryDefinition((prev) => ({
        ...proposal.queryDefinition,
        clientId: proposal.queryDefinition.clientId ?? prev.clientId ?? null,
        siteId: proposal.queryDefinition.siteId ?? prev.siteId ?? null,
      }));
      setWidgets(proposal.widgets);
      setSelectedWidgetId(proposal.widgets[0]?.id ?? null);
      setCrossFilters([]);
    } else {
      const clonedWidgets = proposal.widgets.map((w) => ({ ...w, id: createWidgetId() }));
      setWidgets((prev) => [...prev, ...clonedWidgets]);
      if (clonedWidgets[0]) setSelectedWidgetId(clonedWidgets[0].id);
    }

    toast(
      (t) => (
        <div className="flex items-center gap-3 text-xs">
          <span>
            {mode === "replace"
              ? "Proposta aplicada ao canvas."
              : "Widgets adicionados ao canvas."}
          </span>
          <button
            type="button"
            onClick={() => {
              handleUndo();
              toast.dismiss(t.id);
            }}
            className="font-semibold text-primary underline"
          >
            Desfazer
          </button>
        </div>
      ),
      { duration: 6000 },
    );
  };

  const handleDatePresetChange = (preset: ExplorerDatePreset) => {
    pushUndoSnapshot();
    setQueryDefinition((prev) => ({
      ...prev,
      dateWindow: { preset },
    }));
  };

  const handleSave = async (overrideKind?: ExplorerKind) => {
    if (!name.trim()) {
      toast.error("Informe um nome para salvar a consulta.");
      return;
    }
    const targetKind = overrideKind ?? kind;
    setIsSaving(true);
    try {
      if (explorerId) {
        const updated = await updateExplorer(explorerId, {
          name: name.trim(),
          visibility,
          kind: targetKind,
          queryDefinition,
          widgets,
        });
        setExplorerId(updated.id);
        setKind(updated.kind ?? targetKind);
        toast.success(
          targetKind === "dashboard" ? "Painel TV atualizado." : "Relatório atualizado.",
        );
      } else {
        const created = await createExplorer({
          name: name.trim(),
          visibility,
          kind: targetKind,
          queryDefinition,
          widgets,
        });
        setExplorerId(created.id);
        setKind(created.kind ?? targetKind);
        loadedRouteIdRef.current = created.id;
        navigate(`/reports/explorer/${created.id}`, { replace: true });
        toast.success(
          targetKind === "dashboard"
            ? "Painel TV salvo! Já está disponível em Telas / Wallboards."
            : "Relatório salvo com sucesso.",
        );
      }
      await queryClient.invalidateQueries({ queryKey: ["report-explorer", "saved"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar modelo.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteSaved = async (id: string) => {
    try {
      await deleteExplorer(id);
      if (explorerId === id) {
        setExplorerId(null);
        navigate("/reports/explorer", { replace: true });
      }
      await queryClient.invalidateQueries({ queryKey: ["report-explorer", "saved"] });
      toast.success("Modelo removido.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao remover modelo.");
    }
  };

  const handleSaveAsTemplate = async () => {
    if (!explorerId) {
      toast.error("Salve o modelo primeiro antes de convertê-lo em Template.");
      return;
    }
    setIsSavingTemplate(true);
    try {
      const res = await saveExplorerAsTemplate(explorerId, { name: name.trim() });
      toast.success("Template criado para agendamento!");
      if (res.templateId) {
        navigate(`/reports/run?templateId=${encodeURIComponent(res.templateId)}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao converter para Template.");
    } finally {
      setIsSavingTemplate(false);
    }
  };

  const handleExport = async (format: ExplorerExportFormat) => {
    if (queryDefinition.dataSources.length === 0) {
      toast.error("Selecione ao menos uma fonte antes de exportar.");
      return;
    }
    setIsExporting(true);
    try {
      const { blob, filename } = await exportExplorer({
        title: name.trim() || "Consulta BI",
        format,
        queryDefinition,
        widgets,
        crossFilters,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Exportação ${format.toUpperCase()} concluída.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao exportar.");
    } finally {
      setIsExporting(false);
    }
  };

  const sourcesPanelContent = (
    <ExplorerSourcesPanel
      catalog={catalog}
      dataSources={queryDefinition.dataSources}
      savedExplorers={savedExplorers}
      activeExplorerId={explorerId}
      onAddSource={handleAddSource}
      onRemoveSource={handleRemoveSource}
      onSelectRecipe={handleSelectRecipe}
      onSelectSaved={(dto) => {
        setExplorerId(dto.id);
        setName(dto.name);
        setVisibility(dto.visibility);
        setKind(dto.kind ?? "report");
        setQueryDefinition(dto.queryDefinition);
        setWidgets(dto.widgets);
        setSelectedWidgetId(dto.widgets[0]?.id ?? null);
        setCrossFilters([]);
        setMobileSourcesOpen(false);
        navigate(`/reports/explorer/${dto.id}`, { replace: true });
      }}
      onDeleteSaved={(id) => void handleDeleteSaved(id)}
      onAddFieldWidget={(field, label) => handleAddWidget("bar", field, `Por ${label}`)}
    />
  );

  return (
    <div className="flex min-h-[calc(100vh-5rem)] flex-col gap-3 p-3 sm:p-4">
      <ExplorerTopBar
        name={name}
        onNameChange={setName}
        visibility={visibility}
        onVisibilityChange={setVisibility}
        kind={kind}
        onKindChange={setKind}
        onNavigateDisplays={() => navigate("/reports/displays")}
        datePreset={queryDefinition.dateWindow?.preset ?? "30d"}
        onDatePresetChange={handleDatePresetChange}
        onRefresh={() => void exploreQuery.refetch()}
        isRefreshing={exploreQuery.isFetching}
        onExport={(fmt) => void handleExport(fmt)}
        isExporting={isExporting}
        onSave={() => void handleSave()}
        isSaving={isSaving}
        onSaveAsTemplate={() => void handleSaveAsTemplate()}
        isSavingTemplate={isSavingTemplate}
        canSaveAsTemplate={Boolean(explorerId)}
        canUndo={undoStack.length > 0}
        onUndo={handleUndo}
        aiEnabled={aiStatus.enabled}
        onOpenAi={() => {
          setInspectorOpen(true);
          setInspectorTab("ai");
        }}
        onToggleInspector={() => setInspectorOpen((v) => !v)}
        aggregationMode={meta?.aggregationMode}
        executionMs={meta?.executionMs}
        cacheHit={meta?.cacheHit}
        mobileSourcesTrigger={
          <div className="lg:hidden">
            <MobileFilterDrawer
              open={mobileSourcesOpen}
              onOpen={() => setMobileSourcesOpen(true)}
              onClose={() => setMobileSourcesOpen(false)}
              activeCount={queryDefinition.dataSources.length}
              title="Fontes"
              triggerClassName="lg:hidden sm:inline-flex"
            >
              {sourcesPanelContent}
            </MobileFilterDrawer>
          </div>
        }
      />

      {/* Barra Interativa de Filtros Globais (Cliente -> Site -> Agente + dinâmicos) */}
      <ExplorerFilterBar
        clientId={queryDefinition.clientId}
        siteId={queryDefinition.siteId}
        filters={queryDefinition.filters}
        crossFilters={crossFilters}
        availableColumns={columns}
        onScopeChange={({ clientId, siteId }) => {
          pushUndoSnapshot();
          setQueryDefinition((prev) => ({
            ...prev,
            clientId,
            siteId,
          }));
        }}
        onFiltersChange={(nextFilters) => {
          pushUndoSnapshot();
          setQueryDefinition((prev) => ({
            ...prev,
            filters: nextFilters,
          }));
        }}
        onRemoveCrossFilter={(field) =>
          setCrossFilters((prev) => prev.filter((cf) => cf.field !== field))
        }
        onClearAll={() => {
          pushUndoSnapshot();
          setQueryDefinition((prev) => ({
            ...prev,
            clientId: null,
            siteId: null,
            filters: [],
          }));
          setCrossFilters([]);
        }}
      />

      {/* Workspace 3 Colunas */}
      <div className="flex min-h-0 flex-1 gap-3">
        {/* Esquerda: Fontes, Receitas e Modelos Salvos (>= lg) */}
        <aside
          aria-label="Fontes, receitas e modelos salvos"
          className="hidden w-[290px] shrink-0 flex-col rounded-2xl border border-border bg-surface p-3.5 shadow-sm lg:flex"
        >
          {sourcesPanelContent}
        </aside>

        {/* Centro: Canvas 12 Colunas */}
        <main className="flex min-w-0 flex-1 flex-col">
          <ExplorerCanvas
            widgets={widgets}
            aggregations={aggregations}
            columns={columns}
            rows={rows}
            selectedWidgetId={selectedWidgetId}
            crossFilters={crossFilters}
            warnings={meta?.warnings}
            truncated={meta?.truncated}
            hasDataSource={queryDefinition.dataSources.length > 0}
            isLoading={exploreQuery.isFetching || exploreQuery.isDebouncing}
            onSelectWidget={(id) => {
              setSelectedWidgetId(id);
              setInspectorOpen(true);
              setInspectorTab("inspector");
            }}
            onReorderWidgets={(next) => {
              pushUndoSnapshot();
              setWidgets(next);
            }}
            onRemoveWidget={handleRemoveWidget}
            onCrossFilter={handleCrossFilter}
            onRemoveCrossFilter={(field) =>
              setCrossFilters((prev) => prev.filter((cf) => cf.field !== field))
            }
            onClearCrossFilters={() => setCrossFilters([])}
            onAddWidget={(type) => handleAddWidget(type)}
            onOpenRecipes={() => handleSelectRecipe(EXPLORER_RECIPES[0])}
          />
        </main>

        {/* Direita: Inspetor | Assistente IA */}
        <ExplorerInspectorPanel
          open={inspectorOpen}
          onClose={() => setInspectorOpen(false)}
          activeTab={inspectorTab}
          onTabChange={setInspectorTab}
          aiStatus={aiStatus}
          selectedWidget={selectedWidget}
          availableColumns={columns}
          catalog={catalog}
          currentQueryDefinition={queryDefinition}
          currentWidgets={widgets}
          onUpdateWidget={handleUpdateWidget}
          onApplyAiProposal={handleApplyAiProposal}
          sessionKey={`explorer:${explorerId ?? "new"}`}
          onRestoreAiSnapshot={(snapshot, versionNumber) => {
            pushUndoSnapshot();
            setQueryDefinition(snapshot.queryDefinition);
            setWidgets(snapshot.widgets);
            setSelectedWidgetId(snapshot.widgets[0]?.id ?? null);
            toast.success(`Versão v${versionNumber} restaurada`);
          }}
          onSaveRequest={() => void handleSave()}
        />
      </div>
    </div>
  );
}
