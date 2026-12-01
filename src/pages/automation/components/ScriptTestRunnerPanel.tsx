import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Badge, Button, Card, CardHeader, Icon, Select } from '@/components/ui';
import {
  AutomationScriptType,
  type ScriptParameterDefinition,
  type ScriptTestFieldWritePreview,
} from '@/api';
import { useClients } from '@/hooks/useClients';
import { useSites } from '@/hooks/useSites';
import { useAgentsBySite } from '@/hooks/useAgents';
import { useScriptTestResult, useTestAutomationScript } from '@/hooks/useAutomation';
import { languageForScriptType } from '@/components/script/scriptLanguages';
import { validateScriptSyntax } from '@/components/script/scriptValidation';
import { normalizeScriptTypeNumber } from '../automationScriptUtils';
import {
  ScriptParameterInputs,
  buildDefaultParamValues,
  toParameterPayload,
} from './ScriptParameterInputs';

export interface ScriptTestRunnerPanelProps {
  scriptId?: string;
  scriptName: string;
  scriptType: AutomationScriptType | string | number;
  content: string;
  parameters: ScriptParameterDefinition[];
  defaultClientId?: string;
}

const WRITE_STATUS_META: Record<
  ScriptTestFieldWritePreview['status'],
  { label: string; color: 'accent' | 'success' | 'danger' | 'warning' }
> = {
  simulated: { label: 'Simulado', color: 'accent' },
  applied: { label: 'Aplicado', color: 'success' },
  denied: { label: 'Bloqueado', color: 'danger' },
  unknown_field: { label: 'Desconhecido', color: 'warning' },
};

function formatPreviewValue(val: unknown): string {
  if (val === null || val === undefined) return '—';
  if (typeof val === 'string') return val;
  return JSON.stringify(val);
}

