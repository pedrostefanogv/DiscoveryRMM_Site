import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  AppInstallationType,
  appStoreApi,
  p2pApi,
  type AppStoreCatalogPackage,
  type AutomationScopeDispatchResult,
} from '@/api';
import type { P2pPreloadPackageInput, P2pPreloadStatusResponse } from '@/api/p2p';
import { Badge, Button, Icon, Input, Loading, Modal, Select } from '@/components/ui';
import { useClients } from '@/hooks/useClients';
import { useSites } from '@/hooks/useSites';

export type P2pPreloadTarget =
  | { mode: 'agent'; agentId: string; agentName: string }
  | { mode: 'agents'; agentIds: string[]; label: string }
  | { mode: 'scope'; defaultClientId?: string; defaultSiteId?: string };

interface P2pPreloadModalProps {
  open: boolean;
  onClose: () => void;
  target: P2pPreloadTarget;
  /** Chamado após despacho bem-sucedido para invalidar caches relevantes. */
  onDispatched?: () => void;
  /** Callback opcional para navegar até a criação de política. */
  onCreatePolicy?: (pkg: P2pPreloadPackageInput) => void;
}

const ACTION_OPTIONS = [
  { value: 'UpdateOrInstallPackage', label: 'Atualizar ou Instalar (recomendado)' },
  { value: 'InstallPackage', label: 'Somente Instalar' },
  { value: 'UpdatePackage', label: 'Somente Atualizar' },
];

interface SelectedPkg {
  packageId: string;
  name: string;
  installationType: 'winget' | 'custom';
  version?: string | null;
}

function parseTagsCsv(raw: string): string[] | undefined {
  const tags = raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  return tags.length > 0 ? tags : undefined;
}

// Gate de montagem: o CORPO do modal só existe com ele ABERTO.
//
// POR QUE ISTO EXISTE (2026-12-18): os hooks de dados (useQueryClient,
// useClients, useSites e a query do catálogo) rodavam no topo do componente
// mesmo FECHADO. Como os pais (AgentList, AgentDetail, AgentBulkActionsBar,
// ClientDetail, SiteDetail, AutomationOperationsPage) renderizam este modal
// INCONDICIONALMENTE, toda renderização deles passou a exigir
// QueryClientProvider e os mocks de useClients/useSites — 114 testes dessas
// suítes quebravam sem defeito real no produto (o App.tsx provê o provider).
// De quebra, uma página inteira deixava de consultar clientes/sites/catálogo
// apenas por manter um modal fechado montado.
export function P2pPreloadModal(props: P2pPreloadModalProps) {
  if (!props.open) return null;
  return <P2pPreloadModalBody {...props} />;
}

