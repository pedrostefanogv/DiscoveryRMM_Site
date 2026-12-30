import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ApiError } from "@/api/client";
import * as reportExplorersApi from "@/api/reportExplorers";
import { ReportAiAssistantPanel } from "@/components/reports/ReportAiAssistantPanel";
import { EXPLORER_RECIPES } from "./explorerRecipes";
import { useExplorerQuery } from "./hooks/useExplorerQuery";
import { ExplorerCanvas } from "./ExplorerCanvas";
import { ExplorerInspectorPanel } from "./ExplorerInspectorPanel";
import { ExplorerTopBar } from "./ExplorerTopBar";

function createWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("EXPLORER_RECIPES", () => {
  it("contém exatamente as 8 receitas BI prontas com widgets e fontes válidas", () => {
    expect(EXPLORER_RECIPES).toHaveLength(8);
    const ids = new Set(EXPLORER_RECIPES.map((r) => r.id));
    expect(ids.size).toBe(8);
    for (const recipe of EXPLORER_RECIPES) {
      expect(recipe.queryDefinition.dataSources.length).toBeGreaterThanOrEqual(1);
      expect(recipe.queryDefinition.limit).toBeLessThanOrEqual(100);
      expect(recipe.widgets.length).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("useExplorerQuery", () => {
  it("aplica debounce de 350ms antes de disparar explore()", async () => {
    const exploreSpy = vi.spyOn(reportExplorersApi, "explore").mockResolvedValue({
      columns: [],
      rows: [],
      aggregations: {},
      meta: {
        sampled: true,
        sampleLimit: 100,
        returnedRows: 0,
        truncated: false,
        aggregationMode: "sql",
        executionMs: 12,
        cacheHit: false,
        warnings: [],
      },
    });

    vi.useFakeTimers();
    const wrapper = createWrapper();
    const { rerender } = renderHook(
      ({ preset }: { preset: "7d" | "30d" }) =>
        useExplorerQuery({
          queryDefinition: {
            dataSources: [{ alias: "ag", datasetType: "agents" }],
            filters: [],
            dateWindow: { preset },
            limit: 100,
          },
          widgets: [],
          crossFilters: [],
          debounceMs: 350,
        }),
      { wrapper, initialProps: { preset: "7d" as "7d" | "30d" } },
    );

    vi.useRealTimers();
    await waitFor(() => {
      expect(exploreSpy).toHaveBeenCalledTimes(1);
    });

    vi.useFakeTimers();
    rerender({ preset: "30d" });
    // Antes de 350ms, não deve disparar nova requisição
    expect(exploreSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(360);
    });

    vi.useRealTimers();
    await waitFor(() => {
      expect(exploreSpy).toHaveBeenCalledTimes(2);
    });
  });
});

describe("Ocultação total da IA quando enabled=false", () => {
  it("oculta ReportAiAssistantPanel completamente quando aiStatus.enabled=false", () => {
    const { container } = render(
      <ReportAiAssistantPanel
        aiStatus={{ enabled: false }}
        currentQueryDefinition={{ dataSources: [], filters: [] }}
        currentWidgets={[]}
        onApplyProposal={vi.fn()}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("oculta aba Assistente IA no ExplorerInspectorPanel quando enabled=false", () => {
    render(
      <ExplorerInspectorPanel
        open
        onClose={vi.fn()}
        activeTab="ai"
        onTabChange={vi.fn()}
        aiStatus={{ enabled: false }}
        selectedWidget={null}
        availableColumns={[]}
        currentQueryDefinition={{ dataSources: [], filters: [] }}
        currentWidgets={[]}
        onUpdateWidget={vi.fn()}
        onApplyAiProposal={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("inspector-ai-tab")).toBeNull();
    expect(screen.queryByTestId("report-ai-assistant-panel")).toBeNull();
  });

  it("oculta botão Assistente IA (Ctrl+K) na ExplorerTopBar quando aiEnabled=false", () => {
    render(
      <ExplorerTopBar
        name="Teste"
        onNameChange={vi.fn()}
        visibility="private"
        onVisibilityChange={vi.fn()}
        datePreset="30d"
        onDatePresetChange={vi.fn()}
        onRefresh={vi.fn()}
        isRefreshing={false}
        onExport={vi.fn()}
        isExporting={false}
        onSave={vi.fn()}
        isSaving={false}
        onSaveAsTemplate={vi.fn()}
        isSavingTemplate={false}
        canSaveAsTemplate={false}
        canUndo={false}
        onUndo={vi.fn()}
        aiEnabled={false}
        onOpenAi={vi.fn()}
        onToggleInspector={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("topbar-ai-button")).toBeNull();
    expect(screen.getByText(/Amostra: até 100 linhas/i)).toBeTruthy();
  });
});

describe("ReportAiAssistantPanel Proposal Card & budget", () => {
  it("gera Proposal Card com unresolvedFilters e aplica substituindo ou adicionando", async () => {
    const onApply = vi.fn();
    vi.spyOn(reportExplorersApi, "assistExplorerAi").mockResolvedValue({
      proposal: {
        title: "Patches Pendentes",
        explanation: "Mostra patches pendentes por cliente.",
        queryDefinition: {
          dataSources: [{ alias: "pc", datasetType: "patchCompliance" }],
          filters: [],
          limit: 100,
        },
        widgets: [
          { id: "w-new-1", title: "Total Pendentes", type: "kpi", colSpan: 4 },
        ],
        unresolvedFilters: [
          {
            intentKey: "client-acme",
            entityType: "client",
            rawTerm: "Acme",
            field: "clientId",
            candidates: [
              { id: "cli-1", label: "Acme Matriz" },
              { id: "cli-2", label: "Acme Filial" },
            ],
          },
        ],
      },
      model: "gpt-4o-mini",
      tokensUsed: 320,
    });

    render(
      <ReportAiAssistantPanel
        aiStatus={{ enabled: true }}
        currentQueryDefinition={{
          dataSources: [{ alias: "pc", datasetType: "patchCompliance" }],
          filters: [],
        }}
        currentWidgets={[{ id: "w-existing", title: "Existente", type: "kpi", colSpan: 4 }]}
        onApplyProposal={onApply}
      />,
    );

    expect(screen.getByText(/Privacidade Metadata-Only/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "QBR Patches" }));
    fireEvent.click(screen.getByRole("button", { name: /Gerar proposta/i }));

    await waitFor(() => {
      expect(screen.getByTestId("ai-proposal-card")).toBeTruthy();
    });

    // Seleciona candidato inline do filtro ambíguo
    const select = screen.getByLabelText(/client:.*Acme/i);
    fireEvent.change(select, { target: { value: "cli-1" } });

    // Deve exibir tanto Aplicar no Canvas quanto Adicionar ao canvas (fontes compatíveis)
    expect(screen.getByRole("button", { name: /Adicionar ao canvas/i })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Aplicar no Canvas/i }));

    expect(onApply).toHaveBeenCalledTimes(1);
    const [appliedProposal, mode] = onApply.mock.calls[0];
    expect(mode).toBe("replace");
    expect(appliedProposal.queryDefinition.filters).toEqual([
      { field: "clientId", operator: "eq", value: "cli-1" },
    ]);
  });

  it("exibe aviso amigável em ai_budget_exceeded / 429 sem travar o usuário", async () => {
    vi.spyOn(reportExplorersApi, "assistExplorerAi").mockRejectedValue(
      new ApiError(429, "ai_budget_exceeded"),
    );

    render(
      <ReportAiAssistantPanel
        aiStatus={{ enabled: true }}
        currentQueryDefinition={{ dataSources: [], filters: [] }}
        currentWidgets={[]}
        onApplyProposal={vi.fn()}
      />,
    );

    const textarea = screen.getByLabelText("Descreva a consulta desejada");
    fireEvent.change(textarea, { target: { value: "Resumo de tickets" } });
    fireEvent.click(screen.getByRole("button", { name: /Gerar proposta/i }));

    await waitFor(() => {
      expect(screen.getByTestId("ai-assistant-error")).toBeTruthy();
    });
    expect(screen.getByText(/Limite de IA atingido/i)).toBeTruthy();
  });
});

describe("ExplorerCanvas cross-filtering", () => {
  it("exibe chips de cross-filter ativos e dispara remoção/limpeza", () => {
    const onRemoveCrossFilter = vi.fn();
    const onClearCrossFilters = vi.fn();

    render(
      <ExplorerCanvas
        widgets={[
          { id: "w1", title: "Total", type: "kpi", colSpan: 4, aggregation: "count" },
        ]}
        aggregations={{
          w1: { widgetId: "w1", mode: "sql", value: 42 },
        }}
        columns={[]}
        rows={[]}
        selectedWidgetId={null}
        crossFilters={[{ field: "clientName", operator: "eq", value: "Acme" }]}
        hasDataSource
        onSelectWidget={vi.fn()}
        onReorderWidgets={vi.fn()}
        onRemoveWidget={vi.fn()}
        onCrossFilter={vi.fn()}
        onRemoveCrossFilter={onRemoveCrossFilter}
        onClearCrossFilters={onClearCrossFilters}
        onAddWidget={vi.fn()}
      />,
    );

    expect(screen.getByTestId("cross-filter-bar")).toBeTruthy();
    expect(screen.getByText("42")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Limpar/i }));
    expect(onClearCrossFilters).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /clientName/i }));
    expect(onRemoveCrossFilter).toHaveBeenCalledWith("clientName");
  });
});
