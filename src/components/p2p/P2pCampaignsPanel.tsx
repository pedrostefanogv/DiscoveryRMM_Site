import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { p2pApi, type P2pPreloadCampaign, type UpdateP2pPreloadCampaignRequest } from '@/api/p2p';
import { Badge, Button, Card, CardHeader, EmptyState, Icon, Input, Loading, Modal, Select } from '@/components/ui';
import { formatDateTime } from '@/utils/format';

interface P2pCampaignsPanelProps {
  canExecute: boolean;
  onOpenNewCampaign: () => void;
  onPolicyCreated?: (taskId: string) => void;
}

const ACTION_OPTIONS = [
  { value: 'UpdateOrInstallPackage', label: 'Atualizar ou Instalar (recomendado)' },
  { value: 'InstallPackage', label: 'Somente Instalar' },
  { value: 'UpdatePackage', label: 'Somente Atualizar' },
];

function parseTagsCsv(raw: string): string[] {
  return raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
}

function scopeLabel(scopeType: string): string {
  switch (scopeType.trim().toLowerCase()) {
    case 'global':
      return 'Global';
    case 'client':
      return 'Cliente';
    case 'site':
      return 'Site';
    case 'agents':
      return 'Seleção de agentes';
    default:
      return scopeType;
  }
}

function commandStatusMeta(status?: string | null): {
  label: string;
  color: 'success' | 'danger' | 'warning' | 'primary' | 'slate';
} {
  const s = (status ?? '').toLowerCase();
  if (s === 'completed' || s === '3') return { label: 'Concluído', color: 'success' };
  if (s === 'failed' || s === '4' || s === 'timeout' || s === '5') {
    return { label: 'Falhou', color: 'danger' };
  }
  if (s === 'executing' || s === '2') return { label: 'Executando', color: 'primary' };
  if (s === 'sent' || s === '1') return { label: 'Enviado', color: 'warning' };
  if (s === 'pending' || s === '0') return { label: 'Na fila', color: 'slate' };
  return { label: status || '—', color: 'slate' };
}

function statusMeta(campaign: P2pPreloadCampaign): {
  label: string;
  color: 'success' | 'primary' | 'warning' | 'slate' | 'danger';
} {
  switch (campaign.status) {
    case 'ready':
      return { label: 'Pronta para rollout', color: 'success' };
    case 'converted':
      return { label: 'Convertida em política', color: 'primary' };
    case 'cancelled':
      return { label: 'Cancelada', color: 'slate' };
    default:
      return { label: 'Em pré-carga', color: 'warning' };
  }
}

