import { formatDateTime, formatDate, formatBytes as formatBytesBase } from '@/utils/format';
import { useCallback, useState, useRef, useEffect, useLayoutEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { MarkdownViewer } from '@/components/ui/MarkdownViewer';
import { useAuth } from '@/auth/AuthContext';
import { getUserIdFromJwt, getUserNameFromJwt } from '@/auth/jwt';
import { AppApprovalScopeType, AutomationTaskActionType } from '@/api';
import {
  useTicket,
  useTicketComments,
  useAddComment,
  useUpdateTicketWorkflow,
  useUpdateTicket,
  useTicketTimeline,
  useSlaDetails,
  useTicketAttachments,
  useAllTicketAttachments,
  usePrepareTicketUpload,
  useCompleteTicketUpload,
  usePrepareCommentUpload,
  useCompleteCommentUpload,
  useDeleteComment,
  useReopenTicket,
  useDeleteTicket,
  useMergeTickets,
  useTickets,
  useTicketRemoteSessions,
  useEndTicketRemoteSession,
  useTicketApprovals,
} from '@/hooks/useTickets';
import { useTicketPresence } from '@/hooks/useTicketPresence';
import { useTicketDetailRealtime } from '@/hooks/useTicketDetailRealtime';
import { openRemoteSessionPopup } from '@/pages/agents/remoteSessionLauncher';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useTicketMacros } from '@/hooks/useSupportProductivity';
import { useAuthorization } from '@/auth/authorization';
import TicketChatHistory from './TicketChatHistory';
import { TicketRunbookPanel } from './TicketRunbookPanel';
import { TicketKnowledgePanel } from './TicketKnowledgePanel';
import { TicketRatingCard } from '@/components/tickets/TicketRatingCard';
import { TicketStateBadge } from '@/components/tickets/TicketStateBadge';
import { WatchersSection } from '@/components/tickets/WatchersSection';
import { TicketAccessLinkPanel } from '@/components/tickets/TicketAccessLinkPanel';
import { TicketAiAssignmentCard } from '@/components/tickets/TicketAiAssignmentCard';
import { TicketFieldsSection } from '@/components/tickets/TicketFieldsSection';
import { TicketRelationsSection } from '@/components/tickets/TicketRelationsSection';
import { TicketWorklogsSection } from '@/components/tickets/TicketWorklogsSection';
import { TicketSubtasksSection } from '@/components/tickets/TicketSubtasksSection';
import { TicketApprovalsSection } from '@/components/tickets/TicketApprovalsSection';
import { RequesterIdentityBadge } from '@/components/tickets/RequesterIdentityBadge';
import { RequesterPickerModal } from '@/components/tickets/RequesterPickerModal';
import { AgentPickerModal } from '@/components/tickets/AgentPickerModal';
import { DepartmentPickerModal } from '@/components/tickets/DepartmentPickerModal';
import { useDepartments } from '@/hooks/useDepartments';
import { useAgentsByClient, useAgentsBySite } from '@/hooks/useAgents';
import { describeSlaPause, hasPausedShift, resolveSlaExpiryDisplay } from './slaDisplay';
import { useTicketAnswers } from '@/hooks/useTicketAnswers';
import { useAutomationTasks } from '@/hooks/useAutomation';
import { useTicketAttachmentSettings } from '@/hooks/useConfigurationApi';
import { useSiteTicketAttachmentSettings, useClientTicketAttachmentSettings } from '@/hooks/useConfigurationApi';
import { useWorkflowStates } from '@/hooks/useWorkflow';
import { useTicketCapabilities } from '@/hooks/useTicketCapabilities';
import { useIamUsers } from '@/hooks/useIdentity';
import { useWheelScrollChaining } from '@/hooks/useWheelScrollChaining';
import { useAgent } from '@/hooks/useAgents';
import {
  useApproveTicketAutomationLink,
  useCreateTicketAutomationLink,
  useRejectTicketAutomationLink,
  useTicketAutomationLinks,
} from '@/hooks/useTicketAutomationLinks';
import {
  useTicketAiDraftKb,
  useTicketAiSummary,
  useTicketAiSuggestReply,
  useTicketAiTriage,
  useTicketExecutiveSummary,
} from '@/hooks/useTicketAi';
import { Icon, Button, Card, CardHeader, Badge, ConfirmDialog, Loading, ErrorDisplay, TextArea, Select, Input, ImageLightbox,
Modal,
PageHeader,
} from '@/components/ui';
import { DetailTabs, type DetailTab } from '@/components/entity/DetailTabs';
import { useIsBelowSm } from '@/hooks/useMediaQuery';
import { ticketsApi } from '@/api';
import type {
  AutomationTaskSummary,
  Ticket,
  TicketAutomationLink,
  TicketAiTriageResponse,
  TicketPriority,
  UserDto,
} from '@/api';
import toast from 'react-hot-toast';
import { getTicketPriorityMeta } from '@/utils/labels';
import { triggerBlobDownload, isImageAttachment, isVideoAttachment } from '@/utils/chatAttachment';
import { upsertCommentPage, type CommentPage } from '@/utils/commentPages';
import { TicketUploadLinksPanel } from './TicketUploadLinksPanel';
import { summarizeAcceptedMimeTypes } from '@/utils/fileAcceptSummary';
import {
  formatRelativeTime,
  groupTimelineByDay,
  TIMELINE_TONE_CLASS,
  timelineMetaFor,
} from '@/utils/ticketTimeline';

type Tab = 'comments' | 'timeline' | 'attachments' | 'automation' | 'ai' | 'chat';

/** Permissões que habilitam iniciar/responder o chat do chamado. */
const TICKET_CHAT_PERMISSIONS = ['supportchat.edit', 'supportchat.*', 'admin.*'];

type CommentSeed = {
  nonce: number;
  content: string;
  isInternal?: boolean;
};

function resolveUserDisplayName(usersById: Map<string, UserDto>, userId: string | null | undefined) {
  if (!userId) return '\u2014';
  const user = usersById.get(userId);
  if (!user) return userId;
  return user.fullName || user.email || user.login || user.id;
}

/**
 * Config efetiva de anexos de chamado: herda Site > Cliente > Servidor.
 * Compartilhada entre o gate da aba e o próprio painel.
 */
function useEffectiveTicketAttachmentSettings(siteId: string | null, clientId: string | null) {
  const siteSettings = useSiteTicketAttachmentSettings(siteId);
  const clientSettings = useClientTicketAttachmentSettings(!siteId ? clientId : null);
  const serverSettings = useTicketAttachmentSettings();

  // IMPORTANTE: nunca use `return` antecipado aqui dentro de um caminho que
  // mude a QUANTIDADE de hooks entre renders. Este hook precisa montar sempre
  // os mesmos tres useQuery; apenas a resolucao do valor e condicional.
  return useMemo(() => {
    if (siteId && siteSettings.data) return { data: siteSettings.data, isLoading: false };
    if (clientId && clientSettings.data) return { data: clientSettings.data, isLoading: false };
    return serverSettings;
  }, [
    siteId,
    clientId,
    siteSettings.data,
    clientSettings.data,
    serverSettings,
  ]);
}

export default function TicketDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const isMobileViewport = useIsBelowSm();
  const { session } = useAuth();
  const ticket   = useTicket(id!);
  const comments = useTicketComments(id!, { cursor: undefined });
  const states   = useWorkflowStates();

  // O que ESTE usuário pode fazer neste chamado — decidido pelo backend.
  // Antes não havia gate nenhum: o botão de alterar estado (que fecha o
  // chamado) aparecia para qualquer pessoa, inclusive de outro departamento.
  // Enquanto carrega, as capacidades são negadas (fail-closed).
  const { capabilities, isLoading: capabilitiesLoading } = useTicketCapabilities(id);
  const iamUsers = useIamUsers();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const hasCommentHash = location.hash.startsWith('#comment-');
  const defaultTab: Tab = capabilities.canTreat ? 'ai' : 'comments';
  const isValidTab = (value: string | null): value is Tab =>
    value === 'comments' ||
    value === 'timeline' ||
    value === 'attachments' ||
    value === 'automation' ||
    value === 'ai' ||
    value === 'chat';
  const resolvedRawTab: Tab | null = isValidTab(rawTab)
    ? rawTab === 'ai' && !capabilitiesLoading && !capabilities.canTreat
      ? 'comments'
      : rawTab
    : null;
  const tab: Tab = hasCommentHash ? 'comments' : (resolvedRawTab ?? defaultTab);
  const setTab = useCallback(
    (nextTab: Tab) => {
      if (location.hash.startsWith('#comment-')) {
        const next = new URLSearchParams(searchParams);
        if (nextTab === defaultTab) next.delete('tab');
        else next.set('tab', nextTab);
        const nextSearch = next.toString();
        navigate({ search: nextSearch ? `?${nextSearch}` : '', hash: '' }, { replace: true });
        return;
      }
      setSearchParams(
        prev => {
          const next = new URLSearchParams(prev);
          if (nextTab === defaultTab) next.delete('tab');
          else next.set('tab', nextTab);
          return next;
        },
        { replace: true },
      );
    },
    [defaultTab, location.hash, navigate, searchParams, setSearchParams],
  );
  const [commentSeed, setCommentSeed] = useState<CommentSeed | null>(null);
  const iamUsersData = useMemo(
    () => (Array.isArray(iamUsers.data) ? iamUsers.data : []),
    [iamUsers.data],
  );
  const iamUsersById = useMemo(
    () => new Map<string, UserDto>(iamUsersData.map((user) => [user.id, user])),
    [iamUsersData],
  );
  const currentUserId = useMemo(
    () => getUserIdFromJwt(session.accessToken),
    [session.accessToken],
  );
  // "Próprio" na conversa do chamado: o autor do comentário é o LOGIN do
  // usuário. Fonte primária é o claim unique_name do JWT; sem ele (token sem
  // login), cai para o login do usuário na lista do IAM.
  const currentUserLogin = useMemo(() => {
    const fromToken = getUserNameFromJwt(session.accessToken);
    if (fromToken) return fromToken.trim().toLowerCase();

    const fromIam = currentUserId
      ? iamUsersById.get(currentUserId)?.login
      : undefined;
    return (fromIam ?? '').trim().toLowerCase();
  }, [session.accessToken, currentUserId, iamUsersById]);

  // Hook chamado antes dos returns condicionais (usa dados do ticket quando disponíveis).
  const otherViewers = useTicketPresence(id);
  const approvalsSummary = useTicketApprovals(id ?? '');
  useTicketDetailRealtime(id, {
    clientId: ticket.data?.clientId ?? null,
    siteId: ticket.data?.siteId ?? null,
  });
  const attachmentSettings = useEffectiveTicketAttachmentSettings(
    ticket.data?.siteId ?? null,
    ticket.data?.clientId ?? null,
  );

  const attachmentsEnabled = attachmentSettings.data?.enabled !== false;

  // Chat do chamado: só o atendente com permissão de edição pode iniciar/responder.
  const authz = useAuthorization();
  const canManageChat = authz.hasAnyPermission(TICKET_CHAT_PERMISSIONS);

  // Effect registrado ANTES dos returns condicionais: chamá-lo depois do
  // "if (ticket.isLoading) return" mudava a ORDEM de hooks entre o render de
  // loading e o render com dados, disparando
  // "Rendered more hooks than during the previous render".
  // Se os anexos forem desabilitados com a aba aberta, volta para comentários
  // (senão o conteúdo mostra CommentsPanel sem nenhuma aba ativa).
  useEffect(() => {
    if (!attachmentsEnabled && tab === 'attachments') {
      setTab('comments');
    }
  }, [attachmentsEnabled, tab, setTab]);

  if (ticket.isLoading || (capabilitiesLoading && !isValidTab(rawTab) && !hasCommentHash)) return <Loading />;
  if (ticket.isError || !ticket.data) return <ErrorDisplay onRetry={() => ticket.refetch()} />;

  const t = ticket.data;
  const p = getTicketPriorityMeta(t.priority);
  const currentUserName = currentUserId
    ? resolveUserDisplayName(iamUsersById, currentUserId)
    : 'Portal';
  const currentState = states.data?.find(s => s.id === t.workflowStateId);
  const assignedUser = t.assignedToUserId ? iamUsersById.get(t.assignedToUserId) : undefined;
  const assignedDisplayName = t.assignedToUserId && iamUsers.isLoading
    ? 'Carregando usuario...'
    : resolveUserDisplayName(iamUsersById, t.assignedToUserId);
  const assignedEmail =
    assignedUser?.email && assignedUser.email !== assignedDisplayName ? assignedUser.email : null;
  const isClosedTicket = Boolean(t.closedAt) || currentState?.isFinal === true;

  return (
    <div className="space-y-6">
      {/* Header */}
      <PageHeader
        title={t.title}
        description={`Criado em ${formatDate(t.createdAt)}${t.closedAt ? ` · Encerrado em ${formatDate(t.closedAt)}` : ''}`}
        onBack={() => navigate('/tickets')}
      >
        {(approvalsSummary.data?.pendingCount ?? 0) > 0 && (
          <Badge color="warning">
            <Icon name="verified_user" className="mr-1 inline h-3.5 w-3.5" />
            Aprovação ({approvalsSummary.data!.pendingCount})
          </Badge>
        )}
        {otherViewers.length > 0 && (
          <span title={otherViewers.map(v => v.displayName).join(', ')}>
            <Badge color="warning">
              <Icon name="visibility" className="mr-1 inline h-3.5 w-3.5" />
              {otherViewers.length === 1
                ? `${otherViewers[0].displayName} visualizando`
                : `${otherViewers[0].displayName} +${otherViewers.length - 1}`}
            </Badge>
          </span>
        )}
      </PageHeader>

      {isMobileViewport && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface p-3 text-xs lg:hidden">
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="truncate text-muted">
              Responsável: <span className="font-medium text-foreground">{assignedDisplayName ?? 'Não atribuído'}</span>
            </p>
            <p className="truncate text-muted">
              Categoria: <span className="font-medium text-foreground">{t.category ?? '—'}</span>
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              document.getElementById('ticket-detail-sidebar')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          >
            Ver detalhes / SLA
          </Button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Main content */}
        <div className="min-w-0 space-y-6 lg:col-span-2">
          {/* Solicitação original: descrição + abertura (template/respostas).
              Somente leitura: depois de aberto, o pedido não é editado; a evolução
              acontece nos comentários e na timeline. */}
          <Card>
            <CardHeader
              title="Chamado"
              subtitle="Solicitação original — somente leitura"
            />
            <div className="space-y-5">
              <section>
                <h4 className="text-xs font-medium uppercase tracking-wider text-muted">
                  Descrição
                </h4>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm text-foreground">
                  {t.description?.trim() ? t.description : 'Sem descrição informada.'}
                </p>
              </section>

              <TicketOpeningSection ticket={t} />
            </div>
          </Card>

          {/* Tabs: Comments / Timeline / Attachments / Automation / AI / Chat */}
          <Card padding={false}>
            <div className="px-3 pt-1">
              <DetailTabs
                tabs={[
                  ...(capabilities.canTreat
                    ? [{ id: 'ai', label: 'IA', icon: 'smart_toy' } satisfies DetailTab<Tab>]
                    : []),
                  { id: 'comments', label: 'Comentários', icon: 'chat', badge: comments.data?.items?.length ?? 0 },
                  { id: 'timeline', label: 'Timeline', icon: 'monitoring' },
                  ...(attachmentsEnabled
                    ? [{ id: 'attachments', label: 'Anexos', icon: 'attach_file' } satisfies DetailTab<Tab>]
                    : []),
                  { id: 'automation', label: 'Automação', icon: 'build' },
                  { id: 'chat', label: 'Chat', icon: 'desktop_windows' },
                ]}
                active={tab}
                onChange={setTab}
                ariaLabel="Seções do chamado"
                panelIdPrefix="ticket-detail-tabs"
              />
            </div>
            <div
              id="ticket-detail-tabs-panel"
              role="tabpanel"
              aria-labelledby={`ticket-detail-tabs-tab-${tab}`}
              className="p-3 sm:p-4"
            >
              {tab === 'comments' ? (
                <CommentsPanel
                  ticketId={id!}
                  clientId={t.clientId}
                  siteId={t.siteId}
                  clientName=""
                  currentUserName={currentUserName}
                  capabilities={capabilities}
                  draftSeed={commentSeed}
                  onDraftSeedConsumed={(nonce) =>
                    setCommentSeed((prev) => (prev?.nonce === nonce ? null : prev))
                  }
                  currentUserLogin={currentUserLogin}
                  onOpenAttachments={() => setTab('attachments')}
                />
              ) : tab === 'timeline' ? (
                <TimelinePanel
                  ticketId={id!}
                  onOpenComments={() => setTab('comments')}
                  onOpenChat={() => setTab('chat')}
                />
              ) : tab === 'automation' ? (
                <AutomationLinksPanel
                  ticketId={id!}
                  clientId={t.clientId}
                  siteId={t.siteId}
                  agentId={t.agentId}
                />
              ) : tab === 'ai' && capabilitiesLoading ? (
                <Loading />
              ) : tab === 'ai' && capabilities.canTreat ? (
                <TicketAiPanel
                  ticket={t}
                  commentsCount={comments.data?.items?.length ?? 0}
                  onUseInternalNote={(content) => {
                    setCommentSeed({
                      nonce: Date.now(),
                      content,
                      isInternal: true,
                    });
                    setTab('comments');
                    toast.success('Resumo enviado para o rascunho como nota interna.');
                  }}
                  onOpenComments={() => setTab('comments')}
                />
              ) : tab === 'chat' ? (
                // Lista + histórico (somente leitura): a conversa ao vivo fica
                // na janela separada, para sobreviver à navegação do atendente.
                <TicketChatHistory
                  ticketId={id!}
                  agentId={t.agentId}
                  clientId={t.clientId}
                  siteId={t.siteId}
                  canManage={canManageChat}
                />
              ) : attachmentsEnabled ? (
                <AttachmentsPanel
                  ticketId={id!}
                  siteId={t.siteId}
                  clientId={t.clientId}
                  uploadedBy={currentUserName}
                  defaultRecipientEmail={t.requesterUserId ? iamUsersById.get(t.requesterUserId)?.email ?? null : null}
                />
              ) : (
                <CommentsPanel
                  ticketId={id!}
                  capabilities={capabilities}
                  draftSeed={commentSeed}
                  onDraftSeedConsumed={(nonce) =>
                    setCommentSeed((prev) => (prev?.nonce === nonce ? null : prev))
                  }
                  currentUserLogin={currentUserLogin}
                  onOpenAttachments={() => setTab('attachments')}
                />
              )}
            </div>
          </Card>
        </div>

        {/* Sidebar */}
        <div id="ticket-detail-sidebar" className="min-w-0 space-y-4">
          {/* CSAT primeiro; o card só aparece depois do encerramento. */}
          <TicketRatingCard
            ticket={t}
            currentUserId={currentUserId}
            requesterName={resolveUserDisplayName(iamUsersById, t.requesterUserId)}
          />
          <TicketSummaryPanel
            ticketId={id!}
            ticketTitle={t.title}
            ticketDescription={t.description}
            knowledgeComments={comments.data?.items}
            category={t.category}
            priorityLabel={p.label}
            priorityColor={p.color}
            assignedDisplayName={assignedDisplayName}
            assignedEmail={assignedEmail}
            assignedToUserId={t.assignedToUserId}
            departmentId={t.departmentId}
            requesterUserId={t.requesterUserId ?? null}
            requesterClientUserId={t.requesterClientUserId ?? null}
            requesterClientUserName={t.requesterClientUserName ?? null}
            requesterClientUserEmail={t.requesterClientUserEmail ?? null}
            requesterAuthMethod={t.requesterAuthMethod ?? null}
            agentId={t.agentId}
            clientId={t.clientId}
            siteId={t.siteId}
            currentUserId={currentUserId}
            updatedAt={t.updatedAt}
            closedAt={t.closedAt}
            templateName={t.templateName}
            currentStateId={t.workflowStateId}
            isClosed={isClosedTicket}
            isRefreshing={ticket.isFetching || comments.isFetching}
            onRefresh={() => {
              void ticket.refetch();
              void comments.refetch();
            }}
          />
        </div>
      </div>
    </div>
  );
}

