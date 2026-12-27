import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ticketsApi } from "@/api";
import type {
  Ticket,
  CreateTicketRequest,
  UpdateTicketRequest,
  UpdateWorkflowStateRequest,
  AddCommentRequest,
  AddTicketWatcherRequest,
  EndTicketRemoteSessionRequest,
  TicketsQuery,
  PresignedUploadRequest,
  CompleteUploadRequest,
  StartTicketRemoteSessionRequest,
  ReopenTicketRequest,
  RateTicketRequest,
  MergeTicketsRequest,
  CreateTicketRelationRequest,
  CursorPageDto,
} from "@/api";

const KEYS = {
  all: ["tickets"] as const,
  lists: () => [...KEYS.all, "list"] as const,
  list: (params: TicketsQuery) => [...KEYS.all, "list", params] as const,
  byClients: () => [...KEYS.all, "byClient"] as const,
  byClient: (clientId: string, workflowStateId?: string) =>
    [...KEYS.all, "byClient", clientId, workflowStateId] as const,
  detail: (id: string) => [...KEYS.all, "detail", id] as const,
  comments: (id: string) => [...KEYS.all, "comments", id] as const,
  watchers: (id: string) => [...KEYS.all, "watchers", id] as const,
  remoteSessions: (id: string) => [...KEYS.all, "remote-sessions", id] as const,
  timeline: (id: string) => [...KEYS.all, "timeline", id] as const,
  attachments: (id: string) => [...KEYS.all, "attachments", id] as const,
  slaDetails: (id: string) => [...KEYS.all, "sla-details", id] as const,
  relations: (id: string) => [...KEYS.all, "relations", id] as const,
};

/**
 * Chave da timeline do chamado. Exportada porque o realtime do chat também
 * precisa invalidá-la: o encerramento de um chat grava um evento na linha do
 * tempo, e o operador deve vê-lo sem recarregar a página.
 */
export const ticketTimelineQueryKey = (ticketId: string) => KEYS.timeline(ticketId);

export function useTickets(params: TicketsQuery = {}, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: KEYS.list(params),
    queryFn: () => ticketsApi.list(params),
    placeholderData: (prev) => prev,
    enabled: options?.enabled ?? true,
  });
}

export function useTicketsByClient(clientId: string, workflowStateId?: string) {
  return useQuery({
    queryKey: KEYS.byClient(clientId, workflowStateId),
    queryFn: () => ticketsApi.listByClient(clientId, workflowStateId),
    enabled: !!clientId,
  });
}

/**
 * Chamados de um site específico. Antes o SiteDetail carregava TODOS os
 * chamados do cliente e filtrava no cliente — além de trafegar dados
 * desnecessários, subestimava o total quando o cliente tinha mais de uma
 * página. Agora o filtro é aplicado no servidor.
 */
export function useTicketsBySite(siteId: string, limit = 100) {
  return useQuery({
    queryKey: [...KEYS.all, "bySite", siteId, limit] as const,
    queryFn: () => ticketsApi.list({ siteId, limit }),
    enabled: !!siteId,
    select: (data) => {
      const page = data as unknown as CursorPageDto<Ticket> | Ticket[];
      return Array.isArray(page) ? page : (page.items ?? []);
    },
  });
}

export function useTicket(id: string) {
  return useQuery({
    queryKey: KEYS.detail(id),
    queryFn: () => ticketsApi.get(id),
    enabled: !!id,
  });
}

export function useTicketComments(
  id: string,
  params?: { cursor?: string; limit?: number },
) {
  return useQuery({
    queryKey: [...KEYS.comments(id), params],
    queryFn: () => ticketsApi.listComments(id, params),
    enabled: !!id,
  });
}

export function useTicketWatchers(id: string) {
  return useQuery({
    queryKey: KEYS.watchers(id),
    queryFn: () => ticketsApi.listWatchers(id),
    enabled: !!id,
  });
}

export function useTicketRemoteSessions(id: string) {
  return useQuery({
    queryKey: KEYS.remoteSessions(id),
    queryFn: () => ticketsApi.listRemoteSessions(id),
    enabled: !!id,
  });
}

