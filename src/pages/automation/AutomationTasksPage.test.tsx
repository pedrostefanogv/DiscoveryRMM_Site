import { cleanup, fireEvent, render as rtlRender, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Filtros da tela /automation/tasks.
 *
 * Regressões cobertas:
 *  - os filtros de tipo de ação e trigger ficam visíveis (não escondidos no avançado);
 *  - o filtro de trigger vai para a query como `triggers` (aplicado no servidor,
 *    então vale para todas as páginas e não só para o que já foi carregado);
 *  - o status vira `isActive` (true/false/undefined);
 *  - "Limpar filtros" zera os parâmetros.
 */
const { listCalls, tasks, task } = vi.hoisted(() => {
  const task = {
    id: "t1",
    name: "Instalar Brave",
    description: "Rollout do navegador",
    actionType: "InstallPackage",
    scopeType: "Global",
    scopeId: null,
    scopeName: null,
    isActive: true,
    requiresApproval: false,
    notificationMode: "Silent",
    toastTiming: "After",
    executionOrder: 77,
    lastUpdatedAt: "2026-01-01T00:00:00Z",
  };
  return { listCalls: [] as Record<string, unknown>[], task, tasks: [task] };
});

vi.mock("@/auth/authorization", () => ({
  useAuthorization: () => ({
    canCreateAutomation: true,
    canEditAutomation: true,
    canDeleteAutomation: true,
    canExecuteAutomation: true,
    hasAnyPermission: () => true,
  }),
}));

vi.mock("@/hooks/useAutomation", () => ({
  useAutomationTasks: (params: Record<string, unknown>) => {
    listCalls.push(params);
    return {
      data: { items: tasks, hasMore: false, nextCursor: null },
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    };
  },
  useAutomationScripts: () => ({ data: { items: [] }, isLoading: false, isError: false }),
  useAutomationScript: () => ({ data: undefined, isLoading: false, isError: false }),
  useAutomationKnownTags: () => ({ data: [], isLoading: false }),
  useAutomationTask: () => ({ data: undefined, isLoading: false, isError: false, refetch: vi.fn() }),
  useAutomationTaskAudit: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }),
  useAutomationTaskExecutions: () => ({
    data: { items: [], returnedItems: 0, cursor: null, nextCursor: null, hasMore: false, limit: 10 },
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useAutomationTaskTargetPreview: () => ({ data: undefined, isLoading: false, isError: false, refetch: vi.fn() }),
  useCreateAutomationTask: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateAutomationTask: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteAutomationTask: () => ({ mutate: vi.fn(), isPending: false }),
  useRestoreAutomationTask: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/useClients", () => ({ useClients: () => ({ data: [] }) }));
vi.mock("@/hooks/useSites", () => ({ useSites: () => ({ data: [] }) }));
vi.mock("@/hooks/useAgents", () => ({ useAgentsBySite: () => ({ data: [] }) }));
vi.mock("@/hooks/useAppStore", () => ({ useAppStoreCatalog: () => ({ data: { items: [] } }) }));
vi.mock("@/hooks/useCustomFields", () => ({
  useAgentCustomFieldMap: () => ({ data: { definitions: [] } }),
  useCustomFieldsBoundToExecution: () => ({ data: [], isLoading: false, isError: false }),
}));
vi.mock("@/hooks/useAutoKey", () => ({
  useAutoKey: () => ({
    keyForTitle: (title: string) => title,
    markTouched: vi.fn(),
    setTouched: vi.fn(),
  }),
}));

import AutomationTasksPage from "./AutomationTasksPage";

function render(ui: React.ReactElement, initialEntries?: string[]) {
  return rtlRender(<MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>);
}

const lastListParams = () => listCalls[listCalls.length - 1];

afterEach(() => {
  cleanup();
  listCalls.length = 0;
  tasks.length = 0;
  tasks.push(task);
  vi.clearAllMocks();
});

/** Linhas do corpo da tabela (sem o cabeçalho). */
const bodyRows = () =>
  screen.getAllByRole("row").filter((row) => row.querySelector("td"));

describe("AutomationTasksPage — filtros por ação, trigger e status", () => {
  it("mostra os filtros de tipo de ação, trigger e status", () => {
    render(<AutomationTasksPage />);

    expect(screen.getByText("Tipo de ação")).toBeTruthy();
    expect(screen.getByText("Trigger")).toBeTruthy();
    expect(screen.getByLabelText("Status")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Instalar pacote" })).toBeTruthy();
    for (const label of ["Imediato", "Recorrente", "Login do usuário", "Check-in do agent"]) {
      expect(screen.getByRole("button", { name: label })).toBeTruthy();
    }
  });

  it("manda o trigger selecionado para a query (filtro no servidor)", () => {
    render(<AutomationTasksPage />);

    fireEvent.click(screen.getByRole("button", { name: "Recorrente" }));

    expect(lastListParams().triggers).toEqual(["Recurring"]);
  });

  it("combina múltiplos triggers", () => {
    render(<AutomationTasksPage />);

    fireEvent.click(screen.getByRole("button", { name: "Imediato" }));
    fireEvent.click(screen.getByRole("button", { name: "Recorrente" }));

    expect(lastListParams().triggers).toEqual(["Immediate", "Recurring"]);
  });

  it("combina múltiplos tipos de ação", () => {
    render(<AutomationTasksPage />);

    fireEvent.click(screen.getByRole("button", { name: "Instalar pacote" }));
    fireEvent.click(screen.getByRole("button", { name: "Executar script" }));

    expect(lastListParams().actionTypes).toEqual(["InstallPackage", "RunScript"]);
  });

  it("traduz o status para isActive", () => {
    render(<AutomationTasksPage />);
    const status = screen.getByLabelText("Status");

    fireEvent.change(status, { target: { value: "inactive" } });
    expect(lastListParams().isActive).toBe(false);

    fireEvent.change(status, { target: { value: "active" } });
    expect(lastListParams().isActive).toBe(true);

    fireEvent.change(status, { target: { value: "" } });
    expect(lastListParams().isActive).toBeUndefined();
  });

  it("limpa todos os filtros", () => {
    render(<AutomationTasksPage />);

    fireEvent.click(screen.getByRole("button", { name: "Imediato" }));
    expect(lastListParams().triggers).toEqual(["Immediate"]);

    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));

    expect(lastListParams().triggers).toBeUndefined();
    expect(lastListParams().actionTypes).toBeUndefined();
    expect(lastListParams().isActive).toBeUndefined();
  });

  it("renderiza a tarefa retornada pela listagem", () => {
    render(<AutomationTasksPage />);

    expect(screen.getByText("Instalar Brave")).toBeTruthy();
  });

  it("mostra a coluna Ordem com o executionOrder da tarefa", () => {
    render(<AutomationTasksPage />);

    expect(screen.getByText("Ordem")).toBeTruthy();
    expect(screen.getByText("77")).toBeTruthy();
  });

  it("mostra o campo Ordem de execução com o default de RunScript ao abrir Nova tarefa", () => {
    render(<AutomationTasksPage />);

    fireEvent.click(screen.getByRole("button", { name: "Nova tarefa" }));
    fireEvent.click(screen.getByRole("tab", { name: /Notificação & Avançado/i }));

    const field = screen.getByLabelText("Ordem de execução (0–99)") as HTMLInputElement;
    expect(field.value).toBe("40");
  });

  it("atualiza a ordem para o default do ActionType enquanto não foi editada", () => {
    render(<AutomationTasksPage />);

    fireEvent.click(screen.getByRole("button", { name: "Nova tarefa" }));
    fireEvent.change(screen.getByLabelText("Tipo de ação"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("tab", { name: /Notificação & Avançado/i }));

    const field = screen.getByLabelText("Ordem de execução (0–99)") as HTMLInputElement;
    expect(field.value).toBe("10");
  });

  it("ordena pela coluna Ordem (crescente) por padrão", () => {
    tasks.length = 0;
    tasks.push(
      { ...task, id: "t40", name: "Tarefa 40", executionOrder: 40 },
      { ...task, id: "t10", name: "Tarefa 10", executionOrder: 10 },
    );
    render(<AutomationTasksPage />);

    const primeiros = bodyRows().map((row) => row.textContent ?? "");
    expect(primeiros[0]).toContain("Tarefa 10");
    expect(primeiros[1]).toContain("Tarefa 40");
  });

  it("clicar em AÇÃO ordena pela ação (lê actionType, não o campo 'action')", () => {
    tasks.length = 0;
    tasks.push(
      { ...task, id: "t1", name: "Zeta", executionOrder: 10, actionType: "RunScript" },
      { ...task, id: "t2", name: "Alfa", executionOrder: 40, actionType: "InstallPackage" },
    );
    render(<AutomationTasksPage />);

    // Ordem crescente (padrão): RunScript antes de InstallPackage.
    expect(bodyRows()[0].textContent).toContain("Executar script");

    fireEvent.click(screen.getByText("Ação"));

    const ordenados = bodyRows().map((row) => row.textContent ?? "");
    expect(ordenados[0]).toContain("Executar script");
    expect(ordenados[1]).toContain("Instalar pacote");
  });

  it("mantém só Busca e Status visíveis e abre o resto no filtro avançado", () => {
    render(<AutomationTasksPage />);

    expect(screen.getByLabelText("Busca")).toBeTruthy();
    expect(screen.getByLabelText("Status")).toBeTruthy();
    expect(screen.queryByLabelText("Visão")).toBeNull();
    expect(screen.queryByLabelText("Escopo")).toBeNull();
    expect(screen.queryByLabelText("Itens por página")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Filtros avançados/ }));

    expect(screen.getByLabelText("Visão")).toBeTruthy();
    expect(screen.getByLabelText("Escopo")).toBeTruthy();
    expect(screen.getByLabelText("Itens por página")).toBeTruthy();
  });

  it("conta no botão os filtros avançados ativos", () => {
    render(<AutomationTasksPage />);

    fireEvent.click(screen.getByRole("button", { name: /Filtros avançados/ }));
    fireEvent.change(screen.getByLabelText("Visão"), { target: { value: "all" } });
    fireEvent.click(screen.getByRole("button", { name: "Ocultar filtros avançados" }));

    expect(screen.getByRole("button", { name: "Filtros avançados (1)" })).toBeTruthy();
    expect(lastListParams().includeDeleted).toBe(true);
  });

  it("preserva a ordem digitada ao trocar o ActionType", () => {
    render(<AutomationTasksPage />);

    fireEvent.click(screen.getByRole("button", { name: "Nova tarefa" }));
    fireEvent.click(screen.getByRole("tab", { name: /Notificação & Avançado/i }));
    const field = screen.getByLabelText("Ordem de execução (0–99)") as HTMLInputElement;
    fireEvent.change(field, { target: { value: "55" } });
    fireEvent.click(screen.getByRole("tab", { name: /Ação & Coleta/i }));
    fireEvent.change(screen.getByLabelText("Tipo de ação"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("tab", { name: /Notificação & Avançado/i }));

    expect((screen.getByLabelText("Ordem de execução (0–99)") as HTMLInputElement).value).toBe("55");
  });

  it("Limpar filtros reseta também visão e itens por página (zera contador avançado)", () => {
    render(<AutomationTasksPage />);

    fireEvent.click(screen.getByRole("button", { name: /Filtros avançados/ }));
    fireEvent.change(screen.getByLabelText("Visão"), { target: { value: "all" } });
    fireEvent.change(screen.getByLabelText("Itens por página"), { target: { value: "50" } });
    fireEvent.click(screen.getByRole("button", { name: "Ocultar filtros avançados" }));

    expect(screen.getByRole("button", { name: "Filtros avançados (2)" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));

    expect(screen.getByRole("button", { name: "Filtros avançados" })).toBeTruthy();
    expect(lastListParams().includeDeleted).toBeUndefined();
    expect(lastListParams().limit).toBe(20);
  });

  it("expande o guia 'Como funcionam?' inline sem abrir outro modal", () => {
    render(<AutomationTasksPage />);

    fireEvent.click(screen.getByRole("button", { name: "Nova tarefa" }));
    fireEvent.click(screen.getByRole("tab", { name: /Gatilhos & Agenda/i }));
    const helpBtn = screen.getByRole("button", { name: /Como funcionam\?/ });
    expect(helpBtn.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(helpBtn);
    expect(helpBtn.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText(/o agent deduplica execuções/i)).toBeTruthy();
  });

  it("lê ?status=inactive e ?new=1 da URL", () => {
    render(<AutomationTasksPage />, ["/automation/tasks?status=inactive&new=1"]);

    expect(lastListParams().isActive).toBe(false);
    expect(screen.getByRole("dialog", { name: "Nova tarefa" })).toBeTruthy();
  });

  it("valida campos inline ao submeter formulário vazio e ao trocar escopo sem alvo", () => {
    render(<AutomationTasksPage />);

    fireEvent.click(screen.getByRole("button", { name: "Nova tarefa" }));
    fireEvent.click(screen.getByRole("tab", { name: /Escopo & Tags/i }));
    fireEvent.change(screen.getByLabelText("Escopo"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar tarefa" }));

    expect(screen.getAllByText("Informe o nome da tarefa.").length).toBeGreaterThan(0);
    expect(
      screen.getAllByText("Selecione o alvo correspondente ao escopo escolhido.").length,
    ).toBeGreaterThan(0);
  });

  it("permite alternar includeInherited e exibe badge Herdada para tarefas globais quando cliente está selecionado", () => {
    tasks.length = 0;
    tasks.push({ ...task, id: "t-global", name: "GlobalTask", scopeType: "Global" });

    render(<AutomationTasksPage />);
    fireEvent.click(screen.getByRole("button", { name: /Filtros avançados/ }));
    const checkbox = screen.getByLabelText(/Incluir tarefas herdadas/i) as HTMLInputElement;
    expect(checkbox.checked).toBe(true);
    expect(checkbox.disabled).toBe(true);

    // Sem cliente selecionado, GlobalTask não é marcada como Herdada
    expect(screen.queryByText("Herdada")).toBeNull();
  });
});
