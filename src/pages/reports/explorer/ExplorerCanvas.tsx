import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import type {
  ExplorerAggregationResult,
  ExplorerColumnMeta,
  ExplorerFilter,
  ExplorerWidgetSpec,
} from "@/api/reportExplorers";
import { Button, EmptyState, Icon } from "@/components/ui";
import { ExplorerWidgetCard } from "./ExplorerWidgetCard";

export interface ExplorerCanvasProps {
  widgets: ExplorerWidgetSpec[];
  aggregations: Record<string, ExplorerAggregationResult>;
  columns: ExplorerColumnMeta[];
  rows: Record<string, unknown>[];
  selectedWidgetId: string | null;
  crossFilters: ExplorerFilter[];
  warnings?: string[];
  truncated?: boolean;
  hasDataSource: boolean;
  isLoading?: boolean;
  onSelectWidget: (id: string) => void;
  onReorderWidgets: (widgets: ExplorerWidgetSpec[]) => void;
  onRemoveWidget: (id: string) => void;
  onCrossFilter: (field: string, value: string) => void;
  onRemoveCrossFilter: (field: string) => void;
  onClearCrossFilters: () => void;
  onAddWidget: (type: ExplorerWidgetSpec["type"]) => void;
  onOpenRecipes?: () => void;
}

export function ExplorerCanvas({
  widgets,
  aggregations,
  columns,
  rows,
  selectedWidgetId,
  crossFilters,
  warnings = [],
  truncated = false,
  hasDataSource,
  isLoading = false,
  onSelectWidget,
  onReorderWidgets,
  onRemoveWidget,
  onCrossFilter,
  onRemoveCrossFilter,
  onClearCrossFilters,
  onAddWidget,
  onOpenRecipes,
}: ExplorerCanvasProps) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = widgets.findIndex((w) => w.id === active.id);
    const newIndex = widgets.findIndex((w) => w.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;

    onReorderWidgets(arrayMove(widgets, oldIndex, newIndex));
  };

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3">
      {/* Cross-filtering active chips */}
      {crossFilters.length > 0 && (
        <div
          data-testid="cross-filter-bar"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 text-xs"
        >
          <span className="inline-flex items-center gap-1 font-semibold text-primary">
            <Icon name="filter_alt" className="h-3.5 w-3.5" />
            Filtro cruzado ativo:
          </span>
          {crossFilters.map((cf) => (
            <button
              key={`${cf.field}-${String(cf.value)}`}
              type="button"
              onClick={() => onRemoveCrossFilter(cf.field)}
              className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-surface px-2.5 py-0.5 font-medium text-foreground hover:bg-surface-light"
            >
              <span>
                {cf.field} = <strong>{String(cf.value)}</strong>
              </span>
              <Icon name="close" className="h-3 w-3 text-muted" />
            </button>
          ))}
          <button
            type="button"
            onClick={onClearCrossFilters}
            className="ml-auto text-xs font-medium text-primary hover:underline"
          >
            Limpar
          </button>
        </div>
      )}

      {/* Warnings / truncation banner */}
      {(warnings.length > 0 || truncated) && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-foreground">
          <Icon name="warning" className="h-4 w-4 shrink-0 text-warning" />
          <div className="min-w-0 flex-1 space-y-0.5">
            {truncated && (
              <p>
                A tabela exibe uma amostra limitada a 100 linhas. Os KPIs e gráficos usam agregação no banco quando disponível.
              </p>
            )}
            {warnings.map((w, idx) => (
              <p key={idx}>{w}</p>
            ))}
          </div>
        </div>
      )}

      {/* Barra rápida para adicionar widgets */}
      {hasDataSource && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-surface/60 px-2.5 py-1.5">
          <span className="mr-1 text-[11px] font-medium text-muted">Adicionar:</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => onAddWidget("kpi")}>
            + KPI
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => onAddWidget("bar")}>
            + Barras
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => onAddWidget("line")}>
            + Linha
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => onAddWidget("area")}>
            + Área
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => onAddWidget("donut")}>
            + Rosca
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => onAddWidget("table")}>
            + Tabela
          </Button>
        </div>
      )}

      {/* Canvas Grid 12 Colunas */}
      {!hasDataSource && widgets.length === 0 ? (
        <div className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-border bg-surface/40 p-8">
          <EmptyState
            icon="insert_chart"
            title="Monte sua consulta interativa"
            description="Escolha um dataset no painel à esquerda ou carregue uma das 8 receitas BI prontas para começar."
            action={
              onOpenRecipes
                ? { label: "Explorar receitas", onClick: onOpenRecipes }
                : undefined
            }
          />
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext items={widgets.map((w) => w.id)} strategy={rectSortingStrategy}>
            <div className="grid grid-cols-12 gap-3" data-testid="explorer-canvas-grid">
              {widgets.map((widget) => (
                <ExplorerWidgetCard
                  key={widget.id}
                  widget={widget}
                  aggregation={aggregations[widget.id]}
                  columns={columns}
                  rows={rows}
                  selected={widget.id === selectedWidgetId}
                  isLoading={isLoading}
                  onSelect={() => onSelectWidget(widget.id)}
                  onRemove={() => onRemoveWidget(widget.id)}
                  onCrossFilter={onCrossFilter}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}
    </div>
  );
}
