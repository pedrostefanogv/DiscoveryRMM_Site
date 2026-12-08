import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AGENT_HOME_TAB_OPTIONS } from "@/utils/configurationEditors";
import { ConfigurationFieldEditor } from "./ConfigurationFieldEditor";

const baseProps = {
  fieldLabel: "Política da Loja de Aplicativos",
  fieldKey: "appStorePolicy",
  fieldKind: "policy" as const,
  value: "1",
  inherited: false,
  effectiveValue: 1,
  origin: "Server" as const,
  onValueChange: vi.fn(),
  onToggleInherit: vi.fn(),
  onSavePatch: vi.fn(),
  disableInheritance: true,
};

describe("ConfigurationFieldEditor - Política da Loja de Aplicativos", () => {
  it("renderiza as três opções sem os caracteres corrompidos (??)", () => {
    render(<ConfigurationFieldEditor {...baseProps} />);

    const select = screen.getByRole("combobox") as HTMLSelectElement;
    expect(select.value).toBe("1");

    const labels = Array.from(select.options).map((option) => option.textContent ?? "");
    expect(labels).toEqual([
      "0 - Desativado (nenhum aplicativo autorizado)",
      "1 - Pré-aprovados (apenas aplicativos da lista)",
      "2 - Todos (qualquer aplicativo autorizado)",
    ]);
    expect(labels.some((label) => label.includes("?"))).toBe(false);
  });

  it("propaga a política escolhida como 0/1/2", () => {
    const onValueChange = vi.fn();
    render(
      <ConfigurationFieldEditor {...baseProps} onValueChange={onValueChange} />,
    );

    const select = screen.getByRole("combobox") as HTMLSelectElement;
    select.value = "2";
    select.dispatchEvent(new Event("change", { bubbles: true }));

    expect(onValueChange).toHaveBeenCalledWith("2");
  });

  it("mostra o comparativo com rótulos legíveis (não o código bruto)", () => {
    render(<ConfigurationFieldEditor {...baseProps} />);

    fireEvent.click(screen.getByText("Comparar"));

    expect(screen.getAllByText("Pré-aprovados").length).toBeGreaterThan(0);
  });
});

describe("ConfigurationFieldEditor - Página Inicial do Agent", () => {
  const selectProps = {
    ...baseProps,
    fieldLabel: "Página Inicial do Agent",
    fieldKey: "agentHomeTab",
    fieldKind: "select" as const,
    value: "status",
    effectiveValue: "status",
  };

  it("renderiza as opções de aba usando os ids exatos da API", () => {
    render(<ConfigurationFieldEditor {...selectProps} />);

    const select = screen.getByRole("combobox") as HTMLSelectElement;
    expect(select.value).toBe("status");
    expect(Array.from(select.options).map((option) => option.value)).toEqual(
      AGENT_HOME_TAB_OPTIONS.map((option) => option.value),
    );
  });

  it("propaga o id escolhido pelo usuário", () => {
    const onValueChange = vi.fn();
    render(
      <ConfigurationFieldEditor {...selectProps} onValueChange={onValueChange} />,
    );

    const select = screen.getByRole("combobox") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "support" } });

    expect(onValueChange).toHaveBeenCalledWith("support");
  });

  it("mantém visível um valor salvo fora do catálogo para o admin corrigir", () => {
    render(<ConfigurationFieldEditor {...selectProps} value="logs" />);

    const select = screen.getByRole("combobox") as HTMLSelectElement;
    expect(select.value).toBe("logs");
    expect(Array.from(select.options).map((option) => option.value)).toEqual([
      ...AGENT_HOME_TAB_OPTIONS.map((option) => option.value),
      "logs",
    ]);
  });

  it("prioriza as opções publicadas pelo servidor", () => {
    render(
      <ConfigurationFieldEditor
        {...selectProps}
        value="chat"
        options={[
          { value: "chat", label: "Chat IA" },
          { value: "futureTab", label: "futureTab" },
        ]}
      />,
    );

    const select = screen.getByRole("combobox") as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => option.value)).toEqual([
      "chat",
      "futureTab",
    ]);
  });
});

describe("ConfigurationFieldEditor — escopo de integração com IA", () => {
  const aiProps = {
    fieldLabel: "Integração com IA",
    fieldKey: "aiIntegrationSettingsJson",
    fieldKind: "json" as const,
    value: JSON.stringify({
      provider: "openai",
      chatModel: "gpt-4o-mini",
      embeddingModel: "text-embedding-3-small",
      embeddingDimensions: 1536,
      temperature: 0.7,
    }),
    inherited: false,
    effectiveValue: null,
    origin: "Server" as const,
    onValueChange: vi.fn(),
    onToggleInherit: vi.fn(),
    onSavePatch: vi.fn(),
  };

  it("oculta campos globais de provider/apiKey/baseUrl e embedding no escopo client", () => {
    render(<ConfigurationFieldEditor {...aiProps} scope="client" />);

    expect(
      screen.getByText(/Provedor, API Key, Base URL e Modelo\/Dimensões de Embedding são configurados apenas no nível Global/i),
    ).toBeTruthy();

    expect(screen.getByLabelText("Chat Model")).toBeTruthy();
    expect(screen.queryByLabelText("Provider")).toBeNull();
    expect(screen.queryByLabelText("API Key")).toBeNull();
    expect(screen.queryByText("Configuração de Embedding")).toBeNull();

    fireEvent.click(screen.getByText("Configuração avançada (Chat)"));
    expect(screen.getByLabelText("Temperature")).toBeTruthy();
    expect(screen.getByLabelText("Max Tokens Per Request")).toBeTruthy();
    expect(screen.queryByLabelText("Base URL")).toBeNull();
  });

  it("oculta campos globais no escopo site", () => {
    render(<ConfigurationFieldEditor {...aiProps} scope="site" />);

    expect(screen.getByLabelText("Chat Model")).toBeTruthy();
    expect(screen.queryByLabelText("Provider")).toBeNull();
    expect(screen.queryByLabelText("API Key")).toBeNull();
    expect(screen.queryByText("Configuração de Embedding")).toBeNull();
  });

  it("exibe todos os campos no escopo server (padrão)", () => {
    render(<ConfigurationFieldEditor {...aiProps} />);

    expect(screen.getByLabelText("Provider")).toBeTruthy();
    expect(screen.getByLabelText("API Key")).toBeTruthy();
    expect(screen.getByText("Configuração de Embedding")).toBeTruthy();

    fireEvent.click(screen.getByText("Configuração de Embedding"));
    expect(screen.getByLabelText("Embedding Model")).toBeTruthy();
    expect(screen.getByLabelText("Embedding Dimensions")).toBeTruthy();
    expect(screen.getByLabelText("Embedding Base URL")).toBeTruthy();
    expect(screen.getByLabelText("Embedding API Key")).toBeTruthy();
  });
});