function normalizeTicketPriority(value: unknown): TicketPriority | null {
  if (value === 'Low' || value === 'Medium' || value === 'High' || value === 'Critical') {
    return value;
  }

  return null;
}

function normalizeTicketAiText(value: unknown): string | null {
  if (typeof value !== 'string') return null;

  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function extractJsonPayload(raw: string) {
  const trimmed = raw.trim();
  const withoutFence = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const firstBrace = withoutFence.indexOf('{');
  const lastBrace = withoutFence.lastIndexOf('}');

  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return withoutFence.slice(firstBrace, lastBrace + 1);
  }

  return withoutFence;
}

function parseTicketAiTriageSuggestion(raw: string | null | undefined) {
  if (!raw) return null;

  try {
    const parsed = JSON.parse(extractJsonPayload(raw)) as Record<string, unknown>;

    return {
      category: normalizeTicketAiText(parsed.category),
      priority: normalizeTicketPriority(parsed.priority),
      department: normalizeTicketAiText(parsed.department),
      reasoning: normalizeTicketAiText(parsed.reasoning),
      raw: parsed,
    };
  } catch {
    return null;
  }
}

async function copyTextToClipboard(text: string, successMessage: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(successMessage);
  } catch {
    toast.error('Não foi possível copiar o texto.');
  }
}

function formatSummaryAgeLabel(generatedAtUtc: string | null | undefined): string | null {
  if (!generatedAtUtc) return null;
  const ms = Date.now() - new Date(generatedAtUtc).getTime();
  if (!Number.isFinite(ms)) return null;
  const mins = Math.max(0, Math.floor(ms / 60_000));
  if (mins < 60) return `Atualizado há ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Atualizado há ${hours} h`;
  return `Atualizado em ${formatDateTime(generatedAtUtc)}`;
}

function TicketAiMetadata({
  data,
}: {
  data: TicketAiTriageResponse;
}) {
  return (
    <p className="mt-2 text-[11px] text-muted">
      Modelo {data.model ?? 'desconhecido'}  {data.tokensUsed} tokens
    </p>
  );
}

