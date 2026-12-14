import { formatDateTime } from '@/utils/format';
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ErrorDisplay,
  Icon,
  Input,
  Loading,
  Modal,
  PageHeader,
  Pagination,
  Select,
} from "@/components/ui";
import {
  getCustomFieldRuntimeAccessModeLabel,
  getCustomFieldScopeLabel,
  type AutomationScriptConsume,
  type ScriptExecutionHistoryItem,
} from "@/api";
import { useAuthorization } from "@/auth/authorization";
import { ScriptContentEditor } from "@/components/script/ScriptContentEditor";
import { AutomationScriptAuditTrail } from "./AutomationScriptAuditTrail";
import { extractCustomFieldKeysFromScript, scriptTypeLabel } from "./automationScriptUtils";
import { useClients } from "@/hooks/useClients";
import { useCustomFieldsBoundToExecution } from "@/hooks";
import {
  useAutomationScript,
  useAutomationScriptExecutions,
  useConsumeAutomationScript,
} from "@/hooks/useAutomation";
import { ScriptParametersEditor } from "./components/ScriptParametersEditor";
import { ScriptTestRunnerPanel } from "./components/ScriptTestRunnerPanel";
import {
  customFieldsFromMetadata,
  executionOutputFromMetadata,
} from "./automationTasksUtils";

type ScriptViewTab = "overview" | "executions" | "fields" | "audit";

function executionStatusColor(status: string): "success" | "danger" | "warning" | "accent" | "slate" {
  const lower = status.toLowerCase();
  if (lower === "completed") return "success";
  if (lower === "failed") return "danger";
  if (lower === "cancelled") return "slate";
  return "accent";
}