export function useTicketTimeline(id: string) {
  return useQuery({
    queryKey: KEYS.timeline(id),
    queryFn: () => ticketsApi.getTimeline(id),
    enabled: !!id,
  });
}

export function useSlaDetails(id: string) {
  return useQuery({
    queryKey: KEYS.slaDetails(id),
    queryFn: () => ticketsApi.getSlaDetails(id),
    enabled: !!id,
    refetchInterval: 300_000,
  });
}

export function useCreateTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateTicketRequest) => ticketsApi.create(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEYS.lists() });
      qc.invalidateQueries({ queryKey: KEYS.byClients() });
      qc.invalidateQueries({ queryKey: ["ticketKpi"] });
      qc.invalidateQueries({ queryKey: ["tickets", "subtasks"] });
      qc.invalidateQueries({ queryKey: ["service-board"] });
    },
  });
}

export function useUpdateTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateTicketRequest }) =>
      ticketsApi.update(id, data),
    onSuccess: (_result, vars) => {
      qc.invalidateQueries({ queryKey: KEYS.detail(vars.id) });
      qc.invalidateQueries({ queryKey: KEYS.timeline(vars.id) });
      qc.invalidateQueries({ queryKey: KEYS.slaDetails(vars.id) });
      qc.invalidateQueries({ queryKey: KEYS.lists() });
      qc.invalidateQueries({ queryKey: KEYS.byClients() });
      qc.invalidateQueries({ queryKey: ["ticketKpi"] });
      qc.invalidateQueries({ queryKey: ["tickets", "subtasks"] });
      qc.invalidateQueries({ queryKey: ["service-board"] });
    },
  });
}

/**
 * Mescla chamados de origem no chamado destino.
 */
export function useMergeTickets() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      targetTicketId,
      data,
    }: {
      targetTicketId: string;
      data: MergeTicketsRequest;
    }) => ticketsApi.merge(targetTicketId, data),
    onSuccess: (_result, vars) => {
      qc.invalidateQueries({ queryKey: KEYS.detail(vars.targetTicketId) });
      qc.invalidateQueries({ queryKey: KEYS.comments(vars.targetTicketId) });
      qc.invalidateQueries({ queryKey: KEYS.attachments(vars.targetTicketId) });
      qc.invalidateQueries({ queryKey: KEYS.timeline(vars.targetTicketId) });
      qc.invalidateQueries({ queryKey: KEYS.relations(vars.targetTicketId) });
      qc.invalidateQueries({ queryKey: KEYS.lists() });
      qc.invalidateQueries({ queryKey: KEYS.byClients() });
      qc.invalidateQueries({ queryKey: ["ticketKpi"] });
      qc.invalidateQueries({ queryKey: ["tickets", "subtasks"] });
    },
  });
}

export function useUpdateTicketWorkflow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      data,
    }: {
      id: string;
      data: UpdateWorkflowStateRequest;
    }) => ticketsApi.updateWorkflowState(id, data),
    onSuccess: (_result, vars) => {
      qc.invalidateQueries({ queryKey: KEYS.detail(vars.id) });
      qc.invalidateQueries({ queryKey: KEYS.timeline(vars.id) });
      qc.invalidateQueries({ queryKey: KEYS.slaDetails(vars.id) });
      qc.invalidateQueries({ queryKey: KEYS.lists() });
      qc.invalidateQueries({ queryKey: KEYS.byClients() });
      qc.invalidateQueries({ queryKey: ["ticketKpi"] });
      qc.invalidateQueries({ queryKey: ["tickets", "subtasks"] });
      qc.invalidateQueries({ queryKey: ["service-board"] });
    },
  });
}

export function useAddComment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: AddCommentRequest }) =>
      ticketsApi.addComment(id, data),
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: KEYS.comments(vars.id) });
      // A timeline registra o evento de comentário — sem isso ela fica stale.
      qc.invalidateQueries({ queryKey: KEYS.timeline(vars.id) });
    },
  });
}

/** Anexos consolidados do chamado (repositório + conversa), paginados. */
export function useAllTicketAttachments(
  ticketId: string,
  params?: { cursor?: string; limit?: number },
) {
  return useQuery({
    queryKey: [...KEYS.attachments(ticketId), "all", params],
    queryFn: () => ticketsApi.listAllAttachments(ticketId, params),
    enabled: !!ticketId,
  });
}

