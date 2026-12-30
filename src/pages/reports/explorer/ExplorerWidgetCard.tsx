import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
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
import { getThresholdStyles, resolveThresholdTone } from "./thresholdUtils";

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

function resolveBarColor(
  label: string,
  idx: number,
  value: number,
  thresholds?: ExplorerWidgetSpec["thresholds"],
  isDark = false,
): string {
  if (thresholds) {
    return getThresholdStyles(resolveThresholdTone(value, thresholds), "value", isDark).barColorHex;
  }

  const lower = (label || "").trim().toLowerCase();
  if (
    lower === "online" ||
    lower === "ok" ||
    lower === "normal" ||
    lower === "success" ||
    lower === "sucesso" ||
    lower.includes("resolvido") ||
    lower.includes("resolved") ||
    lower.includes("fechado") ||
    lower.includes("closed") ||
    lower.includes("instalado") ||
    lower.includes("installed") ||
    lower.includes("dentro do sla") ||
    lower === "low" ||
    lower === "baixo" ||
    lower === "baixa"
  ) {
    return "#10b981";
  }

  if (
    lower === "offline" ||
    lower.includes("critic") ||
    lower.includes("crític") ||
    lower.includes("error") ||
    lower.includes("erro") ||
    lower.includes("fail") ||
    lower.includes("falha") ||
    lower.includes("violad") ||
    lower.includes("breach") ||
    lower.includes("urgent")
  ) {
    return "#ef4444";
  }

  if (
    lower.includes("warn") ||
    lower.includes("alerta") ||
    lower.includes("pend") ||
    lower.includes("indeterminado") ||
    lower.includes("degrad") ||
    lower === "high" ||
    lower === "alto" ||
    lower === "alta"
  ) {
    return "#f59e0b";
  }

  if (
    lower === "medium" ||
    lower === "médio" ||
    lower === "medio" ||
    lower === "open" ||
    lower === "aberto" ||
    lower === "info"
  ) {
    return "#3b82f6";
  }

  return CHART_COLORS[idx % CHART_COLORS.length];
}

const COL_SPAN_CLASS: Record<ExplorerWidgetSpec["colSpan"], string> = {
  3: "col-span-12 sm:col-span-6 lg:col-span-3",
  4: "col-span-12 sm:col-span-6 lg:col-span-4",
  6: "col-span-12 lg:col-span-6",
  8: "col-span-12 lg:col-span-8",
  12: "col-span-12",
};

export interface ExplorerWidgetViewProps {
  widget: ExplorerWidgetSpec;
  aggregation?: ExplorerAggregationResult;
  columns: ExplorerColumnMeta[];
  rows: Record<string, unknown>[];
  selected?: boolean;
  onSelect?: () => void;
  onRemove?: () => void;
  onCrossFilter?: (field: string, value: string) => void;
  isLoading?: boolean;
  tvMode?: boolean;
  theme?: "dark_noc" | "light";
  dragHandle?: ReactNode;
  containerRef?: (el: HTMLDivElement | null) => void;
  containerStyle?: CSSProperties;
  isDragging?: boolean;
}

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

/**
 * Apresentador puro de widget usado tanto no canvas do Explorer (via ExplorerWidgetCard)
 * quanto no Wallboard passivo de TV (DisplayTvPage) sem overhead de @dnd-kit.
 */
