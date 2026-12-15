import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { p2pApi, type P2pPreloadCampaign } from '@/api/p2p';
import { Badge, Button, Card, CardHeader, EmptyState, Icon, Loading } from '@/components/ui';
import { formatDateTime } from '@/utils/format';

interface P2pCampaignsPanelProps {
  canExecute: boolean;
  onOpenNewCampaign: () => void;
  onPolicyCreated?: (taskId: string) => void;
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
  const [busyId, setBusyId] = useState<string | null>(null);

  const campaignsQuery = useQuery({
    queryKey: ['p2p-preload-campaigns'],
    queryFn: () => p2pApi.listCampaigns(),
    staleTime: 15_000,
  });

  const retryMutation = useMutation({
    mutationFn: (campaignId: string) => p2pApi.retryCampaignPending(campaignId),
    onSuccess: (res) => {
      toast.success(
        `Re-envio para pendentes: ${res.dispatched} imediato(s), ${res.queued} na fila.`,
      );
      void qc.invalidateQueries({ queryKey: ['p2p-preload-campaigns'] });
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
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Falha ao cancelar campanha.');
    },
    onSettled: () => setBusyId(null),
  });

  const campaigns = campaignsQuery.data ?? [];

  return (
    <Card>
      <CardHeader
        title='Campanhas de Pré-carga P2P'
        subtitle='Acompanhe a prontidão do cache no parque, re-envie para máquinas pendentes e converta em política quando atingir o limiar'
        action={
          <div className='flex items-center gap-2'>
            <Button
              size='sm'
              variant='ghost'
              loading={campaignsQuery.isFetching}
              onClick={() => void campaignsQuery.refetch()}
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

      {campaignsQuery.isLoading ? (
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
                      {c.version ? ` v${c.version}` : ''} · escopo {c.scopeType} · limiar{' '}
                      {c.readinessThresholdPercent}% · criada em {formatDateTime(c.createdAtUtc)}
                    </p>
                  </div>

                  {canExecute && !isTerminal && (
                    <div className='flex flex-wrap items-center gap-1.5'>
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
                        loading={busy && cancelMutation.isPending}
                        onClick={() => {
                          setBusyId(c.id);
                          cancelMutation.mutate(c.id);
                        }}
                      >
                        Cancelar
                      </Button>
                    </div>
                  )}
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
      )}
    </Card>
  );
}
