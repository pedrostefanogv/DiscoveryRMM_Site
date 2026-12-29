import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppApprovalScopeType } from "@/api/types";
import type {
  SensorChannelCatalog,
  SensorDefinition,
  SensorItem,
  SensorUpsertRequest,
} from "@/api";
import SensorFormModal from "./SensorFormModal";

/**
 * hooks de catálogo/definições controlados pelo teste: o formulário depende do
 * catálogo (select "Métrica monitorada") e, em edição, da definição completa.
 */
const { definitionsHookMock, catalogHookMock } = vi.hoisted(() => ({
  definitionsHookMock: vi.fn(),
  catalogHookMock: vi.fn(),
}));

vi.mock("@/hooks/useSensors", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/useSensors")>();
  return {
    ...actual,
    useSensorDefinitions: definitionsHookMock,
    useSensorChannelCatalog: catalogHookMock,
  };
});

/** Catálogo no shape normalizado de GET /api/v1/sensors/channel-catalog. */
const CATALOG: SensorChannelCatalog = {
  DiskSpace: [
    {
      key: "free_percent",
      label: "Livre (%)",
      unit: "Percent",
      isPrimary: true,
      thresholdable: true,
      defaultComparison: "LowerIsWorse",
    },
    {
      key: "free_bytes",
      label: "Livre (bytes)",
      unit: "Bytes",
      isPrimary: false,
      thresholdable: true,
      defaultComparison: "LowerIsWorse",
    },
    {
      key: "used_percent",
      label: "Usado (%)",
      unit: "Percent",
      isPrimary: false,
      thresholdable: true,
      defaultComparison: "HigherIsWorse",
    },
    {
      key: "total_bytes",
      label: "Total (bytes)",
      unit: "Bytes",
      isPrimary: false,
      thresholdable: false,
      defaultComparison: null,
    },
  ],
  Cpu: [
    {
      key: "used_percent",
      label: "Uso de CPU",
      unit: "Percent",
      isPrimary: true,
      thresholdable: true,
      defaultComparison: "HigherIsWorse",
    },
  ],
  DiskIo: [
    {
      key: "busy_percent",
      label: "Ocupado (%)",
      unit: "Percent",
      isPrimary: true,
      thresholdable: true,
      defaultComparison: "HigherIsWorse",
    },
    {
      key: "read_bps",
      label: "Leitura",
      unit: "BytesPerSecond",
      isPrimary: false,
      thresholdable: true,
      defaultComparison: "HigherIsWorse",
    },
  ],
  Service: [
    {
      key: "running",
      label: "Em execução",
      unit: "Boolean",
      isPrimary: true,
      thresholdable: false,
      defaultComparison: null,
    },
  ],
  Process: [
    {
      key: "running",
      label: "Em execução",
      unit: "Boolean",
      isPrimary: true,
      thresholdable: false,
      defaultComparison: null,
    },
    {
      key: "count",
      label: "Instâncias",
      unit: "Count",
      isPrimary: false,
      thresholdable: true,
      defaultComparison: "HigherIsWorse",
    },
    {
      key: "working_set_bytes",
      label: "Memória",
      unit: "Bytes",
      isPrimary: false,
      thresholdable: true,
      defaultComparison: "HigherIsWorse",
    },
  ],
  BitLocker: [
    {
      key: "bitlocker_on",
      label: "Volume protegido",
      unit: "Boolean",
      isPrimary: true,
      thresholdable: false,
      defaultComparison: null,
    },
    {
      key: "encryption_percent",
      label: "Criptografia",
      unit: "Percent",
      isPrimary: false,
      thresholdable: true,
      defaultComparison: "LowerIsWorse",
    },
  ],
  ADConsistency: [
    {
      key: "replication_failures",
      label: "Falhas de replicação",
      unit: "Count",
      isPrimary: true,
      thresholdable: true,
      defaultComparison: "HigherIsWorse",
    },
  ],
  SmartStatus: [
    {
      key: "smart_ok",
      label: "SMART saudável",
      unit: "Boolean",
      isPrimary: true,
      thresholdable: false,
      defaultComparison: null,
    },
    {
      key: "temperature_c",
      label: "Temperatura",
      unit: "Celsius",
      isPrimary: false,
      thresholdable: true,
      defaultComparison: "HigherIsWorse",
    },
  ],
};

