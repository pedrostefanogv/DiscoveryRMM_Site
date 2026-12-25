import { formatBytes as formatBytesBase } from '@/utils/format';
import { memo, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query';
import { useDashboardSummary } from '@/hooks/useDashboardSummary';
import { useAuthorization } from '@/auth/authorization';
import { useDashboardRealtime } from '@/hooks/useDashboardRealtime';
import { P2PMetricsCard } from '@/components/agents/P2PMetricsCard';
import { ObjectStorageCard } from '@/components/platform/ObjectStorageCard';
import { AgentUpdatesInventoryCard } from '@/components/dashboard/AgentUpdatesInventoryCard';
import {
  Icon,
  type MaterialSymbolName,
  StatCard,
  Card,
  CardHeader,
  Badge,
  Button,
  SkeletonDashboard,
  ErrorDisplay,
  PageHeader,
} from '@/components/ui';
import { getRealtimeStats } from '@/api';
import { useSoftwareInventorySnapshot } from '@/hooks/useSoftwareInventory';
import { usePatchSnapshot } from '@/hooks/usePatches';
import { usePatchesRealtime } from '@/hooks/usePatchesRealtime';
import type { DashboardWindow } from '@/api/dashboard';

type DashboardTab = 'operational' | 'infrastructure';

const DASHBOARD_TABS: { id: DashboardTab; label: string; icon: MaterialSymbolName }[] = [
  { id: 'operational', label: 'Visão Operacional', icon: 'dashboard' },
  { id: 'infrastructure', label: 'Infraestrutura & Plataforma', icon: 'dns' },
];

const formatBytes = (value?: number | null) => formatBytesBase(value, '0 B');

function formatUptime(uptime?: string | number | null): string {
  if (uptime === null || uptime === undefined) return '\u2014';
  if (typeof uptime === 'string') return uptime;

  const totalSeconds = Math.max(0, Math.floor(uptime));
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);

  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function formatMegabytes(value?: number | null): string {
  if (value == null) return '\u2014';
  if (value <= 0) return '0 MB';
  if (value >= 1024) return `${(value / 1024).toFixed(2)} GB`;
  return `${value.toFixed(2)} MB`;
}

function formatDateTime(value?: string | null): string {
  if (!value) return '\u2014';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '\u2014';
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// successRate pode vir ausente/NaN se o backend omitir o campo: nunca quebrar o
// render com toFixed em undefined.
function formatPercent(value?: number | null): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '\u2014';
  return value.toFixed(1) + '%';
}

const WINDOWS: { value: DashboardWindow; label: string; shortLabel: string }[] = [
  { value: '24h', label: 'Últimas 24h', shortLabel: '24h' },
  { value: '7d', label: 'Últimos 7 dias', shortLabel: '7 dias' },
  { value: '30d', label: 'Últimos 30 dias', shortLabel: '30 dias' },
];

/**
 * Estado de saude de 3 valores. Ausencia de dado (ainda carregando, campo nao
 * enviado pelo backend) e "unknown" — JAMAIS "fora do ar". Foi exatamente esse
 * default que fazia o card mostrar "NATS TCP Unreachable" e "Desconectado"
 * durante o primeiro render.
 */
type HealthState = 'unknown' | 'up' | 'down';

function healthState(value?: boolean | null): HealthState {
  if (value === true) return 'up';
  if (value === false) return 'down';
  return 'unknown';
}

const HEALTH_BADGE: Record<HealthState, { color: 'success' | 'danger' | 'slate'; label: string }> = {
  up: { color: 'success', label: 'Conectado' },
  down: { color: 'danger', label: 'Desconectado' },
  unknown: { color: 'slate', label: 'verificando…' },
};

const TCP_BADGE: Record<HealthState, { color: 'success' | 'danger' | 'slate'; label: string }> = {
  up: { color: 'success', label: 'Reachable' },
  down: { color: 'danger', label: 'Unreachable' },
  unknown: { color: 'slate', label: 'não verificado' },
};

export default function Dashboard() {
  const navigate = useNavigate();
  const { hasAnyPermission } = useAuthorization();
  const canViewPatches = hasAnyPermission(['patches.*', 'patches.read', 'admin.*']);
  // "range" (e não "window") para não sombrear o objeto global window.
  const [range, setRange] = useState<DashboardWindow>('24h');
  const [activeTab, setActiveTab] = useState<DashboardTab>('operational');
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const tabRefs = useRef<Record<DashboardTab, HTMLButtonElement | null>>({
    operational: null,
    infrastructure: null,
  });

  const dashboard = useDashboardSummary('global', range);
  // Invalida o summary quando eventos NATS chegam: o dashboard global estava
  // so com polling de 5 min, enquanto cliente/site ja atualizavam em tempo real.
  useDashboardRealtime('global', range);
  const softwareSnapshot = useSoftwareInventorySnapshot('global', undefined, undefined, {
    refetchInterval: 300_000,
  });
  // Conformidade de patches (Windows Update) da frota global. Alimenta o KPI
  // "Conformidade de patches" e o card "Atualizações & Inventário dos Agentes"
  // (uma única query para os dois — o card não adiciona requisição à home).
  const patchSnapshot = usePatchSnapshot('global');
  usePatchesRealtime(canViewPatches);
  const realtimeStats = useQuery({
    queryKey: ['realtime', 'stats'],
    queryFn: ({ signal }) => getRealtimeStats({ signal }),
    refetchInterval: 300_000,
    refetchIntervalInBackground: false,
  });
  // O card P2P é dono da própria query; o refresh global invalida a chave 'p2p'.
  const queryClient = useQueryClient();
  // useIsFetching é reativo (queryClient.isFetching no render não era).
  const p2pFetching = useIsFetching({ queryKey: ['p2p'] }) > 0;

  const ds = dashboard.data;

  if (dashboard.isLoading && !ds) return <SkeletonDashboard />;
  if (dashboard.isError && !ds) {
    return (
      <ErrorDisplay
        message="Não foi possível comunicar com o servidor. Verifique se a API está online e tente novamente."
        onRetry={() => dashboard.refetch()}
      />
    );
  }
  const totalInstalledSoftware = softwareSnapshot.data?.totalInstalled ?? 0;
  const realtime = realtimeStats.data?.realtime;
  const database = realtimeStats.data?.database;
  const processMetrics = realtimeStats.data?.processMetrics;
  const threadPool = realtimeStats.data?.threadPool;
  const application = realtimeStats.data?.application;
  const uptimeValue = processMetrics?.uptimeFormatted ?? processMetrics?.uptimeSeconds ?? application?.uptime ?? application?.uptimeSeconds;
  const workingSet = processMetrics?.workingSetBytes
    ? formatBytes(processMetrics.workingSetBytes)
    : formatMegabytes(processMetrics?.workingSetMb);
  const gcHeap = processMetrics?.gcHeapBytes
    ? formatBytes(processMetrics.gcHeapBytes)
    : formatMegabytes(processMetrics?.gcManagedMemoryMb);
  const workerAvailable = threadPool?.workerAvailable ?? threadPool?.availableWorkers;
  const ioAvailable = threadPool?.ioAvailable ?? threadPool?.availableIo;
  const workerMin = threadPool?.workerMin ?? threadPool?.minWorkers;
  const ioMin = threadPool?.ioMin ?? threadPool?.minIo;

  // Dados do dashboard summary
  const agentsTotal = ds?.agents.total ?? 0;
  const agentsOnline = ds?.agents.online ?? 0;
  const agentsOffline = ds?.agents.offline ?? 0;
  const agentsStale = ds?.agents.stale ?? 0;
  const agentsMaintenance = ds?.agents.maintenance ?? 0;
  const agentsError = ds?.agents.error ?? 0;
  const ticketsOpen = ds?.tickets.open ?? 0;
  const ticketsSlaBreached = ds?.tickets.slaBreachedOpen ?? 0;
  const cmds = ds?.commands;
  const auto = ds?.automation;
  const logs = ds?.logs;
  const rangeLabel = WINDOWS.find((w) => w.value === range)?.label ?? range;
  const isAnyFetching =
    dashboard.isFetching ||
    realtimeStats.isFetching ||
    softwareSnapshot.isFetching ||
    patchSnapshot.isFetching ||
    p2pFetching;

  const handleRefresh = async () => {
    setIsManualRefreshing(true);
    try {
      await Promise.allSettled([
        dashboard.refetch(),
        realtimeStats.refetch(),
        softwareSnapshot.refetch(),
        patchSnapshot.refetch(),
        queryClient.invalidateQueries({ queryKey: ['p2p'] }),
      ]);
    } finally {
      setIsManualRefreshing(false);
    }
  };

  const selectTab = (tab: DashboardTab) => {
    setActiveTab(tab);
    tabRefs.current[tab]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % DASHBOARD_TABS.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + DASHBOARD_TABS.length) % DASHBOARD_TABS.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = DASHBOARD_TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const target = DASHBOARD_TABS[nextIndex];
    selectTab(target.id);
    tabRefs.current[target.id]?.focus();
  };

  // Alertas operacionais exibidos no topo (SLA, agentes em erro, logs, infra).
  type DashboardAlert = { id: string; tone: 'danger' | 'warning'; message: string; onClick?: () => void };
  const alerts: DashboardAlert[] = [];
  if (ticketsSlaBreached > 0) {
    alerts.push({ id: 'sla', tone: 'danger', message: ticketsSlaBreached + ' chamado(s) com SLA estourado', onClick: () => navigate('/tickets') });
  }
  if (agentsError > 0) {
    alerts.push({ id: 'agents', tone: 'danger', message: agentsError + ' agente(s) em erro', onClick: () => navigate('/agents') });
  }
  if ((logs?.error ?? 0) > 0) {
    alerts.push({ id: 'logs', tone: 'warning', message: (logs?.error ?? 0) + ' erro(s)/fatal de log na janela', onClick: () => navigate('/logs') });
  }
  if (realtime && !realtime.natsConnected) {
    alerts.push({ id: 'nats', tone: 'danger', message: 'NATS desconectado' });
  }
  if (realtime?.natsConnected && realtime.natsTcpReachable === false) {
    alerts.push({ id: 'nats-tcp', tone: 'warning', message: 'NATS: conexão lógica ativa, mas TCP inacessível' });
  }
  if (realtime && !realtime.redisConnected) {
    alerts.push({ id: 'redis', tone: 'warning', message: 'Redis desconectado' });
  }
  if (database && !database.connected) {
    alerts.push({ id: 'db', tone: 'danger', message: 'Banco de dados desconectado' });
  }
  const hasDangerAlert = alerts.some((a) => a.tone === 'danger');
  const alertToneClass = (tone: 'danger' | 'warning') =>
    tone === 'danger'
      ? 'bg-danger/20 text-danger hover:bg-danger/30'
      : 'bg-warning/20 text-warning hover:bg-warning/30';

  // Composição de status dos agentes: usada no gráfico de barras empilhadas e
  // como denominador das barras individuais.
  // agentsOffline já vem sem os "stale" (que tem barra própria), garantindo que
  // a soma dos segmentos bata com o total de agentes.
  const agentSegments = [
    { label: 'Online', value: agentsOnline, bg: 'bg-success' },
    { label: 'Offline', value: agentsOffline, bg: 'bg-danger' },
    { label: 'Indeterminado', value: agentsStale, bg: 'bg-warning' },
    { label: 'Manutenção', value: agentsMaintenance, bg: 'bg-info' },
    { label: 'Erro', value: agentsError, bg: 'bg-danger' },
  ];
  const agentSegmentTotal = agentSegments.reduce((acc, segment) => acc + segment.value, 0);

  const cmdSuccessColor: 'slate' | 'success' | 'danger' = !cmds?.total
    ? 'slate'
    : (cmds.successRate ?? 0) >= 80
      ? 'success'
      : 'danger';

  const autoSuccessColor: 'slate' | 'success' | 'danger' = !auto?.total
    ? 'slate'
    : (auto.successRate ?? 0) >= 80
      ? 'success'
      : 'danger';

  const natsState = healthState(realtime?.natsConnected);
  const natsTcpState = healthState(realtime?.natsTcpReachable);
  const redisState = healthState(realtime?.redisConnected);
  const dbState = healthState(database?.connected);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description={
          <>
            Visão geral do ambiente
            {ds?.generatedAtUtc && (
              <span
                className="ml-2"
                title={
                  ds.period
                    ? `Janela: ${formatDateTime(ds.period.fromUtc)} → ${formatDateTime(ds.period.toUtc)} (${ds.period.windowHours}h)`
                    : undefined
                }
              >
                · Atualizado em {formatDateTime(ds.generatedAtUtc)}
              </span>
            )}
            {isAnyFetching && <span className="ml-2 text-primary">· atualizando…</span>}
          </>
        }
      >
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <div
            role="group"
            aria-label="Janela de tempo do dashboard"
            className="grid min-w-0 flex-1 grid-cols-3 items-center gap-1 rounded-xl border border-border bg-surface-light p-1 sm:flex sm:flex-none sm:rounded-lg"
          >
            {WINDOWS.map(w => (
              <button
                key={w.value}
                type="button"
                aria-pressed={range === w.value}
                aria-label={w.label}
                onClick={() => setRange(w.value)}
                className={`min-h-9 rounded-lg px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors sm:min-h-0 sm:rounded-md sm:px-3 ${
                  range === w.value
                    ? 'bg-primary/20 text-primary'
                    : 'text-muted hover:text-foreground'
                }`}
              >
                <span className="sm:hidden">{w.shortLabel}</span>
                <span className="hidden sm:inline">{w.label}</span>
              </button>
            ))}
          </div>
          <Button
            variant="secondary"
            size="sm"
            className="h-11 w-11 shrink-0 px-0! py-0! sm:h-9 sm:w-9"
            onClick={() => void handleRefresh()}
            disabled={isManualRefreshing}
            aria-busy={isManualRefreshing}
            title="Atualizar dados do dashboard"
            aria-label="Atualizar dados do dashboard"
          >
            <Icon
              name="refresh"
              aria-hidden="true"
              className={`h-4 w-4 ${isManualRefreshing ? 'animate-spin' : ''}`}
            />
          </Button>
        </div>
      </PageHeader>

      {/* Alertas operacionais */}
      {alerts.length > 0 ? (
        <div
          role="status"
          className={
            'flex flex-wrap items-center gap-2 rounded-xl border px-4 py-3 text-sm ' +
            (hasDangerAlert ? 'border-danger/30 bg-danger/10' : 'border-warning/30 bg-warning/10')
          }
        >
          <Icon name="warning" className={'h-4 w-4 shrink-0 ' + (hasDangerAlert ? 'text-danger' : 'text-warning')} />
          <span className="font-medium text-foreground">Atenção:</span>
          {alerts.map((alert) =>
            alert.onClick ? (
              <button
                key={alert.id}
                type="button"
                onClick={alert.onClick}
                className={'cursor-pointer rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors ' + alertToneClass(alert.tone)}
              >
                {alert.message}
              </button>
            ) : (
              <span
                key={alert.id}
                className={'rounded-full px-2.5 py-0.5 text-xs font-medium ' + alertToneClass(alert.tone)}
              >
                {alert.message}
              </span>
            ),
          )}
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            onClick={() => navigate('/service-board')}
          >
            Abrir Service Board
            <Icon name="arrow_forward" className="h-3.5 w-3.5" />
          </Button>
        </div>
      ) : (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-success/30 bg-success/10 px-4 py-2 text-sm text-success">
          <span className="flex items-center gap-2">
            <Icon name="check_circle" className="h-4 w-4 shrink-0" />
            Nenhum alerta crítico na janela de {rangeLabel.toLowerCase()}.
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/service-board')}
          >
            Service Board
            <Icon name="arrow_forward" className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      {/* Abas: Visão Operacional | Infraestrutura & Plataforma */}
      <div
        role="tablist"
        aria-label="Seções do Dashboard"
        className="flex flex-nowrap items-center gap-1 overflow-x-auto border-b border-border"
      >
        {DASHBOARD_TABS.map((tab, index) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el;
              }}
              id={`dashboard-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => selectTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={`relative flex-none inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
                isSelected
                  ? 'text-foreground after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-primary'
                  : 'text-muted hover:text-foreground'
              }`}
            >
              <Icon name={tab.icon} className="h-4 w-4" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'operational' ? (
        <div
          role="tabpanel"
          aria-labelledby="dashboard-tab-operational"
          tabIndex={0}
          className="space-y-6"
        >
          {/* Linha 1 – KPIs principais (grid alinhado sem card órfão em xl) */}
          <div className={`grid gap-4 sm:grid-cols-2 ${canViewPatches ? 'xl:grid-cols-5' : 'xl:grid-cols-4'}`}>
            <StatCard
              icon="desktop_windows"
              label="Agentes"
              value={agentsTotal}
              tone="accent"
              onClick={() => navigate('/agents')}
              trend={
                <span className="text-xs text-muted tabular-nums">
                  {agentsOnline} online / {agentsOffline} offline
                </span>
              }
            />
            <StatCard
              icon="confirmation_number"
              label="Chamados Abertos"
              value={ticketsOpen}
              tone="warning"
              onClick={() => navigate('/tickets')}
              trend={
                ticketsSlaBreached > 0 ? (
                  <Badge color="danger">{ticketsSlaBreached} SLA</Badge>
                ) : (
                  <span className="text-xs text-muted tabular-nums">{ds?.tickets.closed ?? 0} fechados</span>
                )
              }
            />
            <StatCard
              icon="web_asset"
              label="Softwares instalados"
              value={softwareSnapshot.isLoading ? '\u2014' : totalInstalledSoftware}
              tone="success"
              onClick={() => navigate('/software/inventory')}
              trend={softwareSnapshot.isError ? <Badge color="danger">indisponível</Badge> : undefined}
            />
            {canViewPatches && (
              <StatCard
                icon="gpp_maybe"
                label="Conformidade de patches"
                value={
                  patchSnapshot.isLoading || patchSnapshot.isError
                    ? '\u2014'
                    : (patchSnapshot.data?.compliancePercent ?? 0).toFixed(1) + '%'
                }
                tone={(patchSnapshot.data?.criticalPending ?? 0) > 0 ? 'warning' : 'success'}
                onClick={() => navigate('/patches')}
                trend={
                  patchSnapshot.isError ? (
                    <Badge color="danger">indisponível</Badge>
                  ) : (
                    <span className="text-xs text-muted tabular-nums">
                      {patchSnapshot.data?.totalPending ?? 0} pendente(s)
                      {(patchSnapshot.data?.rebootPendingAgents ?? 0) > 0
                        ? ` · ${patchSnapshot.data?.rebootPendingAgents} reinício`
                        : ''}
                    </span>
                  )
                }
              />
            )}
            <StatCard
              icon="group"
              label="Clientes"
              value={ds?.clients.total ?? '\u2014'}
              tone="primary"
              onClick={() => navigate('/clients')}
              trend={
                ds?.clients.active !== undefined ? (
                  <span className="text-xs text-muted tabular-nums">
                    {ds.clients.active} ativo{ds.clients.active !== 1 ? 's' : ''}
                  </span>
                ) : undefined
              }
            />
          </div>

          {/* Faixa compacta de saúde da infraestrutura com atalho para diagnóstico */}
          <Card padding={false} className="px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="font-semibold uppercase tracking-wider text-muted">Infraestrutura</span>
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  NATS <Badge color={HEALTH_BADGE[natsState].color}>{HEALTH_BADGE[natsState].label}</Badge>
                </span>
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  NATS TCP <Badge color={TCP_BADGE[natsTcpState].color}>{TCP_BADGE[natsTcpState].label}</Badge>
                </span>
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  Redis <Badge color={HEALTH_BADGE[redisState].color}>{HEALTH_BADGE[redisState].label}</Badge>
                </span>
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  Banco <Badge color={HEALTH_BADGE[dbState].color}>{HEALTH_BADGE[dbState].label}</Badge>
                </span>
              </div>
              <Button variant="ghost" size="sm" onClick={() => selectTab('infrastructure')}>
                Diagnóstico completo
                <Icon name="arrow_forward" className="h-3.5 w-3.5" />
              </Button>
            </div>
          </Card>

          {/* Atualizações & Inventário dos Agentes */}
          {canViewPatches && (
            <AgentUpdatesInventoryCard
              snapshot={patchSnapshot.data}
              isLoading={patchSnapshot.isLoading}
              isError={patchSnapshot.isError}
              isFetching={patchSnapshot.isFetching}
              onRefresh={() => void patchSnapshot.refetch()}
            />
          )}

          {/* Linha 2 – Saúde dos Agentes + Comandos */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader
                title="Saúde dos Agentes"
                subtitle={`Distribuição de status • ${rangeLabel}`}
                action={
                  <Button variant="ghost" size="sm" onClick={() => navigate('/agents')}>
                    Ver agentes
                    <Icon name="arrow_forward" className="h-3.5 w-3.5" />
                  </Button>
                }
              />
              {agentSegmentTotal > 0 && (
                <div
                  role="img"
                  aria-label={'Distribuição de status: ' + agentSegments.map((segment) => segment.label + ' ' + segment.value).join(', ')}
                  className="mb-3 flex h-2.5 w-full overflow-hidden rounded-full bg-surface-light"
                >
                  {agentSegments.map((segment) =>
                    segment.value > 0 ? (
                      <div
                        key={segment.label}
                        className={segment.bg}
                        style={{ width: (segment.value / agentSegmentTotal) * 100 + '%' }}
                        title={segment.label + ': ' + segment.value}
                      />
                    ) : null,
                  )}
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <StatusBar
                  label="Online"
                  value={agentsOnline}
                  total={agentTotalForBars(ds)}
                  color="text-success"
                  bg="bg-success"
                  onClick={() => navigate('/agents?status=online')}
                />
                <StatusBar
                  label="Offline"
                  value={agentsOffline}
                  total={agentTotalForBars(ds)}
                  color="text-danger"
                  bg="bg-danger"
                  onClick={() => navigate('/agents?status=offline')}
                />
                <StatusBar
                  label="Indeterminado"
                  value={agentsStale}
                  total={agentTotalForBars(ds)}
                  color="text-warning"
                  bg="bg-warning"
                  title="Agentes sem atualização recente de heartbeat (status indeterminado)"
                  onClick={() => navigate('/agents?status=stale')}
                />
                <StatusBar
                  label="Manutenção"
                  value={agentsMaintenance}
                  total={agentTotalForBars(ds)}
                  color="text-info"
                  bg="bg-info"
                  onClick={() => navigate('/agents?status=maintenance')}
                />
                {agentsError > 0 && (
                  <StatusBar
                    label="Erro"
                    value={agentsError}
                    total={agentTotalForBars(ds)}
                    color="text-danger"
                    bg="bg-danger"
                    onClick={() => navigate('/agents')}
                  />
                )}
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Comandos"
                subtitle={`Execuções na janela • ${rangeLabel}`}
                action={
                  <Badge color={cmdSuccessColor}>
                    Sucesso: {cmds?.total ? formatPercent(cmds.successRate) : '\u2014'}
                  </Badge>
                }
              />
              <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                <MetricTile label="Pending" value={cmds?.pending ?? 0} icon="schedule" />
                <MetricTile label="Sent" value={cmds?.sent ?? 0} icon="bolt" />
                <MetricTile label="Running" value={cmds?.running ?? 0} icon="monitoring" />
                <MetricTile label="Completed" value={cmds?.completed ?? 0} icon="check_circle" />
                <MetricTile
                  label="Falhas*"
                  value={cmds?.failed ?? 0}
                  icon="cancel"
                  title="Falhas agregam Failed + Timeout + Canceladas (por isso o total fecha)."
                />
                <MetricTile label="Total" value={cmds?.total ?? 0} icon="memory" />
              </div>
            </Card>
          </div>

          {/* Linha 3 – Automação + Logs */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader
                title="Automação"
                subtitle={`Execuções na janela • ${rangeLabel}`}
                action={
                  <div className="flex items-center gap-2">
                    <Badge color={autoSuccessColor}>
                      Sucesso: {auto?.total ? formatPercent(auto.successRate) : '\u2014'}
                    </Badge>
                    <Button variant="ghost" size="sm" onClick={() => navigate('/automation/operations')}>
                      Operações
                      <Icon name="arrow_forward" className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                }
              />
              <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                <MetricTile label="Dispatched" value={auto?.dispatched ?? 0} icon="bolt" />
                <MetricTile label="Acknowledged" value={auto?.acknowledged ?? 0} icon="monitoring" />
                <MetricTile label="Completed" value={auto?.completed ?? 0} icon="check_circle" />
                <MetricTile label="Failed" value={auto?.failed ?? 0} icon="cancel" />
                <MetricTile
                  label="Canceladas"
                  value={auto?.cancelled ?? 0}
                  icon="cancel"
                  title="Canceladas contam no total, mas ficam fora da taxa de sucesso."
                />
                <MetricTile label="Total" value={auto?.total ?? 0} icon="memory" />
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Distribuição de Logs"
                subtitle={`Entradas na janela • ${rangeLabel}`}
                action={
                  <Button variant="ghost" size="sm" onClick={() => navigate('/logs')}>
                    Abrir logs
                    <Icon name="arrow_forward" className="h-3.5 w-3.5" />
                  </Button>
                }
              />
              <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <div className="rounded-lg bg-danger/10 px-3 py-2" title="Erros agregam Error + Fatal.">
                  <div className="flex items-center gap-1.5">
                    <Icon name="warning" className="h-3.5 w-3.5 text-danger" />
                    <span className="text-muted">Erros/Fatal</span>
                  </div>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{logs?.error ?? 0}</p>
                </div>
                <div className="rounded-lg bg-warning/10 px-3 py-2">
                  <div className="flex items-center gap-1.5">
                    <Icon name="warning" className="h-3.5 w-3.5 text-warning" />
                    <span className="text-muted">Avisos</span>
                  </div>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{logs?.warn ?? 0}</p>
                </div>
                <div className="rounded-lg bg-surface-light px-3 py-2" title="Info agregar Info + Debug + Trace.">
                  <div className="flex items-center gap-1.5 text-muted">
                    <Icon name="monitoring" className="h-3.5 w-3.5" />
                    <span>Info/Debug</span>
                  </div>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{logs?.info ?? 0}</p>
                </div>
                <div className="rounded-lg bg-surface-light px-3 py-2">
                  <div className="flex items-center gap-1.5 text-muted">
                    <Icon name="database" className="h-3.5 w-3.5" />
                    <span>Total</span>
                  </div>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{logs?.total ?? 0}</p>
                </div>
              </div>
            </Card>
          </div>
        </div>
      ) : (
        <div
          role="tabpanel"
          aria-labelledby="dashboard-tab-infrastructure"
          tabIndex={0}
          className="space-y-6"
        >
          {/* Saúde da Plataforma + Métricas do Processo */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader
                title="Saúde da Plataforma"
                subtitle="Conectividade em tempo real e infraestrutura"
              />
              {realtimeStats.isError && (
                <div className="mb-3 flex items-center justify-between gap-2 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
                  <span>Não foi possível carregar as métricas de infraestrutura.</span>
                  <Button variant="ghost" size="sm" onClick={() => void realtimeStats.refetch()}>
                    Tentar novamente
                  </Button>
                </div>
              )}
              <div className="space-y-3 text-sm">
                <HealthRow
                  icon="monitoring"
                  label="NATS"
                  state={natsState}
                  detail={realtime?.natsConnectionState}
                />

                <HealthRow
                  icon="lan"
                  label="NATS TCP"
                  state={natsTcpState}
                  labels={TCP_BADGE}
                  detail={
                    realtime?.natsTcpLatencyMs != null
                      ? `${realtime.natsTcpLatencyMs} ms`
                      : realtime?.natsLastError ?? undefined
                  }
                />

                <HealthRow
                  icon="database"
                  label="Redis"
                  state={redisState}
                  detail={typeof realtime?.redisPingMs === 'number' ? `${realtime.redisPingMs} ms` : undefined}
                />

                <HealthRow
                  icon="dns"
                  label="Banco de dados"
                  state={dbState}
                  detail={database?.provider ?? undefined}
                />

                <div className="rounded-lg bg-surface-light px-3 py-2 text-xs text-muted">
                  <p className="text-muted">NATS RTT</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                    {typeof realtime?.natsRttMs === 'number' ? `${realtime.natsRttMs} ms` : '\u2014'}
                  </p>
                </div>
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Métricas do Processo"
                subtitle={application?.environment
                  ? `${application.environment} • ${application.machineName ?? 'host'}`
                  : 'Uso de recursos do backend'}
              />
              <div className="grid grid-cols-2 gap-3 text-sm">
                <MetricTile label="Working Set" value={workingSet} icon="memory" />
                <MetricTile label="GC Heap" value={gcHeap} icon="database" />
                <MetricTile label="Threads" value={processMetrics?.threadCount ?? '\u2014'} icon="monitoring" />
                <MetricTile label="Uptime" value={formatUptime(uptimeValue)} icon="dns" />
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-muted">
                <div className="rounded-lg bg-surface-light px-3 py-2">
                  <p className="text-muted">ThreadPool worker</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                    {workerAvailable ?? '\u2014'} disp / {workerMin ?? '\u2014'} min
                  </p>
                </div>
                <div className="rounded-lg bg-surface-light px-3 py-2">
                  <p className="text-muted">ThreadPool IO</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                    {ioAvailable ?? '\u2014'} disp / {ioMin ?? '\u2014'} min
                  </p>
                </div>
              </div>
            </Card>
          </div>

          {/* Object Storage (S3) + Métricas P2P */}
          <ObjectStorageCard />
          <P2PMetricsCard window={range} />
        </div>
      )}
    </div>
  );
}

// ─── Sub-components ─────────────────────────────────────────────────────────

// Denominador das barras de status: soma dos segmentos (sem duplicar stale).
// Cai no total de agentes quando os segmentos nao cobrem o total (ex.: erro
// contado separadamente pelo backend legado).
function agentTotalForBars(ds?: { agents: { total: number; online: number; offline: number; stale: number; maintenance: number; error: number } }): number {
  if (!ds) return 0;
  const sum = ds.agents.online + ds.agents.offline + ds.agents.stale + ds.agents.maintenance + ds.agents.error;
  return sum > 0 ? sum : ds.agents.total;
}

// tone maps the bg-* prop to a CSS class suffix (e.g. "bg-success" → "success")
const BG_TO_TONE: Record<string, string> = {
  'bg-success': 'success',
  'bg-danger': 'danger',
  'bg-warning': 'warning',
  'bg-info': 'info',
  'bg-primary': 'primary',
};

const StatusBar = memo(function StatusBar({
  label,
  value,
  total,
  color,
  bg,
  title,
  onClick,
}: {
  label: string;
  value: number;
  total: number;
  color: string;
  bg: string;
  title?: string;
  onClick?: () => void;
}) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  const tone = BG_TO_TONE[bg] ?? 'primary';
  const content = (
    <>
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted">{label}</span>
        <span className={`font-semibold tabular-nums ${color}`}>{value}</span>
      </div>
      <progress
        value={pct}
        max={100}
        className={`status-bar status-bar-${tone} mt-1.5`}
        aria-label={`${label}: ${value} de ${total}`}
      />
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={title}
        className="w-full cursor-pointer rounded-lg bg-surface-light px-3 py-2 text-left transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
      >
        {content}
      </button>
    );
  }

  return (
    <div className="rounded-lg bg-surface-light px-3 py-2" title={title}>
      {content}
    </div>
  );
});

const HealthRow = memo(function HealthRow({
  icon,
  label,
  state,
  detail,
  labels = HEALTH_BADGE,
}: {
  icon: MaterialSymbolName;
  label: string;
  state: HealthState;
  detail?: string | null;
  labels?: Record<HealthState, { color: 'success' | 'danger' | 'slate'; label: string }>;
}) {
  const badge = labels[state];
  return (
    <div className="flex items-center justify-between rounded-lg bg-surface-light px-3 py-2">
      <span className="flex items-center gap-2 text-muted-foreground">
        <Icon name={icon} className="h-4 w-4" /> {label}
      </span>
      <div className="flex items-center gap-2">
        <Badge color={badge.color}>{badge.label}</Badge>
        {detail && <span className="max-w-[16rem] truncate text-xs text-muted">{detail}</span>}
      </div>
    </div>
  );
});

const MetricTile = memo(function MetricTile({
  label,
  value,
  icon,
  title,
}: {
  label: string;
  value: string | number;
  icon: MaterialSymbolName;
  title?: string;
}) {
  return (
    <div className="rounded-lg bg-surface-light px-3 py-2" title={title}>
      <div className="flex items-center gap-1.5 text-muted">
        <Icon name={icon} className="h-3.5 w-3.5" />
        <span>{label}</span>
      </div>
      <p className="mt-1 text-base font-semibold tabular-nums text-foreground">{value}</p>
    </div>
  );
});
