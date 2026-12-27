import { useMemo, useState } from "react";
import type { ConfigurationValue } from "@/api";
import { Icon, Button, Input, Modal, Select, TextArea } from "@/components/ui";
import {
  AGENT_HOME_TAB_OPTIONS,
  APP_STORE_POLICY_OPTIONS,
} from "@/utils/configurationEditors";
import { ConfigDiffViewer } from "./ConfigDiffViewer";
import { InheritableFieldToggle } from "./InheritableFieldToggle";
import type { ConfigurationOrigin } from "@/api";

type FieldKind =
  | "boolean"
  | "number"
  | "string"
  | "json"
  | "policy"
  | "select";

interface ConfigurationFieldEditorProps {
  fieldLabel: string;
  fieldKey: string;
  showFieldKey?: boolean;
  fieldKind?: FieldKind;
  value: string;
  error?: string;
  inherited: boolean;
  effectiveValue: ConfigurationValue | null | undefined;
  origin: ConfigurationOrigin;
  onValueChange: (value: string) => void;
  onToggleInherit: (next: boolean) => void;
  onSavePatch: () => void;
  onResetProperty?: () => void;
  saving?: boolean;
  resetLoading?: boolean;
  disableInheritance?: boolean;
  locked?: boolean;
  lockOwner?: string | null;
  description?: string;
  unit?: string;
  hideSaveButton?: boolean;
  /** Campo write-only (segredo): renderiza input de senha e não exibe o valor salvo. */
  secret?: boolean;
  /** Indica que já existe um valor salvo para o segredo (placeholder). */
  secretConfigured?: boolean;
  /**
   * Opções para campos do tipo "select". Quando informadas (ex.: catálogo
   * publicado pelo servidor), têm precedência sobre o fallback local.
   */
  options?: { value: string; label: string }[];
  /**
   * "card" (padrão) embrulha o campo no mini-card próprio (título + descrição +
   * controle). "plain" renderiza só rótulo + controle, para agrupar vários campos
   * dentro de um mesmo painel sem repetir caixas.
   */
  variant?: "card" | "plain";
  /**
   * Escopo de edição do campo. Em "client" e "site", campos estritamente globais
   * de IA (provider, apiKey, baseUrl e configurações de embedding) são ocultados.
   */
  scope?: "server" | "client" | "site";
}

