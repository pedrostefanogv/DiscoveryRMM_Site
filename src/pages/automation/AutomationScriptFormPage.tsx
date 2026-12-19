import { useEffect, useMemo, useRef, useState } from 'react';
import { useBlocker, useLocation, useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  ErrorDisplay,
  FormActionDock,
  Icon,
  Input,
  Loading,
  PageHeader,
  Select,
  TextArea,
} from '@/components/ui';
import {
  AutomationScriptType,
  type AutomationScriptDetail,
  type CreateAutomationScriptRequest,
  type ScriptParameterDefinition,
  type UpdateAutomationScriptRequest,
} from '@/api';
import { useClients } from '@/hooks/useClients';
import {
  useAutomationScript,
  useCreateAutomationScript,
  useUpdateAutomationScript,
} from '@/hooks/useAutomation';
import { buildCorrelationId } from './automationTasksUtils';
import {
  ScriptContentEditor,
  type ScriptContentEditorHandle,
} from '@/components/script/ScriptContentEditor';
import { languageForScriptType } from '@/components/script/scriptLanguages';
import { validateScriptSyntax } from '@/components/script/scriptValidation';
import {
  resolveLanguageId,
  snippetReadCustomField,
  snippetReadParam,
  snippetSkipSignal,
  snippetWriteCustomField,
} from '@/components/script/scriptSnippets';
import { ScriptParametersEditor } from './components/ScriptParametersEditor';
import { ScriptCustomFieldsHelper } from './components/ScriptCustomFieldsHelper';
import { ScriptTestRunnerPanel } from './components/ScriptTestRunnerPanel';

export const scriptTypeOptions = [
  { value: String(AutomationScriptType.PowerShell), label: 'PowerShell' },
  { value: String(AutomationScriptType.Shell), label: 'Shell' },
  { value: String(AutomationScriptType.Python), label: 'Python' },
  { value: String(AutomationScriptType.Batch), label: 'Batch' },
  { value: String(AutomationScriptType.Custom), label: 'Custom' },
];

type ScriptFormState = {
  clientId: string;
  name: string;
  summary: string;
  scriptType: string;
  version: string;
  content: string;
  parameters: ScriptParameterDefinition[];
  logOutputToAgent: boolean;
  writeOutputToNote: boolean;
  isActive: boolean;
  reason: string;
};

const emptyForm: ScriptFormState = {
  clientId: '',
  name: '',
  summary: '',
  scriptType: String(AutomationScriptType.PowerShell),
  version: '1.0.0',
  content: '',
  parameters: [],
  logOutputToAgent: false,
  writeOutputToNote: false,
  isActive: true,
  reason: '',
};

const SCRIPT_TYPE_OPTION_VALUES = scriptTypeOptions.map((option) => option.value);

function scriptTypeOptionValue(value: unknown): string {
  const text = typeof value === 'number' ? String(value) : String(value ?? '').trim();
  if (SCRIPT_TYPE_OPTION_VALUES.includes(text)) return text;

  const numeric = Number(text);
  if (!Number.isNaN(numeric) && SCRIPT_TYPE_OPTION_VALUES.includes(String(numeric))) {
    return String(numeric);
  }

  const named = Object.entries(AutomationScriptType).find(
    ([name]) => name.toLowerCase() === text.toLowerCase(),
  );
  if (named && SCRIPT_TYPE_OPTION_VALUES.includes(String(named[1]))) return String(named[1]);

  return String(AutomationScriptType.Custom);
}

function formFromDetail(detail: AutomationScriptDetail): ScriptFormState {
  return {
    clientId: detail.clientId ?? '',
    name: detail.name,
    summary: detail.summary,
    scriptType: scriptTypeOptionValue(detail.scriptType),
    version: detail.version,
    content: detail.content,
    parameters: detail.parameters ?? [],
    logOutputToAgent: Boolean(detail.logOutputToAgent),
    writeOutputToNote: Boolean(detail.writeOutputToNote),
    isActive: detail.isActive,
    reason: '',
  };
}

