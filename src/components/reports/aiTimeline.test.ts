import { describe, expect, it } from "vitest";
import { computeLayoutDiff } from "./aiTimeline";
import type { ExplorerQueryDefinition, ExplorerWidgetSpec } from "@/api/reportExplorers";

describe("aiTimeline.computeLayoutDiff", () => {
  it("detecta adição de fonte, mudança de tipo de gráfico, novo KPI e janela", () => {
    const beforeQuery: ExplorerQueryDefinition = {
      dataSources: [{ alias: "a", datasetType: 29 }],
      filters: [],
      dateWindow: { preset: "7d" },
      limit: 100,
    };
    const afterQuery: ExplorerQueryDefinition = {
      dataSources: [
        { alias: "a", datasetType: 29 },
        { alias: "p", datasetType: 26 },
      ],
      filters: [],
      dateWindow: { preset: "30d" },
      limit: 100,
    };
    const beforeWidgets: ExplorerWidgetSpec[] = [
      { id: "c1", type: "bar", title: "Por cliente", groupByField: "clientName", colSpan: 8 },
    ];
    const afterWidgets: ExplorerWidgetSpec[] = [
      { id: "c1", type: "line", title: "Por cliente", groupByField: "clientName", colSpan: 8 },
      { id: "k1", type: "kpi", title: "Críticos", metricField: "criticalCount", aggregation: "sum", colSpan: 4 },
    ];

    const diff = computeLayoutDiff(beforeQuery, beforeWidgets, afterQuery, afterWidgets);

    expect(diff).toContain("+ Fonte: 26");
    expect(diff).toContain("~ Janela: 30d");
    expect(diff).toContain('~ "Por cliente": bar → line');
    expect(diff).toContain("+ KPI: Críticos");
  });
});