/** As consultas auxiliares do modal rodam sem backend: uma QueryClient nova por teste. */
function makeClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

interface RenderOptions {
  sensor?: SensorItem | null;
  onSave?: (data: SensorUpsertRequest, sensorId?: string) => Promise<void>;
}

/** Abre o modal em modo criação (sensor = null), salvo override. */
function renderModal(options: RenderOptions = {}) {
  const onSave = options.onSave ?? vi.fn().mockResolvedValue(undefined);
  const view = render(
    <QueryClientProvider client={makeClient()}>
      <MemoryRouter>
        <SensorFormModal
          open
          onClose={() => {}}
          agentId="agent-1"
          clientId={null}
          siteId={null}
          sensor={options.sensor ?? null}
          isSaving={false}
          onSave={onSave}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, onSave };
}

/** O select de Tipo é o que carrega SENSOR_TYPE_OPTIONS. */
function selectTipo(): HTMLSelectElement {
  return screen.getByLabelText("Tipo") as HTMLSelectElement;
}

/** O select de métrica monitorada (só existe com catálogo carregado). */
function selectMetrica(): HTMLSelectElement {
  return screen.getByLabelText("Métrica monitorada") as HTMLSelectElement;
}

/** O campo Alvo, alvo dos cliques de exemplo. */
function inputAlvo(): HTMLInputElement {
  return screen.getByLabelText("Alvo") as HTMLInputElement;
}

function botaoSalvar(): HTMLButtonElement {
  return screen.getByRole("button", { name: /Criar sensor|Salvar/ }) as HTMLButtonElement;
}

function definition(over: Partial<SensorDefinition> = {}): SensorDefinition {
  return {
    id: "s1",
    key: "disco-c",
    name: "Disco C:",
    description: null,
    sensorType: "DiskSpace",
    scopeType: AppApprovalScopeType.Agent,
    clientId: null,
    siteId: null,
    agentId: "agent-1",
    clientName: null,
    siteName: null,
    agentName: null,
    includeTags: [],
    excludeTags: [],
    target: "C:",
    warningThreshold: 15,
    criticalThreshold: 10,
    thresholdUnit: "Percent",
    comparison: "LowerIsWorse",
    monitoredChannel: null,
    optionsJson: null,
    scriptId: null,
    scriptName: null,
    channels: [
      { key: "free_percent", label: "Livre (%)", unit: "Percent", display: "chart", isPrimary: true },
    ],
    extractorsJson: null,
    exitCodeMapJson: null,
    chartJson: null,
    intervalSeconds: 0,
    timeoutSeconds: 10,
    storeSamples: true,
    failsBeforeAlert: 2,
    minSeverityToAlert: "Warning",
    severityWhenFailing: "Critical",
    alertOnSensorError: false,
    autoTicketPolicy: "OnEscalation",
    autoTicketMinDurationSeconds: 0,
    autoTicketImpact: "Medium",
    displayOrder: 0,
    isPinned: false,
    isActive: true,
    lastUpdatedAt: null,
    createdAt: null,
    updatedAt: null,
    createdBy: null,
    isInherited: false,
    sourceScope: null,
    ...over,
  };
}

