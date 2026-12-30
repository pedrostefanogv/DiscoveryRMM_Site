import { useMemo, useState } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  EXPLORER_SAMPLE_LIMIT,
  type ExplorerAggregationResult,
  type ExplorerColumnMeta,
  type ExplorerWidgetSpec,
} from "@/api/reportExplorers";
import { DataTable, Icon, StatCard, type Column } from "@/components/ui";
import { isTechnicalIdColumn } from "./columnUtils";

const CHART_COLORS = [
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#8b5cf6",
  "#ec4899",
  "#06b6d4",
  "#f97316",
  "#6366f1",
];

const COL_SPAN_CLASS: Record<ExplorerWidgetSpec["colSpan"], string> = {
  3: "col-span-12 sm:col-span-6 lg:col-span-3",
  4: "col-span-12 sm:col-span-6 lg:col-span-4",
  6: "col-span-12 lg:col-span-6",
  8: "col-span-12 lg:col-span-8",
  12: "col-span-12",
};

export interface ExplorerWidgetCardProps {
  widget: ExplorerWidgetSpec;
  aggregation?: ExplorerAggregationResult;
  columns: ExplorerColumnMeta[];
  rows: Record<string, unknown>[];
  selected: boolean;
  onSelect: () => void;
  onRemove: () => void;
  onCrossFilter: (field: string, value: string) => void;
  isLoading?: boolean;
}

function formatNumber(value: number | null | undefined, unit?: string): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  const formatted = Number.isInteger(value)
    ? value.toLocaleString("pt-BR")
    : value.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  return unit ? `${formatted} ${unit}` : formatted;
}

function formatCellValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  if (typeof value === "number") return value.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export function ExplorerWidgetCard({
  widget,
  aggregation,
  columns,
  rows,
  selected,
  onSelect,
  onRemove,
  onCrossFilter,
  isLoading = false,
}: ExplorerWidgetCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: widget.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const chartPoints = useMemo(() => {
    const rawPoints = aggregation?.points ?? [];
    return rawPoints.map((p) => ({
      name: p.label || "(vazio)",
      value: p.value ?? 0,
      rawLabel: p.label,
    }));
  }, [aggregation]);

  const [showHiddenIds, setShowHiddenIds] = useState(false);

  const sampleRows = useMemo(() => rows.slice(0, EXPLORER_SAMPLE_LIMIT), [rows]);

  const hiddenIdCount = useMemo(() => {
    if (widget.columns && widget.columns.length > 0) return 0;
    return columns.filter((c) => isTechnicalIdColumn(c, sampleRows)).length;
  }, [widget.columns, columns, sampleRows]);

  const tableColumns = useMemo<Column<Record<string, unknown>>[]>(() => {
    const chosen =
      widget.columns && widget.columns.length > 0
        ? widget.columns
        : columns
            .filter((c) => showHiddenIds || !isTechnicalIdColumn(c, sampleRows))
            .map((c) => c.key)
            .slice(0, 10);

    const metaByKey = new Map(columns.map((c) => [c.key, c]));
    return chosen.map((key) => ({
      key,
      header: metaByKey.get(key)?.label ?? key,
      render: (row: Record<string, unknown>) => (
        <span className="truncate text-xs text-foreground">{formatCellValue(row[key])}</span>
      ),
    }));
  }, [widget.columns, columns, showHiddenIds, sampleRows]);

  const handlePointClick = (label: string | undefined) => {
    if (!label) return;
    const targetField = widget.crossFilterField ?? widget.groupByField;
    if (!targetField) return;
    onCrossFilter(targetField, label);
  };

  const isSampleFallback = aggregation?.mode === "sample";

  return (
    <div
      ref={setNodeRef}
      style={style}
      onClick={onSelect}
      data-testid={`widget-card-${widget.id}`}
      className={`${COL_SPAN_CLASS[widget.colSpan]} group relative flex flex-col rounded-2xl border bg-surface transition-all ${
        selected
          ? "border-primary ring-2 ring-primary/20"
          : "border-border hover:border-primary/40"
      } ${isDragging ? "z-30 opacity-80 shadow-2xl" : "shadow-sm"}`}
    >
      {/* Header do widget com drag handle */}
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            {...attributes}
            {...listeners}
            onClick={(e) => e.stopPropagation()}
            aria-label={`Reordenar ${widget.title}`}
            className="cursor-grab rounded p-0.5 text-muted hover:bg-surface-light hover:text-foreground active:cursor-grabbing"
          >
            <Icon name="drag_indicator" className="h-4 w-4" />
          </button>
          <h3 className="truncate text-xs font-semibold text-foreground">{widget.title}</h3>
          {isSampleFallback && (
            <span
              title={aggregation?.warning || "Agregação calculada sobre a amostra"}
              className="shrink-0 rounded bg-warning/15 px-1.5 py-0.5 text-[10px] font-medium text-warning"
            >
              Amostra
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          aria-label={`Remover widget ${widget.title}`}
          className="rounded-md p-1 text-muted opacity-70 transition-opacity hover:bg-surface-light hover:text-error group-hover:opacity-100"
        >
          <Icon name="close" className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Body */}
      <div className="flex min-h-[96px] flex-1 flex-col p-3">
        {isLoading && !aggregation && rows.length === 0 ? (
          <div className="flex flex-1 items-center justify-center py-6 text-xs text-muted">
            <Icon name="progress_activity" className="mr-2 h-4 w-4 animate-spin text-primary" />
            Carregando...
          </div>
        ) : widget.type === "kpi" ? (
          <StatCard
            icon={
              widget.tone === "warning"
                ? "warning"
                : widget.tone === "success"
                  ? "check_circle"
                  : "insert_chart"
            }
            label={widget.title}
            value={
              aggregation?.formattedValue ?? formatNumber(aggregation?.value ?? null, widget.unit)
            }
            tone={widget.tone ?? "primary"}
            trend={
              aggregation?.mode === "sql"
                ? "Calculado no banco (SQL)"
                : isSampleFallback
                  ? "Calculado sobre amostra"
                  : undefined
            }
          />
        ) : widget.type === "table" ? (
          <div className="min-w-0 flex-1 overflow-x-auto">
            {sampleRows.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted">Sem linhas para exibir.</p>
            ) : (
              <>
                <DataTable
                  columns={tableColumns}
                  data={sampleRows}
                  keyExtractor={(row) => String(row.id ?? row.agentId ?? row.hostname ?? JSON.stringify(row))}
                />
                <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-muted">
                  {hiddenIdCount > 0 ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowHiddenIds((prev) => !prev);
                      }}
                      className="rounded px-1.5 py-0.5 font-medium text-primary hover:bg-primary/10"
                    >
                      {showHiddenIds
                        ? "Ocultar IDs técnicos"
                        : `Mostrar ${hiddenIdCount} coluna(s) de ID`}
                    </button>
                  ) : (
                    <span />
                  )}
                  <span>
                    Exibindo {sampleRows.length} de até {EXPLORER_SAMPLE_LIMIT} linhas da amostra
                  </span>
                </div>
              </>
            )}
          </div>
        ) : widget.type === "gauge" ? (
          (() => {
            const val = aggregation?.value ?? chartPoints[0]?.value ?? 0;
            const max = Math.max(100, val);
            const pct = Math.max(0, Math.min(1, val / max));
            const color = pct >= 0.8 ? "#ef4444" : pct >= 0.5 ? "#f59e0b" : "#10b981";
            const dash = Math.round(pct * 220);
            return (
              <div className="flex flex-1 flex-col items-center justify-center py-2">
                <svg viewBox="0 0 180 105" className="h-[130px] w-[220px]">
                  <path d="M 20 90 A 70 70 0 0 1 160 90" fill="none" stroke="rgba(148,163,184,0.25)" strokeWidth="14" strokeLinecap="round" />
                  <path d="M 20 90 A 70 70 0 0 1 160 90" fill="none" stroke={color} strokeWidth="14" strokeLinecap="round" strokeDasharray={`${dash} 220`} />
                  <text x="90" y="78" textAnchor="middle" className="fill-foreground text-2xl font-bold tabular-nums">
                    {formatNumber(val, widget.unit)}
                  </text>
                  <text x="90" y="96" textAnchor="middle" className="fill-muted text-[10px]">
                    0 — {max}
                  </text>
                </svg>
              </div>
            );
          })()
        ) : chartPoints.length === 0 ? (
          <div className="flex flex-1 items-center justify-center py-8 text-xs text-muted">
            Sem dados agregados para este gráfico.
          </div>
        ) : widget.type === "barGauge" ? (
          (() => {
            const maxVal = Math.max(1, ...chartPoints.map((p) => p.value));
            return (
              <div className="flex-1 space-y-2 overflow-y-auto py-1">
                {chartPoints.slice(0, 10).map((pt) => {
                  const pct = Math.max(3, Math.round((pt.value / maxVal) * 100));
                  const barColor = pct >= 80 ? "#ef4444" : pct >= 50 ? "#f59e0b" : "#10b981";
                  return (
                    <button
                      key={pt.name}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePointClick(pt.rawLabel ?? pt.name);
                      }}
                      className="block w-full space-y-1 text-left"
                    >
                      <div className="flex justify-between gap-2 text-xs">
                        <span className="truncate text-foreground">{pt.name}</span>
                        <span className="shrink-0 font-semibold tabular-nums text-foreground">
                          {formatNumber(pt.value, widget.unit)}
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-light">
                        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: barColor }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            );
          })()
        ) : widget.type === "statusMatrix" ? (
          <div className="grid flex-1 grid-cols-2 gap-2 overflow-y-auto py-1 sm:grid-cols-3 lg:grid-cols-4">
            {chartPoints.slice(0, 16).map((pt) => {
              const lower = pt.name.toLowerCase();
              const isBad = lower.includes("offline") || lower.includes("fail") || lower.includes("error") || lower.includes("violad") || lower.includes("critic");
              const isWarn = lower.includes("warn") || lower.includes("pend") || lower.includes("high");
              const cls = isBad
                ? "border-error/40 bg-error/15 text-error"
                : isWarn
                  ? "border-warning/40 bg-warning/15 text-warning"
                  : "border-success/40 bg-success/15 text-success";
              return (
                <button
                  key={pt.name}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePointClick(pt.rawLabel ?? pt.name);
                  }}
                  className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition-transform hover:scale-[1.02] ${cls}`}
                >
                  <span className="line-clamp-1 text-[11px] font-medium">{pt.name}</span>
                  <span className="mt-1 text-lg font-bold tabular-nums">{formatNumber(pt.value)}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="h-[240px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              {widget.type === "bar" || widget.type === "stackedBar" ? (
                <BarChart data={chartPoints} margin={{ top: 8, right: 12, left: 0, bottom: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: "currentColor" }}
                    interval={0}
                    angle={chartPoints.length > 6 ? -25 : 0}
                    textAnchor={chartPoints.length > 6 ? "end" : "middle"}
                    height={chartPoints.length > 6 ? 50 : 28}
                  />
                  <YAxis tick={{ fontSize: 11, fill: "currentColor" }} />
                  <RechartsTooltip />
                  <Bar
                    dataKey="value"
                    fill={CHART_COLORS[0]}
                    stackId={widget.type === "stackedBar" ? "s" : undefined}
                    radius={[6, 6, 0, 0]}
                    cursor={widget.crossFilterField || widget.groupByField ? "pointer" : "default"}
                    onClick={(entry) =>
                      handlePointClick((entry as { rawLabel?: string; name?: string })?.rawLabel ?? (entry as { name?: string })?.name)
                    }
                  />
                </BarChart>
              ) : widget.type === "line" || widget.type === "timeSeries" ? (
                <LineChart data={chartPoints} margin={{ top: 8, right: 12, left: 0, bottom: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: "currentColor" }} />
                  <YAxis tick={{ fontSize: 11, fill: "currentColor" }} />
                  <RechartsTooltip />
                  <Line
                    type="monotone"
                    dataKey="value"
                    stroke={CHART_COLORS[1]}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                </LineChart>
              ) : widget.type === "area" ? (
                <AreaChart data={chartPoints} margin={{ top: 8, right: 12, left: 0, bottom: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: "currentColor" }} />
                  <YAxis tick={{ fontSize: 11, fill: "currentColor" }} />
                  <RechartsTooltip />
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke={CHART_COLORS[0]}
                    fill={CHART_COLORS[0]}
                    fillOpacity={0.2}
                    strokeWidth={2}
                  />
                </AreaChart>
              ) : (
                <PieChart>
                  <RechartsTooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Pie
                    data={chartPoints}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="48%"
                    innerRadius={widget.type === "donut" ? 50 : 0}
                    outerRadius={82}
                    paddingAngle={2}
                    onClick={(entry) =>
                      handlePointClick((entry as { rawLabel?: string; name?: string })?.rawLabel ?? (entry as { name?: string })?.name)
                    }
                  >
                    {chartPoints.map((_, idx) => (
                      <Cell
                        key={`cell-${idx}`}
                        fill={CHART_COLORS[idx % CHART_COLORS.length]}
                        cursor={widget.crossFilterField || widget.groupByField ? "pointer" : "default"}
                      />
                    ))}
                  </Pie>
                </PieChart>
              )}
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}