export function useDeleteComment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ ticketId, commentId }: { ticketId: string; commentId: string }) =>
      ticketsApi.deleteComment(ticketId, commentId),
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: KEYS.comments(vars.ticketId) });
      // A exclusão entra na timeline (TicketActivityType.CommentDeleted).
      qc.invalidateQueries({ queryKey: KEYS.timeline(vars.ticketId) });
    },
  });
}

/** Anexo de comentário (nível conversa) — exige o comentário já criado. */
export function usePrepareCommentUpload() {
  return useMutation({
    mutationFn: ({
      ticketId,
      commentId,
      data,
    }: {
      ticketId: string;
      commentId: string;
      data: PresignedUploadRequest;
    }) => ticketsApi.prepareCommentUpload(ticketId, commentId, data),
  });
}

export function useCompleteCommentUpload() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      ticketId,
      commentId,
      data,
    }: {
      ticketId: string;
      commentId: string;
      data: CompleteUploadRequest;
    }) => ticketsApi.completeCommentUpload(ticketId, commentId, data),
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: KEYS.comments(vars.ticketId) });
      qc.invalidateQueries({ queryKey: KEYS.attachments(vars.ticketId) });
    },
  });
}

export function useAddTicketWatcher() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      ticketId,
      data,
    }: {
      ticketId: string;
      data: AddTicketWatcherRequest;
    }) => ticketsApi.addWatcher(ticketId, data),
    onSuccess: (_result, vars) =>
      qc.invalidateQueries({ queryKey: KEYS.watchers(vars.ticketId) }),
  });
}

export function useRemoveTicketWatcher() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ ticketId, userId }: { ticketId: string; userId: string }) =>
      ticketsApi.removeWatcher(ticketId, userId),
    onSuccess: (_result, vars) =>
      qc.invalidateQueries({ queryKey: KEYS.watchers(vars.ticketId) }),
  });
}

export function useStartTicketRemoteSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      ticketId,
      data,
    }: {
      ticketId: string;
      data: StartTicketRemoteSessionRequest;
    }) => ticketsApi.startRemoteSession(ticketId, data),
    onSuccess: (_result, vars) =>
      qc.invalidateQueries({ queryKey: KEYS.remoteSessions(vars.ticketId) }),
  });
}

export function useEndTicketRemoteSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      ticketId,
      sessionId,
      data,
    }: {
      ticketId: string;
      sessionId: string;
      data: EndTicketRemoteSessionRequest;
    }) => ticketsApi.endRemoteSession(ticketId, sessionId, data),
    onSuccess: (_result, vars) =>
      qc.invalidateQueries({ queryKey: KEYS.remoteSessions(vars.ticketId) }),
  });
}

export function useTicketAttachments(ticketId: string) {
  return useQuery({
    queryKey: KEYS.attachments(ticketId),
    queryFn: () => ticketsApi.listAttachments(ticketId),
    enabled: !!ticketId,
    select: (data) => ({
      items: Array.isArray(data?.items) ? data.items : [],
      nextCursor: data?.nextCursor ?? null,
      hasMore: data?.hasMore ?? false,
    }),
  });
}

export function usePrepareTicketUpload() {
  return useMutation({
    mutationFn: ({
      ticketId,
      data,
    }: {
      ticketId: string;
      data: PresignedUploadRequest;
    }) => ticketsApi.prepareUpload(ticketId, data),
  });
}

export function useCompleteTicketUpload() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      ticketId,
      data,
    }: {
      ticketId: string;
      data: CompleteUploadRequest;
    }) => ticketsApi.completeUpload(ticketId, data),
    onSuccess: (_result, vars) =>
      qc.invalidateQueries({ queryKey: KEYS.attachments(vars.ticketId) }),
  });
}

export function useReopenTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: ReopenTicketRequest }) =>
      ticketsApi.reopen(id, data),
    onSuccess: (_result, vars) => {
      qc.invalidateQueries({ queryKey: KEYS.detail(vars.id) });
      qc.invalidateQueries({ queryKey: KEYS.timeline(vars.id) });
      qc.invalidateQueries({ queryKey: KEYS.slaDetails(vars.id) });
      qc.invalidateQueries({ queryKey: KEYS.lists() });
      qc.invalidateQueries({ queryKey: KEYS.byClients() });
      qc.invalidateQueries({ queryKey: ["ticketKpi"] });
      qc.invalidateQueries({ queryKey: ["tickets", "subtasks"] });
    },
  });
}

