import { useState, useCallback, useEffect, useRef, useMemo } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Loading, ErrorDisplay, EmptyState, Button, Icon } from "@/components/ui";
import toast from "react-hot-toast";
import { useReportDatasets } from "@/hooks/useReportDatasets";
import { useCreateReportTemplate, useUpdateReportTemplate } from "@/hooks/useReportTemplates";
import {
  getExplorerAiStatus,
  type AiExplorerProposal,
  type ReportExplorerAiStatusResponse,
} from "@/api/reportExplorers";
import { ReportAiAssistantPanel } from "@/components/reports/ReportAiAssistantPanel";
import type { AiTimelineSnapshot } from "@/components/reports/aiTimeline";
import {
  useWizardState,
  WizardState,
  type HydratableLayout,
} from "./hooks/useWizardState";
import {
  aiProposalToHydratableLayout,
  wizardStateToExplorerQuery,
} from "./aiProposalAdapter";
import { StepDataSources } from "./StepDataSources";
import { StepLayout } from "./StepLayout";
import { StepMetadata } from "./StepMetadata";
import {
  extractValidationErrors,
  type TemplateValidationError,
} from "./validationErrors";
import { buildRunReportPath, resolveBuiltInTemplateId } from "../builtInTemplates";
import type { ReportLayoutSummaryDefinition } from "@/api/types";

interface DraftPayload {
  savedAt: string;
  name: string;
  subtitle: string;
  description: string;
  defaultFormat: WizardState["defaultFormat"];
  orientation: WizardState["orientation"];
  scopeType: WizardState["scopeType"];
  groupBy: string;
  groupTitleTemplate: string;
  hideGroupColumn: boolean;
  summaries: ReportLayoutSummaryDefinition[];
  layoutJson: string;
}

interface StarterState {
  name?: string;
  description?: string;
  datasets?: string[];
  defaultFormat?: WizardState["defaultFormat"];
  orientation?: WizardState["orientation"];
  groupBy?: string;
  summaries?: ReportLayoutSummaryDefinition[];
}

interface Props {
  initialTemplate?: Partial<WizardState>;
  /** Quando presente, o wizard atualiza o template existente em vez de criar um novo. */
  templateId?: string;
  /** Versao/timestamp do template para chavear o rascunho em localStorage. */
  templateVersion?: string | number | null;
  /**
   * Layout salvo do template em edicao. A reidratacao das fontes depende do
   * catalogo, que so chega depois, entao ela roda em um efeito abaixo.
   */
  initialLayout?: HydratableLayout | null;
  /** DatasetType do template salvo (para reidratar templates de fonte única). */
  initialDatasetType?: number | string | null;
}

function getDraftStorageKey(templateId?: string, templateVersion?: string | number | null): string {
  if (!templateId) return "discovery:report-wizard-draft:new";
  return `discovery:report-wizard-draft:${templateId}:${templateVersion ?? "v1"}`;
}

function readDraft(key: string): DraftPayload | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DraftPayload>;
    if (!parsed || typeof parsed !== "object" || typeof parsed.layoutJson !== "string") {
      return null;
    }
    return parsed as DraftPayload;
  } catch {
    return null;
  }
}

function clearDraft(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
}

