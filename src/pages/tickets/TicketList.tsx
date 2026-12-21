import { formatDateTime, formatDate } from '@/utils/format';
import { useCallback, useDeferredValue, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { getUserIdFromJwt } from '@/auth/jwt';
import {
  useAddTicketWatcher,
  useCreateTicket,
  useTicket,
  useTicketWatchers,
  useTickets,
  useUpdateTicket,
  useUpdateTicketWorkflow,
} from '@/hooks/useTickets';
import { TicketKanbanBoard } from './TicketKanbanBoard';
import { useClients } from '@/hooks/useClients';
import { useSites } from '@/hooks/useSites';
import { useAgent, useAgentsBySite } from '@/hooks/useAgents';
import { useWorkflowStates } from '@/hooks/useWorkflow';
import { useDepartments } from '@/hooks/useDepartments';
import { useMyDepartments, useTicketCapabilities } from '@/hooks/useTicketCapabilities';
import { useTicketKpi } from '@/hooks/useTicketKpi';
import { useTicketTemplates } from '@/hooks/useSupportProductivity';
import { useDepartmentTicketSchema } from '@/hooks/useDepartmentCustomFields';
import { useIamUsers } from '@/hooks/useIdentity';
import {
  useCreateTicketSavedView,
  useDeleteTicketSavedView,
  useTicketSavedViews,
  useUpdateTicketSavedView,
} from '@/hooks/useTicketSavedViews';
import { Icon, Button, Card, ConfirmDialog, DataTable, Badge, Loading, Modal, MobileFilterDrawer, Input, PageHeader, Pagination, Select, Tooltip } from '@/components/ui';
import { useIsBelowSm } from '@/hooks/useMediaQuery';
import { TicketWorklogsReportModal } from '@/components/tickets/TicketWorklogsReportModal';
import { useMyPendingApprovals } from '@/hooks/useTickets';
import { TicketAnswerMatch } from '@/api';
import type {
  CreateTicketRequest,
  Department,
  Ticket,
  TicketPriority,
  TicketSavedView,
  TicketSavedViewFilter,
  UpdateTicketRequest,
  UserDto,
} from '@/api';
import type { Column } from '@/components/ui';
import toast from 'react-hot-toast';
import { TICKET_PRIORITY_META, getTicketPriorityMeta } from '@/utils/labels';
import { buildTicketCustomFieldValidation } from '@/utils/ticketCustomFields';
import { templateDefaultsToDrafts } from '@/utils/ticketTemplateDefaults';
import { parseTemplateQuestions, questionToSchemaField } from '@/utils/templateQuestions';
import { selectableTemplates } from '@/utils/ticketTemplateSelection';
import { buildCreateTicketPayload } from '@/utils/ticketCreatePayload';
import { TicketSchemaFieldInput } from '@/components/tickets/TicketSchemaFieldInput';
import { TicketStateBadge, stateColorVars } from '@/components/tickets/TicketStateBadge';
import { RequesterIdentityBadge } from '@/components/tickets/RequesterIdentityBadge';
import { TicketAnswerSemanticSearchPanel } from '@/components/tickets/TicketAnswerSemanticSearchPanel';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';

const PRIORITY_OPTIONS = [
  { value: '', label: 'Todas' },
  ...(['Low', 'Medium', 'High', 'Critical'] as TicketPriority[]).map((priority) => ({
    value: priority,
    label: TICKET_PRIORITY_META[priority].label,
  })),
];

const STATUS_OPTIONS = [
  { value: '', label: 'Todos' },
  { value: 'true', label: 'Encerrados' },
  { value: 'false', label: 'Abertos' },
];

const PAGE_SIZE_OPTIONS = [25, 50, 100];
const DEFAULT_STATUS_FILTER: '' | 'true' | 'false' = 'false';

type SavedViewFormState = {
  name: string;
  isShared: boolean;
};

type TicketContextMenuState = {
  ticket: Ticket;
  x: number;
  y: number;
};

// Paginação por cursor em um único estado: page e cursors mudam juntos, então
// não há render intermediário com filtro novo + cursor antigo (race), nem
// duplo-avanço por closures desatualizadas.
type PaginationState = { page: number; cursors: Array<string | undefined> };
type PaginationAction =
  | { type: 'reset' }
  | { type: 'next'; cursor: string; fromPage: number }
  | { type: 'prev' };

function paginationReducer(state: PaginationState, action: PaginationAction): PaginationState {
  switch (action.type) {
    case 'reset':
      return { page: 1, cursors: [undefined] };
    case 'next': {
      // Ignora um segundo "next" disparado antes do re-render (duplo clique):
      // evita gravar o mesmo cursor em duas posições e pular página.
      if (action.fromPage !== state.page) return state;
      const cursors = [...state.cursors];
      cursors[state.page] = action.cursor;
      return { page: state.page + 1, cursors };
    }
    case 'prev':
      return { ...state, page: Math.max(1, state.page - 1) };
  }
}

function isTicketPriority(value: unknown): value is TicketPriority {
  return value === 'Low' || value === 'Medium' || value === 'High' || value === 'Critical';
}

function readFilterField(source: Record<string, unknown>, camelCase: string, pascalCase: string) {
  return source[camelCase] ?? source[pascalCase];
}

function readStringField(source: Record<string, unknown>, camelCase: string, pascalCase: string): string | undefined {
  const value = readFilterField(source, camelCase, pascalCase);
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function readBooleanField(source: Record<string, unknown>, camelCase: string, pascalCase: string): boolean | undefined {
  const value = readFilterField(source, camelCase, pascalCase);
  return typeof value === 'boolean' ? value : undefined;
}

function parseSavedViewFilter(raw: string): TicketSavedViewFilter {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const priority = readFilterField(parsed, 'priority', 'Priority');

    // Lê todos os campos de TicketsQuery (não só 5) para não descartar filtros
    // salvos por outras telas (site, agente, departamento, perfil, SLA etc.).
    return {
      clientId: readStringField(parsed, 'clientId', 'ClientId'),
      siteId: readStringField(parsed, 'siteId', 'SiteId'),
      workflowStateId: readStringField(parsed, 'workflowStateId', 'WorkflowStateId'),
      agentId: readStringField(parsed, 'agentId', 'AgentId'),
      departmentId: readStringField(parsed, 'departmentId', 'DepartmentId'),
      workflowProfileId: readStringField(parsed, 'workflowProfileId', 'WorkflowProfileId'),
      assignedToUserId: readStringField(parsed, 'assignedToUserId', 'AssignedToUserId'),
      priority: isTicketPriority(priority) ? priority : undefined,
      slaBreached: readBooleanField(parsed, 'slaBreached', 'SlaBreached'),
      isClosed: readBooleanField(parsed, 'isClosed', 'IsClosed'),
      text: readStringField(parsed, 'text', 'Text'),
      templateId: readStringField(parsed, 'templateId', 'TemplateId'),
      answerKey: readStringField(parsed, 'answerKey', 'AnswerKey'),
      answerValue: readStringField(parsed, 'answerValue', 'AnswerValue'),
      answerMatch:
        Number(parsed.answerMatch ?? parsed.AnswerMatch ?? 0) === TicketAnswerMatch.Contains
          ? TicketAnswerMatch.Contains
          : TicketAnswerMatch.Exact,
    };
  } catch {
    return {};
  }
}

function formatSavedViewSummary(
  view: TicketSavedView,
  clientsById: Map<string, string>,
  statesById: Map<string, string>,
) {
  const filter = parseSavedViewFilter(view.filterJson);
  const parts: string[] = [];

  if (filter.clientId) {
    parts.push(clientsById.get(filter.clientId) ?? 'Cliente filtrado');
  }

  if (filter.workflowStateId) {
    parts.push(statesById.get(filter.workflowStateId) ?? 'Estado filtrado');
  }

  if (filter.priority) {
    parts.push(`Prioridade ${getTicketPriorityMeta(filter.priority).label}`);
  }

  if (typeof filter.isClosed === 'boolean') {
    parts.push(filter.isClosed ? 'Encerrados' : 'Abertos');
  }

  if (filter.text) {
    parts.push(`Busca: ${filter.text}`);
  }

  if (filter.templateId) {
    parts.push('Template selecionado');
  }

  if (filter.answerKey) {
    parts.push(
      filter.answerValue
        ? `Resposta ${filter.answerKey} ${filter.answerMatch === TicketAnswerMatch.Contains ? 'contém' : '='} ${filter.answerValue}`
        : `Com resposta em ${filter.answerKey}`,
    );
  }

  return parts.length > 0 ? parts.join(' · ') : 'Sem filtros adicionais';
}

function suggestSavedViewName(
  clientName?: string,
  stateName?: string,
  priority?: TicketPriority | '',
) {
  const parts = [clientName, stateName, priority ? getTicketPriorityMeta(priority).label : undefined].filter(Boolean);

  if (parts.length === 0) {
    return 'Minha visão';
  }

  return parts.join(' · ');
}

function formatTicketPreviewDescription(value: string | null | undefined, maxLength = 180) {
  const normalized = (value ?? '').trim();
  if (!normalized) return 'Sem descrição.';
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, maxLength).trimEnd()}...`;
}

function resolveUserDisplayName(usersById: Map<string, UserDto>, userId: string | null | undefined) {
  if (!userId) return 'Não atribuído';
  const user = usersById.get(userId);
  if (!user) return userId;
  return user.fullName || user.login || user.email || user.id;
}

function formatRelativeTime(value: string | null | undefined) {
  if (!value) return 'agora';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'agora';
  const diffMinutes = Math.floor((Date.now() - date.getTime()) / 60000);
  if (diffMinutes < 1) return 'agora';
  if (diffMinutes < 60) return `há ${diffMinutes} min`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `há ${diffHours} h`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `há ${diffDays} d`;
  return formatDate(date);
}

function TicketHoverInfo({
  icon,
  label,
  value,
  stateColor,
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  /**
   * Cor de um estado de workflow. Recebe o tom com contraste garantido em cada
   * tema (classe `.state-dot`), em vez da cor crua — que podia sumir sobre a
   * superfície clara.
   */
  stateColor?: string | null;
}) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-border bg-surface-light px-3 py-2">
      <span className="mt-0.5 shrink-0 text-muted">{icon}</span>
      <div className="min-w-0">
        <p className="text-[10px] uppercase tracking-wide text-muted">{label}</p>
        <p className="mt-0.5 flex items-center gap-1.5 text-sm text-foreground">
          {stateColor && (
            <span
              className="state-dot h-2 w-2 shrink-0 rounded-full"
              style={stateColorVars(stateColor)}
              aria-hidden="true"
            />
          )}
          <span className="truncate">{value}</span>
        </p>
      </div>
    </div>
  );
}

function KpiTile({
  label,
  value,
  tone = 'slate',
  description,
  onClick,
  active,
}: {
  label: string;
  value: string;
  tone?: 'slate' | 'success' | 'warning' | 'danger' | 'primary';
  description: string;
  onClick?: () => void;
  active?: boolean;
}) {
  const toneClass =
    tone === 'success'
      ? 'text-green-700 dark:text-green-300'
      : tone === 'warning'
        ? 'text-amber-700 dark:text-amber-300'
        : tone === 'danger'
          ? 'text-rose-700 dark:text-rose-300'
          : tone === 'primary'
            ? 'text-sky-700 dark:text-sky-300'
            : 'text-foreground';

  const card = (
    <Card className={`${onClick ? 'cursor-pointer transition-all hover:border-border-strong' : ''} ${active ? 'ring-2 ring-primary/50' : ''}`}>
      <div className="space-y-1 text-left">
        <p className="text-xs uppercase tracking-wide text-muted">{label}</p>
        <p className={`text-2xl font-semibold tabular-nums ${toneClass}`}>{value}</p>
      </div>
    </Card>
  );

  return (
    <Tooltip
      className="block w-full"
      content={description}
      delay={300}
      position="bottom"
      variant="hover-card"
    >
      {onClick ? (
        <button type="button" onClick={onClick} aria-pressed={active} className="block w-full text-left">
          {card}
        </button>
      ) : (
        card
      )}
    </Tooltip>
  );
}

export default function TicketList() {
  const DEFAULT_PAGE_SIZE = 50;
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { session } = useAuth();
  const pageRef = useRef<HTMLDivElement | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [worklogReportOpen, setWorklogReportOpen] = useState(false);
  const [myApprovalsOpen, setMyApprovalsOpen] = useState(false);
  const myPendingApprovals = useMyPendingApprovals();
  const [savedViewModalOpen, setSavedViewModalOpen] = useState(false);
  const [editingSavedView, setEditingSavedView] = useState<TicketSavedView | null>(null);
  const [activeSavedViewId, setActiveSavedViewId] = useState<string | null>(null);
  const [filterClient, setFilterClient] = useState(() => searchParams.get('client') ?? '');
  const [filterState, setFilterState] = useState(() => searchParams.get('state') ?? '');
  const [filterPriority, setFilterPriority] = useState<TicketPriority | ''>(() => {
    const raw = searchParams.get('priority');
    return isTicketPriority(raw) ? raw : '';
  });
  const isBelowSm = useIsBelowSm();
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [filterStatus, setFilterStatus] = useState<'' | 'true' | 'false'>(() => {
    const raw = searchParams.get('status');
    if (raw === 'all') return '';
    if (raw === 'true' || raw === 'false') return raw;
    return DEFAULT_STATUS_FILTER;
  });
  const [filterText, setFilterText] = useState(() => searchParams.get('q') ?? '');
  const [filterTemplate, setFilterTemplate] = useState('');
  // Responsável (id de usuário). Dois atalhos o escrevem, além do seletor:
  // "Atribuídos a mim" (currentUserId) e a aplicação de uma visão salva.
  const [filterAssignedToUserId, setFilterAssignedToUserId] = useState(() => searchParams.get('assigned') ?? '');
  // Fila "Meu time": liga o filtro pelos departamentos em que o usuário é
  // membro ativo do time (backend: GET /tickets/my-departments).
  const [filterMyDepartments, setFilterMyDepartments] = useState(() => searchParams.get('myTeam') === '1');
  const [filterDepartment, setFilterDepartment] = useState(() => searchParams.get('department') ?? '');
  const [filterUnassigned, setFilterUnassigned] = useState(() => searchParams.get('unassigned') === '1');
  const [filterSlaBreached, setFilterSlaBreached] = useState(() => searchParams.get('slaBreached') === '1');
  const [viewMode, setViewMode] = useState<'table' | 'kanban'>(() =>
    searchParams.get('view') === 'kanban' ? 'kanban' : 'table',
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkAssignUserId, setBulkAssignUserId] = useState('');
  const [bulkPriority, setBulkPriority] = useState<TicketPriority | ''>('');
  const [bulkStateId, setBulkStateId] = useState('');
  const searchInputRef = useRef<HTMLDivElement | null>(null);
  const [filterAnswerKey, setFilterAnswerKey] = useState('');
  const [filterAnswerValue, setFilterAnswerValue] = useState('');
  const [filterAnswerMatch, setFilterAnswerMatch] = useState<TicketAnswerMatch>(TicketAnswerMatch.Exact);
  // KPI agrega no servidor: usar valor adiado evita 1 request por tecla.
  const deferredFilterText = useDeferredValue(filterText);
  // As sugestões de resposta do questionário reaproveitam o termo do "Buscar".
  const debouncedFilterText = useDebouncedValue(filterText, 350);
  const [advancedFiltersExpanded, setAdvancedFiltersExpanded] = useState(false);
  const [savedViewsExpanded, setSavedViewsExpanded] = useState(false);
  const [hoverPreviewTicketId, setHoverPreviewTicketId] = useState<string | null>(null);
  const [ticketContextMenu, setTicketContextMenu] = useState<TicketContextMenuState | null>(null);
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignTargetTicket, setAssignTargetTicket] = useState<Ticket | null>(null);
  const [assignTargetUserId, setAssignTargetUserId] = useState('');
  const [assignTargetDepartmentId, setAssignTargetDepartmentId] = useState('');
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [{ page, cursors: pageCursors }, dispatchPagination] = useReducer(paginationReducer, {
    page: 1,
    cursors: [undefined],
  });
  const [savedViewForm, setSavedViewForm] = useState<SavedViewFormState>({
    name: 'Minha visão',
    isShared: false,
  });
  const [deletingSavedViewId, setDeletingSavedViewId] = useState<string | null>(null);
  const [deleteSavedViewTarget, setDeleteSavedViewTarget] = useState<TicketSavedView | null>(null);

  const currentUserId = useMemo(
    () => getUserIdFromJwt(session.accessToken),
    [session.accessToken],
  );

  // Departamentos em que o usuário é membro ativo do time. Alimenta a fila
  // "Meu time": antes o hook existia e não tinha nenhum consumidor, então a UI
  // não tinha como saber os vínculos do usuário logado (o backend já filtrava
  // por departamento, mas o console não conseguia nem listar os seus).
  const myDepartmentsQuery = useMyDepartments();
  const myDepartmentIds = useMemo(
    () => myDepartmentsQuery.data?.departmentIds ?? [],
    [myDepartmentsQuery.data],
  );
  // A fila "Meu time" é uma UNIÃO de departamentos (o backend aceita um único
  // departmentId por consulta). Com 1 departamento envia direto — mantém o
  // filtro no servidor e a paginação por cursor correta; com vários, o filtro
  // preciso é aplicado no cliente sobre a página carregada.
  const myDepartmentsFilterId =
    filterDepartment ||
    (filterMyDepartments && myDepartmentIds.length === 1 ? myDepartmentIds[0] : undefined);

  const cursor = pageCursors[page - 1];
  const tickets = useTickets({
    clientId: filterClient || undefined,
    workflowStateId: filterState || undefined,
    departmentId: myDepartmentsFilterId,
    assignedToUserId: filterAssignedToUserId || undefined,
    priority: filterPriority || undefined,
    slaBreached: filterSlaBreached ? true : undefined,
    isClosed: filterStatus === '' ? undefined : filterStatus === 'true',
    // Debounced: evita um request de listagem a cada tecla (o input continua
    // com o valor imediato; o KPI e as sugestões já usam valores adiados).
    text: debouncedFilterText.trim() || undefined,
    templateId: filterTemplate || undefined,
    answerKey: filterAnswerKey || undefined,
    answerValue: filterAnswerValue.trim() || undefined,
    answerMatch: filterAnswerMatch,
    cursor,
    limit: pageSize,
  });
  const hoverPreviewTicketQuery = useTicket(hoverPreviewTicketId ?? '');
  const hoverPreviewWatchersQuery = useTicketWatchers(hoverPreviewTicketId ?? '');
  // KPI usa os mesmos filtros da lista (o backend é alinhado em paralelo).
  const kpiQuery = useTicketKpi({
    clientId: filterClient || undefined,
    workflowStateId: filterState || undefined,
    departmentId: myDepartmentsFilterId,
    assignedToUserId: filterAssignedToUserId || undefined,
    priority: filterPriority || undefined,
    slaBreached: filterSlaBreached ? true : undefined,
    isClosed: filterStatus === '' ? undefined : filterStatus === 'true',
    text: deferredFilterText.trim() || undefined,
    templateId: filterTemplate || undefined,
    answerKey: filterAnswerKey || undefined,
    answerValue: filterAnswerValue.trim() || undefined,
    answerMatch: filterAnswerMatch,
  });
  const savedViewsQuery = useTicketSavedViews(currentUserId ?? undefined);
  const createSavedView = useCreateTicketSavedView();
  const updateSavedView = useUpdateTicketSavedView();
  const deleteSavedView = useDeleteTicketSavedView();
  const addTicketWatcher = useAddTicketWatcher();
  const updateTicket = useUpdateTicket();
  const updateTicketWorkflow = useUpdateTicketWorkflow();
  const states = useWorkflowStates();
  const clients = useClients();
  const departmentsListQuery = useDepartments({ includeGlobal: true });
  const iamUsersQuery = useIamUsers();
  // Templates (mini questionário) para o filtro por resposta — escopo do
  // cliente filtrado (global + do cliente).
  const filterTemplatesQuery = useTicketTemplates({
    clientId: filterClient || undefined,
    includeGlobal: true,
  });

  const stateMap = useMemo(
    () => new Map((states.data ?? []).map((state) => [state.id, state])),
    [states.data],
  );
  const clientMap = useMemo(
    () => new Map((clients.data ?? []).map((client) => [client.id, client])),
    [clients.data],
  );
  const clientNameMap = useMemo(
    () => new Map((clients.data ?? []).map((client) => [client.id, client.name])),
    [clients.data],
  );
  const stateNameMap = useMemo(
    () => new Map((states.data ?? []).map((state) => [state.id, state.name])),
    [states.data],
  );

  // Fila "Meu time" com MAIS DE UM departamento: o backend aceita um único
  // departmentId por consulta, então a união é aplicada sobre a página já
  // carregada. Com um único vínculo o filtro vai ao servidor (acima) e este
  // passo é um no-op.
  const departmentMap = useMemo(
    () => new Map(((departmentsListQuery.data ?? []) as Department[]).map((d) => [d.id, d])),
    [departmentsListQuery.data],
  );
  const departmentFilterOptions = useMemo(
    () => [
      { value: '', label: 'Todos os departamentos' },
      ...((departmentsListQuery.data ?? []) as Department[])
        .filter((d) => d.isActive !== false)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((d) => ({ value: d.id, label: d.name })),
    ],
    [departmentsListQuery.data],
  );
  const myDepartmentsIdSet = useMemo(() => new Set(myDepartmentIds), [myDepartmentIds]);
  const visibleTickets = useMemo(() => {
    let items = tickets.data?.items ?? [];
    if (filterMyDepartments && myDepartmentsIdSet.size > 1) {
      items = items.filter((ticket) => !!ticket.departmentId && myDepartmentsIdSet.has(ticket.departmentId));
    }
    if (filterUnassigned) {
      items = items.filter((ticket) => !ticket.assignedToUserId);
    }
    return items;
  }, [tickets.data, filterMyDepartments, myDepartmentsIdSet, filterUnassigned]);
  const hoverPreviewTicket = useMemo(() => {
    if (!hoverPreviewTicketId) return null;
    if (hoverPreviewTicketQuery.data) return hoverPreviewTicketQuery.data;
    return visibleTickets.find((ticket) => ticket.id === hoverPreviewTicketId) ?? null;
  }, [hoverPreviewTicketId, hoverPreviewTicketQuery.data, visibleTickets]);
  const hoverPreviewAgentQuery = useAgent(hoverPreviewTicket?.agentId ?? '');
  const savedViews = useMemo(
    () =>
      [...(savedViewsQuery.data ?? [])].sort(
        (left, right) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime(),
      ),
    [savedViewsQuery.data],
  );
  const iamUsersById = useMemo(
    () => new Map<string, UserDto>((iamUsersQuery.data ?? []).map((user) => [user.id, user])),
    [iamUsersQuery.data],
  );
  const kpi = kpiQuery.data;

  // Reset síncrono da paginação: deve ser chamado no MESMO handler que altera o
  // filtro, para o próximo fetch já usar cursor undefined.
  const resetPagination = useCallback(() => {
    dispatchPagination({ type: 'reset' });
  }, []);

  const applyFilterChange = useCallback(
    (update: () => void) => {
      update();
      resetPagination();
      setActiveSavedViewId(null);
    },
    [resetPagination],
  );

  useEffect(() => {
    if (activeSavedViewId) {
      setSavedViewsExpanded(true);
    }
  }, [activeSavedViewId]);

  useEffect(() => {
    if (filterClient) {
      setAdvancedFiltersExpanded(true);
    }
  }, [filterClient]);

  useEffect(() => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (filterClient) next.set('client', filterClient); else next.delete('client');
        if (filterState) next.set('state', filterState); else next.delete('state');
        if (filterPriority) next.set('priority', filterPriority); else next.delete('priority');
        if (filterStatus === '') next.set('status', 'all');
        else if (filterStatus === 'true') next.set('status', 'true');
        else next.delete('status');
        if (filterText.trim()) next.set('q', filterText.trim()); else next.delete('q');
        if (filterAssignedToUserId) next.set('assigned', filterAssignedToUserId); else next.delete('assigned');
        if (filterMyDepartments) next.set('myTeam', '1'); else next.delete('myTeam');
        if (filterDepartment) next.set('department', filterDepartment); else next.delete('department');
        if (filterUnassigned) next.set('unassigned', '1'); else next.delete('unassigned');
        if (filterSlaBreached) next.set('slaBreached', '1'); else next.delete('slaBreached');
        if (viewMode === 'kanban') next.set('view', 'kanban'); else next.delete('view');
        return next.toString() === prev.toString() ? prev : next;
      },
      { replace: true },
    );
  }, [
    filterClient,
    filterState,
    filterPriority,
    filterStatus,
    filterText,
    filterAssignedToUserId,
    filterMyDepartments,
    filterDepartment,
    filterUnassigned,
    filterSlaBreached,
    viewMode,
    setSearchParams,
  ]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isEditable || modalOpen || assignModalOpen || savedViewModalOpen) return;
      if (event.key === '/' && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        searchInputRef.current?.querySelector('input')?.focus();
      } else if (event.key === 'c' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        setModalOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, assignModalOpen, savedViewModalOpen]);

  useEffect(() => {
    if (!hoverPreviewTicketId) return;
    const existsInCurrentPage = visibleTickets.some((ticket) => ticket.id === hoverPreviewTicketId);
    if (!existsInCurrentPage) {
      setHoverPreviewTicketId(null);
    }
  }, [hoverPreviewTicketId, visibleTickets]);

  useEffect(() => {
    if (!ticketContextMenu) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (contextMenuRef.current && event.target instanceof Node && !contextMenuRef.current.contains(event.target)) {
        setTicketContextMenu(null);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setTicketContextMenu(null);
      }
    };

    const handleViewportChange = () => {
      setTicketContextMenu(null);
    };

    window.addEventListener('mousedown', handleClickOutside, true);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    window.addEventListener('keydown', handleEscape);

    return () => {
      window.removeEventListener('mousedown', handleClickOutside, true);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [ticketContextMenu]);

  const hasNextPage = tickets.data?.hasMore ?? false;
  const hasPrevPage = page > 1;

  const goToNextPage = () => {
    const nextCursor = tickets.data?.nextCursor;
    if (!nextCursor) return;
    dispatchPagination({ type: 'next', cursor: nextCursor, fromPage: page });
  };

  const goToPrevPage = () => {
    dispatchPagination({ type: 'prev' });
  };

  const advancedFiltersActiveCount =
    Number(Boolean(filterClient)) +
    Number(Boolean(filterTemplate)) +
    // Filtro de resposta conta uma vez, com ou sem pergunta escolhida.
    Number(Boolean(filterAnswerKey || filterAnswerValue.trim()));
  // Resumo real dos avançados ativos (Estado não entra: está na linha principal).
  const advancedFilterSummary = [
    filterClient ? 'Cliente' : '',
    filterTemplate ? 'Template' : '',
    filterAnswerKey || filterAnswerValue.trim() ? 'Resposta do questionário' : '',
    filterAssignedToUserId ? 'Responsável' : '',
    filterMyDepartments ? 'Meu time' : '',
  ]
    .filter(Boolean)
    .join(', ');
  const hasActiveFilters =
    Boolean(filterClient) ||
    Boolean(filterState) ||
    Boolean(filterPriority) ||
    Boolean(filterText) ||
    Boolean(filterTemplate) ||
    Boolean(filterAssignedToUserId) ||
    filterMyDepartments ||
    filterSlaBreached ||
    Boolean(filterAnswerKey) ||
    filterStatus !== DEFAULT_STATUS_FILTER;

  const filterTemplateOptions = [
    { value: '', label: 'Todos os templates' },
    ...(filterTemplatesQuery.data ?? []).map((template) => ({ value: template.id, label: template.name })),
  ];
  const filterQuestions = useMemo(() => {
    if (!filterTemplate) return [];
    const template = (filterTemplatesQuery.data ?? []).find((item) => item.id === filterTemplate);
    return parseTemplateQuestions(template?.questionsJson);
  }, [filterTemplate, filterTemplatesQuery.data]);
  const selectedFilterQuestion = filterQuestions.find((question) => question.key === filterAnswerKey);

  const clientOpts = [
    { value: '', label: 'Todos os clientes' },
    ...(clients.data ?? []).map((client) => ({ value: client.id, label: client.name })),
  ];
  const stateOpts = [
    { value: '', label: 'Todos os estados' },
    ...(states.data ?? []).map((state) => ({ value: state.id, label: state.name })),
  ];
  const assignUserOptions = [
    {
      value: '',
      label: iamUsersQuery.isLoading ? 'Carregando usuários...' : 'Manter responsável atual',
    },
    ...(iamUsersQuery.data ?? []).map((user) => ({
      value: user.id,
      label: user.fullName || user.login || user.email || user.id,
    })),
  ];
  // Filtro por responsável: "Todos" + os usuários do escopo. Reaproveita a
  // mesma origem do seletor de transferência (iamUsers) para não divergir.
  const assignedToOptions = [
    { value: '', label: 'Todos os responsáveis' },
    ...(iamUsersQuery.data ?? []).map((user) => ({
      value: user.id,
      label: user.fullName || user.login || user.email || user.id,
    })),
  ];

  // Departamentos do cliente do chamado-alvo (do cliente + globais). O hook é
  // chamado sempre para não alterar a ordem de hooks do componente.
  const assignDepartmentsQuery = useDepartments({
    clientId: assignTargetTicket?.clientId,
    includeGlobal: true,
    // Só consulta quando há chamado-alvo (evita request no load da lista).
    enabled: !!assignTargetTicket,
  });
  const assignDepartmentOptions = [
    { value: '', label: 'Sem departamento' },
    ...((assignDepartmentsQuery.data ?? []) as Department[])
      .filter((department) => department.isActive !== false)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((department) => ({ value: department.id, label: department.name })),
  ];
  const assignDepartmentName = ((assignDepartmentsQuery.data ?? []) as Department[]).find(
    (department) => department.id === assignTargetTicket?.departmentId,
  )?.name;

  const toggleSelect = (ticketId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(ticketId)) next.delete(ticketId);
      else next.add(ticketId);
      return next;
    });
  };
  const allVisibleSelected =
    visibleTickets.length > 0 && visibleTickets.every((t) => selectedIds.has(t.id));
  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visibleTickets.map((t) => t.id)));
    }
  };
  const runBulkAction = async (
    label: string,
    fn: (ticket: Ticket) => Promise<unknown>,
  ) => {
    const targets = visibleTickets.filter((t) => selectedIds.has(t.id));
    if (targets.length === 0) return;
    setBulkBusy(true);
    try {
      const results = await Promise.allSettled(targets.map(fn));
      const ok = results.filter((r) => r.status === 'fulfilled').length;
      const fail = results.length - ok;
      if (ok > 0) toast.success(`${label}: ${ok} chamado(s) atualizado(s).`);
      if (fail > 0) toast.error(`${fail} chamado(s) falharam ao ${label.toLowerCase()}.`);
      setSelectedIds(new Set());
    } finally {
      setBulkBusy(false);
    }
  };

  const columns: Column<Ticket>[] = [
    {
      key: 'select',
      header: 'Sel.',
      className: 'w-9',
      sortable: false,
      render: (ticket) => (
        <div onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            aria-label={`Selecionar chamado ${ticket.title}`}
            checked={selectedIds.has(ticket.id)}
            onChange={() => toggleSelect(ticket.id)}
            className="rounded border-border bg-surface-light"
          />
        </div>
      ),
    },
    {
      key: 'id',
      header: '#ID',
      className: 'w-24',
      render: (ticket) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void navigator.clipboard?.writeText(ticket.id);
            toast.success('ID copiado');
          }}
          title={`Copiar ID completo: ${ticket.id}`}
          className="font-mono text-xs text-muted hover:text-foreground"
        >
          #{ticket.id.slice(0, 8)}
        </button>
      ),
    },
    {
      key: 'title',
      header: 'Título',
      render: (ticket) => (
        <div className="flex items-center gap-3">
          <Icon name="confirmation_number" className="h-4 w-4 shrink-0 text-primary" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate font-medium text-foreground">{ticket.title}</p>
              {(ticket.requesterClientUserId || ticket.requesterAuthMethod || (ticket.agentId && !ticket.requesterUserId)) && (
                <RequesterIdentityBadge
                  requesterClientUserId={ticket.requesterClientUserId}
                  requesterUserId={ticket.requesterUserId}
                  requesterAuthMethod={ticket.requesterAuthMethod}
                  agentId={ticket.agentId}
                />
              )}
            </div>
            <p className="truncate text-xs text-muted">{ticket.category ?? 'Sem categoria'}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'priority',
      header: 'Prioridade',
      render: (ticket) => {
        const priority = getTicketPriorityMeta(ticket.priority);
        return <Badge color={priority.color}>{priority.label}</Badge>;
      },
    },
    {
      key: 'state',
      header: 'Estado',
      render: (ticket) => {
        const state = ticket.workflowStateId ? stateMap.get(ticket.workflowStateId) : null;
        return state ? (
          <TicketStateBadge name={state.name} color={state.color} />
        ) : (
          <span className="text-muted">-</span>
        );
      },
    },
    {
      key: 'client',
      header: 'Cliente',
      sortValue: (ticket) => clientMap.get(ticket.clientId)?.name ?? '',
      render: (ticket) => (
        <span className="text-sm text-muted-foreground">
          {clientMap.get(ticket.clientId)?.name ?? '-'}
        </span>
      ),
    },
    {
      key: 'department',
      header: 'Departamento',
      sortValue: (ticket) => (ticket.departmentId ? departmentMap.get(ticket.departmentId)?.name ?? '' : ''),
      render: (ticket) => (
        <span className="text-xs text-muted-foreground">
          {ticket.departmentId ? departmentMap.get(ticket.departmentId)?.name ?? '-' : '—'}
        </span>
      ),
    },
    {
      key: 'assignee',
      header: 'Responsável',
      sortValue: (ticket) => (ticket.assignedToUserId ? resolveUserDisplayName(iamUsersById, ticket.assignedToUserId) : ''),
      render: (ticket) => (
        <span className="text-xs text-muted-foreground">
          {ticket.assignedToUserId ? resolveUserDisplayName(iamUsersById, ticket.assignedToUserId) : 'Não atribuído'}
        </span>
      ),
    },
    {
      key: 'closedAt',
      header: 'Status',
      render: (ticket) =>
        ticket.closedAt ? <Badge color="slate">Encerrado</Badge> : <Badge color="success">Aberto</Badge>,
    },
    {
      // M1: chamados em estado com "desconsiderar SLA" ficam visíveis já na lista.
      key: 'sla',
      header: 'SLA',
      // Violado (0) < Pausado (1) < Encerrado (2) < sem informação (3).
      sortValue: (ticket) => (ticket.slaBreached ? 0 : ticket.onHold ? 1 : ticket.closedAt ? 2 : 3),
      render: (ticket) => {
        if (ticket.closedAt) return <span className="text-muted">—</span>;
        if (ticket.onHold) return <Badge color="accent">Pausado</Badge>;
        if (ticket.slaBreached) return <Badge color="danger">Violado</Badge>;
        return <span className="text-muted">—</span>;
      },
    },
    {
      key: 'createdAt',
      header: 'Criado em',
      render: (ticket) => (
        <span className="text-xs text-muted">
          {formatDate(ticket.createdAt)}
        </span>
      ),
    },
    {
      key: 'updatedAt',
      header: 'Atualizado',
      render: (ticket) => (
        <span className="text-xs text-muted">
          {formatDate(ticket.updatedAt || ticket.createdAt)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      className: 'w-12 text-right',
      sortable: false,
      render: (ticket) => (
        <Button
          size="sm"
          variant="ghost"
          className="px-2"
          aria-label={`Ações para ${ticket.title}`}
          title="Mais ações"
          onClick={(event) => {
            event.stopPropagation();
            const rect = event.currentTarget.getBoundingClientRect();
            openTicketContextMenuAt(rect.right, rect.bottom + 4, ticket);
          }}
        >
          <Icon name="more_vert" className="h-4 w-4" />
        </Button>
      ),
    },
  ];

  const renderTicketHoverCard = (ticket: Ticket) => {
    const isPreviewTarget = hoverPreviewTicketId === ticket.id;
    const previewTicket = isPreviewTarget && hoverPreviewTicket ? hoverPreviewTicket : ticket;
    const assigneeLabel = resolveUserDisplayName(iamUsersById, previewTicket.assignedToUserId);
    const requesterLabel = previewTicket.requesterClientUserName
      ? previewTicket.requesterClientUserName
      : previewTicket.requesterUserId
        ? resolveUserDisplayName(iamUsersById, previewTicket.requesterUserId)
        : 'Não informado';
    const watcherItems = isPreviewTarget ? (hoverPreviewWatchersQuery.data ?? []) : [];
    const watcherNames = watcherItems.map((watcher) => resolveUserDisplayName(iamUsersById, watcher.userId));
    const watcherSummary = !isPreviewTarget || hoverPreviewWatchersQuery.isLoading
      ? 'Carregando watchers...'
      : hoverPreviewWatchersQuery.isError
        ? 'Erro ao carregar watchers.'
        : watcherNames.length === 0
          ? 'Nenhum watcher.'
          : `${watcherNames.slice(0, 3).join(', ')}${watcherNames.length > 3 ? ` +${watcherNames.length - 3}` : ''}`;
    const linkedMachineLabel = !previewTicket.agentId
      ? 'Sem máquina vinculada'
      : isPreviewTarget
        ? hoverPreviewAgentQuery.isLoading
          ? 'Carregando máquina...'
          : hoverPreviewAgentQuery.data?.displayName || hoverPreviewAgentQuery.data?.hostname || previewTicket.agentId
        : previewTicket.agentId;
    const state = previewTicket.workflowStateId ? stateMap.get(previewTicket.workflowStateId) : null;
    const stateLabel = state?.name ?? 'Sem estado';
    const clientLabel = clientMap.get(previewTicket.clientId)?.name ?? '-';
    const priorityMeta = getTicketPriorityMeta(previewTicket.priority);
    const isClosed = Boolean(previewTicket.closedAt);
    const detailsAreLoading = isPreviewTarget && (hoverPreviewTicketQuery.isLoading || iamUsersQuery.isLoading);

    return (
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">{previewTicket.title}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <Badge color={priorityMeta.color}>{priorityMeta.label}</Badge>
              <Badge color={isClosed ? 'slate' : 'success'}>{isClosed ? 'Encerrado' : 'Aberto'}</Badge>
              {previewTicket.category && (
                <Badge color="slate">
                  <Icon name="sell" className="mr-1 inline h-3 w-3" />
                  {previewTicket.category}
                </Badge>
              )}
            </div>
          </div>
          <span className="shrink-0 font-mono text-[11px] text-muted">#{previewTicket.id.slice(0, 8)}</span>
        </div>

        <p className="rounded-lg border border-border bg-surface-light/60 px-3 py-2 text-xs leading-relaxed text-muted">
          {formatTicketPreviewDescription(previewTicket.description, 220)}
        </p>

        <div className="grid gap-2 sm:grid-cols-2">
          <TicketHoverInfo
            icon={<Icon name="apartment" className="h-3.5 w-3.5" />}
            label="Cliente"
            value={clientLabel}
          />
          <TicketHoverInfo
            icon={<Icon name="radio_button_checked" className="h-3.5 w-3.5" />}
            label="Estado"
            value={stateLabel}
            stateColor={state?.color}
          />
          <TicketHoverInfo
            icon={<Icon name="person" className="h-3.5 w-3.5" />}
            label="Responsável"
            value={assigneeLabel}
          />
          <TicketHoverInfo
            icon={<Icon name="account_circle" className="h-3.5 w-3.5" />}
            label="Solicitante"
            value={
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <span className="truncate">{requesterLabel}</span>
                {(previewTicket.requesterClientUserId || previewTicket.requesterAuthMethod || (previewTicket.agentId && !previewTicket.requesterUserId)) && (
                  <RequesterIdentityBadge
                    requesterClientUserId={previewTicket.requesterClientUserId}
                    requesterUserId={previewTicket.requesterUserId}
                    requesterAuthMethod={previewTicket.requesterAuthMethod}
                    agentId={previewTicket.agentId}
                  />
                )}
              </span>
            }
          />
          <TicketHoverInfo
            icon={<Icon name="desktop_windows" className="h-3.5 w-3.5" />}
            label="Máquina vinculada"
            value={linkedMachineLabel}
          />
          <TicketHoverInfo
            icon={<Icon name="group" className="h-3.5 w-3.5" />}
            label="Watchers"
            value={watcherSummary}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border pt-2 text-[11px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <Icon name="calendar_month" className="h-3.5 w-3.5" />
            Criado em {formatDateTime(previewTicket.createdAt)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Icon name="schedule" className="h-3.5 w-3.5" />
            Atualizado {formatRelativeTime(previewTicket.updatedAt)}
          </span>
        </div>

        {detailsAreLoading && <p className="text-[11px] text-muted">Carregando detalhes do chamado...</p>}
      </div>
    );
  };

  // Capacidades do chamado-alvo do menu de contexto. O hook aceita undefined e
  // fica desabilitado até haver alvo; enquanto não resolve, o padrão é NEGAR
  // (useTicketCapabilities devolve tudo false), então o menu já nasce fechado.
  const { capabilities: targetTicketCapabilities } = useTicketCapabilities(
    ticketContextMenu?.ticket.id,
  );

  const closeAssignModal = () => {
    setAssignModalOpen(false);
    setAssignTargetTicket(null);
    setAssignTargetUserId('');
    setAssignTargetDepartmentId('');
  };

  const assignTicketToUser = async (ticket: Ticket, assignedToUserId: string | null, successMessage: string) => {
    await updateTicket.mutateAsync({
      id: ticket.id,
      data: {
        title: ticket.title,
        description: ticket.description,
        priority: ticket.priority,
        assignedToUserId,
        category: ticket.category,
      },
    });

    toast.success(successMessage);
  };

  const openTicketContextMenuAt = (clientX: number, clientY: number, ticket: Ticket) => {
    if (!pageRef.current) return;

    const rect = pageRef.current.getBoundingClientRect();
    const menuWidth = 288;
    // Base do menu + a linha extra de explicação do gate de atribuição.
    const menuHeight = 164 + 40;
    const rawX = clientX - rect.left;
    const rawY = clientY - rect.top;

    const x = Math.max(8, Math.min(rawX, rect.width - menuWidth - 8));
    const y = Math.max(8, Math.min(rawY, rect.height - menuHeight - 8));

    setTicketContextMenu({ ticket, x, y });
  };

  const openTicketContextMenu = (event: React.MouseEvent<HTMLTableRowElement>, ticket: Ticket) => {
    event.preventDefault();
    event.stopPropagation();
    openTicketContextMenuAt(event.clientX, event.clientY, ticket);
  };

  const handleContextMenuFollow = async () => {
    if (!ticketContextMenu) return;

    if (!currentUserId) {
      toast.error('Não foi possível identificar o usuário autenticado.');
      return;
    }

    try {
      await addTicketWatcher.mutateAsync({
        ticketId: ticketContextMenu.ticket.id,
        data: { userId: currentUserId },
      });
      toast.success('Você agora acompanha este chamado.');
      setTicketContextMenu(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Não foi possível acompanhar o chamado.';
      const normalized = message.toLowerCase();

      if (normalized.includes('already') || normalized.includes('exists') || normalized.includes('já')) {
        toast('Você já acompanha este chamado.');
      } else {
        toast.error(message);
      }
    }
  };

  const handleContextMenuTakeOwnership = async () => {
    if (!ticketContextMenu) return;

    // Fail-closed: as capacidades vêm do backend (GET /tickets/{id}/capabilities)
    // e enquanto não chegam ficam todas falsas. Sem ISTO o menu oferecia
    // "Assumir"/"Transferir" para quem o backend recusa (403) — o gating era só
    // isPending/currentUserId, que não diz nada sobre o time do departamento.
    if (!targetTicketCapabilities.canAssign) {
      toast.error(
        targetTicketCapabilities.reason ??
          'Você não tem permissão para atribuir este chamado.',
      );
      setTicketContextMenu(null);
      return;
    }

    if (!currentUserId) {
      toast.error('Não foi possível identificar o usuário autenticado.');
      return;
    }

    if (ticketContextMenu.ticket.assignedToUserId === currentUserId) {
      toast('Você já é o responsável deste chamado.');
      setTicketContextMenu(null);
      return;
    }

    try {
      await assignTicketToUser(ticketContextMenu.ticket, currentUserId, 'Chamado assumido com sucesso.');
      setTicketContextMenu(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível assumir o chamado.');
    }
  };

  const handleContextMenuOpenAssign = () => {
    if (!ticketContextMenu) return;

    if (!targetTicketCapabilities.canAssign) {
      toast.error(
        targetTicketCapabilities.reason ??
          'Você não tem permissão para transferir este chamado.',
      );
      setTicketContextMenu(null);
      return;
    }

    setAssignTargetTicket(ticketContextMenu.ticket);
    setAssignTargetUserId(ticketContextMenu.ticket.assignedToUserId ?? '');
    setAssignTargetDepartmentId(ticketContextMenu.ticket.departmentId ?? '');
    setAssignModalOpen(true);
    setTicketContextMenu(null);
  };

  const handleConfirmAssign = async () => {
    if (!assignTargetTicket) return;

    const originalDepartmentId = assignTargetTicket.departmentId ?? '';
    const departmentChanged = assignTargetDepartmentId !== originalDepartmentId;
    const clearingDepartment = departmentChanged && !assignTargetDepartmentId;
    const userChanged =
      !!assignTargetUserId && assignTargetUserId !== assignTargetTicket.assignedToUserId;

    if (!departmentChanged && !userChanged) {
      toast('Nada para alterar neste chamado.');
      closeAssignModal();
      return;
    }

    // Patch parcial: só o que mudou, para não sobrescrever edições concorrentes.
    const patch: UpdateTicketRequest = {};
    if (departmentChanged) {
      if (clearingDepartment) patch.clearDepartment = true;
      else patch.departmentId = assignTargetDepartmentId;
    }
    if (userChanged) patch.assignedToUserId = assignTargetUserId;

    try {
      await updateTicket.mutateAsync({ id: assignTargetTicket.id, data: patch });

      const parts: string[] = [];
      if (departmentChanged) {
        parts.push(clearingDepartment ? 'departamento removido' : 'departamento atualizado');
      }
      if (userChanged) parts.push('responsável atualizado');
      const summary = parts.join(' e ');
      toast.success(summary.charAt(0).toUpperCase() + summary.slice(1) + '.');
      closeAssignModal();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Não foi possível transferir o chamado.',
      );
    }
  };

  const handleClearFilters = () => {
    setActiveSavedViewId(null);
    setFilterClient('');
    setFilterState('');
    setFilterPriority('');
    setFilterStatus(DEFAULT_STATUS_FILTER);
    setFilterText('');
    setFilterTemplate('');
    setFilterAssignedToUserId('');
    setFilterMyDepartments(false);
    setFilterDepartment('');
    setFilterUnassigned(false);
    setFilterSlaBreached(false);
    setFilterAnswerKey('');
    setFilterAnswerValue('');
    setFilterAnswerMatch(TicketAnswerMatch.Exact);
    setAdvancedFiltersExpanded(false);
    resetPagination();
  };

  const buildCurrentFilter = (): TicketSavedViewFilter => ({
    clientId: filterClient || undefined,
    workflowStateId: filterState || undefined,
    departmentId: filterDepartment || undefined,
    // Assimetria corrigida: parseSavedViewFilter já LIA assignedToUserId, mas
    // buildCurrentFilter o descartava — salvar uma visão com o filtro de
    // responsável ativo gravava um JSON sem ele e "Aplicar" nunca o restaurava.
    // O backend aceita o campo (TicketQueryService.cs:39), então a visão volta
    // completa: o que é lido ao aplicar também precisa ser gravado ao salvar.
    assignedToUserId: filterAssignedToUserId || undefined,
    priority: filterPriority || undefined,
    slaBreached: filterSlaBreached || undefined,
    isClosed: filterStatus === '' ? undefined : filterStatus === 'true',
    text: filterText.trim() || undefined,
    templateId: filterTemplate || undefined,
    answerKey: filterAnswerKey || undefined,
    answerValue: filterAnswerValue.trim() || undefined,
    answerMatch: filterAnswerMatch,
  });

  const applySavedView = (view: TicketSavedView) => {
    const filter = parseSavedViewFilter(view.filterJson);
    setFilterClient(filter.clientId ?? '');
    setFilterState(filter.workflowStateId ?? '');
    setFilterPriority(filter.priority ?? '');
    setFilterStatus(
      typeof filter.isClosed === 'boolean'
        ? filter.isClosed
          ? 'true'
          : 'false'
        : DEFAULT_STATUS_FILTER,
    );
    setFilterText(filter.text ?? '');
    setFilterTemplate(filter.templateId ?? '');
    // A visão salva grava assignedToUserId (buildCurrentFilter) e agora também
    // o restaura ao aplicar — antes o campo era lido do JSON e descartado aqui.
    setFilterAssignedToUserId(filter.assignedToUserId ?? '');
    // A fila "Meu time" é um filtro derivado dos vínculos do usuário, não um
    // parâmetro de visão salva: aplicar uma visão não deve ligá-la.
    setFilterMyDepartments(false);
    setFilterSlaBreached(Boolean(filter.slaBreached));
    setFilterAnswerKey(filter.answerKey ?? '');
    setFilterAnswerValue(filter.answerValue ?? '');
    setFilterAnswerMatch(filter.answerMatch ?? TicketAnswerMatch.Exact);
    setActiveSavedViewId(view.id);
    // Abre os avançados apenas se a visão trouxer filtros que vivem lá
    // (Estado agora fica na linha principal).
    setAdvancedFiltersExpanded(
      Boolean(filter.clientId || filter.templateId || filter.answerKey || filter.answerValue),
    );
    resetPagination();
    toast.success(`Visão aplicada: ${view.name}`);
  };

  const renderPaginationBar = (position: 'top' | 'bottom') => (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${
        position === 'top' ? 'border-b border-border' : 'border-t border-border'
      }`}
    >
      <label className="flex items-center gap-2 text-xs text-muted">
        <span>Por página</span>
        <select
          value={String(pageSize)}
          onChange={(event) => {
            setPageSize(Number(event.target.value));
            setHoverPreviewTicketId(null);
            resetPagination();
          }}
          className="rounded-lg border border-border bg-surface-light px-2 py-1 text-xs text-foreground outline-none transition-colors focus-visible:border-primary/60 focus-visible:ring-2 focus-visible:ring-primary/30"
          aria-label="Quantidade de chamados por página"
        >
          {PAGE_SIZE_OPTIONS.map((value) => (
            <option
              key={value}
              value={value}
              className="bg-white text-slate-900 dark:bg-surface dark:text-foreground"
            >
              {value}
            </option>
          ))}
        </select>
      </label>
      <Pagination
        className="flex-1"
        page={page}
        totalPages={1}
        onPageChange={() => {}}
        cursor={{
          hasPrev: hasPrevPage,
          hasNext: hasNextPage,
          onPrev: goToPrevPage,
          onNext: goToNextPage,
          loading: tickets.isFetching,
        }}
      />
    </div>
  );

  const openCreateSavedViewModal = () => {
    if (!currentUserId) {
      toast.error('Não foi possível identificar o usuário autenticado.');
      return;
    }

    setEditingSavedView(null);
    setSavedViewForm({
      name: suggestSavedViewName(
        filterClient ? clientNameMap.get(filterClient) : undefined,
        filterState ? stateNameMap.get(filterState) : undefined,
        filterPriority,
      ),
      isShared: false,
    });
    setSavedViewModalOpen(true);
  };

  const openEditSavedViewModal = (view: TicketSavedView) => {
    setEditingSavedView(view);
    setSavedViewForm({ name: view.name, isShared: view.isShared });
    setSavedViewModalOpen(true);
  };

  const handleSaveSavedView = async () => {
    if (!savedViewForm.name.trim()) {
      toast.error('Informe um nome para a visao.');
      return;
    }

    try {
      if (editingSavedView) {
        await updateSavedView.mutateAsync({
          id: editingSavedView.id,
          data: {
            name: savedViewForm.name.trim(),
            isShared: savedViewForm.isShared,
            // String, não objeto: é o contrato do backend (record FilterJson).
            filterJson: JSON.stringify(buildCurrentFilter()),
          },
        });
        setActiveSavedViewId(editingSavedView.id);
        toast.success('Visão atualizada com sucesso.');
      } else {
        const created = await createSavedView.mutateAsync({
          name: savedViewForm.name.trim(),
          userId: currentUserId,
          isShared: savedViewForm.isShared,
          filterJson: JSON.stringify(buildCurrentFilter()),
        });
        setActiveSavedViewId(created.id);
        toast.success('Visão salva com sucesso.');
      }

      setSavedViewModalOpen(false);
      setEditingSavedView(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível salvar a visão.');
     }
   };

   const handleDeleteSavedView = (view: TicketSavedView) => {
     setDeleteSavedViewTarget(view);
   };

   const confirmDeleteSavedView = async () => {
     const view = deleteSavedViewTarget;
     if (!view) return;

     setDeletingSavedViewId(view.id);
     try {
       await deleteSavedView.mutateAsync(view.id);
       if (activeSavedViewId === view.id) {
         setActiveSavedViewId(null);
       }
       if (editingSavedView?.id === view.id) {
         setEditingSavedView(null);
         setSavedViewModalOpen(false);
       }
       toast.success('Visão removida com sucesso.');
     } catch (error) {
       toast.error(error instanceof Error ? error.message : 'Não foi possível excluir a visão.');
     } finally {
       setDeletingSavedViewId(null);
       setDeleteSavedViewTarget(null);
     }
  };

  return (
    <div ref={pageRef} className="relative space-y-6">
      <PageHeader
        title="Chamados"
        description={`${visibleTickets.length} chamados na página ${page}`}
      >
        <div className="inline-flex rounded-lg border border-border bg-surface-light p-0.5" role="group" aria-label="Modo de visualização">
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              viewMode === 'table' ? 'bg-surface text-foreground shadow-sm' : 'text-muted hover:text-foreground'
            }`}
          >
            <Icon name="list" className="h-3.5 w-3.5" /> Tabela
          </button>
          <button
            type="button"
            onClick={() => setViewMode('kanban')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              viewMode === 'kanban' ? 'bg-surface text-foreground shadow-sm' : 'text-muted hover:text-foreground'
            }`}
          >
            <Icon name="dashboard" className="h-3.5 w-3.5" /> Kanban
          </button>
        </div>
        <Button
          variant="secondary"
          onClick={() => {
            void tickets.refetch();
            void kpiQuery.refetch();
          }}
          disabled={tickets.isFetching || kpiQuery.isFetching}
        >
          <Icon name="refresh" className={`h-4 w-4 ${tickets.isFetching || kpiQuery.isFetching ? 'animate-spin' : ''}`} />
          Atualizar
        </Button>
        <Button variant="secondary" onClick={() => setWorklogReportOpen(true)}>
          <Icon name="timer" className="h-4 w-4" /> Relatório de Horas
        </Button>
        {(myPendingApprovals.data?.totalCount ?? 0) > 0 && (
          <Button variant="secondary" onClick={() => setMyApprovalsOpen(true)}>
            <Icon name="verified_user" className="h-4 w-4 text-warning" />
            Minhas aprovações (
            {myPendingApprovals.data!.totalCount > myPendingApprovals.data!.items.length
              ? `${myPendingApprovals.data!.items.length}+`
              : myPendingApprovals.data!.totalCount}
            )
          </Button>
        )}
        <Button onClick={() => setModalOpen(true)}>
          <Icon name="add" className="h-4 w-4" /> Novo Chamado
        </Button>
      </PageHeader>
      <TicketWorklogsReportModal
        open={worklogReportOpen}
        onClose={() => setWorklogReportOpen(false)}
      />
      <Modal
        open={myApprovalsOpen}
        onClose={() => setMyApprovalsOpen(false)}
        title="Aprovações aguardando minha decisão"
      >
        <div className="space-y-2">
          {(myPendingApprovals.data?.items ?? []).length === 0 ? (
            <p className="text-sm text-muted">Nenhuma aprovação pendente no momento.</p>
          ) : (
            <ul className="max-h-80 space-y-2 overflow-auto">
              {(myPendingApprovals.data?.items ?? []).map((item) => (
                <li key={item.approvalId}>
                  <button
                    type="button"
                    onClick={() => {
                      setMyApprovalsOpen(false);
                      navigate(`/tickets/${item.ticketId}`);
                    }}
                    className="flex w-full items-start justify-between gap-3 rounded-lg border border-border bg-surface-light/40 p-3 text-left transition-colors hover:border-primary/40 hover:bg-surface-light"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">{item.title}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        Chamado: {item.ticketTitle}
                      </p>
                      {item.requestedByName && (
                        <p className="text-[11px] text-muted">
                          Solicitado por {item.requestedByName}
                        </p>
                      )}
                    </div>
                    <Badge color="warning">Pendente</Badge>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Modal>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-6">
        <KpiTile
          label="Abertos"
          value={String(kpi?.totalOpen ?? '--')}
          tone="primary"
          active={filterStatus === 'false' && !filterSlaBreached}
          onClick={() =>
            applyFilterChange(() => {
              setFilterStatus('false');
              setFilterSlaBreached(false);
            })
          }
          description="Quantidade de chamados abertos no momento, considerando os filtros aplicados."
        />
        <KpiTile
          label="Encerrados"
          value={String(kpi?.totalClosed ?? '--')}
          active={filterStatus === 'true' && !filterSlaBreached}
          onClick={() =>
            applyFilterChange(() => {
              setFilterStatus('true');
              setFilterSlaBreached(false);
            })
          }
          description="Quantidade de chamados encerrados no recorte atual de filtros."
        />
        <KpiTile
          label="SLA violado"
          value={String(kpi?.slaBreached ?? '--')}
          tone="danger"
          active={filterSlaBreached}
          onClick={() =>
            applyFilterChange(() => {
              setFilterSlaBreached((current) => {
                const next = !current;
                if (next) setFilterStatus('false');
                return next;
              });
            })
          }
          description="Chamados que ultrapassaram o prazo definido em SLA."
        />
        <KpiTile
          label="SLA em alerta"
          value={String(kpi?.slaWarning ?? '--')}
          tone="warning"
          description="Chamados proximos de violar o SLA, exigindo atencao rapida."
        />
        <KpiTile
          label="Em espera"
          value={String(kpi?.onHold ?? '--')}
          tone="warning"
          description="Chamados em espera de retorno, aprovacao ou alguma dependencia externa."
        />
        <KpiTile
          label="FRT"
          value={typeof kpi?.frtAchievementRate === 'number' ? `${kpi.frtAchievementRate.toFixed(1)}%` : '--'}
          tone="success"
          description="First Response Time: percentual de chamados com primeira resposta dentro do SLA."
        />
      </div>

      <Card>
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2">
            <Icon name="filter_alt" className="h-4 w-4 text-muted" />
            <h2 className="text-base font-semibold text-foreground">Filtros e visões salvas</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={openCreateSavedViewModal} disabled={!currentUserId}>
              <Icon name="save" className="h-4 w-4" /> Salvar visão atual
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSavedViewsExpanded((current) => !current)}
              disabled={savedViewsQuery.isLoading || savedViews.length === 0}
              aria-expanded={savedViewsExpanded}
            >
              <Icon name="bookmark" className="h-4 w-4" />
              {savedViewsExpanded ? 'Ocultar visões salvas' : `Ver visões salvas (${savedViews.length})`}
              {savedViewsExpanded ? <Icon name="expand_less" className="h-4 w-4" /> : <Icon name="expand_more" className="h-4 w-4" />}
            </Button>
          </div>
        </div>

        <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-12">
          <div className="md:col-span-2 xl:col-span-4">
            <div ref={searchInputRef} className="relative">
              <Input
                label="Buscar"
                value={filterText}
                onChange={(event) => {
                  applyFilterChange(() => setFilterText(event.target.value));
                }}
                placeholder="Título, descrição, categoria ou respostas (atalho: /)"
                className="pr-8"
              />
              {filterText && (
                <button
                  type="button"
                  onClick={() => applyFilterChange(() => setFilterText(''))}
                  aria-label="Limpar busca de chamados"
                  className="absolute right-2.5 bottom-2 rounded-full p-1 text-muted hover:bg-surface-hover hover:text-foreground"
                >
                  <Icon name="close" className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <TicketAnswerSemanticSearchPanel
              term={debouncedFilterText}
              templateId={filterTemplate || undefined}
            />
          </div>
          {isBelowSm ? (
            <div className="flex items-center gap-2">
              <MobileFilterDrawer
                open={mobileFiltersOpen}
                onOpen={() => setMobileFiltersOpen(true)}
                onClose={() => setMobileFiltersOpen(false)}
                activeCount={[
                  filterPriority,
                  filterStatus !== DEFAULT_STATUS_FILTER ? filterStatus : '',
                  filterState,
                  filterAssignedToUserId,
                ].filter(Boolean).length}
                onClear={() => {
                  applyFilterChange(() => {
                    setFilterPriority('');
                    setFilterStatus(DEFAULT_STATUS_FILTER);
                    setFilterState('');
                    setFilterAssignedToUserId('');
                  });
                }}
              >
                <Select
                  label="Prioridade"
                  options={PRIORITY_OPTIONS}
                  value={filterPriority}
                  onChange={(event) => {
                    applyFilterChange(() => setFilterPriority(event.target.value as TicketPriority | ''));
                  }}
                />
                <Select
                  label="Situação"
                  options={STATUS_OPTIONS}
                  value={filterStatus}
                  onChange={(event) => {
                    applyFilterChange(() => setFilterStatus(event.target.value as '' | 'true' | 'false'));
                  }}
                />
                <Select
                  label="Estado"
                  options={stateOpts}
                  value={filterState}
                  onChange={(event) => {
                    applyFilterChange(() => setFilterState(event.target.value));
                  }}
                />
                <Select
                  label="Responsável"
                  options={assignedToOptions}
                  value={filterAssignedToUserId}
                  onChange={(event) => {
                    const value = event.target.value;
                    applyFilterChange(() => setFilterAssignedToUserId(value));
                  }}
                />
              </MobileFilterDrawer>
            </div>
          ) : (
            <>
              <div className="xl:col-span-2">
                <Select
                  label="Prioridade"
                  options={PRIORITY_OPTIONS}
                  value={filterPriority}
                  onChange={(event) => {
                    applyFilterChange(() => setFilterPriority(event.target.value as TicketPriority | ''));
                  }}
                />
              </div>
              <div className="xl:col-span-2">
                <Select
                  label="Situação"
                  options={STATUS_OPTIONS}
                  value={filterStatus}
                  onChange={(event) => {
                    applyFilterChange(() => setFilterStatus(event.target.value as '' | 'true' | 'false'));
                  }}
                />
              </div>
              <div className="xl:col-span-2">
                <Select
                  label="Estado"
                  options={stateOpts}
                  value={filterState}
                  onChange={(event) => {
                    applyFilterChange(() => setFilterState(event.target.value));
                  }}
                />
              </div>
              <div className="xl:col-span-2">
                <Select
                  label="Responsável"
                  options={assignedToOptions}
                  value={filterAssignedToUserId}
                  onChange={(event) => {
                    const value = event.target.value;
                    applyFilterChange(() => setFilterAssignedToUserId(value));
                  }}
                />
              </div>
            </>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={filterMyDepartments ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => {
                applyFilterChange(() =>
                  setFilterMyDepartments((current) => {
                    const next = !current;
                    if (next && filterAssignedToUserId && filterAssignedToUserId !== currentUserId) {
                      setFilterAssignedToUserId('');
                    }
                    return next;
                  }),
                );
              }}
              loading={myDepartmentsQuery.isLoading}
              disabled={myDepartmentsQuery.isError}
              aria-pressed={filterMyDepartments}
              title={
                myDepartmentsQuery.isError
                  ? 'Não foi possível carregar seus departamentos.'
                  : 'Somente chamados dos departamentos em que você é membro do time'
              }
            >
              <Icon name="group" className="h-4 w-4" />
              Meu time
              {myDepartmentIds.length > 0 && <Badge color="slate">{myDepartmentIds.length}</Badge>}
            </Button>
            {currentUserId && (
              <Button
                variant={filterAssignedToUserId === currentUserId ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => {
                  applyFilterChange(() => {
                    setFilterUnassigned(false);
                    setFilterAssignedToUserId((current) =>
                      current === currentUserId ? '' : (currentUserId ?? ''),
                    );
                  });
                }}
                aria-pressed={filterAssignedToUserId === currentUserId}
                title="Somente chamados atribuídos a você"
              >
                <Icon name="person" className="h-4 w-4" />
                Atribuídos a mim
              </Button>
            )}
            <Button
              variant={filterUnassigned ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => {
                applyFilterChange(() => {
                  setFilterUnassigned((current) => {
                    const next = !current;
                    if (next) setFilterAssignedToUserId('');
                    return next;
                  });
                });
              }}
              aria-pressed={filterUnassigned}
              title="Somente chamados sem responsável"
            >
              <Icon name="person" className="h-4 w-4" />
              Não atribuídos
            </Button>
            <Button
              variant={filterSlaBreached ? 'danger' : 'secondary'}
              size="sm"
              onClick={() => {
                applyFilterChange(() => {
                  setFilterSlaBreached((current) => {
                    const next = !current;
                    if (next) setFilterStatus('false');
                    return next;
                  });
                });
              }}
              aria-pressed={filterSlaBreached}
              title="Somente chamados com SLA violado"
            >
              <Icon name="warning" className="h-4 w-4" />
              SLA violado
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setAdvancedFiltersExpanded((current) => !current)}
              aria-expanded={advancedFiltersExpanded}
            >
              <Icon name="filter_alt" className="h-4 w-4" />
              Filtros avançados
              {advancedFiltersActiveCount > 0 && <Badge color="accent">{advancedFiltersActiveCount}</Badge>}
              {advancedFiltersExpanded ? <Icon name="expand_less" className="h-4 w-4" /> : <Icon name="expand_more" className="h-4 w-4" />}
            </Button>
            {advancedFiltersActiveCount > 0 && !advancedFiltersExpanded && (
              <span className="text-xs text-muted">Ativos: {advancedFilterSummary}.</span>
            )}
          </div>
          {hasActiveFilters && (
            <Button variant="ghost" size="sm" onClick={handleClearFilters}>
              Limpar filtros
            </Button>
          )}
        </div>

        {filterMyDepartments && myDepartmentsQuery.isSuccess && myDepartmentIds.length === 0 && (
          <p className="mt-2 text-xs text-muted">
            Você não é membro ativo do time de nenhum departamento — a fila "Meu time" fica vazia.
          </p>
        )}

        {advancedFiltersExpanded && (
          <div className="mt-3 grid gap-3 md:grid-cols-3">
            <Select
              label="Cliente"
              options={clientOpts}
              value={filterClient}
              onChange={(event) => {
                const value = event.target.value;
                applyFilterChange(() => {
                  setFilterClient(value);
                  // Templates são escopados por cliente: reseta o filtro derivado.
                  setFilterTemplate('');
                  setFilterAnswerKey('');
                  setFilterAnswerValue('');
                });
              }}
            />
            <Select
              label="Departamento"
              options={departmentFilterOptions}
              value={filterDepartment}
              onChange={(event) => {
                const value = event.target.value;
                applyFilterChange(() => setFilterDepartment(value));
              }}
            />
            <Select
              label="Template"
              options={filterTemplateOptions}
              value={filterTemplate}
              onChange={(event) => {
                const value = event.target.value;
                applyFilterChange(() => {
                  setFilterTemplate(value);
                  setFilterAnswerKey('');
                  setFilterAnswerValue('');
                });
              }}
            />
            {filterTemplate && (
              <>
                <Select
                  label="Pergunta do questionário"
                  options={[
                    { value: '', label: 'Qualquer pergunta' },
                    ...filterQuestions.map((question) => ({ value: question.key, label: question.label })),
                  ]}
                  value={filterAnswerKey}
                  onChange={(event) => {
                    const value = event.target.value;
                    applyFilterChange(() => {
                      setFilterAnswerKey(value);
                      setFilterAnswerValue('');
                    });
                  }}
                />
                {selectedFilterQuestion && selectedFilterQuestion.options.length > 0 ? (
                  <Select
                    label="Resposta"
                    options={[
                      { value: '', label: 'Qualquer resposta' },
                      ...selectedFilterQuestion.options.map((option) => ({ value: option, label: option })),
                    ]}
                    value={filterAnswerValue}
                    onChange={(event) => {
                      const value = event.target.value;
                      applyFilterChange(() => setFilterAnswerValue(value));
                    }}
                  />
                ) : (
                  <Input
                    label="Resposta"
                    value={filterAnswerValue}
                    placeholder={
                      filterAnswerKey
                        ? filterAnswerMatch === TicketAnswerMatch.Contains
                          ? 'Contém o termo...'
                          : 'Valor exato (vazio = qualquer resposta)'
                        : 'Busca em qualquer pergunta'
                    }
                    onChange={(event) => {
                      const value = event.target.value;
                      applyFilterChange(() => setFilterAnswerValue(value));
                    }}
                  />
                )}
                {(filterAnswerKey || filterAnswerValue.trim()) && (
                  <Select
                    label="Correspondência"
                    options={[
                      { value: String(TicketAnswerMatch.Exact), label: 'Igual' },
                      { value: String(TicketAnswerMatch.Contains), label: 'Contém' },
                    ]}
                    value={String(filterAnswerMatch)}
                    onChange={(event) => {
                      const value =
                        Number(event.target.value) === TicketAnswerMatch.Contains
                          ? TicketAnswerMatch.Contains
                          : TicketAnswerMatch.Exact;
                      applyFilterChange(() => setFilterAnswerMatch(value));
                    }}
                    hint="Contém ignora maiúsculas e acha itens dentro de listas."
                  />
                )}
              </>
            )}
          </div>
        )}



        {savedViewsQuery.isLoading ? (
          <div className="mt-4"><Loading /></div>
        ) : savedViewsQuery.isError ? (
          <div className="mt-4 flex items-center gap-3 rounded-xl border border-border bg-surface-light px-4 py-3">
            <Icon name="warning" className="h-4 w-4 text-danger" />
            <p className="text-sm text-muted">Não foi possível carregar as visões salvas.</p>
            <Button size="sm" variant="ghost" onClick={() => savedViewsQuery.refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : savedViewsExpanded && savedViews.length > 0 ? (
          <div className="mt-4 rounded-xl border border-border bg-surface-light p-3 sm:p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Icon name="bookmark" className="h-4 w-4 text-muted" />
                <h3 className="text-sm font-semibold text-foreground">Visões salvas</h3>
              </div>
              <Badge color="slate">{savedViews.length}</Badge>
            </div>

            <div className="grid max-h-80 gap-3 overflow-y-auto pr-1 lg:grid-cols-2">
              {savedViews.map((view) => {
                const canManage = !!currentUserId && view.userId === currentUserId;
                const isActive = activeSavedViewId === view.id;

                return (
                  <div
                    key={view.id}
                    className={`rounded-xl border px-4 py-3 ${isActive ? 'border-primary/40 bg-primary/10' : 'border-border bg-surface-light'}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-medium text-foreground">{view.name}</p>
                          <Badge color={view.isShared ? 'accent' : 'slate'}>
                            {view.isShared ? 'Compartilhada' : 'Privada'}
                          </Badge>
                        </div>
                        <p className="mt-2 text-xs text-muted">
                          {formatSavedViewSummary(view, clientNameMap, stateNameMap)}
                        </p>
                        <p className="mt-2 text-[11px] text-muted">
                          Atualizada em {formatDateTime(view.updatedAt)}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="secondary" onClick={() => applySavedView(view)}>
                          Aplicar
                        </Button>
                        {canManage && (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => openEditSavedViewModal(view)}
                              aria-label="Editar visão"
                              title="Editar visão"
                            >
                              <Icon name="edit" className="h-4 w-4" aria-hidden="true" />
                            </Button>
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => void handleDeleteSavedView(view)}
                              loading={deletingSavedViewId === view.id}
                              aria-label="Excluir visão"
                              title="Excluir visão"
                            >
                              <Icon name="delete" className="h-4 w-4" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </Card>

      <Card padding={false}>
        {tickets.isLoading ? (
          <Loading />
        ) : tickets.isError ? (
          <div className="flex flex-col items-center gap-3 py-12">
            <Icon name="warning" className="h-8 w-8 text-danger" />
            <p className="text-sm text-muted">Erro ao carregar chamados</p>
            <Button size="sm" variant="ghost" onClick={() => tickets.refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : visibleTickets.length === 0 ? (
          <div className="py-12 text-center">
            <Icon name="confirmation_number" className="mx-auto mb-3 h-10 w-10 text-muted" />
            <p className="text-muted">Nenhum chamado encontrado</p>
            {filterMyDepartments && (
              <p className="mt-2 text-xs text-muted">
                A fila "Meu time" pode esconder chamados desta página quando você
                atende mais de um departamento.
              </p>
            )}
          </div>
        ) : (
          <>
            {renderPaginationBar('top')}
            {viewMode === 'kanban' ? (
              <TicketKanbanBoard
                tickets={visibleTickets}
                states={states.data ?? []}
                clientNames={clientNameMap}
                userNames={new Map(iamUsersQuery.data?.map((u) => [u.id, resolveUserDisplayName(iamUsersById, u.id)]) ?? [])}
                onOpenTicket={(id) => navigate(`/tickets/${id}`)}
                onMoveState={async (ticket, targetStateId) => {
                  try {
                    await updateTicketWorkflow.mutateAsync({ id: ticket.id, data: { workflowStateId: targetStateId } });
                    toast.success('Estado atualizado');
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : 'Não foi possível mover o chamado');
                  }
                }}
              />
            ) : (
              <DataTable
                columns={columns}
                data={visibleTickets}
                keyExtractor={(ticket) => ticket.id}
                onRowClick={(ticket) => navigate(`/tickets/${ticket.id}`)}
                onRowContextMenu={openTicketContextMenu}
                rowHoverDelayMs={1260}
                rowHoverCard={renderTicketHoverCard}
                onRowHoverCardChange={(ticket) => setHoverPreviewTicketId(ticket?.id ?? null)}
                showPagination={false}
                flush
              />
            )}
            {renderPaginationBar('bottom')}
          </>
        )}
      </Card>

      {selectedIds.size > 0 && (
        <div className="sticky bottom-4 z-40 mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/40 bg-surface/95 px-4 py-3 shadow-xl backdrop-blur">
          <div className="flex items-center gap-2 text-sm font-medium text-foreground">
            <Badge color="accent">{selectedIds.size}</Badge>
            <span>selecionado(s)</span>
            <Button size="sm" variant="ghost" onClick={toggleSelectAll} disabled={bulkBusy}>
              {allVisibleSelected ? 'Desmarcar página' : 'Selecionar página'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())} disabled={bulkBusy}>
              Limpar
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Atribuir responsável em massa"
              options={[{ value: '', label: 'Atribuir a...' }, ...assignedToOptions.slice(1)]}
              value={bulkAssignUserId}
              onChange={(e) => {
                const userId = e.target.value;
                setBulkAssignUserId('');
                if (!userId) return;
                void runBulkAction('Atribuir', (t) =>
                  updateTicket.mutateAsync({
                    id: t.id,
                    data: {
                      title: t.title,
                      description: t.description,
                      priority: t.priority,
                      assignedToUserId: userId,
                      category: t.category ?? undefined,
                    },
                  }),
                );
              }}
              disabled={bulkBusy}
            />
            <Select
              aria-label="Alterar prioridade em massa"
              options={[{ value: '', label: 'Prioridade...' }, ...PRIORITY_OPTIONS.slice(1)]}
              value={bulkPriority}
              onChange={(e) => {
                const prio = e.target.value as TicketPriority | '';
                setBulkPriority('');
                if (!prio) return;
                void runBulkAction('Alterar prioridade', (t) =>
                  updateTicket.mutateAsync({
                    id: t.id,
                    data: {
                      title: t.title,
                      description: t.description,
                      priority: prio,
                      assignedToUserId: t.assignedToUserId ?? undefined,
                      category: t.category ?? undefined,
                    },
                  }),
                );
              }}
              disabled={bulkBusy}
            />
            <Select
              aria-label="Alterar estado em massa"
              options={[{ value: '', label: 'Estado...' }, ...stateOpts.slice(1)]}
              value={bulkStateId}
              onChange={(e) => {
                const stId = e.target.value;
                setBulkStateId('');
                if (!stId) return;
                void runBulkAction('Alterar estado', (t) =>
                  updateTicketWorkflow.mutateAsync({ id: t.id, data: { workflowStateId: stId } }),
                );
              }}
              disabled={bulkBusy}
            />
          </div>
        </div>
      )}

      {ticketContextMenu && (
        <div
          ref={contextMenuRef}
          className="absolute z-[80] w-72 overflow-hidden rounded-xl border border-border bg-surface/95 p-1.5 shadow-2xl backdrop-blur"
          style={{ top: ticketContextMenu.y, left: ticketContextMenu.x }}
          role="menu"
          aria-label={`Ações do chamado ${ticketContextMenu.ticket.title}`}
        >
          <button
            type="button"
            className="flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50"
            onClick={() => void handleContextMenuFollow()}
            disabled={addTicketWatcher.isPending || !currentUserId}
            role="menuitem"
          >
            <Icon name="visibility" className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
            <div className="min-w-0">
              <p className="whitespace-nowrap text-sm font-medium">Acompanhar</p>
              <p className="text-[11px] text-muted">Receber atualizações como watcher</p>
            </div>
          </button>
          {/* Assumir/Transferir dependem de canAssign (backend). */}
          <button
            type="button"
            className="mt-0.5 flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50"
            onClick={() => void handleContextMenuTakeOwnership()}
            disabled={updateTicket.isPending || !currentUserId || !targetTicketCapabilities.canAssign}
            title={targetTicketCapabilities.canAssign ? undefined : (targetTicketCapabilities.reason ?? 'Sem permissão para atribuir')}
            role="menuitem"
          >
            <Icon name="person" className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
            <div className="min-w-0">
              <p className="whitespace-nowrap text-sm font-medium">Assumir chamado</p>
              <p className="text-[11px] text-muted">Atribuição rápida para você</p>
            </div>
          </button>
          <button
            type="button"
            className="mt-0.5 flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50"
            onClick={handleContextMenuOpenAssign}
            disabled={updateTicket.isPending || !targetTicketCapabilities.canAssign}
            title={targetTicketCapabilities.canAssign ? undefined : (targetTicketCapabilities.reason ?? 'Sem permissão para transferir')}
            role="menuitem"
          >
            <Icon name="group" className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
            <div className="min-w-0">
              <p className="whitespace-nowrap text-sm font-medium">Transferir / Atribuir</p>
              <p className="text-[11px] text-muted">Escolher departamento ou usuário</p>
            </div>
          </button>
          {/* Explicação visível: um title em botão desabilitado não aparece no
              hover, então o usuário ficaria sem saber POR QUE não pode agir. */}
          {!targetTicketCapabilities.canAssign && (
            <p className="mt-1 border-t border-border px-3 pt-2 pb-1 text-[11px] leading-snug text-muted">
              {targetTicketCapabilities.reason ??
                'Você não faz parte do time deste departamento — atribuir exige permissão de tratamento.'}
            </p>
          )}
        </div>
      )}

      {modalOpen && <CreateTicketModal open={modalOpen} onClose={() => setModalOpen(false)} />}

      <Modal open={assignModalOpen} onClose={closeAssignModal} title="Transferir / Atribuir chamado">
        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-surface-light px-4 py-3">
            <p className="text-[11px] uppercase tracking-wide text-muted">Chamado selecionado</p>
            <p className="mt-1 truncate text-sm text-foreground">{assignTargetTicket?.title ?? '-'}</p>
            <p className="mt-1 truncate text-xs text-muted">
              Departamento atual: {assignDepartmentName ?? 'não definido'}
            </p>
          </div>

          <Select
            label="Departamento"
            options={assignDepartmentOptions}
            value={assignTargetDepartmentId}
            disabled={assignDepartmentsQuery.isLoading}
            onChange={(event) => setAssignTargetDepartmentId(event.target.value)}
            hint="Ao trocar, o SLA passa a usar o perfil do novo departamento."
          />

          <Select
            label="Novo responsável"
            options={assignUserOptions}
            value={assignTargetUserId}
            onChange={(event) => setAssignTargetUserId(event.target.value)}
          />

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="ghost" onClick={closeAssignModal}>
              Cancelar
            </Button>
            <Button
              onClick={() => void handleConfirmAssign()}
              loading={updateTicket.isPending}
              disabled={updateTicket.isPending}
            >
              Confirmar
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={savedViewModalOpen}
        onClose={() => {
          setSavedViewModalOpen(false);
          setEditingSavedView(null);
        }}
        title={editingSavedView ? 'Editar visao salva' : 'Salvar visao atual'}
      >
        <div className="space-y-4">
          <Input
            label="Nome"
            value={savedViewForm.name}
            onChange={(event) =>
              setSavedViewForm((current) => ({
                ...current,
                name: event.target.value,
              }))
            }
            placeholder="Fila do suporte"
          />
          <label className="flex items-center gap-3 rounded-xl border border-border bg-surface-light px-4 py-3 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={savedViewForm.isShared}
              onChange={(event) =>
                setSavedViewForm((current) => ({
                  ...current,
                  isShared: event.target.checked,
                }))
              }
              className="h-4 w-4 rounded border-border-strong bg-transparent"
            />
            <span>Compartilhar com outros usuarios</span>
          </label>
          <div className="rounded-xl border border-border bg-surface-light px-4 py-3 text-sm text-muted">
            <div className="mb-2 flex items-center gap-2 text-muted-foreground">
              <Icon name="bar_chart" className="h-4 w-4" />
              <span className="font-medium">Resumo dos filtros atuais</span>
            </div>
            <p>
              {formatSavedViewSummary(
                {
                  id: 'preview',
                  userId: currentUserId,
                  name: savedViewForm.name,
                  filterJson: JSON.stringify(buildCurrentFilter()),
                  isShared: savedViewForm.isShared,
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                },
                clientNameMap,
                stateNameMap,
              )}
            </p>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="ghost"
              onClick={() => {
                setSavedViewModalOpen(false);
                setEditingSavedView(null);
              }}
            >
              Cancelar
            </Button>
            <Button
              onClick={() => void handleSaveSavedView()}
              loading={createSavedView.isPending || updateSavedView.isPending}
            >
              Salvar
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteSavedViewTarget !== null}
        title="Excluir visão"
        message={
          <>
            Tem certeza que deseja excluir a visão{' '}
            <span className="font-semibold text-foreground">{deleteSavedViewTarget?.name}</span>? Esta ação não pode ser desfeita.
          </>
        }
        confirmLabel="Excluir"
        onConfirm={() => void confirmDeleteSavedView()}
        onClose={() => setDeleteSavedViewTarget(null)}
        isLoading={deletingSavedViewId !== null}
      />
    </div>
  );
}

function CreateTicketModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const create = useCreateTicket();
  const clients = useClients();

  const [selectedClient, setSelectedClient] = useState('');
  const [selectedSite, setSelectedSite] = useState('');
  const [selectedDept, setSelectedDept] = useState('');

  const sites = useSites(selectedClient);
  const agents = useAgentsBySite(selectedSite);
  const departments = useDepartments({ clientId: selectedClient || undefined, includeGlobal: true });

  // Ticket schema (dynamic fields) for the selected department
  const schemaQuery = useDepartmentTicketSchema(selectedDept || null, !!selectedDept);
  const schemaFields = useMemo(() => {
    if (!schemaQuery.data) return [];
    return schemaQuery.data.filter((f) => f.isActive).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
  }, [schemaQuery.data]);

  const [customFieldDrafts, setCustomFieldDrafts] = useState<Record<string, string>>({});

  // Mini questionário do template (perguntas próprias do modelo, não são
  // campos do chamado) + respostas em rascunho.
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [questionDrafts, setQuestionDrafts] = useState<Record<string, string>>({});

  const customFieldValidation = useMemo(
    () => buildTicketCustomFieldValidation(schemaFields, customFieldDrafts),
    [schemaFields, customFieldDrafts],
  );

  // Defaults do template aguardando o schema do departamento carregar.
  const pendingTemplateDefaultsRef = useRef<string | null>(null);
  useEffect(() => {
    const pending = pendingTemplateDefaultsRef.current;
    if (!pending || schemaFields.length === 0) return;
    pendingTemplateDefaultsRef.current = null;
    const drafts = templateDefaultsToDrafts(pending, schemaFields);
    if (Object.keys(drafts).length > 0) {
      // Valores já digitados pelo usuário têm precedência sobre os defaults.
      setCustomFieldDrafts((prev) => ({ ...drafts, ...prev }));
    }
  }, [schemaFields]);

  const templatesQuery = useTicketTemplates({
    clientId: selectedClient || undefined,
    departmentId: selectedDept || undefined,
    includeGlobal: true,
  });

  // Hierarquia de escopo: gerais sempre; os vinculados aparecem quando o
  // departamento correspondente é escolhido.
  const templateOptions = useMemo(
    () => selectableTemplates(templatesQuery.data ?? [], {
      clientId: selectedClient || null,
      departmentId: selectedDept || null,
    }),
    [templatesQuery.data, selectedClient, selectedDept],
  );

  const departmentNames = useMemo(
    () => new Map((departments.data ?? []).map((department) => [department.id, department.name])),
    [departments.data],
  );

  const templateQuestions = useMemo(() => {
    if (!selectedTemplateId) return [];
    const template = (templatesQuery.data ?? []).find((t) => t.id === selectedTemplateId);
    return parseTemplateQuestions(template?.questionsJson);
  }, [selectedTemplateId, templatesQuery.data]);

  const questionFields = useMemo(
    () => templateQuestions.map(questionToSchemaField),
    [templateQuestions],
  );

  const templateAnswerValidation = useMemo(
    () => buildTicketCustomFieldValidation(questionFields, questionDrafts),
    [questionFields, questionDrafts],
  );
  const [form, setForm] = useState<CreateTicketRequest>({
    clientId: '',
    siteId: null,
    agentId: null,
    departmentId: null,
    workflowProfileId: null,
    title: '',
    description: '',
    priority: 'Medium',
    category: null,
    assignedToUserId: null,
  });

  const applyTemplate = (id: string) => {
    if (!id) return;
    const template = (templatesQuery.data ?? []).find((t) => t.id === id);
    if (!template) return;

    setSelectedTemplateId(template.id);
    setQuestionDrafts({});

    setForm((current) => ({
      ...current,
      title: template.title || current.title,
      description: template.description || current.description,
      priority: (template.priority as TicketPriority) || current.priority,
      category: template.category ?? current.category,
      // Departamento do template quando o usuário ainda não escolheu um.
      departmentId: current.departmentId ?? template.departmentId ?? null,
    }));

    if (template.departmentId && !selectedDept) {
      setSelectedDept(template.departmentId);
      setForm((current) => ({ ...current, workflowProfileId: null }));
      // Schema ainda vai carregar: aplica os defaults quando ele chegar.
      pendingTemplateDefaultsRef.current = template.customFieldDefaultsJson;
      return;
    }

    const drafts = templateDefaultsToDrafts(template.customFieldDefaultsJson, schemaFields);
    if (Object.keys(drafts).length > 0) {
      setCustomFieldDrafts((prev) => ({ ...drafts, ...prev }));
    }
  };

  const set = <K extends keyof CreateTicketRequest>(key: K, value: CreateTicketRequest[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const clearCustomFields = () => setCustomFieldDrafts({});
  const clearTemplate = () => { setSelectedTemplateId(''); setQuestionDrafts({}); };

  const handleClientChange = (id: string) => {
    setSelectedClient(id);
    setSelectedSite('');
    clearTemplate();
    // O departamento é mantido se continuar disponível para o novo cliente; o
    // efeito de disponibilidade limpa (com campos/template) se ele sair.
    setForm((current) => ({
      ...current,
      clientId: id,
      siteId: null,
      agentId: null,
      workflowProfileId: null,
    }));
  };

  const handleSiteChange = (id: string) => {
    setSelectedSite(id);
    setForm((current) => ({ ...current, siteId: id || null, agentId: null }));
  };

  const handleDeptChange = (id: string) => {
    setSelectedDept(id);
    clearCustomFields();
    // Template vinculado ao departamento anterior deixa de valer.
    clearTemplate();
    setForm((current) => ({ ...current, departmentId: id || null, workflowProfileId: null }));
  };

  // Departamento é obrigatório: pré-seleciona quando só há uma opção e limpa a
  // seleção quando ela sai do escopo do cliente atual.
  useEffect(() => {
    const options = departments.data ?? [];
    if (departments.isLoading) return;

    if (!selectedDept) {
      if (options.length === 1) handleDeptChange(options[0].id);
      return;
    }

    // Sem exceção para lista vazia: se o departamento não está (mais) disponível
    // para o cliente atual, a seleção precisa cair — inclusive quando o cliente
    // novo não tem nenhum departamento.
    if (!options.some((department) => department.id === selectedDept)) {
      handleDeptChange('');
    }
    // handleDeptChange é recriado a cada render; as deps relevantes são as abaixo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [departments.data, departments.isLoading, selectedDept]);

  const clientOpts = [{ value: '', label: 'Selecione...' }, ...(clients.data ?? []).map((client) => ({ value: client.id, label: client.name }))];
  const siteOpts = [{ value: '', label: 'Nenhum' }, ...(sites.data ?? []).map((site) => ({ value: site.id, label: site.name }))];
  const agentOpts = [{ value: '', label: 'Nenhum' }, ...(agents.data ?? []).map((agent) => ({ value: agent.id, label: agent.displayName ?? agent.hostname }))];
  const deptOpts = [{ value: '', label: 'Selecione...' }, ...(departments.data ?? []).map((department) => ({ value: department.id, label: department.name }))];
  const priorityOpts = (['Low', 'Medium', 'High', 'Critical'] as TicketPriority[]).map((priority) => ({
    value: priority,
    label: TICKET_PRIORITY_META[priority].label,
  }));

  // ── Feedback de validação ────────────────────────────────────────────────
  // Erros na ordem em que os campos aparecem na ficha: o primeiro recebe foco
  // e todos entram no resumo do topo.
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const orderedErrors = useMemo(() => {
    const list: { id: string; message: string }[] = [];
    if (!form.clientId) list.push({ id: 'field-client', message: 'Selecione o cliente.' });
    if (!selectedDept) list.push({ id: 'field-dept', message: 'Selecione o departamento.' });
    if (form.title.trim().length < 3) list.push({ id: 'field-title', message: 'Informe o título (mínimo 3 caracteres).' });
    if (form.description.trim().length < 3) list.push({ id: 'field-description', message: 'Descreva o chamado (mínimo 3 caracteres).' });
    for (const field of schemaFields) {
      const message = customFieldValidation.errorsByField[field.definitionId];
      if (message) list.push({ id: `field-schema-${field.definitionId}`, message });
    }
    for (const field of questionFields) {
      const message = templateAnswerValidation.errorsByField[field.definitionId];
      if (message) list.push({ id: `field-question-${field.definitionId}`, message });
    }
    return list;
  }, [
    form.clientId, form.title, form.description, selectedDept,
    schemaFields, customFieldValidation.errorsByField,
    questionFields, templateAnswerValidation.errorsByField,
  ]);

  const focusField = (id: string) => {
    const element = document.getElementById(id);
    element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    element?.focus?.();
  };

  const focusGuardRef = useRef(false);
  useEffect(() => {
    if (!submitAttempted) { focusGuardRef.current = false; return; }
    const first = orderedErrors[0];
    if (!first || focusGuardRef.current) return;
    focusGuardRef.current = true;
    focusField(first.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submitAttempted, orderedErrors]);


  const resetAndClose = () => {
    onClose();
    setSubmitAttempted(false);
    setSelectedClient('');
    setSelectedSite('');
    setSelectedDept('');
    clearCustomFields();
    clearTemplate();
    setForm({
      clientId: '',
      siteId: null,
      agentId: null,
      departmentId: null,
      workflowProfileId: null,
      title: '',
      description: '',
      priority: 'Medium',
      category: null,
      assignedToUserId: null,
    });
  };

  const handleSubmit = () => {
    // Mostra os destaques e manda o foco para o primeiro campo inválido.
    // O guard de foco é liberado a cada tentativa (o alvo pode ter mudado).
    focusGuardRef.current = false;
    setSubmitAttempted(true);
    if (orderedErrors.length > 0) {
      toast.error(orderedErrors[0].message);
      return;
    }

    const payload = buildCreateTicketPayload({
      form,
      templateId: selectedTemplateId || null,
      customFieldValues: customFieldValidation.values,
      templateAnswers: templateAnswerValidation.values,
      // Com template, os campos vazios vão como null para não reaplicar o default.
      departmentFieldIds: schemaFields.map((field) => field.definitionId),
    });

    create.mutate(payload, {
      onSuccess: () => {
        toast.success('Chamado criado');
        resetAndClose();
      },
      onError: () => toast.error('Erro ao criar chamado'),
    });
  };

  return (
    <Modal open={open} onClose={resetAndClose} title="Novo Chamado" maxWidth="max-w-2xl">
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          handleSubmit();
        }}
      >
        {submitAttempted && orderedErrors.length > 0 && (
          <div role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2">
            <p className="text-sm font-medium text-foreground">Corrija os campos destacados:</p>
            <ul className="mt-1 list-disc pl-5 text-xs text-muted-foreground">
              {orderedErrors.slice(0, 5).map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => focusField(item.id)}
                    className="text-left underline-offset-2 hover:text-foreground hover:underline"
                  >
                    {item.message}
                  </button>
                </li>
              ))}
              {orderedErrors.length > 5 && (
                <li className="list-none text-muted">
                  …e mais {orderedErrors.length - 5} campo(s) com problema.
                </li>
              )}
            </ul>
          </div>
        )}
        <Select
          label="Cliente *"
          id="field-client"
          options={clientOpts}
          value={form.clientId}
          error={submitAttempted && !form.clientId ? 'Selecione o cliente.' : undefined}
          onChange={(event) => handleClientChange(event.target.value)}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select label="Site" id="field-site" options={siteOpts} value={form.siteId ?? ''} onChange={(event) => handleSiteChange(event.target.value)} disabled={!selectedClient} hint={!selectedClient ? 'Selecione o cliente primeiro' : undefined} />
          <Select label="Agente" options={agentOpts} value={form.agentId ?? ''} onChange={(event) => set('agentId', event.target.value || null)} disabled={!selectedSite} hint={!selectedSite ? 'Selecione o site primeiro' : undefined} />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label="Departamento *"
            id="field-dept"
            options={deptOpts}
            value={selectedDept}
            error={submitAttempted && !selectedDept ? 'Selecione o departamento.' : undefined}
            onChange={(event) => handleDeptChange(event.target.value)}
            hint={!selectedClient ? 'Departamentos globais — escolha o cliente para ver os dele' : undefined}
          />
          {!departments.isLoading && (departments.data?.length ?? 0) === 0 && (
            // Sem nenhum departamento (nem global) não há como abrir chamado:
            // aponta o caminho para criar em vez de deixar um beco sem saída.
            <p className="self-end pb-1 text-xs text-warning">
              Nenhum departamento cadastrado.{' '}
              <button
                type="button"
                onClick={() => navigate('/tickets/departments')}
                className="font-medium text-primary underline-offset-2 hover:underline"
              >
                Criar departamento
              </button>
            </p>
          )}
          {templateOptions.length > 0 ? (
            <Select
              label="Usar template (opcional)"
              options={[
                { value: '', label: 'Nenhum — abrir normalmente' },
                ...templateOptions.map((template) => ({
                  value: template.id,
                  label: template.departmentId
                    ? `${template.title || template.name} · ${departmentNames.get(template.departmentId) ?? 'departamento'}`
                    : template.title || template.name,
                })),
              ]}
              value={selectedTemplateId}
              disabled={!selectedClient}
              hint={
                !selectedClient
                  ? 'Selecione o cliente primeiro'
                  : selectedDept
                    ? 'Templates gerais e deste departamento'
                    : 'Templates gerais — escolha o departamento para ver os vinculados'
              }
              onChange={(event) => {
                const value = event.target.value;
                if (!value) {
                  clearTemplate();
                  return;
                }
                applyTemplate(value);
              }}
            />
          ) : (
            <div className="self-end pb-1">
              {(templatesQuery.data?.length ?? 0) > 0 && (
                <p className="text-xs text-muted">
                  {selectedDept
                    ? 'Nenhum template para este escopo — confira se o template está ativo e vinculado a este cliente/departamento.'
                    : 'Templates gerais: escolha o departamento para ver os vinculados.'}
                </p>
              )}
            </div>
          )}
        </div>
        <Input
          label="Título *"
          id="field-title"
          value={form.title}
          onChange={(event) => set('title', event.target.value)}
          placeholder="Min. 3 caracteres"
          error={submitAttempted && form.title.trim().length < 3 ? 'Informe o título (mínimo 3 caracteres).' : undefined}
        />
        <div>
          <label className="mb-1 block text-sm font-medium text-muted-foreground" htmlFor="field-description">Descrição *</label>
          <textarea
            id="field-description"
            aria-invalid={submitAttempted && form.description.trim().length < 3}
            className={`w-full resize-none rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground placeholder-muted focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary ${submitAttempted && form.description.trim().length < 3 ? 'border-danger/50' : ''}`}
            rows={4}
            placeholder="Descreva o chamado (min. 3 caracteres)"
            value={form.description}
            onChange={(event) => set('description', event.target.value)}
          />
          {submitAttempted && form.description.trim().length < 3 && (
            <p className="mt-1 text-xs text-danger">Descreva o chamado (mínimo 3 caracteres).</p>
          )}
        </div>

        {/* Dynamic custom fields from department schema */}
        {schemaFields.length > 0 && (
          <div className="rounded-lg border border-border bg-surface-light p-4">
            <p className="text-xs font-medium text-muted mb-3">
              Campos do Departamento
            </p>
            <div className="space-y-3">
              {schemaFields.map((field) => (
                <TicketSchemaFieldInput
                  key={field.definitionId}
                  id={`field-schema-${field.definitionId}`}
                  field={field}
                  error={submitAttempted ? customFieldValidation.errorsByField[field.definitionId] : undefined}
                  value={customFieldDrafts[field.definitionId] ?? ''}
                  onChange={(value) =>
                    setCustomFieldDrafts((prev) => ({ ...prev, [field.definitionId]: value }))
                  }
                />
              ))}
            </div>
          </div>
        )}

        {/* Seletor de template movido para a linha do Departamento. */}

        {/* Mini questionário do template selecionado (não são campos do chamado) */}
        {templateQuestions.length > 0 && (
          <div className="rounded-lg border border-dashed border-primary/40 bg-surface-light p-4">
            <p className="mb-1 text-xs font-medium text-muted">Questionário do modelo</p>
            <p className="mb-3 text-xs text-muted">
              Perguntas adicionais do modelo selecionado — as respostas ficam registradas no chamado.
            </p>
            <div className="space-y-3">
              {questionFields.map((field) => (
                <TicketSchemaFieldInput
                  key={field.definitionId}
                  id={`field-question-${field.definitionId}`}
                  field={field}
                  error={submitAttempted ? templateAnswerValidation.errorsByField[field.definitionId] : undefined}
                  value={questionDrafts[field.definitionId] ?? ''}
                  onChange={(value) =>
                    setQuestionDrafts((prev) => ({ ...prev, [field.definitionId]: value }))
                  }
                />
              ))}
            </div>
          </div>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select label="Prioridade" options={priorityOpts} value={form.priority} onChange={(event) => set('priority', event.target.value as TicketPriority)} />
          <Input label="Categoria" value={form.category ?? ''} onChange={(event) => set('category', event.target.value || null)} placeholder="Opcional, ate 100 chars" />
        </div>
        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="ghost" onClick={resetAndClose}>Cancelar</Button>
          <Button type="submit" loading={create.isPending}>Criar Chamado</Button>
        </div>
      </form>
    </Modal>
  );
}