import { useMemo, useState } from "react";
import {
  assistExplorerAi,
  isAiBudgetOrRateLimitError,
  type AiExplorerProposal,
  type ExplorerQueryDefinition,
  type ExplorerWidgetSpec,
  type ReportExplorerAiStatusResponse,
} from "@/api/reportExplorers";
import { Badge, Button, Icon, Tooltip } from "@/components/ui";

export type AiPersonaKey = "qbr" | "cfo" | "support" | "sysadmin";

interface PersonaChip {
  key: AiPersonaKey;
  label: string;
  prompt: string;
}

const PERSONA_CHIPS: PersonaChip[] = [
  {
    key: "qbr",
    label: "QBR Patches",
    prompt: "Agentes com patches pendentes agrupados por cliente com gráfico de barras e KPI total",
  },
  {
    key: "cfo",
    label: "CFO Horas",
    prompt: "Horas faturáveis vs não faturáveis por cliente nos últimos 30 dias com KPI de total de horas",
  },
  {
    key: "support",
    label: "Suporte SLA",
    prompt: "Chamados por faixa de aging e prioridade com KPI de total e CSAT médio",
  },
  {
    key: "sysadmin",
    label: "Sysadmin",
    prompt: "Rollups de sensores dos últimos 30 dias com tendência diária e KPI de valor médio",
  },
];

export interface ReportAiAssistantPanelProps {
  aiStatus: ReportExplorerAiStatusResponse;
  currentQueryDefinition: ExplorerQueryDefinition;
  currentWidgets: ExplorerWidgetSpec[];
  onApplyProposal: (proposal: AiExplorerProposal, mode: "replace" | "append") => void;
  /** Rótulo do botão primário de aplicação (default: "Aplicar no Canvas"). */
  applyLabel?: string;
  /** Permite exibir o botão secundário "Adicionar ao canvas" quando compatível (default: true). */
  allowAppend?: boolean;
}

function areSourcesCompatible(
  current: ExplorerQueryDefinition,
  proposed: ExplorerQueryDefinition,
): boolean {
  if (current.dataSources.length === 0 || proposed.dataSources.length === 0) return false;
  const currentSet = new Set(
    current.dataSources.map((s) => String(s.datasetType).toLowerCase()),
  );
  return proposed.dataSources.every((s) =>
    currentSet.has(String(s.datasetType).toLowerCase()),
  );
}

