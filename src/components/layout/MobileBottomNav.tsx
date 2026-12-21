import type { RefObject } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Icon, type MaterialSymbolName } from '@/components/ui';
import { useAuthorization } from '@/auth/authorization';
import { AGENT_DETAIL_TAB_SLUGS } from '@/pages/agents/agentDetailUtils';

interface MobileBottomNavProps {
  onOpenMenu: () => void;
  mobileMenuOpen: boolean;
  menuButtonRef?: RefObject<HTMLButtonElement | null>;
}

interface BottomNavItem {
  id: string;
  label: string;
  icon: MaterialSymbolName;
  to?: string;
  tabParam?: string;
  defaultTab?: boolean;
  end?: boolean;
  anyOfPermissions?: string[];
}

const TICKET_STATIC_SUBROUTES = new Set([
  'alerts',
  'sla',
  'csat',
  'macros',
  'templates',
  'departments',
  'auto-rules',
  'auto-policy',
]);

const REMOTE_PERMISSIONS = ['agents.remote', 'agents.execute', 'agents.*', 'admin.*'];
const CHAT_PERMISSIONS = ['supportchat.view', 'supportchat.edit', 'supportchat.*', 'admin.*'];

function resolveContextualItems(
  pathname: string,
  hasAnyPermission: (perms: string[]) => boolean,
): BottomNavItem[] {
  const canAccess = (item: BottomNavItem) =>
    !item.anyOfPermissions || hasAnyPermission(item.anyOfPermissions);

  // 1. Detalhe do Agente (/agents/:id)
  const agentMatch = pathname.match(/^\/agents\/([^/]+)$/);
  if (
    agentMatch &&
    agentMatch[1] !== 'remote-session' &&
    agentMatch[1] !== 'remote-debug-console'
  ) {
    const agentId = agentMatch[1];
    const remoteCandidates: BottomNavItem[] = [
      {
        id: 'agent-remote',
        to: `/agents/remote-session?agentId=${encodeURIComponent(agentId)}&tab=screen&autoConnect=1`,
        label: 'Remoto',
        icon: 'desktop_windows',
        anyOfPermissions: REMOTE_PERMISSIONS,
      },
      {
        id: 'agent-terminal',
        to: `/agents/remote-session?agentId=${encodeURIComponent(agentId)}&tab=terminal&autoConnect=1`,
        label: 'Terminal',
        icon: 'terminal',
        anyOfPermissions: REMOTE_PERMISSIONS,
      },
      {
        id: 'agent-files',
        to: `/agents/remote-session?agentId=${encodeURIComponent(agentId)}&tab=files&autoConnect=1`,
        label: 'Arquivos',
        icon: 'folder',
        anyOfPermissions: REMOTE_PERMISSIONS,
      },
      {
        id: 'agent-chat',
        to: `/agents/${encodeURIComponent(agentId)}/support-chat?start=1`,
        label: 'Chat',
        icon: 'chat',
        anyOfPermissions: CHAT_PERMISSIONS,
      },
    ];
    const remoteItems = remoteCandidates.filter(canAccess);

    if (remoteItems.length > 0) {
      return remoteItems.slice(0, 4);
    }

    const fallbackTabs: BottomNavItem[] = [
      { id: 'agent-tab-software', tabParam: AGENT_DETAIL_TAB_SLUGS.software, label: 'Apps', icon: 'inventory_2' },
      { id: 'agent-tab-sensors', tabParam: AGENT_DETAIL_TAB_SLUGS.sensors, label: 'Sensores', icon: 'sensors' },
      { id: 'agent-tab-logs', tabParam: AGENT_DETAIL_TAB_SLUGS.logs, label: 'Logs', icon: 'article' },
      { id: 'agent-tab-tickets', tabParam: AGENT_DETAIL_TAB_SLUGS.tickets, label: 'Chamados', icon: 'confirmation_number' },
    ];
    return fallbackTabs;
  }

  // 2. Lista de Agentes (/agents)
  if (pathname === '/agents') {
    const items: BottomNavItem[] = [
      { id: 'agents', to: '/agents', label: 'Agentes', icon: 'desktop_windows', end: true, anyOfPermissions: ['agents.*', 'agents.view', 'admin.*'] },
      { id: 'clients', to: '/clients', label: 'Clientes', icon: 'apartment', anyOfPermissions: ['Clients.View', 'clients.*', 'admin.*'] },
      { id: 'sensors', to: '/sensors', label: 'Sensores', icon: 'sensors', anyOfPermissions: ['Sensors.View', 'sensors.view', 'sensors.*', 'admin.*'] },
      { id: 'patches', to: '/patches', label: 'Patches', icon: 'download', anyOfPermissions: ['patches.*', 'patches.read', 'admin.*'] },
    ];
    return items.filter(canAccess);
  }

  // 3. Detalhe do Chamado (/tickets/:id)
  const ticketMatch = pathname.match(/^\/tickets\/([^/]+)$/);
  if (ticketMatch && !TICKET_STATIC_SUBROUTES.has(ticketMatch[1])) {
    const items: BottomNavItem[] = [
      { id: 'ticket-comments', tabParam: 'comments', defaultTab: true, label: 'Comentários', icon: 'chat' },
      { id: 'ticket-timeline', tabParam: 'timeline', label: 'Timeline', icon: 'monitoring' },
      { id: 'ticket-attachments', tabParam: 'attachments', label: 'Anexos', icon: 'attach_file' },
      { id: 'ticket-chat', tabParam: 'chat', label: 'Chat', icon: 'desktop_windows' },
    ];
    return items;
  }

  // 4. Chamados e Fila (/tickets*, /service-board)
  if (pathname.startsWith('/tickets') || pathname.startsWith('/service-board')) {
    const items: BottomNavItem[] = [
      { id: 'tickets', to: '/tickets', label: 'Chamados', icon: 'confirmation_number', end: true, anyOfPermissions: ['tickets.*', 'tickets.view', 'admin.*'] },
      { id: 'service-board', to: '/service-board', label: 'Fila', icon: 'checklist', anyOfPermissions: ['tickets.*', 'tickets.view', 'admin.*'] },
      { id: 'ticket-alerts', to: '/tickets/alerts', label: 'Alertas', icon: 'notifications_active', anyOfPermissions: ['tickets.*', 'tickets.view', 'admin.*'] },
      { id: 'ticket-sla', to: '/tickets/sla', label: 'SLA', icon: 'schedule', anyOfPermissions: ['tickets.*', 'tickets.view', 'admin.*'] },
    ];
    return items.filter(canAccess);
  }

  // 5. Clientes e Sites (/clients*, /sites)
  if (pathname.startsWith('/clients') || pathname.startsWith('/sites')) {
    const items: BottomNavItem[] = [
      { id: 'clients', to: '/clients', label: 'Clientes', icon: 'apartment', end: true, anyOfPermissions: ['Clients.View', 'clients.*', 'admin.*'] },
      { id: 'sites', to: '/sites', label: 'Sites', icon: 'layers', anyOfPermissions: ['Sites.View', 'sites.*', 'admin.*'] },
      { id: 'agents', to: '/agents', label: 'Agentes', icon: 'desktop_windows', anyOfPermissions: ['agents.*', 'agents.view', 'admin.*'] },
      { id: 'tickets', to: '/tickets', label: 'Chamados', icon: 'confirmation_number', end: true, anyOfPermissions: ['tickets.*', 'tickets.view', 'admin.*'] },
    ];
    return items.filter(canAccess);
  }

  // 6. Software (/software*)
  if (pathname.startsWith('/software')) {
    const items: BottomNavItem[] = [
      { id: 'software-home', to: '/software', label: 'Geral', icon: 'inventory_2', end: true },
      { id: 'software-inv', to: '/software/inventory', label: 'Inventário', icon: 'list' },
      { id: 'software-store', to: '/software/store', label: 'Loja', icon: 'storefront' },
      { id: 'agents', to: '/agents', label: 'Agentes', icon: 'desktop_windows', anyOfPermissions: ['agents.*', 'agents.view', 'admin.*'] },
    ];
    return items.filter(canAccess);
  }

  // 7. Patches (/patches*)
  if (pathname.startsWith('/patches')) {
    const items: BottomNavItem[] = [
      { id: 'patches-home', to: '/patches', label: 'Resumo', icon: 'download', end: true },
      { id: 'patches-pending', to: '/patches/pending', label: 'Pendentes', icon: 'schedule' },
      { id: 'patches-approvals', to: '/patches/approvals', label: 'Aprovações', icon: 'verified_user' },
      { id: 'patches-compliance', to: '/patches/compliance', label: 'Conform.', icon: 'shield' },
    ];
    return items;
  }

  // 8. Automação (/automation*)
  if (pathname.startsWith('/automation')) {
    const items: BottomNavItem[] = [
      { id: 'auto-home', to: '/automation', label: 'Geral', icon: 'dashboard', end: true },
      { id: 'auto-scripts', to: '/automation/scripts', label: 'Scripts', icon: 'build' },
      { id: 'auto-tasks', to: '/automation/tasks', label: 'Tarefas', icon: 'checklist' },
      { id: 'auto-ops', to: '/automation/operations', label: 'Operações', icon: 'play_circle' },
    ];
    return items;
  }

  // 9. Sensores (/sensors*)
  if (pathname.startsWith('/sensors')) {
    const items: BottomNavItem[] = [
      { id: 'sensors-fleet', to: '/sensors', label: 'Frota', icon: 'sensors', end: true },
      { id: 'sensors-manage', to: '/sensors/manage', label: 'Gerenciar', icon: 'tune' },
      { id: 'agents', to: '/agents', label: 'Agentes', icon: 'desktop_windows', anyOfPermissions: ['agents.*', 'agents.view', 'admin.*'] },
      { id: 'ticket-alerts', to: '/tickets/alerts', label: 'Alertas', icon: 'notifications_active', anyOfPermissions: ['tickets.*', 'tickets.view', 'admin.*'] },
    ];
    return items.filter(canAccess);
  }

  // 10. Relatórios (/reports*)
  if (pathname.startsWith('/reports')) {
    const items: BottomNavItem[] = [
      { id: 'reports-tpl', to: '/reports/templates', label: 'Templates', icon: 'description' },
      { id: 'reports-run', to: '/reports/run', label: 'Executar', icon: 'play_arrow', anyOfPermissions: ['reports.*', 'reports.execute', 'admin.*'] },
      { id: 'reports-exec', to: '/reports/executions', label: 'Histórico', icon: 'history' },
      { id: 'reports-sched', to: '/reports/schedules', label: 'Agendados', icon: 'schedule' },
    ];
    return items.filter(canAccess);
  }

  // 11. Conhecimento (/knowledge*)
  if (pathname.startsWith('/knowledge')) {
    const items: BottomNavItem[] = [
      { id: 'kb-list', to: '/knowledge', label: 'Artigos', icon: 'menu_book', end: true },
      { id: 'kb-new', to: '/knowledge/new', label: 'Novo', icon: 'add', anyOfPermissions: ['KnowledgeBase.Create', 'KnowledgeBase.*', 'knowledgebase.create', 'knowledgebase.*', 'admin.*'] },
      { id: 'tickets', to: '/tickets', label: 'Chamados', icon: 'confirmation_number', end: true, anyOfPermissions: ['tickets.*', 'tickets.view', 'admin.*'] },
      { id: 'dashboard', to: '/', label: 'Início', icon: 'dashboard', end: true },
    ];
    return items.filter(canAccess);
  }

  // 12. Configurações / Identidade (/settings*, /identity*)
  if (pathname.startsWith('/settings') || pathname.startsWith('/identity')) {
    const items: BottomNavItem[] = [
      { id: 'settings-home', to: '/settings', label: 'Geral', icon: 'settings', end: true, anyOfPermissions: ['settings.*', 'settings.read', 'admin.*'] },
      { id: 'iam-users', to: '/identity/users', label: 'Usuários', icon: 'group', anyOfPermissions: ['identity.*', 'Users.View', 'Users.Edit', 'admin.*'] },
      { id: 'workflow', to: '/settings/workflow', label: 'Workflow', icon: 'account_tree', anyOfPermissions: ['settings.*', 'settings.read', 'workflow.*', 'admin.*'] },
      { id: 'audit', to: '/settings/audit', label: 'Auditoria', icon: 'history', anyOfPermissions: ['settings.*', 'settings.read', 'admin.*'] },
    ];
    return items.filter(canAccess);
  }

  // Padrão (Dashboard, Logs, Deploy, Arquivos, etc.)
  const defaultItems: BottomNavItem[] = [
    { id: 'dashboard', to: '/', label: 'Início', icon: 'dashboard', end: true },
    { id: 'agents', to: '/agents', label: 'Agentes', icon: 'desktop_windows', anyOfPermissions: ['agents.*', 'agents.view', 'admin.*'] },
    { id: 'tickets', to: '/tickets', label: 'Chamados', icon: 'confirmation_number', end: true, anyOfPermissions: ['tickets.*', 'tickets.view', 'admin.*'] },
    { id: 'service-board', to: '/service-board', label: 'Fila', icon: 'checklist', anyOfPermissions: ['tickets.*', 'tickets.view', 'admin.*'] },
  ];
  return defaultItems.filter(canAccess);
}

