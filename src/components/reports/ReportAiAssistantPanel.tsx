import { useEffect, useMemo, useState } from "react";
import {
  assistExplorerAi,
  isAiBudgetOrRateLimitError,
  type AiConversationHistoryTurn,
  type AiExplorerProposal,
  type ExplorerQueryDefinition,
  type ExplorerWidgetSpec,
  type ReportExplorerAiStatusResponse,
} from "@/api/reportExplorers";
import { Badge, Button, Icon, Tooltip } from "@/components/ui";
import {
  clearTimelineFromSession,
  computeLayoutDiff,
  loadTimelineFromSession,
  MAX_TIMELINE_VERSIONS,
  saveTimelineToSession,
  type AiTimelineSnapshot,
  type AiTimelineVersion,
} from "./aiTimeline";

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

const REFINEMENT_CHIPS: Array<{ label: string; prompt: string }> = [
  { label: "Agrupar por site", prompt: "Mantenha as fontes atuais e agrupe o gráfico por site." },
  { label: "Gráfico de linha", prompt: "Troque o gráfico principal para gráfico de linha mantendo o resto." },
  { label: "+ KPI de total", prompt: "Adicione um KPI com o total geral sem remover os widgets atuais." },
  { label: "Últimos 30d", prompt: "Ajuste a janela de datas para os últimos 30 dias." },
  { label: "+ Tabela detalhada", prompt: "Adicione uma tabela detalhada (até 100 linhas) abaixo dos gráficos." },
];

export interface ReportAiAssistantPanelProps {
  aiStatus: ReportExplorerAiStatusResponse;
  currentQueryDefinition: ExplorerQueryDefinition;
  currentWidgets: ExplorerWidgetSpec[];
  onApplyProposal: (proposal: AiExplorerProposal, mode: "replace" | "append") => void;
  /** Chave de sessão opcional para persistir a linha do tempo no sessionStorage. */
  sessionKey?: string;
  /** Restaura diretamente um snapshot anterior da linha do tempo (sem chamar a IA). */
  onRestoreSnapshot?: (snapshot: AiTimelineSnapshot, versionNumber: number) => void;
  /** CTA opcional para salvar o modelo quando a consulta estiver pronta. */
  onSaveRequest?: () => void;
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

function cloneSnapshot(
  queryDefinition: ExplorerQueryDefinition,
  widgets: ExplorerWidgetSpec[],
): AiTimelineSnapshot {
  return {
    queryDefinition: JSON.parse(JSON.stringify(queryDefinition)) as ExplorerQueryDefinition,
    widgets: JSON.parse(JSON.stringify(widgets)) as ExplorerWidgetSpec[],
  };
}

export function ReportAiAssistantPanel({
  aiStatus,
  currentQueryDefinition,
  currentWidgets,
  onApplyProposal,
  sessionKey,
  onRestoreSnapshot,
  onSaveRequest,
  applyLabel = "Aplicar no Canvas",
  allowAppend = true,
}: ReportAiAssistantPanelProps) {
  const [prompt, setPrompt] = useState("");
  const [personaHint, setPersonaHint] = useState<AiPersonaKey | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isBudgetError, setIsBudgetError] = useState(false);
  const [autoApply, setAutoApply] = useState(false);
  const [versions, setVersions] = useState<AiTimelineVersion[]>(() =>
    loadTimelineFromSession(sessionKey),
  );
  const [activeVersionId, setActiveVersionId] = useState<string | null>(() => {
    const loaded = loadTimelineFromSession(sessionKey);
    const applied = [...loaded].reverse().find((v) => v.status === "applied");
    return applied?.id ?? null;
  });
  const [resolvedSelections, setResolvedSelections] = useState<Record<string, Record<string, string>>>({});

  // Sincroniza timeline quando sessionKey muda (ex.: trocou de modelo salvo)
  useEffect(() => {
    const loaded = loadTimelineFromSession(sessionKey);
    setVersions(loaded);
    const applied = [...loaded].reverse().find((v) => v.status === "applied");
    setActiveVersionId(applied?.id ?? null);
  }, [sessionKey]);

  // Persiste timeline no sessionStorage (zero migration de banco)
  useEffect(() => {
    saveTimelineToSession(sessionKey, versions);
  }, [sessionKey, versions]);

  // Nunca renderiza se a IA estiver desabilitada.
  if (!aiStatus.enabled) {
    return null;
  }

  const hasExistingCanvas =
    currentWidgets.length > 0 && currentQueryDefinition.dataSources.length > 0;

  const pendingVersion = useMemo(
    () => [...versions].reverse().find((v) => v.status === "pending") ?? null,
    [versions],
  );

