import { formatDate } from '@/utils/format';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { ClientCustomFieldsCard } from '@/components/custom-fields/ClientCustomFieldsCard';
import { useClient, useDeleteClient } from '@/hooks/useClients';
import { useSites } from '@/hooks/useSites';
import { useAgentsByClient } from '@/hooks/useAgents';
import { useTicketsByClient } from '@/hooks/useTickets';
import { useLogs } from '@/hooks/useLogs';
import { useDashboardSummary } from '@/hooks/useDashboardSummary';
import { useDashboardRealtime } from '@/hooks/useDashboardRealtime';
import { useNowTick } from '@/hooks/useNowTick';
import { useSoftwareInventorySnapshot } from '@/hooks/useSoftwareInventory';
import { useSendScopeNotification } from '@/hooks/useAgentAlerts';
import { useAuthorization } from '@/auth/authorization';
import { Icon, Button, Card, CardHeader, Loading, ErrorDisplay, StatCard, PageHeader, ConfirmDialog, EmptyState } from '@/components/ui';
import { NotesPanel } from '@/components/notes/NotesPanel';
import { ScopedFilesTab } from '@/components/files/ScopedFilesTab';
import { ClientFormModal } from '@/components/entity/ClientFormModal';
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
import NotificationComposerModal, { type NotificationPayload } from '@/components/notifications/NotificationComposerModal';
import { isAgentOnlineNow } from '@/utils/agentStatus';
import { TransferBeforeDeleteModal } from '@/components/agents/TransferBeforeDeleteModal';
import { MaintenanceModeModal } from '@/components/agents/MaintenanceModeModal';
import { ScopePoliciesTab } from '@/components/automation/ScopePoliciesTab';
import { ClientSsoSettingsTab } from './ClientSsoSettingsTab';
import { ClientDisplaysTab } from './ClientDisplaysTab';
import { ClientAssetsTab } from '@/components/assets/ClientAssetsTab';
import { ClientContractHoursTab } from '@/components/billing/ClientContractHoursTab';
import { ClientNetworkTab } from '@/components/network/ClientNetworkTab';
import { ensureArray } from '@/utils/ensureArray';
import { AlertScopeType } from '@/api';
import type { Site, Agent, Ticket, LogEntry } from '@/api';
import type { DashboardWindow } from '@/api/dashboard';
import toast from 'react-hot-toast';
import SiteList from './SiteList';

