import { useState } from "react";
import { createPortal } from "react-dom";
import type { DatasetCatalogItem } from "@/api/types";
import type {
  AiExplorerProposal,
  ExplorerAggregation,
  ExplorerColumnMeta,
  ExplorerQueryDefinition,
  ExplorerTimeBucket,
  ExplorerWidgetSpec,
  ExplorerWidgetType,
  ReportExplorerAiStatusResponse,
} from "@/api/reportExplorers";
import { ReportAiAssistantPanel } from "@/components/reports/ReportAiAssistantPanel";
import type { AiTimelineSnapshot } from "@/components/reports/aiTimeline";
import { Icon } from "@/components/ui";
import { getDatasetKey } from "@/pages/reports/ReportTemplateWizard/hooks/joinKeys";
import { isTechnicalIdColumn } from "./columnUtils";
import { THRESHOLD_PRESETS, type ThresholdDirection } from "./thresholdUtils";

export type InspectorTab = "inspector" | "ai";

export interface ExplorerInspectorPanelProps {
  open: boolean;
  onClose: () => void;
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  aiStatus: ReportExplorerAiStatusResponse;
  selectedWidget: ExplorerWidgetSpec | null;
  availableColumns: ExplorerColumnMeta[];
  catalog?: DatasetCatalogItem[];
  currentQueryDefinition: ExplorerQueryDefinition;
  currentWidgets: ExplorerWidgetSpec[];
  onUpdateWidget: (widget: ExplorerWidgetSpec) => void;
  onApplyAiProposal: (proposal: AiExplorerProposal, mode: "replace" | "append") => void;
  sessionKey?: string;
  onRestoreAiSnapshot?: (snapshot: AiTimelineSnapshot, versionNumber: number) => void;
  onSaveRequest?: () => void;
}

const WIDGET_TYPES: Array<{ value: ExplorerWidgetType; label: string }> = [
  { value: "kpi", label: "KPI (StatCard)" },
  { value: "gauge", label: "Gauge (Medidor)" },
  { value: "barGauge", label: "Bar Gauge (Ranking)" },
  { value: "bar", label: "Gráfico de Barras" },
  { value: "stackedBar", label: "Barras Empilhadas" },
  { value: "line", label: "Gráfico de Linha" },
  { value: "timeSeries", label: "Série Temporal" },
  { value: "area", label: "Gráfico de Área" },
  { value: "pie", label: "Gráfico de Pizza" },
  { value: "donut", label: "Gráfico de Rosca" },
  { value: "statusMatrix", label: "Matriz de Status (NOC)" },
  { value: "table", label: "Tabela (máx. 100)" },
];

const AGGREGATIONS: Array<{ value: ExplorerAggregation; label: string }> = [
  { value: "count", label: "Contagem (COUNT)" },
  { value: "countDistinct", label: "Distintos (COUNT DISTINCT)" },
  { value: "sum", label: "Soma (SUM)" },
  { value: "avg", label: "Média (AVG)" },
  { value: "min", label: "Mínimo (MIN)" },
  { value: "max", label: "Máximo (MAX)" },
];

const TIME_BUCKETS: Array<{ value: ExplorerTimeBucket; label: string }> = [
  { value: "hour", label: "Hora" },
  { value: "day", label: "Dia" },
  { value: "week", label: "Semana" },
  { value: "month", label: "Mês" },
];

const COL_SPANS: ExplorerWidgetSpec["colSpan"][] = [3, 4, 6, 8, 12];