function isRouteItemActive(pathname: string, item: BottomNavItem): boolean {
  if (!item.to) return false;
  const targetPath = item.to.split('?')[0];
  if (item.end) return pathname === targetPath;
  return pathname === targetPath || pathname.startsWith(`${targetPath}/`);
}

export function MobileBottomNav({ onOpenMenu, mobileMenuOpen, menuButtonRef }: MobileBottomNavProps) {
  const { pathname } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { hasAnyPermission } = useAuthorization();

  const normalizedPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const visibleItems = resolveContextualItems(normalizedPath, hasAnyPermission).slice(0, 4);
  const currentTab = searchParams.get('tab');

  return (
    <nav
      aria-label="Navegação rápida"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-header/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden"
    >
      <ul className="flex items-stretch justify-around px-1">
        {visibleItems.map((item) => {
          if (item.tabParam) {
            const active =
              currentTab === item.tabParam || (!currentTab && Boolean(item.defaultTab));
            return (
              <li key={item.id} className="min-w-0 flex-1">
                <button
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    setSearchParams((prev) => {
                      const next = new URLSearchParams(prev);
                      if (item.defaultTab) next.delete('tab');
                      else next.set('tab', item.tabParam!);
                      return next;
                    });
                    requestAnimationFrame(() => {
                      const panel =
                        document.getElementById('ticket-detail-tabs-panel') ??
                        document.getElementById('agent-detail-tabs-panel');
                      panel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    });
                  }}
                  className={`flex min-h-12 w-full flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium transition-colors ${
                    active ? 'text-primary' : 'text-muted hover:text-foreground'
                  }`}
                >
                  <Icon name={item.icon} className="h-5 w-5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              </li>
            );
          }

          const active = isRouteItemActive(normalizedPath, item);
          return (
            <li key={item.id} className="min-w-0 flex-1">
              <Link
                to={item.to ?? '/'}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-12 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium transition-colors ${
                  active ? 'text-primary' : 'text-muted hover:text-foreground'
                }`}
              >
                <Icon name={item.icon} className="h-5 w-5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </Link>
            </li>
          );
        })}
        <li className="min-w-0 flex-1">
          <button
            ref={menuButtonRef}
            type="button"
            onClick={onOpenMenu}
            aria-expanded={mobileMenuOpen}
            aria-controls="main-sidebar"
            className="flex min-h-12 w-full flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium text-muted transition-colors hover:text-foreground"
          >
            <Icon name="menu" className="h-5 w-5 shrink-0" />
            <span className="truncate">Menu</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}