  const applyVersion = (version: AiTimelineVersion, mode: "replace" | "append") => {
    const selections = resolvedSelections[version.id] ?? {};
    const extraFilters = (version.proposal.unresolvedFilters ?? [])
      .map((uf) => {
        const chosenId = selections[uf.intentKey];
        if (!chosenId) return null;
        return {
          field: uf.field,
          operator: "eq" as const,
          value: chosenId,
        };
      })
      .filter((f): f is NonNullable<typeof f> => f !== null);

    const resolvedProposal: AiExplorerProposal = {
      ...version.proposal,
      queryDefinition: {
        ...version.proposal.queryDefinition,
        filters: [...(version.proposal.queryDefinition.filters ?? []), ...extraFilters],
      },
      unresolvedFilters: (version.proposal.unresolvedFilters ?? []).filter(
        (uf) => !selections[uf.intentKey],
      ),
    };

    onApplyProposal(resolvedProposal, mode);

    setVersions((prev) =>
      prev.map((v) =>
        v.id === version.id
          ? {
              ...v,
              status: "applied",
              proposal: resolvedProposal,
              snapshotAfter: cloneSnapshot(resolvedProposal.queryDefinition, resolvedProposal.widgets),
            }
          : v,
      ),
    );
    setActiveVersionId(version.id);
    setResolvedSelections((prev) => {
      const next = { ...prev };
      delete next[version.id];
      return next;
    });
  };

  const handleRestoreVersion = (version: AiTimelineVersion) => {
    if (onRestoreSnapshot) {
      onRestoreSnapshot(version.snapshotAfter, version.versionNumber);
    } else {
      onApplyProposal(version.proposal, "replace");
    }
    setActiveVersionId(version.id);
  };

  const handleNewConversation = () => {
    setVersions([]);
    setActiveVersionId(null);
    setResolvedSelections({});
    setErrorMessage(null);
    setIsBudgetError(false);
    setPrompt("");
    clearTimelineFromSession(sessionKey);
  };