export function ScriptTestRunnerPanel({
  scriptId,
  scriptName,
  scriptType,
  content,
  parameters,
  defaultClientId = '',
}: ScriptTestRunnerPanelProps) {
  const clients = useClients();
  const [clientId, setClientId] = useState(defaultClientId);
  const [siteId, setSiteId] = useState('');
  const [agentId, setAgentId] = useState('');
  const [dryRun, setDryRun] = useState(true);
  const [paramValues, setParamValues] = useState<Record<string, string>>(() =>
    buildDefaultParamValues(parameters),
  );
  const [activeCommandId, setActiveCommandId] = useState<string | null>(null);
  const [debugTab, setDebugTab] = useState<'stdout' | 'writes' | 'fields'>('stdout');

  useEffect(() => {
    if (defaultClientId && !clientId) {
      setClientId(defaultClientId);
    }
  }, [defaultClientId, clientId]);

  useEffect(() => {
    setParamValues((prev) => buildDefaultParamValues(parameters, prev));
  }, [parameters]);

  const sites = useSites(clientId);
  const agents = useAgentsBySite(siteId);
  const testMutation = useTestAutomationScript();
  const testResult = useScriptTestResult(activeCommandId, scriptId);

  const selectedAgent = useMemo(
    () => (agents.data ?? []).find((a) => a.id === agentId),
    [agents.data, agentId],
  );

  const clientOptions = [
    { value: '', label: 'Selecione um cliente...' },
    ...(clients.data ?? []).map((c) => ({ value: c.id, label: c.name })),
  ];
  const siteOptions = [
    { value: '', label: clientId ? 'Selecione um site...' : 'Escolha um cliente antes' },
    ...(sites.data ?? []).map((s) => ({ value: s.id, label: s.name })),
  ];
  const agentOptions = [
    { value: '', label: siteId ? 'Selecione um agente...' : 'Escolha um site antes' },
    ...(agents.data ?? []).map((a) => ({
      value: a.id,
      label: `${a.hostname}${a.isOnline ? ' (Online)' : ' (Offline)'}`,
    })),
  ];

  const handleRunTest = async () => {
    if (!agentId) {
      toast.error('Selecione um agente para testar');
      return;
    }
    if (!content.trim()) {
      toast.error('Informe o conteúdo do script antes de testar');
      return;
    }

    const language = languageForScriptType(scriptType);
    const syntaxErrors = validateScriptSyntax(content, language).filter(
      (issue) => issue.severity === 'error',
    );
    if (syntaxErrors.length > 0) {
      toast.error(`Corrija os erros de sintaxe (linha ${syntaxErrors[0].line}) antes de testar`);
      return;
    }

    const { payload, missingRequired } = toParameterPayload(parameters, paramValues);
    if (missingRequired.length > 0) {
      toast.error(`Preencha os parâmetros obrigatórios: ${missingRequired.join(', ')}`);
      return;
    }

    try {
      const dispatch = await testMutation.mutateAsync({
        agentId,
        scriptId: scriptId || null,
        name: scriptName.trim() || 'script-test',
        scriptType: normalizeScriptTypeNumber(scriptType),
        content,
        parameterDefinitions: parameters,
        parameters: payload,
        dryRun,
        timeoutSeconds: 120,
      });
      setActiveCommandId(dispatch.commandId);
      setDebugTab('stdout');
      toast.success(
        dryRun
          ? 'Teste em simulação enviado ao agente'
          : 'Teste real enviado ao agente',
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao disparar teste do script');
    }
  };

  const result = testResult.data;
  const isWaiting = Boolean(activeCommandId && !testResult.isError && (!result || !result.isCompleted));

  return (
    <Card className="space-y-4">
      <CardHeader
        title="Testar & Debugar"
        subtitle="Execute o rascunho atual em um agente antes de salvar e inspecione saída e campos."
      />

      <div className="space-y-3">
        <Select
          label="Cliente (teste)"
          options={clientOptions}
          value={clientId}
          onChange={(e) => {
            setClientId(e.target.value);
            setSiteId('');
            setAgentId('');
          }}
        />
        <Select
          label="Site (teste)"
          options={siteOptions}
          value={siteId}
          disabled={!clientId}
          onChange={(e) => {
            setSiteId(e.target.value);
            setAgentId('');
          }}
        />
        <div className="space-y-1">
          <Select
            label="Agente de teste"
            options={agentOptions}
            value={agentId}
            disabled={!siteId}
            onChange={(e) => setAgentId(e.target.value)}
          />
          {selectedAgent && (
            <div className="flex items-center gap-2 pt-0.5 text-xs">
              <Badge color={selectedAgent.isOnline ? 'success' : 'warning'}>
                {selectedAgent.isOnline ? 'Online' : 'Offline'}
              </Badge>
              {!selectedAgent.isOnline && (
                <span className="text-warning">
                  Agente offline: o teste ficará aguardando reconexão.
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {parameters.length > 0 && (
        <div className="space-y-2 rounded-xl border border-border bg-surface-light/50 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
            Parâmetros para o teste
          </p>
          <ScriptParameterInputs
            definitions={parameters}
            values={paramValues}
            onChange={(name, value) =>
              setParamValues((prev) => ({ ...prev, [name]: value }))
            }
          />
        </div>
      )}

      <div className="rounded-xl border border-border bg-surface-light/60 p-3">
        <label className="flex cursor-pointer items-start gap-2.5 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
            checked={dryRun}
            onChange={(e) => setDryRun(e.target.checked)}
          />
          <span>
            <span className="font-medium text-foreground">Modo Simulação (Dry-Run)</span>
            <span className="mt-0.5 block text-xs text-muted">
              {dryRun
                ? 'Lê os campos reais do agente, mas intercepta gravações MDZ_COLLECT e mostra apenas o preview.'
                : 'Atenção: gravações MDZ_COLLECT serão aplicadas de verdade nos campos do agente.'}
            </span>
          </span>
        </label>
      </div>

      <Button
        type="button"
        variant={dryRun ? 'primary' : 'danger'}
        className="w-full"
        loading={testMutation.isPending || isWaiting}
        disabled={!agentId || !content.trim()}
        onClick={handleRunTest}
      >
        <Icon name="bug_report" className="h-4 w-4" />
        {isWaiting
          ? 'Aguardando retorno do agente...'
          : dryRun
            ? 'Testar no agente (simulação)'
            : 'Executar teste REAL (grava campos)'}
      </Button>

      {activeCommandId && (
        <div className="space-y-3 rounded-xl border border-border bg-surface p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {testResult.isError ? (
                <Badge color="danger">Erro ao consultar</Badge>
              ) : isWaiting ? (
                <Badge color="accent">Executando...</Badge>
              ) : result?.exitCode === 0 ? (
                <Badge color="success">Sucesso (exit 0)</Badge>
              ) : (
                <Badge color="danger">Falha (exit {result?.exitCode ?? '?'})</Badge>
              )}
              {result && (
                <Badge color={result.dryRun ? 'accent' : 'warning'}>
                  {result.dryRun ? 'Simulação' : 'Real'}
                </Badge>
              )}
              {result?.durationMs !== null && result?.durationMs !== undefined && (
                <span className="text-xs text-muted">{result.durationMs} ms</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {result?.stdout && (
                <button
                  type="button"
                  className="text-xs text-primary hover:underline"
                  onClick={() => {
                    navigator.clipboard?.writeText(result.stdout ?? '');
                    toast.success('Saída copiada');
                  }}
                >
                  Copiar saída
                </button>
              )}
              <button
                type="button"
                className="text-xs text-muted hover:text-foreground"
                onClick={() => setActiveCommandId(null)}
              >
                Limpar
              </button>
            </div>
          </div>

          {testResult.isError && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-danger/40 bg-danger/10 p-2 text-xs text-danger">
              <span>Não foi possível obter o resultado do teste.</span>
              <button
                type="button"
                className="font-medium underline"
                onClick={() => testResult.refetch()}
              >
                Tentar novamente
              </button>
            </div>
          )}

          <div className="flex gap-1 rounded-lg border border-border bg-surface-light p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setDebugTab('stdout')}
              className={`flex-1 rounded-md px-2 py-1 font-medium transition-colors ${
                debugTab === 'stdout' ? 'bg-primary text-white' : 'text-muted hover:text-foreground'
              }`}
            >
              Saída
            </button>
            <button
              type="button"
              onClick={() => setDebugTab('writes')}
              className={`flex-1 rounded-md px-2 py-1 font-medium transition-colors ${
                debugTab === 'writes' ? 'bg-primary text-white' : 'text-muted hover:text-foreground'
              }`}
            >
              Gravações ({result?.fieldWrites.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setDebugTab('fields')}
              className={`flex-1 rounded-md px-2 py-1 font-medium transition-colors ${
                debugTab === 'fields' ? 'bg-primary text-white' : 'text-muted hover:text-foreground'
              }`}
            >
              Campos lidos
            </button>
          </div>

          {debugTab === 'stdout' && (
            <div className="space-y-2">
              {result?.errorMessage && (
                <div className="rounded-lg border border-danger/40 bg-danger/10 p-2 text-xs text-danger">
                  {result.errorMessage}
                </div>
              )}
              <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-background/60 p-2.5 font-mono text-xs text-foreground">
                {isWaiting
                  ? 'Aguardando resposta do agente...'
                  : result?.stdout?.trim() || '(sem saída no stdout)'}
              </pre>
            </div>
          )}

          {debugTab === 'writes' && (
            <div className="space-y-2">
              {!result || result.fieldWrites.length === 0 ? (
                <p className="text-xs text-muted">
                  Nenhuma linha <span className="font-mono">MDZ_COLLECT:</span> emitida neste teste.
                </p>
              ) : (
                <div className="space-y-2">
                  {result.fieldWrites.map((w, idx) => {
                    const meta = WRITE_STATUS_META[w.status] ?? WRITE_STATUS_META.simulated;
                    return (
                      <div
                        key={`${w.fieldName}-${idx}`}
                        className="space-y-1 rounded-lg border border-border bg-surface-light/70 p-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-foreground">
                            {w.fieldLabel || w.fieldName}{' '}
                            <span className="font-mono text-[11px] text-muted">({w.fieldName})</span>
                          </span>
                          <Badge color={meta.color}>{meta.label}</Badge>
                        </div>
                        <div className="grid grid-cols-2 gap-2 rounded bg-surface p-1.5 font-mono text-[11px]">
                          <div>
                            <span className="block text-[10px] text-muted">Atual</span>
                            <span className="break-all text-foreground">{formatPreviewValue(w.currentValue)}</span>
                          </div>
                          <div>
                            <span className="block text-[10px] text-muted">Novo</span>
                            <span className="break-all text-primary">{formatPreviewValue(w.proposedValue)}</span>
                          </div>
                        </div>
                        {w.reason && <p className="text-[11px] text-muted">{w.reason}</p>}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {debugTab === 'fields' && (
            <pre className="max-h-60 overflow-auto rounded-lg border border-border bg-background/60 p-2.5 font-mono text-xs text-foreground">
              {result?.customFieldsRead && Object.keys(result.customFieldsRead).length > 0
                ? JSON.stringify(result.customFieldsRead, null, 2)
                : '(nenhum campo customizado visível para este script)'}
            </pre>
          )}
        </div>
      )}
    </Card>
  );
}
