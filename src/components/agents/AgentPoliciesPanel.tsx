import { formatDateTime } from '@/utils/format';
import { useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import toast from 'react-hot-toast';
import {
  Icon,
  Badge,
  Button,
  ContextMenu,
  DataTable,
  EmptyState,
  Input,
  Loading,
  Modal,
  type Column,
  type ContextMenuItem,
} from '@/components/ui';
import {
  AppApprovalScopeType,
  AppInstallationType,
  AutomationExecutionStatus,
  AutomationNotificationMode,
  type AgentAutomationPolicyPreview,
  type AgentAutomationTaskPolicy,
} from '@/api';
import type { P2pPreloadPackageInput } from '@/api/p2p';
import {
  actionDisplayLabel,
  describeCron,
  installationTypeLabel,
  isToastNotificationMode,
  normalizeScopeType,
  notificationModeFromTask,
  notificationModeLabel,
  toastTimingLabel,
} from '@/pages/automation/automationTasksUtils';

function scopeTypeLabel(value: unknown): string {
  switch (normalizeScopeType(value)) {
    case AppApprovalScopeType.Global:
      return 'Global';
    case AppApprovalScopeType.Client:
      return 'Cliente';
    case AppApprovalScopeType.Site:
      return 'Site';
    case AppApprovalScopeType.Agent:
      return 'Agente';
    default:
      return String(value ?? '—');
  }
}

function actionTarget(policy: AgentAutomationTaskPolicy): string {
  if (policy.packageId) {
    const kind = policy.installationType
      ? ` (${installationTypeLabel(policy.installationType)})`
      : '';
    return `${policy.packageId}${kind}`;
  }
  if (policy.script) return `${policy.script.name} v${policy.script.version}`;
  if (policy.scriptId) return policy.scriptId;
  if (policy.commandPayload) return policy.commandPayload;
  return '—';
}

function copyableTarget(policy: AgentAutomationTaskPolicy): string | null {
  if (policy.packageId) return policy.packageId;
  if (policy.commandPayload) return policy.commandPayload;
  if (policy.script?.name) return `${policy.script.name} v${policy.script.version}`;
  if (policy.scriptId) return policy.scriptId;
  return null;
}

function normalizeInstallTypeKind(value: unknown): 'winget' | 'custom' {
  if (value === AppInstallationType.Custom || String(value).toLowerCase() === 'custom') {
    return 'custom';
  }
  return 'winget';
}

function campaignScopeLabel(value: string | null | undefined): string {
  switch ((value ?? '').trim().toLowerCase()) {
    case 'global':
      return 'Global';
    case 'client':
      return 'Cliente';
    case 'site':
      return 'Site';
    case 'agents':
      return 'Seleção';
    default:
      return value ?? '';
  }
}

function isInternalControlArtifact(name: string | null | undefined): boolean {
  const n = (name ?? '').trim().toLowerCase();
  if (!n) return false;
  return (
    n.startsWith('selfupdate-') ||
    n.startsWith('pending-install') ||
    n.endsWith('.json') ||
    n.endsWith('.meta') ||
    n.endsWith('.pin')
  );
}

function isFailedStatus(status: AgentAutomationTaskPolicy['lastExecutionStatus']): boolean {
  if (status === undefined || status === null) return false;
  return (
    status === AutomationExecutionStatus.Failed ||
    String(status).toLowerCase() === 'failed'
  );
}

function lastExecutionMeta(
  status: AgentAutomationTaskPolicy['lastExecutionStatus'],
): { label: string; color: 'success' | 'danger' | 'warning' | 'primary' | 'slate' } | null {
  if (status === undefined || status === null) return null;
  const s = String(status).toLowerCase();
  if (status === AutomationExecutionStatus.Completed || s === 'completed') {
    return { label: 'Concluída', color: 'success' };
  }
  if (status === AutomationExecutionStatus.Failed || s === 'failed') {
    return { label: 'Falhou', color: 'danger' };
  }
  if (status === AutomationExecutionStatus.Acknowledged || s === 'acknowledged') {
    return { label: 'Em andamento', color: 'primary' };
  }
  if (status === AutomationExecutionStatus.Dispatched || s === 'dispatched') {
    return { label: 'Enviada', color: 'warning' };
  }
  if (status === AutomationExecutionStatus.Cancelled || s === 'cancelled') {
    return { label: 'Cancelada', color: 'slate' };
  }
  return null;
}

/** Resumo dos gatilhos: o que faz a política rodar no agent. */
function triggerSummary(policy: AgentAutomationTaskPolicy): string {
  const parts: string[] = [];
  if (policy.triggerImmediate) parts.push('Imediato');
  if (policy.triggerRecurring) parts.push('Recorrente');
  if (policy.triggerOnUserLogin) parts.push('No logon');
  if (policy.triggerOnAgentCheckIn) parts.push('No check-in do agent');
  if (policy.scheduleCron) parts.push(describeCron(policy.scheduleCron));
  return parts.length > 0 ? parts.join(' · ') : 'Somente sob demanda (run-now)';
}

function shortFingerprint(value: string | null | undefined): string {
  const raw = (value ?? '').trim();
  return raw.length > 12 ? `${raw.slice(0, 12)}…` : raw || '—';
}

/** Linha rótulo/valor usada no card/modal de detalhes da política. */
function DetailItem({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className='min-w-0 rounded-lg border border-border bg-surface-light px-3 py-2'>
      <p className='text-[11px] uppercase tracking-wide text-muted'>{label}</p>
      <p
        className='mt-0.5 truncate text-sm text-foreground'
        title={typeof value === 'string' ? value : undefined}
      >
        {value}
      </p>
    </div>
  );
}

interface AgentPoliciesPanelProps {
  /**
   * Permissão Automation.View. Sem ela o painel explica a restrição em vez de
   * disparar a consulta (que retornaria 403) e mostrar "nenhuma política".
   */
  canView: boolean;
  /** Permissão Automation.Execute — habilita o "Forçar sincronização". */
  canForceSync: boolean;
  policies: AgentAutomationPolicyPreview | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  isRefreshing: boolean;
  onRefresh: () => void;
  isForcing: boolean;
  onForceSync: () => void;
  /** Estado online do agente (avisa quando comandos vão para a fila). */
  agentOnline?: boolean;
  /** True quando o agente é Linux (exibe nota sobre isolamento de políticas Windows). */
  isLinux?: boolean;
  /** Permissão Automation.Execute — habilita "Executar agora" e "Pré-carga P2P". */
  canExecute?: boolean;
  onRunPolicyNow?: (policy: AgentAutomationTaskPolicy) => Promise<void> | void;
  runningTaskId?: string | null;
  onPreloadPackages?: (packages: P2pPreloadPackageInput[]) => Promise<void> | void;
  preloadingKey?: string | null;
  onPinPreloadPackage?: (pkg: P2pPreloadPackageInput, pin: boolean) => Promise<void> | void;
  onRunBatchPolicies?: (mode: 'all' | 'failed', taskIds: string[]) => Promise<void> | void;
  isRunningBatch?: boolean;
  onOpenPreloadModal?: () => void;
  onOpenCampaigns?: () => void;
  onOpenTaskInAutomation?: (taskId: string) => void;
}

/**
 * Aba "Políticas": mostra exatamente o conjunto de políticas de automação que o
 * agent recebe no policy-sync (escopo global/cliente/site/agente com filtros de
 * tag), permite inspecionar detalhes, disparar execução imediata (run-now) e
 * gerenciar a pré-carga P2P de instaladores.
 */
export default function AgentPoliciesPanel({
  canView,
  canForceSync,
  policies,
  isLoading,
  isError,
  onRetry,
  isRefreshing,
  onRefresh,
  isForcing,
  onForceSync,
  agentOnline = true,
  isLinux = false,
  canExecute = false,
  onRunPolicyNow,
  runningTaskId = null,
  onPreloadPackages,
  preloadingKey = null,
  onPinPreloadPackage,
  onRunBatchPolicies,
  isRunningBatch = false,
  onOpenPreloadModal,
  onOpenCampaigns,
  onOpenTaskInAutomation,
}: AgentPoliciesPanelProps) {
  const [search, setSearch] = useState('');
  const [menu, setMenu] = useState<{ x: number; y: number; policy: AgentAutomationTaskPolicy } | null>(null);
  const [detailsPolicy, setDetailsPolicy] = useState<AgentAutomationTaskPolicy | null>(null);
  const [confirmRunPolicy, setConfirmRunPolicy] = useState<AgentAutomationTaskPolicy | null>(null);
  const [confirmBatchMode, setConfirmBatchMode] = useState<'all' | 'failed' | null>(null);

  const tasks = useMemo(() => policies?.tasks ?? [], [policies?.tasks]);
  const failedTasks = useMemo(
    () => tasks.filter((t) => isFailedStatus(t.lastExecutionStatus)),
    [tasks],
  );
  const preload = policies?.preloadPackages ?? [];
  const cachedArtifacts = policies?.cachedArtifacts ?? [];
  const executeEnabled = canExecute || canForceSync;

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tasks;
    return tasks.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.description ?? '').toLowerCase().includes(q) ||
        (p.packageId ?? '').toLowerCase().includes(q) ||
        (p.script?.name ?? '').toLowerCase().includes(q) ||
        (p.commandPayload ?? '').toLowerCase().includes(q),
    );
  }, [tasks, search]);

  const openMenu = (event: MouseEvent<HTMLElement>, policy: AgentAutomationTaskPolicy) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({ x: event.clientX, y: event.clientY, policy });
  };

  const handleConfirmRunNow = async () => {
    if (!confirmRunPolicy || !onRunPolicyNow) return;
    const target = confirmRunPolicy;
    await onRunPolicyNow(target);
    setConfirmRunPolicy(null);
  };

  const renderDetails = (policy: AgentAutomationTaskPolicy, extended = false) => {
    // Modo efetivo: payload antigo sem notificationMode cai em requiresApproval
    // (Prompt) ou Silent — sem isso um Toast aparecia como "Silencioso".
    const mode = notificationModeFromTask(policy.notificationMode, policy.requiresApproval);
    const isPromptMode = mode === AutomationNotificationMode.Prompt;
    return (
      <div className='space-y-3'>
        <div className='flex items-start justify-between gap-3'>
          <div className='min-w-0'>
            <p className='truncate text-sm font-semibold text-foreground'>{policy.name}</p>
            {policy.description ? (
              <p className='mt-0.5 text-xs text-muted'>{policy.description}</p>
            ) : null}
          </div>
          <Badge color='primary'>{scopeTypeLabel(policy.scopeType)}</Badge>
        </div>

        <div className='grid gap-2 sm:grid-cols-2'>
          <DetailItem label='Ação' value={actionDisplayLabel(policy.actionType)} />
          <DetailItem label='Alvo' value={actionTarget(policy)} />
          <DetailItem label='Gatilhos' value={triggerSummary(policy)} />
          <DetailItem label='Notificação' value={notificationModeLabel(mode)} />
          {isToastNotificationMode(mode) ? (
            <DetailItem label='Momento do toast' value={toastTimingLabel(policy.toastTiming)} />
          ) : null}
          {isPromptMode ? (
            <>
              <DetailItem label='Permite adiar' value={policy.allowDefer ? 'Sim' : 'Não'} />
              <DetailItem label='Tempo de resposta' value={`${policy.promptTimeoutSeconds}s`} />
              <DetailItem
                label='Fecha processos'
                value={policy.closeProcesses.length > 0 ? policy.closeProcesses.join(', ') : '—'}
              />
            </>
          ) : null}
          {extended ? (
            <>
              <DetailItem
                label='Janela de manutenção'
                value={policy.taskRespectMaintenanceWindow ? 'Respeita janela do agent' : 'Executa fora da janela'}
              />
              <DetailItem label='Ordem de execução' value={String(policy.executionOrder ?? 0)} />
              <DetailItem
                label='Gravar saída em nota'
                value={policy.writeOutputToNote ? 'Sim' : 'Não'}
              />
            </>
          ) : null}
          <DetailItem
            label='Inclui tags'
            value={policy.includeTags.length > 0 ? policy.includeTags.join(', ') : 'Todas'}
          />
          <DetailItem
            label='Exclui tags'
            value={policy.excludeTags.length > 0 ? policy.excludeTags.join(', ') : '—'}
          />
          <DetailItem label='Atualizada em' value={formatDateTime(policy.lastUpdatedAt)} />
        </div>

        {policy.script ? (
          <div className='min-w-0 rounded-lg border border-border bg-surface-light px-3 py-2'>
            <p className='text-[11px] uppercase tracking-wide text-muted'>Script</p>
            <p className='mt-0.5 truncate text-sm text-foreground'>
              {policy.script.name} v{policy.script.version}
            </p>
            {policy.script.summary ? (
              <p className='mt-0.5 text-xs text-muted'>{policy.script.summary}</p>
            ) : null}
          </div>
        ) : null}

        {policy.commandPayload ? (
          <div className='min-w-0 rounded-lg border border-border bg-surface-light px-3 py-2'>
            <p className='text-[11px] uppercase tracking-wide text-muted'>Comando</p>
            <p className='mt-0.5 break-all font-mono text-xs text-muted-foreground'>
              {policy.commandPayload}
            </p>
          </div>
        ) : null}
      </div>
    );
  };

  const menuItems: ContextMenuItem[] = useMemo(() => {
    if (!menu) return [];
    const policy = menu.policy;
    const target = copyableTarget(policy);
    const items: ContextMenuItem[] = [
      {
        key: 'details',
        label: 'Ver detalhes',
        icon: <Icon name='visibility' className='h-4 w-4' />,
        onClick: () => setDetailsPolicy(policy),
      },
    ];

    if (onRunPolicyNow) {
      items.push({
        key: 'run-now',
        label: 'Executar agora neste agent',
        icon: <Icon name='play_arrow' className='h-4 w-4' />,
        disabled: !executeEnabled || runningTaskId === policy.taskId,
        hint: !executeEnabled ? 'Sem permissão' : !agentOnline ? 'Irá para fila' : undefined,
        onClick: () => setConfirmRunPolicy(policy),
      });
    }

    if (policy.packageId && onPreloadPackages) {
      items.push({
        key: 'preload',
        label: 'Pré-carregar pacote via P2P',
        icon: <Icon name='download' className='h-4 w-4' />,
        disabled: !executeEnabled,
        onClick: () => {
          void onPreloadPackages([
            {
              packageId: policy.packageId!,
              actionType: String(policy.actionType),
              installationType: normalizeInstallTypeKind(policy.installationType),
            },
          ]);
        },
      });
    }

    if (onOpenTaskInAutomation) {
      items.push({
        key: 'open-task',
        label: 'Abrir política em Automação',
        icon: <Icon name='open_in_new' className='h-4 w-4' />,
        separatorBefore: true,
        onClick: () => onOpenTaskInAutomation(policy.taskId),
      });
    }

    if (target) {
      items.push({
        key: 'copy-target',
        label: 'Copiar alvo',
        icon: <Icon name='content_copy' className='h-4 w-4' />,
        separatorBefore: !onOpenTaskInAutomation,
        onClick: () => {
          void navigator.clipboard?.writeText(target);
          toast.success('Alvo copiado.');
        },
      });
    }

    return items;
  }, [menu, onRunPolicyNow, executeEnabled, runningTaskId, agentOnline, onPreloadPackages, onOpenTaskInAutomation]);

  const columns: Column<AgentAutomationTaskPolicy>[] = useMemo(
    () => [
      {
        key: 'name',
        header: 'Política',
        width: '36%',
        render: (policy) => {
          const execMeta = lastExecutionMeta(policy.lastExecutionStatus);
          return (
            <div className='min-w-0'>
              <div className='flex items-center gap-1.5'>
                <p className='truncate font-medium text-foreground' title={policy.name}>
                  {policy.name}
                </p>
                {execMeta ? (
                  <Badge color={execMeta.color}>{execMeta.label}</Badge>
                ) : null}
              </div>
              {policy.description ? (
                <p className='truncate text-xs text-muted' title={policy.description}>
                  {policy.description}
                </p>
              ) : null}
            </div>
          );
        },
      },
      {
        key: 'action',
        header: 'Ação',
        width: '26%',
        render: (policy) => (
          <div className='min-w-0'>
            <p className='truncate text-foreground'>{actionDisplayLabel(policy.actionType)}</p>
            <p className='truncate font-mono text-xs text-muted' title={actionTarget(policy)}>
              {actionTarget(policy)}
            </p>
          </div>
        ),
      },
      {
        key: 'scope',
        header: 'Escopo',
        width: '13%',
        className: 'whitespace-nowrap',
        render: (policy) => (
          <Badge color={scopeTypeLabel(policy.scopeType) === 'Agente' ? 'primary' : 'slate'}>
            {scopeTypeLabel(policy.scopeType)}
          </Badge>
        ),
      },
      {
        key: 'trigger',
        header: 'Disparo',
        sortValue: (policy) => triggerSummary(policy),
        width: '19%',
        render: (policy) => {
          const label = triggerSummary(policy);
          return (
            <span className='block truncate' title={label}>
              {label}
            </span>
          );
        },
      },
      {
        key: 'actions',
        header: '',
        width: '6%',
        className: 'text-right whitespace-nowrap',
        render: (policy) => (
          <button
            type='button'
            aria-label={`Ações da política ${policy.name}`}
            className='inline-flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-surface-hover hover:text-foreground'
            onClick={(event) => openMenu(event, policy)}
          >
            <Icon name='more_vert' className='h-4 w-4' />
          </button>
        ),
      },
    ],
    [],
  );

  const taskCount = policies?.taskCount ?? tasks.length;
  const pendingPreload = preload.filter((p) => !p.inLocalCache);
  const hasCampaignPreloads = preload.some((p) => p.source === 'campaign' || p.source === 'both');
  const installerArtifacts = cachedArtifacts.filter(
    (a) => !isInternalControlArtifact(a.artifactName),
  );
  const internalArtifacts = cachedArtifacts.filter((a) =>
    isInternalControlArtifact(a.artifactName),
  );
  const showPreloadSection =
    canView && (preload.length > 0 || cachedArtifacts.length > 0 || (executeEnabled && Boolean(onOpenPreloadModal)));

  return (
    <div>
      <div className='mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
        <div>
          <h3 className='text-lg font-semibold text-foreground sm:text-xl'>
            Políticas de Automação
          </h3>
          <p className='text-sm text-muted'>
            {canView ? (
              <>
                {taskCount} política(s) aplicável(is) · fingerprint{' '}
                <span className='font-mono'>{shortFingerprint(policies?.policyFingerprint)}</span>
              </>
            ) : (
              'Verificação das políticas aplicáveis a este agente'
            )}
          </p>
        </div>
        <div className='flex flex-wrap items-center gap-2'>
          {canView && policies ? (
            policies.upToDate ? (
              <Badge color='success'>Agent atualizado</Badge>
            ) : (
              <Badge color='warning'>
                {policies.lastSyncedPolicyFingerprint ? 'Agent desatualizado' : 'Nunca recebeu'}
              </Badge>
            )
          ) : null}
          {executeEnabled && onRunBatchPolicies && failedTasks.length > 0 ? (
            <Button
              size='sm'
              variant='secondary'
              onClick={() => setConfirmBatchMode('failed')}
              loading={isRunningBatch}
              title='Re-executar apenas as políticas cuja última execução falhou neste agente'
            >
              <Icon name='refresh' className='h-4 w-4' />
              Re-executar falhas ({failedTasks.length})
            </Button>
          ) : null}
          {executeEnabled && onRunBatchPolicies && tasks.length > 0 ? (
            <Button
              size='sm'
              variant='secondary'
              onClick={() => setConfirmBatchMode('all')}
              loading={isRunningBatch}
              title='Executar todas as políticas aplicáveis neste agente agora'
            >
              <Icon name='play_arrow' className='h-4 w-4' />
              Executar todas
            </Button>
          ) : null}
          {canForceSync && policies && !policies.upToDate ? (
            <Button
              size='sm'
              variant='secondary'
              onClick={onForceSync}
              loading={isForcing}
              title='Pedir ao agent para sincronizar as políticas agora'
            >
              <Icon name='bolt' className='h-4 w-4' />
              Forçar sincronização
            </Button>
          ) : null}
          <Button
            size='sm'
            variant='ghost'
            onClick={onRefresh}
            loading={isRefreshing}
            title='Consultar novamente as políticas aplicáveis a este agente'
          >
            <Icon name='refresh' className='h-4 w-4' />
            Atualizar
          </Button>
        </div>
      </div>

      <p className='mb-3 flex items-start gap-2 rounded-lg border border-border bg-surface-light px-3 py-2 text-xs text-muted'>
        <Icon name='verified_user' className='mt-0.5 h-3.5 w-3.5 shrink-0' />
        <span>
          Este é o conjunto que o agent recebe no policy-sync (políticas globais, do cliente, do site
          e do próprio agente, já filtradas pelas tags do dispositivo).
          {canView && policies ? (
            policies.upToDate ? (
              <>
                {' '}
                O agent já recebeu esta policy
                {policies.lastPolicySyncAt
                  ? ` (em ${formatDateTime(policies.lastPolicySyncAt)})`
                  : ''}
                .
              </>
            ) : policies.lastSyncedPolicyFingerprint ? (
              <>
                {' '}
                O agent ainda está com uma policy anterior — aguarde o próximo check-in dele
                {canForceSync ? ' ou use "Forçar sincronização" para antecipar' : ''}.
              </>
            ) : (
              <> Este agent ainda não registrou o recebimento de nenhuma policy.</>
            )
          ) : null}
        </span>
      </p>
      {isLinux ? (
        <p className='mb-3 flex items-start gap-2 rounded-lg border border-border bg-surface-light px-3 py-2 text-xs text-muted-foreground'>
          <Icon name='info' className='mt-0.5 h-3.5 w-3.5 shrink-0 text-primary' />
          <span>
            Agente Linux: políticas de Loja Windows (Winget / Chocolatey / Custom Windows), campanhas P2P Windows e Windows Update são filtradas automaticamente e não são aplicadas a este host.
          </span>
        </p>
      ) : null}

      {!canView ? (
        <EmptyState
          title='Sem permissão para ver as políticas'
          description='Sua conta não tem a permissão Automation.View, necessária para consultar as políticas de automação aplicáveis a este agente.'
        />
      ) : isLoading ? (
        <Loading message='Carregando políticas de automação...' />
      ) : isError ? (
        <EmptyState
          title='Não foi possível carregar as políticas'
          description='Tente atualizar os dados.'
          action={{ label: 'Tentar novamente', onClick: onRetry }}
        />
      ) : tasks.length === 0 ? (
        <EmptyState
          title='Nenhuma política aplicável'
          description='Nenhuma política de automação ativa se aplica a este agente (escopo e tags considerados).'
        />
      ) : (
        <div className='space-y-3'>
          {tasks.length > 3 && (
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder='Filtrar políticas por nome, pacote, script ou comando...'
            />
          )}
          <DataTable
            columns={columns}
            data={filteredTasks}
            keyExtractor={(policy) => policy.taskId}
            onRowClick={(policy) => setDetailsPolicy(policy)}
            onRowContextMenu={openMenu}
            rowHoverCard={(policy) => renderDetails(policy, false)}
            rowHoverDelayMs={1500}
            pageSize={15}
            emptyMessage='Nenhuma política de automação encontrada'
            maxHeight='min(560px, 52vh)'
            fixedLayout
          />
        </div>
      )}

      {showPreloadSection && (
        <div className='mt-4 rounded-lg border border-border bg-surface-light px-3 py-3'>
          <div className='flex flex-wrap items-center justify-between gap-2'>
            <div>
              <p className='flex items-center gap-2 text-sm font-medium text-foreground'>
                <Icon name='inventory_2' className='h-4 w-4' />
                Pré-carga P2P ({preload.length})
              </p>
              <p className='mt-0.5 text-xs text-muted'>
                Instaladores das políticas ou campanhas aplicáveis que o agent baixa
                antecipadamente para o cache P2P local (sem instalar).
              </p>
            </div>
            <div className='flex flex-wrap items-center gap-2'>
              {hasCampaignPreloads && onOpenCampaigns && (
                <Button size='sm' variant='ghost' onClick={onOpenCampaigns}>
                  <Icon name='open_in_new' className='h-4 w-4' />
                  Ver campanhas
                </Button>
              )}
              {executeEnabled && onPreloadPackages && pendingPreload.length > 0 && (
                <Button
                  size='sm'
                  variant='secondary'
                  loading={preloadingKey === '__all__'}
                  onClick={() =>
                    void onPreloadPackages(
                      pendingPreload.map((item) => ({
                        packageId: item.packageId,
                        actionType: String(item.actionType),
                        installationType: normalizeInstallTypeKind(item.installationType),
                        version: item.version ?? undefined,
                        pin: item.pinArtifact,
                        respectMaintenanceWindow: item.respectMaintenanceWindow,
                      })),
                    )
                  }
                >
                  <Icon name='download' className='h-4 w-4' />
                  Pré-carregar pendentes ({pendingPreload.length})
                </Button>
              )}
              {executeEnabled && onOpenPreloadModal && (
                <Button size='sm' variant='ghost' onClick={onOpenPreloadModal}>
                  <Icon name='add' className='h-4 w-4' />
                  Pré-carregar outro app
                </Button>
              )}
            </div>
          </div>

          {preload.length > 0 && (
            <div className='mt-3 space-y-1.5'>
              {preload.map((item) => {
                const instKind = normalizeInstallTypeKind(item.installationType);
                const busy = preloadingKey === item.packageId || preloadingKey === '__all__';
                return (
                  <div
                    key={item.packageId}
                    className='flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface px-2.5 py-1.5'
                  >
                    <div className='flex min-w-0 flex-wrap items-center gap-2'>
                      <span className='truncate font-mono text-xs font-medium text-foreground'>
                        {item.packageId}
                        {item.version ? ` v${item.version}` : ''}
                      </span>
                      <Badge color={instKind === 'custom' ? 'primary' : 'slate'}>
                        {instKind === 'custom' ? 'Custom' : 'Winget'}
                      </Badge>
                      {(item.source === 'campaign' || item.source === 'both') && (
                        <Badge color='primary'>
                          {item.source === 'both' ? 'Política + Campanha' : 'Campanha'}
                          {item.campaignName ? `: ${item.campaignName}` : ''}
                        </Badge>
                      )}
                      {item.scopeType && (
                        <Badge color='slate'>{campaignScopeLabel(item.scopeType)}</Badge>
                      )}
                      {item.pinArtifact && <Badge color='primary'>Pin</Badge>}
                      {item.respectMaintenanceWindow && (
                        <Badge color='slate'>Janela de manutenção</Badge>
                      )}
                      <span className='text-xs text-muted'>
                        {actionDisplayLabel(item.actionType)}
                      </span>
                      {item.inLocalCache ? (
                        <Badge color='success'>Em cache local</Badge>
                      ) : (item.sitePeerCount ?? 0) > 0 ? (
                        <Badge color='primary'>Na rede ({item.sitePeerCount} peer(s))</Badge>
                      ) : (
                        <Badge color='slate'>Não baixado</Badge>
                      )}
                    </div>
                    <div className='flex items-center gap-1'>
                      {executeEnabled && onPinPreloadPackage && item.inLocalCache && (
                        <>
                          <Button
                            size='sm'
                            variant='ghost'
                            loading={busy}
                            title='Fixar este instalador no cache P2P (ignorar TTL de 20 dias)'
                            onClick={() =>
                              void onPinPreloadPackage(
                                {
                                  packageId: item.packageId,
                                  actionType: String(item.actionType),
                                  installationType: instKind,
                                  version: item.version ?? undefined,
                                },
                                true,
                              )
                            }
                          >
                            <Icon name='lock' className='h-3.5 w-3.5' />
                            Fixar
                          </Button>
                          <Button
                            size='sm'
                            variant='ghost'
                            loading={busy}
                            title='Remover fixação (volta a respeitar o TTL)'
                            onClick={() =>
                              void onPinPreloadPackage(
                                {
                                  packageId: item.packageId,
                                  actionType: String(item.actionType),
                                  installationType: instKind,
                                  version: item.version ?? undefined,
                                },
                                false,
                              )
                            }
                          >
                            Desfixar
                          </Button>
                        </>
                      )}
                      {executeEnabled && onPreloadPackages && (
                        <Button
                          size='sm'
                          variant='ghost'
                          loading={busy}
                          onClick={() =>
                            void onPreloadPackages([
                              {
                                packageId: item.packageId,
                                actionType: String(item.actionType),
                                installationType: instKind,
                                version: item.version ?? undefined,
                                pin: item.pinArtifact,
                                respectMaintenanceWindow: item.respectMaintenanceWindow,
                              },
                            ])
                          }
                        >
                          <Icon name='download' className='h-3.5 w-3.5' />
                          {item.inLocalCache ? 'Revalidar' : 'Pré-carregar'}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {installerArtifacts.length > 0 && (
            <div className='mt-3 border-t border-border pt-2.5'>
              <p className='text-[11px] font-medium uppercase tracking-wide text-muted'>
                Instaladores em cache P2P neste agent ({installerArtifacts.length})
              </p>
              <div className='mt-1.5 flex flex-wrap gap-1.5'>
                {installerArtifacts.map((art) => (
                  <Badge key={art.artifactId} color='success'>
                    {art.artifactName || art.artifactId}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          {internalArtifacts.length > 0 && (
            <details className='mt-2.5 border-t border-border pt-2 text-xs text-muted'>
              <summary className='cursor-pointer select-none hover:text-foreground'>
                Arquivos internos de self-update e controle ({internalArtifacts.length})
              </summary>
              <div className='mt-1.5 flex flex-wrap gap-1.5'>
                {internalArtifacts.map((art) => (
                  <Badge key={art.artifactId} color='slate'>
                    {art.artifactName || art.artifactId}
                  </Badge>
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      {menu && (
        <ContextMenu
          position={{ x: menu.x, y: menu.y }}
          items={menuItems}
          onClose={() => setMenu(null)}
        />
      )}

      <Modal
        open={detailsPolicy !== null}
        onClose={() => setDetailsPolicy(null)}
        title='Detalhes da política de automação'
        maxWidth='max-w-2xl'
      >
        {detailsPolicy && (
          <div className='space-y-4'>
            {renderDetails(detailsPolicy, true)}
            <div className='flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3'>
              {onOpenTaskInAutomation && (
                <Button
                  variant='ghost'
                  size='sm'
                  onClick={() => {
                    const taskId = detailsPolicy.taskId;
                    setDetailsPolicy(null);
                    onOpenTaskInAutomation(taskId);
                  }}
                >
                  <Icon name='open_in_new' className='h-4 w-4' />
                  Abrir em Automação
                </Button>
              )}
              {onRunPolicyNow && executeEnabled && (
                <Button
                  variant='primary'
                  size='sm'
                  loading={runningTaskId === detailsPolicy.taskId}
                  onClick={() => {
                    const target = detailsPolicy;
                    setDetailsPolicy(null);
                    setConfirmRunPolicy(target);
                  }}
                >
                  <Icon name='play_arrow' className='h-4 w-4' />
                  Executar agora
                </Button>
              )}
              <Button variant='ghost' size='sm' onClick={() => setDetailsPolicy(null)}>
                Fechar
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={confirmRunPolicy !== null}
        onClose={() => {
          if (!runningTaskId) setConfirmRunPolicy(null);
        }}
        title='Executar política agora'
      >
        {confirmRunPolicy && (
          <div className='space-y-4'>
            <p className='text-sm text-muted'>
              Deseja disparar a execução imediata desta política neste agente?
            </p>
            <div className='rounded-lg border border-border bg-surface-light px-3 py-2.5 text-sm'>
              <p className='font-semibold text-foreground'>{confirmRunPolicy.name}</p>
              <p className='mt-1 text-xs text-muted'>
                {actionDisplayLabel(confirmRunPolicy.actionType)} · {actionTarget(confirmRunPolicy)}
              </p>
            </div>
            {!agentOnline && (
              <p className='flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning'>
                <Icon name='schedule' className='mt-0.5 h-4 w-4 shrink-0' />
                <span>
                  Este agente está offline no momento. O comando ficará enfileirado e será entregue
                  automaticamente quando ele reconectar.
                </span>
              </p>
            )}
            <div className='flex justify-end gap-2'>
              <Button
                variant='ghost'
                size='sm'
                disabled={Boolean(runningTaskId)}
                onClick={() => setConfirmRunPolicy(null)}
              >
                Cancelar
              </Button>
              <Button
                variant='primary'
                size='sm'
                loading={runningTaskId === confirmRunPolicy.taskId}
                onClick={() => void handleConfirmRunNow()}
              >
                <Icon name='play_arrow' className='h-4 w-4' />
                Confirmar execução
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={confirmBatchMode !== null}
        onClose={() => {
          if (!isRunningBatch) setConfirmBatchMode(null);
        }}
        title={confirmBatchMode === 'failed' ? 'Re-executar políticas com falha' : 'Executar todas as políticas'}
      >
        {confirmBatchMode && (
          <div className='space-y-4'>
            <p className='text-sm text-muted'>
              {confirmBatchMode === 'failed'
                ? `Serão disparadas ${failedTasks.length} política(s) cuja última execução falhou neste agente.`
                : `Serão disparadas todas as ${tasks.length} política(s) aplicáveis a este agente.`}
            </p>
            {!agentOnline && (
              <p className='flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning'>
                <Icon name='schedule' className='mt-0.5 h-4 w-4 shrink-0' />
                <span>
                  Este agente está offline. Os comandos ficarão na fila para entrega quando ele
                  reconectar.
                </span>
              </p>
            )}
            <div className='flex justify-end gap-2'>
              <Button
                variant='ghost'
                size='sm'
                disabled={isRunningBatch}
                onClick={() => setConfirmBatchMode(null)}
              >
                Cancelar
              </Button>
              <Button
                variant='primary'
                size='sm'
                loading={isRunningBatch}
                onClick={() => {
                  const mode = confirmBatchMode;
                  const ids = (mode === 'failed' ? failedTasks : tasks).map((t) => t.taskId);
                  void Promise.resolve(onRunBatchPolicies?.(mode, ids)).finally(() =>
                    setConfirmBatchMode(null),
                  );
                }}
              >
                <Icon name='play_arrow' className='h-4 w-4' />
                Confirmar lote
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <p className='mt-3 flex items-center gap-2 text-xs text-muted'>
        <Icon name='info' className='h-3.5 w-3.5' />
        Clique em uma política ou use o botão direito para ver detalhes, executar agora ou
        pré-carregar o pacote via P2P.
      </p>
    </div>
  );
}