export function ConfigurationFieldEditor({
  fieldLabel,
  fieldKey,
  showFieldKey = true,
  fieldKind = "string",
  value,
  error,
  inherited,
  effectiveValue,
  origin,
  onValueChange,
  onToggleInherit,
  onSavePatch,
  onResetProperty,
  saving,
  resetLoading,
  disableInheritance,
  locked,
  lockOwner,
  description,
  unit,
  hideSaveButton,
  secret,
  secretConfigured,
  options,
  variant = "card",
  scope = "server",
}: ConfigurationFieldEditorProps) {
  const [showDiff, setShowDiff] = useState(false);
  const [showAiAdvanced, setShowAiAdvanced] = useState(false);
  const [showAiEmbedding, setShowAiEmbedding] = useState(false);
  const [showAiExecutiveSummary, setShowAiExecutiveSummary] = useState(false);
  const isReadOnly = !!locked;
  const inputDisabled = isReadOnly || (!!disableInheritance ? false : inherited);
  const isOverrideScope = scope === "client" || scope === "site";
  const isPlain = variant === "plain";
  // Na variante "plain" o rótulo do campo (com a unidade) vai acima do controle,
  // então o controle não repete o genérico "Valor local".
  const innerLabel = isPlain ? undefined : "Valor local";

  const numberRanges: Record<string, { min: number; max: number }> = {
    // Mesma faixa de ConfigurationService.CheckRange no backend (0..600).
    // 0 é o sentinela LEGÍTIMO de "SEM LIMITE" (McpToolRateLimitCatalog.
    // UnlimitedCallsPerMinute = 0) — por isso o input não pode ter min={1},
    // que travaria o valor no cliente. Negativos e >600 seguem recusados.
    McpToolCallsPerMinute: { min: 0, max: 600 },
    inventoryIntervalHours: { min: 1, max: 168 },
    remoteConsentTimeoutSeconds: { min: 10, max: 600 },
    agentHeartbeatIntervalSeconds: { min: 10, max: 3600 },
    agentOnlineGraceSeconds: { min: 60, max: 3600 },
  };

  const fieldRange = numberRanges[fieldKey];

  const structuredJsonField =
    fieldKind === "json" &&
    [
      "aiIntegrationSettingsJson",
      "lockedFieldsJson",
    ].includes(fieldKey);

  const aiParsedValue = useMemo(() => {
    if (!structuredJsonField) {
      return null;
    }

    if (fieldKey === "lockedFieldsJson") {
      const trimmed = value.trim();
      if (!trimmed) {
        return [] as unknown[];
      }

      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed;
        }
      } catch {
        return null;
      }

      return null;
    }

    const trimmed = value.trim();
    if (!trimmed) {
      return {} as Record<string, unknown>;
    }

    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      return {} as Record<string, unknown>;
    } catch {
      return null;
    }
  }, [fieldKey, fieldKind, value]);

  const jsonStringValue = (key: string): string => {
    if (
      !aiParsedValue ||
      Array.isArray(aiParsedValue) ||
      !(key in aiParsedValue)
    ) {
      return "";
    }

    const raw = aiParsedValue[key];
    if (typeof raw === "string") {
      return raw;
    }
    if (typeof raw === "number" || typeof raw === "boolean") {
      return String(raw);
    }
    return "";
  };

  const updateJsonObjectValue = (
    key: string,
    next: string,
    type: "string" | "number" | "boolean",
  ) => {
    const base =
      aiParsedValue && typeof aiParsedValue === "object" && !Array.isArray(aiParsedValue)
        ? { ...aiParsedValue }
        : {};

    if (type === "string") {
      if (!next.trim()) {
        delete base[key];
      } else {
        base[key] = next;
      }
    }

    if (type === "number") {
      if (!next.trim()) {
        delete base[key];
      } else {
        const numeric = Number(next);
        if (!Number.isNaN(numeric)) {
          base[key] = numeric;
        }
      }
    }

    if (type === "boolean") {
      if (!next) {
        delete base[key];
      } else {
        base[key] = next === "true";
      }
    }

    onValueChange(JSON.stringify(base, null, 2));
  };

  const jsonProcedurePromptValue = (procKey: string): string => {
    if (
      !aiParsedValue ||
      Array.isArray(aiParsedValue) ||
      !aiParsedValue.procedurePrompts ||
      typeof aiParsedValue.procedurePrompts !== "object" ||
      Array.isArray(aiParsedValue.procedurePrompts)
    ) {
      return "";
    }
    const raw = (aiParsedValue.procedurePrompts as Record<string, unknown>)[procKey];
    return typeof raw === "string" ? raw : "";
  };

  const updateNestedProcedurePrompt = (procKey: string, nextValue: string) => {
    const base =
      aiParsedValue && typeof aiParsedValue === "object" && !Array.isArray(aiParsedValue)
        ? { ...aiParsedValue }
        : {};

    const existingPrompts =
      base.procedurePrompts &&
      typeof base.procedurePrompts === "object" &&
      !Array.isArray(base.procedurePrompts)
        ? { ...(base.procedurePrompts as Record<string, unknown>) }
        : {};

    if (!nextValue.trim()) {
      delete existingPrompts[procKey];
    } else {
      existingPrompts[procKey] = nextValue;
    }

    if (Object.keys(existingPrompts).length === 0) {
      delete base.procedurePrompts;
    } else {
      base.procedurePrompts = existingPrompts;
    }

    onValueChange(JSON.stringify(base, null, 2));
  };

  const lockedFieldsValue = useMemo(() => {
    if (fieldKey !== "lockedFieldsJson" || !Array.isArray(aiParsedValue)) {
      return "";
    }

    return aiParsedValue
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .join("\n");
  }, [aiParsedValue, fieldKey]);

  const updateLockedFields = (next: string) => {
    const values = next
      .split(/\r?\n/)
      .map((item) => item.trim())
      .filter(Boolean);

    const uniqueValues = Array.from(new Set(values));
    onValueChange(JSON.stringify(uniqueValues, null, 2));
  };

  const renderInput = () => {
    if (fieldKind === "boolean") {
      return (
        <Select
          label={innerLabel}
          value={value}
          onChange={(event) => onValueChange(event.target.value)}
          disabled={inputDisabled}
          options={[
            { value: "true", label: "Ativado (true)" },
            { value: "false", label: "Desativado (false)" },
          ]}
        />
      );
    }

    if (fieldKind === "policy") {
      return (
        <Select
          label="Política"
          value={value}
          onChange={(event) => onValueChange(event.target.value)}
          disabled={inputDisabled}
          options={APP_STORE_POLICY_OPTIONS}
          error={error}
        />
      );
    }

    if (fieldKind === "select") {
      // Catálogo preferencial vem do servidor (metadata.agentHomeTabOptions);
      // sem ele, usa o fallback local.
      const baseOptions =
        options && options.length > 0 ? options : AGENT_HOME_TAB_OPTIONS;
      // Valor salvo fora do catálogo (ex.: opção removida em uma versão anterior):
      // mantém o item visível para o admin perceber e corrigir; a validação
      // definitiva do valor é do servidor.
      const isKnownValue = baseOptions.some(
        (option) => option.value === value,
      );
      const selectOptions =
        !value || isKnownValue
          ? baseOptions
          : [
              ...baseOptions,
              { value, label: `${value} (valor atual, não aceito)` },
            ];
      return (
        <Select
          label={innerLabel}
          value={value}
          onChange={(event) => onValueChange(event.target.value)}
          disabled={inputDisabled}
          options={selectOptions}
          error={error}
        />
      );
    }

    if (fieldKind === "number") {
      const unitSuffix = unit ? ` (${unit})` : "";
      return (
        <Input
          type="number"
          label={isPlain ? undefined : `Valor local${unitSuffix}`}
          value={value}
          onChange={(event) => onValueChange(event.target.value)}
          disabled={inputDisabled}
          min={fieldRange?.min}
          max={fieldRange?.max}
          step={1}
          error={error}
          placeholder={
            fieldRange
              ? `${fieldRange.min}..${fieldRange.max} ${unit || ""}`
              : "Digite um número"
          }
        />
      );
    }

    if (fieldKind === "json") {
      const isAiIntegrationField = fieldKey === "aiIntegrationSettingsJson";
      const isLockedFieldsField = fieldKey === "lockedFieldsJson";

      if (isLockedFieldsField && Array.isArray(aiParsedValue)) {
        return (
          <TextArea
            label="Campos bloqueados (um por linha)"
            value={lockedFieldsValue}
            onChange={(event) => updateLockedFields(event.target.value)}
            rows={6}
            disabled={inputDisabled}
            placeholder={
              inherited
                ? "Herdando do nível acima"
                : "SupportEnabled\nTokenExpirationDays\nAIIntegrationSettingsJson"
            }
          />
        );
      }

      if (isAiIntegrationField && aiParsedValue && !Array.isArray(aiParsedValue)) {
        return (
          <div className="space-y-3">
            {isOverrideScope && (
              <p className="rounded-md border border-border bg-surface-light px-3 py-2 text-xs text-muted-foreground">
                Provedor, API Key, Base URL e Modelo/Dimensões de Embedding são configurados apenas no nível Global (Servidor) para manter um único espaço vetorial.
              </p>
            )}

            {/* Campos principais */}
            <div className="grid gap-3 sm:grid-cols-2">
              {!isOverrideScope && (
                <Input
                  label="Provider"
                  value={jsonStringValue("provider")}
                  onChange={(event) =>
                    updateJsonObjectValue("provider", event.target.value, "string")
                  }
                  disabled={inputDisabled}
                  placeholder="openai, openrouter, anthropic..."
                />
              )}
              <Input
                label="Chat Model"
                value={jsonStringValue("chatModel")}
                onChange={(event) =>
                  updateJsonObjectValue("chatModel", event.target.value, "string")
                }
                disabled={inputDisabled}
                placeholder="google/gemma-3-4b-it:free"
              />
              <Select
                label="Enabled"
                value={jsonStringValue("enabled")}
                onChange={(event) =>
                  updateJsonObjectValue("enabled", event.target.value, "boolean")
                }
                disabled={inputDisabled}
                options={[
                  { value: "", label: "Padrão do backend" },
                  { value: "true", label: "Ativado" },
                  { value: "false", label: "Desativado" },
                ]}
              />
              <Select
                label="Chat AI Enabled"
                value={jsonStringValue("chatAIEnabled")}
                onChange={(event) =>
                  updateJsonObjectValue("chatAIEnabled", event.target.value, "boolean")
                }
                disabled={inputDisabled}
                options={[
                  { value: "", label: "Padrão do backend" },
                  { value: "true", label: "Ativado" },
                  { value: "false", label: "Desativado" },
                ]}
              />
              <Select
                label="Knowledge Base Enabled"
                value={jsonStringValue("knowledgeBaseEnabled")}
                onChange={(event) =>
                  updateJsonObjectValue("knowledgeBaseEnabled", event.target.value, "boolean")
                }
                disabled={inputDisabled}
                options={[
                  { value: "", label: "Padrão do backend" },
                  { value: "true", label: "Ativado" },
                  { value: "false", label: "Desativado" },
                ]}
              />
              {!isOverrideScope && (
                <Input
                  type="password"
                  label="API Key"
                  value={jsonStringValue("apiKey")}
                  onChange={(event) =>
                    updateJsonObjectValue("apiKey", event.target.value, "string")
                  }
                  disabled={inputDisabled}
                  placeholder="Preencha apenas para trocar a chave"
                />
              )}
            </div>

            {/* Configuração avancada de chat */}
            <div className="rounded-lg border border-border bg-surface-light p-2">
              <button
                type="button"
                onClick={() => setShowAiAdvanced((prev) => !prev)}
                className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground hover:bg-surface-light"
              >
                <span>Configuração avançada (Chat)</span>
                {showAiAdvanced ? (
                  <Icon name="expand_less" className="h-4 w-4" />
                ) : (
                  <Icon name="expand_more" className="h-4 w-4" />
                )}
              </button>

              {showAiAdvanced && (
                <div className="mt-2 grid gap-3 sm:grid-cols-2 p-2">
                  {!isOverrideScope && (
                    <Input
                      label="Base URL"
                      value={jsonStringValue("baseUrl")}
                      onChange={(event) =>
                        updateJsonObjectValue("baseUrl", event.target.value, "string")
                      }
                      disabled={inputDisabled}
                      placeholder="https://openrouter.ai/api/v1/"
                    />
                  )}
                  <Input
                    label="Temperature"
                    type="number"
                    step="0.1"
                    min="0"
                    max="2"
                    value={jsonStringValue("temperature")}
                    onChange={(event) =>
                      updateJsonObjectValue("temperature", event.target.value, "number")
                    }
                    disabled={inputDisabled}
                    placeholder="0.7"
                  />
                  <Input
                    label="Max Tokens Per Request"
                    type="number"
                    step="1"
                    // 0 = AUTOMÁTICO (capacidade real do modelo). Antes o mínimo
                    // era 1, o que impedia escolher o modo automático por aqui.
                    min="0"
                    max="450000"
                    value={jsonStringValue("maxTokensPerRequest")}
                    onChange={(event) =>
                      updateJsonObjectValue("maxTokensPerRequest", event.target.value, "number")
                    }
                    disabled={inputDisabled}
                    placeholder="0 = automático"
                  />
                </div>
              )}
            </div>

            {/* Configuração de embedding (apenas escopo Global/Servidor) */}
            {!isOverrideScope && (
              <div className="rounded-lg border border-border bg-surface-light p-2">
              <button
                type="button"
                onClick={() => setShowAiEmbedding((prev) => !prev)}
                className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground hover:bg-surface-light"
              >
                <span>Configuração de Embedding</span>
                {showAiEmbedding ? (
                  <Icon name="expand_less" className="h-4 w-4" />
                ) : (
                  <Icon name="expand_more" className="h-4 w-4" />
                )}
              </button>

              {showAiEmbedding && (
                <div className="mt-2 grid gap-3 sm:grid-cols-2 p-2">
                  <Input
                    label="Embedding Model"
                    value={jsonStringValue("embeddingModel")}
                    onChange={(event) =>
                      updateJsonObjectValue("embeddingModel", event.target.value, "string")
                    }
                    disabled={inputDisabled}
                    placeholder="openai/text-embedding-3-small"
                  />
                  <Input
                    label="Embedding Base URL"
                    value={jsonStringValue("embeddingBaseUrl")}
                    onChange={(event) =>
                      updateJsonObjectValue("embeddingBaseUrl", event.target.value, "string")
                    }
                    disabled={inputDisabled}
                    placeholder="https://api.openai.com/v1/"
                  />
                  <Input
                    label="Embedding Dimensions"
                    type="number"
                    step="1"
                    min="1"
                    value={jsonStringValue("embeddingDimensions")}
                    onChange={(event) =>
                      updateJsonObjectValue("embeddingDimensions", event.target.value, "number")
                    }
                    disabled={inputDisabled}
                    placeholder="1536"
                  />
                  <Input
                    type="password"
                    label="Embedding API Key"
                    value={jsonStringValue("embeddingApiKey")}
                    onChange={(event) =>
                      updateJsonObjectValue("embeddingApiKey", event.target.value, "string")
                    }
                    disabled={inputDisabled}
                    placeholder="Preencha apenas para trocar a chave"
                  />
                </div>
              )}
              </div>
            )}

            {/* Resumo Executivo Automático de Chamados (herdável) */}
            <div className="rounded-lg border border-border bg-surface-light p-2">
              <button
                type="button"
                onClick={() => setShowAiExecutiveSummary((prev) => !prev)}
                className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground hover:bg-surface-light"
              >
                <span>Resumo Executivo Automático de Chamados</span>
                {showAiExecutiveSummary ? (
                  <Icon name="expand_less" className="h-4 w-4" />
                ) : (
                  <Icon name="expand_more" className="h-4 w-4" />
                )}
              </button>

              {showAiExecutiveSummary && (
                <div className="mt-2 space-y-4 p-2">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Select
                      label="Resumo executivo automático"
                      value={jsonStringValue("executiveSummaryAutoEnabled")}
                      onChange={(event) =>
                        updateJsonObjectValue(
                          "executiveSummaryAutoEnabled",
                          event.target.value,
                          "boolean",
                        )
                      }
                      disabled={inputDisabled}
                      options={[
                        { value: "", label: "Herdar / Padrão" },
                        { value: "true", label: "Ativado" },
                        { value: "false", label: "Desativado" },
                      ]}
                    />
                    <Select
                      label="Incluir notas internas"
                      value={jsonStringValue("executiveSummaryIncludeInternalNotes")}
                      onChange={(event) =>
                        updateJsonObjectValue(
                          "executiveSummaryIncludeInternalNotes",
                          event.target.value,
                          "boolean",
                        )
                      }
                      disabled={inputDisabled}
                      options={[
                        { value: "", label: "Herdar / Padrão" },
                        { value: "true", label: "Ativado" },
                        { value: "false", label: "Desativado" },
                      ]}
                    />
                    <Select
                      label="Gerar resumo final de fechamento (RAG)"
                      value={jsonStringValue("executiveSummaryGenerateOnClose")}
                      onChange={(event) =>
                        updateJsonObjectValue(
                          "executiveSummaryGenerateOnClose",
                          event.target.value,
                          "boolean",
                        )
                      }
                      disabled={inputDisabled}
                      options={[
                        { value: "", label: "Herdar / Padrão" },
                        { value: "true", label: "Ativado" },
                        { value: "false", label: "Desativado" },
                      ]}
                    />
                    <Select
                      label="Desativar reasoning nos resumos automáticos"
                      value={jsonStringValue("executiveSummaryDisableReasoning")}
                      onChange={(event) =>
                        updateJsonObjectValue(
                          "executiveSummaryDisableReasoning",
                          event.target.value,
                          "boolean",
                        )
                      }
                      disabled={inputDisabled}
                      options={[
                        { value: "", label: "Herdar / Padrão" },
                        { value: "true", label: "Ativado" },
                        { value: "false", label: "Desativado" },
                      ]}
                    />
                    <Input
                      label="Janela de silêncio / debounce (min)"
                      type="number"
                      min="1"
                      max="120"
                      value={jsonStringValue("executiveSummaryQuietWindowMinutes")}
                      onChange={(event) =>
                        updateJsonObjectValue(
                          "executiveSummaryQuietWindowMinutes",
                          event.target.value,
                          "number",
                        )
                      }
                      disabled={inputDisabled}
                      placeholder="10"
                    />
                    <Input
                      label="Atraso máximo (min)"
                      type="number"
                      min="1"
                      max="240"
                      value={jsonStringValue("executiveSummaryMaxDelayMinutes")}
                      onChange={(event) =>
                        updateJsonObjectValue(
                          "executiveSummaryMaxDelayMinutes",
                          event.target.value,
                          "number",
                        )
                      }
                      disabled={inputDisabled}
                      placeholder="30"
                    />
                    <Input
                      label="Cooldown entre execuções (min)"
                      type="number"
                      min="5"
                      max="1440"
                      value={jsonStringValue("executiveSummaryCooldownMinutes")}
                      onChange={(event) =>
                        updateJsonObjectValue(
                          "executiveSummaryCooldownMinutes",
                          event.target.value,
                          "number",
                        )
                      }
                      disabled={inputDisabled}
                      placeholder="45"
                    />
                    <Input
                      label="Mínimo de comentários"
                      type="number"
                      min="0"
                      max="20"
                      value={jsonStringValue("executiveSummaryMinComments")}
                      onChange={(event) =>
                        updateJsonObjectValue(
                          "executiveSummaryMinComments",
                          event.target.value,
                          "number",
                        )
                      }
                      disabled={inputDisabled}
                      placeholder="2"
                    />
                    <Input
                      label="Mínimo de caracteres"
                      type="number"
                      min="0"
                      max="5000"
                      value={jsonStringValue("executiveSummaryMinChars")}
                      onChange={(event) =>
                        updateJsonObjectValue(
                          "executiveSummaryMinChars",
                          event.target.value,
                          "number",
                        )
                      }
                      disabled={inputDisabled}
                      placeholder="400"
                    />
                    <Input
                      label="Sub-cota diária de background (%)"
                      type="number"
                      min="5"
                      max="100"
                      value={jsonStringValue("executiveSummaryDailyBudgetPercent")}
                      onChange={(event) =>
                        updateJsonObjectValue(
                          "executiveSummaryDailyBudgetPercent",
                          event.target.value,
                          "number",
                        )
                      }
                      disabled={inputDisabled}
                      placeholder="20"
                    />
                    <div className="sm:col-span-2">
                      <Input
                        label="Modelo econômico dedicado (opcional)"
                        value={jsonStringValue("executiveSummaryModelOverride")}
                        onChange={(event) =>
                          updateJsonObjectValue(
                            "executiveSummaryModelOverride",
                            event.target.value,
                            "string",
                          )
                        }
                        disabled={inputDisabled}
                        placeholder="Herdar / usar modelo de chat padrão"
                      />
                    </div>
                  </div>

                  {/* Prompts customizados do resumo executivo */}
                  {(
                    [
                      {
                        key: "ticket_summary",
                        label: "Prompt: Resumo Executivo (ticket_summary)",
                        placeholder:
                          "Override do prompt de resumo contínuo. Deixe vazio para herdar do nível acima / padrão do sistema.",
                      },
                      {
                        key: "ticket_closure_summary",
                        label: "Prompt: Resumo de Fechamento RAG (ticket_closure_summary)",
                        placeholder:
                          "Override do prompt de resumo de fechamento (RAG). Deixe vazio para herdar do nível acima / padrão do sistema.",
                      },
                    ] as const
                  ).map((promptDef) => {
                    const promptVal = jsonProcedurePromptValue(promptDef.key);
                    return (
                      <div key={promptDef.key} className="space-y-1.5 border-t border-border pt-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="text-xs font-medium text-foreground">
                            {promptDef.label}
                          </label>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={inputDisabled || !promptVal.trim()}
                            onClick={() => updateNestedProcedurePrompt(promptDef.key, "")}
                          >
                            Restaurar padrão
                          </Button>
                        </div>
                        <TextArea
                          rows={4}
                          value={promptVal}
                          onChange={(event) =>
                            updateNestedProcedurePrompt(promptDef.key, event.target.value)
                          }
                          disabled={inputDisabled}
                          placeholder={promptDef.placeholder}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      }

      return (
        <>
          {structuredJsonField && (
            <p className="text-xs text-amber-700 dark:text-amber-300">
               Conteúdo legado inválido detectado. Ajuste o JSON para continuar usando os campos estruturados.
            </p>
          )}
          <TextArea
            label="Valor local (JSON)"
            value={value}
            onChange={(event) => onValueChange(event.target.value)}
            rows={6}
            disabled={inputDisabled}
            error={error}
            placeholder={
              inherited
                 ? "Herdando do nível acima"
                : fieldKey === "lockedFieldsJson"
                  ? '["SupportEnabled", "TokenExpirationDays"]'
                  : "{\n  \"key\": \"value\"\n}"
            }
          />
        </>
      );
    }

    if (secret) {
      return (
        <div className="space-y-1">
          <Input
            type="password"
            autoComplete="new-password"
            label={innerLabel}
            value={value}
            onChange={(event) => onValueChange(event.target.value)}
            disabled={inputDisabled}
            error={error}
            placeholder={
              secretConfigured
                ? "•••••••• (configurado) — informe para trocar"
                : "Informe o valor do segredo"
            }
          />
          {secretConfigured && !value && (
            <p className="text-xs text-muted">
              Já existe um segredo salvo. Deixe em branco para mantê-lo ou digite um novo valor para substituí-lo.
            </p>
          )}
        </div>
      );
    }

    return (
      <Input
        label={innerLabel}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        disabled={inputDisabled}
        error={error}
        placeholder={inherited ? "Herdando do nível acima" : "Digite o valor local"}
      />
    );
  };

  const saveActions = !hideSaveButton && (
    <>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => setShowDiff(true)}
        title="Comparar valor local com efetivo"
      >
        <Icon name="compare_arrows" className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Comparar</span>
      </Button>
      <Button size="sm" onClick={onSavePatch} loading={saving} disabled={isReadOnly}>
        Salvar
      </Button>
      {onResetProperty && (
        <Button
          size="sm"
          variant="ghost"
          onClick={onResetProperty}
          loading={resetLoading}
          disabled={isReadOnly}
        >
          Reset
        </Button>
      )}
    </>
  );

  const diffModal = (
    <Modal
      open={showDiff}
      onClose={() => setShowDiff(false)}
      title={`Comparar: ${fieldLabel}`}
      maxWidth="max-w-2xl"
    >
      <ConfigDiffViewer
        localValue={inherited ? null : value}
        effectiveValue={effectiveValue}
        origin={origin}
        fieldKey={fieldKey}
      />
    </Modal>
  );

  // Variante compacta: o rótulo do campo vira o label do controle (com a unidade)
  // e a descrição vira texto de apoio. Serve para agrupar vários campos dentro de
  // um único painel, em vez de um mini-card por campo.
  if (isPlain) {
    return (
      // h-full + mt-auto alinham os controles pela base quando os campos ficam
      // lado a lado e as descrições têm alturas diferentes.
      <div className="flex h-full flex-col gap-2">
        <div>
          <p className="text-sm font-medium text-foreground">
            {fieldLabel}
            {unit ? <span className="font-normal text-muted"> ({unit})</span> : null}
          </p>
          {description && (
            <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{description}</p>
          )}
        </div>

        {isReadOnly && (
          <p className="text-xs text-warning">
            Campo bloqueado{lockOwner ? ` por ${lockOwner}` : ""}.
          </p>
        )}

        <div className="mt-auto">{renderInput()}</div>

        {saveActions && <div className="flex flex-wrap justify-end gap-2">{saveActions}</div>}
        {diffModal}
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-lg border border-border bg-surface-light p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex-1">
          <p className="text-sm font-semibold text-foreground">{fieldLabel}</p>
          {showFieldKey && <p className="font-mono text-xs text-muted">{fieldKey}</p>}
          {description && (
            <p className="mt-1 text-xs text-muted-foreground">{description}</p>
          )}
        </div>

        {!disableInheritance && (
          <InheritableFieldToggle
            checked={inherited}
            onChange={onToggleInherit}
            disabled={saving || resetLoading || isReadOnly}
          />
        )}
      </div>

      {isReadOnly && (
        <p className="text-xs text-warning">
          Campo bloqueado{lockOwner ? ` por ${lockOwner}` : ""}.
        </p>
      )}

      <div className="grid gap-3">
        {fieldKind === "json" && fieldKey === "aiIntegrationSettingsJson" && (
          <p className="text-xs text-amber-700 dark:text-amber-300">
             ApiKey é write-only: o valor atual não é retornado pela API. Preencha apenas para trocar a chave.
          </p>
        )}
        {fieldKind === "json" && fieldKey === "lockedFieldsJson" && (
          <p className="text-xs text-muted">
            Informe um campo por linha para bloquear override em níveis inferiores.
          </p>
        )}
        {renderInput()}

        {fieldKind === "number" && fieldRange && !error && (
          <p className="text-xs text-muted">
            Faixa recomendada: {fieldRange.min}..{fieldRange.max}{unit ? ` ${unit}` : ""}
          </p>
        )}
      </div>

      <div className="flex flex-wrap justify-end gap-2">{saveActions}</div>

      {diffModal}
    </div>
  );
}