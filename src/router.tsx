import { createBrowserRouter, Navigate, Outlet, useLocation, useNavigate, type RouteObject } from 'react-router-dom';
import { MainLayout } from '@/components/layout/MainLayout';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Loading } from '@/components/ui';
import { ErrorPage } from '@/components/ErrorPage';
import { PageErrorBoundary } from '@/components/PageErrorBoundary';
import { CatchAllRoute } from '@/components/CatchAllRoute';
import { AuthLayout } from '@/components/auth/AuthLayout';
import { PermissionGate, PublicOnlyAuth, RequireAuth } from '@/auth/AuthGuards';
import { PortalAuthProvider } from '@/portal/auth/PortalAuthContext';
import { PublicOnlyPortalAuth, RequirePortalAuth } from '@/portal/auth/PortalAuthGuards';
import { PortalLayout } from '@/portal/layout/PortalLayout';
import { portalAuthApi } from '@/portal/api/portalAuth';
import { PortalApiError } from '@/portal/api/portalClient';
import { loadPortalAuthSession } from '@/portal/auth/portalStorage';

// Lazy load all pages for code splitting
const Dashboard = lazy(() => import('@/pages/Dashboard'));
const ClientsHubPage = lazy(() => import('@/pages/clients/ClientsHubPage'));
const ClientDetail = lazy(() => import('@/pages/clients/ClientDetail'));

const SiteDetail = lazy(() => import('@/pages/clients/SiteDetail'));
const AgentList = lazy(() => import('@/pages/agents/AgentList'));
const AgentDetail = lazy(() => import('@/pages/agents/AgentDetail'));
const RemoteDebugConsole = lazy(() => import('@/pages/agents/RemoteDebugConsole'));
const RemoteSession = lazy(() => import('@/pages/agents/RemoteSession'));
const AgentSupportChatWindow = lazy(() => import('@/pages/agents/AgentSupportChatWindow'));
const TicketList = lazy(() => import('@/pages/tickets/TicketList'));
const TicketAlertsPage = lazy(() => import('@/pages/tickets/TicketAlertsPage'));
const AutoTicketRulesPage = lazy(() => import('@/pages/tickets/AutoTicketRulesPage'));
const AutoTicketPolicyPage = lazy(() => import('@/pages/tickets/AutoTicketPolicyPage'));
const TicketSlaPage = lazy(() => import('@/pages/tickets/TicketSlaPage'));
const TicketDetail = lazy(() => import('@/pages/tickets/TicketDetail'));
const PublicTicketReviewPage = lazy(() => import('@/pages/public/PublicTicketReviewPage'));
const TicketChatWindow = lazy(() => import('@/pages/tickets/TicketChatWindow'));
const TicketCsatPage = lazy(() => import('@/pages/tickets/TicketCsatPage'));
const TicketMacrosPage = lazy(() => import('@/pages/tickets/TicketMacrosPage'));
const TicketTemplatesPage = lazy(() => import('@/pages/tickets/TicketTemplatesPage'));
const TicketTemplateFormPage = lazy(() => import('@/pages/tickets/TicketTemplateFormPage'));
const TicketTemplateViewPage = lazy(() => import('@/pages/tickets/TicketTemplateViewPage'));
const NotificationChannelsPage = lazy(() => import('@/pages/settings/NotificationChannelsPage'));
const LogViewer = lazy(() => import('@/pages/logs/LogViewer'));
const DeployTokens = lazy(() => import('@/pages/deploy/DeployTokens'));
const SoftwareHome = lazy(() => import('@/pages/software/SoftwareHome'));
const SoftwareInventory = lazy(() => import('@/pages/software/SoftwareInventory'));
const SoftwareStore = lazy(() => import('@/pages/software/SoftwareStore'));
const CustomPackageEditorPage = lazy(() => import('@/pages/software/CustomPackageEditorPage'));
const PatchesOverview = lazy(() => import('@/pages/patches/PatchesOverview'));
const PatchesUpdatesPage = lazy(() => import('@/pages/patches/PatchesUpdatesPage'));
const PatchesApprovals = lazy(() => import('@/pages/patches/PatchesApprovals'));
const PatchesPolicy = lazy(() => import('@/pages/patches/PatchesPolicy'));
const PatchesRingsPage = lazy(() => import('@/pages/patches/PatchesRingsPage'));
const AssetsHubPage = lazy(() => import('@/pages/assets/AssetsHubPage'));
const AssetScanPage = lazy(() => import('@/pages/assets/AssetScanPage'));
const BillingHoursPage = lazy(() => import('@/pages/billing/BillingHoursPage'));
const NetworkNocPage = lazy(() => import('@/pages/network/NetworkNocPage'));
const SensorsHubPage = lazy(() => import('@/pages/sensors/SensorsHubPage'));
const ScriptSensorEditorPage = lazy(() => import('@/pages/sensors/ScriptSensorEditorPage'));
const PatchesCompliance = lazy(() => import('@/pages/patches/PatchesCompliance'));
const ServiceBoardPage = lazy(() => import('@/pages/service-board/ServiceBoardPage'));
const AiCostCockpit = lazy(() => import('@/pages/settings/AiCostCockpit'));
const AutomationHome = lazy(() => import('@/pages/automation/AutomationHome'));
const AutomationScriptsPage = lazy(() => import('@/pages/automation/AutomationScriptsPage'));
const AutomationScriptFormPage = lazy(() => import('@/pages/automation/AutomationScriptFormPage'));
const AutomationScriptViewPage = lazy(() => import('@/pages/automation/AutomationScriptViewPage'));
const AutomationTasksPage = lazy(() => import('@/pages/automation/AutomationTasksPage'));
const AutomationOperationsPage = lazy(() => import('@/pages/automation/AutomationOperationsPage'));
const AutomationAuditPage = lazy(() => import('@/pages/automation/AutomationAuditPage'));
const BrandingSettings = lazy(() => import('@/pages/settings/BrandingSettings'));
const WorkflowHubPage = lazy(() => import('@/pages/settings/WorkflowHubPage'));
const DepartmentSettings = lazy(() => import('@/pages/settings/DepartmentSettings'));
const DepartmentDetailPage = lazy(() => import('@/pages/settings/DepartmentDetailPage'));