  const handleSubmit = async (overridePrompt?: string, overridePersona?: AiPersonaKey) => {
    const text = (overridePrompt ?? prompt).trim();
    if (!text || loading) return;

    setLoading(true);
    setErrorMessage(null);
    setIsBudgetError(false);

    const snapshotBefore = cloneSnapshot(currentQueryDefinition, currentWidgets);

    // Histórico compacto (últimos 6 turnos, estritamente Metadata-Only)
    const conversationHistory: AiConversationHistoryTurn[] = versions
      .slice(-3)
      .flatMap((v): AiConversationHistoryTurn[] => [
        { role: "user", summary: v.prompt.slice(0, 350), timestamp: v.createdAt },
        {
          role: "assistant",
          summary: `${v.explanation} (${v.changes.join("; ")})`.slice(0, 350),
          timestamp: v.createdAt,
        },
      ])
      .slice(-6);

    try {
      const response = await assistExplorerAi({
        prompt: text,
        currentQueryDefinition,
        currentWidgets,
        activeDatasets: currentQueryDefinition.dataSources.map((ds) => String(ds.datasetType)),
        conversationHistory: conversationHistory.length > 0 ? conversationHistory : undefined,
        mode: hasExistingCanvas ? "auto" : "replace",
        personaHint: overridePersona ?? personaHint,
      });

      const proposal = response.proposal;
      const diffChanges =
        proposal.changeSummary && proposal.changeSummary.length > 0
          ? proposal.changeSummary
          : computeLayoutDiff(
              snapshotBefore.queryDefinition,
              snapshotBefore.widgets,
              proposal.queryDefinition,
              proposal.widgets,
            );

      const nextNumber =
        versions.length > 0 ? versions[versions.length - 1].versionNumber + 1 : 1;

      const hasUnresolved = (proposal.unresolvedFilters?.length ?? 0) > 0;
      const shouldAutoApply = autoApply && !hasUnresolved;

      const newVersion: AiTimelineVersion = {
        id: `ai-v${nextNumber}-${Date.now()}`,
        versionNumber: nextNumber,
        prompt: text,
        explanation: proposal.explanation,
        changes: diffChanges,
        proposal,
        snapshotBefore,
        snapshotAfter: cloneSnapshot(proposal.queryDefinition, proposal.widgets),
        status: shouldAutoApply ? "applied" : "pending",
        createdAt: new Date().toISOString(),
        meta: {
          model: response.model,
          tokensUsed: response.tokensUsed,
          latencyMs: response.latencyMs,
        },
      };

      setVersions((prev) => [...prev.slice(-(MAX_TIMELINE_VERSIONS - 1)), newVersion]);
      setPrompt("");

      if (shouldAutoApply) {
        onApplyProposal(proposal, "replace");
        setActiveVersionId(newVersion.id);
      }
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

  return (
    <div className="flex h-full flex-col gap-2.5" data-testid="report-ai-assistant-panel">
      {/* Badge fixo de privacidade Metadata-Only */}
      <div className="flex items-start gap-2 rounded-xl border border-primary/25 bg-primary/5 p-2.5 text-[11px] text-foreground">
        <Icon name="shield" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1 leading-relaxed">
          <span className="font-semibold text-primary">Metadata-Only: </span>
          <span>Nenhum dado real de clientes é enviado à IA.</span>
        </div>
        <Tooltip content="Enviamos apenas seu pedido, schemas (campo:tipo), layout estrutural atual e resumo dos últimos turnos. Nenhuma linha de banco, nome real ou credencial é enviada ao modelo.">
          <button
            type="button"
            aria-label="O que é enviado?"
            className="inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/10"
          >
            <Icon name="info" className="h-3 w-3" />
            <span>Detalhes</span>
          </button>
        </Tooltip>
      </div>

      {/* Aviso proativo de orçamento */}
      {aiStatus.budgetExceeded && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 p-2.5 text-xs text-foreground"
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

      {/* Barra compacta da Linha do Tempo (v1 -> v2 -> v3) */}
      {versions.length > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface-light px-2.5 py-1.5">
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto" aria-label="Linha do tempo de versões">
            <Icon name="history" className="h-3.5 w-3.5 shrink-0 text-muted" />
            {versions.map((v) => {
              const isActive = v.id === activeVersionId;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => handleRestoreVersion(v)}
                  title={`Restaurar v${v.versionNumber}: ${v.prompt}`}
                  className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                    isActive
                      ? "border-primary bg-primary text-white"
                      : v.status === "applied"
                        ? "border-primary/40 bg-primary/10 text-primary hover:bg-primary/20"
                        : "border-border bg-surface text-muted hover:text-foreground"
                  }`}
                >
                  v{v.versionNumber}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={handleNewConversation}
            title="Iniciar nova conversa"
            className="inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-medium text-muted hover:bg-surface hover:text-foreground"
          >
            <Icon name="add" className="h-3 w-3" />
            Nova
          </button>
        </div>
      )}

      {/* Thread conversacional rolável */}
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-0.5">
        {versions.length === 0 ? (
          <div className="space-y-2">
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
        ) : (
          versions.map((v) => {
            const isActive = v.id === activeVersionId;
            const selections = resolvedSelections[v.id] ?? {};
            const unresolvedCount = (v.proposal.unresolvedFilters ?? []).filter(
              (uf) => !selections[uf.intentKey],
            ).length;
            const canAppend =
              allowAppend &&
              hasExistingCanvas &&
              areSourcesCompatible(currentQueryDefinition, v.proposal.queryDefinition);

            return (
              <div key={v.id} className="space-y-1.5">
                {/* Mensagem do usuário */}
                <div className="ml-6 rounded-xl rounded-tr-sm bg-primary/10 px-3 py-2 text-xs text-foreground">
                  {v.prompt}
                </div>

                {/* Proposal Card / Versão na linha do tempo */}
                <div
                  data-testid={v.status === "pending" ? "ai-proposal-card" : `ai-version-card-${v.versionNumber}`}
                  className={`flex flex-col gap-2 rounded-xl border p-3 text-xs shadow-sm ${
                    isActive
                      ? "border-primary bg-surface-light ring-1 ring-primary/20"
                      : v.status === "pending"
                        ? "border-primary/40 bg-surface-light"
                        : "border-border bg-surface"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Badge color={isActive ? "primary" : "slate"}>v{v.versionNumber}</Badge>
                      <h4 className="font-semibold text-foreground">
                        {v.proposal.title || "Proposta de Dashboard"}
                      </h4>
                    </div>
                    {v.status === "applied" && (
                      <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-medium text-success">
                        <Icon name="check" className="h-3 w-3" />
                        {isActive ? "Ativa" : "Aplicada"}
                      </span>
                    )}
                  </div>

                  <p className="leading-relaxed text-foreground/90">{v.explanation}</p>

                  {/* Diff de mudanças */}
                  {v.changes.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {v.changes.map((ch, idx) => (
                        <span
                          key={idx}
                          className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${
                            ch.startsWith("+")
                              ? "border-success/30 bg-success/10 text-success"
                              : ch.startsWith("-")
                                ? "border-error/30 bg-error/10 text-error"
                                : "border-primary/30 bg-primary/10 text-primary"
                          }`}
                        >
                          {ch}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Unresolved Filters inline selector */}
                  {v.status === "pending" && v.proposal.unresolvedFilters && v.proposal.unresolvedFilters.length > 0 && (
                    <div className="space-y-2 rounded-lg border border-warning/30 bg-warning/5 p-2">
                      <p className="text-[10px] font-semibold text-warning">
                        Confirme os filtros ambíguos ({unresolvedCount} pendente{unresolvedCount === 1 ? "" : "s"})
                      </p>
                      {v.proposal.unresolvedFilters.map((uf) => (
                        <div key={uf.intentKey} className="space-y-1">
                          <label
                            htmlFor={`uf-${v.id}-${uf.intentKey}`}
                            className="block text-[10px] font-medium text-foreground"
                          >
                            {uf.entityType}: &ldquo;{uf.rawTerm}&rdquo;
                          </label>
                          <select
                            id={`uf-${v.id}-${uf.intentKey}`}
                            value={selections[uf.intentKey] ?? ""}
                            onChange={(e) =>
                              setResolvedSelections((prev) => ({
                                ...prev,
                                [v.id]: {
                                  ...(prev[v.id] ?? {}),
                                  [uf.intentKey]: e.target.value,
                                },
                              }))
                            }
                            className="w-full rounded-lg border border-border bg-surface px-2 py-1 text-[11px] text-foreground focus:border-primary focus:outline-none"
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

                  {/* Ações */}
                  {v.status === "pending" ? (
                    <div className="flex flex-col gap-1.5 pt-0.5">
                      <Button
                        type="button"
                        onClick={() => applyVersion(v, "replace")}
                        className="w-full justify-center gap-1.5"
                        size="sm"
                      >
                        <Icon name="check_circle" className="h-3.5 w-3.5" />
                        {applyLabel}
                      </Button>
                      {canAppend && (
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => applyVersion(v, "append")}
                          className="w-full justify-center gap-1.5"
                          size="sm"
                        >
                          <Icon name="add" className="h-3.5 w-3.5" />
                          Adicionar ao canvas
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      {!isActive ? (
                        <button
                          type="button"
                          onClick={() => handleRestoreVersion(v)}
                          className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-light px-2 py-1 text-[11px] font-medium text-foreground hover:border-primary/40 hover:text-primary"
                        >
                          <Icon name="restore" className="h-3.5 w-3.5" />
                          Restaurar v{v.versionNumber}
                        </button>
                      ) : onSaveRequest ? (
                        <button
                          type="button"
                          onClick={onSaveRequest}
                          className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2 py-1 text-[11px] font-medium text-primary hover:bg-primary/20"
                        >
                          <Icon name="save" className="h-3.5 w-3.5" />
                          Ficou ótimo? Salvar modelo
                        </button>
                      ) : (
                        <span />
                      )}
                      {v.meta && (v.meta.tokensUsed || v.meta.latencyMs) && (
                        <span className="text-[10px] text-muted">
                          {[
                            v.meta.tokensUsed ? `${v.meta.tokensUsed} tok` : null,
                            v.meta.latencyMs ? `${v.meta.latencyMs}ms` : null,
                          ]
                            .filter(Boolean)
                            .join(" • ")}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {/* Erro / ai_budget_exceeded / 429 */}
        {errorMessage && (
          <div
            role="alert"
            data-testid="ai-assistant-error"
            className={`flex items-start gap-2 rounded-xl border p-2.5 text-xs ${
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
      </div>

      {/* Chips contextuais de refinamento quando já há layout */}
      {hasExistingCanvas && (
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5" aria-label="Ajustes rápidos">
          {REFINEMENT_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => void handleSubmit(chip.prompt)}
              disabled={loading}
              className="shrink-0 rounded-full border border-border bg-surface-light px-2 py-0.5 text-[10px] font-medium text-muted hover:border-primary/40 hover:text-primary disabled:opacity-50"
            >
              {chip.label}
            </button>
          ))}
        </div>
      )}

      {/* Composer fixo no rodapé */}
      <form
        className="space-y-1.5 border-t border-border pt-2"
        onSubmit={(e) => {
          e.preventDefault();
          void handleSubmit();
        }}
      >
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void handleSubmit();
            }
          }}
          placeholder={
            hasExistingCanvas || pendingVersion
              ? "Peça um ajuste... (ex.: agora agrupa por site)"
              : "Ex.: Agentes com patches pendentes agrupados por cliente"
          }
          rows={2}
          maxLength={2000}
          aria-label="Descreva a consulta desejada"
          className="w-full resize-none rounded-xl border border-border bg-surface-light px-3 py-2 text-xs text-foreground placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
        />
        <div className="flex items-center justify-between gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[10px] text-muted">
            <input
              type="checkbox"
              checked={autoApply}
              onChange={(e) => setAutoApply(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-border text-primary focus:ring-primary"
            />
            Aplicar automaticamente
          </label>
          <Button
            type="submit"
            disabled={!prompt.trim() || loading}
            className="gap-1.5"
            size="sm"
          >
            <Icon name={loading ? "progress_activity" : "auto_awesome"} className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            {loading ? "Gerando..." : hasExistingCanvas ? "Ajustar" : "Gerar proposta"}
          </Button>
        </div>
      </form>
    </div>
  );
}
