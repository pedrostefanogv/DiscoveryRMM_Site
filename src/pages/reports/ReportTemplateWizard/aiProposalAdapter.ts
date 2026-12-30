import type {
  AiExplorerProposal,
  ExplorerAggregation,
  ExplorerDataSource,
  ExplorerQueryDefinition,
  ExplorerWidgetSpec,
} from "@/api/reportExplorers";
import type {
  DatasetCatalogItem,
  ReportLayoutSummaryDefinition,
} from "@/api/types";
import type { HydratableLayout, WizardState } from "./hooks/useWizardState";

export interface WizardAiHydrationPayload {
  layout: HydratableLayout;
  primaryDatasetType?: number | string;
  suggestedName?: string;
}

function mapSummaryAggregate(agg?: string): ReportLayoutSummaryDefinition["aggregate"] {
  switch ((agg ?? "count").toLowerCase()) {
    case "sum":
      return "sum";
    case "avg":
      return "avg";
    case "min":
      return "min";
    case "max":
      return "max";
    case "countdistinct":
    case "count_distinct":
      return "countDistinct";
    default:
      return "count";
  }
}

function mapToExplorerAggregation(
  agg?: ReportLayoutSummaryDefinition["aggregate"],
): ExplorerAggregation {
  switch (agg) {
    case "sum":
      return "sum";
    case "avg":
      return "avg";
    case "min":
      return "min";
    case "max":
      return "max";
    case "countDistinct":
      return "countDistinct";
    default:
      return "count";
  }
}

/**
 * Converte o estado atual do ReportTemplateWizard em um ExplorerQueryDefinition
 * metadata-only para dar contexto estrutural ao Assistente de IA (sem dados reais).
 */
export function wizardStateToExplorerQuery(state: WizardState): {
  queryDefinition: ExplorerQueryDefinition;
  widgets: ExplorerWidgetSpec[];
} {
  const dataSources: ExplorerDataSource[] = state.selectedDatasets.map((ds, index) => ({
    alias: ds.alias,
    datasetType: ds.catalogItem.datasetType ?? ds.catalogItem.key ?? 0,
    joinToAlias: index === 0 ? undefined : (ds.joinToAlias ?? state.selectedDatasets[0]?.alias),
    joinSourceKey: index === 0 ? undefined : (ds.joinSourceKey ?? "agentId"),
    joinTargetKey: index === 0 ? undefined : (ds.joinTargetKey ?? ds.joinSourceKey ?? "agentId"),
    joinType: index === 0 ? undefined : (ds.joinType ?? "left"),
  }));

  const widgets: ExplorerWidgetSpec[] = state.summaries.map((s, idx) => ({
    id: `kpi-${idx + 1}`,
    type: "kpi",
    title: s.label,
    metricField: s.field,
    aggregation: mapToExplorerAggregation(s.aggregate),
    groupByField: state.groupBy || undefined,
    colSpan: 4,
  }));

  if (state.columns.length > 0) {
    widgets.push({
      id: "table-main",
      type: "table",
      title: state.name || "Tabela Principal",
      columns: state.columns.map((c) => c.field),
      groupByField: state.groupBy || undefined,
      colSpan: 12,
    });
  }

  return {
    queryDefinition: {
      dataSources,
      filters: [],
      limit: 100,
    },
    widgets,
  };
}

/**
 * Converte uma proposta do Assistente de IA (`AiExplorerProposal`) em um
 * `HydratableLayout` compatível com `wizard.hydrateFromLayout(...)`.
 */
export function aiProposalToHydratableLayout(
  proposal: AiExplorerProposal,
  datasets: DatasetCatalogItem[],
): WizardAiHydrationPayload {
  const sources = proposal.queryDefinition.dataSources ?? [];
  const baseAlias = sources[0]?.alias || "s1";

  const dataSources: NonNullable<HydratableLayout["dataSources"]> = sources.map(
    (src, idx) => {
      const matched = datasets.find(
        (d) =>
          String(d.datasetType) === String(src.datasetType) ||
          (d.key && d.key.toLowerCase() === String(src.datasetType).toLowerCase()),
      );

      return {
        datasetType: matched?.datasetType ?? src.datasetType,
        alias: src.alias || (idx === 0 ? baseAlias : `s${idx + 1}`),
        base: idx === 0,
        join:
          idx === 0
            ? null
            : {
                joinToAlias: src.joinToAlias || baseAlias,
                sourceKey: src.joinSourceKey || "agentId",
                targetKey: src.joinTargetKey || src.joinSourceKey || "agentId",
                joinType: src.joinType === "inner" ? "inner" : "left",
              },
      };
    },
  );

  const summaries: ReportLayoutSummaryDefinition[] = [];
  let groupBy: string | undefined = proposal.groupBySummary ?? undefined;
  let tableColumns: HydratableLayout["columns"];

  for (const w of proposal.widgets ?? []) {
    if (!groupBy && w.groupByField) {
      groupBy = w.groupByField;
    }

    if (w.type === "kpi") {
      summaries.push({
        label: w.title || "Total",
        field: w.metricField || "id",
        aggregate: mapSummaryAggregate(w.aggregation),
      });
    } else if (w.type === "table" && w.columns && w.columns.length > 0 && !tableColumns) {
      tableColumns = w.columns.map((field) => ({
        field,
        header: field,
        format: "text",
        align: "left",
      }));
    }
  }

  const layout: HydratableLayout = {
    dataSources: dataSources.length > 0 ? dataSources : undefined,
    groupBy: groupBy || undefined,
    summaries: summaries.length > 0 ? summaries : undefined,
    columns: tableColumns,
  };

  const firstType = dataSources[0]?.datasetType;
  const primaryDatasetType =
    typeof firstType === "number" || typeof firstType === "string"
      ? firstType
      : undefined;

  return {
    layout,
    primaryDatasetType,
    suggestedName: proposal.title,
  };
}