const ConfigurationSettings = lazy(() => import('@/pages/settings/ConfigurationSettings'));
const ServerConfigurationPage = lazy(() => import('@/pages/settings/ServerConfigurationPage'));
const ScopeConfigurationPage = lazy(() => import('@/pages/settings/ScopeConfigurationPage'));
const ClientConfigurationPage = lazy(() => import('@/pages/settings/ClientConfigurationPage'));
const SiteConfigurationPage = lazy(() => import('@/pages/settings/SiteConfigurationPage'));
const EffectiveConfigurationPage = lazy(() => import('@/pages/settings/EffectiveConfigurationPage'));
const RemoteAccessSettingsPage = lazy(() => import('@/pages/settings/RemoteAccessSettingsPage'));
const EmailSettingsPage = lazy(() => import('@/pages/settings/EmailSettingsPage'));
const ConfigurationAudit = lazy(() => import('@/pages/settings/ConfigurationAudit'));
const AgentLabelsSettings = lazy(() => import('@/pages/settings/AgentLabelsSettings'));
const AgentUpdatesPage = lazy(() => import('@/pages/settings/AgentUpdatesPage'));
const CustomFieldsSettings = lazy(() => import('@/pages/settings/CustomFieldsSettings'));
const ProfilePage = lazy(() => import('@/pages/settings/ProfilePage'));
const IamHubPage = lazy(() => import('@/pages/settings/IamHubPage'));


const DatabaseMaintenanceSettings = lazy(() => import('@/pages/settings/DatabaseMaintenanceSettings'));
const McpToolsSettings = lazy(() => import('@/pages/settings/McpToolsSettings'));
const ReportTemplateList = lazy(() => import('@/pages/reports/ReportTemplateList'));
const ReportTemplateWizard = lazy(() => import('@/pages/reports/ReportTemplateWizard'));
const ReportTemplateWizardEdit = lazy(() => import('@/pages/reports/ReportTemplateWizard/ReportTemplateWizardEdit'));
const ReportTemplateCatalog = lazy(() => import('@/pages/reports/ReportTemplateCatalog'));
const ReportSchedulesPage = lazy(() => import('@/pages/reports/ReportSchedulesPage'));
const RunReport = lazy(() => import('@/pages/reports/RunReport'));
const ReportExecutionList = lazy(() => import('@/pages/reports/ReportExecutionList'));
const ReportExplorerPage = lazy(() => import('@/pages/reports/explorer/ReportExplorerPage'));
const ReportExplorerListPage = lazy(() => import('@/pages/reports/explorer/ReportExplorerListPage'));
const DisplayTvPage = lazy(() => import('@/pages/displays/DisplayTvPage'));
const DisplayManagementPage = lazy(() => import('@/pages/displays/DisplayManagementPage'));
const DisplayPairApprovePage = lazy(() => import('@/pages/displays/DisplayPairApprovePage'));
const KnowledgeList = lazy(() => import('@/pages/knowledge/KnowledgeList'));
const KnowledgeViewer = lazy(() => import('@/pages/knowledge/KnowledgeViewer'));
const KnowledgeEditor = lazy(() => import('@/pages/knowledge/KnowledgeEditor'));
const LoginPage = lazy(() => import('@/pages/auth/LoginPage'));
const FirstAccessPage = lazy(() => import('@/pages/auth/FirstAccessPage'));
const MfaAssertionPage = lazy(() => import('@/pages/auth/MfaAssertionPage'));
const MfaRegistrationPage = lazy(() => import('@/pages/auth/MfaRegistrationPage'));
const FilesHubPage = lazy(() => import('@/pages/files/FilesHubPage'));
const PublicDownloadPage = lazy(() => import('@/pages/public/PublicDownloadPage'));
const PublicShareDownloadPage = lazy(() => import('@/pages/public/PublicShareDownloadPage'));
const PublicClientUploadPage = lazy(() => import('@/pages/public/PublicClientUploadPage'));

