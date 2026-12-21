import {
  PortalApiError,
  parsePortalErrorBody,
  portalApi,
  portalApiFetchResponse,
} from "./portalClient";
import type {
  CursorPageDto,
  TicketAttachment,
  TicketComment,
  TicketPriority,
  WorkflowState,
} from "@/api/types";
import type { TicketSchemaField } from "@/api/custom-fields";
import type { NatsCredentialsResponse } from "@/api/nats";
import type { TicketChatMessage, TicketChatSession } from "@/api/ticket-chat";
import type { TicketApprovalStatus } from "@/api/tickets";

const BASE = "/api/v1/portal";

export interface PortalTicket {
  id: string;
  clientId: string;
  siteId: string | null;
  agentId: string | null;
  departmentId: string | null;
  workflowStateId: string | null;
  workflowStateName?: string | null;
  workflowStateColor?: string | null;
  title: string;
  description: string;
  priority: TicketPriority;
  category: string | null;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  rating?: number | null;
  ratingFeedback?: string | null;
  ratedAt?: string | null;
  templateId?: string | null;
  templateName?: string | null;
  submissionSnapshotMarkdown?: string | null;
  requesterClientUserId?: string | null;
  requesterAuthMethod?: string | null;
}

export interface PortalTicketSiteOption {
  id: string;
  name: string;
}

export interface PortalTicketDepartmentOption {
  id: string;
  name: string;
  description?: string | null;
}

export interface PortalTicketOptionsResponse {
  sites: PortalTicketSiteOption[];
  departments: PortalTicketDepartmentOption[];
}

export interface PortalTicketTemplate {
  id: string;
  name: string;
  title?: string | null;
  description?: string | null;
  priority?: TicketPriority | null;
  category?: string | null;
  departmentId?: string | null;
  questionsJson?: string | null;
  customFieldDefaultsJson?: string | null;
}

export interface PortalCreateTicketRequest {
  title: string;
  description: string;
  priority: TicketPriority;
  category?: string | null;
  siteId?: string | null;
  departmentId?: string | null;
  templateId?: string | null;
  customFieldValues?: Record<string, unknown>;
  templateAnswers?: Record<string, unknown>;
}

export interface PortalApprovalItem {
  id: string;
  ticketId: string;
  ticketTitle?: string | null;
  title: string;
  reason?: string | null;
  status: TicketApprovalStatus;
  requestedByName?: string | null;
  approverClientUserId?: string | null;
  decisionComment?: string | null;
  pauseSla: boolean;
  blockCloseUntilApproved: boolean;
  createdAt: string;
  decidedAt?: string | null;
}

export interface PortalPresignedUploadResponse {
  attachmentId: string;
  objectKey: string;
  uploadUrl: string;
  httpMethod?: string;
}