export function P2pCampaignsPanel({
  canExecute,
  onOpenNewCampaign,
  onPolicyCreated,
}: P2pCampaignsPanelProps) {
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState<'campaigns' | 'history'>('campaigns');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [detailCampaignId, setDetailCampaignId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<P2pPreloadCampaign | null>(null);

  const [editingCampaign, setEditingCampaign] = useState<P2pPreloadCampaign | null>(null);
  const [editName, setEditName] = useState('');
  const [editThreshold, setEditThreshold] = useState('80');
  const [editActionType, setEditActionType] = useState('UpdateOrInstallPackage');
  const [editIncludeTags, setEditIncludeTags] = useState('');
  const [editExcludeTags, setEditExcludeTags] = useState('');
  const [editForceCache, setEditForceCache] = useState(false);
  const [editPinArtifact, setEditPinArtifact] = useState(false);
  const [editRespectMaint, setEditRespectMaint] = useState(false);

  const openEditModal = (c: P2pPreloadCampaign) => {
    setEditingCampaign(c);
    setEditName(c.name);
    setEditThreshold(String(c.readinessThresholdPercent || 80));
    setEditActionType(c.actionType || 'UpdateOrInstallPackage');
    setEditIncludeTags((c.includeTags ?? []).join(', '));
    setEditExcludeTags((c.excludeTags ?? []).join(', '));
    setEditForceCache(Boolean(c.forceCache));
    setEditPinArtifact(Boolean(c.pinArtifact));
    setEditRespectMaint(Boolean(c.respectMaintenanceWindow));
  };

  const campaignsQuery = useQuery({
    queryKey: ['p2p-preload-campaigns'],
    queryFn: () => p2pApi.listCampaigns(),
    staleTime: 15_000,
  });

  const historyQuery = useQuery({
    queryKey: ['p2p-preload-history'],
    queryFn: () => p2pApi.listPreloadHistory({ limit: 50 }),
    enabled: activeTab === 'history',
    staleTime: 10_000,
  });

  const detailQuery = useQuery({
    queryKey: ['p2p-preload-campaign-detail', detailCampaignId],
    queryFn: () => p2pApi.getCampaignDetail(detailCampaignId!),
    enabled: Boolean(detailCampaignId),
    staleTime: 5_000,
  });

  const retryMutation = useMutation({
    mutationFn: (campaignId: string) => p2pApi.retryCampaignPending(campaignId),
    onSuccess: (res) => {
      toast.success(
        `Re-envio para pendentes: ${res.dispatched} imediato(s), ${res.queued} na fila.`,
      );
      void qc.invalidateQueries({ queryKey: ['p2p-preload-campaigns'] });
      void qc.invalidateQueries({ queryKey: ['p2p-preload-campaign-detail'] });
      void qc.invalidateQueries({ queryKey: ['p2p-preload-history'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Falha ao re-enviar pendentes.');
    },
    onSettled: () => setBusyId(null),
  });

  const convertMutation = useMutation({
    mutationFn: (campaignId: string) => p2pApi.convertCampaignToPolicy(campaignId),
    onSuccess: (task) => {
      toast.success(`Política "${task.name}" criada a partir da campanha!`);
      void qc.invalidateQueries({ queryKey: ['p2p-preload-campaigns'] });
      void qc.invalidateQueries({ queryKey: ['p2p-preload-campaign-detail'] });
      onPolicyCreated?.(task.id);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Falha ao converter campanha em política.');
    },
    onSettled: () => setBusyId(null),
  });

  const cancelMutation = useMutation({
    mutationFn: (campaignId: string) => p2pApi.cancelCampaign(campaignId),
    onSuccess: () => {
      toast.success('Campanha cancelada.');
      void qc.invalidateQueries({ queryKey: ['p2p-preload-campaigns'] });
      void qc.invalidateQueries({ queryKey: ['p2p-preload-campaign-detail'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Falha ao cancelar campanha.');
    },
    onSettled: () => setBusyId(null),
  });

  const deleteMutation = useMutation({
    mutationFn: (campaignId: string) => p2pApi.deleteCampaign(campaignId),
    onSuccess: () => {
      toast.success('Campanha excluída.');
      setConfirmDelete(null);
      void qc.invalidateQueries({ queryKey: ['p2p-preload-campaigns'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Falha ao excluir campanha.');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateP2pPreloadCampaignRequest }) =>
      p2pApi.updateCampaign(id, body),
    onSuccess: () => {
      toast.success('Campanha atualizada com sucesso.');
      setEditingCampaign(null);
      void qc.invalidateQueries({ queryKey: ['p2p-preload-campaigns'] });
      void qc.invalidateQueries({ queryKey: ['p2p-preload-campaign-detail'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Falha ao atualizar campanha.');
    },
  });

  const campaigns = campaignsQuery.data ?? [];
  const history = historyQuery.data ?? [];

  return (
    <Card>
      <CardHeader
        title='Pré-carga P2P e Campanhas'
        subtitle='Acompanhe a prontidão do cache no parque, inspecione disparos individuais e converta em política quando atingir o limiar'
        action={
          <div className='flex flex-wrap items-center gap-2'>
            <div className='flex items-center gap-1 rounded-lg border border-border bg-surface-light p-0.5'>
              <button
                type='button'
                onClick={() => setActiveTab('campaigns')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  activeTab === 'campaigns'
                    ? 'bg-primary text-white'
                    : 'text-muted hover:text-foreground'
                }`}
              >
                Campanhas ({campaigns.length})
              </button>
              <button
                type='button'
                onClick={() => setActiveTab('history')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  activeTab === 'history'
                    ? 'bg-primary text-white'
                    : 'text-muted hover:text-foreground'
                }`}
              >
                Histórico de Disparos P2P
              </button>
            </div>
            <Button
              size='sm'
              variant='ghost'
              loading={activeTab === 'campaigns' ? campaignsQuery.isFetching : historyQuery.isFetching}
              onClick={() =>
                void (activeTab === 'campaigns' ? campaignsQuery.refetch() : historyQuery.refetch())
              }
            >
              <Icon name='refresh' className='h-4 w-4' />
              Atualizar
            </Button>
            {canExecute && (
              <Button size='sm' variant='secondary' onClick={onOpenNewCampaign}>
                <Icon name='add' className='h-4 w-4' />
                Nova pré-carga
              </Button>
            )}
          </div>
        }
      />

      {activeTab === 'campaigns' ? (
        campaignsQuery.isLoading ? (
          <Loading message='Carregando campanhas de pré-carga P2P...' />
        ) : campaigns.length === 0 ? (
          <EmptyState
            title='Nenhuma campanha de pré-carga registrada'
            description='Ao disparar uma pré-carga P2P para o parque com a opção "Salvar como Campanha" marcada, você acompanha o progresso aqui.'
          />
        ) : (
          <div className='space-y-3'>
            {campaigns.map((c) => {
              const meta = statusMeta(c);
              const busy = busyId === c.id;
              const isTerminal = c.status === 'cancelled' || c.status === 'converted';
              return (
                <div
                  key={c.id}
                  className='rounded-lg border border-border bg-surface-light p-3'
                >
                  <div className='flex flex-wrap items-start justify-between gap-2'>
                    <div className='min-w-0'>
                      <div className='flex flex-wrap items-center gap-2'>
                        <p className='truncate text-sm font-semibold text-foreground'>{c.name}</p>
                        <Badge color={meta.color}>{meta.label}</Badge>
                        {c.linkedTaskDeleted && (
                          <Badge color='warning'>Política anterior excluída</Badge>
                        )}
                        <Badge color={c.installationType === 'custom' ? 'primary' : 'slate'}>
                          {c.installationType === 'custom' ? 'Custom' : 'Winget'}
                        </Badge>
                        {c.pinArtifact && <Badge color='primary'>Pin (sem TTL)</Badge>}
                        {c.respectMaintenanceWindow && (
                          <Badge color='slate'>Janela de manutenção</Badge>
                        )}
                      </div>
                      <p className='mt-1 font-mono text-xs text-muted'>
                        {c.packageId}
                        {c.version ? ` v${c.version}` : ''} · escopo {scopeLabel(c.scopeType)} ·
                        limiar {c.readinessThresholdPercent}% · criada em{' '}
                        {formatDateTime(c.createdAtUtc)}
                      </p>
                    </div>

                    <div className='flex flex-wrap items-center gap-1.5'>
                      <Button
                        size='sm'
                        variant='ghost'
                        onClick={() => setDetailCampaignId(c.id)}
                        title='Ver status por máquina e último retorno de comando'
                      >
                        <Icon name='visibility' className='h-3.5 w-3.5' />
                        Detalhes
                      </Button>

                      {c.status === 'converted' && c.linkedTaskId && onPolicyCreated && (
                        <Button
                          size='sm'
                          variant='ghost'
                          onClick={() => onPolicyCreated(c.linkedTaskId!)}
                        >
                          <Icon name='open_in_new' className='h-3.5 w-3.5' />
                          Ver política
                        </Button>
                      )}

                      {canExecute && !isTerminal && (
                        <>
                          {c.pendingCount > 0 && (
                            <Button
                              size='sm'
                              variant='ghost'
                              loading={busy && retryMutation.isPending}
                              onClick={() => {
                                setBusyId(c.id);
                                retryMutation.mutate(c.id);
                              }}
                            >
                              <Icon name='refresh' className='h-3.5 w-3.5' />
                              Re-enviar pendentes ({c.pendingCount})
                            </Button>
                          )}
                          <Button
                            size='sm'
                            variant={c.thresholdReached ? 'primary' : 'secondary'}
                            loading={busy && convertMutation.isPending}
                            onClick={() => {
                              setBusyId(c.id);
                              convertMutation.mutate(c.id);
                            }}
                          >
                            <Icon name='play_arrow' className='h-3.5 w-3.5' />
                            Converter em Política
                          </Button>
                          <Button
                            size='sm'
                            variant='ghost'
                            onClick={() => openEditModal(c)}
                          >
                            <Icon name='edit' className='h-3.5 w-3.5' />
                            Editar
                          </Button>
                          <Button
                            size='sm'
                            variant='ghost'
                            loading={busy && cancelMutation.isPending}
                            onClick={() => {
                              setBusyId(c.id);
                              cancelMutation.mutate(c.id);
                            }}
                          >
                            Cancelar
                          </Button>
                        </>
                      )}

                      {canExecute && (
                        <Button
                          size='sm'
                          variant='ghost'
                          onClick={() => setConfirmDelete(c)}
                          title='Excluir campanha'
                        >
                          <Icon name='delete' className='h-3.5 w-3.5 text-danger' />
                          Excluir
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className='mt-2.5'>
                    <div className='mb-1 flex items-center justify-between text-xs text-muted'>
                      <span>
                        {c.cachedCount} de {c.totalTargeted} máquina(s) com instalador em cache
                      </span>
                      <span className='font-medium text-foreground'>{c.readinessPercent}%</span>
                    </div>
                    <div className='h-2 w-full overflow-hidden rounded-full bg-surface'>
                      <div
                        className={`h-full transition-all ${
                          c.thresholdReached ? 'bg-success' : 'bg-primary'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, c.readinessPercent))}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : historyQuery.isLoading ? (
        <Loading message='Carregando histórico de disparos P2P...' />
      ) : history.length === 0 ? (
        <EmptyState
          title='Nenhum disparo P2P encontrado'
          description='Os comandos de pré-carga, pin e cancelamento enviados aos agentes aparecem aqui mesmo quando não são salvos como campanha.'
        />
      ) : (
        <div className='overflow-x-auto rounded-lg border border-border'>
          <table className='w-full text-left text-xs'>
            <thead className='border-b border-border bg-surface-light text-muted'>
              <tr>
                <th className='px-3 py-2 font-medium'>Agente</th>
                <th className='px-3 py-2 font-medium'>Ação</th>
                <th className='px-3 py-2 font-medium'>Pacote(s)</th>
                <th className='px-3 py-2 font-medium'>Status</th>
                <th className='px-3 py-2 font-medium'>Enviado em</th>
                <th className='px-3 py-2 font-medium'>Retorno / Erro</th>
              </tr>
            </thead>
            <tbody className='divide-y divide-border'>
              {history.map((item) => {
                const st = commandStatusMeta(item.status);
                const msg = item.errorMessage || item.result || '—';
                return (
                  <tr key={item.commandId} className='hover:bg-surface-light/60'>
                    <td className='px-3 py-2 font-medium text-foreground'>{item.hostname}</td>
                    <td className='px-3 py-2 font-mono text-muted'>{item.action}</td>
                    <td className='px-3 py-2 font-mono text-foreground'>
                      {item.packageIds.length > 0 ? item.packageIds.join(', ') : '—'}
                    </td>
                    <td className='px-3 py-2'>
                      <Badge color={st.color}>{st.label}</Badge>
                    </td>
                    <td className='px-3 py-2 text-muted'>{formatDateTime(item.createdAt)}</td>
                    <td className='max-w-xs truncate px-3 py-2 text-muted' title={msg}>
                      {msg}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal de Detalhes da Campanha */}
      <Modal
        open={detailCampaignId !== null}
        onClose={() => setDetailCampaignId(null)}
        title='Detalhes da campanha de pré-carga P2P'
        maxWidth='max-w-3xl'
      >
        {detailQuery.isLoading ? (
          <Loading message='Carregando detalhes por máquina...' />
        ) : detailQuery.data ? (
          <div className='space-y-4'>
            <div className='rounded-lg border border-border bg-surface-light p-3 text-xs'>
              <p className='text-sm font-semibold text-foreground'>
                {detailQuery.data.campaign.name}
              </p>
              <p className='mt-1 font-mono text-muted'>
                {detailQuery.data.campaign.packageId}
                {detailQuery.data.campaign.version ? ` v${detailQuery.data.campaign.version}` : ''} ·{' '}
                {detailQuery.data.campaign.cachedCount} de{' '}
                {detailQuery.data.campaign.totalTargeted} em cache (
                {detailQuery.data.campaign.readinessPercent}%)
              </p>
            </div>

            <div tabIndex={0} role="region" aria-label="Agentes da campanha P2P" className='max-h-80 overflow-x-auto overflow-y-auto rounded-lg border border-border'>
              <table className='w-full text-left text-xs'>
                <thead className='border-b border-border bg-surface-light text-muted'>
                  <tr>
                    <th className='px-3 py-2 font-medium'>Máquina</th>
                    <th className='px-3 py-2 font-medium'>Cache P2P</th>
                    <th className='px-3 py-2 font-medium'>Último comando</th>
                    <th className='px-3 py-2 font-medium'>Retorno / Erro</th>
                  </tr>
                </thead>
                <tbody className='divide-y divide-border'>
                  {detailQuery.data.agents.map((ag) => {
                    const cmdMeta = commandStatusMeta(ag.lastCommandStatus);
                    const msg = ag.lastCommandError || ag.lastCommandOutput || '—';
                    return (
                      <tr key={ag.agentId}>
                        <td className='px-3 py-2 font-medium text-foreground'>
                          {ag.hostname}{' '}
                          <span className='text-[11px] text-muted'>
                            ({ag.isOnline ? 'Online' : 'Offline'})
                          </span>
                        </td>
                        <td className='px-3 py-2'>
                          <Badge color={ag.cached ? 'success' : 'slate'}>
                            {ag.cached ? 'Em cache' : 'Pendente'}
                          </Badge>
                        </td>
                        <td className='px-3 py-2'>
                          {ag.lastCommandStatus ? (
                            <Badge color={cmdMeta.color}>{cmdMeta.label}</Badge>
                          ) : (
                            <span className='text-muted'>Nunca enviado</span>
                          )}
                        </td>
                        <td className='max-w-xs truncate px-3 py-2 text-muted' title={msg}>
                          {msg}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className='flex justify-end'>
              <Button variant='ghost' size='sm' onClick={() => setDetailCampaignId(null)}>
                Fechar
              </Button>
            </div>
          </div>
        ) : (
          <p className='text-sm text-muted'>Não foi possível carregar os detalhes.</p>
        )}
      </Modal>

      {/* Modal de Confirmação de Exclusão */}
      <Modal
        open={confirmDelete !== null}
        onClose={() => {
          if (!deleteMutation.isPending) setConfirmDelete(null);
        }}
        title='Excluir campanha de pré-carga P2P'
      >
        {confirmDelete && (
          <div className='space-y-4'>
            <p className='text-sm text-muted'>
              Tem certeza que deseja excluir a campanha{' '}
              <strong className='text-foreground'>{confirmDelete.name}</strong>? Os instaladores
              já baixados nos agentes não são apagados, e a eventual política já convertida
              permanece intacta.
            </p>
            <div className='flex justify-end gap-2'>
              <Button
                variant='ghost'
                size='sm'
                disabled={deleteMutation.isPending}
                onClick={() => setConfirmDelete(null)}
              >
                Cancelar
              </Button>
              <Button
                variant='danger'
                size='sm'
                loading={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate(confirmDelete.id)}
              >
                <Icon name='delete' className='h-4 w-4' />
                Confirmar exclusão
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal de Edição */}
      <Modal
        open={editingCampaign !== null}
        onClose={() => {
          if (!updateMutation.isPending) setEditingCampaign(null);
        }}
        title='Editar campanha de pré-carga P2P'
        maxWidth='max-w-xl'
      >
        {editingCampaign && (
          <div className='space-y-4'>
            <div className='grid gap-3 sm:grid-cols-3'>
              <div className='sm:col-span-2'>
                <label className='mb-1 block text-xs font-medium text-muted'>
                  Nome da campanha
                </label>
                <Input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder='Nome da campanha'
                />
              </div>
              <div>
                <label className='mb-1 block text-xs font-medium text-muted'>
                  Limiar pronto (%)
                </label>
                <Input
                  type='number'
                  min={1}
                  max={100}
                  value={editThreshold}
                  onChange={(e) => setEditThreshold(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className='mb-1 block text-xs font-medium text-muted'>
                Comportamento (Winget)
              </label>
              <Select
                value={editActionType}
                onChange={(e) => setEditActionType(e.target.value)}
                options={ACTION_OPTIONS}
              />
            </div>

            <div className='grid gap-3 sm:grid-cols-2'>
              <div>
                <label className='mb-1 block text-xs font-medium text-muted'>
                  Incluir tags (separadas por vírgula)
                </label>
                <Input
                  value={editIncludeTags}
                  onChange={(e) => setEditIncludeTags(e.target.value)}
                  placeholder='ex.: financeiro, notebooks'
                />
              </div>
              <div>
                <label className='mb-1 block text-xs font-medium text-muted'>
                  Excluir tags (separadas por vírgula)
                </label>
                <Input
                  value={editExcludeTags}
                  onChange={(e) => setEditExcludeTags(e.target.value)}
                  placeholder='ex.: servidor, legado'
                />
              </div>
            </div>

            <div className='space-y-1.5'>
              <label className='flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface-light px-3 py-1.5 text-xs text-foreground'>
                <input
                  type='checkbox'
                  checked={editForceCache}
                  onChange={(e) => setEditForceCache(e.target.checked)}
                  className='h-4 w-4 rounded border-border'
                />
                <span>Forçar cache mesmo se já instalado (formar seed)</span>
              </label>
              <label className='flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface-light px-3 py-1.5 text-xs text-foreground'>
                <input
                  type='checkbox'
                  checked={editPinArtifact}
                  onChange={(e) => setEditPinArtifact(e.target.checked)}
                  className='h-4 w-4 rounded border-border'
                />
                <span>Fixar no cache P2P (ignorar TTL de 20 dias)</span>
              </label>
              <label className='flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface-light px-3 py-1.5 text-xs text-foreground'>
                <input
                  type='checkbox'
                  checked={editRespectMaint}
                  onChange={(e) => setEditRespectMaint(e.target.checked)}
                  className='h-4 w-4 rounded border-border'
                />
                <span>Respeitar janela de manutenção do agente</span>
              </label>
            </div>

            <div className='flex justify-end gap-2 border-t border-border pt-3'>
              <Button
                variant='ghost'
                size='sm'
                disabled={updateMutation.isPending}
                onClick={() => setEditingCampaign(null)}
              >
                Cancelar
              </Button>
              <Button
                variant='primary'
                size='sm'
                disabled={!editName.trim()}
                loading={updateMutation.isPending}
                onClick={() => {
                  const threshold = Math.min(100, Math.max(1, Number(editThreshold) || 80));
                  updateMutation.mutate({
                    id: editingCampaign.id,
                    body: {
                      name: editName.trim(),
                      actionType: editActionType,
                      forceCache: editForceCache,
                      pinArtifact: editPinArtifact,
                      respectMaintenanceWindow: editRespectMaint,
                      readinessThresholdPercent: threshold,
                      includeTags: parseTagsCsv(editIncludeTags),
                      excludeTags: parseTagsCsv(editExcludeTags),
                    },
                  });
                }}
              >
                Salvar alterações
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </Card>
  );
}