function P2pPreloadModalBody({
  open,
  onClose,
  target,
  onDispatched,
  onCreatePolicy,
}: P2pPreloadModalProps) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<'custom' | 'winget'>('custom');
  const [search, setSearch] = useState('');
  const [manualWingetId, setManualWingetId] = useState('');
  const [selected, setSelected] = useState<SelectedPkg[]>([]);
  const [actionType, setActionType] = useState('UpdateOrInstallPackage');
  const [forceCache, setForceCache] = useState(false);
  const [pinArtifact, setPinArtifact] = useState(false);
  const [respectMaintenanceWindow, setRespectMaintenanceWindow] = useState(false);
  const [saveAsCampaign, setSaveAsCampaign] = useState(true);
  const [campaignName, setCampaignName] = useState('');
  const [readinessThreshold, setReadinessThreshold] = useState('80');

  // Escopo (quando target.mode === 'scope')
  const [scopeKind, setScopeKind] = useState<'global' | 'client' | 'site'>('global');
  const [clientId, setClientId] = useState('');
  const [siteId, setSiteId] = useState('');
  const [includeTagsRaw, setIncludeTagsRaw] = useState('');
  const [excludeTagsRaw, setExcludeTagsRaw] = useState('');

  const [dispatchResult, setDispatchResult] = useState<AutomationScopeDispatchResult | null>(null);
  const [statusPackage, setStatusPackage] = useState<SelectedPkg | null>(null);

  useEffect(() => {
    if (!open) return;
    setDispatchResult(null);
    if (target.mode === 'scope') {
      if (target.defaultSiteId && target.defaultClientId) {
        setScopeKind('site');
        setClientId(target.defaultClientId);
        setSiteId(target.defaultSiteId);
      } else if (target.defaultClientId) {
        setScopeKind('client');
        setClientId(target.defaultClientId);
        setSiteId('');
      } else {
        setScopeKind('global');
        setClientId('');
        setSiteId('');
      }
    }
  }, [open, target]);

  const clientsQuery = useClients();
  const sitesQuery = useSites(clientId || undefined);

  const catalogType =
    tab === 'custom' ? AppInstallationType.Custom : AppInstallationType.Winget;

  const catalogQuery = useQuery({
    queryKey: ['p2p-preload-catalog', catalogType, search.trim()],
    queryFn: () =>
      appStoreApi.getCatalog({
        installationType: catalogType,
        search: search.trim() || undefined,
        limit: 25,
      }),
    enabled: open,
    staleTime: 30_000,
  });

  const catalogItems: AppStoreCatalogPackage[] = useMemo(() => {
    const items = catalogQuery.data?.items ?? [];
    if (tab === 'custom') {
      return items.filter((item) => Boolean(item.fileName || item.fileSizeBytes));
    }
    return items;
  }, [catalogQuery.data?.items, tab]);

  const statusQuery = useQuery<P2pPreloadStatusResponse>({
    queryKey: [
      'p2p-preload-status',
      statusPackage?.packageId,
      statusPackage?.installationType,
      statusPackage?.version,
      target.mode,
      scopeKind,
      clientId,
      siteId,
    ],
    queryFn: () => {
      const pkg = statusPackage!;
      if (target.mode === 'agent') {
        return p2pApi.getPreloadStatus({
          packageId: pkg.packageId,
          installationType: pkg.installationType,
          version: pkg.version,
          agentIds: [target.agentId],
        });
      }
      if (target.mode === 'agents') {
        return p2pApi.getPreloadStatus({
          packageId: pkg.packageId,
          installationType: pkg.installationType,
          version: pkg.version,
          agentIds: target.agentIds,
        });
      }
      return p2pApi.getPreloadStatus({
        packageId: pkg.packageId,
        installationType: pkg.installationType,
        version: pkg.version,
        scope: scopeKind === 'global' ? 'global' : scopeKind === 'client' ? 'tenant' : 'site',
        tenantId: scopeKind !== 'global' && clientId ? clientId : undefined,
        siteId: scopeKind === 'site' && siteId ? siteId : undefined,
      });
    },
    enabled: open && Boolean(statusPackage),
    staleTime: 5_000,
  });

  const dispatchMutation = useMutation({
    mutationFn: async () => {
      const packages: P2pPreloadPackageInput[] = selected.map((s) => ({
        packageId: s.packageId,
        actionType,
        installationType: s.installationType,
        version: s.version ?? undefined,
        force: forceCache,
        pin: pinArtifact,
        respectMaintenanceWindow,
      }));

      if (target.mode === 'agent') {
        await p2pApi.preloadAgent(target.agentId, { action: 'preload', packages });
        return null;
      }

      if (target.mode === 'agents') {
        return p2pApi.preloadFleet({
          action: 'preload',
          agentIds: target.agentIds,
          packages,
          pinArtifact,
          respectMaintenanceWindow,
        });
      }

      const includeTags = parseTagsCsv(includeTagsRaw);
      const excludeTags = parseTagsCsv(excludeTagsRaw);
      const thresholdNum = Math.min(100, Math.max(1, Number(readinessThreshold) || 80));
      const campaignOpts = {
        saveAsCampaign,
        campaignName: campaignName.trim() || undefined,
        readinessThresholdPercent: thresholdNum,
        pinArtifact,
        respectMaintenanceWindow,
      };

      if (scopeKind === 'site' && clientId && siteId) {
        return p2pApi.preloadForSite(clientId, siteId, {
          action: 'preload',
          packages,
          includeTags,
          excludeTags,
          ...campaignOpts,
        });
      }

      if (scopeKind === 'client' && clientId) {
        return p2pApi.preloadForClient(clientId, {
          action: 'preload',
          packages,
          includeTags,
          excludeTags,
          ...campaignOpts,
        });
      }

      return p2pApi.preloadFleet({
        action: 'preload',
        packages,
        includeTags,
        excludeTags,
        ...campaignOpts,
      });
    },
    onSuccess: (res) => {
      setDispatchResult(res);
      if (selected.length > 0) {
        setStatusPackage(selected[0]);
      }
      if (res) {
        toast.success(
          `Pré-carga P2P enviada: ${res.dispatched} imediato(s), ${res.queued} na fila (offline).`,
        );
      } else {
        toast.success('Comando de pré-carga P2P enviado para o agente.');
      }
      void qc.invalidateQueries({ queryKey: ['p2p-preload-campaigns'] });
      void qc.invalidateQueries({ queryKey: ['p2p-preload-history'] });
      onDispatched?.();
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Falha ao enviar pré-carga P2P.';
      toast.error(msg);
    },
  });

  const togglePackage = (pkg: AppStoreCatalogPackage) => {
    const installationType: 'winget' | 'custom' =
      tab === 'custom' ? 'custom' : 'winget';
    setSelected((prev) => {
      const exists = prev.some(
        (p) =>
          p.packageId.toLowerCase() === pkg.packageId.toLowerCase() &&
          p.installationType === installationType,
      );
      if (exists) {
        return prev.filter(
          (p) =>
            !(
              p.packageId.toLowerCase() === pkg.packageId.toLowerCase() &&
              p.installationType === installationType
            ),
        );
      }
      return [
        ...prev,
        {
          packageId: pkg.packageId,
          name: pkg.name || pkg.packageId,
          installationType,
          version: pkg.version ?? null,
        },
      ];
    });
  };

  const addManualWinget = () => {
    const id = manualWingetId.trim();
    if (!id) return;
    if (!selected.some((p) => p.packageId.toLowerCase() === id.toLowerCase() && p.installationType === 'winget')) {
      setSelected((prev) => [
        ...prev,
        { packageId: id, name: id, installationType: 'winget', version: null },
      ]);
    }
    setManualWingetId('');
  };

  const scopeInvalid =
    target.mode === 'scope' &&
    ((scopeKind === 'client' && !clientId) || (scopeKind === 'site' && (!clientId || !siteId)));

  const targetSummary =
    target.mode === 'agent'
      ? `Agente: ${target.agentName}`
      : target.mode === 'agents'
        ? `Seleção: ${target.label}`
        : 'Escopo de parque (Global / Cliente / Site)';

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!dispatchMutation.isPending) onClose();
      }}
      title='Pré-carga P2P de Instaladores (Pre-staging)'
      maxWidth='max-w-3xl'
    >
      <div className='space-y-4'>
        <p className='rounded-lg border border-border bg-surface-light px-3 py-2 text-xs text-muted'>
          <strong className='text-foreground'>{targetSummary}</strong> — Os agentes selecionados
          baixam o instalador antecipadamente (o melhor candidato baixa primeiro e replica via P2P
          na LAN) sem instalar. Quando a política de instalação rodar depois, o arquivo já estará
          em cache.
        </p>

        {target.mode === 'scope' && (
          <div className='grid gap-3 rounded-lg border border-border bg-surface-light p-3 sm:grid-cols-3'>
            <div>
              <label className='mb-1 block text-xs font-medium text-muted'>Escopo</label>
              <Select
                value={scopeKind}
                onChange={(e) => {
                  const next = e.target.value as 'global' | 'client' | 'site';
                  setScopeKind(next);
                  if (next === 'global') {
                    setClientId('');
                    setSiteId('');
                  } else if (next === 'client') {
                    setSiteId('');
                  }
                }}
                options={[
                  { value: 'global', label: 'Parque inteiro (Global)' },
                  { value: 'client', label: 'Cliente específico' },
                  { value: 'site', label: 'Site específico' },
                ]}
              />
            </div>

            {scopeKind !== 'global' && (
              <div>
                <label className='mb-1 block text-xs font-medium text-muted'>Cliente</label>
                <Select
                  value={clientId}
                  onChange={(e) => {
                    setClientId(e.target.value);
                    setSiteId('');
                  }}
                  options={[
                    { value: '', label: 'Selecione um cliente...' },
                    ...(clientsQuery.data ?? []).map((c) => ({ value: c.id, label: c.name })),
                  ]}
                />
              </div>
            )}

            {scopeKind === 'site' && (
              <div>
                <label className='mb-1 block text-xs font-medium text-muted'>Site</label>
                <Select
                  value={siteId}
                  onChange={(e) => setSiteId(e.target.value)}
                  disabled={!clientId}
                  options={[
                    { value: '', label: 'Selecione um site...' },
                    ...(sitesQuery.data ?? []).map((s) => ({ value: s.id, label: s.name })),
                  ]}
                />
              </div>
            )}

            <div>
              <label className='mb-1 block text-xs font-medium text-muted'>
                Incluir tags (opcional)
              </label>
              <Input
                value={includeTagsRaw}
                onChange={(e) => setIncludeTagsRaw(e.target.value)}
                placeholder='ex.: financeiro, notebooks'
              />
            </div>

            <div>
              <label className='mb-1 block text-xs font-medium text-muted'>
                Excluir tags (opcional)
              </label>
              <Input
                value={excludeTagsRaw}
                onChange={(e) => setExcludeTagsRaw(e.target.value)}
                placeholder='ex.: servidor, legado'
              />
            </div>
          </div>
        )}

        <div className='space-y-2'>
          <div className='flex flex-wrap items-center justify-between gap-2'>
            <div className='flex items-center gap-1 rounded-lg border border-border bg-surface-light p-1'>
              <button
                type='button'
                onClick={() => setTab('custom')}
                className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                  tab === 'custom'
                    ? 'bg-primary text-white'
                    : 'text-muted hover:text-foreground'
                }`}
              >
                Apps Customizados
              </button>
              <button
                type='button'
                onClick={() => setTab('winget')}
                className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                  tab === 'winget'
                    ? 'bg-primary text-white'
                    : 'text-muted hover:text-foreground'
                }`}
              >
                Winget
              </button>
            </div>
            <div className='w-full sm:w-64'>
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  tab === 'custom' ? 'Buscar app customizado...' : 'Buscar pacote Winget...'
                }
              />
            </div>
          </div>

          {tab === 'winget' && (
            <div className='flex gap-2'>
              <Input
                value={manualWingetId}
                onChange={(e) => setManualWingetId(e.target.value)}
                placeholder='Ou informe um PackageId Winget manualmente (ex.: AnyDesk.AnyDesk)'
              />
              <Button
                size='sm'
                variant='secondary'
                onClick={addManualWinget}
                disabled={!manualWingetId.trim()}
              >
                Adicionar
              </Button>
            </div>
          )}

          <div className='max-h-52 overflow-y-auto rounded-lg border border-border bg-surface'>
            {catalogQuery.isLoading ? (
              <div className='p-4'>
                <Loading message='Carregando catálogo...' />
              </div>
            ) : catalogItems.length === 0 ? (
              <p className='p-4 text-center text-xs text-muted'>
                {tab === 'custom'
                  ? 'Nenhum app customizado com instalador enviado encontrado.'
                  : 'Nenhum pacote Winget encontrado para este filtro.'}
              </p>
            ) : (
              <div className='divide-y divide-border'>
                {catalogItems.map((item) => {
                  const isChecked = selected.some(
                    (s) =>
                      s.packageId.toLowerCase() === item.packageId.toLowerCase() &&
                      s.installationType === tab,
                  );
                  return (
                    <label
                      key={`${tab}-${item.packageId}`}
                      className='flex cursor-pointer items-center justify-between gap-3 px-3 py-2 hover:bg-surface-light'
                    >
                      <div className='flex min-w-0 items-center gap-2.5'>
                        <input
                          type='checkbox'
                          checked={isChecked}
                          onChange={() => togglePackage(item)}
                          className='h-4 w-4 rounded border-border'
                        />
                        <div className='min-w-0'>
                          <p className='truncate text-sm font-medium text-foreground'>
                            {item.name || item.packageId}
                          </p>
                          <p className='truncate font-mono text-xs text-muted'>
                            {item.packageId}
                            {item.version ? ` · v${item.version}` : ''}
                          </p>
                        </div>
                      </div>
                      <Badge color={tab === 'custom' ? 'primary' : 'slate'}>
                        {tab === 'custom' ? 'Custom' : 'Winget'}
                      </Badge>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {selected.length > 0 && (
          <div className='flex flex-wrap items-center gap-1.5'>
            <span className='text-xs font-medium text-muted'>Selecionados:</span>
            {selected.map((s) => (
              <Badge key={`${s.installationType}-${s.packageId}`} color='primary'>
                {s.name} ({s.installationType})
                <button
                  type='button'
                  aria-label={`Remover ${s.packageId}`}
                  className='ml-1.5 hover:opacity-75'
                  onClick={() =>
                    setSelected((prev) =>
                      prev.filter(
                        (p) =>
                          !(
                            p.packageId === s.packageId &&
                            p.installationType === s.installationType
                          ),
                      ),
                    )
                  }
                >
                  ×
                </button>
              </Badge>
            ))}
          </div>
        )}

        <div className='grid gap-3 sm:grid-cols-2'>
          <div>
            <label className='mb-1 block text-xs font-medium text-muted'>
              Comportamento (Winget)
            </label>
            <Select
              value={actionType}
              onChange={(e) => setActionType(e.target.value)}
              options={ACTION_OPTIONS}
            />
          </div>
          <div className='space-y-1.5 self-end'>
            <label className='flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface-light px-3 py-1.5 text-xs text-foreground'>
              <input
                type='checkbox'
                checked={forceCache}
                onChange={(e) => setForceCache(e.target.checked)}
                className='h-4 w-4 rounded border-border'
              />
              <span>Forçar cache mesmo se já instalado (formar seed)</span>
            </label>
            <label className='flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface-light px-3 py-1.5 text-xs text-foreground'>
              <input
                type='checkbox'
                checked={pinArtifact}
                onChange={(e) => setPinArtifact(e.target.checked)}
                className='h-4 w-4 rounded border-border'
              />
              <span>Fixar no cache P2P (ignorar TTL de 20 dias)</span>
            </label>
            <label className='flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface-light px-3 py-1.5 text-xs text-foreground'>
              <input
                type='checkbox'
                checked={respectMaintenanceWindow}
                onChange={(e) => setRespectMaintenanceWindow(e.target.checked)}
                className='h-4 w-4 rounded border-border'
              />
              <span>Respeitar janela de manutenção do agente</span>
            </label>
          </div>
        </div>

        {target.mode === 'scope' && (
          <div className='rounded-lg border border-border bg-surface-light p-3 space-y-2'>
            <label className='flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground'>
              <input
                type='checkbox'
                checked={saveAsCampaign}
                onChange={(e) => setSaveAsCampaign(e.target.checked)}
                className='h-4 w-4 rounded border-border'
              />
              <span>Salvar como Campanha de Pré-carga (acompanhar prontidão e converter em política depois)</span>
            </label>
            {saveAsCampaign && (
              <div className='grid gap-3 sm:grid-cols-3 pt-1'>
                <div className='sm:col-span-2'>
                  <label className='mb-1 block text-xs font-medium text-muted'>
                    Nome da campanha (opcional)
                  </label>
                  <Input
                    value={campaignName}
                    onChange={(e) => setCampaignName(e.target.value)}
                    placeholder='ex.: Rollout ERP Financeiro Q1'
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
                    value={readinessThreshold}
                    onChange={(e) => setReadinessThreshold(e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {dispatchResult && (
          <div className='rounded-lg border border-success/40 bg-success/10 px-3 py-2.5 text-xs'>
            <p className='font-semibold text-foreground'>
              Lote despachado ({dispatchResult.totalAgents} agente(s) no escopo)
            </p>
            <p className='mt-1 text-muted'>
              Imediatos: <strong className='text-foreground'>{dispatchResult.dispatched}</strong> ·
              Na fila (offline):{' '}
              <strong className='text-foreground'>{dispatchResult.queued}</strong> · Em manutenção:{' '}
              <strong className='text-foreground'>{dispatchResult.skippedMaintenance}</strong> ·
              Falhas: <strong className='text-foreground'>{dispatchResult.failed}</strong>
            </p>
          </div>
        )}

        {statusPackage && (
          <div className='rounded-lg border border-border bg-surface-light p-3'>
            <div className='flex flex-wrap items-center justify-between gap-2'>
              <div>
                <p className='text-xs font-semibold text-foreground'>
                  Prontidão do cache P2P: {statusPackage.packageId}
                </p>
                {statusQuery.data && (
                  <p className='text-xs text-muted'>
                    {statusQuery.data.cachedCount} de {statusQuery.data.totalAgents} agente(s) já
                    têm o instalador em cache
                  </p>
                )}
              </div>
              <div className='flex items-center gap-2'>
                <Button
                  size='sm'
                  variant='ghost'
                  loading={statusQuery.isFetching}
                  onClick={() => void statusQuery.refetch()}
                >
                  <Icon name='refresh' className='h-3.5 w-3.5' />
                  Atualizar status
                </Button>
                {onCreatePolicy && (
                  <Button
                    size='sm'
                    variant='secondary'
                    onClick={() =>
                      onCreatePolicy({
                        packageId: statusPackage.packageId,
                        actionType,
                        installationType: statusPackage.installationType,
                        version: statusPackage.version ?? undefined,
                      })
                    }
                  >
                    <Icon name='add' className='h-3.5 w-3.5' />
                    Criar política com este pacote
                  </Button>
                )}
              </div>
            </div>
            {statusQuery.data && statusQuery.data.agents.length > 0 && (
              <div className='mt-2 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto'>
                {statusQuery.data.agents.slice(0, 30).map((ag) => (
                  <Badge key={ag.agentId} color={ag.cached ? 'success' : 'slate'}>
                    {ag.hostname}: {ag.cached ? 'Em cache' : ag.isOnline ? 'Pendente' : 'Offline'}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        )}

        <div className='flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3'>
          <div>
            {selected.length > 0 && (
              <Button
                size='sm'
                variant='ghost'
                onClick={() => setStatusPackage(selected[0])}
              >
                <Icon name='visibility' className='h-4 w-4' />
                Verificar prontidão
              </Button>
            )}
          </div>
          <div className='flex items-center gap-2'>
            <Button
              variant='ghost'
              size='sm'
              disabled={dispatchMutation.isPending}
              onClick={onClose}
            >
              Fechar
            </Button>
            <Button
              variant='primary'
              size='sm'
              disabled={selected.length === 0 || scopeInvalid}
              loading={dispatchMutation.isPending}
              onClick={() => void dispatchMutation.mutateAsync()}
            >
              <Icon name='download' className='h-4 w-4' />
              Disparar pré-carga P2P ({selected.length})
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