function TicketAiPanel({
  ticket,
  commentsCount,
  onUseInternalNote,
  onOpenComments,
}: {
  ticket: Ticket;
  commentsCount: number;
  onUseInternalNote: (content: string) => void;
  onOpenComments: () => void;
}) {
  const executiveSummary = useTicketExecutiveSummary(ticket.id);
  const regenerateSummary = useTicketAiSummary(ticket.id);
  const triage = useTicketAiTriage(ticket.id);
  const draftKb = useTicketAiDraftKb(ticket.id);
  const updateTicket = useUpdateTicket();

  const execData = executiveSummary.data;
  const freshAgeLabel =
    execData?.generatedAtUtc && !execData.isStale && execData.status === 'ready'
      ? formatSummaryAgeLabel(execData.generatedAtUtc)
      : null;

  const handleRegenerateSummary = () => {
    regenerateSummary.mutate(
      { id: ticket.id, force: true },
      {
        onError: (error) => {
          toast.error(
            error instanceof Error ? error.message : 'Erro ao gerar resumo executivo.',
          );
        },
      },
    );
  };

  const parsedTriage = useMemo(
    () => parseTicketAiTriageSuggestion(triage.data?.suggestion),
    [triage.data?.suggestion],
  );

  const handleApplyTriage = () => {
    const nextCategory = parsedTriage?.category ?? ticket.category;
    const nextPriority = parsedTriage?.priority ?? ticket.priority;

    if (nextCategory === ticket.category && nextPriority === ticket.priority) {
      toast.error('A triagem não trouxe categoria ou prioridade aplicáveis.');
      return;
    }

    updateTicket.mutate(
      {
        id: ticket.id,
        data: {
          title: ticket.title,
          description: ticket.description,
          priority: nextPriority,
          category: nextCategory,
          assignedToUserId: ticket.assignedToUserId,
        },
      },
      {
        onSuccess: () => {
          toast.success('Categoria e prioridade atualizadas com base na triagem.');
        },
        onError: (error) => {
          toast.error(
            error instanceof Error
              ? error.message
              : 'Não foi possível aplicar a triagem ao ticket.',
          );
        },
      },
    );
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-surface-light p-4 text-sm text-muted-foreground">
        <p className="font-medium text-foreground">Assistente de IA do ticket</p>
        <p className="mt-1 text-muted">
          Consolida automaticamente o resumo executivo, sugere triagem em um clique e gera rascunhos de Base de Conhecimento. A sugestão de resposta ao solicitante fica disponível diretamente na aba Comentários.
        </p>
      </div>

      {/* Card 1: Resumo executivo automático */}
      <div className="rounded-xl border border-border bg-surface-light p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Resumo executivo</h3>
            <p className="text-xs text-muted">
              Consolida problema, ações realizadas, pendências e status atual para consulta rápida.
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={handleRegenerateSummary}
            loading={regenerateSummary.isPending}
          >
            <Icon name="refresh" className="h-4 w-4" />{' '}
            {execData?.summary ? 'Regerar' : 'Gerar resumo'}
          </Button>
        </div>

        {execData && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {execData.status === 'blocked_injection' && (
              <Badge color="danger">Bloqueado por prompt injection</Badge>
            )}
            {execData.ragReady && (
              <Badge color="success">Resumo de fechamento (RAG)</Badge>
            )}
            {execData.isStale && execData.newCommentsSinceSummary > 0 && (
              <Badge color="warning">
                Desatualizado — {execData.newCommentsSinceSummary} novo(s) comentário(s)
              </Badge>
            )}
            {execData.isStale && execData.newCommentsSinceSummary <= 0 && (
              <Badge color="warning">Desatualizado</Badge>
            )}
            {(execData.status === 'pending' || execData.status === 'processing') && (
              <>
                <Badge color="accent">Atualização agendada</Badge>
                {execData.nextScheduledAtUtc && (
                  <span className="text-[11px] text-muted">
                    Previsto para {formatDateTime(execData.nextScheduledAtUtc)}
                  </span>
                )}
              </>
            )}
            {freshAgeLabel && (
              <Badge color="slate">{freshAgeLabel}</Badge>
            )}
          </div>
        )}

        {executiveSummary.isLoading ? (
          <div className="mt-4">
            <Loading message="Carregando resumo executivo..." />
          </div>
        ) : executiveSummary.isError ? (
          <div className="mt-4 rounded-lg border border-danger/30 bg-danger/10 p-4 text-sm text-danger">
            <p className="font-medium">Não foi possível carregar o resumo executivo.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => void executiveSummary.refetch()}>
                Tentar novamente
              </Button>
            </div>
          </div>
        ) : execData?.status === 'blocked_injection' ? (
          <div className="mt-4 rounded-lg border border-danger/30 bg-danger/10 p-4 text-sm text-danger">
            <p className="font-medium">Geração bloqueada por segurança</p>
            <p className="mt-1 text-xs opacity-90">
              Foram detectados padrões suspeitos de prompt injection no conteúdo deste chamado. O LLM não foi acionado.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" onClick={onOpenComments}>
                Responder nos Comentários ({commentsCount})
              </Button>
            </div>
          </div>
        ) : execData?.summary ? (
          <div className="mt-4 space-y-3">
            {execData.status === 'failed' && (
              <div className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
                A última tentativa automática de atualização falhou. Exibindo o último resumo salvo; clique em <strong>Regerar</strong> para tentar novamente.
              </div>
            )}
            <div className="rounded-lg border border-border bg-surface p-4">
              <MarkdownViewer source={execData.summary} />
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    void copyTextToClipboard(
                      execData.summary ?? '',
                      'Resumo copiado para a área de transferência.',
                    )
                  }
                >
                  <Icon name="content_copy" className="h-4 w-4" /> Copiar
                </Button>
                {execData.includesInternalNotes && (
                  <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                    Contém notas internas — uso interno
                  </span>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => onUseInternalNote(execData.summary ?? '')}
                >
                  <Icon name="lock" className="h-4 w-4" /> Salvar como nota interna
                </Button>
                <Button
                  size="sm"
                  onClick={onOpenComments}
                >
                  <Icon name="chat" className="h-4 w-4" /> Responder nos Comentários ({commentsCount})
                </Button>
              </div>
              <p className="mt-2 text-[11px] text-muted">
                Modelo {execData.modelVersion ?? 'desconhecido'} • {execData.tokensUsed} tokens
              </p>
            </div>
          </div>
        ) : execData?.status === 'failed' ? (
          <div className="mt-4 rounded-lg border border-danger/30 bg-danger/10 p-4 text-sm text-danger">
            <p className="font-medium">Falha ao gerar o resumo executivo.</p>
            <p className="mt-1 text-xs opacity-90">
              A geração automática falhou na última tentativa. Tente regerar manualmente.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" onClick={onOpenComments}>
                Responder nos Comentários ({commentsCount})
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-4 rounded-lg border border-dashed border-border bg-surface p-4 text-sm text-muted">
            <p>
              {execData?.autoEnabled
                ? execData.status === 'pending' || execData.status === 'processing'
                  ? 'Resumo executivo agendado para geração automática em segundo plano.'
                  : 'Ainda não há resumo executivo gerado. O resumo automático é disparado conforme o limite de atividade configurado ou ao encerrar o chamado.'
                : 'Ainda não há resumo executivo gerado para este chamado.'}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" onClick={onOpenComments}>
                Responder nos Comentários ({commentsCount})
              </Button>
            </div>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-border bg-surface-light p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Triagem automática</h3>
            <p className="text-xs text-muted">
              Sugere categoria, prioridade e departamento para o chamado.
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              triage.mutate(ticket.id, {
                onError: (error) => {
                  toast.error(
                    error instanceof Error ? error.message : 'Erro ao gerar triagem.',
                  );
                },
              })
            }
            loading={triage.isPending}
          >
            Gerar triagem
          </Button>
        </div>

        {triage.data && (
          <div className="mt-4 rounded-lg border border-border bg-surface-light p-4">
            {parsedTriage ? (
              <>
                <div className="flex flex-wrap gap-2">
                  {parsedTriage.priority && (
                    <Badge color={getTicketPriorityMeta(parsedTriage.priority).color}>
                      {getTicketPriorityMeta(parsedTriage.priority).label}
                    </Badge>
                  )}
                  {parsedTriage.category && (
                    <Badge color="accent">Categoria: {parsedTriage.category}</Badge>
                  )}
                  {parsedTriage.department && (
                    <Badge color="slate">Depto sugerido: {parsedTriage.department}</Badge>
                  )}
                </div>

                {parsedTriage.reasoning && (
                  <div className="mt-3">
                    <MarkdownViewer source={parsedTriage.reasoning} />
                  </div>
                )}

                {parsedTriage.department && (
                  <p className="mt-3 text-xs text-muted">
                    Departamento sugerido: use a linha "Departamento" do Resumo geral para transferir o chamado.
                  </p>
                )}

                <div className="mt-4 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    onClick={handleApplyTriage}
                    loading={updateTicket.isPending}
                  >
                    Aplicar categoria e prioridade
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      void copyTextToClipboard(
                        triage.data?.suggestion ?? '',
                        'Saída da triagem copiada para a área de transferência.',
                      )
                    }
                  >
                    <Icon name="content_copy" className="h-4 w-4" /> Copiar saida
                  </Button>
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                   A IA retornou uma saída não estruturada. O conteúdo bruto continua disponível abaixo.
                </p>
                <div className="rounded-lg border border-border bg-surface p-3">
                  <MarkdownViewer source={triage.data.suggestion} />
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    void copyTextToClipboard(
                      triage.data?.suggestion ?? '',
                      'Saída da triagem copiada para a área de transferência.',
                    )
                  }
                >
                  <Icon name="content_copy" className="h-4 w-4" /> Copiar saida
                </Button>
              </div>
            )}

            <TicketAiMetadata data={triage.data} />
          </div>
        )}
      </div>

      <div className="rounded-xl border border-border bg-surface-light p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Artigo de Base de Conhecimento (KB)</h3>
            <p className="text-xs text-muted">
              Gera um rascunho em Markdown anonimizado a partir da resolução deste chamado.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              loading={draftKb.isPending && !draftKb.variables?.persist}
              disabled={draftKb.isPending}
              onClick={() =>
                draftKb.mutate(
                  { id: ticket.id, persist: false },
                  {
                    onSuccess: () => toast.success('Prévia do artigo gerada.'),
                    onError: (err) => toast.error(err instanceof Error && err.message ? err.message : 'Erro ao gerar rascunho de KB.'),
                  },
                )
              }
            >
              Gerar prévia
            </Button>
            <Button
              size="sm"
              loading={draftKb.isPending && Boolean(draftKb.variables?.persist)}
              disabled={draftKb.isPending}
              onClick={() =>
                draftKb.mutate(
                  { id: ticket.id, persist: true },
                  {
                    onSuccess: () => toast.success('Rascunho salvo na Base de Conhecimento!'),
                    onError: (err) => toast.error(err instanceof Error && err.message ? err.message : 'Erro ao salvar rascunho na KB.'),
                  },
                )
              }
            >
              Salvar rascunho na Base
            </Button>
          </div>
        </div>
        {draftKb.data?.content && (
          <div className="mt-4 rounded-lg border border-border bg-surface p-4">
            <MarkdownViewer source={draftKb.data.content} />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  void copyTextToClipboard(
                    draftKb.data?.content ?? '',
                    'Rascunho copiado para a área de transferência.',
                  )
                }
              >
                <Icon name="content_copy" className="h-4 w-4" /> Copiar Markdown
              </Button>
              <Link to="/knowledge" className="text-xs font-medium text-primary hover:underline">
                Abrir Base de Conhecimento →
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function normalizeAutomationActionType(value: unknown): AutomationTaskActionType {
  if (typeof value === 'number') return value as AutomationTaskActionType;

  if (typeof value === 'string') {
    const numeric = Number(value);
    if (!Number.isNaN(numeric)) return numeric as AutomationTaskActionType;
    if (value === 'InstallPackage') return AutomationTaskActionType.InstallPackage;
    if (value === 'UpdatePackage') return AutomationTaskActionType.UpdatePackage;
    if (value === 'RunScript') return AutomationTaskActionType.RunScript;
    if (value === 'CustomCommand') return AutomationTaskActionType.CustomCommand;
    if (value === 'RemovePackage') return AutomationTaskActionType.RemovePackage;
    if (value === 'UpdateOrInstallPackage') return AutomationTaskActionType.UpdateOrInstallPackage;
  }

  return AutomationTaskActionType.RunScript;
}

function getAutomationActionLabel(value: unknown) {
  switch (normalizeAutomationActionType(value)) {
    case AutomationTaskActionType.InstallPackage:
      return 'Instalar pacote';
    case AutomationTaskActionType.UpdatePackage:
      return 'Atualizar pacote';
    case AutomationTaskActionType.RunScript:
      return 'Executar script';
    case AutomationTaskActionType.CustomCommand:
      return 'Comando customizado';
    case AutomationTaskActionType.RemovePackage:
      return 'Remover pacote';
    case AutomationTaskActionType.UpdateOrInstallPackage:
      return 'Atualizar ou instalar';
    default:
      return 'Automação';
  }
}

function normalizeApprovalScopeType(value: unknown): AppApprovalScopeType {
  if (typeof value === 'number') return value as AppApprovalScopeType;

  if (typeof value === 'string') {
    const numeric = Number(value);
    if (!Number.isNaN(numeric)) return numeric as AppApprovalScopeType;
    if (value === 'Global') return AppApprovalScopeType.Global;
    if (value === 'Client') return AppApprovalScopeType.Client;
    if (value === 'Site') return AppApprovalScopeType.Site;
    if (value === 'Agent') return AppApprovalScopeType.Agent;
  }

  return AppApprovalScopeType.Global;
}

function getAutomationScopeLabel(value: unknown) {
  switch (normalizeApprovalScopeType(value)) {
    case AppApprovalScopeType.Global:
      return 'Global';
    case AppApprovalScopeType.Client:
      return 'Cliente';
    case AppApprovalScopeType.Site:
      return 'Site';
    case AppApprovalScopeType.Agent:
      return 'Agent';
    default:
      return 'Desconhecido';
  }
}

function isTaskRelevantToTicket(
  task: AutomationTaskSummary,
  ticket: { clientId: string; siteId: string | null; agentId: string | null },
) {
  switch (normalizeApprovalScopeType(task.scopeType)) {
    case AppApprovalScopeType.Global:
      return true;
    case AppApprovalScopeType.Client:
      return task.scopeId === ticket.clientId;
    case AppApprovalScopeType.Site:
      return !!ticket.siteId && task.scopeId === ticket.siteId;
    case AppApprovalScopeType.Agent:
      return !!ticket.agentId && task.scopeId === ticket.agentId;
    default:
      return false;
  }
}

function getAutomationStatusTone(statusLabel: string) {
  const normalized = statusLabel.trim().toLowerCase();
  if (normalized === 'approved') return 'success' as const;
  if (normalized === 'rejected') return 'danger' as const;
  if (normalized === 'pending') return 'warning' as const;
  return 'slate' as const;
}

function isPendingAutomationLink(link: TicketAutomationLink) {
  return link.statusLabel.trim().toLowerCase() === 'pending';
}

function AutomationLinksPanel({
  ticketId,
  clientId,
  siteId,
  agentId,
}: {
  ticketId: string;
  clientId: string;
  siteId: string | null;
  agentId: string | null;
}) {
  const { session } = useAuth();
  const linksQuery = useTicketAutomationLinks(ticketId);
  const tasksQuery = useAutomationTasks({ activeOnly: true, limit: 200 });
  const createLink = useCreateTicketAutomationLink();
  const approveLink = useApproveTicketAutomationLink();
  const rejectLink = useRejectTicketAutomationLink();
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [requestNote, setRequestNote] = useState('');
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  const currentUserId = useMemo(
    () => getUserIdFromJwt(session.accessToken),
    [session.accessToken],
  );

  const taskItems = tasksQuery.data?.items ?? [];
  const linkItems = useMemo(
    () =>
      [...(linksQuery.data ?? [])].sort(
        (left, right) =>
          new Date(right.requestedAt).getTime() - new Date(left.requestedAt).getTime(),
      ),
    [linksQuery.data],
  );

  const taskMap = useMemo(
    () => new Map(taskItems.map((task) => [task.id, task])),
    [taskItems],
  );

  const matchingTasks = useMemo(
    () =>
      taskItems.filter((task) =>
        isTaskRelevantToTicket(task, { clientId, siteId, agentId }),
      ),
    [agentId, clientId, siteId, taskItems],
  );

  const availableTasks = matchingTasks.length > 0 ? matchingTasks : taskItems;
  const usingFallbackTasks = matchingTasks.length === 0 && taskItems.length > 0;

  const taskOptions = [
    {
      value: '',
      label:
        tasksQuery.isLoading
          ? 'Carregando tarefas...'
          : availableTasks.length === 0
            ? 'Nenhuma tarefa ativa disponível'
            : 'Selecione uma tarefa',
    },
    ...availableTasks.map((task) => ({
      value: task.id,
      label: `${task.name}  ${getAutomationScopeLabel(task.scopeType)}`,
    })),
  ];

  const handleCreateLink = () => {
    if (!selectedTaskId) return;

    createLink.mutate(
      {
        ticketId,
        data: {
          automationTaskDefinitionId: selectedTaskId,
          requestedBy: currentUserId ?? 'portal',
          note: requestNote.trim() || null,
        },
      },
      {
        onSuccess: () => {
          setSelectedTaskId('');
          setRequestNote('');
           toast.success('Solicitação de automação vinculada ao ticket.');
         },
         onError: (error) => {
           toast.error(
             error instanceof Error
               ? error.message
               : 'Não foi possível vincular a automação.',
          );
        },
      },
    );
  };

  const handleReviewLink = (
    link: TicketAutomationLink,
    action: 'approve' | 'reject',
  ) => {
    const mutation = action === 'approve' ? approveLink : rejectLink;

    mutation.mutate(
      {
        ticketId,
        linkId: link.id,
        data: {
          reviewedBy: currentUserId ?? 'portal',
          note: reviewNotes[link.id]?.trim() || null,
        },
      },
      {
        onSuccess: () => {
          setReviewNotes((current) => ({ ...current, [link.id]: '' }));
          toast.success(
            action === 'approve'
              ? 'Automação aprovada com sucesso.'
               : 'Automação rejeitada com sucesso.',
          );
        },
        onError: (error) => {
          toast.error(
            error instanceof Error
              ? error.message
              : 'Não foi possível revisar a automação.',
          );
        },
      },
    );
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-surface-light p-4">
        <div className="mb-3 flex items-center gap-2">
          <Icon name="build" className="h-4 w-4 text-muted" />
          <div>
            <h3 className="text-sm font-semibold text-foreground">Solicitar automação</h3>
             <p className="text-xs text-muted">
               Vincule uma tarefa ativa ao ticket e deixe a revisão pendente quando necessário.
            </p>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Select
            label="Tarefa"
            options={taskOptions}
            value={selectedTaskId}
            onChange={(event) => setSelectedTaskId(event.target.value)}
            disabled={tasksQuery.isLoading || availableTasks.length === 0}
          />
          <Input
            label="Nota"
            value={requestNote}
            onChange={(event) => setRequestNote(event.target.value)}
            placeholder="Opcional: contexto da solicitação"
          />
        </div>

        {usingFallbackTasks && (
          <p className="mt-3 text-xs text-muted">
            Nenhuma tarefa aderente ao escopo do ticket foi encontrada; exibindo o catálogo ativo completo.
          </p>
        )}

        {tasksQuery.isError && (
          <p className="mt-3 text-sm text-danger">
            Não foi possível carregar as tarefas de automação ativas.
          </p>
        )}

        <div className="mt-4 flex justify-end">
          <Button
            size="sm"
            onClick={handleCreateLink}
            loading={createLink.isPending}
            disabled={!selectedTaskId}
          >
            <Icon name="build" className="h-4 w-4" /> Vincular automação
          </Button>
        </div>
      </div>

      <div className="space-y-3">
        {linksQuery.isLoading ? (
          <Loading />
        ) : linksQuery.isError ? (
          <p className="text-sm text-danger">Erro ao carregar vinculações de automação.</p>
         ) : linkItems.length === 0 ? (
           <p className="py-6 text-center text-sm text-muted">
             Nenhuma automação vinculada a este ticket.
          </p>
        ) : (
          linkItems.map((link) => {
            const task = taskMap.get(link.automationTaskDefinitionId);
            const isPending = isPendingAutomationLink(link);

            return (
              <div key={link.id} className="rounded-xl border border-border bg-surface-light p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-medium text-foreground">
                        {task?.name ?? link.automationTaskDefinitionId}
                      </p>
                      <Badge color={getAutomationStatusTone(link.statusLabel)}>
                        {link.statusLabel}
                      </Badge>
                      {task && (
                        <Badge color="slate">{getAutomationActionLabel(task.actionType)}</Badge>
                      )}
                      {task && (
                        <Badge color={task.requiresApproval ? 'warning' : 'accent'}>
                          {task.requiresApproval ? 'Notifica o usuário' : 'Execução direta'}
                        </Badge>
                      )}
                    </div>

                    {task?.description && (
                      <p className="mt-1 text-xs text-muted">{task.description}</p>
                    )}

                    <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-muted">
                      <span>Escopo: {task ? getAutomationScopeLabel(task.scopeType) : 'Desconhecido'}</span>
                      <span>Solicitado em {formatDateTime(link.requestedAt)}</span>
                      {link.requestedBy && <span>por {link.requestedBy}</span>}
                      {task?.lastUpdatedAt && (
                        <span>Tarefa atualizada em {formatDateTime(task.lastUpdatedAt)}</span>
                      )}
                    </div>

                    {link.note && (
                      <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
                        {link.note}
                      </p>
                    )}

                    {link.reviewedAt && (
                      <p className="mt-2 text-[11px] text-muted">
                        Revisado em {formatDateTime(link.reviewedAt)}
                        {link.reviewedBy ? ` por ${link.reviewedBy}` : ''}
                      </p>
                    )}
                  </div>
                </div>

                {isPending && (
                  <div className="mt-4 space-y-3 border-t border-border pt-3">
                    <Input
                      label="Nota da revisao"
                      value={reviewNotes[link.id] ?? ''}
                      onChange={(event) =>
                        setReviewNotes((current) => ({
                          ...current,
                          [link.id]: event.target.value,
                        }))
                      }
                      placeholder="Opcional: motivo ou instruções adicionais"
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => handleReviewLink(link, 'approve')}
                        loading={approveLink.isPending}
                      >
                        Aprovar
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => handleReviewLink(link, 'reject')}
                        loading={rejectLink.isPending}
                      >
                        Rejeitar
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}


function SlaProgressBar({ pct, barColor }: { pct: number; barColor: string }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const rounded = Math.round(pct);
    if (trackRef.current) trackRef.current.setAttribute('aria-valuenow', String(rounded));
    if (fillRef.current) fillRef.current.style.width = `${pct}%`;
  }, [pct]);

  return (
    <div
      ref={trackRef}
      className="h-2 w-full rounded-full bg-surface-hover"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={`SLA: ${Math.round(pct)}% utilizado`}
    >
      <div ref={fillRef} className={`h-2 rounded-full transition-all ${barColor}`} />
    </div>
  );
}

function ReopenButton({
  ticketId,
  isClosed,
  canReopen = true,
}: {
  ticketId: string;
  isClosed: boolean;
  canReopen?: boolean;
}) {
  const reopen = useReopenTicket();
  const [modalOpen, setModalOpen] = useState(false);
  const [reason, setReason] = useState('');

  if (!isClosed || !canReopen) return null;

  const handleConfirmReopen = () => {
    reopen.mutate(
      { id: ticketId, data: { reason: reason.trim() || null } },
      {
        onSuccess: () => {
          setModalOpen(false);
          setReason('');
          toast.success('Chamado reaberto');
        },
        onError: (err) => toast.error(err instanceof Error ? err.message : 'Erro ao reabrir o chamado'),
      },
    );
  };

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setModalOpen(true)} loading={reopen.isPending}>
        <Icon name="restart_alt" className="h-4 w-4" /> Reabrir
      </Button>
      <Modal
        open={modalOpen}
        onClose={() => {
          if (!reopen.isPending) {
            setModalOpen(false);
            setReason('');
          }
        }}
        title="Reabrir chamado"
      >
        <div className="space-y-4">
          <TextArea
            label="Motivo da reabertura (opcional)"
            placeholder="Descreva o motivo..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
          />
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setModalOpen(false);
                setReason('');
              }}
              disabled={reopen.isPending}
            >
              Cancelar
            </Button>
            <Button onClick={handleConfirmReopen} loading={reopen.isPending}>
              Reabrir chamado
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

/** Exportado para teste: a seção só existe em abertura por modelo/template. */
export function TicketOpeningSection({ ticket }: { ticket: Ticket }) {
  const hasTemplate = Boolean(ticket.templateName);
  // Chamado comum (sem template) não busca respostas: a seção inteira é do
  // formulário de abertura.
  const answers = useTicketAnswers(ticket.id, hasTemplate);
  const items = answers.data ?? [];
  const templateRemoved = hasTemplate && !ticket.templateId;

  // A seção existe apenas para abertura por modelo/template. Sem template, o
  // chamado segue com os dados normais (Descrição, campos do departamento,
  // timeline); o snapshot markdown legado de aberturas comuns não é exibido.
  if (!hasTemplate) return null;

  return (
    <section className="space-y-4 border-t border-border pt-4">
      <div>
        <h4 className="text-xs font-medium uppercase tracking-wider text-muted">
          Abertura do chamado
        </h4>
        <p className="text-xs text-muted">
          Formulário e respostas registrados na abertura.
        </p>
      </div>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge color={templateRemoved ? 'warning' : 'accent'}>
            <Icon name="assignment" className="mr-0.5 inline h-3 w-3" />
            {ticket.templateName}
          </Badge>
          {templateRemoved && (
            <span className="text-xs text-muted">Template removido do catálogo</span>
          )}
        </div>

        {answers.isLoading && <Loading message="Carregando respostas..." />}
        {answers.isError && (
          <p className="text-sm text-muted">Não foi possível carregar as respostas deste chamado.</p>
        )}

        {!answers.isLoading && items.length > 0 && (
          <dl className="space-y-2">
            {items.map((answer) => (
              <div
                key={answer.questionKey}
                className="rounded-lg border border-border bg-surface-light px-3 py-2"
              >
                <dt className="text-xs font-medium text-muted">{answer.questionLabel}</dt>
                <dd className="mt-0.5 whitespace-pre-wrap text-sm text-foreground">
                  {answer.valueText?.trim() ? answer.valueText : '—'}
                </dd>
              </div>
            ))}
          </dl>
        )}

        {!answers.isLoading && items.length === 0 && (
          <p className="text-sm text-muted">
            Nenhuma resposta registrada para este chamado (modelo sem perguntas ou respostas vazias).
          </p>
        )}

        {ticket.submissionSnapshotMarkdown && (
          <details
            className="rounded-lg border border-border bg-surface-light p-3"
            open={items.length === 0}
          >
            <summary className="cursor-pointer text-xs font-medium text-muted">
              Registro original da abertura (markdown)
            </summary>
            <div className="mt-3 text-sm">
              <MarkdownViewer source={ticket.submissionSnapshotMarkdown} />
            </div>
          </details>
        )}
      </div>
    </section>
  );
}


/**
 * Move o chamado para a lixeira (soft delete no backend).
 * Confirma com o usuário e volta para a lista de chamados.
 */
function DeleteTicketButton({
  ticketId,
  title,
  iconOnly = false,
}: {
  ticketId: string;
  title: string;
  iconOnly?: boolean;
}) {
  const navigate = useNavigate();
  const deleteTicket = useDeleteTicket();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const handleConfirmDelete = () => {
    deleteTicket.mutate(ticketId, {
      onSuccess: () => {
        setConfirmOpen(false);
        toast.success('Chamado movido para a lixeira');
        navigate('/tickets');
      },
      onError: (error: unknown) =>
        toast.error(
          error instanceof Error && error.message
            ? error.message
            : 'Não foi possível excluir o chamado',
        ),
    });
  };

  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => setConfirmOpen(true)}
        loading={deleteTicket.isPending}
        aria-label="Excluir chamado"
        title="Excluir chamado"
        className={`text-danger hover:bg-danger/10 ${iconOnly ? 'h-8 w-8 p-0' : ''}`}
      >
        <Icon name="delete" className="h-4 w-4" />
        {!iconOnly && ' Excluir'}
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        title="Excluir chamado"
        message={`Excluir o chamado "${title}"? Ele será movido para a lixeira e deixará de aparecer nas listagens.`}
        confirmLabel="Excluir"
        tone="danger"
        isLoading={deleteTicket.isPending}
        onConfirm={handleConfirmDelete}
        onClose={() => {
          if (!deleteTicket.isPending) setConfirmOpen(false);
        }}
      />
    </>
  );
}
function TicketSummaryPanel({
  ticketId,
  ticketTitle,
  ticketDescription,
  knowledgeComments,
  category,
  priorityLabel,
  priorityColor,
  assignedDisplayName,
  assignedEmail,
  assignedToUserId,
  departmentId,
  requesterUserId,
  requesterClientUserId,
  requesterClientUserName,
  requesterClientUserEmail,
  requesterAuthMethod,
  agentId,
  clientId,
  siteId,
  currentUserId,
  currentStateId,
  updatedAt,
  closedAt,
  templateName,
  isClosed = false,
  isRefreshing = false,
  onRefresh,
}: {
  ticketId: string;
  ticketTitle: string;
  ticketDescription?: string | null;
  knowledgeComments?: Array<{ body?: string | null; isInternal?: boolean; authorName?: string | null }>;
  category: string | null;
  priorityLabel: string;
  priorityColor: 'slate' | 'success' | 'warning' | 'danger';
  assignedDisplayName: string;
  assignedEmail: string | null;
  assignedToUserId: string | null;
  departmentId: string | null;
  requesterUserId: string | null;
  requesterClientUserId?: string | null;
  requesterClientUserName?: string | null;
  requesterClientUserEmail?: string | null;
  requesterAuthMethod?: string | null;
  agentId: string | null;
  clientId: string;
  siteId: string | null;
  currentUserId: string | null;
  currentStateId: string | null;
  updatedAt: string;
  closedAt: string | null;
  templateName?: string | null;
  isClosed?: boolean;
  isRefreshing?: boolean;
  onRefresh?: () => void;
}) {
  // Capacidades NESTE chamado: decidem se o usuário pode alterar o estado
  // (fechar) e quais destinos são válidos para ele. Vem do backend para o
  // console não reimplementar a autorização.
  const { capabilities } = useTicketCapabilities(ticketId);
  const authz = useAuthorization();
  const canRemoteControl =
    Boolean(agentId) && authz.hasAnyPermission(['Agents.Execute', 'Agents.Edit', 'agents.*', 'admin.*']);
  const remoteSessionsQuery = useTicketRemoteSessions(ticketId);
  const endRemoteSession = useEndTicketRemoteSession();
  const updateRequester = useUpdateTicket();
  const iamUsers = useIamUsers();
  const agentQuery = useAgent(agentId ?? undefined);

  const agentHostname = agentQuery.data?.hostname ?? null;
  const agentDisplayName = agentId
    ? (agentQuery.data?.displayName || agentHostname || 'Agent vinculado')
    : null;
  const [requesterModalOpen, setRequesterModalOpen] = useState(false);
  const [agentModalOpen, setAgentModalOpen] = useState(false);
  const [departmentModalOpen, setDepartmentModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState(false);
  const [categoryDraft, setCategoryDraft] = useState(category ?? '');
  const [editingPriority, setEditingPriority] = useState(false);
  const [editingAssignee, setEditingAssignee] = useState(false);

  const assigneeOptions = useMemo(() => {
    const users = (iamUsers.data ?? []) as UserDto[];
    const byId = new Map(users.map((u) => [u.id, u]));
    return [
      { value: '', label: 'Não atribuído' },
      ...users
        .filter((u) => u.isActive !== false)
        .map((u) => ({ value: u.id, label: resolveUserDisplayName(byId, u.id) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    ];
  }, [iamUsers.data]);

  // Máquinas do escopo do chamado: site quando houver, senão o cliente.
  const siteAgents = useAgentsBySite(siteId ?? '');
  const clientAgents = useAgentsByClient(siteId ? '' : clientId);
  const agentOptions = siteId ? (siteAgents.data ?? []) : (clientAgents.data ?? []);
  const agentScopeLabel = siteId ? 'do site do chamado' : 'do cliente do chamado';

  const changeAgent = (newAgentId: string | null) => {
    updateRequester.mutate(
      { id: ticketId, data: { agentId: newAgentId, clearAgent: newAgentId === null } },
      {
        onSuccess: () => {
          toast.success(newAgentId ? 'Agent vinculado' : 'Agent removido');
          setAgentModalOpen(false);
        },
        onError: (error: unknown) =>
          toast.error(error instanceof Error ? error.message : 'Erro ao vincular o agent'),
      },
    );
  };

  // Estado do workflow: fica no Resumo (antes do Template), revelado por ícone.
  const workflowStates = useWorkflowStates();
  const updateWorkflow = useUpdateTicketWorkflow();
  const [stateEditing, setStateEditing] = useState(false);
  const [selectedState, setSelectedState] = useState(currentStateId ?? '');

  useEffect(() => {
    setSelectedState(currentStateId ?? '');
    setStateEditing(false);
  }, [ticketId, currentStateId]);

  // Transições oferecidas ao usuário.
  //
  // Quem TRATA o chamado vê todos os estados (o workflow ainda valida origem e
  // destino). Quem apenas ABRIU o chamado só pode ENCERRÁ-LO — o backend expõe
  // exatamente esses destinos em closableStateIds, e listar os demais criaria
  // opções que o servidor recusa.
  const allowedStates = useMemo(() => {
    const all = Array.isArray(workflowStates.data) ? workflowStates.data : [];
    if (capabilities.canTreat) return all;
    if (!capabilities.canClose) return [];
    const closable = new Set(capabilities.closableStateIds);
    return all.filter((state) => closable.has(state.id));
  }, [workflowStates.data, capabilities.canTreat, capabilities.canClose, capabilities.closableStateIds]);

  const stateOptions = [
    { value: '', label: 'Selecione...' },
    ...allowedStates.map((state) => ({
      value: state.id,
      label: state.name,
    })),
  ];

  // Só faz sentido oferecer "alterar estado" se houver algum destino permitido.
  const canChangeState = capabilities.canTreat || (capabilities.canClose && allowedStates.length > 0);
  const currentStateObj = (workflowStates.data ?? []).find((state) => state.id === currentStateId);
  const currentStateName = currentStateObj?.name ?? 'Não definido';

  const saveState = () => {
    if (!selectedState || selectedState === currentStateId) return;
    updateWorkflow.mutate(
      { id: ticketId, data: { workflowStateId: selectedState } },
      {
        onSuccess: () => {
          toast.success('Estado atualizado');
          setStateEditing(false);
        },
        onError: (error: unknown) =>
          toast.error(
            error instanceof Error && error.message
              ? error.message
              : 'Transição inválida ou erro ao atualizar',
          ),
      },
    );
  };
  // Departamentos do escopo do chamado (do cliente + globais) para a
  // transferência. Hook incondicional para não alterar a ordem no render.
  const departmentsQuery = useDepartments({ clientId, includeGlobal: true });
  const iamUsersById = useMemo(
    () => new Map((iamUsers.data ?? []).map((user) => [user.id, user])),
    [iamUsers.data],
  );
  const departmentName =
    (departmentsQuery.data ?? []).find((department) => department.id === departmentId)?.name ?? null;
  const requesterDisplayName = requesterClientUserName
    ? requesterClientUserEmail
      ? `${requesterClientUserName} (${requesterClientUserEmail})`
      : requesterClientUserName
    : requesterUserId
      ? resolveUserDisplayName(iamUsersById, requesterUserId)
      : null;

  const changeRequester = (userId: string | null) => {
    updateRequester.mutate(
      { id: ticketId, data: { requesterUserId: userId, clearRequester: userId === null } },
      {
        onSuccess: () => {
          toast.success(userId ? 'Solicitante atualizado' : 'Solicitante removido');
          setRequesterModalOpen(false);
        },
        onError: (error: unknown) =>
          toast.error(error instanceof Error ? error.message : 'Erro ao atualizar o solicitante'),
      },
    );
  };

  const changeDepartment = (nextDepartmentId: string | null) => {
    if (nextDepartmentId === (departmentId ?? null)) {
      setDepartmentModalOpen(false);
      return;
    }

    updateRequester.mutate(
      {
        id: ticketId,
        data: nextDepartmentId
          ? { departmentId: nextDepartmentId }
          : { clearDepartment: true },
      },
      {
        onSuccess: () => {
          toast.success(
            nextDepartmentId ? 'Departamento transferido' : 'Departamento removido',
          );
          setDepartmentModalOpen(false);
        },
        onError: (error: unknown) =>
          toast.error(
            error instanceof Error ? error.message : 'Erro ao transferir o chamado',
          ),
      },
    );
  };

  // ── Mesclagem ───────────────────────────────────────────────────────────
  // canMerge vem do backend (TicketsController.cs:1126 → treatAllowed). Antes
  // o campo era declarado no tipo e nunca consumido: a UI não oferecia a ação
  // e quem podia mesclar não tinha como fazê-lo pelo console.
  const mergeTickets = useMergeTickets();
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [mergeReason, setMergeReason] = useState('');
  const [selectedMergeSources, setSelectedMergeSources] = useState<string[]>([]);

  const openMergeModal = () => {
    setSelectedMergeSources([]);
    setMergeReason('');
    setMergeModalOpen(true);
  };

  const toggleMergeSource = (sourceId: string) => {
    setSelectedMergeSources((current) =>
      current.includes(sourceId)
        ? current.filter((id) => id !== sourceId)
        : [...current, sourceId],
    );
  };

  const confirmMerge = () => {
    if (selectedMergeSources.length === 0) return;
    mergeTickets.mutate(
      {
        targetTicketId: ticketId,
        data: {
          sourceTicketIds: selectedMergeSources,
          reason: mergeReason.trim() || null,
        },
      },
      {
        onSuccess: () => {
          toast.success(
            selectedMergeSources.length === 1
              ? 'Chamado mesclado neste.'
              : `${selectedMergeSources.length} chamados mesclados neste.`,
          );
          setMergeModalOpen(false);
          setSelectedMergeSources([]);
        },
        onError: (error: unknown) =>
          toast.error(error instanceof Error ? error.message : 'Não foi possível mesclar os chamados.'),
      },
    );
  };

  const assumeTicket = () => {
    if (!currentUserId) {
      toast.error('Não foi possível identificar o usuário autenticado.');
      return;
    }
    updateRequester.mutate(
      { id: ticketId, data: { assignedToUserId: currentUserId } },
      {
        onSuccess: () => toast.success('Chamado assumido com sucesso.'),
        onError: (error: unknown) =>
          toast.error(error instanceof Error ? error.message : 'Não foi possível assumir o chamado.'),
      },
    );
  };
  const sla = useSlaDetails(ticketId);

  const renderSlaContent = () => {
    if (sla.isLoading) {
      return (
        <div className="flex items-center gap-2 text-muted">
          <Icon name="schedule" className="h-4 w-4 animate-pulse" />
          <span className="text-sm">Carregando SLA...</span>
        </div>
      );
    }

    if (sla.isError || !sla.data) {
      return <p className="text-sm text-muted">Não foi possível carregar os dados de SLA.</p>;
    }

    const d = sla.data;
    // B1: exibir o prazo EFETIVO (original + tempo pausado). O campo cru
    // slaExpiresAt ignorava a pausa e contradizia o percentual do servidor.
    const expiryDisplay = resolveSlaExpiryDisplay(d);
    const pausedShift = hasPausedShift(d);
    const pauseText = describeSlaPause(d);
    const pct = Math.min(d.percentUsed ?? 0, 100);
    const isBreached = Boolean(d.breached);
    // Chamado encerrado (ou SLA já marcado como congelado): o relógio parou no
    // fechamento, então o percentual exibido é o valor no momento do encerramento.
    const isFrozen = Boolean(d.slaFrozen) || Boolean(closedAt);
    const frozenAt = d.closedAt ?? closedAt;
    const barColor = isBreached ? 'bg-danger' : isFrozen ? 'bg-slate-400' : pct >= 75 ? 'bg-warning' : 'bg-success';

    if (d.message && !expiryDisplay) {
      return <p className="text-sm text-muted">Sem SLA definido para o chamado.</p>;
    }

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge color={isBreached ? 'danger' : isFrozen ? 'slate' : d.onHold ? 'accent' : 'success'}>
            {isBreached ? 'SLA violado' : isFrozen ? 'SLA encerrado' : d.onHold ? 'SLA em pausa' : d.status ?? 'SLA ativo'}
          </Badge>
          {d.warningLevel && !isBreached && !isFrozen && (
            <Badge color={d.warningLevel === 'low' ? 'success' : d.warningLevel === 'medium' ? 'warning' : 'danger'}>
              Nivel {d.warningLevel}
            </Badge>
          )}
        </div>
        {isFrozen ? (
          <p className="text-xs text-muted">
            SLA congelado no fechamento{frozenAt ? ` em ${formatDateTime(frozenAt)}` : ''} — o tempo não continua contando.
          </p>
        ) : expiryDisplay ? (
          <p className="text-xs text-muted">
            Expira em {formatDateTime(expiryDisplay)}
            {pausedShift ? ' (já com o tempo pausado)' : ''}
          </p>
        ) : null}
        {pauseText && (
          <p className="text-xs text-accent">{pauseText}</p>
        )}
        {d.percentUsed != null && (
          <div>
            <div className="mb-1 flex justify-between text-xs text-muted">
              <span>{pct.toFixed(0)}% utilizado</span>
              {typeof d.hoursRemaining === 'number' && <span>{d.hoursRemaining.toFixed(1)}h restantes</span>}
            </div>
            <SlaProgressBar pct={pct} barColor={barColor} />
          </div>
        )}
      </div>
    );
  };

  const [sidebarTab, setSidebarTab] = useState<'geral' | 'pessoas' | 'gestao' | 'kb'>('geral');

  return (
    <Card>
      <CardHeader
        title="Resumo geral"
        subtitle="Detalhes do chamado e status de SLA"
        action={
          <div className="flex items-center gap-1">
            <ReopenButton
              ticketId={ticketId}
              isClosed={isClosed}
              canReopen={capabilities.canTreat || capabilities.isRequester}
            />
            {onRefresh && (
              <Button
                size="sm"
                variant="ghost"
                onClick={onRefresh}
                disabled={isRefreshing}
                aria-label="Atualizar chamado"
                title="Atualizar dados e comentários do chamado"
                className="h-8 w-8 p-0 text-muted hover:text-foreground"
              >
                <Icon name="refresh" className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              </Button>
            )}
            {capabilities.canDelete && (
              <DeleteTicketButton ticketId={ticketId} title={ticketTitle} iconOnly />
            )}
          </div>
        }
      />
      <div
        role="tablist"
        aria-label="Seções do chamado"
        className="mb-4 grid grid-cols-4 gap-1 rounded-lg bg-surface-light p-1 text-xs"
      >
        {(
          [
            { id: 'geral', label: 'Geral' },
            { id: 'pessoas', label: 'Acesso' },
            { id: 'gestao', label: 'Gestão' },
            { id: 'kb', label: 'Base KB' },
          ] as const
        ).map((tab) => {
          const active = sidebarTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSidebarTab(tab.id)}
              className={`rounded-md px-2 py-1.5 font-medium transition-colors ${
                active
                  ? 'bg-surface text-foreground shadow-sm'
                  : 'text-muted hover:text-foreground'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {sidebarTab === 'geral' && (
        <>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div className="sm:col-span-2">
          <dt className="text-muted">Estado</dt>
          <dd className="text-foreground">
            <div className="flex items-start justify-between gap-2">
              {currentStateObj?.color ? (
                <TicketStateBadge name={currentStateName} color={currentStateObj.color} />
              ) : (
                <Badge color="slate">{currentStateName}</Badge>
              )}
              {canChangeState && (
                <button
                  type="button"
                  onClick={() => setStateEditing((current) => !current)}
                  aria-label="Alterar estado"
                  title={
                    capabilities.canTreat
                      ? 'Alterar estado'
                      : 'Você pode encerrar o chamado que abriu'
                  }
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-light hover:text-foreground sm:h-7 sm:w-7"
                >
                  <Icon name="refresh" className="h-4 w-4" />
                </button>
              )}
            </div>
            {stateEditing && (
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <div className="w-full min-w-0 sm:min-w-[220px] sm:flex-1">
                  <Select
                    aria-label="Novo estado"
                    options={stateOptions}
                    value={selectedState}
                    disabled={workflowStates.isLoading}
                    onChange={(event) => setSelectedState(event.target.value)}
                    hint={
                      capabilities.canTreat
                        ? 'A transição precisa ser permitida pelo workflow.'
                        : 'Como solicitante, você pode encerrar o chamado que abriu.'
                    }
                  />
                </div>
                <Button
                  size="sm"
                  onClick={saveState}
                  loading={updateWorkflow.isPending}
                  disabled={!selectedState || selectedState === currentStateId}
                >
                  Salvar
                </Button>
              </div>
            )}
          </dd>
        </div>
        {templateName && (
          <div className="sm:col-span-2">
            <dt className="text-muted">Template</dt>
            <dd className="text-foreground">{templateName}</dd>
          </div>
        )}
        <div>
          <dt className="text-muted">Categoria</dt>
          <dd className="text-foreground">
            {editingCategory ? (
              <div className="mt-1 flex items-center gap-1.5">
                <Input
                  value={categoryDraft}
                  onChange={(e) => setCategoryDraft(e.target.value)}
                  placeholder="Ex: Rede, Hardware..."
                  className="h-8 text-xs"
                />
                <Button
                  size="sm"
                  onClick={() => {
                    updateRequester.mutate(
                      { id: ticketId, data: { category: categoryDraft.trim() || undefined } },
                      {
                        onSuccess: () => {
                          setEditingCategory(false);
                          toast.success('Categoria atualizada');
                        },
                        onError: (err) => toast.error(err instanceof Error ? err.message : 'Erro ao atualizar categoria'),
                      },
                    );
                  }}
                  loading={updateRequester.isPending}
                >
                  Salvar
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setEditingCategory(false)}>
                  <Icon name="close" className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <span>{category ?? '\u2014'}</span>
                {capabilities.canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryDraft(category ?? '');
                      setEditingCategory(true);
                    }}
                    aria-label="Editar categoria"
                    title="Editar categoria"
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-light hover:text-foreground sm:h-7 sm:w-7"
                  >
                    <Icon name="edit" className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-muted">Prioridade</dt>
          <dd>
            {editingPriority ? (
              <div className="mt-1 flex items-center gap-1.5">
                <Select
                  aria-label="Selecionar prioridade"
                  options={[
                    { value: 'Low', label: 'Baixa' },
                    { value: 'Medium', label: 'Média' },
                    { value: 'High', label: 'Alta' },
                    { value: 'Critical', label: 'Crítica' },
                  ]}
                  value=""
                  onChange={(e) => {
                    const val = e.target.value as TicketPriority;
                    if (!val) return;
                    updateRequester.mutate(
                      { id: ticketId, data: { priority: val } },
                      {
                        onSuccess: () => {
                          setEditingPriority(false);
                          toast.success('Prioridade atualizada');
                        },
                        onError: (err) => toast.error(err instanceof Error ? err.message : 'Erro ao atualizar prioridade'),
                      },
                    );
                  }}
                />
                <Button size="sm" variant="ghost" onClick={() => setEditingPriority(false)}>
                  <Icon name="close" className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <Badge color={priorityColor}>{priorityLabel}</Badge>
                {capabilities.canEdit && (
                  <button
                    type="button"
                    onClick={() => setEditingPriority(true)}
                    aria-label="Editar prioridade"
                    title="Editar prioridade"
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-light hover:text-foreground sm:h-7 sm:w-7"
                  >
                    <Icon name="edit" className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-muted">Solicitado por</dt>
          <dd className="text-foreground">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="break-words">{requesterDisplayName ?? 'Não informado'}</p>
                {(requesterClientUserId || requesterAuthMethod || (agentId && !requesterUserId)) && (
                  <div className="mt-1">
                    <RequesterIdentityBadge
                      requesterClientUserId={requesterClientUserId}
                      requesterUserId={requesterUserId}
                      requesterAuthMethod={requesterAuthMethod}
                      agentId={agentId}
                    />
                  </div>
                )}
                {!requesterUserId && !requesterClientUserId && (
                  <p className="mt-1 text-xs text-muted">
                    Vincule o solicitante para restringir a avaliação.
                  </p>
                )}
              </div>
              {capabilities.canEdit && (
                <button
                  type="button"
                  onClick={() => setRequesterModalOpen(true)}
                  aria-label={requesterUserId ? 'Alterar solicitante' : 'Vincular solicitante'}
                  title={requesterUserId ? 'Alterar solicitante' : 'Vincular solicitante'}
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-light hover:text-foreground sm:h-7 sm:w-7"
                >
                  <Icon name="manage_accounts" className="h-4 w-4" />
                </button>
              )}
            </div>
          </dd>
        </div>

        <div className="sm:col-span-2">
          <dt className="text-muted">Agent (máquina)</dt>
          <dd className="text-foreground">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                {agentId ? (
                  <Link
                    to={`/agents/${agentId}`}
                    className="break-words font-medium text-primary hover:underline"
                  >
                    {agentDisplayName ?? 'Agent vinculado'}
                  </Link>
                ) : (
                  <p className="break-words">Não vinculado</p>
                )}
                {!agentId && (
                  <p className="mt-1 text-xs text-muted">
                    Vincule a máquina relacionada a este chamado.
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {canRemoteControl && agentId && (
                  <button
                    type="button"
                    onClick={() => {
                      void openRemoteSessionPopup({ agentId, ticketId, kind: 'screen', transport: 'nats' }).catch((err: unknown) => {
                        toast.error(err instanceof Error && err.message ? err.message : 'Falha ao abrir acesso remoto');
                      });
                    }}
                    aria-label="Iniciar acesso remoto"
                    title="Abrir acesso remoto 1-clique nesta máquina"
                    className="rounded-lg p-1 text-primary transition-colors hover:bg-primary/10"
                  >
                    <Icon name="desktop_windows" className="h-4 w-4" />
                  </button>
                )}
                {capabilities.canEdit && (
                  <button
                    type="button"
                    onClick={() => setAgentModalOpen(true)}
                    aria-label={agentId ? 'Alterar agent' : 'Vincular agent'}
                    title={agentId ? 'Alterar agent' : 'Vincular agent'}
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-light hover:text-foreground sm:h-7 sm:w-7"
                  >
                    <Icon name="edit" className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
            {(remoteSessionsQuery.data?.length ?? 0) > 0 && (
              <div className="mt-2 space-y-1 rounded-lg border border-border/70 bg-surface-light/50 p-2">
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted">
                  Sessões remotas ({remoteSessionsQuery.data!.length})
                </p>
                {remoteSessionsQuery.data!.slice(0, 3).map((s) => (
                  <div key={s.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-muted-foreground">
                      {formatDateTime(s.startedAt)} · {s.endedAt ? 'Encerrada' : 'Ativa'}
                    </span>
                    {!s.endedAt && capabilities.canEdit && (
                      <button
                        type="button"
                        onClick={() => endRemoteSession.mutate({ ticketId, sessionId: s.id, data: {} })}
                        className="shrink-0 text-[11px] text-primary hover:underline"
                      >
                        Encerrar
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </dd>
        </div>

        <div className="sm:col-span-2">
          <dt className="text-muted">Departamento</dt>
          <dd className="text-foreground">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="break-words">
                  {departmentsQuery.isLoading ? 'Carregando...' : departmentName ?? 'Não definido'}
                </p>
                <p className="mt-1 text-xs text-muted">
                  Transferir altera o perfil de workflow e o SLA do chamado.
                </p>
              </div>
              {capabilities.canEdit && (
                <button
                  type="button"
                  onClick={() => setDepartmentModalOpen(true)}
                  aria-label="Alterar departamento"
                  title="Alterar departamento"
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-light hover:text-foreground sm:h-7 sm:w-7"
                >
                  <Icon name="apartment" className="h-4 w-4" />
                </button>
              )}
            </div>
          </dd>
        </div>

        <div className="sm:col-span-2">
          <dt className="text-muted">Responsável</dt>
          <dd className="text-foreground">
            {editingAssignee ? (
              <div className="mt-1 flex items-center gap-1.5">
                <Select
                  aria-label="Alterar responsável"
                  options={assigneeOptions}
                  value={assignedToUserId ?? ''}
                  onChange={(e) => {
                    const nextUserId = e.target.value || null;
                    updateRequester.mutate(
                      { id: ticketId, data: { assignedToUserId: nextUserId } },
                      {
                        onSuccess: () => {
                          setEditingAssignee(false);
                          toast.success(nextUserId ? 'Responsável atualizado' : 'Responsável removido');
                        },
                        onError: (err) => toast.error(err instanceof Error ? err.message : 'Erro ao atualizar responsável'),
                      },
                    );
                  }}
                />
                <Button size="sm" variant="ghost" onClick={() => setEditingAssignee(false)}>
                  <Icon name="close" className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : (
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-1.5 break-words">
                    {assignedDisplayName}
                    {assignedToUserId && assignedToUserId === currentUserId && <Badge color="accent">você</Badge>}
                  </p>
                  {assignedEmail && <p className="text-xs text-muted">{assignedEmail}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {!assignedToUserId && currentUserId && capabilities.canAssign && (
                    <button
                      type="button"
                      onClick={assumeTicket}
                      disabled={updateRequester.isPending}
                      aria-label="Assumir chamado"
                      title="Assumir este chamado"
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-light hover:text-foreground disabled:opacity-50 sm:h-7 sm:w-7"
                    >
                      <Icon name="how_to_reg" className="h-4 w-4" />
                    </button>
                  )}
                  {capabilities.canAssign && (
                    <button
                      type="button"
                      onClick={() => setEditingAssignee(true)}
                      aria-label="Transferir ou remover responsável"
                      title="Transferir ou remover responsável"
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-light hover:text-foreground sm:h-7 sm:w-7"
                    >
                      <Icon name="edit" className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-muted">Atualizado</dt>
          <dd className="text-foreground">{formatDateTime(updatedAt)}</dd>
        </div>
        {closedAt && (
          <div>
            <dt className="text-muted">Encerrado em</dt>
            <dd className="text-foreground">{formatDateTime(closedAt)}</dd>
          </div>
        )}
      </dl>

      <div className="mt-4 border-t border-border pt-4">
        <div className="mb-2 flex items-center gap-2 text-muted-foreground">
          <Icon name="schedule" className="h-4 w-4" />
          <p className="text-sm font-medium">SLA</p>
        </div>
        {renderSlaContent()}
      </div>

      <div className="mt-4 border-t border-border pt-4">
        <TicketFieldsSection ticketId={ticketId} departmentId={departmentId} />
      </div>
        </>
      )}

      {sidebarTab === 'pessoas' && (
        <div className="space-y-4">
          <WatchersSection ticketId={ticketId} assignedToUserId={assignedToUserId} />

          {capabilities.canTreat && (
            <div className="border-t border-border pt-4">
              <TicketAccessLinkPanel ticketId={ticketId} />
            </div>
          )}

          {capabilities.canTreat && (
            <div className="border-t border-border pt-4">
              <TicketAiAssignmentCard ticketId={ticketId} />
            </div>
          )}

          <div className="border-t border-border pt-4">
            <TicketApprovalsSection
              ticketId={ticketId}
              canEdit={capabilities.canEdit}
              canDelete={capabilities.canDelete}
              currentUserId={currentUserId}
            />
          </div>
        </div>
      )}

      {sidebarTab === 'gestao' && (
        <div className="space-y-4">
          <TicketWorklogsSection ticketId={ticketId} canEdit={capabilities.canEdit} />

          <div className="border-t border-border pt-4">
            <TicketSubtasksSection ticketId={ticketId} canEdit={capabilities.canEdit} />
          </div>

          <div className="border-t border-border pt-4">
            <TicketRelationsSection ticketId={ticketId} />
          </div>

          {/* Mesclar: só para quem pode TRATAR o chamado (canMerge do backend).
              A decisão final continua no servidor (POST /tickets/{id}/merge). */}
          {capabilities.canMerge && (
            <div className="border-t border-border pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium uppercase tracking-wider text-muted">Mesclar chamados</p>
                  <p className="mt-0.5 text-xs text-muted">
                    Absorve chamados duplicados neste: comentários e anexos vêm para cá e as origens são encerradas.
                  </p>
                </div>
                <Button size="sm" variant="secondary" onClick={openMergeModal}>
                  <Icon name="merge" className="h-4 w-4" /> Mesclar
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {sidebarTab === 'kb' && (
        <TicketKnowledgePanel
          bare
          ticketId={ticketId}
          ticketTitle={ticketTitle}
          ticketDescription={ticketDescription}
          ticketCategory={category}
          clientId={clientId}
          siteId={siteId}
          departmentId={departmentId}
          canManageLinks={capabilities.canTreat}
          comments={knowledgeComments}
        />
      )}

      <RequesterPickerModal
        open={requesterModalOpen}
        users={iamUsers.data ?? []}
        selectedId={requesterUserId}
        isSaving={updateRequester.isPending}
        onClose={() => setRequesterModalOpen(false)}
        onSave={changeRequester}
      />

      <AgentPickerModal
        open={agentModalOpen}
        agents={agentOptions}
        isLoading={siteId ? siteAgents.isLoading : clientAgents.isLoading}
        selectedId={agentId}
        scopeLabel={agentScopeLabel}
        isSaving={updateRequester.isPending}
        onClose={() => setAgentModalOpen(false)}
        onSave={changeAgent}
      />

      <DepartmentPickerModal
        open={departmentModalOpen}
        departments={departmentsQuery.data ?? []}
        isLoading={departmentsQuery.isLoading}
        selectedId={departmentId}
        scopeLabel="do cliente do chamado"
        isSaving={updateRequester.isPending}
        onClose={() => setDepartmentModalOpen(false)}
        onSave={changeDepartment}
      />

      <MergeTicketsModal
        open={mergeModalOpen}
        currentTicketId={ticketId}
        selectedIds={selectedMergeSources}
        reason={mergeReason}
        isSaving={mergeTickets.isPending}
        onToggle={toggleMergeSource}
        onReasonChange={setMergeReason}
        onClose={() => setMergeModalOpen(false)}
        onConfirm={confirmMerge}
      />
    </Card>
  );
}

/**
 * Seleção dos chamados de origem da mesclagem.
 *
 * Lista só chamados ABERTOS (origem já encerrada não faz sentido absorver) e a
 * busca já vem escopada pelo backend ao escopo de acesso do usuário — cada
 * origem escolhida é revalidada no servidor (TicketsController.cs:341).
 */
function MergeTicketsModal({
  open,
  currentTicketId,
  selectedIds,
  reason,
  isSaving,
  onToggle,
  onReasonChange,
  onClose,
  onConfirm,
}: {
  open: boolean;
  currentTicketId: string;
  selectedIds: string[];
  reason: string;
  isSaving: boolean;
  onToggle: (id: string) => void;
  onReasonChange: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 450);
  const term = debouncedSearch.trim();
  const candidatesQuery = useTickets(
    { text: term || undefined, isClosed: false, limit: 20 },
    { enabled: open },
  );

  const candidates = (candidatesQuery.data?.items ?? []).filter(
    (ticket) => ticket.id !== currentTicketId,
  );

  if (!open) return null;

  return (
    <Modal open={open} onClose={onClose} title="Mesclar chamados neste">
      <div className="space-y-4">
        <p className="text-sm text-muted">
          Os chamados escolhidos são absorvidos por este. Comentários e anexos
          passam para cá e as origens ficam marcadas como duplicadas e encerradas.
        </p>

        <Input
          label="Buscar chamados"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Título, descrição ou resposta do questionário"
        />

        {/* A lista permanece visível durante o refetch: placeholderData do
            useTickets mantém os itens anteriores em vez de esvaziar o modal. */}
        {candidatesQuery.isLoading && candidates.length === 0 ? (
          <Loading />
        ) : candidatesQuery.isError ? (
          <p className="text-sm text-danger">Não foi possível carregar os chamados.</p>
        ) : candidates.length === 0 ? (
          <p className="text-sm text-muted">Nenhum chamado encontrado.</p>
        ) : (
          <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
            {candidates.map((ticket) => {
              const checked = selectedIds.includes(ticket.id);
              return (
                <label
                  key={ticket.id}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2 text-sm transition-colors ${
                    checked ? 'border-primary/40 bg-primary/10' : 'border-border bg-surface-light'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggle(ticket.id)}
                    className="mt-0.5 h-4 w-4 rounded border-border-strong bg-transparent"
                  />
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-foreground">{ticket.title}</span>
                    <span className="block font-mono text-[11px] text-muted">#{ticket.id.slice(0, 8)}</span>
                  </span>
                </label>
              );
            })}
          </div>
        )}

        <Input
          label="Motivo (opcional)"
          value={reason}
          onChange={(event) => onReasonChange(event.target.value)}
          placeholder="Ex.: duplicados da mesma solicitação"
        />

        <div className="flex justify-end gap-3 pt-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            onClick={onConfirm}
            loading={isSaving}
            disabled={isSaving || selectedIds.length === 0}
          >
            Mesclar {selectedIds.length > 0 ? `(${selectedIds.length})` : ''}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

type CommentItem = {
  id: string;
  author: string;
  authorClientUserId?: string | null;
  authorAuthMethod?: string | null;
  content: string;
  isInternal: boolean;
  createdAt: string;
  /** Soft delete: o comentário continua legível e marcado como excluído. */
  deletedAt?: string | null;
  deletedBy?: string | null;
  /** Anexos do nível conversa (pequenos, com miniatura). */
  attachments?: Array<{
    id: string;
    fileName: string;
    contentType?: string | null;
    sizeBytes?: number;
  }> | null;
};

/** Ordem cronológica da conversa: (createdAt, id) crescente. */
function compareCommentsAsc(a: CommentItem, b: CommentItem) {
  const byDate = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  return byDate !== 0 ? byDate : a.id.localeCompare(b.id);
}

function renderCommentWithLinks(text: string, own: boolean) {
  const urlRe = /(https?:\/\/[^\s<>"')]+)/g;
  const parts = text.split(urlRe);
  if (parts.length === 1) return text;
  return parts.map((part, i) => {
    if (i % 2 === 1) {
      return (
        <a
          key={i}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className={own ? 'underline text-white' : 'underline text-primary'}
        >
          {part}
        </a>
      );
    }
    return part;
  });
}

function CommentsPanel({
  ticketId,
  clientId,
  siteId,
  clientName,
  currentUserName,
  capabilities,
  draftSeed,
  onDraftSeedConsumed,
  currentUserLogin,
  onOpenAttachments,
}: {
  ticketId: string;
  clientId?: string | null;
  siteId?: string | null;
  clientName?: string;
  currentUserName?: string;
  capabilities?: { canExecuteRunbook?: boolean; canSeeInternalNotes?: boolean; canTreat?: boolean };
  draftSeed?: CommentSeed | null;
  onDraftSeedConsumed?: (nonce: number) => void;
  /** Login do usuário logado já em minúsculas; vazio quando não resolvido. */
  currentUserLogin: string;
  /** Atalho para a aba Anexos (repositório) quando o arquivo da conversa é grande. */
  onOpenAttachments?: () => void;
}) {
  // Rolagem do histórico: ao chegar no fim, o restante do delta vai para a
  // página (mesmo comportamento do agent desktop).
  const commentsListRef = useWheelScrollChaining<HTMLDivElement>();
  // Paginação por cursor. Os itens são acumulados por ID, não por página: a
  // janela da página 0 muda quando entra comentário novo, e antes o item que
  // saía dela sumia (gap) e a página seguinte (sobreposta) gerava duplicatas e
  // desordem. Com o mapa, item que sai da janela permanece e páginas
  // sobrepostas só atualizam a mesma chave.
  const [itemsById, setItemsById] = useState<Map<string, CommentItem>>(new Map());
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const comments = useTicketComments(ticketId, { cursor });

  // A conversa é lida em ordem CRONOLÓGICA (mais antigo primeiro). A API pagina
  // do mais novo para o mais antigo; a ordenação é feita aqui.
  const items = useMemo(
    () => [...itemsById.values()].sort(compareCommentsAsc),
    [itemsById],
  );

  // Preserva a posição de leitura quando histórico MAIS ANTIGO é prependado.
  // Ancora por ELEMENTO (offsetTop), não por altura: o botão do topo e o
  // "carregando" aparecem/somem e tornavam a conta por altura imprecisa.
  const scrollAnchorRef = useRef<{ id: string; top: number; scrollTop: number } | null>(null);
  const scrollToBottomRef = useRef(false);
  const removeComment = useDeleteComment();
  const [deleteCommentId, setDeleteCommentId] = useState<string | null>(null);
  const [visibilityFilter, setVisibilityFilter] = useState<'all' | 'public' | 'internal'>('all');

  const hasInternalComments = useMemo(() => items.some(c => c.isInternal), [items]);
  const filteredItems = useMemo(() => {
    if (visibilityFilter === 'all') return items;
    return items.filter(c => (visibilityFilter === 'internal' ? c.isInternal : !c.isInternal));
  }, [items, visibilityFilter]);

  const handleConfirmDeleteComment = () => {
    if (!deleteCommentId) return;
    removeComment.mutate(
      { ticketId, commentId: deleteCommentId },
      {
        onSuccess: () => {
          setDeleteCommentId(null);
          toast.success('Comentário excluído');
        },
        onError: (error) =>
          toast.error(error instanceof Error && error.message ? error.message : 'Erro ao excluir comentário'),
      },
    );
  };

  const isOwnComment = (author: string | null | undefined) =>
    Boolean(currentUserLogin) &&
    (author ?? '').trim().toLowerCase() === currentUserLogin;

  // Troca de ticket reinicia a paginação (e zera âncoras pendentes).
  useEffect(() => {
    setItemsById(new Map());
    setCursor(undefined);
    scrollAnchorRef.current = null;
    scrollToBottomRef.current = false;
  }, [ticketId]);

  // Falha ao carregar o histórico não pode deixar uma âncora pendente: o
  // próximo crescimento da lista a aplicaria por engano.
  useEffect(() => {
    if (comments.isError) scrollAnchorRef.current = null;
  }, [comments.isError]);

  // Mescla cada página carregada por id. O refetch da página 0 (comentário novo)
  // ATUALIZA os itens e ADICIONA o novo sem remover os que saíram da janela; o
  // comentário novo aparece sem F5.
  useEffect(() => {
    const data = comments.data;
    if (!data?.items) return;
    setItemsById(prev => {
      const next = new Map(prev);
      for (const item of data.items ?? []) next.set(item.id, item);
      return next;
    });
  }, [comments.data]);

  // "Carregar mais" traz a página MAIS ANTIGA (cursor da API), que entra no topo.
  const loadOlderComments = () => {
    const el = commentsListRef.current;
    if (el) {
      // Primeiro comentário visível vira a âncora da rolagem.
      const first = el.querySelector<HTMLElement>('[data-comment-id]');
      if (first?.dataset.commentId) {
        scrollAnchorRef.current = {
          id: first.dataset.commentId,
          top: first.offsetTop,
          scrollTop: el.scrollTop,
        };
      }
    }
    // Histórico antigo entra no TOPO: não pode herdar o "descer até o fim"
    // deixado por um comentário recém-enviado.
    scrollToBottomRef.current = false;
    setCursor(comments.data?.nextCursor ?? undefined);
  };

  // Roda depois do DOM: ancora o scroll no MESMO comentário ao prepender
  // histórico e desce até o fim quando um comentário novo foi enviado.
  useLayoutEffect(() => {
    const el = commentsListRef.current;
    if (!el) return;
    if (scrollToBottomRef.current) {
      scrollToBottomRef.current = false;
      // Uma âncora pendente de outro fluxo não deve ser aplicada depois.
      scrollAnchorRef.current = null;
      el.scrollTop = el.scrollHeight;
      return;
    }
    const anchor = scrollAnchorRef.current;
    if (!anchor) return;
    scrollAnchorRef.current = null;
    const node = el.querySelector<HTMLElement>(`[data-comment-id="${anchor.id}"]`);
    if (node) el.scrollTop = anchor.scrollTop + (node.offsetTop - anchor.top);
  }, [items.length]);

  return (
    <>
      {hasInternalComments && (
        <div className="mb-3 flex items-center gap-1.5" role="group" aria-label="Filtrar visibilidade dos comentários">
          {(
            [
              { id: 'all', label: 'Todos' },
              { id: 'public', label: 'Públicos' },
              { id: 'internal', label: 'Internos' },
            ] as const
          ).map(opt => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={visibilityFilter === opt.id}
              onClick={() => setVisibilityFilter(opt.id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                visibilityFilter === opt.id
                  ? 'bg-primary/15 text-primary'
                  : 'text-muted hover:bg-surface-hover hover:text-foreground'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}
      <div ref={commentsListRef} className="max-h-[60dvh] space-y-3 overflow-y-auto pr-1 sm:max-h-[65dvh]">
        {comments.isLoading && <Loading />}
        {comments.isError && !comments.isLoading && (
          <div className="flex flex-col items-center gap-2 py-4 text-center text-sm text-danger">
            <span>Erro ao carregar comentários.</span>
            <Button size="sm" variant="ghost" onClick={() => void comments.refetch()}>
              Tentar novamente
            </Button>
          </div>
        )}
        {!comments.isError && comments.data?.hasMore && (
          <div className="flex justify-center pb-1">
            <Button
              size="sm"
              variant="ghost"
              disabled={comments.isFetching}
              onClick={loadOlderComments}
              title="Carregar os comentários anteriores a estes"
            >
              Carregar comentários mais antigos
            </Button>
          </div>
        )}
        {!comments.isError &&
          filteredItems.map(c => {
            const own = isOwnComment(c.author);
            // Classe por combinação (proprio/suporte x publico/interno): uma única
            // classe de cor de borda por balão, sem depender da ordem do Tailwind.
            const deleted = Boolean(c.deletedAt);
            const bubbleTone = deleted
              ? 'bg-surface-light/60 text-muted rounded-bl-md border border-dashed border-danger/50'
              : own
                ? c.isInternal
                  ? 'bg-primary text-white rounded-br-md border border-warning/40'
                  : 'bg-primary text-white rounded-br-md'
                : c.isInternal
                  ? 'bg-surface-light text-foreground rounded-bl-md border border-warning/40'
                  : 'bg-surface-light text-foreground rounded-bl-md border border-border';
            const commentAttachments = Array.isArray(c.attachments) ? c.attachments : [];
            return (
              <div
                key={c.id}
                id={`comment-${c.id}`}
                data-comment-id={c.id}
                className={`flex flex-col ${own ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[92%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap break-words sm:max-w-[85%] ${bubbleTone}`}
                >
                  {/* Excluído continua LEGÍVEL: o conteúdo não é apagado, só marcado. */}
                  {deleted ? (
                    <em className="opacity-80">{c.content}</em>
                  ) : (
                    renderCommentWithLinks(c.content, own)
                  )}

                  {commentAttachments.length > 0 && (
                    <div className={`mt-2 flex flex-wrap gap-2 ${deleted ? 'opacity-60' : ''}`}>
                      {commentAttachments.map((attachment) => (
                        <AttachmentPreviewButton
                          key={attachment.id}
                          ticketId={ticketId}
                          commentId={c.id}
                          attachment={attachment}
                        />
                      ))}
                    </div>
                  )}
                </div>
                <div className="mt-1 flex items-center gap-2 text-xs text-muted">
                  <span className="text-sm font-medium text-foreground">{c.author}</span>
                  {(c.authorClientUserId || c.authorAuthMethod) && (
                    <RequesterIdentityBadge
                      requesterClientUserId={c.authorClientUserId}
                      requesterAuthMethod={c.authorAuthMethod}
                    />
                  )}
                  <span className="text-xs text-muted">{formatDateTime(c.createdAt)}</span>
                  {(c as unknown as { sourceChannel?: string }).sourceChannel === 'email_inbound' && (
                    <Badge color="primary">Via E-mail</Badge>
                  )}
                  {(c as unknown as { sourceChannel?: string }).sourceChannel === 'magic_link' && (
                    <Badge color="primary">Link Público</Badge>
                  )}
                  {(() => {
                    const raw = (c as unknown as { aiAnalysisJson?: string | null }).aiAnalysisJson;
                    if (!raw) return null;
                    try {
                      const parsed = JSON.parse(raw) as { PromptInjectionSuspected?: boolean; promptInjectionSuspected?: boolean };
                      if (parsed.PromptInjectionSuspected || parsed.promptInjectionSuspected) {
                        return <Badge color="warning">Alerta Prompt Injection</Badge>;
                      }
                    } catch { /* ignore */ }
                    return null;
                  })()}
                  {c.isInternal && <Badge color="warning"><Icon name="lock" className="mr-1 h-3 w-3" />Interno</Badge>}
                  {deleted && (
                    <Badge color="danger">
                      <Icon name="delete" className="mr-1 h-3 w-3" />
                      Excluído{c.deletedBy ? ` por ${c.deletedBy}` : ''}
                    </Badge>
                  )}
                  {!deleted && (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 rounded px-1 text-xs text-muted hover:text-danger"
                      onClick={() => setDeleteCommentId(c.id)}
                      title="Excluir comentário"
                    >
                      <Icon name="delete" className="h-3 w-3" />
                      Excluir
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        {!comments.isError && !comments.isLoading && items.length === 0 && (
          <p className="text-sm text-muted py-4 text-center">Sem comentários ainda</p>
        )}
      </div>
      <TicketAttachmentsStrip ticketId={ticketId} />
      <CommentForm
        ticketId={ticketId}
        clientId={clientId}
        siteId={siteId}
        clientName={clientName}
        currentUserName={currentUserName}
        capabilities={capabilities}
        draftSeed={draftSeed}
        onDraftSeedConsumed={onDraftSeedConsumed}
        onOpenAttachments={onOpenAttachments}
        onAdded={() => {
          // Garante que a 1ª página esteja ativa: a invalidação da mutation só
          // refaz queries ativas.
          setCursor(undefined);
          // A conversa é cronológica e o comentário novo entra no FIM: desce
          // até lá para o autor ver o que acabou de enviar.
          scrollToBottomRef.current = true;
        }}
      />
      <ConfirmDialog
        open={Boolean(deleteCommentId)}
        title="Excluir comentário"
        message="Excluir este comentário? Ele continua visível no histórico, marcado como excluído."
        confirmLabel="Excluir"
        tone="danger"
        isLoading={removeComment.isPending}
        onConfirm={handleConfirmDeleteComment}
        onClose={() => {
          if (!removeComment.isPending) setDeleteCommentId(null);
        }}
      />
    </>
  );
}

type TimelineCategoryFilter = 'all' | 'comments' | 'workflow' | 'assignment' | 'sla' | 'chat';

function matchesTimelineCategory(activityType: string, category: TimelineCategoryFilter): boolean {
  if (category === 'all') return true;
  if (category === 'comments') return activityType === 'Commented' || activityType === 'CommentDeleted' || activityType === 'AttachmentAdded';
  if (category === 'workflow') return activityType === 'StateChanged' || activityType === 'Created' || activityType === 'Reopened' || activityType === 'Closed';
  if (category === 'assignment') return activityType === 'Assigned' || activityType === 'DepartmentChanged';
  if (category === 'sla') return activityType.toLowerCase().includes('sla');
  if (category === 'chat') return activityType === 'ChatStarted' || activityType === 'ChatEnded';
  return true;
}

function TimelinePanel({
  ticketId,
  onOpenComments,
  onOpenChat,
}: {
  ticketId: string;
  onOpenComments?: () => void;
  onOpenChat?: () => void;
}) {
  const timeline = useTicketTimeline(ticketId);
  const [categoryFilter, setCategoryFilter] = useState<TimelineCategoryFilter>('all');

  if (timeline.isLoading) return <Loading />;
  if (timeline.isError) {
    return (
      <div className="flex flex-col items-center gap-2 py-4 text-center text-sm text-danger">
        <span>Erro ao carregar timeline.</span>
        <Button size="sm" variant="ghost" onClick={() => void timeline.refetch()}>
          Tentar novamente
        </Button>
      </div>
    );
  }

  const entries = timeline.data ?? [];

  if (entries.length === 0) {
    return <p className="text-sm text-muted py-4 text-center">Nenhum evento registrado</p>;
  }

  const filteredEntries = entries.filter(entry => matchesTimelineCategory(entry.activityType, categoryFilter));
  const groups = groupTimelineByDay(filteredEntries);

  return (
    <div className="min-h-[16rem] max-h-[65dvh] space-y-4 overflow-y-auto pr-1 sm:min-h-[24rem] sm:max-h-[70dvh]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filtrar eventos da timeline">
          {(
            [
              { id: 'all', label: 'Todos' },
              { id: 'comments', label: 'Comentários' },
              { id: 'workflow', label: 'Workflow' },
              { id: 'assignment', label: 'Atribuições' },
              { id: 'sla', label: 'SLA' },
              { id: 'chat', label: 'Chat' },
            ] as const
          ).map(cat => (
            <button
              key={cat.id}
              type="button"
              aria-pressed={categoryFilter === cat.id}
              onClick={() => setCategoryFilter(cat.id)}
              className={`rounded-lg px-2 py-1 text-xs font-medium transition-colors ${
                categoryFilter === cat.id
                  ? 'bg-primary/15 text-primary'
                  : 'text-muted hover:bg-surface-hover hover:text-foreground'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted">
            {categoryFilter === 'all'
              ? `${entries.length} evento(s)`
              : `${filteredEntries.length} de ${entries.length} evento(s)`}
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void timeline.refetch()}
            disabled={timeline.isFetching}
            aria-label="Atualizar timeline"
            title="Atualizar timeline"
          >
            <Icon name="refresh" className={`h-4 w-4 ${timeline.isFetching ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>
      {groups.length === 0 && (
        <p className="py-6 text-center text-sm text-muted">Nenhum evento nesta categoria.</p>
      )}

      {groups.map((group) => (
        <div key={group.key}>
          <div className="mb-2 flex items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">
              {group.label}
            </span>
            <span className="h-px flex-1 bg-border" />
          </div>

          <div className="space-y-3">
            {group.items.map((entry) => {
              const meta = timelineMetaFor(entry.activityType);

              return (
                <div key={entry.id} className="flex gap-3">
                  <div
                    className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${TIMELINE_TONE_CLASS[meta.tone]}`}
                  >
                    <Icon name={meta.icon} className="h-3.5 w-3.5" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-foreground">{meta.label}</span>
                      <span
                        className="text-xs text-muted"
                        title={formatDateTime(entry.createdAt)}
                      >
                        {formatRelativeTime(entry.createdAt)}
                      </span>
                    </div>

                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {entry.description ?? meta.label}
                    </p>

                    <p className="mt-0.5 text-[11px] text-muted">
                      {entry.changedByName ?? 'Sistema'}
                    </p>

                    {entry.activityType === 'Commented' && onOpenComments && (
                      <button
                        type="button"
                        onClick={onOpenComments}
                        className="mt-1 text-[11px] text-primary hover:underline"
                      >
                        Ver comentários
                      </button>
                    )}

                    {(entry.activityType === 'ChatStarted' || entry.activityType === 'ChatEnded') && onOpenChat && (
                      <button
                        type="button"
                        onClick={onOpenChat}
                        className="mt-1 text-[11px] text-primary hover:underline"
                      >
                        Ver conversa
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function CommentForm({
  ticketId,
  clientId,
  siteId,
  clientName,
  currentUserName,
  capabilities,
  draftSeed,
  onDraftSeedConsumed,
  onAdded,
  onOpenAttachments,
}: {
  ticketId: string;
  clientId?: string | null;
  siteId?: string | null;
  clientName?: string;
  currentUserName?: string;
  capabilities?: { canExecuteRunbook?: boolean; canSeeInternalNotes?: boolean; canTreat?: boolean };
  draftSeed?: CommentSeed | null;
  onDraftSeedConsumed?: (nonce: number) => void;
  onAdded?: () => void;
  /** Atalho para a aba Anexos quando o arquivo excede o limite da conversa. */
  onOpenAttachments?: () => void;
}) {
  const addComment = useAddComment();
  const suggestReplyInline = useTicketAiSuggestReply(ticketId);
  const macrosQuery = useTicketMacros({ includeGlobal: true });
  const draftStorageKey = `ticket_comment_draft:${ticketId}`;
  const [content, setContent] = useState(() => {
    try {
      return sessionStorage.getItem(draftStorageKey) ?? '';
    } catch {
      return '';
    }
  });
  useEffect(() => {
    try {
      if (content) sessionStorage.setItem(draftStorageKey, content);
      else sessionStorage.removeItem(draftStorageKey);
    } catch {
      // ignore storage errors
    }
  }, [content, draftStorageKey]);
  const [isInternal, setIsInternal] = useState(false);

  const prepareCommentUpload = usePrepareCommentUpload();
  const completeCommentUpload = useCompleteCommentUpload();
  const attachmentSettingsQuery = useEffectiveTicketAttachmentSettings(siteId ?? null, clientId ?? null);
  const fileRef = useRef<HTMLInputElement>(null);
  type PendingFile = {
    key: string;
    file: File;
    fileName: string;
    status: 'queued' | 'uploading' | 'done' | 'error';
    error?: string;
  };
  const [pending, setPending] = useState<PendingFile[]>([]);
  const uploading = pending.some((item) => item.status === 'uploading');

  // Limite/tipos do nível conversa vêm do TicketAttachmentSettings unificado
  // (comentários, chat do chamado, chat de suporte e chat de IA/LLM).
  const commentAttachmentsEnabled = attachmentSettingsQuery.data?.enabled !== false;

  const commentLimitBytes = useMemo(() => {
    const raw = attachmentSettingsQuery.data?.maxFileSizeBytes;
    return typeof raw === 'number' && raw > 0 ? raw : 10 * 1024 * 1024;
  }, [attachmentSettingsQuery.data]);

  const commentFilterMode = attachmentSettingsQuery.data?.filterMode ?? 'allowlist';

  const commentAllowedTypes = useMemo(() => {
    const raw = attachmentSettingsQuery.data?.allowedContentTypes;
    const types = Array.isArray(raw)
      ? raw.map((value) => value.trim().toLowerCase()).filter(Boolean)
      : [];
    return types.length > 0
      ? types
      : ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  }, [attachmentSettingsQuery.data]);

  const commentBlockedTypes = useMemo(() => {
    const raw = attachmentSettingsQuery.data?.blockedContentTypes;
    return Array.isArray(raw)
      ? raw.map((value) => value.trim().toLowerCase()).filter(Boolean)
      : [];
  }, [attachmentSettingsQuery.data]);

  const uploadOne = async (commentId: string, entry: PendingFile) => {
    const { file } = entry;
    setPending((prev) =>
      prev.map((item) => (item.key === entry.key ? { ...item, status: 'uploading' } : item)),
    );

    const contentType = file.type || 'application/octet-stream';
    try {
      const prepared = await prepareCommentUpload.mutateAsync({
        ticketId,
        commentId,
        data: { fileName: file.name, contentType, sizeBytes: file.size },
      });

      const response = await fetch(prepared.uploadUrl, {
        method: prepared.httpMethod || 'PUT',
        headers: { 'Content-Type': contentType },
        body: file,
      });
      if (!response.ok) throw new Error(`upload HTTP ${response.status}`);

      await completeCommentUpload.mutateAsync({
        ticketId,
        commentId,
        data: {
          attachmentId: prepared.attachmentId,
          objectKey: prepared.objectKey,
          fileName: file.name,
          contentType,
          sizeBytes: file.size,
          // Ignorado pelo backend (autoria vem do token), mas exigido pelo tipo.
          uploadedBy: '',
        },
      });

      setPending((prev) =>
        prev.map((item) => (item.key === entry.key ? { ...item, status: 'done' } : item)),
      );
      toast.success(`Anexo enviado: ${file.name}`);
    } catch (error) {
      const detail = error instanceof Error && error.message ? error.message : 'falha no anexo';
      setPending((prev) =>
        prev.map((item) => (item.key === entry.key ? { ...item, status: 'error', error: detail } : item)),
      );
      toast.error(`Não foi possível anexar ${file.name} — ${detail}`);
    }
  };

  const handleFiles = (files: FileList | File[] | null) => {
    if (!files) return;
    if (!commentAttachmentsEnabled) {
      toast.error('Anexos estão desabilitados nas configurações do servidor.');
      return;
    }
    Array.from(files).forEach((file) => {
      const contentType = (file.type || 'application/octet-stream').split(';')[0].trim().toLowerCase();
      const key = `${file.name}:${file.size}:${Date.now()}:${Math.random().toString(16).slice(2)}`;

      if (commentFilterMode === 'denylist') {
        if (commentBlockedTypes.includes(contentType)) {
          toast.error(`Tipo de arquivo bloqueado pelas configurações do servidor: ${file.name}.`);
          return;
        }
      } else if (!commentAllowedTypes.includes(contentType)) {
        toast.error(
          `Tipo não permitido na conversa: ${file.name}. Para outros formatos use a aba Anexos.`,
        );
        return;
      }

      if (file.size > commentLimitBytes) {
        // Aviso com o limite — o arquivo NÃO é movido automaticamente para o
        // repositório: mostramos o atalho e o usuário decide (o repositório tem
        // fluxo próprio, com outros limites e upload resumível).
        toast.error(
          `${file.name} (${formatBytes(file.size)}) excede o limite de anexo de comentário ` +
            `(${formatBytes(commentLimitBytes)}). Envie pela aba Anexos (repositório do chamado).`,
        );
        onOpenAttachments?.();
        return;
      }

      setPending((prev) => [...prev, { key, file, fileName: file.name, status: 'queued' }]);
    });
  };

  const macroOptions = [
    { value: '', label: 'Inserir macro...' },
    ...(macrosQuery.data ?? []).map((m) => ({ value: m.id, label: m.name })),
  ];
  const applyMacro = (id: string) => {
    if (!id) return;
    const macro = (macrosQuery.data ?? []).find((m) => m.id === id);
    if (!macro) return;
    const resolved = macro.content
      .split('{ticket_id}').join(ticketId)
      .split('{cliente}').join(clientName || '')
      .split('{tecnico}').join(currentUserName || '');
    setContent((prev) => {
      const base = prev.trimEnd();
      return base ? `${base}\n\n${resolved}` : resolved;
    });
  };

  useEffect(() => {
    if (!draftSeed?.content) return;

    setContent(draftSeed.content);
    setIsInternal(Boolean(draftSeed.isInternal));
    onDraftSeedConsumed?.(draftSeed.nonce);
  }, [draftSeed?.nonce]);

  const hasQueuedAttachments = pending.some((item) => item.status === 'queued');
  const canSubmit = !uploading && (content.trim().length >= 1 || hasQueuedAttachments);

  const handleSubmit = () => {
    const trimmed = content.trim();
    const queued = pending.filter((item) => item.status === 'queued');
    if (trimmed.length === 0 && queued.length === 0) return;
    if (uploading) {
      toast.error('Aguarde o envio dos anexos terminar.');
      return;
    }
    const payloadContent = trimmed.length > 0 ? trimmed : 'Anexo enviado';
    const sendInternal = Boolean(capabilities?.canSeeInternalNotes) && isInternal;
    addComment.mutate(
      // Autoria é derivada do token no backend — não enviar author.
      { id: ticketId, data: { content: payloadContent, isInternal: sendInternal } },
      {
        onSuccess: (created) => {
          setContent('');
          setIsInternal(false);
          // O comentário nasce ANTES dos anexos: o anexo de conversa é filho do
          // comentário (EntityType "TicketComment"), não do chamado.
          const createdId =
            (created as { commentId?: string } | undefined)?.commentId ??
            (created as { id?: string } | undefined)?.id;
          if (createdId && queued.length > 0) {
            void (async () => {
              for (const entry of queued) {
                // Sequencial de propósito: o backend rejeita complete-upload em
                // paralelo com o mesmo comentário em alguns providers.
                await uploadOne(createdId, entry);
              }
              setPending((prev) => prev.filter((item) => item.status !== 'done'));
            })();
          } else if (queued.length > 0) {
            setPending((prev) =>
              prev.map((item) =>
                item.status === 'queued'
                  ? { ...item, status: 'error', error: 'comentário não devolveu id' }
                  : item,
              ),
            );
            toast.error('Comentário criado, mas não foi possível anexar os arquivos.');
          }
          // Garante que o comentário recém-criado apareça sem F5.
          onAdded?.();
          toast.success('Comentário adicionado');
        },
        onError:   (err) => toast.error(err instanceof Error && err.message ? err.message : 'Erro ao adicionar comentário'),
      },
    );
  };

  return (
    <div className="mt-4 space-y-3 border-t border-border pt-4">
      {(macrosQuery.data?.length ?? 0) > 0 && (
        <Select
          aria-label="Inserir macro de resposta"
          options={macroOptions}
          value=""
          onChange={(event) => applyMacro(event.target.value)}
        />
      )}
      {(capabilities?.canExecuteRunbook ?? false) && (
        <TicketRunbookPanel ticketId={ticketId} macros={macrosQuery.data ?? []} />
      )}
      {/* O print colado (Ctrl+V) da ferramenta de captura entra como anexo. */}
      <div
        onPaste={(event) => {
          const files = event.clipboardData?.files;
          if (files && files.length > 0) {
            event.preventDefault();
            handleFiles(files);
          }
        }}
      >
        <TextArea
          placeholder={isInternal ? 'Escreva uma nota interna... (Ctrl+Enter para enviar)' : 'Escreva um comentário... (Ctrl+Enter para enviar)'}
          value={content}
          onChange={e => setContent(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              handleSubmit();
            }
          }}
          className={isInternal ? 'border-warning/60 bg-warning/5' : undefined}
        />
      </div>
      {pending.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {pending.map((item) => (
            <span key={item.key} className="flex items-center gap-2 rounded-lg border border-border bg-surface-light px-2 py-1 text-xs">
              <Icon name="attach_file" className="h-3 w-3" />
              <span className="max-w-[180px] truncate">{item.fileName}</span>
              {item.status === 'uploading' && <Icon name="progress_activity" className="h-3 w-3 animate-spin" />}
              {item.status === 'done' && <Icon name="check_circle" className="h-3 w-3 text-success" />}
              {item.status === 'error' && (
                <>
                  <Icon name="cancel" className="h-3 w-3 text-danger" />
                  <span className="text-danger" title={item.error}>falhou</span>
                </>
              )}
              {(item.status === 'queued' || item.status === 'error') && (
                <button
                  type="button"
                  aria-label={`Remover ${item.fileName}`}
                  onClick={() => setPending((prev) => prev.filter((p) => p.key !== item.key))}
                  className="rounded p-0.5 text-muted hover:bg-surface-hover hover:text-foreground"
                >
                  <Icon name="close" className="h-3 w-3" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <input
            ref={fileRef}
            type="file"
            multiple
            hidden
            onChange={(event) => {
              handleFiles(event.target.files);
              event.target.value = '';
            }}
          />
          <Button
            size="sm"
            variant="ghost"
            onClick={() => fileRef.current?.click()}
            disabled={uploading || !commentAttachmentsEnabled}
            title={
              commentAttachmentsEnabled
                ? `Anexar arquivo ou print (ou cole com Ctrl+V). Limite: ${formatBytes(commentLimitBytes)}`
                : 'Anexos desabilitados nas configurações do servidor'
            }
          >
            <Icon name="attach_file" className="h-4 w-4" /> Anexar
          </Button>
          {(capabilities?.canTreat ?? false) && (
            <Button
              size="sm"
              variant="ghost"
              loading={suggestReplyInline.isPending}
              onClick={() =>
                suggestReplyInline.mutate(ticketId, {
                  onSuccess: (res) => {
                    setContent(res.suggestedReply);
                    toast.success('Resposta gerada pela IA.');
                  },
                  onError: (err) =>
                    toast.error(err instanceof Error && err.message ? err.message : 'Erro ao gerar resposta com IA.'),
                })
              }
            >
              <Icon name="smart_toy" className="h-4 w-4" /> Gerar resposta sugerida
            </Button>
          )}
          {(capabilities?.canSeeInternalNotes ?? false) && (
            <>
              <label className="flex items-center gap-2 text-sm text-muted">
                <input type="checkbox" checked={isInternal} onChange={e => setIsInternal(e.target.checked)} className="rounded bg-surface-light border-border" />
                {isInternal ? <Icon name="lock" className="h-3.5 w-3.5" /> : <Icon name="lock_open" className="h-3.5 w-3.5" />}
                Nota interna
              </label>
              {isInternal && (
                <Badge color="warning">Visível apenas para a equipe</Badge>
              )}
            </>
          )}
        </div>
        <Button size="sm" onClick={handleSubmit} loading={addComment.isPending} disabled={!canSubmit}>
          <Icon name="send" className="h-4 w-4" /> Enviar
        </Button>
      </div>
    </div>
  );
}

// -- Attachments Panel --------------------------------------------------------

type UploadStatus = 'idle' | 'preparing' | 'uploading' | 'confirming' | 'done' | 'error';

interface FileEntry {
  file: File;
  status: UploadStatus;
  error?: string;
}

const formatBytes = (bytes: number) => formatBytesBase(bytes, '0 B');

/**
 * Miniatura do anexo: imagens são baixadas pela API autenticada (blob) e
 * exibidas como preview; qualquer outro tipo cai no ícone de arquivo.
 */
function AttachmentThumb({ ticketId, commentId, attachment, size = 'md' }: {
  ticketId: string;
  /** Quando presente, o anexo pertence ao COMENTÁRIO (conversa), não ao chamado. */
  commentId?: string | null;
  attachment: { id: string; fileName: string; contentType?: string | null };
  size?: 'sm' | 'md';
}) {
  const [url, setUrl] = useState<string | null>(null);
  const isImage = isImageAttachment(attachment.contentType, attachment.fileName);
  const dimension = size === 'sm' ? 'h-8 w-8' : 'h-12 w-12';

  useEffect(() => {
    if (!isImage) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    const request = commentId
      ? ticketsApi.downloadCommentAttachment(ticketId, commentId, attachment.id)
      : ticketsApi.downloadAttachment(ticketId, attachment.id);
    request
      .then(({ blob }) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        /* sem preview: mantém o ícone */
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [ticketId, commentId, attachment.id, isImage]);

  if (!isImage || !url) {
    return <Icon name="draft" className="h-4 w-4 shrink-0 text-muted" />;
  }

  return (
    <img
      src={url}
      alt={attachment.fileName}
      className={`${dimension} shrink-0 rounded border border-border object-cover`}
    />
  );
}

/**
 * Anexo (de comentário ou do chamado) cujo conteúdo é imagem. A imagem NÃO
 * baixa ao clicar: abre no modal (lightbox) usando o mesmo blob autenticado da
 * miniatura, e um preview maior aparece no hover. Arquivos que não são imagem
 * continuam baixando.
 */
function AttachmentPreviewButton({
  ticketId,
  commentId,
  attachment,
  buttonClassName = 'flex items-center gap-2 rounded-lg border border-border bg-background/60 px-2 py-1 text-left hover:border-primary/60',
  fileNameClassName = 'max-w-[160px] truncate text-xs',
}: {
  ticketId: string;
  /** Quando presente, o anexo pertence ao COMENTÁRIO (conversa). */
  commentId?: string | null;
  attachment: { id: string; fileName: string; contentType?: string | null; sizeBytes?: number };
  /** Classes do botão (o bloco "Anexos do chamado" usa o tom surface). */
  buttonClassName?: string;
  fileNameClassName?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [hover, setHover] = useState<{ top: number; left: number; below: boolean } | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [videoModalOpen, setVideoModalOpen] = useState(false);
  const [videoLoading, setVideoLoading] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // URL do blob: criada sob demanda e revogada UMA vez, no unmount.
  const objectUrlRef = useRef<string | null>(null);
  const aliveRef = useRef(true);
  const isImage = isImageAttachment(attachment.contentType, attachment.fileName);
  const isVideo = isVideoAttachment(attachment.contentType, attachment.fileName);

  // Um único download autenticado serve miniatura, hover e modal. O anexo é do
  // COMENTÁRIO quando há commentId; senão, do repositório do chamado.
  const loadAttachment = () =>
    commentId
      ? ticketsApi.downloadCommentAttachment(ticketId, commentId, attachment.id)
      : ticketsApi.downloadAttachment(ticketId, attachment.id);

  /** Garante a URL do blob mesmo quando o clique chega ANTES do load terminar. */
  const ensureImageUrl = async (): Promise<string | null> => {
    if (objectUrlRef.current) return objectUrlRef.current;
    try {
      const { blob } = await loadAttachment();
      const created = URL.createObjectURL(blob);
      if (!aliveRef.current) {
        URL.revokeObjectURL(created);
        return null;
      }
      // Corrida: outro caminho já criou a URL enquanto esta buscava.
      if (objectUrlRef.current) {
        URL.revokeObjectURL(created);
        return objectUrlRef.current;
      }
      objectUrlRef.current = created;
      setUrl(created);
      return created;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    aliveRef.current = true;
    if (isImage) void ensureImageUrl();
    return () => {
      aliveRef.current = false;
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
    // ensureImageUrl é recriada a cada render; as dependências reais são as de
    // identidade do anexo abaixo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticketId, commentId, attachment.id, isImage]);

  const download = () => {
    void loadAttachment()
      .then(({ blob, fileName }) => triggerBlobDownload(blob, fileName || attachment.fileName))
      .catch(() => toast.error('Não foi possível abrir o anexo.'));
  };

  const showHoverPreview = () => {
    if (!isImage || !url) return;
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    // Abaixo quando não houver espaço para o preview (até 288px) acima do botão.
    const below = rect.top < 300;
    setHover({ top: below ? rect.bottom + 8 : rect.top - 8, left: rect.left + rect.width / 2, below });
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          if (isVideo) {
            if (url) {
              setVideoModalOpen(true);
              return;
            }
            setVideoLoading(true);
            void ensureImageUrl()
              .then((created) => {
                if (!aliveRef.current) return;
                if (created) setVideoModalOpen(true);
                else toast.error('Não foi possível carregar o vídeo.');
              })
              .finally(() => {
                if (aliveRef.current) setVideoLoading(false);
              });
            return;
          }
          if (!isImage) {
            download();
            return;
          }
          setHover(null);
          if (url) {
            setLightboxOpen(true);
            return;
          }
          // Rede lenta/falha: busca o blob e abre o modal — não baixa o arquivo.
          void ensureImageUrl().then(created => {
            if (created) setLightboxOpen(true);
            else if (aliveRef.current) toast.error('Não foi possível abrir a imagem.');
          });
        }}
        onMouseEnter={showHoverPreview}
        onMouseLeave={() => setHover(null)}
        title={`${attachment.fileName} — ${formatBytes(attachment.sizeBytes ?? 0)}${isImage ? ' (clique para ampliar)' : isVideo ? ' (clique para assistir)' : ''}`}
        className={buttonClassName}
      >
        {isImage && url ? (
          <img
            src={url}
            alt={attachment.fileName}
            className="h-8 w-8 shrink-0 rounded border border-border object-cover"
          />
        ) : isVideo ? (
          <Icon name="videocam" className={`h-4 w-4 shrink-0 text-primary${videoLoading ? ' animate-pulse' : ''}`} />
        ) : (
          <Icon name="draft" className="h-4 w-4 shrink-0 text-muted" />
        )}
        <span className={fileNameClassName}>{attachment.fileName}</span>
      </button>
      {hover && url &&
        createPortal(
          <div
            className="pointer-events-none fixed z-[120]"
            style={{
              top: hover.top,
              left: hover.left,
              transform: `translate(-50%, ${hover.below ? '0' : '-100%'})`,
            }}
          >
            <img
              src={url}
              alt={attachment.fileName}
              className="max-h-72 max-w-[min(420px,80vw)] rounded-lg border border-border bg-surface object-contain p-1 shadow-2xl"
            />
          </div>,
          document.body,
        )}
      <ImageLightbox
        open={lightboxOpen}
        src={url}
        alt={attachment.fileName}
        onClose={() => setLightboxOpen(false)}
        onError={() => {
          // Arquivo que se diz imagem mas não renderiza (corrompido/renomeado):
          // entrega o arquivo em vez de deixar o modal em branco.
          toast.error('Não foi possível exibir o anexo. Baixando o arquivo…');
          setLightboxOpen(false);
          download();
        }}
      />
      {videoModalOpen && url &&
        createPortal(
          <div
            className="fixed inset-0 z-[130] flex items-center justify-center bg-black/75 p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setVideoModalOpen(false);
            }}
          >
            <div className="flex max-h-[90vh] max-w-[92vw] flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-2xl">
              <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
                <span className="truncate text-sm font-medium text-foreground">{attachment.fileName}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={download}
                    className="rounded-md border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-surface-light"
                  >
                    Baixar
                  </button>
                  <button
                    type="button"
                    onClick={() => setVideoModalOpen(false)}
                    className="rounded-md px-2 py-1 text-sm text-muted hover:bg-surface-light hover:text-foreground"
                    aria-label="Fechar"
                  >
                    ×
                  </button>
                </div>
              </div>
              <video
                src={url}
                controls
                autoPlay
                playsInline
                className="max-h-[78vh] max-w-[88vw] bg-black"
              />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/**
 * Anexos do CHAMADO logo abaixo dos comentários. A API guarda o anexo no
 * chamado (não vinculado ao comentário), então a lista aparece no mesmo lugar
 * do composer — com miniatura quando for imagem.
 */
function TicketAttachmentsStrip({ ticketId }: { ticketId: string }) {
  const attachments = useTicketAttachments(ticketId);
  const items = Array.isArray(attachments.data?.items) ? attachments.data.items : [];

  if (items.length === 0) return null;

  return (
    <div className="mt-3">
      <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Anexos do chamado</p>
      <div className="flex flex-wrap gap-2">
        {items.map((a) => (
          <AttachmentPreviewButton
            key={a.id}
            ticketId={ticketId}
            attachment={a}
            buttonClassName="flex items-center gap-2 rounded-lg border border-border bg-surface-light px-2 py-1 text-left hover:border-primary/60"
            fileNameClassName="max-w-[180px] truncate text-xs text-foreground"
          />
        ))}
      </div>
    </div>
  );
}
function AttachmentsPanel({
  ticketId,
  siteId,
  clientId,
  uploadedBy,
  defaultRecipientEmail,
}: {
  ticketId: string
  siteId: string | null
  clientId: string | null
  uploadedBy: string
  defaultRecipientEmail?: string | null
}) {
  // Prioridade de herança: Site > Client > Server
  const siteSettings = useSiteTicketAttachmentSettings(siteId);
  const clientSettings = useClientTicketAttachmentSettings(!siteId ? clientId : null);
  const serverSettings = useTicketAttachmentSettings();

  // Determina qual config usar baseado na hierarquia.
  // Mesmo cuidado do useEffectiveTicketAttachmentSettings: a resolucao do valor
  // fica em useMemo, com os tres useQuery sempre montados na mesma ordem.
  const settings = useMemo(() => {
    if (siteId && siteSettings.data) return { data: siteSettings.data, isLoading: false };
    if (clientId && clientSettings.data) return { data: clientSettings.data, isLoading: false };
    return serverSettings;
  }, [
    siteId,
    clientId,
    siteSettings.data,
    clientSettings.data,
    serverSettings,
  ]);

  const prepare = usePrepareTicketUpload();
  const complete = useCompleteTicketUpload();

  // Aba consolidada: repositório (EntityType "Ticket") + conversa
  // (EntityType "TicketComment"), paginada NO SERVIDOR por /attachments/all.
  // Antes os anexos de conversa vinham dos comentários da primeira página:
  // num chamado com muitos comentários, os anexos antigos desapareciam.
  const [attachmentCursor, setAttachmentCursor] = useState<string | undefined>(undefined);
  const [attachmentPages, setAttachmentPages] = useState<
    CommentPage<import('@/api').TicketAttachmentEntry>[]
  >([]);
  const allAttachments = useAllTicketAttachments(ticketId, { cursor: attachmentCursor });

  useEffect(() => {
    setAttachmentPages([]);
    setAttachmentCursor(undefined);
  }, [ticketId]);

  useEffect(() => {
    const data = allAttachments.data;
    if (!data) return;
    setAttachmentPages(prev => upsertCommentPage(prev, attachmentCursor, data.items ?? []));
  }, [allAttachments.data, attachmentCursor]);
  const [originFilter, setOriginFilter] = useState<'all' | 'repository' | 'comment'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'image' | 'document' | 'other'>('all');
  const [periodFilter, setPeriodFilter] = useState<'all' | '7' | '30'>('all');
  const [search, setSearch] = useState('');
  const [downloadingCommentId, setDownloadingCommentId] = useState<string | null>(null);

  type UnifiedAttachment = {
    id: string;
    fileName: string;
    contentType: string;
    sizeBytes: number;
    createdAt: string;
    uploadedBy?: string | null;
    origin: 'repository' | 'comment';
    commentId?: string;
    author?: string;
    deletedComment?: boolean;
  };

  const unified = useMemo<UnifiedAttachment[]>(
    () =>
      attachmentPages
        .flatMap(page => page.items)
        .map(a => ({
          id: a.id,
          fileName: a.fileName,
          contentType: a.contentType ?? '',
          sizeBytes: a.sizeBytes ?? 0,
          createdAt: a.createdAt,
          uploadedBy: a.uploadedBy,
          origin: a.origin === 'comment' ? ('comment' as const) : ('repository' as const),
          commentId: a.commentId ?? undefined,
          author: a.commentAuthor ?? undefined,
          deletedComment: Boolean(a.commentDeleted),
        })),
    [attachmentPages],
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const cutoff =
      periodFilter === 'all' ? 0 : Date.now() - Number(periodFilter) * 24 * 60 * 60 * 1000;

    return unified.filter((item) => {
      if (originFilter !== 'all' && item.origin !== originFilter) return false;

      const mime = item.contentType.toLowerCase();
      const isImage = mime.startsWith('image/');
      const isDocument = mime === 'application/pdf' || mime.startsWith('text/');
      if (typeFilter === 'image' && !isImage) return false;
      if (typeFilter === 'document' && !isDocument) return false;
      if (typeFilter === 'other' && (isImage || isDocument)) return false;

      if (cutoff > 0 && new Date(item.createdAt).getTime() < cutoff) return false;

      if (
        term &&
        !item.fileName.toLowerCase().includes(term) &&
        !String(item.uploadedBy ?? '').toLowerCase().includes(term) &&
        !String(item.author ?? '').toLowerCase().includes(term)
      ) {
        return false;
      }
      return true;
    });
  }, [unified, originFilter, typeFilter, periodFilter, search]);

  const openUnified = async (item: UnifiedAttachment) => {
    if (item.origin === 'comment' && item.commentId) {
      setDownloadingCommentId(item.id);
      try {
        const { blob, fileName } = await ticketsApi.downloadCommentAttachment(
          ticketId,
          item.commentId,
          item.id,
        );
        triggerBlobDownload(blob, fileName || item.fileName);
      } catch {
        toast.error('Não foi possível abrir o anexo.');
      } finally {
        setDownloadingCommentId(null);
      }
      return;
    }
    await handleDownload(item.id, item.fileName);
  };

  const [queue, setQueue] = useState<FileEntry[]>([]);
  const [uploading, setUploading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Baixa via API autenticada (blob) — um <a href> não envia Authorization.
  const handleDownload = async (attachmentId: string, fileName: string) => {
    setDownloadingId(attachmentId);
    try {
      const { blob, fileName: returnedName } = await ticketsApi.downloadAttachment(ticketId, attachmentId);
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = returnedName || fileName || 'anexo';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível baixar o anexo.');
    } finally {
      setDownloadingId(null);
    }
  };

  const cfg = settings.data;
  const isEnabled = cfg?.enabled !== false;

  const isDenylist = cfg?.filterMode === 'denylist';
  const blockedMimeList = useMemo(
    () => (cfg?.blockedContentTypes ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean),
    [cfg?.blockedContentTypes],
  );

  // Allowlist ÚNICA (todos os contextos). O limite da aba Anexos/repositório
  // do chamado é o de arquivos grandes (maxLargeFileSizeBytes, 2 GB padrão).
  const allowedMimeList = useMemo(
    () =>
      cfg?.allowedContentTypes?.length
        ? cfg.allowedContentTypes
        : ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
    [cfg?.allowedContentTypes],
  );
  const accept = isDenylist ? undefined : allowedMimeList.join(',');
  const acceptSummary = useMemo(
    () =>
      isDenylist
        ? {
            categories:
              blockedMimeList.length > 0
                ? [
                    'Todos os formatos',
                    `exceto ${blockedMimeList.length} bloqueado(s)`,
                  ]
                : ['Todos os formatos'],
            totalCount: 0,
            groups: [],
          }
        : summarizeAcceptedMimeTypes(allowedMimeList),
    [isDenylist, blockedMimeList, allowedMimeList],
  );
  const maxBytes = cfg?.maxLargeFileSizeBytes ?? 2147483648;

  const handleFiles = (files: FileList | null) => {
    if (!files || !isEnabled) return;
    const entries: FileEntry[] = [];
    for (const file of Array.from(files)) {
      if (file.size > maxBytes) {
        entries.push({ file, status: 'error', error: `Arquivo excede o limite de ${formatBytes(maxBytes)}` });
        continue;
      }
      const resolvedContentType = (file.type || 'application/octet-stream').split(';')[0].trim();
      const mimeLower = resolvedContentType.toLowerCase();
      if (isDenylist) {
        if (blockedMimeList.includes(mimeLower)) {
          entries.push({ file, status: 'error', error: `Tipo bloqueado: ${resolvedContentType}` });
          continue;
        }
      } else if (cfg?.allowedContentTypes) {
        const allowedLower = cfg.allowedContentTypes.map(t => t.trim().toLowerCase());
        if (!allowedLower.includes(mimeLower)) {
          entries.push({ file, status: 'error', error: `Tipo não permitido: ${file.type || 'desconhecido'}` });
          continue;
        }
      }
      entries.push({ file, status: 'idle' });
    }
    setQueue((q) => [...q, ...entries]);
  };

  const updateEntry = (idx: number, patch: Partial<FileEntry>) =>
    setQueue((q) => q.map((e, i) => (i === idx ? { ...e, ...patch } : e)));

  // Espelho da fila mais recente: o "Carregar/Enviar" não pode operar sobre um
  // snapshot antigo (item removido no meio do upload não deve ser enviado).
  const queueRef = useRef<FileEntry[]>([]);
  queueRef.current = queue;

  const uploadAll = async () => {
    if (uploading) return;
    const targetFiles = queue
      .filter((entry) => entry.status === 'idle')
      .map((entry) => entry.file);
    if (targetFiles.length === 0) return;
    setUploading(true);

    for (const file of targetFiles) {
      // Re-resolve pelo File: se o item foi removido da fila, pula; se a fila
      // mudou de ordem, o índice é recalculado no estado atual.
      const idx = queueRef.current.findIndex((entry) => entry.file === file);
      if (idx < 0) continue;
      const entry = queueRef.current[idx];
      const resolvedContentType = (entry.file.type || 'application/octet-stream').trim();
      updateEntry(idx, { status: 'preparing', error: undefined });

      let prepareRes: { attachmentId: string; objectKey: string; uploadUrl: string; httpMethod: string; expiresAtUtc: string };
      try {
        prepareRes = await prepare.mutateAsync({
          ticketId,
          data: {
            fileName: entry.file.name,
            contentType: resolvedContentType,
            sizeBytes: entry.file.size,
          },
        });
      } catch (err) {
        updateEntry(idx, { status: 'error', error: err instanceof Error ? err.message : 'Erro ao preparar upload' });
        continue;
      }

      updateEntry(idx, { status: 'uploading' });
      try {
        const res = await fetch(prepareRes.uploadUrl, {
          method: prepareRes.httpMethod,
          headers: { 'Content-Type': resolvedContentType },
          body: entry.file,
        });
        if (!res.ok) throw new Error(`Upload falhou: ${res.status} ${res.statusText}`);
      } catch (err) {
        updateEntry(idx, { status: 'error', error: err instanceof Error ? err.message : 'Erro no upload' });
        continue;
      }

      updateEntry(idx, { status: 'confirming' });
      try {
        await complete.mutateAsync({
          ticketId,
          data: {
            attachmentId: prepareRes.attachmentId,
            objectKey: prepareRes.objectKey,
            fileName: entry.file.name,
            contentType: resolvedContentType,
            sizeBytes: entry.file.size,
            uploadedBy,
          },
        });
        updateEntry(idx, { status: 'done' });
      } catch (err) {
        updateEntry(idx, { status: 'error', error: err instanceof Error ? err.message : 'Erro ao confirmar upload' });
      }
    }

    setUploading(false);
  };

  const STATUS_ICON: Record<UploadStatus, React.ReactNode> = {
    idle: <Icon name="upload" className="h-4 w-4 text-muted" />,
    preparing: <Icon name="progress_activity" className="h-4 w-4 animate-spin text-sky-600 dark:text-sky-400" />,
    uploading: <Icon name="progress_activity" className="h-4 w-4 animate-spin text-sky-600 dark:text-sky-400" />,
    confirming: <Icon name="progress_activity" className="h-4 w-4 animate-spin text-sky-600 dark:text-sky-400" />,
    done: <Icon name="check_circle" className="h-4 w-4 text-success" />,
    error: <Icon name="cancel" className="h-4 w-4 text-danger" />,
  };

  const STATUS_LABEL: Record<UploadStatus, string> = {
    idle: 'Aguardando',
    preparing: 'Preparando',
    uploading: 'Enviando',
    confirming: 'Confirmando',
    done: 'Concluído',
    error: 'Erro',
  };

  return (
    <div className="space-y-4">
      <TicketUploadLinksPanel ticketId={ticketId} defaultRecipientEmail={defaultRecipientEmail} />

      {!isEnabled && (
        <div className="rounded-lg border border-warning/20 bg-warning/10 px-4 py-3 text-sm text-warning">
          Upload de anexos está desabilitado nas configurações do servidor.
        </div>
      )}

      {isEnabled && (
        <>
          <div className="space-y-2">
            <div
              role="button"
              tabIndex={0}
              aria-label="Selecionar ou arrastar arquivos para anexar"
              className={`group flex cursor-pointer flex-col items-center justify-center gap-2.5 rounded-xl border-2 border-dashed px-6 py-7 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
                isDragging
                  ? 'border-primary bg-primary/5 scale-[1.005]'
                  : 'border-border bg-surface-light/40 hover:border-border-strong hover:bg-surface-light/70'
              }`}
              onClick={() => fileRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileRef.current?.click();
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setIsDragging(false);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                handleFiles(e.dataTransfer.files);
              }}
            >
              <div
                className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors ${
                  isDragging
                    ? 'bg-primary/15 text-primary'
                    : 'bg-surface border border-border text-muted group-hover:text-foreground'
                }`}
              >
                <Icon name="cloud_upload" className="h-5 w-5" />
              </div>

              <div className="space-y-0.5">
                <p className="text-sm font-medium text-foreground">
                  {isDragging ? 'Solte os arquivos para anexar' : 'Arraste e solte arquivos aqui'}
                </p>
                <p className="text-xs text-muted">
                  ou{' '}
                  <span className="font-medium text-primary underline underline-offset-2">
                    clique para selecionar
                  </span>{' '}
                  do computador
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1 text-[11px] text-muted">
                <span className="rounded-md border border-border bg-surface px-2 py-0.5 font-medium text-foreground/80">
                  Máx. {formatBytes(maxBytes)}
                </span>
                {acceptSummary.categories.map((category) => (
                  <span
                    key={category}
                    className="rounded-md border border-border/70 bg-surface px-2 py-0.5"
                  >
                    {category}
                  </span>
                ))}
              </div>
            </div>

            {acceptSummary.totalCount > 0 && (
              <details className="rounded-lg border border-border/70 bg-surface-light/40 px-3 py-2 text-xs text-muted">
                <summary className="cursor-pointer select-none font-medium text-foreground/80 hover:text-foreground">
                  Ver formatos aceitos ({acceptSummary.totalCount})
                </summary>
                <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                  {acceptSummary.groups.map((group) => (
                    <div key={group.category} className="flex items-baseline gap-1.5">
                      <span className="font-medium text-foreground/80 shrink-0">{group.category}:</span>
                      <span className="text-muted">{group.extensions.join(', ')}</span>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            multiple
            accept={accept}
            aria-label="Selecionar arquivos para anexar"
            title="Selecionar arquivos para anexar"
            className="hidden"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
          />

          {queue.length > 0 && (
            <div className="space-y-2">
              {queue.map((entry, idx) => (
                <div key={idx} className="flex items-center gap-3 rounded-lg border border-border bg-surface-light px-3 py-2">
                  <Icon name="draft" className="h-4 w-4 shrink-0 text-muted" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-foreground">{entry.file.name}</p>
                    <p className="text-xs text-muted">{formatBytes(entry.file.size)}</p>
                    {entry.error && <p className="text-xs text-danger">{entry.error}</p>}
                  </div>
                  <span className={`text-xs ${entry.status === 'error' ? 'text-danger' : entry.status === 'done' ? 'text-success' : 'text-muted'}`}>
                    {STATUS_LABEL[entry.status]}
                  </span>
                  {STATUS_ICON[entry.status]}
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Remover ${entry.file.name} da fila`}
                    onClick={() => setQueue((q) => q.filter((_item, index) => index !== idx))}
                  >
                    <Icon name="cancel" className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setQueue([])}>Limpar</Button>
                <Button
                  size="sm"
                  onClick={uploadAll}
                  loading={uploading}
                  disabled={!queue.some((e) => e.status === 'idle')}
                >
                  <Icon name="upload" className="h-4 w-4" /> Enviar todos
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Aba consolidada: os DOIS níveis de anexo, com origem e filtros. */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">
            Arquivos anexados ({filtered.length} de {unified.length})
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filtrar por origem"
              value={originFilter}
              onChange={(e) => setOriginFilter(e.target.value as typeof originFilter)}
              className="rounded-lg border border-border bg-surface-light px-2 py-1 text-xs text-foreground"
            >
              <option value="all">Todas as origens</option>
              <option value="repository">Repositório do chamado</option>
              <option value="comment">Conversa (comentários)</option>
            </select>
            <select
              aria-label="Filtrar por tipo"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
              className="rounded-lg border border-border bg-surface-light px-2 py-1 text-xs text-foreground"
            >
              <option value="all">Todos os tipos</option>
              <option value="image">Imagens</option>
              <option value="document">Documentos</option>
              <option value="other">Outros</option>
            </select>
            <select
              aria-label="Filtrar por período"
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value as typeof periodFilter)}
              className="rounded-lg border border-border bg-surface-light px-2 py-1 text-xs text-foreground"
            >
              <option value="all">Todo o período</option>
              <option value="7">Últimos 7 dias</option>
              <option value="30">Últimos 30 dias</option>
            </select>
            <div className="relative">
              <Input
                aria-label="Buscar anexo por nome ou autor"
                placeholder="Buscar por nome/autor"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-48 pr-7"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Limpar busca de anexos"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-muted hover:bg-surface-hover hover:text-foreground"
                >
                  <Icon name="close" className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {(originFilter !== 'all' || typeFilter !== 'all' || periodFilter !== 'all' || search.trim()) && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setOriginFilter('all');
                  setTypeFilter('all');
                  setPeriodFilter('all');
                  setSearch('');
                }}
              >
                Limpar filtros
              </Button>
            )}
          </div>
        </div>

        {allAttachments.isLoading && <Loading />}
        {allAttachments.isError && !allAttachments.isLoading && (
          <div className="flex flex-col items-center gap-2 py-4 text-center text-sm text-danger">
            <span>Não foi possível carregar os anexos.</span>
            <Button size="sm" variant="ghost" onClick={() => void allAttachments.refetch()}>
              Tentar novamente
            </Button>
          </div>
        )}
        {!allAttachments.isError &&
          filtered.length === 0 &&
          !allAttachments.isLoading && (
            <p className="py-4 text-center text-sm text-muted">
              {unified.length === 0 ? 'Nenhum anexo ainda.' : 'Nenhum anexo para os filtros atuais.'}
            </p>
          )}
        {!allAttachments.isError &&
          filtered.map((item) => (
            <div key={`${item.origin}:${item.id}`} className="flex items-center gap-3 rounded-lg border border-border bg-surface-light px-3 py-2">
              <AttachmentThumb
                ticketId={ticketId}
                commentId={item.origin === 'comment' ? item.commentId ?? null : undefined}
                attachment={item}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-foreground">{item.fileName}</p>
                <p className="text-xs text-muted">
                  {formatBytes(item.sizeBytes)} · {item.contentType || 'desconhecido'} ·{' '}
                  {formatDateTime(item.createdAt)}
                </p>
              </div>
              {/* Origem: distingue repositório (arquivo grande) de conversa. */}
              <Badge color={item.origin === 'repository' ? 'slate' : 'accent'}>
                {item.origin === 'repository' ? 'Repositório' : 'Conversa'}
              </Badge>
              {item.origin === 'comment' && item.author && (
                <span className="text-xs text-muted" title={`Comentário de ${item.author}`}>
                  {item.deletedComment ? 'comentário excluído' : item.author}
                </span>
              )}
              <button
                type="button"
                onClick={() => void openUnified(item)}
                disabled={downloadingId === item.id || downloadingCommentId === item.id}
                className="text-xs font-medium text-primary underline hover:text-primary/80 disabled:opacity-50"
              >
                {downloadingId === item.id || downloadingCommentId === item.id ? 'Baixando...' : 'Baixar'}
              </button>
              {item.uploadedBy && <Badge color="slate">{item.uploadedBy}</Badge>}
            </div>
          ))}
        {!allAttachments.isError && allAttachments.data?.hasMore && (
          <div className="flex justify-center pt-1">
            <Button
              size="sm"
              variant="ghost"
              disabled={allAttachments.isFetching}
              onClick={() => setAttachmentCursor(allAttachments.data?.nextCursor ?? undefined)}
            >
              Carregar mais anexos
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}