import { formatDate } from '@/utils/format';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { SiteCustomFieldsCard } from '@/components/custom-fields/SiteCustomFieldsCard';
import { useClient } from '@/hooks/useClients';
import { useSite, useDeleteSite } from '@/hooks/useSites';
import { useAgentsBySite } from '@/hooks/useAgents';
import { useTicketsBySite } from '@/hooks/useTickets';
import { useLogs } from '@/hooks/useLogs';
import { useDashboardSummary } from '@/hooks/useDashboardSummary';
import { useDashboardRealtime } from '@/hooks/useDashboardRealtime';
import { useNowTick } from '@/hooks/useNowTick';
import { useSoftwareInventorySnapshot } from '@/hooks/useSoftwareInventory';
import { useSendScopeNotification } from '@/hooks/useAgentAlerts';
import { useAuthorization } from '@/auth/authorization';
import { Icon, Button, Card, CardHeader, ConfirmDialog, ErrorDisplay, Loading, PageHeader, StatCard, EmptyState } from '@/components/ui';
import { NotesPanel } from '@/components/notes/NotesPanel';
import { ScopedFilesTab } from '@/components/files/ScopedFilesTab';
import { AgentCollectionView } from '@/components/agents/AgentCollectionView';
import { AgentContextMenu } from '@/components/agents/AgentContextMenu';
import { AgentBulkActionsBar } from '@/components/agents/AgentBulkActionsBar';
import type { AgentCardAgent } from '@/components/agents/AgentCard';
import { DetailTabs, resolveDetailTab, type DetailTab } from '@/components/entity/DetailTabs';
import { CreateDeployTokenModal } from '@/components/entity/CreateDeployTokenModal';
import { RecentTicketsCard } from '@/components/entity/RecentTicketsCard';
import { RecentLogsCard } from '@/components/entity/RecentLogsCard';
import { DashboardSummaryCard } from '@/components/entity/DashboardSummaryCard';
import { EntityHeaderActions, type EntityHeaderActionItem } from '@/components/entity/EntityHeaderActions';
import { normalizeDashboardWindow } from '@/components/entity/WindowSelector';
import { SiteFormModal } from '@/components/entity/SiteFormModal';
import NotificationComposerModal, { type NotificationPayload } from '@/components/notifications/NotificationComposerModal';
import { TransferBeforeDeleteModal } from '@/components/agents/TransferBeforeDeleteModal';
import { MaintenanceModeModal } from '@/components/agents/MaintenanceModeModal';
import { ScopePoliciesTab } from '@/components/automation/ScopePoliciesTab';
import { ClientAssetsTab } from '@/components/assets/ClientAssetsTab';
import { SiteNetworkTab } from '@/components/network/SiteNetworkTab';
import { isAgentOnlineNow } from '@/utils/agentStatus';
import { ensureArray } from '@/utils/ensureArray';
import { AlertScopeType } from '@/api';
import type { Agent, Ticket, LogEntry } from '@/api';
import type { DashboardWindow } from '@/api/dashboard';
import toast from 'react-hot-toast';