export function ExplorerInspectorPanel({
  open,
  onClose,
  activeTab,
  onTabChange,
  aiStatus,
  selectedWidget,
  availableColumns,
  catalog = [],
  currentQueryDefinition,
  currentWidgets,
  onUpdateWidget,
  onApplyAiProposal,
  sessionKey,
  onRestoreAiSnapshot,
  onSaveRequest,
}: ExplorerInspectorPanelProps) {
  const [wfField, setWfField] = useState("");
  const [wfValue, setWfValue] = useState("");
  if (!open) return null;

  // Se IA estiver desabilitada, força aba Inspetor e nunca renderiza aba IA.
  const effectiveTab: InspectorTab = aiStatus.enabled ? activeTab : "inspector";

  const panelBody = (
    <div className="flex h-full flex-col gap-3">
      {/* Cabeçalho + abas segmentadas */}
      <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
        <div
          role="tablist"
          className={`grid flex-1 gap-1 rounded-xl border border-border bg-surface-light p-1 text-xs ${
            aiStatus.enabled ? "grid-cols-2" : "grid-cols-1"
          }`}
        >
          <button
            type="button"
            role="tab"
            aria-selected={effectiveTab === "inspector"}
            onClick={() => onTabChange("inspector")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 font-medium transition-colors ${
              effectiveTab === "inspector"
                ? "bg-surface text-foreground shadow-sm"
                : "text-muted hover:text-foreground"
            }`}
          >
            <Icon name="tune" className="h-3.5 w-3.5" />
            Inspetor
          </button>

          {/* Aba Assistente IA COMPLETAMENTE OCULTA quando aiStatus.enabled === false */}
          {aiStatus.enabled && (
            <button
              type="button"
              role="tab"
              data-testid="inspector-ai-tab"
              aria-selected={effectiveTab === "ai"}
              onClick={() => onTabChange("ai")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 font-medium transition-colors ${
                effectiveTab === "ai"
                  ? "bg-surface text-primary shadow-sm"
                  : "text-muted hover:text-foreground"
              }`}
            >
              <Icon name="auto_awesome" className="h-3.5 w-3.5" />
              Assistente IA
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar painel"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface-light hover:text-foreground"
        >
          <Icon name="close" className="h-4 w-4" />
        </button>
      </div>

      {/* Conteúdo */}
      <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
        {effectiveTab === "ai" && aiStatus.enabled ? (
          <ReportAiAssistantPanel
            aiStatus={aiStatus}
            currentQueryDefinition={currentQueryDefinition}
            currentWidgets={currentWidgets}
            onApplyProposal={onApplyAiProposal}
            sessionKey={sessionKey}
            onRestoreSnapshot={onRestoreAiSnapshot}
            onSaveRequest={onSaveRequest}
          />
        ) : !selectedWidget ? (
          <div className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted">
            Selecione um widget no canvas para editar suas propriedades.
          </div>
        ) : (
          <div className="space-y-3 text-xs">
            <div className="space-y-1">
              <label className="font-medium text-foreground">Título do Widget</label>
              <input
                type="text"
                value={selectedWidget.title}
                onChange={(e) => onUpdateWidget({ ...selectedWidget, title: e.target.value })}
                className="w-full rounded-lg border border-border bg-surface-light px-2.5 py-2 text-foreground focus:border-primary focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="font-medium text-foreground">Visualização</label>
              <select
                value={selectedWidget.type}
                onChange={(e) =>
                  onUpdateWidget({
                    ...selectedWidget,
                    type: e.target.value as ExplorerWidgetType,
                  })
                }
                className="w-full rounded-lg border border-border bg-surface-light px-2.5 py-2 text-foreground focus:border-primary focus:outline-none"
              >
                {WIDGET_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-medium text-foreground">Largura (colunas / 12)</label>
              <div className="grid grid-cols-5 gap-1">
                {COL_SPANS.map((span) => (
                  <button
                    key={span}
                    type="button"
                    onClick={() => onUpdateWidget({ ...selectedWidget, colSpan: span })}
                    className={`rounded-lg border py-1.5 font-medium transition-colors ${
                      selectedWidget.colSpan === span
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border bg-surface-light text-muted hover:text-foreground"
                    }`}
                  >
                    {span}
                  </button>
                ))}
              </div>
            </div>

            {selectedWidget.type !== "table" && (
              <>
                {catalog.length > 0 && (
                  <div className="space-y-1">
                    <label className="font-medium text-foreground">Fonte do Widget (opcional)</label>
                    <select
                      value={selectedWidget.datasetType !== undefined ? String(selectedWidget.datasetType) : ""}
                      onChange={(e) =>
                        onUpdateWidget({
                          ...selectedWidget,
                          datasetType: e.target.value || undefined,
                        })
                      }
                      className="w-full rounded-lg border border-border bg-surface-light px-2.5 py-2 text-foreground focus:border-primary focus:outline-none"
                    >
                      <option value="">Usar fonte principal do painel</option>
                      {catalog.map((ds) => {
                        const key = getDatasetKey(ds) || String(ds.datasetType ?? "");
                        return (
                          <option key={key} value={key}>
                            {ds.name || key}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}

                <div className="space-y-1">
                  <label className="font-medium text-foreground">Agregação (SQL)</label>
                  <select
                    value={selectedWidget.aggregation ?? "count"}
                    onChange={(e) =>
                      onUpdateWidget({
                        ...selectedWidget,
                        aggregation: e.target.value as ExplorerAggregation,
                      })
                    }
                    className="w-full rounded-lg border border-border bg-surface-light px-2.5 py-2 text-foreground focus:border-primary focus:outline-none"
                  >
                    {AGGREGATIONS.map((a) => (
                      <option key={a.value} value={a.value}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="font-medium text-foreground">Campo de métrica</label>
                  <select
                    value={selectedWidget.metricField ?? ""}
                    onChange={(e) =>
                      onUpdateWidget({
                        ...selectedWidget,
                        metricField: e.target.value || undefined,
                      })
                    }
                    className="w-full rounded-lg border border-border bg-surface-light px-2.5 py-2 text-foreground focus:border-primary focus:outline-none"
                  >
                    <option value="">Automático / registro</option>
                    {availableColumns.map((col) => (
                      <option key={col.key} value={col.key}>
                        {col.label} ({col.key})
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {selectedWidget.type !== "kpi" && selectedWidget.type !== "table" && (
              <>
                <div className="space-y-1">
                  <label className="font-medium text-foreground">Agrupar por</label>
                  <select
                    value={selectedWidget.groupByField ?? ""}
                    onChange={(e) =>
                      onUpdateWidget({
                        ...selectedWidget,
                        groupByField: e.target.value || undefined,
                        crossFilterField: e.target.value || undefined,
                      })
                    }
                    className="w-full rounded-lg border border-border bg-surface-light px-2.5 py-2 text-foreground focus:border-primary focus:outline-none"
                  >
                    <option value="">Selecione um campo...</option>
                    {availableColumns.map((col) => (
                      <option key={col.key} value={col.key}>
                        {col.label} ({col.key})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="font-medium text-foreground">Granularidade temporal (opcional)</label>
                  <select
                    value={selectedWidget.timeBucket ?? ""}
                    onChange={(e) =>
                      onUpdateWidget({
                        ...selectedWidget,
                        timeBucket: (e.target.value || undefined) as ExplorerTimeBucket | undefined,
                      })
                    }
                    className="w-full rounded-lg border border-border bg-surface-light px-2.5 py-2 text-foreground focus:border-primary focus:outline-none"
                  >
                    <option value="">Nenhuma (categoria)</option>
                    {TIME_BUCKETS.map((tb) => (
                      <option key={tb.value} value={tb.value}>
                        {tb.label}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {(selectedWidget.type === "kpi" ||
              selectedWidget.type === "gauge" ||
              selectedWidget.type === "barGauge") && (
              <div className="space-y-1">
                <label className="font-medium text-foreground">Unidade (opcional)</label>
                <input
                  type="text"
                  value={selectedWidget.unit ?? ""}
                  onChange={(e) =>
                    onUpdateWidget({ ...selectedWidget, unit: e.target.value || undefined })
                  }
                  placeholder="Ex.: h, %, ms"
                  className="w-full rounded-lg border border-border bg-surface-light px-2.5 py-2 text-foreground focus:border-primary focus:outline-none"
                />
              </div>
            )}

            {/* Rótulos de dados (útil para TVs sem mouse) */}
            {(selectedWidget.type === "bar" ||
              selectedWidget.type === "stackedBar" ||
              selectedWidget.type === "line" ||
              selectedWidget.type === "timeSeries" ||
              selectedWidget.type === "area" ||
              selectedWidget.type === "pie" ||
              selectedWidget.type === "donut") && (
              <div className="space-y-2 border-t border-border pt-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                  Rótulos no Gráfico
                </p>
                <label className="flex cursor-pointer items-center gap-2 text-[11px] text-foreground">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedWidget.showValues)}
                    onChange={(e) =>
                      onUpdateWidget({
                        ...selectedWidget,
                        showValues: e.target.checked,
                      })
                    }
                    className="h-3.5 w-3.5 rounded border-border text-primary focus:ring-primary"
                  />
                  Mostrar valores no gráfico
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-[11px] text-foreground">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedWidget.showPercentages)}
                    onChange={(e) =>
                      onUpdateWidget({
                        ...selectedWidget,
                        showPercentages: e.target.checked,
                      })
                    }
                    className="h-3.5 w-3.5 rounded border-border text-primary focus:ring-primary"
                  />
                  Mostrar percentuais (%)
                </label>
                <p className="text-[10px] text-muted">
                  Na TV, valores e percentuais aparecem por padrão se não forem desativados manualmente.
                </p>
              </div>
            )}

            {/* Ranges de Cor (Thresholds estilo Grafana) */}
            {(selectedWidget.type === "kpi" ||
              selectedWidget.type === "gauge" ||
              selectedWidget.type === "barGauge" ||
              selectedWidget.type === "statusMatrix") && (
              <div className="space-y-2 border-t border-border pt-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                    Ranges de Cor (Thresholds)
                  </p>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-foreground">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedWidget.thresholds)}
                      onChange={(e) =>
                        onUpdateWidget({
                          ...selectedWidget,
                          thresholds: e.target.checked
                            ? { direction: "asc", warn: 1, critical: 3 }
                            : undefined,
                          colorMode: e.target.checked ? selectedWidget.colorMode ?? "value" : undefined,
                        })
                      }
                      className="h-3.5 w-3.5 rounded border-border text-primary focus:ring-primary"
                    />
                    Ativar
                  </label>
                </div>

                {selectedWidget.thresholds && (
                  <div className="space-y-2 rounded-lg border border-border bg-surface-light p-2.5">
                    <div className="flex flex-wrap gap-1">
                      {THRESHOLD_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.description}
                          onClick={() =>
                            onUpdateWidget({
                              ...selectedWidget,
                              thresholds: { ...preset.thresholds },
                              unit: preset.unit ?? selectedWidget.unit,
                              colorMode: selectedWidget.colorMode ?? "value",
                            })
                          }
                          className="rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:border-primary/50 hover:text-primary"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <div className="space-y-0.5">
                        <label className="text-[10px] text-muted">Direção</label>
                        <select
                          value={selectedWidget.thresholds.direction}
                          onChange={(e) =>
                            onUpdateWidget({
                              ...selectedWidget,
                              thresholds: {
                                ...selectedWidget.thresholds!,
                                direction: e.target.value as ThresholdDirection,
                              },
                            })
                          }
                          className="w-full rounded border border-border bg-surface px-1.5 py-1 text-[11px] text-foreground"
                        >
                          <option value="asc">Maior = pior (↑)</option>
                          <option value="desc">Menor = pior (↓)</option>
                        </select>
                      </div>
                      <div className="space-y-0.5">
                        <label className="text-[10px] text-muted">Aplicar cor em</label>
                        <select
                          value={selectedWidget.colorMode ?? "value"}
                          onChange={(e) =>
                            onUpdateWidget({
                              ...selectedWidget,
                              colorMode: e.target.value as "value" | "background",
                            })
                          }
                          className="w-full rounded border border-border bg-surface px-1.5 py-1 text-[11px] text-foreground"
                        >
                          <option value="value">Número</option>
                          <option value="background">Fundo do card</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <div className="space-y-0.5">
                        <label className="text-[10px] text-amber-500">Alerta (Âmbar)</label>
                        <input
                          type="number"
                          step="any"
                          value={selectedWidget.thresholds.warn}
                          onChange={(e) =>
                            onUpdateWidget({
                              ...selectedWidget,
                              thresholds: {
                                ...selectedWidget.thresholds!,
                                warn: Number(e.target.value),
                              },
                            })
                          }
                          className="w-full rounded border border-border bg-surface px-2 py-1 text-[11px] tabular-nums text-foreground"
                        />
                      </div>
                      <div className="space-y-0.5">
                        <label className="text-[10px] text-rose-500">Crítico (Vermelho)</label>
                        <input
                          type="number"
                          step="any"
                          value={selectedWidget.thresholds.critical}
                          onChange={(e) =>
                            onUpdateWidget({
                              ...selectedWidget,
                              thresholds: {
                                ...selectedWidget.thresholds!,
                                critical: Number(e.target.value),
                              },
                            })
                          }
                          className="w-full rounded border border-border bg-surface px-2 py-1 text-[11px] tabular-nums text-foreground"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Seletor de colunas visíveis (ocultar/exibir campos na tabela e na exportação) */}
            {selectedWidget.type === "table" && availableColumns.length > 0 && (
              <div className="space-y-2 border-t border-border pt-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                    Colunas visíveis
                  </p>
                  <div className="flex items-center gap-1.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => {
                        const withoutIds = availableColumns
                          .filter((c) => !isTechnicalIdColumn(c))
                          .map((c) => c.key);
                        onUpdateWidget({ ...selectedWidget, columns: withoutIds });
                      }}
                      className="font-medium text-primary hover:underline"
                    >
                      Ocultar IDs
                    </button>
                    <span className="text-border">|</span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateWidget({
                          ...selectedWidget,
                          columns: availableColumns.map((c) => c.key),
                        })
                      }
                      className="font-medium text-muted hover:text-foreground hover:underline"
                    >
                      Todas
                    </button>
                  </div>
                </div>
                <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-border bg-surface-light p-2">
                  {availableColumns.map((col) => {
                    const isId = isTechnicalIdColumn(col);
                    const isChecked =
                      selectedWidget.columns && selectedWidget.columns.length > 0
                        ? selectedWidget.columns.includes(col.key)
                        : !isId;

                    return (
                      <label
                        key={col.key}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded px-1.5 py-1 text-[11px] hover:bg-surface"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) => {
                              const current =
                                selectedWidget.columns && selectedWidget.columns.length > 0
                                  ? selectedWidget.columns
                                  : availableColumns
                                      .filter((c) => !isTechnicalIdColumn(c))
                                      .map((c) => c.key);
                              const next = e.target.checked
                                ? current.includes(col.key)
                                  ? current
                                  : [...current, col.key]
                                : current.filter((k) => k !== col.key);
                              onUpdateWidget({
                                ...selectedWidget,
                                columns: next.length > 0 ? next : undefined,
                              });
                            }}
                            className="h-3.5 w-3.5 rounded border-border text-primary focus:ring-primary"
                          />
                          <span className="truncate text-foreground">{col.label || col.key}</span>
                        </span>
                        {isId && (
                          <span className="shrink-0 rounded bg-border/60 px-1 py-0.5 text-[9px] font-semibold uppercase text-muted">
                            ID
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
                <p className="text-[10px] text-muted">
                  A seleção de colunas é aplicada na tela, no modelo salvo e nas exportações PDF/XLSX/CSV.
                </p>
              </div>
            )}

            {/* Filtros individuais deste widget (estilo Power BI) */}
            {selectedWidget.type !== "table" && (
              <div className="space-y-2 border-t border-border pt-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                  Filtros deste widget
                </p>
                {selectedWidget.filters && Object.keys(selectedWidget.filters).length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {Object.entries(selectedWidget.filters).map(([k, v]) => (
                      <span
                        key={k}
                        className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary"
                      >
                        {k} = {String(v)}
                        <button
                          type="button"
                          aria-label={`Remover filtro do widget ${k}`}
                          onClick={() => {
                            const next = { ...(selectedWidget.filters ?? {}) };
                            delete next[k];
                            onUpdateWidget({
                              ...selectedWidget,
                              filters: Object.keys(next).length > 0 ? next : undefined,
                            });
                          }}
                          className="rounded-full p-0.5 hover:bg-primary/20"
                        >
                          <Icon name="close" className="h-2.5 w-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex gap-1">
                  {availableColumns.length > 0 ? (
                    <select
                      aria-label="Campo do filtro do widget"
                      value={wfField}
                      onChange={(e) => setWfField(e.target.value)}
                      className="min-w-0 flex-1 rounded-lg border border-border bg-surface-light px-2 py-1.5 text-[11px] text-foreground focus:border-primary focus:outline-none"
                    >
                      <option value="">Campo...</option>
                      {availableColumns.map((col) => (
                        <option key={col.key} value={col.key}>
                          {col.key}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      aria-label="Campo do filtro do widget"
                      value={wfField}
                      onChange={(e) => setWfField(e.target.value)}
                      placeholder="status"
                      className="min-w-0 flex-1 rounded-lg border border-border bg-surface-light px-2 py-1.5 text-[11px] text-foreground focus:border-primary focus:outline-none"
                    />
                  )}
                  <input
                    type="text"
                    aria-label="Valor do filtro do widget"
                    value={wfValue}
                    onChange={(e) => setWfValue(e.target.value)}
                    placeholder="valor"
                    className="w-24 rounded-lg border border-border bg-surface-light px-2 py-1.5 text-[11px] text-foreground focus:border-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!wfField.trim() || !wfValue.trim()}
                    onClick={() => {
                      const next = {
                        ...(selectedWidget.filters ?? {}),
                        [wfField.trim()]: wfValue.trim(),
                      };
                      onUpdateWidget({ ...selectedWidget, filters: next });
                      setWfField("");
                      setWfValue("");
                    }}
                    className="rounded-lg bg-primary px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-primary/90 disabled:opacity-50"
                  >
                    +
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop (>= 1280px): coluna fixa 360px */}
      <aside
        aria-label="Painel Inspetor e Assistente"
        className="hidden h-full w-[360px] shrink-0 rounded-2xl border border-border bg-surface p-3.5 shadow-sm xl:flex xl:flex-col"
      >
        {panelBody}
      </aside>

      {/* Tablet (1024-1279px): Slide-Over drawer */}
      {typeof document !== "undefined" &&
        createPortal(
          <div className="hidden lg:block xl:hidden">
            <div
              className="fixed inset-0 z-[110] bg-overlay backdrop-blur-sm"
              onClick={onClose}
            />
            <aside
              role="dialog"
              aria-modal="true"
              aria-label="Inspetor"
              className="fixed inset-y-0 right-0 z-[115] flex w-[360px] max-w-[92vw] flex-col border-l border-border bg-surface p-4 shadow-2xl"
            >
              {panelBody}
            </aside>
          </div>,
          document.body,
        )}

      {/* Mobile (< 1024px): Bottom sheet */}
      {typeof document !== "undefined" &&
        createPortal(
          <div className="lg:hidden">
            <div
              className="fixed inset-0 z-[110] flex items-end bg-overlay backdrop-blur-sm"
              onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
              }}
            >
              <aside
                role="dialog"
                aria-modal="true"
                aria-label="Inspetor"
                className="flex max-h-[82dvh] w-full flex-col rounded-t-2xl border-t border-border bg-surface p-4 shadow-2xl"
              >
                {panelBody}
              </aside>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
