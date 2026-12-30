import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError } from "./client";
import * as clientModule from "./client";
import {
  assistExplorerAi,
  createExplorer,
  EXPLORER_SAMPLE_LIMIT,
  explore,
  exportExplorer,
  getExplorerAiStatus,
  isAiBudgetOrRateLimitError,
  listExplorers,
  saveExplorerAsTemplate,
} from "./reportExplorers";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("reportExplorers API (contrato alinhado ao backend)", () => {
  it("serializa explore() no formato flat do backend e mapeia columns/aggregations/meta", async () => {
    const postSpy = vi.spyOn(api, "post").mockResolvedValue({
      datasetType: 28,
      columns: [{ field: "hostname", label: "Hostname", dataType: "string" }],
      rows: Array.from({ length: 130 }, (_, idx) => ({ hostname: `srv-${idx}` })),
      aggregations: {
        w1: {
          widgetId: "w1",
          type: "bar",
          aggregationMode: "sql",
          scalarValue: 42,
          buckets: [{ label: "Acme", value: 10, count: 10 }],
          warnings: [],
        },
      },
      meta: {
        sampled: true,
        sampleLimit: 100,
        returnedRows: 100,
        truncated: true,
        aggregationMode: "sql",
        dateWindowApplied: "30d",
        executionMs: 25,
        cacheHit: false,
        warnings: [],
      },
    });

    const result = await explore({
      queryDefinition: {
        dataSources: [{ alias: "ag", datasetType: "agents" }],
        filters: [{ field: "status", operator: "eq", value: "online" }],
        dateWindow: { preset: "30d" },
        limit: 5000,
      },
      widgets: [
        {
          id: "w1",
          title: "Por Cliente",
          type: "bar",
          colSpan: 6,
          groupByField: "clientName",
          timeBucket: "day",
          aggregation: "countDistinct",
          limitGroups: 10,
        },
      ],
    });

    const sentPayload = postSpy.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(sentPayload.datasetType).toBe("agents");
    expect(sentPayload.limit).toBe(EXPLORER_SAMPLE_LIMIT);
    expect(sentPayload.filters).toEqual({ status: "online" });
    expect(sentPayload.widgets).toEqual([
      expect.objectContaining({
        id: "w1",
        groupBy: "clientName",
        dateBucket: "day",
        aggregation: "count_distinct",
        limit: 10,
      }),
    ]);

    expect(result.columns[0]).toEqual({ key: "hostname", label: "Hostname", type: "string" });
    expect(result.rows).toHaveLength(EXPLORER_SAMPLE_LIMIT);
    expect(result.aggregations.w1.mode).toBe("sql");
    expect(result.aggregations.w1.value).toBe(42);
    expect(result.aggregations.w1.points?.[0]).toEqual({ label: "Acme", value: 10, count: 10 });
    expect(result.meta.dateWindowApplied?.preset).toBe("30d");
    expect(result.meta.truncated).toBe(true);
  });

  it("getExplorerAiStatus é fail-closed quando a requisição falha", async () => {
    vi.spyOn(api, "get").mockRejectedValue(new Error("network down"));

    const status = await getExplorerAiStatus();
    expect(status.enabled).toBe(false);
  });

  it("normaliza JSON strings em listExplorers e createExplorer", async () => {
    vi.spyOn(api, "get").mockResolvedValue([
      {
        id: "exp-1",
        name: "Meu BI",
        visibility: "team",
        queryDefinitionJson: JSON.stringify({
          dataSources: [{ alias: "ag", datasetType: "agents" }],
          filters: [],
          limit: 100,
        }),
        widgetsJson: JSON.stringify([
          { id: "w1", title: "Total", type: "kpi", colSpan: 4 },
        ]),
      },
    ]);

    const list = await listExplorers({ visibility: "team" });
    expect(list).toHaveLength(1);
    expect(list[0].visibility).toBe("team");
    expect(list[0].queryDefinition.dataSources).toHaveLength(1);
    expect(list[0].widgets).toHaveLength(1);

    const postSpy = vi.spyOn(api, "post").mockResolvedValue({
      id: "exp-2",
      name: "Novo",
      visibility: "private",
      queryDefinitionJson: JSON.stringify({ dataSources: [], filters: [], limit: 100 }),
      widgetsJson: "[]",
    });

    const created = await createExplorer({
      name: "Novo",
      visibility: "private",
      queryDefinition: { dataSources: [], filters: [], limit: 100 },
      widgets: [],
    });
    expect(postSpy).toHaveBeenCalledWith(
      "/api/v1/reports/explorers",
      expect.objectContaining({
        name: "Novo",
        visibility: "private",
        queryDefinitionJson: expect.any(String),
        widgetsJson: expect.any(String),
      }),
    );
    expect(created.id).toBe("exp-2");
  });

  it("saveExplorerAsTemplate envia templateName e lê resposta do backend", async () => {
    const postSpy = vi.spyOn(api, "post").mockResolvedValue({
      explorerId: "exp-1",
      templateId: "tpl-99",
      templateName: "Template QBR",
    });

    const res = await saveExplorerAsTemplate("exp-1", { name: "Template QBR" });
    expect(postSpy).toHaveBeenCalledWith(
      "/api/v1/reports/explorers/exp-1/save-as-template",
      expect.objectContaining({
        templateName: "Template QBR",
        format: 4,
        isActive: true,
      }),
    );
    expect(res.templateId).toBe("tpl-99");
    expect(res.templateName).toBe("Template QBR");
  });

  it("assistExplorerAi usa currentQuery no request e converte proposal + unresolvedFilters do backend", async () => {
    const postSpy = vi.spyOn(api, "post").mockResolvedValue({
      success: true,
      explanation: "Agrupa pendências de patches por cliente.",
      proposal: {
        title: "Patches por cliente",
        explanation: "Agrupa pendências de patches por cliente.",
        primaryDatasetType: 25,
        dataSources: [{ alias: "pc", datasetType: 25 }],
        filters: { scanStatus: "pending" },
        widgets: [
          {
            id: "w1",
            title: "Total",
            type: "bar",
            groupBy: "clientName",
            aggregation: "count_distinct",
            colSpan: 6,
          },
        ],
        suggestedGroupBy: "clientName",
        dateWindow: "30d",
        warnings: [],
      },
      unresolvedFilters: [
        {
          intent: "filter-client",
          entityType: "client",
          query: "Acme",
          candidates: [{ id: "cli-1", name: "Acme Matriz" }],
          message: "Escolha o cliente",
        },
      ],
      tokensUsed: 420,
      latencyMs: 310,
    });

    const res = await assistExplorerAi({
      prompt: "patches pendentes",
      currentQueryDefinition: {
        dataSources: [{ alias: "ag", datasetType: "agents" }],
        filters: [],
      },
      currentWidgets: [],
    });

    const sentBody = postSpy.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(sentBody).toHaveProperty("currentQuery");
    expect(sentBody).not.toHaveProperty("currentQueryDefinition");

    expect(res.proposal.title).toBe("Patches por cliente");
    expect(res.proposal.queryDefinition.dataSources[0].datasetType).toBe(25);
    expect(res.proposal.widgets[0].groupByField).toBe("clientName");
    expect(res.proposal.widgets[0].aggregation).toBe("countDistinct");
    expect(res.proposal.unresolvedFilters?.[0]).toEqual(
      expect.objectContaining({
        intentKey: "filter-client",
        entityType: "client",
        rawTerm: "Acme",
        field: "clientId",
        candidates: [{ id: "cli-1", label: "Acme Matriz", subtitle: undefined }],
      }),
    );

    expect(isAiBudgetOrRateLimitError(new ApiError(429, "Too many requests"))).toBe(true);
    expect(
      isAiBudgetOrRateLimitError(new ApiError(400, "ai_budget_exceeded: quota esgotada")),
    ).toBe(true);
    expect(isAiBudgetOrRateLimitError(new ApiError(500, "unexpected"))).toBe(false);
  });

  it("exportExplorer envia Content-Type application/json e remove from/to simbólicos redundantes", async () => {
    const fetchSpy = vi
      .spyOn(clientModule, "apiFetchResponse")
      .mockResolvedValue(
        new Response(new Blob(["%PDF-1.4"], { type: "application/pdf" }), {
          status: 200,
          headers: {
            "content-type": "application/pdf",
            "content-disposition": 'attachment; filename="relatorio.pdf"',
          },
        }),
      );

    await exportExplorer({
      title: "Rollups",
      format: "pdf",
      queryDefinition: {
        dataSources: [{ alias: "base", datasetType: "SensorRollups" }],
        filters: [
          { field: "from", operator: "eq", value: "now-30d" },
          { field: "to", operator: "eq", value: "now" },
          { field: "status", operator: "eq", value: "ok" },
        ],
        dateWindow: { preset: "30d" },
        limit: 100,
      },
      widgets: [],
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("/api/v1/reports/explore/export");
    expect((init?.headers as Record<string, string>)?.["Content-Type"]).toBe("application/json");
    const body = JSON.parse(String(init?.body)) as { query: { filters: Record<string, unknown> } };
    expect(body.query.filters).toEqual({ status: "ok" });
  });
});
