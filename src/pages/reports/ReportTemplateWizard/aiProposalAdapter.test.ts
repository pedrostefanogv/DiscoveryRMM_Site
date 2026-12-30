import { describe, expect, it } from "vitest";
import type { AiExplorerProposal } from "@/api/reportExplorers";
import type { DatasetCatalogItem } from "@/api/types";
import {
  aiProposalToHydratableLayout,
  wizardStateToExplorerQuery,
} from "./aiProposalAdapter";
import type { WizardState } from "./hooks/useWizardState";

const MOCK_DATASETS: DatasetCatalogItem[] = [
  {
    datasetType: 29,
    key: "agents",
    name: "Agentes",
    description: "Frota",
    fields: ["agentId", "hostname", "clientName"],
    filters: [],
  },
  {
    datasetType: 26,
    key: "patchCompliance",
    name: "Patches",
    description: "Conformidade",
    fields: ["agentId", "pendingCount"],
    filters: [],
  },
];

describe("aiProposalAdapter", () => {
  it("converte AiExplorerProposal multi-source + KPI + tabela em HydratableLayout", () => {
    const proposal: AiExplorerProposal = {
      title: "QBR Patches",
      explanation: "Proposta QBR de patches",
      groupBySummary: "clientName",
      queryDefinition: {
        dataSources: [
          { datasetType: 29, alias: "agt" },
          {
            datasetType: 26,
            alias: "pc",
            joinToAlias: "agt",
            joinSourceKey: "agentId",
            joinTargetKey: "agentId",
            joinType: "left",
          },
        ],
        filters: [],
        limit: 100,
      },
      widgets: [
        {
          id: "w1",
          type: "kpi",
          title: "Patches Pendentes",
          metricField: "pendingCount",
          aggregation: "sum",
          colSpan: 4,
        },
        {
          id: "w2",
          type: "table",
          title: "Detalhes",
          columns: ["hostname", "pendingCount"],
          colSpan: 12,
        },
      ],
    };

    const result = aiProposalToHydratableLayout(proposal, MOCK_DATASETS);

    expect(result.primaryDatasetType).toBe(29);
    expect(result.suggestedName).toBe("QBR Patches");
    expect(result.layout.groupBy).toBe("clientName");
    expect(result.layout.dataSources).toHaveLength(2);
    expect(result.layout.dataSources?.[1]?.join).toEqual({
      joinToAlias: "agt",
      sourceKey: "agentId",
      targetKey: "agentId",
      joinType: "left",
    });
    expect(result.layout.summaries).toEqual([
      { label: "Patches Pendentes", field: "pendingCount", aggregate: "sum" },
    ]);
    expect(result.layout.columns?.map((c) => c.field)).toEqual([
      "hostname",
      "pendingCount",
    ]);
  });

  it("converte WizardState em ExplorerQueryDefinition metadata-only sem dados reais", () => {
    const state = {
      selectedDatasets: [
        { catalogItem: MOCK_DATASETS[0], alias: "agt", isPrimary: true },
        {
          catalogItem: MOCK_DATASETS[1],
          alias: "pc",
          isPrimary: false,
          joinToAlias: "agt",
          joinSourceKey: "agentId",
          joinTargetKey: "agentId",
          joinType: "left" as const,
        },
      ],
      selectedFields: [],
      groupBy: "clientName",
      groupTitleTemplate: "{{clientName}}",
      hideGroupColumn: false,
      columns: [
        { field: "hostname", header: "Hostname", format: "text" as const, align: "left" as const },
      ],
      subTables: [],
      groupDetails: [],
      summaries: [{ label: "Total", field: "agentId", aggregate: "count" as const }],
      groupSummaries: [],
      orientation: "landscape" as const,
      name: "Frota",
      subtitle: "",
      description: "",
      defaultFormat: "pdf" as const,
      scopeType: "global" as const,
      style: {},
      logoUrl: "",
      watermarkEnabled: false,
      watermarkLogoUrl: "",
      watermarkFit: "contain" as const,
      watermarkOpacityPercent: "10",
      createdBy: "",
    } as WizardState;

    const { queryDefinition, widgets } = wizardStateToExplorerQuery(state);

    expect(queryDefinition.dataSources).toHaveLength(2);
    expect(queryDefinition.dataSources[1]?.joinToAlias).toBe("agt");
    expect(queryDefinition.filters).toEqual([]);
    expect(widgets.map((w) => w.type)).toEqual(["kpi", "table"]);
    expect(widgets[0]?.groupByField).toBe("clientName");
  });
});