function sensorItem(over: Partial<SensorItem> = {}): SensorItem {
  return {
    sensorId: "s1",
    key: "disco-c",
    name: "Disco C:",
    description: null,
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
      { key: "free_percent", label: "Livre (%)", unit: "Percent", display: "chart", isPrimary: true },
    ],
    currentChannels: { free_percent: 12 },
    primaryChannel: "free_percent",
    primaryValue: 12,
    sparkline: { free_percent: [18, 16, 12] },
    status: "Warning",
    severity: "Warning",
    message: null,
    isStale: false,
    exitCode: null,
    durationMs: 120,
    outputExcerpt: null,
    consecutiveFailures: 0,
    totalRuns: 10,
    totalFailures: 1,
    lastRunAt: "2026-01-01T00:00:00.000Z",
    lastStatusChangedAt: null,
    lastAlertedAt: null,
    intervalSeconds: 300,
    timeoutSeconds: 10,
    failsBeforeAlert: 2,
    autoTicketPolicy: "OnEscalation",
    autoTicketMinDurationSeconds: 0,
    autoTicketImpact: "Medium",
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

let refetchCatalog: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  refetchCatalog = vi.fn();
  catalogHookMock.mockReturnValue({
    data: CATALOG,
    isLoading: false,
    isError: false,
    refetch: refetchCatalog,
  });
  definitionsHookMock.mockReturnValue({ data: [], isLoading: false });
});

afterEach(() => cleanup());

describe("guia por tipo no formulário de sensor", () => {
  it("mostra alvo esperado, campos relacionados e exemplos do tipo", () => {
    renderModal();
    const guia = screen.getByTestId("sensor-type-guide");
    expect(guia).toBeTruthy();
    // Tipo padrão do formulário é DiskSpace.
    expect(guia.textContent).toContain("Alvo esperado");
    expect(guia.textContent).toContain("Campos relacionados");
    expect(guia.textContent).toContain("clique para preencher o alvo");
    expect(screen.getByRole("button", { name: "Usar exemplo de alvo C:" })).toBeTruthy();
  });

  it("clicar num exemplo preenche o Alvo", () => {
    renderModal();
    expect(inputAlvo().value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Usar exemplo de alvo C:" }));
    expect(inputAlvo().value).toBe("C:");
  });

  it("trocar o tipo troca os exemplos e o campo relacionados", () => {
    renderModal();
    fireEvent.change(selectTipo(), { target: { value: "TcpPort" } });
    const guia = screen.getByTestId("sensor-type-guide");
    expect(guia.textContent).toContain("host:porta");
    expect(guia.textContent).toContain("Timeout em segundos");
    fireEvent.click(screen.getByRole("button", { name: "Usar exemplo de alvo 10.0.0.1:443" }));
    expect(inputAlvo().value).toBe("10.0.0.1:443");
  });

  it("avisa quando o tipo não usa limiar numérico", () => {
    renderModal();
    fireEvent.change(selectTipo(), { target: { value: "Service" } });
    expect(screen.getByTestId("sensor-type-guide").textContent).toContain(
      "não usa limiar",
    );
  });

  it("mostra o exemplo de optionsJson do tipo", () => {
    renderModal();
    fireEvent.change(selectTipo(), { target: { value: "Bandwidth" } });
    const guia = screen.getByTestId("sensor-type-guide");
    expect(guia.textContent).toContain("optionsJson");
    expect(guia.textContent).toContain("sampleMs");
  });
});

describe("abas WAI-ARIA e validação guiada no SensorFormModal", () => {
  it("alterna entre Geral, Limiares & Coleta e Alertas & Auto-ticket", () => {
    renderModal();

    const generalTab = screen.getByRole("tab", { name: /Geral/ });
    const thresholdsTab = screen.getByRole("tab", { name: /Limiares & Coleta/ });
    const alertsTab = screen.getByRole("tab", { name: /Alertas & Auto-ticket/ });

    expect(generalTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByLabelText("Nome")).toBeTruthy();

    fireEvent.click(thresholdsTab);
    expect(thresholdsTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByLabelText("Atenção")).toBeTruthy();

    fireEvent.click(alertsTab);
    expect(alertsTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByLabelText("Este sensor pode abrir chamado?")).toBeTruthy();
  });

  it("exibe a aba Script somente quando o tipo é Script", () => {
    renderModal();
    expect(screen.queryByRole("tab", { name: /Script/ })).toBeNull();

    fireEvent.change(selectTipo(), { target: { value: "Script" } });
    const scriptTab = screen.getByRole("tab", { name: /Script/ });
    expect(scriptTab).toBeTruthy();

    fireEvent.click(scriptTab);
    expect(screen.getByLabelText("Script Windows do catálogo")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Geral/ }));
    fireEvent.change(selectTipo(), { target: { value: "DiskSpace" } });
    expect(screen.queryByRole("tab", { name: /Script/ })).toBeNull();
  });

  it("navega automaticamente para a aba com erro ao submeter", () => {
    renderModal();
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Disco C" } });
    fireEvent.click(botaoSalvar());

    const thresholdsTab = screen.getByRole("tab", { name: /Limiares & Coleta/ });
    expect(thresholdsTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Informe o limiar de atenção e/ou crítico.")).toBeTruthy();
  });
});