export const portalTicketsApi = {
  listTickets: (params: {
    cursor?: string;
    limit?: number;
    isClosed?: boolean;
    text?: string;
  } = {}) =>
    portalApi.get<CursorPageDto<PortalTicket>>(
      `${BASE}/tickets`,
      params as Record<string, unknown>,
    ),

  getTicket: (id: string) =>
    portalApi.get<PortalTicket>(`${BASE}/tickets/${encodeURIComponent(id)}`),

  createTicket: (data: PortalCreateTicketRequest) =>
    portalApi.post<PortalTicket>(`${BASE}/tickets`, data),

  getTicketOptions: () =>
    portalApi.get<PortalTicketOptionsResponse>(`${BASE}/tickets/options`),

  listTemplates: (params: { departmentId?: string } = {}) =>
    portalApi.get<PortalTicketTemplate[]>(
      `${BASE}/ticket-templates`,
      params as Record<string, unknown>,
    ),

  getDepartmentFormSchema: (departmentId: string) =>
    portalApi.get<TicketSchemaField[]>(
      `${BASE}/tickets/departments/${encodeURIComponent(departmentId)}/form-schema`,
    ),

  getWorkflowStates: () =>
    portalApi.get<WorkflowState[]>(`${BASE}/tickets/workflow-states`),

  listComments: (id: string, params: { cursor?: string; limit?: number } = {}) =>
    portalApi.get<CursorPageDto<TicketComment>>(
      `${BASE}/tickets/${encodeURIComponent(id)}/comments`,
      params as Record<string, unknown>,
    ),

  addComment: (id: string, content: string) =>
    portalApi.post<TicketComment & { commentId?: string }>(
      `${BASE}/tickets/${encodeURIComponent(id)}/comments`,
      { content },
    ),

  reopenTicket: (id: string, reason?: string | null) =>
    portalApi.post<PortalTicket>(
      `${BASE}/tickets/${encodeURIComponent(id)}/reopen`,
      { reason: reason ?? null },
    ),

  rateTicket: (id: string, rating: number, feedback?: string | null) =>
    portalApi.post<PortalTicket>(
      `${BASE}/tickets/${encodeURIComponent(id)}/rate`,
      { rating, feedback: feedback ?? null },
    ),

  listAttachments: (id: string) =>
    portalApi.get<CursorPageDto<TicketAttachment> | TicketAttachment[]>(
      `${BASE}/tickets/${encodeURIComponent(id)}/attachments`,
    ),

  prepareAttachmentUpload: (
    id: string,
    data: { fileName: string; contentType: string; sizeBytes: number },
  ) =>
    portalApi.post<PortalPresignedUploadResponse>(
      `${BASE}/tickets/${encodeURIComponent(id)}/attachments/presigned-upload`,
      data,
    ),

  completeAttachmentUpload: (
    id: string,
    data: {
      attachmentId: string;
      objectKey: string;
      fileName: string;
      contentType: string;
      sizeBytes: number;
    },
  ) =>
    portalApi.post<TicketAttachment>(
      `${BASE}/tickets/${encodeURIComponent(id)}/attachments/complete-upload`,
      data,
    ),

  downloadAttachment: async (
    ticketId: string,
    attachmentId: string,
  ): Promise<{ blob: Blob; fileName: string }> => {
    const response = await portalApiFetchResponse(
      `${BASE}/tickets/${encodeURIComponent(ticketId)}/attachments/${encodeURIComponent(attachmentId)}/download`,
      { method: "GET", timeoutMs: 0 },
    );
    if (!response.ok) {
      const parsed = await parsePortalErrorBody(response);
      throw new PortalApiError(response.status, parsed.message, { code: parsed.code });
    }
    const blob = await response.blob();
    const disposition = response.headers.get("content-disposition") ?? "";
    const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
    const quotedMatch = disposition.match(/filename="([^"]+)"/i);
    const fileName = utf8Match?.[1]
      ? decodeURIComponent(utf8Match[1])
      : quotedMatch?.[1] ?? "anexo";
    return { blob, fileName };
  },

  listApprovals: () => portalApi.get<PortalApprovalItem[]>(`${BASE}/approvals`),

  decideApproval: (
    approvalId: string,
    data: { approved: boolean; comment?: string | null },
  ) =>
    portalApi.post<PortalApprovalItem>(
      `${BASE}/approvals/${encodeURIComponent(approvalId)}/decide`,
      data,
    ),

  listChatSessions: () =>
    portalApi.get<TicketChatSession[]>(`${BASE}/support-chat/sessions`),

  getOrCreateTicketChatSession: (ticketId: string) =>
    portalApi.post<TicketChatSession>(
      `${BASE}/support-chat/tickets/${encodeURIComponent(ticketId)}/session`,
      {},
    ),

  listChatMessages: (sessionId: string, afterSequence = 0, limit = 100) =>
    portalApi.get<TicketChatMessage[]>(
      `${BASE}/support-chat/sessions/${encodeURIComponent(sessionId)}/messages`,
      { afterSequence, limit },
    ),

  sendChatMessage: (
    sessionId: string,
    data: { body: string; clientMessageId?: string },
  ) =>
    portalApi.post<TicketChatMessage>(
      `${BASE}/support-chat/sessions/${encodeURIComponent(sessionId)}/messages`,
      data,
    ),

  issueNatsCredentials: () =>
    portalApi.post<NatsCredentialsResponse>(`${BASE}/nats-credentials`, {}),
};
