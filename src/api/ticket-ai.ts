import { api } from "./client";
import type {
  TicketAiSuggestedReplyResponse,
  TicketAiTriageResponse,
  TicketExecutiveSummaryDto,
} from "./types";

export const ticketAiApi = {
  triage: (ticketId: string) =>
    api.post<TicketAiTriageResponse>(`/api/v1/tickets/${ticketId}/ai/triage`, {}),

  getSummary: (ticketId: string) =>
    api.get<TicketExecutiveSummaryDto>(`/api/v1/tickets/${ticketId}/ai/summary`),

  summarize: (ticketId: string, force = false) =>
    api.post<TicketExecutiveSummaryDto>(
      `/api/v1/tickets/${ticketId}/ai/summarize${force ? "?force=true" : ""}`,
      {},
    ),

  suggestReply: (ticketId: string) =>
    api.post<TicketAiSuggestedReplyResponse>(
      `/api/v1/tickets/${ticketId}/ai/suggest-reply`,
      {},
    ),

  draftKbArticle: (ticketId: string, persist = false) =>
    api.post<{ content?: string; tokensUsed?: number; model?: string }>(
      `/api/v1/tickets/${ticketId}/ai/draft-kb-article${persist ? "?persist=true" : ""}`,
      {},
    ),
};