function scrollToSection(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/**
 * Abas do cliente. `info` concentra o resumo/notas/informações/campos
 * customizados e é a aba PADRÃO: era o bloco que ficava acima da barra e
 * empurrava as abas para baixo da dobra. ?tab=sites/chamados/logs/agentes
 * continua funcionando como deep link.
 */
type ClientTab = 'info' | 'sites' | 'agentes' | 'rede' | 'ativos' | 'chamados' | 'billing' | 'config';
type ClientConfigSubTab = 'policies' | 'arquivos' | 'logs' | 'displays' | 'sso';

const CLIENT_CONFIG_SUBTAB_IDS: ClientConfigSubTab[] = ['policies', 'arquivos', 'logs', 'displays', 'sso'];
const LEGACY_CLIENT_TAB_MAP: Record<string, ClientConfigSubTab> = {
  policies: 'policies',
  arquivos: 'arquivos',
  logs: 'logs',
  displays: 'displays',
  sso: 'sso',
};


export default function ClientDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [range, setRange] = useState<DashboardWindow>(() =>
    normalizeDashboardWindow(searchParams.get('window')),
  );

  const [editClientOpen, setEditClientOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deployModalOpen, setDeployModalOpen] = useState(false);
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [maintenanceModalMode, setMaintenanceModalMode] = useState<'enable' | 'disable' | null>(null);
  const [agentMenu, setAgentMenu] = useState<{ x: number; y: number; agent: AgentCardAgent } | null>(null);
  // Seleção múltipla da aba Agentes (ações em massa). Um Set evita duplicatas e
  // mantém o custo de toggle O(1) com centenas de agentes.
  const [selectedAgentIds, setSelectedAgentIds] = useState<ReadonlySet<string>>(
    () => new Set<string>(),
  );
  // Seção a rolar DEPOIS que a aba Info montar (ex.: StatCard "Softwares
  // instalados"). O alvo não existe no DOM enquanto outra aba está ativa.
  const pendingScrollRef = useRef<string | null>(null);

  const client = useClient(id!);
  const sites = useSites(id!, true);
  const agents = useAgentsByClient(id!);
  const tickets = useTicketsByClient(id!);
  const logs = useLogs({ clientId: id, limit: 8 });
  const softwareSnapshot = useSoftwareInventorySnapshot('client', id);
  const now = useNowTick(5_000);
  const deleteClient = useDeleteClient();
  const sendScopeNotification = useSendScopeNotification();
  const { hasAnyPermission } = useAuthorization();
  const queryClient = useQueryClient();
  const isFetchingAutomation = useIsFetching({ queryKey: ['automationTasks'] }) > 0;
  const canManageMaintenance = hasAnyPermission(['Agents.Edit', 'agents.*', 'admin.*']);
  // Enviar notificação é uma ação de execução no endpoint (Agents.Execute).
  const canNotifyAgents = hasAnyPermission(['Agents.Execute', 'Agents.Edit', 'agents.*', 'admin.*']);
  const canEditClient = hasAnyPermission(['Clients.Edit', 'clients.*', 'admin.*']);
  const canViewSso = hasAnyPermission([
    'ClientPortalSso.View',
    'ClientPortalSso.Edit',
    'Clients.View',
    'clients.*',
    'admin.*',
  ]);
  const canViewBilling = hasAnyPermission([
    'Billing.View',
    'billing.view',
    'billing.*',
    'admin.*',
  ]);
  const canViewNetwork = hasAnyPermission([
    'NetworkDevices.View',
    'networkdevices.view',
    'networkdevices.*',
    'admin.*',
  ]);
  const canViewAssets = hasAnyPermission([
    'Assets.View',
    'assets.view',
    'assets.*',
    'admin.*',
  ]);
  const canEditSso = hasAnyPermission([
    'ClientPortalSso.Edit',
    'Clients.Edit',
    'clients.*',
    'admin.*',
  ]);
  const clientDashboard = useDashboardSummary({ clientId: id! }, range, { enabled: !!id });

  // Subscribe to client-scoped NATS dashboard events for targeted refetch.
  useDashboardRealtime({ clientId: id! }, range, !!id);

  // Memoized normalized arrays — MUST be before any early return (Rules of Hooks)
  const sitesArray = useMemo(() => ensureArray<Site>(sites.data), [sites.data]);
  const agentsArray = useMemo(() => ensureArray<Agent>(agents.data), [agents.data]);
  const siteNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const site of sitesArray) map.set(site.id, site.name);
    return map;
  }, [sitesArray]);
  const ticketsArray = useMemo(() => ensureArray<Ticket>(tickets.data), [tickets.data]);
  const logsArray = useMemo(() => ensureArray<LogEntry>(logs.data), [logs.data]);

  const rawTab = searchParams.get('tab');
  const legacySubTab = rawTab ? LEGACY_CLIENT_TAB_MAP[rawTab] : undefined;

  const allowedClientTabIds = useMemo<ClientTab[]>(
    () => [
      'info',
      'sites',
      'agentes',
      ...(canViewNetwork ? (['rede'] as const) : []),
      ...(canViewAssets ? (['ativos'] as const) : []),
      'chamados',
      ...(canViewBilling ? (['billing'] as const) : []),
      'config',
    ],
    [canViewNetwork, canViewAssets, canViewBilling],
  );

  // Aba ativa lida da querystring (?tab=sites, ?tab=agentes...). Deep links
  // legados (?tab=policies|arquivos|logs|displays|sso) redirecionam para Config & Docs.
  const activeTab = useMemo<ClientTab>(
    () => (legacySubTab ? 'config' : resolveDetailTab(rawTab, allowedClientTabIds, 'info')),
    [legacySubTab, rawTab, allowedClientTabIds],
  );

  const activeConfigSubTab = useMemo<ClientConfigSubTab>(() => {
    if (legacySubTab) return legacySubTab;
    return resolveDetailTab(searchParams.get('subtab'), CLIENT_CONFIG_SUBTAB_IDS, 'policies');
  }, [legacySubTab, searchParams]);

  // Rola até a seção pendente assim que a aba Info entra no DOM. O ref (e não
  // estado) evita um render extra: o valor só é lido no efeito.
  useEffect(() => {
    const sectionId = pendingScrollRef.current;
    if (!sectionId) return;
    pendingScrollRef.current = null;
    scrollToSection(sectionId);
  }, [activeTab]);

  const clientTabs = useMemo<DetailTab<ClientTab>[]>(
    () => [
      { id: 'info', label: 'Info', icon: 'info' },
      { id: 'sites', label: 'Sites', icon: 'apartment', badge: sitesArray.length },
      { id: 'agentes', label: 'Agentes', icon: 'desktop_windows', badge: agentsArray.length },
      ...(canViewNetwork ? [{ id: 'rede' as const, label: 'Rede / SNMP', icon: 'lan' as const }] : []),
      ...(canViewAssets ? [{ id: 'ativos' as const, label: 'Ativos (CMDB)', icon: 'inventory_2' as const }] : []),
      { id: 'chamados', label: 'Chamados', icon: 'confirmation_number', badge: ticketsArray.length },
      ...(canViewBilling
        ? [{ id: 'billing' as const, label: 'Contrato & Horas', icon: 'attach_money' as const }]
        : []),
      { id: 'config', label: 'Config & Docs', icon: 'settings' },
    ],
    [sitesArray.length, ticketsArray.length, agentsArray.length, canViewNetwork, canViewAssets, canViewBilling],
  );

  const clientName = client.data?.name ?? '';
  const agentsWithClient = useMemo(
    () =>
      agentsArray.map((agent) => ({
        ...agent,
        clientName,
        clientId: id!,
        siteName: siteNameMap.get(agent.siteId),
      })),
    [agentsArray, clientName, id, siteNameMap],
  );

  // Agentes selecionados na aba Agentes (ações em massa). Derivado do Set para
  // que a barra sempre receba o objeto completo (nome/hostname/status).
  const selectedAgents = useMemo(
    () => agentsWithClient.filter((agent) => selectedAgentIds.has(agent.id)),
    [agentsWithClient, selectedAgentIds],
  );

  if (client.isLoading) return <Loading />;
  if (client.isError || !client.data) return <ErrorDisplay onRetry={() => void client.refetch()} />;

  const c = client.data;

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
  // `info` é o padrão: sai da URL, como acontecia com `sites` antes.
  const handleSelectTab = (tab: ClientTab) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (tab === 'info') {
          next.delete('tab');
        } else {
          next.set('tab', tab);
        }
        if (tab !== 'config') {
          next.delete('subtab');
        }
        return next;
      },
      { replace: true },
    );
  };

  const handleSelectConfigSubTab = (subtab: ClientConfigSubTab) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('tab', 'config');
        next.set('subtab', subtab);
        return next;
      },
      { replace: true },
    );
  };

  // StatCards levam até a aba correspondente; a barra fica logo abaixo deles,
  // então rolamos até ela para dar feedback visível ao clique.
  const goToTab = (tab: ClientTab) => {
    handleSelectTab(tab);
    scrollToSection('client-tabs-tablist');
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

  const handleDelete = () => {
    if (agentsArray.length > 0) {
      setTransferModalOpen(true);
    } else {
      setDeleteOpen(true);
    }
  };

  const confirmDeleteClient = () => {
    deleteClient.mutate(c.id, {
      onSuccess: () => {
        toast.success('Cliente excluído');
        navigate('/clients');
      },
      onError: (error) => toast.error(error.message || 'Erro ao excluir'),
    });
  };

  const handleTransferAndDelete = () => {
    setTransferModalOpen(false);
    deleteClient.mutate(c.id, {
      onSuccess: () => {
        toast.success('Cliente excluído');
        navigate('/clients');
      },
      onError: (error) => toast.error(error.message || 'Erro ao excluir cliente após transferência'),
    });
  };

  const handleNotifyConfirm = async (data: NotificationPayload) => {
    const result = await sendScopeNotification.mutateAsync({
      scopeType: AlertScopeType.Client,
      scopeClientId: c.id,
      title: data.title,
      message: data.message,
      alertType: data.alertType,
      timeoutSeconds: data.timeoutSeconds,
      icon: data.icon,
    });

    const failed = result.failedCount > 0 ? ` (${result.failedCount} falha(s))` : '';
    toast.success(
      `Notificação enviada para ${result.dispatchedCount} de ${result.totalAgents} agente(s) do cliente${failed}.`,
    );
  };

  const totalSites = sitesArray.length;
  const activeSitesList = sitesArray.filter((s) => s.isActive);
  const activeSites = activeSitesList.length;
  const inactiveSites = totalSites - activeSites;
  const totalAgents = agentsArray.length;
  const onlineAgents = agentsArray.filter((a) => isAgentOnlineNow(a, now)).length;
  const totalInstalledSoftware = softwareSnapshot.data?.totalInstalled ?? 0;
  const totalTickets = ticketsArray.length;
  const recentTickets = ticketsArray.slice(0, 6);
  const recentLogs = logsArray.slice(0, 8);
  const isRefreshing =
    client.isFetching ||
    sites.isFetching ||
    agents.isFetching ||
    tickets.isFetching ||
    logs.isFetching ||
    softwareSnapshot.isFetching ||
    clientDashboard.isFetching ||
    isFetchingAutomation;
  const handleRefreshAll = () => {
    void client.refetch();
    // A tabela de Sites usa a query global ['sites','all'] (SiteList); invalidar
    // o prefixo atualiza tanto ela quanto o resumo/badge desta página.
    void queryClient.invalidateQueries({ queryKey: ['sites'] });
    void queryClient.invalidateQueries({ queryKey: ['automationTasks'] });
    void agents.refetch();
    void tickets.refetch();
    void logs.refetch();
    void softwareSnapshot.refetch();
    void clientDashboard.refetch();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={c.name}
        description="Detalhes do Cliente"
        onBack={() => navigate('/clients')}
        backLabel="Voltar para clientes"
        breadcrumb={
          <>
            <Link to="/clients" className="hover:text-foreground hover:underline">
              Clientes
            </Link>
            <span className="mx-1.5 text-muted/60">/</span>
            <span className="text-muted-foreground">{c.name}</span>
          </>
        }
      >
        <EntityHeaderActions
          isActive={c.isActive}
          range={range}
          onRangeChange={handleWindowChange}
          onRefresh={handleRefreshAll}
          isRefreshing={isRefreshing}
          menuTitle="Ações do cliente"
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
                  ? 'Nenhum agente neste cliente'
                  : 'Enviar notificação para todos os agentes',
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
                        ? 'Nenhum agente neste cliente'
                        : 'Colocar todos os agentes do cliente em modo de manutenção',
                  },
                ]
              : []),
            {
              id: 'knowledge',
              label: 'Conhecimento',
              icon: 'menu_book',
              onClick: () => navigate(`/knowledge?clientId=${c.id}`),
            },
            {
              id: 'edit',
              label: 'Editar',
              icon: 'edit',
              onClick: () => setEditClientOpen(true),
            },
            {
              id: 'delete',
              label: 'Excluir cliente',
              icon: 'delete',
              onClick: handleDelete,
              variant: 'danger',
              iconOnlyDesktop: true,
              title: 'Excluir cliente',
            },
          ] satisfies EntityHeaderActionItem[]}
        />
      </PageHeader>

      {/* Stat Cards */}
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
          icon="apartment"
          label="Sites"
          value={sites.isLoading ? '—' : totalSites}
          tone="accent"
          onClick={() => goToTab('sites')}
          active={activeTab === 'sites'}
          trend={
            !sites.isLoading && totalSites > 0 ? (
              <span className="text-xs font-medium text-muted">
                {activeSites} {activeSites === 1 ? 'ativo' : 'ativos'}
                {inactiveSites > 0 &&
                  ` · ${inactiveSites} ${inactiveSites === 1 ? 'inativo' : 'inativos'}`}
              </span>
            ) : undefined
          }
        />
        <StatCard
          icon="web_asset"
          label="Softwares instalados"
          value={softwareSnapshot.isLoading ? '—' : totalInstalledSoftware}
          tone="success"
          onClick={() => goToInfoSection('client-software')}
        />
        <StatCard
          icon="confirmation_number"
          label="Chamados"
          value={clientDashboard.isLoading ? (tickets.isLoading ? '—' : totalTickets) : clientDashboard.data?.tickets.open ?? totalTickets}
          tone="warning"
          onClick={() => goToTab('chamados')}
          active={activeTab === 'chamados'}
          trend={
            clientDashboard.data && clientDashboard.data.tickets.slaBreachedOpen > 0 ? (
              <span className="text-xs font-medium text-danger">
                {clientDashboard.data.tickets.slaBreachedOpen} SLA violado
              </span>
            ) : undefined
          }
        />
      </div>

      {/* Abas de recursos: Info · Sites · Chamados · Logs · Agentes */}
      <DetailTabs
        tabs={clientTabs}
        active={activeTab}
        onChange={handleSelectTab}
        ariaLabel="Seções do cliente"
        panelIdPrefix="client-tabs"
      />

      <div
        id="client-tabs-panel"
        role="tabpanel"
        aria-labelledby={`client-tabs-tab-${activeTab}`}
      >
        {activeTab === 'info' && (
          <div className="space-y-6">
          {/* Mini-dashboard do cliente */}
          <section id="client-dashboard">
            {clientDashboard.data ? (
              <DashboardSummaryCard
                data={clientDashboard.data}
                title="Resumo do Cliente"
                subtitle={`Agregado da janela ${range}`}
              />
            ) : clientDashboard.isLoading ? (
              <Card>
                <CardHeader title="Resumo do Cliente" subtitle={`Agregado da janela ${range}`} />
                <p className="text-sm text-muted">Carregando resumo...</p>
              </Card>
            ) : (
              <Card>
                <CardHeader title="Resumo do Cliente" subtitle={`Agregado da janela ${range}`} />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-muted">Não foi possível carregar o resumo desta janela.</p>
                  <Button size="sm" variant="secondary" onClick={() => void clientDashboard.refetch()}>
                    Tentar novamente
                  </Button>
                </div>
              </Card>
            )}
          </section>

          {/* Notas + Informações */}
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <NotesPanel entityType="client" entityId={c.id} title="Notas do Cliente" />
            </div>

            <Card>
              <CardHeader title="Informações" />
              <dl className="space-y-3 text-sm">
                <div>
                  <dt className="text-muted">Status</dt>
                  <dd className="mt-0.5 text-foreground">{c.isActive ? 'Ativo' : 'Inativo'}</dd>
                </div>
                <div>
                  <dt className="text-muted">Observações</dt>
                  <dd className="mt-0.5 whitespace-pre-wrap text-foreground">{c.notes ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-muted">Criado em</dt>
                  <dd className="mt-0.5 text-foreground">{formatDate(c.createdAt)}</dd>
                </div>
                <div>
                  <dt className="text-muted">Atualizado em</dt>
                  <dd className="mt-0.5 text-foreground">{formatDate(c.updatedAt)}</dd>
                </div>
                <div className="border-t border-border pt-3" id="client-software">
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

          <ClientCustomFieldsCard clientId={c.id} canEdit={canEditClient} />
          </div>
        )}

        {activeTab === 'sites' && (
          <SiteList key={c.id} embedded clientId={c.id} />
        )}

        {activeTab === 'rede' && (
          <ClientNetworkTab clientId={c.id} />
        )}

        {activeTab === 'ativos' && (
          <ClientAssetsTab clientId={c.id} />
        )}

        {activeTab === 'billing' && canViewBilling && (
          <ClientContractHoursTab clientId={c.id} />
        )}

        {activeTab === 'chamados' && (
          <RecentTicketsCard
            tickets={recentTickets}
            total={totalTickets}
            isLoading={tickets.isLoading}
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
                  <Button size="sm" variant="ghost" onClick={() => navigate(`/agents?client=${c.id}`)}>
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
                title="Nenhum agente neste cliente"
                description="Gere um token de deploy para instalar o agente nas máquinas."
                action={{ label: 'Criar token de deploy', onClick: () => setDeployModalOpen(true) }}
                className="py-8"
              />
            ) : (
              <>
                <AgentBulkActionsBar
                  agents={selectedAgents}
                  now={now}
                  scopeLabel="cliente"
                  onClear={clearAgentSelection}
                />
                <AgentCollectionView
                  agents={agentsWithClient}
                  now={now}
                  isLoading={agents.isLoading}
                  emptyMessage="Nenhum agente"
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

        {activeTab === 'config' && (
          <div className="space-y-4">
            <div
              role="tablist"
              aria-label="Sub-abas de Configuração e Documentos"
              className="flex flex-wrap items-center gap-1 rounded-xl border border-border bg-surface p-1"
            >
              {(
                [
                  { id: 'policies', label: 'Políticas', icon: 'verified_user' },
                  { id: 'arquivos', label: 'Arquivos', icon: 'folder' },
                  { id: 'logs', label: 'Logs', icon: 'article' },
                  { id: 'displays', label: 'TVs / Painéis', icon: 'tv' },
                  ...(canViewSso ? [{ id: 'sso' as const, label: 'SSO & Portal', icon: 'lock' as const }] : []),
                ] as const
              ).map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  role="tab"
                  aria-selected={activeConfigSubTab === sub.id}
                  onClick={() => handleSelectConfigSubTab(sub.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    activeConfigSubTab === sub.id
                      ? 'bg-primary text-white'
                      : 'text-muted hover:text-foreground'
                  }`}
                >
                  <Icon name={sub.icon} className="h-3.5 w-3.5" />
                  {sub.label}
                </button>
              ))}
            </div>

            {activeConfigSubTab === 'policies' && (
              <ScopePoliciesTab
                key={`client:${c.id}:policies`}
                scope="client"
                clientId={c.id}
                clientName={c.name}
              />
            )}

            {activeConfigSubTab === 'arquivos' && (
              <Card>
                <ScopedFilesTab scope={1} clientId={c.id} entityName={c.name} />
              </Card>
            )}

            {activeConfigSubTab === 'logs' && (
              <RecentLogsCard
                logs={recentLogs}
                total={logsArray.length}
                isLoading={logs.isLoading}
                onViewAll={() => navigate('/logs')}
              />
            )}

            {activeConfigSubTab === 'displays' && (
              <ClientDisplaysTab clientId={c.id} clientName={c.name} />
            )}

            {activeConfigSubTab === 'sso' && canViewSso && (
              <ClientSsoSettingsTab
                key={`client:${c.id}:sso`}
                clientId={c.id}
                clientName={c.name}
                canEdit={canEditSso}
              />
            )}
          </div>
        )}
      </div>

      <ClientFormModal
        open={editClientOpen}
        onClose={() => setEditClientOpen(false)}
        client={c}
      />

      <ConfirmDialog
        open={deleteOpen}
        title="Excluir cliente"
        message={
          <>
            Tem certeza que deseja excluir o cliente{' '}
            <span className="font-semibold text-foreground">{c.name}</span>? Esta ação não pode ser desfeita.
          </>
        }
        confirmLabel="Excluir"
        onConfirm={confirmDeleteClient}
        onClose={() => setDeleteOpen(false)}
        isLoading={deleteClient.isPending}
      />

      <CreateDeployTokenModal
        open={deployModalOpen}
        onClose={() => setDeployModalOpen(false)}
        clientId={c.id}
        sites={activeSitesList.map((site) => ({ id: site.id, name: site.name }))}
      />

      <TransferBeforeDeleteModal
        open={transferModalOpen}
        onClose={() => setTransferModalOpen(false)}
        entityType="client"
        entityName={c.name}
        agentIds={agentsArray.map((a) => a.id)}
        sourceClientId={c.id}
        onSuccess={handleTransferAndDelete}
      />

      {notifyOpen && (
        <NotificationComposerModal
          heading="Notificar agentes do cliente"
          targetLabel={c.name}
          targetHint={`${totalAgents} agente(s) neste cliente`}
          recipientCount={totalAgents}
          recipientScopeLabel="este cliente"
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
          c
            ? { scope: 'client', id: c.id, name: c.name, agentCount: totalAgents }
            : null
        }
        onClose={() => setMaintenanceModalMode(null)}
      />
    </div>
  );
}