export function ExplorerWidgetView({
  widget,
  aggregation,
  columns,
  rows,
  selected = false,
  onSelect,
  onRemove,
  onCrossFilter,
  isLoading = false,
  tvMode = false,
  theme = "dark_noc",
  dragHandle,
  containerRef,
  containerStyle,
  isDragging = false,
}: ExplorerWidgetViewProps) {
  const isDarkTv = tvMode && theme === "dark_noc";

  const chartPoints = useMemo(() => {
    const rawPoints = aggregation?.points ?? [];
    return rawPoints.map((p) => ({
      name: p.label || "(vazio)",
      value: p.value ?? 0,
      rawLabel: p.label,
    }));
  }, [aggregation]);

  const totalChartValue = useMemo(
    () => chartPoints.reduce((acc, p) => acc + (typeof p.value === "number" && p.value > 0 ? p.value : 0), 0),
    [chartPoints],
  );

  const showValues = widget.showValues ?? tvMode;
  const showPercentages =
    widget.showPercentages ?? (tvMode && (widget.type === "pie" || widget.type === "donut"));

  const tooltipFormatter = (val: unknown): [string, string] => {
    const num = typeof val === "number" ? val : Number(val);
    if (Number.isNaN(num)) return [String(val ?? "—"), "Valor"];
    const base = formatNumber(num, widget.unit);
    if (showPercentages && totalChartValue > 0) {
      return [`${base} (${Math.round((num / totalChartValue) * 100)}%)`, "Valor"];
    }
    return [base, "Valor"];
  };

  const formatChartLabel = (rawValue: unknown): string => {
    const num = typeof rawValue === "number" ? rawValue : Number(rawValue);
    if (Number.isNaN(num)) return "";
    const parts: string[] = [];
    if (showValues) parts.push(formatNumber(num, widget.unit));
    if (showPercentages && totalChartValue > 0) {
      parts.push(`${Math.round((num / totalChartValue) * 100)}%`);
    }
    if (parts.length === 2) return `${parts[0]} (${parts[1]})`;
    return parts[0] ?? "";
  };

  const [showHiddenIds, setShowHiddenIds] = useState(false);

  const sampleRows = useMemo(
    () => rows.slice(0, tvMode ? 12 : EXPLORER_SAMPLE_LIMIT),
    [rows, tvMode],
  );

  const hiddenIdCount = useMemo(() => {
    if (tvMode || (widget.columns && widget.columns.length > 0)) return 0;
    return columns.filter((c) => isTechnicalIdColumn(c, sampleRows)).length;
  }, [tvMode, widget.columns, columns, sampleRows]);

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
        <span className={`truncate text-xs ${isDarkTv ? "text-slate-100" : "text-foreground"}`}>
          {formatCellValue(row[key])}
        </span>
      ),
    }));
  }, [widget.columns, columns, showHiddenIds, sampleRows, isDarkTv]);

  const handlePointClick = (label: string | undefined) => {
    if (tvMode || !label || !onCrossFilter) return;
    const targetField = widget.crossFilterField ?? widget.groupByField;
    if (!targetField) return;
    onCrossFilter(targetField, label);
  };

  const isSampleFallback = aggregation?.mode === "sample";

  // Thresholds (Grafana Stat Panel / Gauge / BarGauge / StatusMatrix)
  const scalarValue = aggregation?.value ?? chartPoints[0]?.value ?? null;
  const thresholdTone = resolveThresholdTone(scalarValue, widget.thresholds);
  const colorMode = widget.colorMode ?? "value";
  const thStyles = getThresholdStyles(thresholdTone, colorMode, isDarkTv);
  const isBgThreshold = Boolean(widget.thresholds && colorMode === "background" && thresholdTone !== "neutral");

  const cardSurfaceClass =
    widget.type === "kpi" && isBgThreshold
      ? thStyles.cardClass
      : tvMode
        ? isDarkTv
          ? "border-white/10 bg-[#0b1220] text-slate-100"
          : "border-slate-200 bg-white text-slate-900"
        : selected
          ? "border-primary bg-surface ring-2 ring-primary/20"
          : "border-border bg-surface hover:border-primary/40";

  const axisTickColor = isDarkTv ? "#cbd5e1" : tvMode ? "#334155" : "currentColor";
  const gridColor = isDarkTv ? "rgba(148,163,184,0.16)" : "rgba(148,163,184,0.2)";
  const tooltipStyle: CSSProperties = isDarkTv
    ? {
        backgroundColor: "#0f172a",
        borderColor: "rgba(255,255,255,0.15)",
        color: "#f8fafc",
        borderRadius: 10,
        fontSize: 12,
      }
    : { borderRadius: 10, fontSize: 12 };

  return (
    <div
      ref={containerRef}
      style={containerStyle}
      onClick={tvMode ? undefined : onSelect}
      data-testid={`widget-card-${widget.id}`}
      className={`${COL_SPAN_CLASS[widget.colSpan]} group relative flex flex-col rounded-2xl border transition-all ${
        tvMode ? "h-full min-h-0" : ""
      } ${cardSurfaceClass} ${
        isDragging ? "z-30 opacity-80 shadow-2xl" : "shadow-sm"
      }`}
    >
      {/* Header do widget */}
      <div
        className={`flex shrink-0 items-center justify-between gap-2 px-3 ${
          tvMode ? "py-1.5" : "py-2"
        } ${
          widget.type === "kpi" && tvMode
            ? "pb-0 pt-2.5"
            : isBgThreshold
              ? "border-b border-white/15"
              : isDarkTv
                ? "border-b border-white/10"
                : "border-b border-border/60"
        }`}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          {!tvMode && dragHandle}
          <h3
            className={`truncate font-semibold ${
              tvMode
                ? widget.type === "kpi"
                  ? `text-xs uppercase tracking-wider ${isBgThreshold ? "opacity-85" : isDarkTv ? "text-slate-400" : "text-slate-500"}`
                  : "text-sm"
                : "text-xs text-foreground"
            }`}
          >
            {widget.title}
          </h3>
          {!tvMode && isSampleFallback && (
            <span
              title={aggregation?.warning || "Agregação calculada sobre a amostra"}
              className="shrink-0 rounded bg-warning/15 px-1.5 py-0.5 text-[10px] font-medium text-warning"
            >
              Amostra
            </span>
          )}
        </div>
        {!tvMode && onRemove && (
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
        )}
      </div>

      {/* Body */}
      <div className={`flex min-h-0 flex-1 flex-col ${tvMode ? "overflow-hidden p-2.5" : "min-h-[96px] p-3"}`}>
        {isLoading && !aggregation && rows.length === 0 ? (
          <div className="flex flex-1 items-center justify-center py-6 text-xs text-muted">
            <Icon name="progress_activity" className="mr-2 h-4 w-4 animate-spin text-primary" />
            Carregando...
          </div>
        ) : widget.type === "kpi" ? (
          tvMode || widget.thresholds ? (
            <div className="flex flex-1 flex-col justify-center gap-0.5 py-0.5">
              <p
                className={`${tvMode ? "text-3xl xl:text-4xl 2xl:text-5xl" : "text-3xl"} font-bold tabular-nums leading-tight ${
                  widget.thresholds ? thStyles.valueClass : isDarkTv ? "text-emerald-400" : "text-primary"
                }`}
              >
                {aggregation?.formattedValue ?? formatNumber(aggregation?.value ?? null, widget.unit)}
              </p>
              {!tvMode && (
                <p className={`text-[11px] ${isBgThreshold ? "opacity-80" : "text-muted"}`}>
                  {aggregation?.mode === "sql"
                    ? "Calculado no banco (SQL)"
                    : isSampleFallback
                      ? "Calculado sobre amostra"
                      : ""}
                </p>
              )}
            </div>
          ) : (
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
          )
        ) : widget.type === "table" ? (
          <div className="min-w-0 flex-1 overflow-x-auto">
            {sampleRows.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted">Sem linhas para exibir.</p>
            ) : tvMode ? (
              <table className="w-full text-left text-xs">
                <thead className={isDarkTv ? "bg-white/5 text-slate-300" : "bg-slate-100 text-slate-600"}>
                  <tr>
                    {tableColumns.map((col) => (
                      <th key={col.key} className="px-3 py-2 font-semibold">
                        {col.header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className={`divide-y ${isDarkTv ? "divide-white/5" : "divide-slate-200"}`}>
                  {sampleRows.map((row, idx) => (
                    <tr key={idx}>
                      {tableColumns.map((col) => (
                        <td key={col.key} className="max-w-[220px] truncate px-3 py-2">
                          {formatCellValue(row[col.key])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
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
            const max = Math.max(
              widget.unit === "%" ? 100 : widget.thresholds ? Math.max(widget.thresholds.warn, widget.thresholds.critical) * 1.25 : 100,
              val,
            );
            const pct = Math.max(0, Math.min(1, max > 0 ? val / max : 0));
            const gaugeTone = resolveThresholdTone(
              val,
              widget.thresholds ?? { direction: "asc", warn: max * 0.5, critical: max * 0.8 },
            );
            const color = getThresholdStyles(gaugeTone, "value", isDarkTv).barColorHex;
            const dash = Math.round(pct * 220);
            return (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center py-1">
                <svg
                  viewBox="0 0 180 105"
                  className={tvMode ? "h-full max-h-[160px] w-full max-w-[270px]" : "h-[130px] w-[220px]"}
                >
                  <path
                    d="M 20 90 A 70 70 0 0 1 160 90"
                    fill="none"
                    stroke={isDarkTv ? "rgba(148,163,184,0.22)" : "rgba(148,163,184,0.25)"}
                    strokeWidth="14"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 20 90 A 70 70 0 0 1 160 90"
                    fill="none"
                    stroke={color}
                    strokeWidth="14"
                    strokeLinecap="round"
                    strokeDasharray={`${dash} 220`}
                  />
                  <text
                    x="90"
                    y="78"
                    textAnchor="middle"
                    fill={isDarkTv ? "#f8fafc" : "#0f172a"}
                    className="text-2xl font-bold tabular-nums"
                  >
                    {formatNumber(val, widget.unit)}
                  </text>
                  <text
                    x="90"
                    y="96"
                    textAnchor="middle"
                    fill={isDarkTv ? "#94a3b8" : "#64748b"}
                    className="text-[10px]"
                  >
                    0 — {Math.round(max)}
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
                  const barTone = widget.thresholds
                    ? resolveThresholdTone(pt.value, widget.thresholds)
                    : pct >= 80
                      ? "critical"
                      : pct >= 50
                        ? "warn"
                        : "ok";
                  const barColor = getThresholdStyles(barTone, "value", isDarkTv).barColorHex;
                  return (
                    <button
                      key={pt.name}
                      type="button"
                      disabled={tvMode}
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePointClick(pt.rawLabel ?? pt.name);
                      }}
                      className="block w-full space-y-1 text-left disabled:cursor-default"
                    >
                      <div className={`flex justify-between gap-2 ${tvMode ? "text-sm" : "text-xs"}`}>
                        <span className="truncate">{pt.name}</span>
                        <span className="shrink-0 font-semibold tabular-nums">
                          {formatNumber(pt.value, widget.unit)}
                        </span>
                      </div>
                      <div className={`h-2.5 w-full overflow-hidden rounded-full ${isDarkTv ? "bg-white/10" : "bg-surface-light"}`}>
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
              const isBad =
                lower.includes("offline") ||
                lower.includes("fail") ||
                lower.includes("error") ||
                lower.includes("violad") ||
                lower.includes("critic");
              const isWarn = lower.includes("warn") || lower.includes("pend") || lower.includes("high");
              const matrixTone = widget.thresholds
                ? resolveThresholdTone(pt.value, widget.thresholds)
                : isBad
                  ? "critical"
                  : isWarn
                    ? "warn"
                    : "ok";
              const cls =
                matrixTone === "critical"
                  ? isDarkTv
                    ? "border-rose-500/40 bg-rose-500/15 text-rose-400"
                    : "border-rose-500/40 bg-rose-500/10 text-rose-700"
                  : matrixTone === "warn"
                    ? isDarkTv
                      ? "border-amber-500/40 bg-amber-500/15 text-amber-400"
                      : "border-amber-500/40 bg-amber-500/10 text-amber-700"
                    : isDarkTv
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-400"
                      : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700";
              return (
                <button
                  key={pt.name}
                  type="button"
                  disabled={tvMode}
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePointClick(pt.rawLabel ?? pt.name);
                  }}
                  className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition-transform ${
                    tvMode ? "cursor-default" : "hover:scale-[1.02]"
                  } ${cls}`}
                >
                  <span className="line-clamp-1 text-[11px] font-medium">{pt.name}</span>
                  <span className={`mt-1 font-bold tabular-nums ${tvMode ? "text-2xl" : "text-lg"}`}>
                    {formatNumber(pt.value, widget.unit)}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className={`${tvMode ? "min-h-[110px] flex-1" : "h-[240px]"} w-full min-w-0`}>
            <ResponsiveContainer width="100%" height="100%">
              {widget.type === "bar" || widget.type === "stackedBar" ? (
                <BarChart data={chartPoints} margin={{ top: showValues || showPercentages ? 20 : 8, right: 12, left: 0, bottom: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: tvMode ? 12 : 11, fill: axisTickColor }}
                    interval={0}
                    angle={chartPoints.length > 6 ? -25 : 0}
                    textAnchor={chartPoints.length > 6 ? "end" : "middle"}
                    height={chartPoints.length > 6 ? 52 : 28}
                  />
                  <YAxis tick={{ fontSize: tvMode ? 12 : 11, fill: axisTickColor }} />
                  <RechartsTooltip contentStyle={tooltipStyle} formatter={tooltipFormatter} />
                  <Bar
                    dataKey="value"
                    fill={CHART_COLORS[0]}
                    stackId={widget.type === "stackedBar" ? "s" : undefined}
                    radius={[6, 6, 0, 0]}
                    isAnimationActive={!tvMode}
                    cursor={!tvMode && (widget.crossFilterField || widget.groupByField) ? "pointer" : "default"}
                    onClick={(entry) =>
                      handlePointClick((entry as { rawLabel?: string; name?: string })?.rawLabel ?? (entry as { name?: string })?.name)
                    }
                  >
                    {chartPoints.map((pt, idx) => (
                      <Cell
                        key={`bar-cell-${idx}`}
                        fill={resolveBarColor(
                          pt.rawLabel ?? pt.name,
                          idx,
                          pt.value,
                          widget.thresholds,
                          isDarkTv,
                        )}
                      />
                    ))}
                    {(showValues || showPercentages) && (
                      <LabelList
                        dataKey="value"
                        position="top"
                        formatter={(val: unknown) => formatChartLabel(val)}
                        style={{
                          fill: isDarkTv ? "#e2e8f0" : "#1e293b",
                          fontSize: tvMode ? 12 : 11,
                          fontWeight: 600,
                        }}
                      />
                    )}
                  </Bar>
                </BarChart>
              ) : widget.type === "line" || widget.type === "timeSeries" ? (
                <LineChart data={chartPoints} margin={{ top: showValues || showPercentages ? 20 : 8, right: 12, left: 0, bottom: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                  <XAxis dataKey="name" tick={{ fontSize: tvMode ? 12 : 11, fill: axisTickColor }} />
                  <YAxis tick={{ fontSize: tvMode ? 12 : 11, fill: axisTickColor }} />
                  <RechartsTooltip contentStyle={tooltipStyle} formatter={tooltipFormatter} />
                  <Line
                    type="monotone"
                    dataKey="value"
                    stroke={CHART_COLORS[1]}
                    strokeWidth={tvMode ? 3 : 2}
                    dot={{ r: tvMode ? 4 : 3 }}
                    isAnimationActive={!tvMode}
                  >
                    {(showValues || showPercentages) && (
                      <LabelList
                        dataKey="value"
                        position="top"
                        formatter={(val: unknown) => formatChartLabel(val)}
                        style={{
                          fill: isDarkTv ? "#e2e8f0" : "#1e293b",
                          fontSize: tvMode ? 11 : 10,
                          fontWeight: 600,
                        }}
                      />
                    )}
                  </Line>
                </LineChart>
              ) : widget.type === "area" ? (
                <AreaChart data={chartPoints} margin={{ top: showValues || showPercentages ? 20 : 8, right: 12, left: 0, bottom: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                  <XAxis dataKey="name" tick={{ fontSize: tvMode ? 12 : 11, fill: axisTickColor }} />
                  <YAxis tick={{ fontSize: tvMode ? 12 : 11, fill: axisTickColor }} />
                  <RechartsTooltip contentStyle={tooltipStyle} formatter={tooltipFormatter} />
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke={CHART_COLORS[0]}
                    fill={CHART_COLORS[0]}
                    fillOpacity={0.22}
                    strokeWidth={tvMode ? 3 : 2}
                    isAnimationActive={!tvMode}
                  >
                    {(showValues || showPercentages) && (
                      <LabelList
                        dataKey="value"
                        position="top"
                        formatter={(val: unknown) => formatChartLabel(val)}
                        style={{
                          fill: isDarkTv ? "#e2e8f0" : "#1e293b",
                          fontSize: tvMode ? 11 : 10,
                          fontWeight: 600,
                        }}
                      />
                    )}
                  </Area>
                </AreaChart>
              ) : (
                <PieChart>
                  <RechartsTooltip contentStyle={tooltipStyle} formatter={tooltipFormatter} />
                  <Legend
                    wrapperStyle={{ fontSize: tvMode ? 12 : 11, color: axisTickColor }}
                    formatter={(value: string) => {
                      if (!showValues && !showPercentages) return value;
                      const match = chartPoints.find((p) => p.name === value);
                      const label = match ? formatChartLabel(match.value) : "";
                      return label ? `${value}: ${label}` : value;
                    }}
                  />
                  <Pie
                    data={chartPoints}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="48%"
                    innerRadius={widget.type === "donut" ? (tvMode ? "42%" : 48) : 0}
                    outerRadius={tvMode ? "68%" : 76}
                    paddingAngle={2}
                    isAnimationActive={!tvMode}
                    label={
                      showValues || showPercentages
                        ? ({ value, percent }: { value?: number; percent?: number }) => {
                            if (typeof percent === "number" && percent < 0.04) return "";
                            const parts: string[] = [];
                            if (showValues && typeof value === "number") {
                              parts.push(formatNumber(value, widget.unit));
                            }
                            if (showPercentages && typeof percent === "number") {
                              parts.push(`${Math.round(percent * 100)}%`);
                            }
                            return parts.length === 2 ? `${parts[0]} (${parts[1]})` : (parts[0] ?? "");
                          }
                        : false
                    }
                    labelLine={showValues || showPercentages}
                    onClick={(entry) =>
                      handlePointClick((entry as { rawLabel?: string; name?: string })?.rawLabel ?? (entry as { name?: string })?.name)
                    }
                  >
                    {chartPoints.map((pt, idx) => (
                      <Cell
                        key={`cell-${idx}`}
                        fill={resolveBarColor(
                          pt.rawLabel ?? pt.name,
                          idx,
                          pt.value,
                          widget.thresholds,
                          isDarkTv,
                        )}
                        cursor={!tvMode && (widget.crossFilterField || widget.groupByField) ? "pointer" : "default"}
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

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <ExplorerWidgetView
      widget={widget}
      aggregation={aggregation}
      columns={columns}
      rows={rows}
      selected={selected}
      onSelect={onSelect}
      onRemove={onRemove}
      onCrossFilter={onCrossFilter}
      isLoading={isLoading}
      containerRef={setNodeRef}
      containerStyle={style}
      isDragging={isDragging}
      dragHandle={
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
      }
    />
  );
}
