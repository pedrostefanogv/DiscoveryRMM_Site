import { formatDateTime } from '@/utils/format';
import { useState } from "react";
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
} from "@/components/ui";
import { type AutomationScriptConsume, type ScriptExecutionHistoryItem } from "@/api";
import { useAuthorization } from "@/auth/authorization";
import { CustomFieldsUsedByPanel } from "@/components/custom-fields/CustomFieldsUsedByPanel";
import { ScriptContentEditor } from "@/components/script/ScriptContentEditor";
import { AutomationScriptAuditTrail } from "./AutomationScriptAuditTrail";
import { scriptTypeLabel } from "./automationScriptUtils";
import { useClients } from "@/hooks/useClients";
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
  const executions = useAutomationScriptExecutions(id ?? "", 30, Boolean(id));
  const consumeMutation = useConsumeAutomationScript();
  const [consumedPayload, setConsumedPayload] = useState<AutomationScriptConsume | null>(null);
  const [testModalOpen, setTestModalOpen] = useState(false);
  const [expandedExec, setExpandedExec] = useState<ScriptExecutionHistoryItem | null>(null);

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
          variant="secondary"
          onClick={() =>
            document.getElementById("script-audit")?.scrollIntoView({ behavior: "smooth" })
          }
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

      <Card>
        <CardHeader
          title="Identificação"
          subtitle="Escopo, tipo e status do script. Modo consulta: nada é executado nem alterado aqui."
        />
        <div className="mb-3 flex flex-wrap gap-2">
          <Badge color="primary">{parameters.length} parâmetro(s)</Badge>
          {detail.logOutputToAgent && <Badge color="accent">Log na aba Logs do agente</Badge>}
          {detail.writeOutputToNote && <Badge color="accent">Grava Nota no agente</Badge>}
        </div>
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          <Input label="Cliente" value={clientLabel(detail.clientId)} readOnly />
          <Input label="Nome" value={detail.name} readOnly />
          <Input label="ScriptType" value={scriptTypeLabel(detail.scriptType)} readOnly />
          <Input label="Versão" value={detail.version} readOnly />
          <Input label="Status" value={detail.isActive ? "Ativo" : "Inativo"} readOnly />
          <Input
            label="Atualizado em"
            value={formatDateTime(detail.lastUpdatedAt)}
            readOnly
          />
        </div>
        <div className="mt-3 grid gap-1 text-xs text-muted md:grid-cols-2">
          <p>Criado em: {formatDateTime(detail.createdAt)}</p>
          <p className="break-all font-mono">SHA-256: {detail.contentHashSha256}</p>
        </div>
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
          hint="Somente leitura — use 'Editar' para abrir a tela dedicada de edição."
        />
      </Card>

      <Card>
        <CardHeader
          title="Execuções recentes"
          subtitle="Histórico de execuções deste script nos agentes."
        />
        {executions.isLoading ? (
          <Loading message="Carregando execuções..." />
        ) : executions.isError ? (
          <p className="text-xs text-muted">Não foi possível carregar o histórico de execuções.</p>
        ) : (executions.data ?? []).length === 0 ? (
          <p className="text-sm text-muted">Nenhuma execução registrada para este script ainda.</p>
        ) : (
          <div className="space-y-2">
            {(executions.data ?? []).map((exec) => (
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
          </div>
        )}
      </Card>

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

      <div id="script-audit">
        <Card>
          <CardHeader
            title="Auditoria"
            subtitle="Cada evento mostra o tipo de mudança, quem alterou e os snapshots antes/depois."
          />
          <AutomationScriptAuditTrail scriptId={detail.id} />
        </Card>
      </div>

      <CustomFieldsUsedByPanel scriptId={detail.id} />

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