export default function AutomationScriptViewPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { canCreateAutomation, canEditAutomation, canExecuteAutomation } = useAuthorization();
  const clients = useClients();
  const script = useAutomationScript(id ?? "");
  const consumeMutation = useConsumeAutomationScript();

  const [activeTab, setActiveTab] = useState<ScriptViewTab>("overview");
  const [consumedPayload, setConsumedPayload] = useState<AutomationScriptConsume | null>(null);
  const [testModalOpen, setTestModalOpen] = useState(false);
  const [expandedExec, setExpandedExec] = useState<ScriptExecutionHistoryItem | null>(null);

  // Paginação por cursor e filtros da aba Execuções
  const [execStatus, setExecStatus] = useState("");
  const [execSearchInput, setExecSearchInput] = useState("");
  const [execSearchDebounced, setExecSearchDebounced] = useState("");
  const [execLimit, setExecLimit] = useState(10);
  const [execPage, setExecPage] = useState(1);
  const [execCursors, setExecCursors] = useState<Array<string | undefined>>([undefined]);

  useEffect(() => {
    const trimmed = execSearchInput.trim();
    if (trimmed === execSearchDebounced) return;
    const timer = setTimeout(() => {
      setExecSearchDebounced(trimmed);
      setExecPage(1);
      setExecCursors([undefined]);
    }, 300);
    return () => clearTimeout(timer);
  }, [execSearchInput, execSearchDebounced]);

  useEffect(() => {
    setActiveTab("overview");
    setExecPage(1);
    setExecCursors([undefined]);
    setExecStatus("");
    setExecSearchInput("");
    setExecSearchDebounced("");
    setConsumedPayload(null);
  }, [id]);

  const execCursor = execCursors[execPage - 1];
  const executions = useAutomationScriptExecutions(
    id ?? "",
    {
      cursor: execCursor,
      limit: execLimit,
      status: execStatus || undefined,
      search: execSearchDebounced || undefined,
    },
    Boolean(id) && activeTab === "executions",
  );

  const boundFields = useCustomFieldsBoundToExecution({
    scriptId: id && activeTab === "fields" ? id : undefined,
  });

  const codeDetectedFields = useMemo(
    () => extractCustomFieldKeysFromScript(script.data?.content),
    [script.data?.content],
  );

  const resetExecPagination = () => {
    setExecPage(1);
    setExecCursors([undefined]);
  };

  const canPrevExec = execPage > 1 && !executions.isFetching;
  const canNextExec =
    Boolean(executions.data?.hasMore && executions.data?.nextCursor) && !executions.isFetching;

  const goToNextExecPage = () => {
    if (!executions.data?.nextCursor) return;
    setExecCursors((prev) => {
      const next = [...prev];
      next[execPage] = executions.data!.nextCursor!;
      return next;
    });
    setExecPage((p) => p + 1);
  };

  const goToPrevExecPage = () => {
    setExecPage((p) => Math.max(1, p - 1));
  };

  const backToList = () => navigate("/automation/scripts");

  const clientLabel = (clientId: string | null | undefined) =>
    clientId ? clients.data?.find((c) => c.id === clientId)?.name ?? clientId : "Global";

  const handleConsume = async () => {
    if (!id) return;
    try {
      const data = await consumeMutation.mutateAsync(id);
      setConsumedPayload(data);
      const hash = (data.contentHashSha256 ?? "").slice(0, 10);
      toast.success(
        hash
          ? `Consumo registrado na auditoria (hash ${hash}...)`
          : "Consumo registrado na auditoria",
      );
    } catch {
      toast.error("Falha ao registrar o consumo do script");
    }
  };

  if (script.isLoading) {
    return <Loading message="Carregando script..." />;
  }

  if (script.isError) {
    return <ErrorDisplay onRetry={() => script.refetch()} />;
  }

  if (!script.data) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Script não encontrado"
          description="Ele pode ter sido excluído ou estar fora do seu escopo."
          onBack={backToList}
        />
        <Card>
          <p className="text-sm text-muted">
            Não encontramos este script no catálogo.{" "}
            <button
              type="button"
              onClick={backToList}
              className="font-medium text-primary underline-offset-2 hover:underline"
            >
              Voltar para a lista
            </button>
          </p>
        </Card>
      </div>
    );
  }

  const detail = script.data;
  const parameters = detail.parameters ?? [];
  const execItems = executions.data?.items ?? [];
  const detectedCount =
    codeDetectedFields.readKeys.length + codeDetectedFields.writeKeys.length;
  const boundFieldList = boundFields.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={detail.name}
        description={detail.summary}
        onBack={backToList}
        backLabel="Voltar para a lista de scripts"
      >
        <Button
          size="sm"
          variant={activeTab === "audit" ? "primary" : "secondary"}
          onClick={() => setActiveTab("audit")}
        >
          <Icon name="history" className="h-4 w-4" /> Auditoria
        </Button>
        {canCreateAutomation && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              navigate("/automation/scripts/new", {
                state: { duplicateFrom: detail },
              })
            }
          >
            <Icon name="content_copy" className="h-4 w-4" /> Duplicar
          </Button>
        )}
        {canExecuteAutomation && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setTestModalOpen(true)}
          >
            <Icon name="bug_report" className="h-4 w-4" /> Testar
          </Button>
        )}
        {canExecuteAutomation && detail.isActive && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => navigate(`/automation/operations?scriptId=${detail.id}`)}
          >
            <Icon name="play_arrow" className="h-4 w-4" /> Executar agora
          </Button>
        )}
        {canEditAutomation && (
          <Button size="sm" onClick={() => navigate(`/automation/scripts/${detail.id}/edit`)}>
            <Icon name="edit" className="h-4 w-4" /> Editar
          </Button>
        )}
      </PageHeader>

      {/* Navegação por abas */}
      <div
        role="tablist"
        aria-label="Seções do script"
        className="flex flex-wrap gap-1.5 border-b border-border pb-2"
      >
        {(
          [
            { id: "overview", label: "Visão geral & Código", icon: "code" },
            { id: "executions", label: "Execuções", icon: "play_circle" },
            {
              id: "fields",
              label: "Campos customizados",
              icon: "tune",
              badge: detectedCount > 0 ? detectedCount : undefined,
            },
            { id: "audit", label: "Auditoria & Consumo", icon: "history" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === tab.id
                ? "border-primary/40 bg-primary/15 text-primary-100"
                : "border-transparent text-muted hover:bg-surface-hover hover:text-foreground"
            }`}
          >
            <Icon name={tab.icon} className="h-4 w-4" />
            {tab.label}
            {"badge" in tab && tab.badge !== undefined && (
              <Badge color="accent">{tab.badge}</Badge>
            )}
          </button>
        ))}
      </div>

      {activeTab === "overview" && (
        <div className="space-y-6">
          <Card>
            <CardHeader
              title="Identificação"
              subtitle="Escopo, tipo e status do script. Modo consulta: nada é executado nem alterado aqui."
            />
            <div className="mb-4 flex flex-wrap gap-2">
              <Badge color={detail.isActive ? "success" : "slate"}>
                {detail.isActive ? "Ativo" : "Inativo"}
              </Badge>
              <Badge color="primary">{scriptTypeLabel(detail.scriptType)}</Badge>
              <Badge color="slate">v{detail.version}</Badge>
              <Badge color="primary">{parameters.length} parâmetro(s)</Badge>
              {detail.logOutputToAgent && <Badge color="accent">Log na aba Logs do agente</Badge>}
              {detail.writeOutputToNote && <Badge color="accent">Grava Nota no agente</Badge>}
            </div>

            <dl className="grid gap-3 rounded-lg border border-border bg-surface-light/50 p-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <dt className="text-muted">Cliente / Escopo</dt>
                <dd className="mt-0.5 font-medium text-foreground">{clientLabel(detail.clientId)}</dd>
              </div>
              <div>
                <dt className="text-muted">Atualizado em</dt>
                <dd className="mt-0.5 font-medium text-foreground">{formatDateTime(detail.lastUpdatedAt)}</dd>
              </div>
              <div>
                <dt className="text-muted">Criado em</dt>
                <dd className="mt-0.5 font-medium text-foreground">{formatDateTime(detail.createdAt)}</dd>
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <dt className="text-muted">SHA-256</dt>
                <dd className="mt-0.5 break-all font-mono text-foreground">{detail.contentHashSha256}</dd>
              </div>
            </dl>
          </Card>

          {parameters.length > 0 && (
            <Card>
              <CardHeader
                title="Parâmetros de entrada"
                subtitle="Entregues ao agente em MDZ_PARAMS (JSON) e MDZ_PARAM_<NOME>."
              />
              <ScriptParametersEditor parameters={parameters} onChange={() => {}} readOnly />
            </Card>
          )}

          <Card>
            <CardHeader
              title="Conteúdo"
              subtitle="Exatamente como está salvo no catálogo; use 'Editar' para alterar."
            />
            <ScriptContentEditor
              readOnly
              label="Conteúdo do script"
              scriptType={detail.scriptType}
              value={detail.content}
              onChange={() => {}}
              heightPx={380}
              hint="Somente leitura — use 'Editar' para abrir a tela dedicada de edição."
            />
          </Card>
        </div>
      )}

      {activeTab === "executions" && (
        <Card>
          <CardHeader
            title="Execuções recentes"
            subtitle="Histórico paginado por cursor das execuções deste script nos agentes."
          />
          <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px_140px]">
            <Input
              label="Filtrar por agente"
              placeholder="Hostname ou nome do agente..."
              value={execSearchInput}
              onChange={(e) => setExecSearchInput(e.target.value)}
            />
            <Select
              label="Status"
              options={[
                { value: "", label: "Todos" },
                { value: "Completed", label: "Concluído" },
                { value: "Failed", label: "Falhou" },
                { value: "Acknowledged", label: "Recebido" },
                { value: "Dispatched", label: "Enviado" },
                { value: "Cancelled", label: "Cancelado" },
              ]}
              value={execStatus}
              onChange={(e) => {
                setExecStatus(e.target.value);
                resetExecPagination();
              }}
            />
            <Select
              label="Por página"
              options={[
                { value: "10", label: "10 itens" },
                { value: "20", label: "20 itens" },
                { value: "50", label: "50 itens" },
              ]}
              value={String(execLimit)}
              onChange={(e) => {
                setExecLimit(Number(e.target.value));
                resetExecPagination();
              }}
            />
          </div>

          {executions.isLoading ? (
            <Loading message="Carregando execuções..." />
          ) : executions.isError ? (
            <ErrorDisplay onRetry={() => void executions.refetch()} />
          ) : execItems.length === 0 ? (
            <p className="text-sm text-muted">
              Nenhuma execução encontrada para este script com os filtros atuais.
            </p>
          ) : (
            <div className="space-y-2">
              {execItems.map((exec) => (
                <div
                  key={exec.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-light/60 p-3 text-sm"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/agents/${exec.agentId}`}
                        className="font-medium text-primary hover:underline"
                      >
                        {exec.agentHostname || exec.agentId.slice(0, 8)}
                      </Link>
                      <Badge color={executionStatusColor(exec.status)}>{exec.status}</Badge>
                      <Badge color="slate">{exec.sourceType}</Badge>
                      {exec.exitCode !== null && exec.exitCode !== undefined && (
                        <span className="font-mono text-xs text-muted">exit {exec.exitCode}</span>
                      )}
                    </div>
                    <p className="text-xs text-muted">
                      {formatDateTime(exec.createdAt)}
                      {exec.errorMessage ? ` · ${exec.errorMessage}` : ""}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setExpandedExec(exec)}
                  >
                    <Icon name="visibility" className="h-4 w-4" /> Detalhes
                  </Button>
                </div>
              ))}

              <Pagination
                className="pt-3"
                page={execPage}
                totalPages={1}
                onPageChange={() => {}}
                itemLabel={`${execItems.length} execução(ões)`}
                cursor={{
                  hasPrev: canPrevExec,
                  hasNext: canNextExec,
                  onPrev: goToPrevExecPage,
                  onNext: goToNextExecPage,
                  loading: executions.isFetching,
                }}
              />
            </div>
          )}
        </Card>
      )}

      {activeTab === "fields" && (
        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Campos detectados no código"
              subtitle="Referências a MDZ_COLLECT (gravação) e MDZ_CUSTOM_FIELDS (leitura) encontradas no conteúdo do script."
            />
            {detectedCount === 0 ? (
              <p className="text-xs text-muted">
                Nenhuma referência estática a <span className="font-mono">MDZ_COLLECT</span> ou{' '}
                <span className="font-mono">MDZ_CUSTOM_FIELDS</span> foi detectada no código.
              </p>
            ) : (
              <div className="space-y-3 text-xs">
                {codeDetectedFields.writeKeys.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-foreground">Grava (MDZ_COLLECT):</span>
                    {codeDetectedFields.writeKeys.map((k) => (
                      <Badge key={`w-${k}`} color="accent">{k}</Badge>
                    ))}
                  </div>
                )}
                {codeDetectedFields.readKeys.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-foreground">Lê (MDZ_CUSTOM_FIELDS):</span>
                    {codeDetectedFields.readKeys.map((k) => (
                      <Badge key={`r-${k}`} color="slate">{k}</Badge>
                    ))}
                  </div>
                )}
              </div>
            )}
          </Card>

          <Card>
            <CardHeader
              title="Vínculos restritos deste script"
              subtitle="Campos com acesso restrito que autorizam explicitamente este script a ler ou gravar valores."
            />
            {boundFields.isLoading ? (
              <Loading message="Carregando vínculos..." />
            ) : boundFieldList.length === 0 ? (
              <div className="space-y-2 rounded-lg border border-dashed border-border bg-surface-light/40 p-4 text-xs text-muted">
                <p>
                  Nenhum campo com vínculo restrito específico para este script. Campos configurados
                  como <strong>Público</strong> podem ser lidos ou gravados sem vínculo explícito.
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {canEditAutomation && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => navigate(`/automation/scripts/${detail.id}/edit`)}
                    >
                      <Icon name="edit" className="h-3.5 w-3.5" /> Editar script e cadastrar campos
                    </Button>
                  )}
                  <Link
                    to="/settings/custom-fields"
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-primary hover:bg-surface-hover"
                  >
                    Configurações → Campos customizados
                  </Link>
                </div>
              </div>
            ) : (
              <ul className="space-y-2">
                {boundFieldList.map((field) => {
                  const binding = field.accessBindings.find((item) => item.scriptId === detail.id);
                  return (
                    <li
                      key={field.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-light/60 p-3 text-sm"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-foreground">{field.label}</span>
                        <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] text-muted">
                          {field.name}
                        </span>
                        <Badge color="slate">{getCustomFieldScopeLabel(field.scopeType)}</Badge>
                        {binding?.canRead && <Badge color="accent">Pode ler</Badge>}
                        {binding?.canWrite && <Badge color="accent">Pode gravar</Badge>}
                      </div>
                      <span className="text-xs text-muted">
                        {getCustomFieldRuntimeAccessModeLabel(field.runtimeAccessMode)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      )}

      {activeTab === "audit" && (
        <div className="space-y-6">
          <Card>
            <CardHeader
              title="Payload de consumo"
              subtitle="O que o agente recebe quando consome este script."
            />
            <div className="space-y-2 rounded-lg border border-border bg-surface-light p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-foreground">Conteúdo + hash SHA-256</p>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={consumeMutation.isPending}
                  disabled={!detail.isActive}
                  title={
                    detail.isActive
                      ? undefined
                      : 'Script inativo: reative para poder gerar o payload de consumo'
                  }
                  onClick={handleConsume}
                >
                  Registrar consumo
                </Button>
              </div>
              <p className="text-xs text-muted">
                "Consumir" monta o payload que o agente recebe (conteúdo + hash SHA-256) e grava um
                evento <strong>Consumido</strong> na auditoria. Abrir esta consulta não gera auditoria;
                somente o botão ao lado gera.
              </p>
              {!detail.isActive && (
                <p className="text-xs text-warning">
                  Script inativo: a API só gera payload de consumo para scripts ativos. Reative na
                  edição para consumir.
                </p>
              )}
              {consumedPayload && (
                <pre className="max-h-48 overflow-auto rounded border border-border bg-background/40 p-2 text-xs text-foreground">
                  {JSON.stringify(
                    {
                      scriptId: consumedPayload.scriptId,
                      name: consumedPayload.name,
                      version: consumedPayload.version,
                      contentHashSha256: consumedPayload.contentHashSha256,
                    },
                    null,
                    2,
                  )}
                </pre>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Auditoria"
              subtitle="Cada evento mostra o tipo de mudança, quem alterou e os snapshots antes/depois."
            />
            <AutomationScriptAuditTrail scriptId={detail.id} />
          </Card>
        </div>
      )}

      <Modal
        open={testModalOpen}
        onClose={() => setTestModalOpen(false)}
        title={`Testar script: ${detail.name}`}
        maxWidth="max-w-2xl"
      >
        <ScriptTestRunnerPanel
          scriptId={detail.id}
          scriptName={detail.name}
          scriptType={detail.scriptType}
          content={detail.content}
          parameters={parameters}
          defaultClientId={detail.clientId ?? ""}
        />
      </Modal>

      <Modal
        open={Boolean(expandedExec)}
        onClose={() => setExpandedExec(null)}
        title="Detalhes da execução"
        maxWidth="max-w-2xl"
      >
        {expandedExec && (() => {
          const parsedOutput = executionOutputFromMetadata(expandedExec.resultMetadataJson);
          const parsedFields = customFieldsFromMetadata(expandedExec.resultMetadataJson);
          const displayOutput = parsedOutput?.output || expandedExec.resultMetadataJson || "(sem saída registrada)";
          return (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <p><strong>Agente:</strong> {expandedExec.agentHostname || expandedExec.agentId}</p>
                <p><strong>Status:</strong> {expandedExec.status}</p>
                <p><strong>Exit Code:</strong> {expandedExec.exitCode ?? "-"}</p>
                <p><strong>Data:</strong> {formatDateTime(expandedExec.createdAt)}</p>
              </div>
              {expandedExec.errorMessage && (
                <div className="rounded border border-danger/40 bg-danger/10 p-2 text-danger">
                  {expandedExec.errorMessage}
                </div>
              )}
              {parsedFields && (parsedFields.read.length > 0 || parsedFields.collected.length > 0) && (
                <div className="space-y-1.5 rounded border border-border bg-surface-light p-2.5">
                  {parsedFields.read.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-muted">Campos lidos:</span>
                      {parsedFields.read.map((name) => (
                        <Badge key={name} color="slate">{name}</Badge>
                      ))}
                    </div>
                  )}
                  {parsedFields.collected.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-muted">Campos gravados:</span>
                      {parsedFields.collected.map((c, idx) => (
                        <Badge key={`${c.name}-${idx}`} color="accent">
                          {c.name} = {c.value}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded border border-border bg-background/60 p-3 font-mono text-foreground">
                {displayOutput}
              </pre>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
}