const PortalLoginPage = lazy(() => import('@/portal/pages/PortalLoginPage'));
const PortalAuthCallbackPage = lazy(() => import('@/portal/pages/PortalAuthCallbackPage'));
const PortalTicketsPage = lazy(() => import('@/portal/pages/PortalTicketsPage'));
const PortalNewTicketPage = lazy(() => import('@/portal/pages/PortalNewTicketPage'));
const PortalTicketDetailPage = lazy(() => import('@/portal/pages/PortalTicketDetailPage'));
const PortalApprovalsPage = lazy(() => import('@/portal/pages/PortalApprovalsPage'));
const PortalKnowledgePage = lazy(() => import('@/portal/pages/PortalKnowledgePage'));

function isLocalConsoleHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
}

function PortalRouteShell() {
  return (
    <PortalAuthProvider>
      <Outlet />
    </PortalAuthProvider>
  );
}

export function PortalHostGate({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
  const shouldProbeHost =
    location.pathname === '/' &&
    Boolean(hostname) &&
    !isLocalConsoleHost(hostname) &&
    typeof fetch === 'function';

  const [checking, setChecking] = useState<boolean>(() => {
    if (!shouldProbeHost) return false;
    try {
      const cached = window.sessionStorage.getItem(`discovery.portal.host:${hostname}`);
      return cached !== 'console';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    if (!shouldProbeHost) return;
    try {
      if (window.sessionStorage.getItem(`discovery.portal.host:${hostname}`) === 'console') {
        setChecking(false);
        return;
      }
    } catch {
      // ignore
    }
    let cancelled = false;

    void portalAuthApi
      .discover({}, { timeoutMs: 4_000 })
      .then((res) => {
        if (cancelled) return;
        if (res?.portalEnabled) {
          const portalSession = loadPortalAuthSession();
          const target = portalSession.accessToken ? '/portal/tickets' : '/portal/login';
          navigate(target, { replace: true });
          return;
        }
        try {
          window.sessionStorage.setItem(`discovery.portal.host:${hostname}`, 'console');
        } catch {
          // ignore
        }
        setChecking(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof PortalApiError && err.status === 404) {
          try {
            window.sessionStorage.setItem(`discovery.portal.host:${hostname}`, 'console');
          } catch {
            // ignore
          }
        }
        setChecking(false);
      });

    return () => {
      cancelled = true;
    };
  }, [hostname, navigate, shouldProbeHost]);

  if (checking) {
    return <Loading message="Verificando portal..." />;
  }

  return <>{children}</>;
}

const KNOWLEDGE_VIEW_PERMISSIONS = [
  'KnowledgeBase.View',
  'KnowledgeBase.*',
  'knowledgebase.view',
  'knowledgebase.*',
  'admin.*',
];

const KNOWLEDGE_CREATE_PERMISSIONS = [
  'KnowledgeBase.Create',
  'KnowledgeBase.*',
  'knowledgebase.create',
  'knowledgebase.*',
  'admin.*',
];

const KNOWLEDGE_EDIT_PERMISSIONS = [
  'KnowledgeBase.Edit',
  'KnowledgeBase.*',
  'knowledgebase.edit',
  'knowledgebase.*',
  'admin.*',
];

function LazyPage({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<Loading />}>
      <div className="animate-fade-in-up">{children}</div>
    </Suspense>
  );
}

function AuthLazyPage({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={null}>
      <div className="animate-fade-in-up">{children}</div>
    </Suspense>
  );
}

function applyPageErrorBoundary(routeList: RouteObject[]): RouteObject[] {
  return routeList.map((route) => {
    if (route.children && route.children.length > 0) {
      return {
        ...route,
        children: applyPageErrorBoundary(route.children),
      };
    }
    return {
      ...route,
      errorElement: route.errorElement ?? <PageErrorBoundary />,
    };
  });
}

export const routes: RouteObject[] = [
  {
    path: '/portal',
    element: <PortalRouteShell />,
    errorElement: <ErrorPage />,
    children: applyPageErrorBoundary([
      {
        index: true,
        element: <Navigate to="/portal/tickets" replace />,
      },
      {
        path: 'auth/callback',
        element: <AuthLazyPage><PortalAuthCallbackPage /></AuthLazyPage>,
      },
      {
        element: <PublicOnlyPortalAuth />,
        children: [
          {
            path: 'login',
            element: <AuthLazyPage><PortalLoginPage /></AuthLazyPage>,
          },
          {
            path: ':slug/login',
            element: <AuthLazyPage><PortalLoginPage /></AuthLazyPage>,
          },
        ],
      },
      {
        element: <RequirePortalAuth />,
        children: [
          {
            element: <PortalLayout />,
            children: [
              {
                path: 'tickets',
                element: <LazyPage><PortalTicketsPage /></LazyPage>,
              },
              {
                path: 'tickets/new',
                element: <LazyPage><PortalNewTicketPage /></LazyPage>,
              },
              {
                path: 'tickets/:id',
                element: <LazyPage><PortalTicketDetailPage /></LazyPage>,
              },
              {
                path: 'approvals',
                element: <LazyPage><PortalApprovalsPage /></LazyPage>,
              },
              {
                path: 'knowledge',
                element: <LazyPage><PortalKnowledgePage /></LazyPage>,
              },
            ],
          },
        ],
      },
      {
        path: '*',
        element: <Navigate to="/portal/tickets" replace />,
      },
    ]),
  },
  {
    path: '/public/tickets/:token',
    errorElement: <PageErrorBoundary />,
    element: <AuthLazyPage><PublicTicketReviewPage /></AuthLazyPage>,
  },
  {
    path: '/a/:token',
    errorElement: <PageErrorBoundary />,
    element: <AuthLazyPage><AssetScanPage /></AuthLazyPage>,
  },
  {
    path: '/display',
    errorElement: <PageErrorBoundary />,
    element: <AuthLazyPage><DisplayTvPage /></AuthLazyPage>,
  },
  {
    path: '/display/*',
    errorElement: <PageErrorBoundary />,
    element: <AuthLazyPage><DisplayTvPage /></AuthLazyPage>,
  },
  {
    path: '/download',
    errorElement: <ErrorPage />,
    children: applyPageErrorBoundary([
      {
        index: true,
        element: <AuthLazyPage><PublicDownloadPage /></AuthLazyPage>,
      },
      {
        path: 'share/:shortCode',
        element: <AuthLazyPage><PublicShareDownloadPage /></AuthLazyPage>,
      },
      {
        path: 'upload/:shortCode',
        element: <AuthLazyPage><PublicClientUploadPage /></AuthLazyPage>,
      },
    ]),
  },
  {
    path: '/auth',
    element: <PublicOnlyAuth />,
    errorElement: <ErrorPage />,
    children: applyPageErrorBoundary([
      {
        element: <AuthLayout />,
        children: [
          {
            index: true,
            element: <Navigate to="/auth/login" replace />,
          },
          {
            path: 'login',
            element: <AuthLazyPage><LoginPage /></AuthLazyPage>,
          },
          {
            path: 'first-access',
            element: <AuthLazyPage><FirstAccessPage /></AuthLazyPage>,
          },
          {
            path: 'mfa',
            element: <AuthLazyPage><MfaAssertionPage /></AuthLazyPage>,
          },
          {
            path: 'mfa/register',
            element: <AuthLazyPage><MfaRegistrationPage /></AuthLazyPage>,
          },
        ],
      },
    ]),
  },
  {
    path: '/',
    element: (
      <PortalHostGate>
        <RequireAuth />
      </PortalHostGate>
    ),
    errorElement: <ErrorPage />,
    children: applyPageErrorBoundary([
      {
        path: 'agents/remote-debug-console',
        element: <LazyPage><RemoteDebugConsole /></LazyPage>,
      },
      {
        path: 'agents/remote-session',
        element: <LazyPage><RemoteSession /></LazyPage>,
      },
      {
        // Janela DEDICADA do chat do chamado (window.open). Fica fora do
        // MainLayout de propósito — é uma janela própria, como o acesso remoto
        // e o console de remote debug: a conversa continua viva mesmo que o
        // atendente feche ou navegue no detalhe do chamado.
        path: 'tickets/:id/chat',
        element: (
          // Defense in depth: a API exige SupportChat.View; sem o gate a janela
          // de chat renderizava a casca para quem não tem acesso ao chat.
          <PermissionGate anyOf={['supportchat.*', 'supportchat.view', 'supportchat.edit', 'admin.*']}>
            <LazyPage><TicketChatWindow /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        // Janela DEDICADA do chat de suporte da MÁQUINA (sem chamado), aberta
        // pela lista/detalhe do agent. Mesmo padrão das demais janelas.
        path: 'agents/:id/support-chat',
        element: (
          <PermissionGate anyOf={['supportchat.*', 'supportchat.view', 'supportchat.edit', 'admin.*']}>
            <LazyPage><AgentSupportChatWindow /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        element: <MainLayout />,
        children: [
      {
        index: true,
        element: <LazyPage><Dashboard /></LazyPage>,
      },
      {
        path: 'clients',
        element: (
          <PermissionGate anyOf={['Clients.View', 'clients.*', 'admin.*']}>
            <LazyPage><ClientsHubPage initialTab="clients" /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'sites',
        element: (
          <PermissionGate anyOf={['Sites.View', 'sites.*', 'admin.*']}>
            <LazyPage><ClientsHubPage initialTab="sites" /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'clients/:id',
        element: (
          <PermissionGate anyOf={['Clients.View', 'clients.*', 'admin.*']}>
            <LazyPage><ClientDetail /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'clients/:id/sites/:siteId',
        element: (
          <PermissionGate anyOf={['Sites.View', 'sites.*', 'admin.*']}>
            <LazyPage><SiteDetail /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        // Defense in depth: a API já exige Agents.View (e filtra por escopo),
        // mas sem o gate a página renderizava a casca para quem não tem acesso
        // e só falhava ao buscar dados — mostrando uma tela vazia/erro em vez de
        // redirecionar. O gate de rota evita renderizar superfície sem permissão.
        path: 'agents',
        element: (
          <PermissionGate anyOf={['agents.*', 'agents.view', 'admin.*']}>
            <LazyPage><AgentList /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'agents/:id',
        element: (
          <PermissionGate anyOf={['agents.*', 'agents.view', 'admin.*']}>
            <LazyPage><AgentDetail /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'files',
        element: (
          <PermissionGate anyOf={['Files.View', 'files.*', 'admin.*']}>
            <LazyPage><FilesHubPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'tickets',
        element: (
          <PermissionGate anyOf={['tickets.*', 'tickets.view', 'admin.*']}>
            <LazyPage><TicketList /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'tickets/alerts',
        element: (
          <PermissionGate anyOf={['tickets.*', 'tickets.view', 'admin.*']}>
            <LazyPage><TicketAlertsPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'tickets/sla',
        element: (
          <PermissionGate anyOf={['tickets.*', 'tickets.view', 'admin.*']}>
            <LazyPage><TicketSlaPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'tickets/csat',
        element: (
          <PermissionGate anyOf={['tickets.*', 'tickets.view', 'reports.*', 'settings.*', 'admin.*']}>
            <LazyPage><TicketCsatPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'tickets/macros',
        element: (
          <PermissionGate anyOf={['tickets.*', 'tickets.edit', 'admin.*']}>
            <LazyPage><TicketMacrosPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'tickets/templates',
        element: (
          <PermissionGate anyOf={['tickets.*', 'tickets.edit', 'admin.*']}>
            <LazyPage><TicketTemplatesPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'tickets/templates/new',
        element: (
          <PermissionGate anyOf={['tickets.*', 'tickets.edit', 'admin.*']}>
            <LazyPage><TicketTemplateFormPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'tickets/templates/:id',
        element: (
          <PermissionGate anyOf={['tickets.*', 'tickets.edit', 'admin.*']}>
            <LazyPage><TicketTemplateViewPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'tickets/templates/:id/edit',
        element: (
          <PermissionGate anyOf={['tickets.*', 'tickets.edit', 'admin.*']}>
            <LazyPage><TicketTemplateFormPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'tickets/departments',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'departments.*', 'admin.*']}>
            <LazyPage><DepartmentSettings /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'tickets/departments/:departmentId',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'departments.*', 'admin.*']}>
            <LazyPage><DepartmentDetailPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'tickets/auto-rules',
        element: (
          <PermissionGate anyOf={['tickets.*', 'tickets.edit', 'admin.*']}>
            <LazyPage><AutoTicketRulesPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'tickets/auto-policy',
        element: (
          <PermissionGate anyOf={['tickets.*', 'tickets.edit', 'admin.*']}>
            <LazyPage><AutoTicketPolicyPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'tickets/:id',
        element: (
          <PermissionGate anyOf={['tickets.*', 'tickets.view', 'admin.*']}>
            <LazyPage><TicketDetail /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'logs',
        element: (
          <PermissionGate anyOf={['logs.*', 'logs.read', 'admin.*']}>
            <LazyPage><LogViewer /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'deploy',
        element: (
          <PermissionGate anyOf={['deploy.*', 'deploy.read', 'deployment.*', 'admin.*']}>
            <LazyPage><DeployTokens /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'software',
        element: (
          <PermissionGate anyOf={['software.*', 'software.read', 'inventory.*', 'inventory.read', 'admin.*']}>
            <LazyPage><SoftwareHome /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'software/inventory',
        element: (
          <PermissionGate anyOf={['software.*', 'software.read', 'inventory.*', 'inventory.read', 'admin.*']}>
            <LazyPage><SoftwareInventory /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'software/automation',
        element: <Navigate to="/automation" replace />,
      },
      {
        path: 'software/store',
        element: (
          <PermissionGate anyOf={['software.*', 'software.read', 'inventory.*', 'inventory.read', 'admin.*']}>
            <LazyPage><SoftwareStore /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'software/store/custom/new',
        element: (
          <PermissionGate anyOf={['software.*', 'software.read', 'inventory.*', 'inventory.read', 'admin.*']}>
            <LazyPage><CustomPackageEditorPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'software/store/custom/:packageId/edit',
        element: (
          <PermissionGate anyOf={['software.*', 'software.read', 'inventory.*', 'inventory.read', 'admin.*']}>
            <LazyPage><CustomPackageEditorPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'software-inventory',
        element: <Navigate to="/software/inventory" replace />,
      },
      {
        path: 'patches',
        element: (
          <PermissionGate anyOf={['patches.*', 'patches.read', 'admin.*']}>
            <LazyPage><PatchesOverview /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        // Visão de frota do monitoramento (aba "Sensores" continua no agente).
        path: 'sensors',
        element: (
          <PermissionGate anyOf={['Sensors.View', 'sensors.view', 'sensors.*', 'admin.*']}>
            <LazyPage><SensorsHubPage initialTab="fleet" /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        // Gerenciamento das DEFINIÇÕES de sensor (editar/excluir/ativar) fora
        // do detalhe do agente. Mesma permissão da frota.
        path: 'sensors/manage',
        element: (
          <PermissionGate anyOf={['Sensors.View', 'sensors.view', 'sensors.*', 'admin.*']}>
            <LazyPage><SensorsHubPage initialTab="manage" /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        // Editor completo de autoria do sensor de script (o modal do agente
        // mantém só o essencial e envia para cá).
        path: 'sensors/script',
        element: (
          <PermissionGate anyOf={['Sensors.View', 'sensors.view', 'sensors.*', 'admin.*']}>
            <LazyPage><ScriptSensorEditorPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'patches/updates',
        element: (
          <PermissionGate anyOf={['patches.*', 'patches.read', 'admin.*']}>
            <LazyPage><PatchesUpdatesPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'patches/inventory',
        element: (
          <PermissionGate anyOf={['patches.*', 'patches.read', 'admin.*']}>
            <LazyPage><PatchesUpdatesPage initialTab="inventory" /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'patches/pending',
        element: (
          <PermissionGate anyOf={['patches.*', 'patches.read', 'admin.*']}>
            <LazyPage><PatchesUpdatesPage initialTab="pending" /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'patches/approvals',
        element: (
          <PermissionGate anyOf={['patches.*', 'patches.read', 'admin.*']}>
            <LazyPage><PatchesApprovals /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'patches/compliance',
        element: (
          <PermissionGate anyOf={['patches.*', 'patches.read', 'admin.*']}>
            <LazyPage><PatchesCompliance /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'service-board',
        element: (
          <PermissionGate
            anyOf={[
              'tickets.*',
              'tickets.view',
              'sensors.*',
              'sensors.view',
              'Sensors.View',
              'patches.*',
              'patches.read',
              'automation.*',
              'automation.read',
              'admin.*',
            ]}
          >
            <LazyPage><ServiceBoardPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'settings/ai-cost',
        element: (
          <PermissionGate anyOf={['ai_chat.*', 'ai_chat.view', 'settings.*', 'settings.read', 'admin.*']}>
            <LazyPage><AiCostCockpit /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'patches/policy',
        element: (
          <PermissionGate anyOf={['patches.*', 'patches.read', 'admin.*']}>
            <LazyPage><PatchesPolicy /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'patches/rings',
        element: (
          <PermissionGate anyOf={['patches.*', 'patches.read', 'admin.*']}>
            <LazyPage><PatchesRingsPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'assets',
        element: (
          <PermissionGate anyOf={['Assets.View', 'assets.view', 'assets.*', 'admin.*']}>
            <LazyPage><AssetsHubPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'assets/scan',
        element: (
          <PermissionGate anyOf={['Assets.View', 'assets.view', 'assets.*', 'admin.*']}>
            <LazyPage><AssetScanPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'billing/hours',
        element: (
          <PermissionGate anyOf={['Billing.View', 'billing.view', 'billing.*', 'admin.*']}>
            <LazyPage><BillingHoursPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'network',
        element: (
          <PermissionGate anyOf={['NetworkDevices.View', 'networkdevices.view', 'networkdevices.*', 'admin.*']}>
            <LazyPage><NetworkNocPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'automation',
        element: (
          <PermissionGate anyOf={['automation.*', 'automation.read', 'admin.*']}>
            <LazyPage><AutomationHome /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'automation/scripts',
        element: (
          <PermissionGate anyOf={['automation.*', 'automation.read', 'admin.*']}>
            <LazyPage><AutomationScriptsPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'automation/scripts/new',
        element: (
          <PermissionGate anyOf={['automation.*', 'automation.create', 'automation.edit', 'admin.*']}>
            <LazyPage><AutomationScriptFormPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'automation/scripts/:id',
        element: (
          <PermissionGate anyOf={['automation.*', 'automation.read', 'admin.*']}>
            <LazyPage><AutomationScriptViewPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'automation/scripts/:id/edit',
        element: (
          <PermissionGate anyOf={['automation.*', 'automation.edit', 'admin.*']}>
            <LazyPage><AutomationScriptFormPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'automation/tasks',
        element: (
          <PermissionGate anyOf={['automation.*', 'automation.read', 'admin.*']}>
            <LazyPage><AutomationTasksPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'automation/operations',
        element: (
          <PermissionGate anyOf={['automation.*', 'automation.read', 'admin.*']}>
            <LazyPage><AutomationOperationsPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'automation/audit',
        element: (
          <PermissionGate anyOf={['automation.*', 'automation.read', 'admin.*']}>
            <LazyPage><AutomationAuditPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        // A tela vive no menu Automação, mas os dados são de AGENTES: o gate repete a
        // permissão que o AgentLabelsController exige (Agents.View), para o link nunca
        // levar a um 403. Ver o comentário no controller para o porquê de não usar
        // automation.* aqui.
        path: 'automation/agent-labels',
        element: (
          <PermissionGate anyOf={['agents.*', 'agents.view', 'Agents.View', 'admin.*']}>
            <LazyPage><AgentLabelsSettings /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'settings',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'admin.*']}>
            <LazyPage><ConfigurationSettings /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'settings/server',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'admin.*']}>
            <LazyPage><ServerConfigurationPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'settings/scope',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'admin.*']}>
            <LazyPage><ScopeConfigurationPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'settings/client',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'admin.*']}>
            <LazyPage><ClientConfigurationPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'settings/site',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'admin.*']}>
            <LazyPage><SiteConfigurationPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'settings/effective',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'admin.*']}>
            <LazyPage><EffectiveConfigurationPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'settings/remote-access',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'admin.*', 'identity.*']}>
            <LazyPage><RemoteAccessSettingsPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'settings/email',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'admin.*']}>
            <LazyPage><EmailSettingsPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'settings/remote-consent',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'admin.*', 'identity.*']}>
            <LazyPage><RemoteAccessSettingsPage initialTab="consent" /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'settings/proxy-policy',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'admin.*']}>
            <LazyPage><RemoteAccessSettingsPage initialTab="proxy" /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'settings/remote-webrtc',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'admin.*']}>
            <LazyPage><RemoteAccessSettingsPage initialTab="webrtc" /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'settings/branding',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'admin.*']}>
            <LazyPage><BrandingSettings /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'settings/workflow',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'workflow.*', 'admin.*']}>
            <LazyPage><WorkflowHubPage initialTab="states" /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'settings/departments',
        element: <Navigate to="/tickets/departments" replace />,
      },
      {
        path: 'settings/workflow-profiles',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'workflow.*', 'admin.*']}>
            <LazyPage><WorkflowHubPage initialTab="profiles" /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'settings/notifications',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'admin.*']}>
            <LazyPage><NotificationChannelsPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'settings/audit',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'admin.*']}>
            <LazyPage><ConfigurationAudit /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        // Compatibilidade: links e favoritos antigos apontam para a nova rota em Automação
        path: 'settings/agent-labels',
        element: <Navigate to="/automation/agent-labels" replace />,
      },
      {
        path: 'settings/agent-updates',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'admin.*']}>
            <LazyPage><AgentUpdatesPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'settings/database-maintenance',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'admin.*']}>
            <LazyPage><DatabaseMaintenanceSettings /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'settings/custom-fields',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'admin.*']}>
            <LazyPage><CustomFieldsSettings /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'settings/mcp-tools',
        element: (
          <PermissionGate anyOf={['settings.*', 'settings.read', 'admin.*']}>
            <LazyPage><McpToolsSettings /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'profile',
        element: <Navigate to="/identity/authentication" replace />,
      },
      {
        path: 'settings/security',
        element: <Navigate to="/identity/authentication" replace />,
      },
      {
        path: 'settings/iam/users',
        element: <Navigate to="/identity/users" replace />,
      },
      {
        path: 'settings/iam/groups',
        element: <Navigate to="/identity/groups" replace />,
      },
      {
        path: 'settings/iam/roles',
        element: <Navigate to="/identity/roles" replace />,
      },
      {
        path: 'identity/authentication',
        element: <LazyPage><ProfilePage /></LazyPage>,
        errorElement: <PageErrorBoundary />,
      },
      {
        path: 'identity/access',
        element: (
          <PermissionGate anyOf={['identity.*', 'Users.View', 'Users.Edit', 'groups.*', 'groups.read', 'roles.*', 'roles.read', 'permissions.read', 'admin.*']}>
            <LazyPage><IamHubPage initialTab="users" /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'identity/users',
        element: (
          <PermissionGate anyOf={['identity.*', 'Users.View', 'Users.Edit', 'admin.*']}>
            <LazyPage><IamHubPage initialTab="users" /></LazyPage>
          </PermissionGate>
        ),
        errorElement: <PageErrorBoundary />,
      },
      {
        path: 'identity/groups',
        element: (
          <PermissionGate anyOf={['identity.*', 'groups.*', 'groups.read', 'admin.*']}>
            <LazyPage><IamHubPage initialTab="groups" /></LazyPage>
          </PermissionGate>
        ),
        errorElement: <PageErrorBoundary />,
      },
      {
        path: 'identity/roles',
        element: (
          <PermissionGate anyOf={['identity.*', 'roles.*', 'roles.read', 'permissions.read', 'admin.*']}>
            <LazyPage><IamHubPage initialTab="roles" /></LazyPage>
          </PermissionGate>
        ),
        errorElement: <PageErrorBoundary />,
      },
      {
        path: 'reports/schedules',
        element: (
          <PermissionGate anyOf={['reports.*', 'reports.read', 'admin.*']}>
            <LazyPage><ReportSchedulesPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'reports',
        element: <Navigate to="/reports/templates" replace />,
      },
      {
        path: 'reports/templates',
        element: (
          <PermissionGate anyOf={['reports.*', 'reports.read', 'admin.*']}>
            <LazyPage><ReportTemplateList /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'reports/templates/list',
        element: <Navigate to="/reports/templates" replace />,
      },
      {
        path: 'reports/templates/catalog',
        element: (
          <PermissionGate anyOf={['reports.*', 'reports.read', 'admin.*']}>
            <LazyPage><ReportTemplateCatalog /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'reports/templates/new',
        element: (
          <PermissionGate anyOf={['reports.*', 'reports.create', 'admin.*']}>
            <LazyPage><ReportTemplateWizard /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'reports/templates/:id/edit',
        element: <Navigate to="wizard" replace />,
      },
      {
        path: 'reports/templates/:id/edit/wizard',
        element: (
          <PermissionGate anyOf={['reports.*', 'reports.edit', 'admin.*']}>
            <LazyPage><ReportTemplateWizardEdit /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'reports/run',
        element: (
          <PermissionGate anyOf={['reports.*', 'reports.execute', 'admin.*']}>
            <LazyPage><RunReport /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'reports/explorer',
        element: (
          <PermissionGate anyOf={['reports.*', 'reports.read', 'admin.*']}>
            <LazyPage><ReportExplorerPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'reports/explorer/:id',
        element: (
          <PermissionGate anyOf={['reports.*', 'reports.read', 'admin.*']}>
            <LazyPage><ReportExplorerPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'reports/dashboards',
        element: (
          <PermissionGate anyOf={['reports.*', 'reports.read', 'admin.*']}>
            <LazyPage><ReportExplorerListPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'reports/explorers',
        element: <Navigate to="/reports/dashboards" replace />,
      },
      {
        path: 'reports/displays',
        element: (
          <PermissionGate anyOf={['displays.*', 'displays.view', 'admin.*']}>
            <LazyPage><DisplayManagementPage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'reports/displays/pair',
        element: (
          <PermissionGate anyOf={['displays.*', 'displays.create', 'admin.*']}>
            <LazyPage><DisplayPairApprovePage /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'reports/executions',
        element: (
          <PermissionGate anyOf={['reports.*', 'reports.read', 'admin.*']}>
            <LazyPage><ReportExecutionList /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'knowledge',
        element: (
          <PermissionGate anyOf={KNOWLEDGE_VIEW_PERMISSIONS}>
            <LazyPage><KnowledgeList /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'knowledge/new',
        element: (
          <PermissionGate anyOf={KNOWLEDGE_CREATE_PERMISSIONS}>
            <LazyPage><KnowledgeEditor /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'knowledge/:id',
        element: (
          <PermissionGate anyOf={KNOWLEDGE_VIEW_PERMISSIONS}>
            <LazyPage><KnowledgeViewer /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: 'knowledge/:id/edit',
        element: (
          <PermissionGate anyOf={KNOWLEDGE_EDIT_PERMISSIONS}>
            <LazyPage><KnowledgeEditor /></LazyPage>
          </PermissionGate>
        ),
      },
      {
        path: '*',
        element: <CatchAllRoute />,
      },
        ],
      },
    ]),
  },
];

export const router = createBrowserRouter(routes);