export function useRateTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: RateTicketRequest }) =>
      ticketsApi.rate(id, data),
    onSuccess: (_result, vars) => {
      qc.invalidateQueries({ queryKey: KEYS.detail(vars.id) });
      qc.invalidateQueries({ queryKey: KEYS.lists() });
      qc.invalidateQueries({ queryKey: KEYS.byClients() });
    },
  });
}

/**
 * Move o chamado para a lixeira (soft delete). Invalida listagem + detalhe
 * para que o chamado saia da tela imediatamente.
 */
export function useDeleteTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => ticketsApi.delete(id),
    onSuccess: (_result, id) => {
      qc.invalidateQueries({ queryKey: KEYS.detail(id) });
      qc.invalidateQueries({ queryKey: KEYS.lists() });
      qc.invalidateQueries({ queryKey: KEYS.byClients() });
      qc.invalidateQueries({ queryKey: ["ticketKpi"] });
      qc.invalidateQueries({ queryKey: ["tickets", "subtasks"] });
    },
  });
}

export function useTicketRelations(id: string) {
  return useQuery({
    queryKey: KEYS.relations(id),
    queryFn: () => ticketsApi.listRelations(id),
    enabled: !!id,
  });
}

export function useCreateTicketRelation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: CreateTicketRelationRequest }) =>
      ticketsApi.createRelation(id, data),
    onSuccess: (_result, vars) => {
      qc.invalidateQueries({ queryKey: KEYS.relations(vars.id) });
      qc.invalidateQueries({ queryKey: ["tickets", "subtasks", vars.id] });
    },
  });
}

export function useDeleteTicketRelation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, relationId }: { id: string; relationId: string }) =>
      ticketsApi.removeRelation(id, relationId),
    onSuccess: (_result, vars) => {
      qc.invalidateQueries({ queryKey: KEYS.relations(vars.id) });
      qc.invalidateQueries({ queryKey: ["tickets", "subtasks", vars.id] });
    },
  });
}

export function useTicketWorklogs(ticketId: string) {
  return useQuery({
    queryKey: ["tickets", "worklogs", ticketId],
    queryFn: () => ticketsApi.listWorklogs(ticketId),
    enabled: !!ticketId,
  });
}

export function useCreateTicketWorklog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      ticketId,
      data,
    }: {
      ticketId: string;
      data: import("@/api/tickets").CreateTicketWorklogRequest;
    }) => ticketsApi.createWorklog(ticketId, data),
    onSuccess: (_result, vars) => {
      qc.invalidateQueries({ queryKey: ["tickets", "worklogs", vars.ticketId] });
      qc.invalidateQueries({ queryKey: KEYS.timeline(vars.ticketId) });
      qc.invalidateQueries({ queryKey: ["service-board"] });
    },
  });
}

export function useUpdateTicketWorklog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      ticketId,
      worklogId,
      data,
    }: {
      ticketId: string;
      worklogId: string;
      data: import("@/api/tickets").UpdateTicketWorklogRequest;
    }) => ticketsApi.updateWorklog(ticketId, worklogId, data),
    onSuccess: (_result, vars) => {
      qc.invalidateQueries({ queryKey: ["tickets", "worklogs", vars.ticketId] });
      qc.invalidateQueries({ queryKey: ["tickets", "worklogs-report"] });
    },
  });
}

export function useDeleteTicketWorklog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ ticketId, worklogId }: { ticketId: string; worklogId: string }) =>
      ticketsApi.deleteWorklog(ticketId, worklogId),
    onSuccess: (_result, vars) => {
      qc.invalidateQueries({ queryKey: ["tickets", "worklogs", vars.ticketId] });
      qc.invalidateQueries({ queryKey: ["tickets", "worklogs-report"] });
    },
  });
}