export default function AutomationScriptFormPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const isEdit = Boolean(id);
  const duplicateFrom = (location.state as { duplicateFrom?: AutomationScriptDetail } | null)?.duplicateFrom;
  const detail = useAutomationScript(id ?? '', { refetchOnMount: 'always' });
  const mountedAtRef = useRef(Date.now());
  const backToList = () => navigate('/automation/scripts');
  const awaitingFreshDetail =
    isEdit && detail.isFetching && detail.dataUpdatedAt < mountedAtRef.current;

  if (isEdit && detail.isError) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Editar script"
          description="Não foi possível carregar o script."
          onBack={backToList}
        />
        <ErrorDisplay onRetry={() => detail.refetch()} />
      </div>
    );
  }

  if (isEdit && (detail.isLoading || awaitingFreshDetail || !detail.data)) {
    return (
      <div className="space-y-6">
        <PageHeader title="Editar script" onBack={backToList} />
        <Loading message="Carregando script..." />
      </div>
    );
  }

  const initialForm: ScriptFormState =
    isEdit && detail.data
      ? formFromDetail(detail.data)
      : duplicateFrom
        ? {
            ...formFromDetail(duplicateFrom),
            name: `${duplicateFrom.name} (cópia)`,
          }
        : emptyForm;

  return (
    <ScriptForm
      key={id ?? (duplicateFrom ? `dup-${duplicateFrom.id}` : 'new')}
      editId={id ?? null}
      initial={initialForm}
    />
  );
}