export function ReportTemplateWizard({
  initialTemplate,
  templateId,
  templateVersion,
  initialLayout,
  initialDatasetType,
}: Props) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const starterState = (location.state as { starter?: StarterState } | null)?.starter;
  const starterAppliedRef = useRef(false);
  const clientIdParam = searchParams.get("clientId");
  const clientId =
    clientIdParam && clientIdParam !== "undefined" && clientIdParam !== "null"
      ? clientIdParam
      : undefined;
  const [step, setStep] = useState(0);
  // Erros de validacao devolvidos pelo backend (400 em layoutJson). Ficam em
  // estado para serem exibidos no passo de metadados sem perder o que o
  // usuario ja preencheu.
  const [submitErrors, setSubmitErrors] = useState<TemplateValidationError[]>([]);
  const draftKey = useMemo(
    () => getDraftStorageKey(templateId, templateVersion),
    [templateId, templateVersion],
  );
  const [pendingDraft, setPendingDraft] = useState<DraftPayload | null>(() => readDraft(draftKey));
  const [isDirty, setIsDirty] = useState(false);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiUndoSnapshot, setAiUndoSnapshot] = useState<{
    name: string;
    description: string;
    groupBy: string;
    groupTitleTemplate: string;
    summaries: ReportLayoutSummaryDefinition[];
    layoutJson: string;
  } | null>(null);
  const baselineSnapshotRef = useRef<string | null>(null);
  const allowAutosaveRef = useRef(false);

  const { data: aiStatus = { enabled: false } } = useQuery<ReportExplorerAiStatusResponse>({
    queryKey: ["report-explorer-ai-status"],
    queryFn: ({ signal }) => getExplorerAiStatus(signal),
    staleTime: 60_000,
    retry: false,
  });

  const {
    data: datasets = [],
    isLoading,
    isError,
    refetch,
  } = useReportDatasets();
  const createMutation = useCreateReportTemplate();
  const updateMutation = useUpdateReportTemplate();
  const legacyBuiltInTemplateId = resolveBuiltInTemplateId(searchParams.get("template"));

  const wizard = useWizardState(initialTemplate);

  useEffect(() => {
    if (!legacyBuiltInTemplateId) return;
    navigate(buildRunReportPath(legacyBuiltInTemplateId, clientId), { replace: true });
  }, [legacyBuiltInTemplateId, clientId, navigate]);

  const { hydrateFromLayout } = wizard;
  const hydratedLayoutRef = useRef<HydratableLayout | null>(null);
  useEffect(() => {
    if (!starterState || templateId || datasets.length === 0 || starterAppliedRef.current) return;
    starterAppliedRef.current = true;
    if (starterState.name) wizard.setField("name", starterState.name);
    if (starterState.description) wizard.setField("description", starterState.description);
    if (starterState.defaultFormat) wizard.setField("defaultFormat", starterState.defaultFormat);
    if (starterState.orientation) wizard.setField("orientation", starterState.orientation);
    if (starterState.groupBy) wizard.setField("groupBy", starterState.groupBy);
    if (starterState.summaries?.length) wizard.setField("summaries", starterState.summaries);
    for (const dsKey of starterState.datasets ?? []) {
      const found = datasets.find((d) => d.key?.toLowerCase() === dsKey.toLowerCase());
      if (found) wizard.addDataset(found);
    }
  }, [starterState, templateId, datasets, wizard]);

  useEffect(() => {
    if ((!initialLayout && (initialDatasetType === undefined || initialDatasetType === null)) || datasets.length === 0) return;
    const layoutKey = initialLayout ?? ({} as HydratableLayout);
    if (hydratedLayoutRef.current === layoutKey) return;
    hydratedLayoutRef.current = layoutKey;
    hydrateFromLayout(layoutKey, datasets, initialDatasetType);
  }, [initialLayout, initialDatasetType, datasets, hydrateFromLayout]);

  const { state: wizardState, buildLayoutJson } = wizard;
  const serializedSnapshot = useMemo(
    () =>
      JSON.stringify({
        name: wizardState.name,
        subtitle: wizardState.subtitle,
        description: wizardState.description,
        defaultFormat: wizardState.defaultFormat,
        orientation: wizardState.orientation,
        scopeType: wizardState.scopeType,
        layoutJson: buildLayoutJson(),
      }),
    [
      wizardState.name,
      wizardState.subtitle,
      wizardState.description,
      wizardState.defaultFormat,
      wizardState.orientation,
      wizardState.scopeType,
      buildLayoutJson,
    ],
  );

  // Captura snapshot inicial apos primeira renderizacao estavel e habilita autosave.
  useEffect(() => {
    if (isLoading || datasets.length === 0) return;
    if (baselineSnapshotRef.current === null) {
      baselineSnapshotRef.current = serializedSnapshot;
      allowAutosaveRef.current = !pendingDraft;
      return;
    }
    const dirty = serializedSnapshot !== baselineSnapshotRef.current;
    setIsDirty(dirty);
  }, [isLoading, datasets.length, serializedSnapshot, pendingDraft]);

  // Autosave de rascunho em localStorage com debounce.
  useEffect(() => {
    if (!allowAutosaveRef.current || !isDirty) return;
    const timer = window.setTimeout(() => {
      try {
        const payload: DraftPayload = {
          savedAt: new Date().toISOString(),
          name: wizard.state.name,
          subtitle: wizard.state.subtitle,
          description: wizard.state.description,
          defaultFormat: wizard.state.defaultFormat,
          orientation: wizard.state.orientation,
          scopeType: wizard.state.scopeType,
          groupBy: wizard.state.groupBy,
          groupTitleTemplate: wizard.state.groupTitleTemplate,
          hideGroupColumn: wizard.state.hideGroupColumn,
          summaries: wizard.state.summaries,
          layoutJson: wizard.buildLayoutJson(),
        };
        window.localStorage.setItem(draftKey, JSON.stringify(payload));
      } catch {
        // ignore quota/storage errors
      }
    }, 800);
    return () => window.clearTimeout(timer);
  }, [draftKey, isDirty, wizard, serializedSnapshot]);

  // Protecao contra fechamento/navegacao com alteracoes nao salvas.
  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  const handleRestoreDraft = useCallback(() => {
    if (!pendingDraft) return;
    wizard.setField("name", pendingDraft.name ?? "");
    wizard.setField("subtitle", pendingDraft.subtitle ?? "");
    wizard.setField("description", pendingDraft.description ?? "");
    wizard.setField("defaultFormat", pendingDraft.defaultFormat ?? "xlsx");
    wizard.setField("orientation", pendingDraft.orientation ?? "landscape");
    wizard.setField("scopeType", pendingDraft.scopeType ?? "global");
    wizard.setField("groupBy", pendingDraft.groupBy ?? "");
    wizard.setField("groupTitleTemplate", pendingDraft.groupTitleTemplate ?? "");
    wizard.setField("hideGroupColumn", Boolean(pendingDraft.hideGroupColumn));
    if (Array.isArray(pendingDraft.summaries)) {
      wizard.setField("summaries", pendingDraft.summaries);
    }
    try {
      const parsedLayout = JSON.parse(pendingDraft.layoutJson) as HydratableLayout;
      if (parsedLayout && datasets.length > 0) {
        wizard.hydrateFromLayout(parsedLayout, datasets);
      }
    } catch {
      // ignora layout corrompido no rascunho
    }
    setPendingDraft(null);
    allowAutosaveRef.current = true;
    toast.success("Rascunho recuperado.");
  }, [pendingDraft, wizard, datasets]);

  const handleDiscardDraft = useCallback(() => {
    clearDraft(draftKey);
    setPendingDraft(null);
    allowAutosaveRef.current = true;
  }, [draftKey]);

  const aiContext = useMemo(
    () => wizardStateToExplorerQuery(wizard.state),
    [wizard.state],
  );

  const handleUndoAiProposal = useCallback(() => {
    if (!aiUndoSnapshot) return;
    wizard.setField("name", aiUndoSnapshot.name);
    wizard.setField("description", aiUndoSnapshot.description);
    wizard.setField("groupBy", aiUndoSnapshot.groupBy);
    wizard.setField("groupTitleTemplate", aiUndoSnapshot.groupTitleTemplate);
    wizard.setField("summaries", aiUndoSnapshot.summaries);
    try {
      const parsedLayout = JSON.parse(aiUndoSnapshot.layoutJson) as HydratableLayout;
      if (parsedLayout && datasets.length > 0) {
        wizard.hydrateFromLayout(parsedLayout, datasets);
      }
    } catch {
      // ignora erro de parse no snapshot
    }
    setAiUndoSnapshot(null);
    toast.success("Alteração da IA desfeita.");
  }, [aiUndoSnapshot, wizard, datasets]);

  const handleApplyAiProposal = useCallback(
    (proposal: AiExplorerProposal) => {
      setAiUndoSnapshot({
        name: wizard.state.name,
        description: wizard.state.description,
        groupBy: wizard.state.groupBy,
        groupTitleTemplate: wizard.state.groupTitleTemplate,
        summaries: wizard.state.summaries,
        layoutJson: wizard.buildLayoutJson(),
      });

      const hydrated = aiProposalToHydratableLayout(proposal, datasets);
      wizard.hydrateFromLayout(hydrated.layout, datasets, hydrated.primaryDatasetType);
      if (hydrated.suggestedName && !wizard.state.name.trim()) {
        wizard.setField("name", hydrated.suggestedName);
      }

      setAiDrawerOpen(false);
      toast.success("Proposta da IA aplicada ao Wizard!");
    },
    [wizard, datasets],
  );

  // Atalho Ctrl+K / Cmd+K somente quando a IA estiver habilitada.
  useEffect(() => {
    if (!aiStatus.enabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setAiDrawerOpen((prev) => !prev);
      } else if (e.key === "Escape" && aiDrawerOpen) {
        setAiDrawerOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [aiStatus.enabled, aiDrawerOpen]);

  const handleCreate = useCallback(async () => {
    const request = wizard.buildRequest();
    setSubmitErrors([]);

    try {
      if (templateId) {
        await updateMutation.mutateAsync({ id: templateId, data: request as any });
        clearDraft(draftKey);
        setIsDirty(false);
        toast.success("Template atualizado com sucesso.");
        const params = new URLSearchParams();
        if (clientId) params.set("clientId", clientId);
        const query = params.toString();
        navigate(`/reports/templates${query ? `?${query}` : ""}`);
        return;
      }

      const result = await createMutation.mutateAsync(request as any);
      clearDraft(draftKey);
      setIsDirty(false);
      toast.success("Template criado com sucesso!");
      const basePath = `/reports/templates/${result.id}/edit/wizard`;
      if (clientId) {
        const params = new URLSearchParams();
        params.set("clientId", clientId);
        navigate(`${basePath}?${params.toString()}`);
      } else {
        navigate(basePath);
      }
    } catch (error) {
      const errors = extractValidationErrors(error);
      setSubmitErrors(
        errors.length > 0
          ? errors
          : [
              {
                message:
                  "Não foi possível salvar o template. Tente novamente em instantes.",
              },
            ],
      );
    }
  }, [wizard, createMutation, updateMutation, templateId, navigate, clientId, draftKey]);

  if (isLoading || legacyBuiltInTemplateId) return <Loading />;

  if (isError) {
    return (
      <div className="surface-card glass-card rounded-2xl border border-border bg-surface/90 p-6">
        <ErrorDisplay
          message="Não foi possível carregar os datasets disponíveis. Verifique se o serviço de relatórios está ativo e tente novamente."
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  if (datasets.length === 0) {
    return (
      <div className="surface-card glass-card rounded-2xl border border-border bg-surface/90 p-6">
        <EmptyState
          title="Nenhum dataset disponível"
          description="O catálogo de datasets está vazio. Entre em contato com o administrador."
        />
      </div>
    );
  }

  const steps = [
    { title: "Fontes de Dados", subtitle: "Escolha os datasets e combine-os" },
    { title: "Organização", subtitle: "Defina colunas, agrupamentos e seções" },
    { title: "Metadados", subtitle: "Nome, formato e aparência" },
  ];

  const hasUnresolvedJoin = wizard.state.selectedDatasets
    .slice(1)
    .some((d) => !d.joinToAlias || !d.joinSourceKey);
  const canLeaveStep0 = wizard.state.selectedDatasets.length > 0 && !hasUnresolvedJoin;

  return (
    <div className="space-y-6">
      {pendingDraft && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-100"
        >
          <div className="flex items-center gap-2">
            <Icon name="restore" className="h-4 w-4 shrink-0" />
            <span>
              <strong>Rascunho recuperado</strong> encontrado localmente
              {pendingDraft.name ? ` (${pendingDraft.name})` : ""}. Deseja continuar de onde parou?
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={handleDiscardDraft}>
              Descartar
            </Button>
            <Button type="button" variant="primary" size="sm" onClick={handleRestoreDraft}>
              Continuar
            </Button>
          </div>
        </div>
      )}

      {(templateId || aiStatus.enabled || aiUndoSnapshot) && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {aiUndoSnapshot && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleUndoAiProposal}
            >
              <Icon name="undo" className="h-4 w-4" />
              Desfazer IA
            </Button>
          )}
          {aiStatus.enabled && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setAiDrawerOpen(true)}
            >
              <Icon name="smart_toy" className="h-4 w-4" />
              Assistente IA
              <kbd className="ml-1 hidden rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] font-medium text-muted sm:inline">
                Ctrl+K
              </kbd>
            </Button>
          )}
          {templateId && (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => navigate(buildRunReportPath(templateId, clientId))}
              >
                <Icon name="play_arrow" className="h-4 w-4" />
                Gerar Relatório Agora
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => navigate(`/reports/schedules?templateId=${templateId}${clientId ? `&clientId=${clientId}` : ""}`)}
              >
                <Icon name="schedule" className="h-4 w-4" />
                Agendar
              </Button>
            </>
          )}
        </div>
      )}

      {/* Step indicators */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {steps.map((s, i) => {
          const disabled = i > 0 && !canLeaveStep0;
          return (
            <div key={i} className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={disabled}
                aria-current={i === step ? "step" : undefined}
                onClick={() => {
                  if (!disabled) setStep(i);
                }}
                className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  i === step
                    ? "bg-primary text-white"
                    : i < step
                      ? "bg-primary/20 text-primary"
                      : "bg-surface-light text-muted"
                } disabled:cursor-not-allowed disabled:opacity-50`}
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                    i === step
                      ? "bg-white/20 text-white"
                      : i < step
                        ? "bg-primary text-white"
                        : "bg-surface-hover text-muted"
                  }`}
                >
                  {i < step ? "✓" : i + 1}
                </span>
                <div className="text-left">
                  <div>{s.title}</div>
                  <div className="text-[10px] opacity-70">{s.subtitle}</div>
                </div>
              </button>
              {i < steps.length - 1 && (
                <div
                  className={`h-px w-8 shrink-0 ${i < step ? "bg-primary" : "bg-surface-hover"}`}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Step content */}
      <div className="surface-card glass-card rounded-2xl border border-border bg-surface/90 p-4 sm:p-6">
        {step === 0 && (
          <StepDataSources
            wizard={wizard}
            datasets={datasets}
            onNext={() => setStep(1)}
          />
        )}
        {step === 1 && (
          <StepLayout
            wizard={wizard}
            onBack={() => setStep(0)}
            onNext={() => setStep(2)}
          />
        )}
        {step === 2 && (
          <StepMetadata
            wizard={wizard}
            onBack={() => setStep(1)}
            onCreate={handleCreate}
            isCreating={createMutation.isPending || updateMutation.isPending}
            submitErrors={submitErrors}
            isEditing={Boolean(templateId)}
          />
        )}
      </div>

      {/* Slide-Over do Assistente IA (totalmente oculto quando aiStatus.enabled === false) */}
      {aiStatus.enabled && aiDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label="Assistente IA para Template de Relatório"
          onClick={() => setAiDrawerOpen(false)}
        >
          <div
            className="flex h-full w-full max-w-md flex-col border-l border-border bg-surface shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <div className="flex items-center gap-2">
                <Icon name="smart_toy" className="h-5 w-5 text-primary" />
                <div>
                  <h2 className="text-sm font-semibold text-foreground">Assistente IA</h2>
                  <p className="text-[11px] text-muted">
                    Monte fontes, agrupamento e resumos para o template
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setAiDrawerOpen(false)}
                aria-label="Fechar Assistente IA"
              >
                <Icon name="close" className="h-4 w-4" />
              </Button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              <ReportAiAssistantPanel
                aiStatus={aiStatus}
                currentQueryDefinition={aiContext.queryDefinition}
                currentWidgets={aiContext.widgets}
                onApplyProposal={handleApplyAiProposal}
                sessionKey={`wizard:${templateId ?? "new"}`}
                onRestoreSnapshot={(snapshot: AiTimelineSnapshot, versionNumber: number) => {
                  const hydrated = aiProposalToHydratableLayout(
                    {
                      explanation: `Restaurada v${versionNumber}`,
                      queryDefinition: snapshot.queryDefinition,
                      widgets: snapshot.widgets,
                    },
                    datasets,
                  );
                  wizard.hydrateFromLayout(hydrated.layout, datasets, hydrated.primaryDatasetType);
                  setAiDrawerOpen(false);
                  toast.success(`Versão v${versionNumber} restaurada`);
                }}
                applyLabel="Aplicar no Wizard"
                allowAppend={false}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ReportTemplateWizard;
