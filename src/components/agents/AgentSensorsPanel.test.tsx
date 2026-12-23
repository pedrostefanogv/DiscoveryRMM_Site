import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { AppApprovalScopeType } from "@/api/types";
import type { AgentSensorsPayload, SensorItem } from "@/api";

// O painel é presentational, mas os modais filhos (form/histórico) usam hooks de
// react-query — stubs evitam precisar de QueryClientProvider no teste das abas.
const { useSensorEventsMock } = vi.hoisted(() => ({ useSensorEventsMock: vi.fn() }));

vi.mock("@/hooks/useSensors", () => ({
  useSensorEvents: useSensorEventsMock,
  useSensorDefinitions: () => ({ data: [], isLoading: false }),
  useSensorChannelCatalog: () => ({
    data: undefined,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/hooks/useSensorSeries", () => ({
  useSensorSeries: () => ({
    data: undefined,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/hooks/useClients", () => ({ useClients: () => ({ data: [] }) }));
vi.mock("@/hooks/useSites", () => ({ useSites: () => ({ data: [] }) }));
vi.mock("@/hooks/useAutomation", () => ({
  useAutomationScripts: () => ({ data: { items: [] } }),
}));

import AgentSensorsPanel from "./AgentSensorsPanel";
import type { SensorEvent } from "@/api";

/** Página vazia padrão do histórico (os testes de paginação trocam o retorno). */
const EMPTY_EVENTS = {
  data: { items: [] as SensorEvent[], nextCursor: null },
  isLoading: false,
  isError: false,
  isFetching: false,
};

beforeEach(() => {
  useSensorEventsMock.mockReset();
  useSensorEventsMock.mockReturnValue(EMPTY_EVENTS);
});

function sensor(over: Partial<SensorItem> = {}): SensorItem {
  return {
    sensorId: "s1",
    key: "disco-c",
    name: "Disco C:",
    description: "Volume do sistema",
    sensorType: "DiskSpace",
    target: "C:",
    targetKey: "C:",
    scopeType: AppApprovalScopeType.Agent,
    isInherited: false,
    sourceScope: null,
    warningThreshold: 15,
    criticalThreshold: 10,
    thresholdUnit: "Percent",
    comparison: "LowerIsWorse",
    channels: [
      { key: "free_percent", label: "Livre", unit: "Percent", display: "chart", isPrimary: true },
    ],
    currentChannels: { free_percent: 12 },
    primaryChannel: "free_percent",
    primaryValue: 12,
    sparkline: { free_percent: [18, 16, 12] },
    status: "Warning",
    severity: "Warning",
    message: "Disco C:: 12% livre.",
    isStale: false,
    exitCode: null,
    durationMs: 120,
    outputExcerpt: null,
    consecutiveFailures: 0,
    totalRuns: 10,
    totalFailures: 1,
    lastRunAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    lastStatusChangedAt: null,
    lastAlertedAt: null,
    intervalSeconds: 300,
    timeoutSeconds: 10,
    failsBeforeAlert: 2,
    autoTicketPolicy: "OnEscalation" as const,
    autoTicketMinDurationSeconds: 0,
    autoTicketImpact: "Medium" as const,
    minSeverityToAlert: "Warning",
    scriptId: null,
    scriptName: null,
    chartJson: null,
    optionsJson: null,
    displayOrder: 0,
    isPinned: false,
    ...over,
  };
}

/** Evento do histórico (modal "Histórico"). */
function event(over: Partial<SensorEvent> = {}): SensorEvent {
  return {
    id: "e1",
    targetKey: "C:",
    kind: "StatusChanged",
    status: "Warning",
    severity: "Warning",
    previousStatus: "Passing",
    previousSeverity: null,
    message: null,
    exitCode: null,
    occurredAt: "2026-11-03T12:00:00Z",
    ...over,
  };
}

function payload(over: Partial<AgentSensorsPayload> = {}): AgentSensorsPayload {
  return {
    agentId: "a1",
    sensorFingerprint: "abc123def4567890",
    lastSyncedSensorFingerprint: "abc123def4567890",
    lastSensorSyncAt: "2026-11-03T12:00:00Z",
    upToDate: true,
    generatedAt: "2026-11-03T12:05:00Z",
    defaultIntervalSeconds: 300,
    staleAfterSeconds: 900,
    counts: { total: 1, passing: 0, warning: 1, failing: 0, pending: 0, unknown: 0, stale: 0 },
    items: [sensor()],
    ...over,
  };
}

function renderPanel(over: Partial<ComponentProps<typeof AgentSensorsPanel>> = {}) {
  const props: ComponentProps<typeof AgentSensorsPanel> = {
    agentId: "a1",
    canView: true,
    canExecute: true,
    canCreate: true,
    canManage: true,
    payload: payload(),
    isLoading: false,
    isError: false,
    isFetching: false,
    onRetry: vi.fn(),
    onRefresh: vi.fn(),
    isForcing: false,
    onForceSync: vi.fn(),
    isRunning: false,
    onRun: vi.fn().mockResolvedValue(undefined),
    isSaving: false,
    onSaveSensor: vi.fn().mockResolvedValue(undefined),
    onDeleteSensor: vi.fn().mockResolvedValue(undefined),
    onResetSensor: vi.fn().mockResolvedValue(undefined),
    onResetAllSensors: vi.fn().mockResolvedValue(undefined),
    isResetting: false,
    onAddRecommended: vi.fn().mockResolvedValue(undefined),
    isAddingRecommended: false,
    recommendedProgress: null,
    clientId: "c1",
    siteId: "s1",
    ...over,
  };
  return render(<AgentSensorsPanel {...props} />);
}

afterEach(() => {
  cleanup();
  // Rede de segurança: algum teste pode ter ligado timers falsos.
  vi.useRealTimers();
});

describe("AgentSensorsPanel", () => {
  it("explica a falta de permissão sem consultar/mostrar vazio", () => {
    renderPanel({ canView: false, payload: undefined });

    expect(screen.getByText("Sem permissão para ver os sensores")).toBeTruthy();
    expect(screen.queryByText("Nenhum sensor configurado")).toBeNull();
  });

  it("mostra loading enquanto o payload não chega", () => {
    renderPanel({ payload: undefined, isLoading: true });

    expect(screen.getByText("Carregando sensores...")).toBeTruthy();
  });

  it("mostra erro com ação de tentar novamente", () => {
    const onRetry = vi.fn();
    renderPanel({ payload: undefined, isError: true, onRetry });

    expect(screen.getByText("Não foi possível carregar os sensores")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Tentar novamente/ }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("mostra o estado vazio e o CTA cria os sensores recomendados", () => {
    const onAddRecommended = vi.fn().mockResolvedValue(undefined);
    renderPanel({
      onAddRecommended,
      payload: payload({
        items: [],
        counts: { total: 0, passing: 0, warning: 0, failing: 0, pending: 0, unknown: 0, stale: 0 },
      }),
    });

    expect(screen.getByText("Nenhum sensor configurado")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Adicionar sensores recomendados/ }));
    // O CTA cria de fato as 4 definições (não abre mais o formulário).
    expect(onAddRecommended).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog", { name: /Novo sensor/ })).toBeNull();
  });

  it("mostra o progresso da criação dos recomendados e não reenvia o CTA", () => {
    const onAddRecommended = vi.fn().mockResolvedValue(undefined);
    renderPanel({
      onAddRecommended,
      isAddingRecommended: true,
      recommendedProgress: { done: 2, total: 4 },
      payload: payload({
        items: [],
        counts: { total: 0, passing: 0, warning: 0, failing: 0, pending: 0, unknown: 0, stale: 0 },
      }),
    });

    expect(screen.getByRole("status").textContent).toContain("2 de 4");
    fireEvent.click(screen.getByRole("button", { name: /Criando sensores/ }));
    expect(onAddRecommended).not.toHaveBeenCalled();
  });

  it("lista o sensor com status, valor atual, limiares e última execução", () => {
    renderPanel();

    expect(screen.getByText("Disco C:")).toBeTruthy();
    expect(screen.getByText(/Espaço em disco/)).toBeTruthy();
    expect(screen.getByText("12%")).toBeTruthy();
    expect(screen.getByText("Atenção")).toBeTruthy();
    expect(screen.getByText(/atenção 15% · crítico 10%/)).toBeTruthy();
    expect(screen.getByText("há 5 min")).toBeTruthy();
    // Sparkline desenhada a partir das amostras do canal primário.
    expect(document.querySelector("table polyline")).toBeTruthy();
  });

  it("mostra os chips de contagem e o fingerprint do conjunto", () => {
    renderPanel();

    expect(screen.getByText(/abc123def456/)).toBeTruthy();
    expect(screen.getByText("Atenção 1")).toBeTruthy();
    expect(screen.getByText("Total 1")).toBeTruthy();
    expect(screen.getByText("Sem dados 0")).toBeTruthy();
  });

  it("indica agent atualizado/desatualizado pelo fingerprint entregue", () => {
    renderPanel();
    expect(screen.getByText("Agent atualizado")).toBeTruthy();
    cleanup();

    renderPanel({
      payload: payload({ upToDate: false, lastSyncedSensorFingerprint: "antigo" }),
    });
    expect(screen.getByText("Agent desatualizado")).toBeTruthy();
    cleanup();

    renderPanel({
      payload: payload({ upToDate: false, lastSyncedSensorFingerprint: null, lastSensorSyncAt: null }),
    });
    expect(screen.getByText("Nunca recebeu")).toBeTruthy();
  });

  it("mostra Sem dados recentes quando o sensor está atrasado", () => {
    renderPanel({ payload: payload({ items: [sensor({ isStale: true, status: "Passing" })] }) });

    expect(screen.getByText("Sem dados recentes")).toBeTruthy();
  });

  it("executa todos os sensores pelo botão do cabeçalho", () => {
    const onRun = vi.fn().mockResolvedValue(undefined);
    renderPanel({ onRun });

    fireEvent.click(screen.getByRole("button", { name: /Executar todos/ }));
    expect(onRun).toHaveBeenCalledTimes(1);
  });

  it("oferece executar agora/editar/excluir no menu de ações da linha", () => {
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: /Ações do sensor Disco C:/ }));

    expect(screen.getByRole("menuitem", { name: /Ver gráfico/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /Histórico/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /Reiniciar estado/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /Editar/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /Excluir/ })).toBeTruthy();
  });

  it("reinicia o estado de um sensor pelo menu da linha", () => {
    const onResetSensor = vi.fn().mockResolvedValue(undefined);
    renderPanel({ onResetSensor });

    fireEvent.click(screen.getByRole("button", { name: /Ações do sensor Disco C:/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Reiniciar estado/ }));

    expect(onResetSensor).toHaveBeenCalledWith("s1");
  });

  it("confirma antes de reiniciar o estado de TODOS os sensores", () => {
    const onResetAllSensors = vi.fn().mockResolvedValue(undefined);
    renderPanel({ onResetAllSensors });

    fireEvent.click(screen.getByRole("button", { name: /Reiniciar estados/ }));
    // Nada é reiniciado antes da confirmação.
    expect(onResetAllSensors).not.toHaveBeenCalled();
    expect(screen.getByText(/todos os sensores/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^Reiniciar$/ }));
    expect(onResetAllSensors).toHaveBeenCalledTimes(1);
  });

  it("força a sincronização da policy pelo botão do cabeçalho", () => {
    const onForceSync = vi.fn();
    renderPanel({ onForceSync, payload: payload({ upToDate: false }) });

    fireEvent.click(screen.getByRole("button", { name: /Forçar sincronização/ }));
    expect(onForceSync).toHaveBeenCalledTimes(1);
  });

  it("respeita as permissões de gestão (criar/editar/excluir)", () => {
    renderPanel({ canCreate: false, canManage: false });

    const create = screen.getByRole("button", { name: /Novo sensor/ }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /Ações do sensor Disco C:/ }));
    const edit = screen.getByRole("menuitem", { name: /Editar/ }) as HTMLButtonElement;
    const remove = screen.getByRole("menuitem", { name: /Excluir/ }) as HTMLButtonElement;
    expect(edit.disabled).toBe(true);
    expect(remove.disabled).toBe(true);
  });

  it("desabilita ações de execução sem Sensors.Execute", () => {
    renderPanel({ canExecute: false });

    const runAll = screen.getByRole("button", { name: /Executar todos/ }) as HTMLButtonElement;
    expect(runAll.disabled).toBe(true);
    const resetAll = screen.getByRole("button", { name: /Reiniciar estados/ }) as HTMLButtonElement;
    expect(resetAll.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /Ações do sensor Disco C:/ }));
    const resetOne = screen.getByRole("menuitem", { name: /Reiniciar estado/ }) as HTMLButtonElement;
    expect(resetOne.disabled).toBe(true);
  });

  it("pagina o histórico com cursor e mantém a lista ao carregar mais", () => {
    // Respostas ESTÁVEIS (mesma identidade entre renders): se o mock devolvesse
    // um objeto novo a cada render, o efeito de acumulação rodaria em loop.
    const firstPage = {
      data: { items: [event({ id: "e1", kind: "StatusChanged" })], nextCursor: "c1" },
      isLoading: false,
      isError: false,
      isFetching: false,
    };
    const secondPage = {
      data: { items: [event({ id: "e2", kind: "Reset", status: "Unknown" })], nextCursor: null },
      isLoading: false,
      isError: false,
      isFetching: false,
    };
    useSensorEventsMock.mockImplementation(
      (_agentId: string, _sensorId: string, params: { cursor?: string | null } = {}) =>
        params.cursor === "c1" ? secondPage : firstPage,
    );

    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /Ações do sensor Disco C:/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Histórico/ }));

    // Escopado ao modal do histórico: "Mudança de estado" também é o rótulo de
    // um DetailItem do modal de detalhes, então a busca global fica ambígua.
    const history = within(screen.getByRole("dialog", { name: /Histórico — Disco C:/ }));
    expect(history.getByText("Mudança de estado")).toBeTruthy();
    // A primeira página usa só limit (cursor null).
    expect(useSensorEventsMock).toHaveBeenCalledWith("a1", "s1", { limit: 50 });

    fireEvent.click(history.getByRole("button", { name: /Carregar mais/ }));

    // A segunda página pede o cursor devolvido pelo servidor...
    expect(useSensorEventsMock).toHaveBeenCalledWith("a1", "s1", { limit: 50, cursor: "c1" });
    // ...e a lista acumula (o evento anterior continua visível).
    expect(history.getByText("Mudança de estado")).toBeTruthy();
    expect(history.getByText("Estado zerado")).toBeTruthy();
    expect(history.getByText(/Fim do histórico/)).toBeTruthy();
  });

  it("clicar na linha abre o modal de detalhes (substitui o card de hover)", () => {
    renderPanel({
      payload: payload({
        items: [sensor({ outputExcerpt: "linha 1\nlinha 2\nlinha 3" })],
      }),
    });

    // Sem modal antes do clique e sem card de hover na tabela.
    expect(screen.queryByRole("dialog")).toBeNull();

    const row = screen
      .getAllByRole("row")
      .find((candidate) => candidate.querySelector("td")) as HTMLElement;
    fireEvent.click(row);

    const dialog = screen.getByRole("dialog", { name: /Detalhes — Disco C:/ });
    // Detalhes completos: alvo, escopo, limiares e canais.
    expect(within(dialog).getByText("Alvo")).toBeTruthy();
    expect(within(dialog).getByText("Escopo")).toBeTruthy();
    expect(within(dialog).getByText("Canais atuais")).toBeTruthy();
    // DetailItem sem truncate: o valor quebra a linha e aparece completo.
    const label = within(dialog).getByText("Limiares");
    const value = (label.parentElement as HTMLElement).querySelectorAll("p")[1] as HTMLElement;
    expect(value.textContent).toContain("atenção 15%");
    expect(value.className).not.toContain("truncate");
    expect(value.className).toContain("break-words");
    expect(value.getAttribute("title")).toBeNull();
    // "Saída (trecho)" mantém altura maior antes de rolar.
    const pre = dialog.querySelector("pre") as HTMLElement;
    expect(pre.className).toContain("max-h-64");
  });

  it("o nome do sensor é um botão que abre o modal (acessível por teclado)", () => {
    renderPanel({ payload: payload({ items: [sensor()] }) });

    const nameButton = screen.getByRole("button", { name: "Disco C:" });
    fireEvent.click(nameButton);

    expect(screen.getByRole("dialog", { name: /Detalhes — Disco C:/ })).toBeTruthy();
  });

  it("fechar o modal de detalhes o remove da tela", () => {
    renderPanel({ payload: payload({ items: [sensor()] }) });

    fireEvent.click(screen.getAllByRole("row").find((r) => r.querySelector("td")) as HTMLElement);
    const dialog = screen.getByRole("dialog", { name: /Detalhes — Disco C:/ });
    expect(dialog).toBeTruthy();

    // O X do cabeçalho do Modal (o único controle "Fechar" da tela).
    fireEvent.click(within(dialog).getByRole("button", { name: "Fechar" }));
    expect(screen.queryByRole("dialog", { name: /Detalhes — Disco C:/ })).toBeNull();
  });

  it("ações do modal de detalhes fecham o modal e abrem gráfico/histórico", () => {
    renderPanel({ payload: payload({ items: [sensor()] }) });

    // Histórico: fecha os detalhes e abre o modal de histórico.
    fireEvent.click(screen.getAllByRole("row").find((r) => r.querySelector("td")) as HTMLElement);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Histórico/ }));

    expect(screen.queryByRole("dialog", { name: /Detalhes — Disco C:/ })).toBeNull();
    expect(screen.getByRole("dialog", { name: /Histórico — Disco C:/ })).toBeTruthy();
    // Só UM modal por vez (overlays não se empilham).
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });

  it("não abre o card de hover: a linha não tem rowHoverCard", () => {
    renderPanel({ payload: payload({ items: [sensor()] }) });
    // Nenhum role=dialog antes de qualquer clique (o antigo hover-card usava
    // role=dialog e aparecia ao passar o mouse).
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("filtra sensores pelos chips de status e pelo campo de busca", () => {
    renderPanel({
      payload: payload({
        counts: { total: 2, passing: 1, warning: 1, failing: 0, pending: 0, unknown: 0, stale: 0 },
        items: [
          sensor({ sensorId: "s1", name: "Disco C:", status: "Warning" }),
          sensor({
            sensorId: "s2",
            name: "Uso de memória",
            sensorType: "Memory",
            status: "Passing",
            message: "Uso de memória: 29%.",
          }),
        ],
      }),
    });

    expect(screen.getByText("Disco C:")).toBeTruthy();
    expect(screen.getByText("Uso de memória")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "OK 1" }));
    expect(screen.queryByText("Disco C:")).toBeNull();
    expect(screen.getByText("Uso de memória")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Total 2" }));
    expect(screen.getByText("Disco C:")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Filtrar sensores"), { target: { value: "disco" } });
    expect(screen.getByText("Disco C:")).toBeTruthy();
    expect(screen.queryByText("Uso de memória")).toBeNull();
  });

  it("clicar no menu ⋯ não abre o modal de detalhes e clicar na sparkline abre o gráfico", () => {
    renderPanel({ payload: payload({ items: [sensor()] }) });

    fireEvent.click(screen.getByRole("button", { name: /Ações do sensor Disco C:/ }));
    expect(screen.queryByRole("dialog", { name: /Detalhes — Disco C:/ })).toBeNull();
    expect(screen.getByRole("menuitem", { name: /Ver gráfico/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Abrir gráfico de Disco C:/ }));
    expect(screen.getByRole("dialog", { name: /Gráfico — Disco C:/ })).toBeTruthy();
  });

  it("permite silenciar, fixar e navegar para chamados a partir do sensor", () => {
    const onMuteSensor = vi.fn().mockResolvedValue(undefined);
    const onTogglePin = vi.fn().mockResolvedValue(undefined);
    const onViewTickets = vi.fn();
    const future = new Date(Date.now() + 3_600_000).toISOString();

    renderPanel({
      onMuteSensor,
      onTogglePin,
      onViewTickets,
      payload: payload({
        items: [sensor({ isPinned: true, mutedUntil: future, status: "Warning" })],
      }),
    });

    expect(screen.getByText("Silenciado")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Ações do sensor Disco C:/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Desafixar do resumo/ }));
    expect(onTogglePin).toHaveBeenCalledWith("s1", false);

    fireEvent.click(screen.getByRole("button", { name: "Disco C:" }));
    const dialog = screen.getByRole("dialog", { name: /Detalhes — Disco C:/ });
    fireEvent.click(within(dialog).getByRole("button", { name: /Remover silenciamento/ }));
    expect(onMuteSensor).toHaveBeenCalledWith("s1", null, "C:");

    fireEvent.click(within(dialog).getByRole("button", { name: /Ver chamados do agente/ }));
    expect(onViewTickets).toHaveBeenCalledTimes(1);
  });
});
