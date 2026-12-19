import { useDeferredValue, useMemo, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  AppApprovalScopeType,
  automationApi,
  type AutomationTaskSummary,
} from '@/api';
import { useAuthorization } from '@/auth/authorization';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  DataTable,
  EmptyState,
  Icon,
  Input,
  Loading,
  type Column,
} from '@/components/ui';
import { TaskFormModal, type TaskFormInitialScope } from '@/pages/automation/components/TaskFormModal';
import {
  actionDisplayLabel,
  normalizeScopeType,
  scopeLabel,
} from '@/pages/automation/automationTasksUtils';
import { formatDate } from '@/utils/format';

interface ScopePoliciesTabProps {
  scope: 'client' | 'site';
  clientId: string;
  clientName: string;
  siteId?: string;
  siteName?: string;
}

interface PolicyGroup {
  key: string;
  label: string;
  description: string;
  scopeType: AppApprovalScopeType;
  items: AutomationTaskSummary[];
}

function scopeBadgeColor(scopeType: unknown): 'slate' | 'primary' | 'success' {
  switch (normalizeScopeType(scopeType)) {
    case AppApprovalScopeType.Client:
      return 'primary';
    case AppApprovalScopeType.Site:
      return 'success';
    default:
      return 'slate';
  }
}

/**
 * Aba "Políticas" de um cliente ou site. Mostra somente políticas de automação
 * ativas nas camadas de escopo que alcançam o alvo (Global → Cliente → Site).
 * A união é aditiva; filtros por tags continuam sendo avaliados por agente no
 * policy-sync e não são recalculados nesta visão.
 */