function scrollToSection(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/**
 * Abas do site. `info` concentra o resumo/notas/informações/campos
 * customizados e é a aba PADRÃO (mesmo desenho do ClientDetail): era o bloco
 * que ficava acima da barra e empurrava as abas para baixo da dobra.
 */
type SiteTab = 'info' | 'agentes' | 'rede' | 'ativos' | 'chamados' | 'policies' | 'docs';
type SiteDocsSubTab = 'arquivos' | 'logs';

const SITE_DOCS_SUBTAB_IDS: SiteDocsSubTab[] = ['arquivos', 'logs'];
const LEGACY_SITE_TAB_MAP: Record<string, SiteDocsSubTab> = {
  arquivos: 'arquivos',
  logs: 'logs',
};


export default function SiteDetail() {
  const { id: clientId, siteId } = useParams<{ id: string; siteId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  // "range" (não "window") para não sombrear o objeto global window.
  const [range, setRange] = useState<DashboardWindow>(() =>
    normalizeDashboardWindow(searchParams.get('window')),
  );

  const [editSiteOpen, setEditSiteOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deployModalOpen, setDeployModalOpen] = useState(false);
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [maintenanceModalMode, setMaintenanceModalMode] = useState<'enable' | 'disable' | null>(null);
  const [agentMenu, setAgentMenu] = useState<{ x: number; y: number; agent: AgentCardAgent } | null>(null);
  // Seleção múltipla da aba Agentes (ações em massa).
  const [selectedAgentIds, setSelectedAgentIds] = useState<ReadonlySet<string>>(
    () => new Set<string>(),
  );
  // Seção a rolar DEPOIS que a aba Info montar (ex.: StatCard "Softwares
  // instalados"). O alvo não existe no DOM enquanto outra aba está ativa.
  const pendingScrollRef = useRef<string | null>(null);

  const client = useClient(clientId!);
  const site = useSite(clientId!, siteId!);
  const agents = useAgentsBySite(siteId!);
  const deleteSite = useDeleteSite();
  const tickets = useTicketsBySite(siteId!);
  const logs = useLogs({ siteId, limit: 8 });
  const softwareSnapshot = useSoftwareInventorySnapshot('site', undefined, siteId);
  const dashboard = useDashboardSummary(
    { clientId: clientId!, siteId: siteId! },
    range,
    { enabled: !!clientId && !!siteId },
  );
  const now = useNowTick(5_000);
  const sendScopeNotification = useSendScopeNotification();
  const { hasAnyPermission } = useAuthorization();
  const queryClient = useQueryClient();
  const isFetchingAutomation = useIsFetching({ queryKey: ['automationTasks'] }) > 0;
  const canManageMaintenance = hasAnyPermission(['Agents.Edit', 'agents.*', 'admin.*']);
  // Enviar notificação é uma ação de execução no endpoint (Agents.Execute).
  const canNotifyAgents = hasAnyPermission(['Agents.Execute', 'Agents.Edit', 'agents.*', 'admin.*']);
  const canEditSite = hasAnyPermission(['Sites.Edit', 'sites.*', 'admin.*']);
  const canViewNetwork = hasAnyPermission(['NetworkDevices.View', 'networkdevices.view', 'networkdevices.*', 'admin.*']);
  const canViewAssets = hasAnyPermission(['Assets.View', 'assets.view', 'assets.*', 'admin.*']);

  useDashboardRealtime(
    { clientId: clientId!, siteId: siteId! },
    range,
    !!clientId && !!siteId,
  );

  // Memoized normalized arrays — MUST be before any early return (Rules of Hooks)
  const ticketsArray = useMemo(() => ensureArray<Ticket>(tickets.data), [tickets.data]);
  const logsArray = useMemo(() => ensureArray<LogEntry>(logs.data), [logs.data]);
  const agentsArray = useMemo(() => ensureArray<Agent>(agents.data), [agents.data]);
  const allowedSiteTabIds = useMemo<SiteTab[]>(
    () => [
      'info',
      'agentes',
      ...(canViewNetwork ? (['rede'] as const) : []),
      ...(canViewAssets ? (['ativos'] as const) : []),
      'chamados',
      'policies',
      'docs',
    ],
    [canViewNetwork, canViewAssets],
  );

  const siteTabs = useMemo<DetailTab<SiteTab>[]>(
    () => [
      { id: 'info', label: 'Info', icon: 'info' },
      { id: 'agentes', label: 'Agentes', icon: 'desktop_windows', badge: agentsArray.length },
      ...(canViewNetwork ? [{ id: 'rede' as const, label: 'Rede / SNMP', icon: 'lan' as const }] : []),
      ...(canViewAssets ? [{ id: 'ativos' as const, label: 'Ativos (CMDB)', icon: 'inventory_2' as const }] : []),
      { id: 'chamados', label: 'Chamados', icon: 'confirmation_number', badge: ticketsArray.length },
      { id: 'policies', label: 'Políticas', icon: 'verified_user' },
      { id: 'docs', label: 'Docs & Logs', icon: 'folder', badge: logsArray.length },
    ],
    [ticketsArray.length, logsArray.length, agentsArray.length, canViewNetwork, canViewAssets],
  );
  const resolvedClientName = client.data?.name ?? '';
  const resolvedSiteName = site.data?.name ?? '';
  const agentsWithSite = useMemo(
    () =>
      agentsArray.map((agent) => ({
        ...agent,
        clientName: resolvedClientName,
        clientId: clientId!,
        siteName: resolvedSiteName,
      })),
    [agentsArray, resolvedClientName, clientId, resolvedSiteName],
  );

  // Agentes selecionados na aba Agentes (ações em massa).
  const selectedAgents = useMemo(
    () => agentsWithSite.filter((agent) => selectedAgentIds.has(agent.id)),
    [agentsWithSite, selectedAgentIds],
  );

  const rawTab = searchParams.get('tab');
  const legacyDocsSubTab = rawTab ? LEGACY_SITE_TAB_MAP[rawTab] : undefined;

  // Aba ativa lida da querystring (?tab=chamados, ?tab=agentes...). Deep links
  // legados (?tab=arquivos|logs) abrem Docs & Logs na sub-aba correspondente.
  const activeTab = useMemo<SiteTab>(
    () => (legacyDocsSubTab ? 'docs' : resolveDetailTab(rawTab, allowedSiteTabIds, 'info')),
    [legacyDocsSubTab, rawTab, allowedSiteTabIds],
  );

  const activeDocsSubTab = useMemo<SiteDocsSubTab>(() => {
    if (legacyDocsSubTab) return legacyDocsSubTab;
    return resolveDetailTab(searchParams.get('subtab'), SITE_DOCS_SUBTAB_IDS, 'arquivos');
  }, [legacyDocsSubTab, searchParams]);

  // Rola até a seção pendente assim que a aba Info entra no DOM.
  useEffect(() => {
    const sectionId = pendingScrollRef.current;
    if (!sectionId) return;
    pendingScrollRef.current = null;
    scrollToSection(sectionId);
  }, [activeTab]);

  if (client.isLoading || site.isLoading) return <Loading />;
  if (client.isError || site.isError || !client.data || !site.data) {
    return (
      <ErrorDisplay
        onRetry={() => {
          void client.refetch();
          void site.refetch();
        }}
      />
    );
  }

  const currentClient = client.data;
  const currentSite = site.data;

  const handleWindowChange = (value: DashboardWindow) => {
    setRange(value);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value === '24h') {
          next.delete('window');
        } else {
          next.set('window', value);
        }
        return next;
      },
      { replace: true },
    );
  };

  // Troca de aba usa `replace` para NÃO empilhar entradas no histórico e
  // preserva o `?window=` vigente (updater funcional evita closure obsoleta).
  // `info` é o padrão: sai da URL, como acontecia com `chamados` antes.
  const handleSelectTab = (tab: SiteTab) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (tab === 'info') {
          next.delete('tab');
        } else {
          next.set('tab', tab);
        }
        if (tab !== 'docs') {
          next.delete('subtab');
        }
        return next;
      },
      { replace: true },
    );
  };

  const handleSelectDocsSubTab = (subtab: SiteDocsSubTab) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('tab', 'docs');
        next.set('subtab', subtab);
        return next;
      },
      { replace: true },
    );
  };

  // StatCards levam até a aba correspondente; a barra fica logo abaixo deles,
  // então rolamos até ela para dar feedback visível ao clique.
  const goToTab = (tab: SiteTab) => {
    handleSelectTab(tab);
    scrollToSection('site-tabs-tablist');
  };

  /**
   * StatCards que apontam para uma seção DENTRO da aba Info (ex.: inventário de
   * software). Se a aba já está ativa, rola na hora; senão deixa a seção
   * pendente para o efeito rolar assim que o painel montar.
   */
  const goToInfoSection = (sectionId: string) => {
    if (activeTab === 'info') {
      scrollToSection(sectionId);
      return;
    }
    pendingScrollRef.current = sectionId;
    handleSelectTab('info');
  };

  const toggleAgentSelection = (agent: AgentCardAgent, next: boolean) => {
    setSelectedAgentIds((prev) => {
      const copy = new Set(prev);
      if (next) copy.add(agent.id);
      else copy.delete(agent.id);
      return copy;
    });
  };

  const toggleSelectAllAgents = (list: readonly AgentCardAgent[], next: boolean) => {
    setSelectedAgentIds((prev) => {
      const copy = new Set(prev);
      for (const agent of list) {
        if (next) copy.add(agent.id);
        else copy.delete(agent.id);
      }
      return copy;
    });
  };

  const clearAgentSelection = () => setSelectedAgentIds(new Set<string>());

  const recentTickets = ticketsArray.slice(0, 8);
  const recentLogs = logsArray.slice(0, 8);
  const totalAgents = agentsArray.length;
  const onlineAgents = agentsArray.filter((agent) => isAgentOnlineNow(agent, now)).length;
  const totalTickets = ticketsArray.length;
  const totalInstalledSoftware = softwareSnapshot.data?.totalInstalled ?? 0;
  const isRefreshing =
    client.isFetching ||
    site.isFetching ||
    agents.isFetching ||
    tickets.isFetching ||
    logs.isFetching ||
    softwareSnapshot.isFetching ||
    dashboard.isFetching ||
    isFetchingAutomation;
  const handleRefreshAll = () => {
    void client.refetch();
    void site.refetch();
    void agents.refetch();
    void tickets.refetch();
    void logs.refetch();
    void softwareSnapshot.refetch();
    void dashboard.refetch();
    void queryClient.invalidateQueries({ queryKey: ['automationTasks'] });
  };

  const handleDelete = () => {
    if (agentsArray.length > 0) {
      setTransferModalOpen(true);
    } else {
      setDeleteOpen(true);
    }
  };

  const confirmDeleteSite = () => {
    deleteSite.mutate(
      { clientId: currentClient.id, id: currentSite.id },
      {
        onSuccess: () => {
          toast.success('Site excluído com sucesso');
          navigate(`/clients/${currentClient.id}`);
        },
        onError: (error) => toast.error(error.message || 'Erro ao excluir site'),
      },
    );
  };

  const handleTransferAndDelete = () => {
    setTransferModalOpen(false);
    deleteSite.mutate(
      { clientId: currentClient.id, id: currentSite.id },
      {
        onSuccess: () => {
          toast.success('Site excluído com sucesso');
          navigate(`/clients/${currentClient.id}`);
        },
        onError: (error) => toast.error(error.message || 'Erro ao excluir site após transferência'),
      },
    );
  };

  const handleNotifyConfirm = async (data: NotificationPayload) => {
    const result = await sendScopeNotification.mutateAsync({
      scopeType: AlertScopeType.Site,
      scopeClientId: currentClient.id,
      scopeSiteId: currentSite.id,
      title: data.title,
      message: data.message,
      alertType: data.alertType,
      timeoutSeconds: data.timeoutSeconds,
      icon: data.icon,
    });

    const failed = result.failedCount > 0 ? ` (${result.failedCount} falha(s))` : '';
    toast.success(
      `Notificação enviada para ${result.dispatchedCount} de ${result.totalAgents} agente(s) do site${failed}.`,
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={currentSite.name}
        description={`Cliente: ${currentClient.name}`}
        onBack={() => navigate(`/clients/${currentClient.id}`)}
        backLabel="Voltar para o cliente"
        breadcrumb={
          <>
            <Link to="/clients" className="hover:text-foreground hover:underline">
              Clientes
            </Link>
            <span className="mx-1.5 text-muted/60">/</span>
            <Link
              to={`/clients/${currentClient.id}`}
              className="hover:text-foreground hover:underline"
            >
              {currentClient.name}
            </Link>
            <span className="mx-1.5 text-muted/60">/</span>
            <span className="text-muted-foreground">{currentSite.name}</span>
          </>
        }
      >
        <EntityHeaderActions
          isActive={currentSite.isActive}
          range={range}
          onRangeChange={handleWindowChange}
          onRefresh={handleRefreshAll}
          isRefreshing={isRefreshing}
          menuTitle="Ações do site"
          actions={[
            {
              id: 'notify',
              label: 'Notificar',
              icon: 'notifications',
              onClick: () => setNotifyOpen(true),
              disabled: totalAgents === 0 || !canNotifyAgents,
              title: !canNotifyAgents
                ? 'Sem permissão para executar ações nos agentes'
                : totalAgents === 0
                  ? 'Nenhum agente neste site'
                  : 'Enviar notificação para todos os agentes do site',
            },
            ...(canManageMaintenance
              ? [
                  {
                    id: 'maintenance',
                    label: 'Manutenção',
                    icon: 'build' as const,
                    onClick: () => setMaintenanceModalMode('enable'),
                    disabled: totalAgents === 0,
                    title:
                      totalAgents === 0
                        ? 'Nenhum agente neste site'
                        : 'Colocar todos os agentes do site em modo de manutenção',
                  },
                ]
              : []),
            {
              id: 'knowledge',
              label: 'Conhecimento',
              icon: 'menu_book',
              onClick: () => navigate(`/knowledge?clientId=${currentClient.id}`),
            },
            {
              id: 'edit',
              label: 'Editar',
              icon: 'edit',
              onClick: () => setEditSiteOpen(true),
            },
            {
              id: 'delete',
              label: 'Excluir site',
              icon: 'delete',
              onClick: handleDelete,
              variant: 'danger',
              iconOnlyDesktop: true,
              title: 'Excluir site',
            },
          ] satisfies EntityHeaderActionItem[]}
        />
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          icon="desktop_windows"
          label="Agentes"
          value={agents.isLoading ? '—' : totalAgents}
          tone="primary"
          onClick={() => goToTab('agentes')}
          active={activeTab === 'agentes'}
          trend={
            !agents.isLoading && totalAgents > 0 ? (
              <span className={`text-xs font-medium ${onlineAgents > 0 ? 'text-success' : 'text-muted'}`}>
                {onlineAgents}/{totalAgents} online
              </span>
            ) : undefined
          }
        />
        <StatCard
          icon="confirmation_number"
          label="Chamados"
          value={dashboard.isLoading ? (tickets.isLoading ? '—' : totalTickets) : dashboard.data?.tickets.open ?? totalTickets}
          tone="warning"
          onClick={() => goToTab('chamados')}
          active={activeTab === 'chamados'}
          trend={
            dashboard.data && dashboard.data.tickets.slaBreachedOpen > 0 ? (
              <span className="text-xs font-medium text-danger">
                {dashboard.data.tickets.slaBreachedOpen} SLA violado
              </span>
            ) : undefined
          }
        />
        <StatCard
          icon="web_asset"
          label="Softwares instalados"
          value={softwareSnapshot.isLoading ? '—' : totalInstalledSoftware}
          tone="success"
          onClick={() => goToInfoSection('site-software')}
        />
        <StatCard
          icon="article"
          label={`Logs ${range}`}
          value={dashboard.isLoading ? (logs.isLoading ? '—' : recentLogs.length) : dashboard.data?.logs.total ?? recentLogs.length}
          tone="accent"
          onClick={() => {
            handleSelectDocsSubTab('logs');
            scrollToSection('site-tabs-tablist');
          }}
          active={activeTab === 'docs' && activeDocsSubTab === 'logs'}
        />
      </div>

      {/* Abas de recursos: Info · Chamados · Logs · Agentes */}
      <DetailTabs
        tabs={siteTabs}
        active={activeTab}
        onChange={handleSelectTab}
        ariaLabel="Seções do site"
        panelIdPrefix="site-tabs"
      />

      <div
        id="site-tabs-panel"
        role="tabpanel"
        aria-labelledby={`site-tabs-tab-${activeTab}`}
      >
        {activeTab === 'info' && (
          <div className="space-y-6">
          <section id="site-dashboard">
            {dashboard.data ? (
              <DashboardSummaryCard
                data={dashboard.data}
                title="Resumo do Site"
                subtitle={`Agregado da janela ${range}`}
              />
            ) : dashboard.isLoading ? (
              <Card>
                <CardHeader title="Resumo do Site" subtitle={`Agregado da janela ${range}`} />
                <p className="text-sm text-muted">Carregando resumo...</p>
              </Card>
            ) : (
              <Card>
                <CardHeader title="Resumo do Site" subtitle={`Agregado da janela ${range}`} />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-muted">Não foi possível carregar o resumo desta janela.</p>
                  <Button size="sm" variant="secondary" onClick={() => void dashboard.refetch()}>
                    Tentar novamente
                  </Button>
                </div>
              </Card>
            )}
          </section>

          <div className="grid gap-6 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <NotesPanel entityType="site" entityId={currentSite.id} title="Notas do Site" />
            </div>

            <Card>
              <CardHeader title="Informações" />
              <dl className="space-y-3 text-sm">
                <div>
                  <dt className="text-muted">Cliente</dt>
                  <dd className="mt-0.5">
                    <Link
                      to={`/clients/${currentClient.id}`}
                      className="text-primary hover:underline"
                    >
                      {currentClient.name}
                    </Link>
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Status</dt>
                  <dd className="mt-0.5 text-foreground">{currentSite.isActive ? 'Ativo' : 'Inativo'}</dd>
                </div>
                <div>
                  <dt className="text-muted">Observações</dt>
                  <dd className="mt-0.5 whitespace-pre-wrap text-foreground">{currentSite.notes ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-muted">Criado em</dt>
                  <dd className="mt-0.5 text-foreground">
                    {formatDate(currentSite.createdAt)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Atualizado em</dt>
                  <dd className="mt-0.5 text-foreground">
                    {formatDate(currentSite.updatedAt)}
                  </dd>
                </div>
                <div className="border-t border-border pt-3" id="site-software">
                  <dt className="text-muted">Inventário de software</dt>
                  <dd className="mt-0.5 text-foreground">
                    {softwareSnapshot.isLoading
                      ? '—'
                      : `${softwareSnapshot.data?.distinctSoftware ?? 0} softwares distintos em ${softwareSnapshot.data?.distinctAgents ?? 0} agente(s)`}
                  </dd>
                </div>
              </dl>
            </Card>
          </div>

          <SiteCustomFieldsCard clientId={currentClient.id} siteId={currentSite.id} canEdit={canEditSite} />
          </div>
        )}

        {activeTab === 'rede' && (
          <SiteNetworkTab clientId={currentClient.id} siteId={currentSite.id} />
        )}

        {activeTab === 'ativos' && (
          <ClientAssetsTab clientId={currentClient.id} siteId={currentSite.id} />
        )}

        {activeTab === 'chamados' && (
          <RecentTicketsCard
            tickets={recentTickets}
            total={totalTickets}
            isLoading={tickets.isLoading}
            emptyMessage="Nenhum chamado neste site"
            onSelect={(ticket) => navigate(`/tickets/${ticket.id}`)}
            onViewAll={() => navigate('/tickets')}
          />
        )}

        {activeTab === 'agentes' && (
          <Card>
            <CardHeader
              title="Agentes"
              subtitle={`${onlineAgents} de ${totalAgents} online`}
              action={
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="ghost" onClick={() => navigate(`/agents?client=${currentClient.id}&site=${currentSite.id}`)}>
                    <Icon name="group" className="h-4 w-4" /> Gerenciar
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setDeployModalOpen(true)}
                    aria-label="Criar token de deploy"
                    title="Criar token de deploy"
                  >
                    <Icon name="key" className="h-4 w-4" /> Deploy
                  </Button>
                </div>
              }
            />
            {totalAgents === 0 && !agents.isLoading ? (
              <EmptyState
                icon="desktop_windows"
                title="Nenhum agente neste site"
                description="Gere um token de deploy para instalar o agente nas máquinas deste site."
                action={{ label: 'Criar token de deploy', onClick: () => setDeployModalOpen(true) }}
                className="py-8"
              />
            ) : (
              <>
                <AgentBulkActionsBar
                  agents={selectedAgents}
                  now={now}
                  scopeLabel="site"
                  onClear={clearAgentSelection}
                />
                <AgentCollectionView
                  agents={agentsWithSite}
                  now={now}
                  isLoading={agents.isLoading}
                  emptyMessage="Nenhum agente neste site"
                  showClient={false}
                  showSite={false}
                  filterable
                  selectable
                  selectedIds={selectedAgentIds}
                  onToggleSelect={toggleAgentSelection}
                  onToggleSelectAll={toggleSelectAllAgents}
                  onOpen={(agent) => navigate(`/agents/${agent.id}`)}
                  onContextMenu={(event, agent) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setAgentMenu({ x: event.clientX, y: event.clientY, agent });
                  }}
                />
              </>
            )}
          </Card>
        )}

        {activeTab === 'policies' && (
          <ScopePoliciesTab
            key={`site:${currentSite.id}:policies`}
            scope="site"
            clientId={currentClient.id}
            clientName={currentClient.name}
            siteId={currentSite.id}
            siteName={currentSite.name}
          />
        )}

        {activeTab === 'docs' && (
          <div className="space-y-4">
            <div
              role="tablist"
              aria-label="Sub-abas de Docs e Logs"
              className="flex flex-wrap items-center gap-1 rounded-xl border border-border bg-surface p-1"
            >
              {(
                [
                  { id: 'arquivos', label: 'Arquivos', icon: 'folder' },
                  { id: 'logs', label: 'Logs', icon: 'article' },
                ] as const
              ).map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  role="tab"
                  aria-selected={activeDocsSubTab === sub.id}
                  onClick={() => handleSelectDocsSubTab(sub.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    activeDocsSubTab === sub.id
                      ? 'bg-primary text-white'
                      : 'text-muted hover:text-foreground'
                  }`}
                >
                  <Icon name={sub.icon} className="h-3.5 w-3.5" />
                  {sub.label}
                </button>
              ))}
            </div>

            {activeDocsSubTab === 'arquivos' && (
              <Card>
                <ScopedFilesTab
                  scope={2}
                  clientId={currentClient.id}
                  siteId={currentSite.id}
                  entityName={currentSite.name}
                />
              </Card>
            )}

            {activeDocsSubTab === 'logs' && (
              <RecentLogsCard
                logs={recentLogs}
                total={logsArray.length}
                isLoading={logs.isLoading}
                emptyMessage="Nenhum log registrado neste site"
                onViewAll={() => navigate('/logs')}
              />
            )}
          </div>
        )}
      </div>

      {deployModalOpen && (
        <CreateDeployTokenModal
        open
        onClose={() => setDeployModalOpen(false)}
        clientId={currentClient.id}
        sites={[{ id: currentSite.id, name: currentSite.name }]}
        defaultSiteId={currentSite.id}
      />
      )}

      <SiteFormModal
        open={editSiteOpen}
        onClose={() => setEditSiteOpen(false)}
        clientId={currentClient.id}
        site={currentSite}
      />

      <ConfirmDialog
        open={deleteOpen}
        title="Excluir site"
        message={
          <>
            Tem certeza que deseja excluir o site{' '}
            <span className="font-semibold text-foreground">{currentSite.name}</span>? Esta ação não pode ser desfeita.
          </>
        }
        confirmLabel="Excluir"
        onConfirm={confirmDeleteSite}
        onClose={() => setDeleteOpen(false)}
        isLoading={deleteSite.isPending}
      />

      <TransferBeforeDeleteModal
        open={transferModalOpen}
        onClose={() => setTransferModalOpen(false)}
        entityType="site"
        entityName={currentSite.name}
        agentIds={agentsArray.map((a) => a.id)}
        sourceClientId={currentClient.id}
        onSuccess={handleTransferAndDelete}
      />

      {notifyOpen && (
        <NotificationComposerModal
          heading="Notificar agentes do site"
          targetLabel={currentSite.name}
          targetHint={`${totalAgents} agente(s) neste site`}
          recipientCount={totalAgents}
          recipientScopeLabel="este site"
          showSuccessToast={false}
          onClose={() => setNotifyOpen(false)}
          onConfirm={handleNotifyConfirm}
          isLoading={sendScopeNotification.isPending}
        />
      )}

      {agentMenu && (
        <AgentContextMenu
          agent={agentMenu.agent}
          now={now}
          position={agentMenu}
          onClose={() => setAgentMenu(null)}
        />
      )}

      <MaintenanceModeModal
        open={maintenanceModalMode !== null}
        mode={maintenanceModalMode ?? 'enable'}
        target={
          currentSite
            ? { scope: 'site', id: currentSite.id, name: currentSite.name, agentCount: totalAgents }
            : null
        }
        onClose={() => setMaintenanceModalMode(null)}
      />
    </div>
  );
}