describe("select Métrica monitorada (catálogo do servidor)", () => {
  it("substitui o hint fixo por um select só com canais thresholdable", () => {
    renderModal();

    expect(screen.queryByText(/Canal primário:/)).toBeNull();
    const select = selectMetrica();
    expect(select.value).toBe("free_percent");
    expect(Array.from(select.options).map((option) => option.value)).toEqual([
      "free_percent",
      "free_bytes",
      "used_percent",
    ]);
    // total_bytes é informativo (thresholdable=false) e não pode ser escolhido.
    expect(Array.from(select.options).map((option) => option.textContent)).not.toContain(
      "Total (bytes)",
    );
  });

  it("aplica unidade e direção sugerida do canal e limpa limiares com aviso", () => {
    renderModal();

    // Preenche limiares (Percent / LowerIsWorse, defaults de free_percent).
    fireEvent.click(screen.getByRole("tab", { name: /Limiares & Coleta/ }));
    fireEvent.change(screen.getByLabelText("Atenção"), { target: { value: "15" } });
    fireEvent.change(screen.getByLabelText("Crítico"), { target: { value: "10" } });

    // Troca para Usado (%) — mesmo tipo, outra métrica: HigherIsWorse.
    fireEvent.click(screen.getByRole("tab", { name: /Geral/ }));
    fireEvent.change(selectMetrica(), { target: { value: "used_percent" } });

    const aviso = screen.getByRole("status");
    expect(aviso.textContent).toMatch(/Usado/);
    expect(aviso.textContent).toMatch(/limiares .*foram limpos/i);

    fireEvent.click(screen.getByRole("tab", { name: /Limiares & Coleta/ }));
    expect((screen.getByLabelText("Direção") as HTMLSelectElement).value).toBe("HigherIsWorse");
    expect((screen.getByLabelText("Atenção") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Crítico") as HTMLInputElement).value).toBe("");

    // Troca para Livre (bytes): unidade sugerida vira Bytes.
    fireEvent.click(screen.getByRole("tab", { name: /Geral/ }));
    fireEvent.change(selectMetrica(), { target: { value: "free_bytes" } });
    fireEvent.click(screen.getByRole("tab", { name: /Limiares & Coleta/ }));
    // Built-in: unidade é derivada do canal monitorado (texto fixo, sem select).
    expect(screen.getByLabelText("Unidade dos limiares").textContent).toBe("Bytes");
    expect(screen.queryByRole("combobox", { name: "Unidade dos limiares" })).toBeNull();
    expect((screen.getByLabelText("Direção") as HTMLSelectElement).value).toBe("LowerIsWorse");
  });

  it("trocar o Tipo reseta a métrica para o primário nativo do novo tipo e limpa limiares", () => {
    renderModal();

    fireEvent.change(selectMetrica(), { target: { value: "used_percent" } });
    fireEvent.click(screen.getByRole("tab", { name: /Limiares & Coleta/ }));
    fireEvent.change(screen.getByLabelText("Atenção"), { target: { value: "50" } });

    fireEvent.click(screen.getByRole("tab", { name: /Geral/ }));
    fireEvent.change(selectTipo(), { target: { value: "DiskIo" } });

    expect(selectMetrica().value).toBe("busy_percent");
    expect(screen.getByRole("status").textContent).toMatch(/Tipo alterado/);
    expect(screen.getByRole("status").textContent).toMatch(/limiares .*foram limpos/i);

    fireEvent.click(screen.getByRole("tab", { name: /Limiares & Coleta/ }));
    expect((screen.getByLabelText("Atenção") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Direção") as HTMLSelectElement).value).toBe("HigherIsWorse");
  });

  it("em Script some o select e o editor de canais/primário fica na aba Campos", () => {
    renderModal();
    fireEvent.change(selectTipo(), { target: { value: "Script" } });

    expect(screen.queryByLabelText("Métrica monitorada")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /Campos/ }));
    expect(screen.getByText("Esquema de Campos Coletados")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Adicionar campo/ }));
    expect(screen.getByRole("radio", { name: "Canal 1 é o primário" })).toBeTruthy();
  });

  it("Script mantém o select editável de Unidade dos limiares", () => {
    renderModal();
    fireEvent.change(selectTipo(), { target: { value: "Script" } });
    fireEvent.click(screen.getByRole("tab", { name: /Limiares/ }));
    const unit = screen.getByRole("combobox", { name: "Unidade dos limiares" });
    expect(unit).toBeTruthy();
  });

  it("tipo sem canal thresholdable não mostra select e envia monitoredChannel null", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    renderModal({ onSave });

    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Spooler" } });
    fireEvent.change(selectTipo(), { target: { value: "Service" } });
    expect(screen.queryByLabelText("Métrica monitorada")).toBeNull();
    expect(screen.getByText(/não tem métricas com limiar configurável/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Alvo"), { target: { value: "Spooler" } });
    fireEvent.click(botaoSalvar());

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [payload] = onSave.mock.calls[0] as [SensorUpsertRequest];
    expect(payload.sensorType).toBe("Service");
    expect(payload.monitoredChannel).toBeNull();
  });

  it("tipos excluídos pelo plano (Process/BitLocker/ADConsistency) ficam fora do seletor e dos limiares", () => {
    // Mesmo que o catálogo traga canais numericamente thresholdable, o console
    // mantém esses tipos fora (regra do plano; a API também os marca false).
    for (const tipo of ["Process", "BitLocker", "ADConsistency"] as const) {
      renderModal();
      fireEvent.change(selectTipo(), { target: { value: tipo } });
      expect(screen.queryByLabelText("Métrica monitorada"), tipo).toBeNull();
      expect(screen.getByText(/não tem métricas com limiar configurável/)).toBeTruthy();
      fireEvent.click(screen.getByRole("tab", { name: /Limiares & Coleta/ }));
      expect(screen.queryByLabelText("Atenção"), tipo).toBeNull();
      cleanup();
    }
  });

  it("Service (sem canal thresholdable) não mostra campos de limiar", () => {
    renderModal();
    fireEvent.change(selectTipo(), { target: { value: "Service" } });
    fireEvent.click(screen.getByRole("tab", { name: /Limiares & Coleta/ }));
    expect(screen.queryByLabelText("Atenção")).toBeNull();
    expect(screen.getByText(/não tem métrica com limiar configurável/)).toBeTruthy();
  });

  it("envia a métrica selecionada e a unidade coerente no payload", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    renderModal({ onSave });

    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Disco C:" } });
    fireEvent.change(selectMetrica(), { target: { value: "free_bytes" } });
    fireEvent.click(screen.getByRole("tab", { name: /Limiares & Coleta/ }));
    fireEvent.change(screen.getByLabelText("Atenção"), { target: { value: "5000000000" } });
    fireEvent.change(screen.getByLabelText("Crítico"), { target: { value: "2000000000" } });
    fireEvent.click(botaoSalvar());

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [payload] = onSave.mock.calls[0] as [SensorUpsertRequest];
    expect(payload.monitoredChannel).toBe("free_bytes");
    expect(payload.thresholdUnit).toBe("Bytes");
    expect(payload.comparison).toBe("LowerIsWorse");
    expect(payload.warningThreshold).toBe(5000000000);
    expect(payload.criticalThreshold).toBe(2000000000);
  });
});