export function ScopePoliciesTab({
  scope,
  clientId,
  clientName,
  siteId,
  siteName,
}: ScopePoliciesTabProps) {
  const { hasAnyPermission, canCreateAutomation } = useAuthorization();
  const canView = hasAnyPermission([
    'Automation.View',
    'automation.read',
    'automation.*',
    'admin.*',
  ]);
  const isSiteScope = scope === 'site';
  const targetId = isSiteScope ? siteId ?? '' : clientId;
  const canQuery = canView && Boolean(targetId) && Boolean(clientId);

  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  // Depois de um create com aviso de pacote, o TaskFormModal vira edição do
  // resultado para que "Salvar alterações" faça PUT, nunca outro POST.
  const [editingPolicy, setEditingPolicy] = useState<AutomationTaskSummary | null>(null);
  const deferredSearch = useDeferredValue(search);
  const searchTerm = deferredSearch.trim();

  const query = useInfiniteQuery({
    queryKey: ['automationTasks', 'scopePolicies', scope, clientId, targetId, searchTerm],
    queryFn: ({ pageParam }) =>
      automationApi.listTasks({
        scopeType: isSiteScope
          ? AppApprovalScopeType.Site
          : AppApprovalScopeType.Client,
        scopeId: targetId,
        clientId,
        siteId: isSiteScope ? targetId : undefined,
        includeInherited: true,
        activeOnly: true,
        search: searchTerm || undefined,
        cursor: pageParam as string | undefined,
        limit: 50,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.hasMore ? lastPage.nextCursor ?? undefined : undefined,
    enabled: canQuery,
  });

  const tasks = useMemo(
    () => query.data?.pages.flatMap((page) => page.items) ?? [],
    [query.data],
  );

  const groups = useMemo<PolicyGroup[]>(() => {
    const globalItems: AutomationTaskSummary[] = [];
    const clientItems: AutomationTaskSummary[] = [];
    const siteItems: AutomationTaskSummary[] = [];

    for (const task of tasks) {
      const taskScope = normalizeScopeType(task.scopeType);
      if (taskScope === AppApprovalScopeType.Global) {
        globalItems.push(task);
      } else if (
        taskScope === AppApprovalScopeType.Client &&
        (task.scopeId === clientId || task.scopeClientId === clientId)
      ) {
        clientItems.push(task);
      } else if (
        isSiteScope &&
        taskScope === AppApprovalScopeType.Site &&
        (task.scopeId === siteId || task.scopeSiteId === siteId)
      ) {
        siteItems.push(task);
      }
    }

    const baseGroups: PolicyGroup[] = [
      {
        key: 'global',
        label: 'Herdadas do global',
        description: 'Definidas no nível global e herdadas por todos os clientes.',
        scopeType: AppApprovalScopeType.Global,
        items: globalItems,
      },
      {
        key: 'client',
        label: isSiteScope ? 'Herdadas do cliente' : 'Deste cliente',
        description: isSiteScope
          ? `Definidas para ${clientName} e herdadas por este site.`
          : `Definidas especificamente para ${clientName}.`,
        scopeType: AppApprovalScopeType.Client,
        items: clientItems,
      },
    ];

    if (isSiteScope) {
      baseGroups.push({
        key: 'site',
        label: 'Deste site',
        description: `Definidas especificamente para ${siteName ?? 'este site'}.`,
        scopeType: AppApprovalScopeType.Site,
        items: siteItems,
      });
    }

    return baseGroups;
  }, [tasks, clientId, clientName, isSiteScope, siteId, siteName]);

  const initialScope = useMemo<TaskFormInitialScope>(() =>
    isSiteScope
      ? { scopeType: AppApprovalScopeType.Site, clientId, siteId }
      : { scopeType: AppApprovalScopeType.Client, clientId },
    [isSiteScope, clientId, siteId],
  );

  const columns = useMemo<Column<AutomationTaskSummary>[]>(
    () => [
      {
        key: 'name',
        header: 'Política',
        sortValue: (task) => task.name.toLowerCase(),
        render: (task) => (
          <div className="min-w-0">
            <p className="truncate font-medium text-foreground" title={task.name}>
              {task.name}
            </p>
            {task.description ? (
              <p className="truncate text-xs text-muted" title={task.description}>
                {task.description}
              </p>
            ) : null}
          </div>
        ),
      },
      {
        key: 'action',
        header: 'Ação',
        sortValue: (task) => actionDisplayLabel(task.actionType),
        render: (task) => (
          <span className="text-foreground">{actionDisplayLabel(task.actionType)}</span>
        ),
      },
      {
        key: 'origin',
        header: 'Origem',
        sortValue: (task) => scopeLabel(task.scopeType),
        render: (task) => (
          <Badge color={scopeBadgeColor(task.scopeType)}>{scopeLabel(task.scopeType)}</Badge>
        ),
      },
      {
        key: 'updatedAt',
        header: 'Atualizada em',
        sortValue: (task) => task.lastUpdatedAt,
        render: (task) => (
          <span className="text-muted">{formatDate(task.lastUpdatedAt)}</span>
        ),
      },
    ],
    [],
  );

  const noResults = tasks.length === 0;
  const searchActive = searchTerm.length > 0;

  return (
    <Card>
      <CardHeader
        title="Políticas de Automação"
        subtitle={`${tasks.length} política(s) ativa(s) carregada(s) por camada de escopo`}
        action={
          canView ? (
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to="/automation/tasks"
                className="text-sm font-medium text-primary hover:underline"
              >
                Abrir catálogo
              </Link>
              {canCreateAutomation && (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    setEditingPolicy(null);
                    setCreateOpen(true);
                  }}
                >
                  <Icon name="add" className="h-4 w-4" /> Nova política
                </Button>
              )}
            </div>
          ) : undefined
        }
      />

      <div className="mb-4 flex items-start gap-2 rounded-lg border border-border bg-surface-light px-3 py-2 text-xs text-muted">
        <Icon name="verified_user" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>
          A herança de políticas de automação é aditiva: o policy-sync combina as
          camadas de escopo e aplica os filtros de tags em cada agente. Esta aba
          mostra as camadas de escopo, não a cobertura individual por agente.
        </span>
      </div>

      {canView && canQuery && (
        <div className="mb-4">
          <Input
            label="Buscar políticas"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Nome, descrição, pacote ou comando"
          />
        </div>
      )}

      {!canView ? (
        <EmptyState
          icon="verified_user"
          title="Sem permissão para ver as políticas"
          description="Sua conta não tem a permissão Automation.View, necessária para consultar as políticas de automação."
        />
      ) : !canQuery ? (
        <EmptyState
          icon="verified_user"
          title="Escopo de políticas indisponível"
          description="Não foi possível identificar o cliente ou o site desta tela."
        />
      ) : query.isLoading ? (
        <Loading message="Carregando políticas de automação..." />
      ) : query.isError && !query.data ? (
        <EmptyState
          icon="verified_user"
          title="Não foi possível carregar as políticas"
          description="Tente novamente para consultar as políticas deste escopo."
          action={{ label: 'Tentar novamente', onClick: () => void query.refetch() }}
        />
      ) : (
        <div className="space-y-5">
          {noResults ? (
            <EmptyState
              icon="verified_user"
              title={searchActive ? 'Nenhuma política encontrada' : 'Nenhuma política ativa neste escopo'}
              description={
                searchActive
                  ? 'Tente outro termo de busca ou limpe o filtro.'
                  : 'Não há políticas de automação ativas herdadas ou específicas para este escopo.'
              }
              action={
                searchActive
                  ? { label: 'Limpar busca', onClick: () => setSearch('') }
                  : undefined
              }
            />
          ) : (
            groups.map((group) => (
              <section key={group.key} aria-label={group.label}>
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <h4 className="text-sm font-semibold text-foreground">{group.label}</h4>
                  <Badge color="slate">
                    {group.items.length}{query.hasNextPage ? '+' : ''}
                  </Badge>
                </div>
                <p className="mb-2 text-xs text-muted">{group.description}</p>
                {group.items.length > 0 ? (
                  <DataTable
                    columns={columns}
                    data={group.items}
                    keyExtractor={(task) => task.id}
                    emptyMessage="Nenhuma política nesta camada"
                    pageSize={10}
                    fixedLayout
                  />
                ) : (
                  <p className="rounded-lg border border-dashed border-border px-3 py-3 text-sm text-muted">
                    Nenhuma política ativa nesta camada.
                  </p>
                )}
              </section>
            ))
          )}

          {query.isFetchNextPageError && (
            <p
              role="alert"
              className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-foreground"
            >
              Não foi possível carregar mais políticas. Tente novamente.
            </p>
          )}

          {query.hasNextPage && (
            <div className="flex justify-center">
              <Button
                size="sm"
                variant="secondary"
                loading={query.isFetchingNextPage}
                onClick={() => void query.fetchNextPage()}
              >
                Carregar mais
              </Button>
            </div>
          )}
        </div>
      )}

      {createOpen && (
        <TaskFormModal
          open
          editing={editingPolicy}
          editingId={editingPolicy?.id ?? ''}
          initialScope={initialScope}
          onClose={() => {
            setCreateOpen(false);
            setEditingPolicy(null);
          }}
          onTransitionToEdit={(saved) => setEditingPolicy(saved)}
        />
      )}
    </Card>
  );
}