function ScriptForm({ editId, initial }: { editId: string | null; initial: ScriptFormState }) {
  const navigate = useNavigate();
  const clients = useClients();
  const create = useCreateAutomationScript();
  const update = useUpdateAutomationScript();
  const isSaving = create.isPending || update.isPending;
  const [form, setForm] = useState<ScriptFormState>(initial);
  const [activeConfigTab, setActiveConfigTab] = useState<'params' | 'fields' | 'logging'>('params');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const editorRef = useRef<ScriptContentEditorHandle>(null);
  const reasonContainerRef = useRef<HTMLDivElement>(null);

  const savedSnapshotRef = useRef(JSON.stringify(initial));
  const isDirty = JSON.stringify(form) !== savedSnapshotRef.current;
  const dirtyRef = useRef(false);
  dirtyRef.current = isDirty;

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirtyRef.current && currentLocation.pathname !== nextLocation.pathname,
  );

  useEffect(() => {
    if (!isDirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty]);

  const backToList = () => navigate('/automation/scripts');
  const backToSavedList = () => navigate('/automation/scripts', { replace: true });

  const set = <K extends keyof ScriptFormState>(key: K, value: ScriptFormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const languageId = useMemo(() => resolveLanguageId(form.scriptType), [form.scriptType]);

  const clientOptions = [
    { value: '', label: 'Global (todos os clientes)' },
    ...(clients.data ?? []).map((client) => ({ value: client.id, label: client.name })),
  ];

  const insertSnippet = (snippet: string, label: string) => {
    editorRef.current?.insertAtCursor(snippet);
    toast.success(`Snippet "${label}" inserido no editor`);
  };

  const handleSubmit = () => {
    const name = form.name.trim();
    const summary = form.summary.trim();
    const content = form.content.trim();

    if (!name) return toast.error('Nome obrigatório');
    if (name.length > 200) return toast.error('Nome deve ter no máximo 200 caracteres');
    if (!summary) return toast.error('Resumo obrigatório');
    if (summary.length > 2000) return toast.error('Resumo deve ter no máximo 2000 caracteres');
    if (!content) return toast.error('Conteúdo obrigatório');
    if (content.length > 200000) return toast.error('Conteúdo acima do limite');

    const language = languageForScriptType(form.scriptType);
    const syntaxErrors = validateScriptSyntax(form.content, language).filter(
      (issue) => issue.severity === 'error',
    );
    if (syntaxErrors.length) {
      return toast.error(
        `Corrija ${syntaxErrors.length} erro(s) de sintaxe (linha ${syntaxErrors[0].line}): ${syntaxErrors[0].message}`,
      );
    }

    const seenParamNames = new Set<string>();
    for (let i = 0; i < form.parameters.length; i += 1) {
      const p = form.parameters[i];
      const pName = p.name.trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(pName)) {
        setActiveConfigTab('params');
        return toast.error(`Parâmetro #${i + 1}: nome inválido ("${p.name}"). Use letras, números e _.`);
      }
      const lower = pName.toLowerCase();
      if (seenParamNames.has(lower)) {
        setActiveConfigTab('params');
        return toast.error(`Parâmetro duplicado: "${pName}".`);
      }
      seenParamNames.add(lower);
      if (p.type === 'select' && (p.options ?? []).length === 0) {
        setActiveConfigTab('params');
        return toast.error(`Parâmetro "${pName}": informe ao menos uma opção na lista.`);
      }
    }

    const payload: CreateAutomationScriptRequest = {
      clientId: form.clientId || null,
      name,
      summary,
      scriptType: Number(scriptTypeOptionValue(form.scriptType)) as AutomationScriptType,
      version: form.version.trim() || '1.0.0',
      content,
      parameters: form.parameters,
      logOutputToAgent: form.logOutputToAgent,
      writeOutputToNote: form.writeOutputToNote,
      isActive: form.isActive,
    };

    const savedSnapshot = JSON.stringify(form);
    const onSuccess = (message: string) => {
      savedSnapshotRef.current = savedSnapshot;
      dirtyRef.current = false;
      toast.success(message);
      backToSavedList();
    };
    const onError = (error: unknown) =>
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : editId
            ? 'Falha ao atualizar script'
            : 'Falha ao criar script',
      );

    if (editId) {
      const reason = form.reason.trim();
      const focusReasonField = (message: string) => {
        setReasonError(message);
        reasonContainerRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        reasonContainerRef.current?.querySelector('textarea')?.focus();
        return toast.error(message);
      };
      if (!reason) {
        return focusReasonField('Informe o motivo da alteração para registrar na auditoria.');
      }
      if (reason.length > 2000) {
        return focusReasonField('O motivo da alteração deve ter no máximo 2000 caracteres.');
      }
      setReasonError(null);

      const updatePayload: UpdateAutomationScriptRequest = { ...payload, reason };
      update.mutate(
        {
          id: editId,
          data: updatePayload,
          correlationId: buildCorrelationId('script-update'),
        },
        { onSuccess: () => onSuccess('Script atualizado'), onError },
      );
      return;
    }

    create.mutate(
      {
        data: payload,
        correlationId: buildCorrelationId('script-create'),
      },
      { onSuccess: () => onSuccess('Script criado'), onError },
    );
  };

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        handleSubmit();
      }}
    >
      <PageHeader
        title={editId ? 'Editar script' : 'Novo script'}
        description="Configure parâmetros, integre campos customizados, defina logs e teste ao vivo em um agente antes de salvar."
        onBack={backToList}
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader
              title="Identificação"
              subtitle="Escopo, linguagem e descrição exibida no catálogo e nas tarefas."
            />
            <div className="grid gap-3 md:grid-cols-2">
              <Select
                label="Cliente"
                options={clientOptions}
                value={form.clientId}
                disabled={Boolean(editId)}
                onChange={(event) => set('clientId', event.target.value)}
                hint={
                  editId
                    ? 'O escopo não muda em um script existente.'
                    : 'Global = disponível para todos os clientes.'
                }
              />
              <Select
                label="Status"
                options={[
                  { value: 'true', label: 'Ativo' },
                  { value: 'false', label: 'Inativo' },
                ]}
                value={String(form.isActive)}
                onChange={(event) => set('isActive', event.target.value === 'true')}
                hint="Scripts inativos não são executados pelos agentes."
              />
              <Input
                label="Nome *"
                value={form.name}
                onChange={(event) => set('name', event.target.value)}
                hint="Até 200 caracteres."
              />
              <div className="grid grid-cols-2 gap-3">
                <Select
                  label="Linguagem"
                  options={scriptTypeOptions}
                  value={form.scriptType}
                  onChange={(event) => set('scriptType', event.target.value)}
                />
                <Input
                  label="Versão"
                  value={form.version}
                  onChange={(event) => set('version', event.target.value)}
                />
              </div>
              <div className="md:col-span-2">
                <TextArea
                  label="Resumo *"
                  rows={2}
                  value={form.summary}
                  onChange={(event) => set('summary', event.target.value)}
                  hint="Obrigatório (até 2000 caracteres)."
                />
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Código do script"
              subtitle="Use os atalhos abaixo para inserir leitura de parâmetros, campos customizados ou sinal de skip."
            />
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface-light/60 px-3 py-2 text-xs">
              <span className="font-medium text-muted">Inserção rápida:</span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setActiveConfigTab('params')}
              >
                <Icon name="tune" className="h-3.5 w-3.5" /> Parâmetros ({form.parameters.length})
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setActiveConfigTab('fields')}
              >
                <Icon name="code" className="h-3.5 w-3.5" /> Campos customizados
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => insertSnippet(snippetSkipSignal(languageId), 'MDZ_SKIP')}
              >
                <Icon name="play_arrow" className="h-3.5 w-3.5" /> Sinal MDZ_SKIP
              </Button>
            </div>
            <ScriptContentEditor
              ref={editorRef}
              label="Conteúdo do script *"
              scriptType={form.scriptType}
              value={form.content}
              onChange={(content) => set('content', content)}
              heightPx={340}
              hint="Sintaxe validada antes de salvar; erros de sintaxe bloqueiam o envio."
            />
          </Card>

          <Card>
            <div className="mb-4 flex flex-wrap gap-1 border-b border-border pb-3">
              <button
                type="button"
                onClick={() => setActiveConfigTab('params')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  activeConfigTab === 'params'
                    ? 'bg-primary text-white'
                    : 'text-muted hover:bg-surface-hover hover:text-foreground'
                }`}
              >
                <Icon name="tune" className="h-4 w-4" />
                Parâmetros
                <Badge color={activeConfigTab === 'params' ? 'slate' : 'primary'}>
                  {form.parameters.length}
                </Badge>
              </button>
              <button
                type="button"
                onClick={() => setActiveConfigTab('fields')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  activeConfigTab === 'fields'
                    ? 'bg-primary text-white'
                    : 'text-muted hover:bg-surface-hover hover:text-foreground'
                }`}
              >
                <Icon name="code" className="h-4 w-4" />
                Campos Customizados
              </button>
              <button
                type="button"
                onClick={() => setActiveConfigTab('logging')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  activeConfigTab === 'logging'
                    ? 'bg-primary text-white'
                    : 'text-muted hover:bg-surface-hover hover:text-foreground'
                }`}
              >
                <Icon name="article" className="h-4 w-4" />
                Saída e Logs
              </button>
            </div>

            {activeConfigTab === 'params' && (
              <ScriptParametersEditor
                parameters={form.parameters}
                onChange={(parameters) => set('parameters', parameters)}
                onInsertSnippet={(param) =>
                  insertSnippet(snippetReadParam(param.name, param.type, languageId), param.name)
                }
              />
            )}

            {activeConfigTab === 'fields' && (
              <ScriptCustomFieldsHelper
                scriptId={editId ?? undefined}
                scriptName={form.name}
                scriptContent={form.content}
                onInsertRead={(field) =>
                  insertSnippet(snippetReadCustomField(field.name, languageId), `ler ${field.name}`)
                }
                onInsertWrite={(field) =>
                  insertSnippet(
                    snippetWriteCustomField(field.name, field.dataType, languageId),
                    `gravar ${field.name}`,
                  )
                }
              />
            )}

            {activeConfigTab === 'logging' && (
              <div className="space-y-3">
                <p className="text-xs text-muted">
                  Toda execução já fica registrada no histórico de execuções do script e da automação.
                  Ative as opções abaixo para replicar a saída também no detalhe do agente:
                </p>

                <div className="rounded-lg border border-border bg-surface-light/60 px-3 py-2 text-xs text-muted">
                  <span className="font-medium text-foreground">Contexto de execução:</span> na instalação
                  padrão, o serviço DiscoveryAgent executa scripts como{' '}
                  <code className="font-mono">NT AUTHORITY\SYSTEM</code> (LocalSystem, sessão 0), com privilégios
                  administrativos de máquina. Não é executado como o usuário logado.
                </div>

                <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-surface-light/60 p-3">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
                    checked={form.logOutputToAgent}
                    onChange={(e) => set('logOutputToAgent', e.target.checked)}
                  />
                  <div>
                    <p className="text-sm font-medium text-foreground">
                      Registrar saída na aba Logs do agente
                    </p>
                    <p className="text-xs text-muted">
                      Cria automaticamente uma entrada de log (<span className="font-mono">Automation</span>) vinculada ao agente sempre que este script concluir.
                    </p>
                  </div>
                </label>

                <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-surface-light/60 p-3">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
                    checked={form.writeOutputToNote}
                    onChange={(e) => set('writeOutputToNote', e.target.checked)}
                  />
                  <div>
                    <p className="text-sm font-medium text-foreground">
                      Gravar saída como Nota no agente
                    </p>
                    <p className="text-xs text-muted">
                      Publica um resumo da execução (exit code, erro e saída) na aba Notas do agente.
                    </p>
                  </div>
                </label>
              </div>
            )}
          </Card>

          {editId && (
            <div ref={reasonContainerRef}>
              <Card>
                <CardHeader
                  title="Registro de auditoria"
                  subtitle="Documente o motivo desta alteração para histórico e rastreabilidade."
                />
                <TextArea
                  label="Motivo da alteração *"
                  rows={2}
                  value={form.reason}
                  error={reasonError ?? undefined}
                  onChange={(event) => {
                    set('reason', event.target.value);
                    if (reasonError) setReasonError(null);
                  }}
                  placeholder="Descreva o que foi alterado e por quê (ex.: corrigido parsing de ID do AnyDesk)"
                  hint="Obrigatório na edição — fica registrado na trilha de auditoria do script."
                />
              </Card>
            </div>
          )}
        </div>

        <div className="xl:sticky xl:top-6 xl:self-start">
          <ScriptTestRunnerPanel
            scriptId={editId ?? undefined}
            scriptName={form.name}
            scriptType={form.scriptType}
            content={form.content}
            parameters={form.parameters}
            defaultClientId={form.clientId}
          />
        </div>
      </div>

      <FormActionDock
        label="Ações do script"
        status={isSaving ? 'saving' : isDirty ? 'dirty' : 'clean'}
      >
        <Button type="button" variant="ghost" onClick={backToList}>
          Cancelar
        </Button>
        <Button type="submit" loading={isSaving}>
          <Icon name="save" className="h-4 w-4" /> {editId ? 'Salvar' : 'Criar'}
        </Button>
      </FormActionDock>

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="Descartar alterações?"
        message="Há alterações não salvas neste script. Se sair agora, elas serão perdidas."
        confirmLabel="Descartar e sair"
        cancelLabel="Continuar editando"
        tone="danger"
        onConfirm={() => blocker.proceed?.()}
        onClose={() => blocker.reset?.()}
      />
    </form>
  );
}