describe("catálogo de canais — loading, erro e bloqueio do salvar", () => {
  it("enquanto carrega, mostra estado e bloqueia o salvar", () => {
    catalogHookMock.mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      refetch: refetchCatalog,
    });
    renderModal();

    expect(selectMetrica().disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toMatch(/Carregando métricas/);
    expect(botaoSalvar().disabled).toBe(true);
  });

  it("em erro, mostra alerta, permite tentar novamente e bloqueia o salvar", () => {
    catalogHookMock.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: refetchCatalog,
    });
    renderModal();

    expect(screen.getByRole("alert").textContent).toMatch(/Não foi possível carregar/);
    expect(botaoSalvar().disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(refetchCatalog).toHaveBeenCalledTimes(1);
  });

  it("em Script o catálogo não bloqueia o salvar", () => {
    catalogHookMock.mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      refetch: refetchCatalog,
    });
    renderModal();
    expect(botaoSalvar().disabled).toBe(true);

    fireEvent.change(selectTipo(), { target: { value: "Script" } });
    expect(botaoSalvar().disabled).toBe(false);
    expect(screen.queryByLabelText("Métrica monitorada")).toBeNull();
  });
});

describe("edição: hidratação do canal monitorado", () => {
  it("hidrata monitoredChannel persistido e o envia no save", async () => {
    definitionsHookMock.mockReturnValue({
      data: [
        definition({
          monitoredChannel: "free_bytes",
          thresholdUnit: "Bytes",
          warningThreshold: 5_000_000_000,
          criticalThreshold: 2_000_000_000,
          channels: [
            { key: "free_percent", label: "Livre (%)", unit: "Percent", display: "chart", isPrimary: false },
            { key: "free_bytes", label: "Livre (bytes)", unit: "Bytes", display: "chart", isPrimary: true },
          ],
        }),
      ],
      isLoading: false,
    });
    const onSave = vi.fn().mockResolvedValue(undefined);
    renderModal({ sensor: sensorItem({ primaryChannel: "free_bytes", thresholdUnit: "Bytes" }), onSave });

    await waitFor(() => expect(selectMetrica().value).toBe("free_bytes"));
    fireEvent.click(botaoSalvar());

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [payload, sensorId] = onSave.mock.calls[0] as [SensorUpsertRequest, string | undefined];
    expect(payload.monitoredChannel).toBe("free_bytes");
    expect(payload.thresholdUnit).toBe("Bytes");
    expect(payload.warningThreshold).toBe(5_000_000_000);
    expect(sensorId).toBe("s1");
  });

  it("hidrata override legado pelo isPrimary dos canais da definição (monitoredChannel null)", () => {
    definitionsHookMock.mockReturnValue({
      data: [
        definition({
          monitoredChannel: null,
          channels: [
            { key: "free_percent", label: "Livre (%)", unit: "Percent", display: "chart", isPrimary: false },
            { key: "used_percent", label: "Usado (%)", unit: "Percent", display: "chart", isPrimary: true },
          ],
        }),
      ],
      isLoading: false,
    });
    renderModal({ sensor: sensorItem() });

    expect(selectMetrica().value).toBe("used_percent");
  });

  it("sem definição carregada, usa monitoredChannel/primaryChannel efetivo do item", () => {
    definitionsHookMock.mockReturnValue({ data: [], isLoading: false });
    renderModal({
      sensor: sensorItem({
        primaryChannel: "used_percent",
        monitoredChannel: null,
        channels: [
          { key: "free_percent", label: "Livre (%)", unit: "Percent", display: "chart", isPrimary: false },
          { key: "used_percent", label: "Usado (%)", unit: "Percent", display: "chart", isPrimary: true },
        ],
      }),
    });

    expect(selectMetrica().value).toBe("used_percent");
  });

  it("edição intocada sem override não grava monitoredChannel (envia null)", async () => {
    definitionsHookMock.mockReturnValue({
      data: [definition({ monitoredChannel: null })],
      isLoading: false,
    });
    const onSave = vi.fn().mockResolvedValue(undefined);
    renderModal({ sensor: sensorItem(), onSave });

    expect(selectMetrica().value).toBe("free_percent");
    // O hint deixa claro que é o padrão do tipo até escolher outra métrica.
    expect(screen.getByText(/Sugestão padrão para os limiares até você escolher uma métrica/)).toBeTruthy();
    fireEvent.click(botaoSalvar());

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [payload, sensorId] = onSave.mock.calls[0] as [SensorUpsertRequest, string | undefined];
    expect(payload.monitoredChannel).toBeNull();
    expect(payload.thresholdUnit).toBe("Percent");
    expect(sensorId).toBe("s1");
  });

  it("edição intocada de override legado mantém o legado via null", async () => {
    definitionsHookMock.mockReturnValue({
      data: [
        definition({
          monitoredChannel: null,
          comparison: "HigherIsWorse",
          warningThreshold: 80,
          criticalThreshold: 90,
          channels: [
            { key: "free_percent", label: "Livre (%)", unit: "Percent", display: "chart", isPrimary: false },
            { key: "used_percent", label: "Usado (%)", unit: "Percent", display: "chart", isPrimary: true },
          ],
        }),
      ],
      isLoading: false,
    });
    const onSave = vi.fn().mockResolvedValue(undefined);
    renderModal({ sensor: sensorItem({ primaryChannel: "used_percent" }), onSave });

    expect(selectMetrica().value).toBe("used_percent");
    fireEvent.click(botaoSalvar());

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [payload] = onSave.mock.calls[0] as [SensorUpsertRequest, string | undefined];
    // Null mantém o override legado do ChannelsJson; não cria override novo.
    expect(payload.monitoredChannel).toBeNull();
    expect(payload.warningThreshold).toBe(80);
    expect(payload.comparison).toBe("HigherIsWorse");
  });

  it("escolher explicitamente outra métrica em edição grava o override", async () => {
    definitionsHookMock.mockReturnValue({
      data: [definition({ monitoredChannel: null })],
      isLoading: false,
    });
    const onSave = vi.fn().mockResolvedValue(undefined);
    renderModal({ sensor: sensorItem(), onSave });

    fireEvent.change(selectMetrica(), { target: { value: "used_percent" } });
    fireEvent.click(screen.getByRole("tab", { name: /Limiares & Coleta/ }));
    fireEvent.change(screen.getByLabelText("Atenção"), { target: { value: "80" } });
    fireEvent.change(screen.getByLabelText("Crítico"), { target: { value: "90" } });
    fireEvent.click(botaoSalvar());

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [payload] = onSave.mock.calls[0] as [SensorUpsertRequest, string | undefined];
    expect(payload.monitoredChannel).toBe("used_percent");
    expect(payload.comparison).toBe("HigherIsWorse");
    expect(payload.thresholdUnit).toBe("Percent");
  });

  it("criação com o primário nativo mantém monitoredChannel null (sem override à toa)", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    renderModal({ onSave });

    expect(selectMetrica().value).toBe("free_percent");
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Disco C:" } });
    fireEvent.click(screen.getByRole("tab", { name: /Limiares & Coleta/ }));
    fireEvent.change(screen.getByLabelText("Atenção"), { target: { value: "15" } });
    fireEvent.change(screen.getByLabelText("Crítico"), { target: { value: "10" } });
    fireEvent.click(botaoSalvar());

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [payload] = onSave.mock.calls[0] as [SensorUpsertRequest, string | undefined];
    expect(payload.monitoredChannel).toBeNull();
    expect(payload.thresholdUnit).toBe("Percent");
  });

  it("viúva legada: ADConsistency com limiares antigos limpa estado e envia limiares null", async () => {
    definitionsHookMock.mockReturnValue({
      data: [
        definition({
          sensorType: "ADConsistency",
          monitoredChannel: null,
          warningThreshold: 5,
          criticalThreshold: 10,
          thresholdUnit: "Count",
          comparison: "HigherIsWorse",
          channels: [
            {
              key: "replication_failures",
              label: "Falhas de replicação",
              unit: "Count",
              display: "chart",
              isPrimary: true,
            },
          ],
        }),
      ],
      isLoading: false,
    });
    const onSave = vi.fn().mockResolvedValue(undefined);
    renderModal({
      sensor: sensorItem({
        sensorType: "ADConsistency",
        primaryChannel: "replication_failures",
        thresholdUnit: "Count",
        warningThreshold: 5,
        criticalThreshold: 10,
      }),
      onSave,
    });

    // Tipo excluído do seletor: não há como editar limiares nem ser bloqueado.
    expect(screen.queryByLabelText("Métrica monitorada")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /Limiares & Coleta/ }));
    expect(screen.queryByLabelText("Atenção")).toBeNull();
    expect(screen.getByText(/não tem métrica com limiar configurável/)).toBeTruthy();
    fireEvent.click(botaoSalvar());

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [payload] = onSave.mock.calls[0] as [SensorUpsertRequest, string | undefined];
    expect(payload.sensorType).toBe("ADConsistency");
    expect(payload.warningThreshold).toBeNull();
    expect(payload.criticalThreshold).toBeNull();
    expect(payload.monitoredChannel).toBeNull();
  });

  it("legado com primário nativo booleano: o select é sugestão de limiar, não o valor principal", async () => {
    definitionsHookMock.mockReturnValue({
      data: [
        definition({
          name: "SMART do disco",
          sensorType: "SmartStatus",
          monitoredChannel: null,
          warningThreshold: null,
          criticalThreshold: null,
          thresholdUnit: "Count",
          comparison: "HigherIsWorse",
          channels: [
            { key: "smart_ok", label: "SMART saudável", unit: "Boolean", display: "chart", isPrimary: true },
            { key: "temperature_c", label: "Temperatura", unit: "Celsius", display: "chart", isPrimary: false },
          ],
        }),
      ],
      isLoading: false,
    });
    const onSave = vi.fn().mockResolvedValue(undefined);
    renderModal({
      sensor: sensorItem({
        sensorType: "SmartStatus",
        name: "SMART do disco",
        primaryChannel: "smart_ok",
      }),
      onSave,
    });

    // O primeiro thresholdable aparece como sugestão de limiar...
    expect(selectMetrica().value).toBe("temperature_c");
    const hint = screen.getByText(/Sugestão padrão para os limiares até você escolher uma métrica/);
    expect(hint.textContent).not.toMatch(/Define o valor principal/);
    expect(hint.textContent).toContain("canal efetivo do tipo");
    fireEvent.click(screen.getByRole("tab", { name: /Limiares & Coleta/ }));
    expect(screen.getByLabelText("Unidade dos limiares").textContent).toBe("Celsius (°C)");
    fireEvent.click(botaoSalvar());

    // ...mas edição intocada preserva o primário efetivo (não grava override).
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [payload] = onSave.mock.calls[0] as [SensorUpsertRequest, string | undefined];
    expect(payload.monitoredChannel).toBeNull();
  });
});