export function ReportAiAssistantPanel({
  aiStatus,
  currentQueryDefinition,
  currentWidgets,
  onApplyProposal,
  applyLabel = "Aplicar no Canvas",
  allowAppend = true,
}: ReportAiAssistantPanelProps) {
  const [prompt, setPrompt] = useState("");
  const [personaHint, setPersonaHint] = useState<AiPersonaKey | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isBudgetError, setIsBudgetError] = useState(false);
  const [proposal, setProposal] = useState<AiExplorerProposal | null>(null);
  const [resolvedSelections, setResolvedSelections] = useState<Record<string, string>>({});
  const [lastMeta, setLastMeta] = useState<{ model?: string | null; tokensUsed?: number; latencyMs?: number } | null>(null);

  // Nunca renderiza se a IA estiver desabilitada.
  if (!aiStatus.enabled) {
    return null;
  }

  const hasExistingCanvas =
    currentWidgets.length > 0 && currentQueryDefinition.dataSources.length > 0;

  const canAppend = useMemo(() => {
    if (!allowAppend || !proposal || !hasExistingCanvas) return false;
    return areSourcesCompatible(currentQueryDefinition, proposal.queryDefinition);
  }, [allowAppend, proposal, hasExistingCanvas, currentQueryDefinition]);

  const handleSubmit = async (overridePrompt?: string, overridePersona?: AiPersonaKey) => {
    const text = (overridePrompt ?? prompt).trim();
    if (!text || loading) return;

    setLoading(true);
    setErrorMessage(null);
    setIsBudgetError(false);

    try {
      const response = await assistExplorerAi({
        prompt: text,
        currentQueryDefinition,
        currentWidgets,
        activeDatasets: currentQueryDefinition.dataSources.map((ds) => String(ds.datasetType)),
        personaHint: overridePersona ?? personaHint,
      });

      setProposal(response.proposal);
      setResolvedSelections({});
      setLastMeta({
        model: response.model,
        tokensUsed: response.tokensUsed,
        latencyMs: response.latencyMs,
      });
    } catch (error) {
      const budget = isAiBudgetOrRateLimitError(error);
      setIsBudgetError(budget);
      setErrorMessage(
        budget
          ? "Limite de uso ou orçamento de IA temporariamente excedido. Você pode continuar montando a consulta manualmente."
          : error instanceof Error
            ? error.message
            : "Não foi possível gerar uma proposta no momento.",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleApply = (mode: "replace" | "append") => {
    if (!proposal) return;

    // Aplica seleções de filtros ambíguos feitas inline pelo operador.
    const extraFilters = (proposal.unresolvedFilters ?? [])
      .map((uf) => {
        const chosenId = resolvedSelections[uf.intentKey];
        if (!chosenId) return null;
        return {
          field: uf.field,
          operator: "eq" as const,
          value: chosenId,
        };
      })
      .filter((f): f is NonNullable<typeof f> => f !== null);

    const resolvedProposal: AiExplorerProposal = {
      ...proposal,
      queryDefinition: {
        ...proposal.queryDefinition,
        filters: [...(proposal.queryDefinition.filters ?? []), ...extraFilters],
      },
      unresolvedFilters: (proposal.unresolvedFilters ?? []).filter(
        (uf) => !resolvedSelections[uf.intentKey],
      ),
    };

    onApplyProposal(resolvedProposal, mode);
    setProposal(null);
    setResolvedSelections({});
  };

  const unresolvedCount = (proposal?.unresolvedFilters ?? []).filter(
    (uf) => !resolvedSelections[uf.intentKey],
  ).length;

  return (
    <div className="flex h-full flex-col gap-3" data-testid="report-ai-assistant-panel">
      {/* Badge fixo de privacidade Metadata-Only */}
      <div className="flex items-start gap-2 rounded-xl border border-primary/25 bg-primary/5 p-3 text-xs text-foreground">
        <Icon name="shield" className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <div className="min-w-0 flex-1 leading-relaxed">
          <span className="font-semibold text-primary">Privacidade Metadata-Only: </span>
          <span>
            A IA vê apenas a estrutura dos datasets e do seu layout — nenhum dado real dos clientes é enviado.
          </span>
        </div>
        <Tooltip content="Enviamos apenas seu pedido, nomes de datasets/campos (campo:tipo) e a estrutura atual dos widgets. Nenhuma linha de banco, nome real ou credencial é enviada ao modelo.">
          <button
            type="button"
            aria-label="O que é enviado?"
            className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/10"
          >
            <Icon name="info" className="h-3.5 w-3.5" />
            <span>O que é enviado?</span>
          </button>
        </Tooltip>
      </div>

      {/* Aviso proativo quando backend já sinaliza limite excedido */}
      {aiStatus.budgetExceeded && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-foreground"
        >
          <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <div>
            <p className="font-semibold text-warning">Orçamento de IA temporariamente atingido</p>
            <p className="mt-0.5 text-muted">
              A montagem manual, os filtros e as receitas BI continuam funcionando normalmente.
            </p>
          </div>
        </div>
      )}

      {/* Chips rápidos por persona */}
      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
          Sugestões rápidas
        </p>
        <div className="flex flex-wrap gap-1.5">
          {PERSONA_CHIPS.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => {
                setPersonaHint(chip.key);
                setPrompt(chip.prompt);
              }}
              className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                personaHint === chip.key
                  ? "border-primary/60 bg-primary/15 text-primary"
                  : "border-border bg-surface-light text-foreground hover:border-primary/40 hover:bg-primary/5"
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* Prompt input */}
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void handleSubmit();
        }}
      >
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Ex.: Agentes com patches pendentes agrupados por cliente com gráfico de barras e KPI total"
          rows={3}
          maxLength={2000}
          aria-label="Descreva a consulta desejada"
          className="w-full resize-none rounded-xl border border-border bg-surface-light px-3 py-2.5 text-sm text-foreground placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-muted">{prompt.length}/2000</span>
          <Button
            type="submit"
            disabled={!prompt.trim() || loading}
            className="gap-1.5"
            size="sm"
          >
            <Icon name={loading ? "progress_activity" : "auto_awesome"} className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            {loading ? "Gerando..." : "Gerar proposta"}
          </Button>
        </div>
      </form>

      {/* Erro / ai_budget_exceeded / 429 */}
      {errorMessage && (
        <div
          role="alert"
          data-testid="ai-assistant-error"
          className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
            isBudgetError
              ? "border-warning/40 bg-warning/10 text-foreground"
              : "border-error/40 bg-error/10 text-foreground"
          }`}
        >
          <Icon
            name={isBudgetError ? "warning" : "error"}
            className={`mt-0.5 h-4 w-4 shrink-0 ${isBudgetError ? "text-warning" : "text-error"}`}
          />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">
              {isBudgetError ? "Limite de IA atingido" : "Falha ao consultar o Assistente de IA"}
            </p>
            <p className="mt-0.5 text-muted">{errorMessage}</p>
          </div>
        </div>
      )}

      {/* Proposal Card (Preview & Apply) */}
      {proposal && (
        <div
          data-testid="ai-proposal-card"
          className="flex flex-col gap-3 rounded-xl border border-primary/40 bg-surface-light p-3.5 shadow-sm"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Icon name="auto_awesome" className="h-4 w-4 text-primary" />
              <h4 className="text-sm font-semibold text-foreground">
                {proposal.title || "Proposta de Dashboard"}
              </h4>
            </div>
            <button
              type="button"
              onClick={() => setProposal(null)}
              aria-label="Descartar proposta"
              className="rounded-md p-1 text-muted hover:bg-surface hover:text-foreground"
            >
              <Icon name="close" className="h-4 w-4" />
            </button>
          </div>

          <p className="text-xs leading-relaxed text-foreground/90">{proposal.explanation}</p>

          {/* Fontes / Joins */}
          <div className="flex flex-wrap gap-1.5">
            {proposal.queryDefinition.dataSources.map((ds) => (
              <Badge key={ds.alias} color="primary">
                <Icon name="database" className="mr-1 h-3 w-3" />
                {String(ds.datasetType)}
                {ds.joinToAlias ? ` → ${ds.joinToAlias}` : ""}
              </Badge>
            ))}
            {proposal.groupBySummary && (
              <Badge color="slate">{proposal.groupBySummary}</Badge>
            )}
          </div>

          {/* Filtros aplicados */}
          {proposal.appliedFilterLabels && proposal.appliedFilterLabels.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {proposal.appliedFilterLabels.map((lbl, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] text-muted"
                >
                  {lbl}
                </span>
              ))}
            </div>
          )}

          {/* Unresolved Filters inline selector */}
          {proposal.unresolvedFilters && proposal.unresolvedFilters.length > 0 && (
            <div className="space-y-2 rounded-lg border border-warning/30 bg-warning/5 p-2.5">
              <p className="text-[11px] font-semibold text-warning">
                Confirme os filtros ambíguos ({unresolvedCount} pendente{unresolvedCount === 1 ? "" : "s"})
              </p>
              {proposal.unresolvedFilters.map((uf) => (
                <div key={uf.intentKey} className="space-y-1">
                  <label
                    htmlFor={`uf-${uf.intentKey}`}
                    className="block text-[11px] font-medium text-foreground"
                  >
                    {uf.entityType}: &ldquo;{uf.rawTerm}&rdquo;
                  </label>
                  <select
                    id={`uf-${uf.intentKey}`}
                    value={resolvedSelections[uf.intentKey] ?? ""}
                    onChange={(e) =>
                      setResolvedSelections((prev) => ({
                        ...prev,
                        [uf.intentKey]: e.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                  >
                    <option value="">Ignorar filtro ou selecione...</option>
                    {uf.candidates.map((cand) => (
                      <option key={cand.id} value={cand.id}>
                        {cand.label}
                        {cand.subtitle ? ` (${cand.subtitle})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}

          {/* Resumo dos widgets */}
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              Widgets ({proposal.widgets.length})
            </p>
            <ul className="space-y-1">
              {proposal.widgets.map((w) => (
                <li
                  key={w.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-surface px-2.5 py-1.5 text-xs"
                >
                  <span className="truncate font-medium text-foreground">{w.title}</span>
                  <span className="shrink-0 text-[10px] uppercase text-muted">{w.type}</span>
                </li>
              ))}
            </ul>
          </div>

          {proposal.warnings && proposal.warnings.length > 0 && (
            <div className="space-y-1 rounded-lg bg-warning/10 p-2 text-[11px] text-warning">
              {proposal.warnings.map((w, idx) => (
                <p key={idx}>• {w}</p>
              ))}
            </div>
          )}

          {/* Ações */}
          <div className="flex flex-col gap-2 pt-1">
            <Button
              type="button"
              onClick={() => handleApply("replace")}
              className="w-full justify-center gap-1.5"
              size="sm"
            >
              <Icon name="check_circle" className="h-4 w-4" />
              {applyLabel}
            </Button>
            {canAppend && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => handleApply("append")}
                className="w-full justify-center gap-1.5"
                size="sm"
              >
                <Icon name="add" className="h-4 w-4" />
                Adicionar ao canvas
              </Button>
            )}
          </div>

          {lastMeta && (lastMeta.model || lastMeta.tokensUsed || lastMeta.latencyMs) && (
            <p className="text-right text-[10px] text-muted">
              {[
                lastMeta.model,
                lastMeta.tokensUsed ? `${lastMeta.tokensUsed} tok` : null,
                lastMeta.latencyMs ? `${lastMeta.latencyMs}ms` : null,
              ]
                .filter(Boolean)
                .join(" • ")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