export function useTicketWorklogsReport(
  params: import("@/api/tickets").TicketWorklogReportQuery,
  enabled = true,
) {
  return useQuery({
    queryKey: ["tickets", "worklogs-report", params],
    queryFn: () => ticketsApi.getWorklogsReport(params),
    enabled,
  });
}

export function useTicketApprovers(params?: {
  ticketId?: string;
  search?: string;
  limit?: number;
  enabled?: boolean;
}) {
  const { enabled = true, ticketId, search, limit } = params ?? {};
  return useQuery({
    queryKey: ["tickets", "approvers", ticketId ?? "", search ?? "", limit ?? 100],
    queryFn: () => ticketsApi.listApprovers({ ticketId, search, limit }),
    enabled,
  });
}

export function useTicketApprovals(ticketId: string) {
  return useQuery({
    queryKey: ["tickets", "approvals", ticketId],
    queryFn: () => ticketsApi.listApprovals(ticketId),
    enabled: !!ticketId,
  });
}

export function useCreateTicketApproval() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      ticketId,
      data,
    }: {
      ticketId: string;
      data: import("@/api/tickets").CreateTicketApprovalRequest;
    }) => ticketsApi.createApproval(ticketId, data),
    onSuccess: (_result, vars) => {
      qc.invalidateQueries({ queryKey: ["tickets", "approvals", vars.ticketId] });
      qc.invalidateQueries({ queryKey: KEYS.detail(vars.ticketId) });
      qc.invalidateQueries({ queryKey: KEYS.timeline(vars.ticketId) });
      qc.invalidateQueries({ queryKey: KEYS.slaDetails(vars.ticketId) });
      qc.invalidateQueries({ queryKey: ["tickets", "approvals-mine"] });
    },
  });
}

export function useDecideTicketApproval() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      ticketId,
      approvalId,
      data,
    }: {
      ticketId: string;
      approvalId: string;
      data: import("@/api/tickets").DecideTicketApprovalRequest;
    }) => ticketsApi.decideApproval(ticketId, approvalId, data),
    onSuccess: (_result, vars) => {
      qc.invalidateQueries({ queryKey: ["tickets", "approvals", vars.ticketId] });
      qc.invalidateQueries({ queryKey: KEYS.detail(vars.ticketId) });
      qc.invalidateQueries({ queryKey: KEYS.timeline(vars.ticketId) });
      qc.invalidateQueries({ queryKey: KEYS.slaDetails(vars.ticketId) });
      qc.invalidateQueries({ queryKey: ["tickets", "approvals-mine"] });
    },
  });
}

export function useCancelTicketApproval() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ ticketId, approvalId }: { ticketId: string; approvalId: string }) =>
      ticketsApi.cancelApproval(ticketId, approvalId),
    onSuccess: (_result, vars) => {
      qc.invalidateQueries({ queryKey: ["tickets", "approvals", vars.ticketId] });
      qc.invalidateQueries({ queryKey: KEYS.detail(vars.ticketId) });
      qc.invalidateQueries({ queryKey: KEYS.timeline(vars.ticketId) });
      qc.invalidateQueries({ queryKey: KEYS.slaDetails(vars.ticketId) });
      qc.invalidateQueries({ queryKey: ["tickets", "approvals-mine"] });
    },
  });
}

export function useMyPendingApprovals() {
  return useQuery({
    queryKey: ["tickets", "approvals-mine"],
    queryFn: () => ticketsApi.listMyPendingApprovals(),
  });
}

export function useTicketSubtasks(ticketId: string) {
  return useQuery({
    queryKey: ["tickets", "subtasks", ticketId],
    queryFn: () => ticketsApi.listSubtasks(ticketId),
    enabled: !!ticketId,
  });
}

export function useCreateTicketSubtask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      ticketId,
      data,
    }: {
      ticketId: string;
      data: import("@/api/tickets").CreateTicketSubtaskRequest;
    }) => ticketsApi.createSubtask(ticketId, data),
    onSuccess: (_result, vars) => {
      qc.invalidateQueries({ queryKey: ["tickets", "subtasks", vars.ticketId] });
      qc.invalidateQueries({ queryKey: KEYS.relations(vars.ticketId) });
      qc.invalidateQueries({ queryKey: KEYS.lists() });
    },
  });
}

