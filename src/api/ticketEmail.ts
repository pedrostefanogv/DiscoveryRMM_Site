import { api } from "@/api/client";

const BASE = "/api/v1/ticket-email";

export type TicketEmailTriggerScope = 0 | 1 | 2 | 3; // 0=Never, 1=OnlyWithoutAgent, 2=SmartAgentFallback, 3=Always
export type TicketEmailContentMode = 0 | 1 | 2; // 0=NotificationWithLinkOnly, 1=FullUpdateContent, 2=AiSummary
export type TicketEmailAiSummaryFallback = 0 | 1; // 0=NotificationWithLinkOnly, 1=FullUpdateContent
export type TicketEmailDeliveryMode = 0 | 1; // 0=Immediate, 1=CoalescedDigest
export type TicketEmailLinkMode = 0 | 1 | 2; // 0=Disabled, 1=PortalSso, 2=MagicLink
export type TicketEmailInboundSenderPolicy = 0 | 1; // 0=RequesterAndWatchersOnly, 1=SameClientRegisteredUsers
export type TicketEmailAiImportMode = 0 | 1 | 2; // 0=Disabled, 1=EnrichOnly, 2=CleanAndEnrich

export interface TicketEmailSettingsDto {
  notifyRequesterEnabled: boolean;
  triggerScope: TicketEmailTriggerScope;
  smartFallbackQuietMinutes: number;
  contentMode: TicketEmailContentMode;
  aiOutboundSummaryPrompt?: string | null;
  aiSummaryIncludePrivateLink: boolean;
  aiSummaryFallbackMode: TicketEmailAiSummaryFallback;
  deliveryMode: TicketEmailDeliveryMode;
  digestQuietWindowMinutes: number;
  digestMaxDelayMinutes: number;
  bypassDigestOnCreated: boolean;
  bypassDigestOnClosed: boolean;
  suppressDigestIfRequesterInteracted: boolean;
  notifyOnCreated: boolean;
  notifyOnPublicComment: boolean;
  notifyOnStateChanged: boolean;
  notifyOnClosed: boolean;
  linkMode: TicketEmailLinkMode;
  magicLinkRequireOtp: boolean;
  magicLinkTtlDays: number;
  magicLinkAllowComment: boolean;
  magicLinkAllowAttachments: boolean;
  magicLinkAllowReopen: boolean;
  publicBaseUrl?: string | null;
  inboundReplyEnabled: boolean;
  inboundSenderPolicy: TicketEmailInboundSenderPolicy;
  inboundAllowAttachments: boolean;
  inboundMaxAttachmentsPerEmail: number;
  inboundIgnoreInlineSignatureImages: boolean;
  inboundReopenOnReplyIfClosed: boolean;
  aiImportMode: TicketEmailAiImportMode;
  aiAddInternalSummaryNote: boolean;
  aiBlockOnPromptInjection: boolean;
}

export interface EmailInboundSettingsDto {
  enabled: boolean;
  usePrimaryEmailCredentials: boolean;
  host?: string | null;
  port: number;
  useSsl: boolean;
  mailboxFolder: string;
  processedFolder?: string | null;
  pollIntervalSeconds: number;
  timeoutSeconds: number;
  replyToAddress?: string | null;
  useSubAddressing: boolean;
}

export interface PrimaryEmailSummaryDto {
  enabled: boolean;
  smtpHost?: string | null;
  derivedImapHost?: string | null;
  fromAddress?: string | null;
  replyTo?: string | null;
  usernameConfigured: boolean;
  passwordConfigured: boolean;
}

export interface ServerTicketEmailConfigResponse {
  ticketEmail: TicketEmailSettingsDto;
  inbound: EmailInboundSettingsDto;
  defaultSummaryPrompt: string;
  inboundUsernameConfigured: boolean;
  inboundPasswordConfigured: boolean;
  detectedPublicBaseUrl?: string | null;
  detectedPublicBaseUrlSource?: string | null;
  primaryEmailSummary?: PrimaryEmailSummaryDto | null;
}

export interface ScopedTicketEmailConfigResponse {
  clientId?: string;
  siteId?: string;
  effective: {
    ticketEmail: TicketEmailSettingsDto;
    inbound: EmailInboundSettingsDto;
  };
  overrideTicketEmail?: Partial<TicketEmailSettingsDto> | null;
  overrideInbound?: Partial<EmailInboundSettingsDto> | null;
  defaultSummaryPrompt?: string;
  inboundUsernameConfigured: boolean;
  inboundPasswordConfigured: boolean;
  detectedPublicBaseUrl?: string | null;
  detectedPublicBaseUrlSource?: string | null;
  primaryEmailSummary?: PrimaryEmailSummaryDto | null;
}

export interface EmailInboundLogItem {
  id: string;
  ticketId?: string | null;
  messageId: string;
  fromAddress: string;
  subject?: string | null;
  status: string;
  attachmentsReceived: number;
  attachmentsImported: number;
  aiAnalyzed: boolean;
  promptInjectionFlagged: boolean;
  reason?: string | null;
  receivedAtUtc: string;
  processedAtUtc: string;
}

export interface TicketAccessLinkItem {
  id: string;
  recipientEmail: string;
  requireOtp: boolean;
  allowComment: boolean;
  allowAttachments: boolean;
  allowReopen: boolean;
  expiresAtUtc: string;
  revokedAtUtc?: string | null;
  lastAccessedAtUtc?: string | null;
  accessCount: number;
  createdAtUtc: string;
}

export interface UpdateTicketEmailConfigPayload {
  ticketEmail: Partial<TicketEmailSettingsDto>;
  inbound: Partial<EmailInboundSettingsDto>;
  inboundUsername?: string;
  inboundPassword?: string;
  clearInboundPassword?: boolean;
}

export async function getServerTicketEmailConfig(): Promise<ServerTicketEmailConfigResponse> {
  return api.get<ServerTicketEmailConfigResponse>(`${BASE}/settings/server`);
}

export async function updateServerTicketEmailConfig(
  payload: UpdateTicketEmailConfigPayload,
): Promise<ServerTicketEmailConfigResponse> {
  return api.put<ServerTicketEmailConfigResponse>(`${BASE}/settings/server`, payload);
}

export async function getClientTicketEmailConfig(clientId: string): Promise<ScopedTicketEmailConfigResponse> {
  return api.get<ScopedTicketEmailConfigResponse>(`${BASE}/settings/client/${clientId}`);
}

export async function updateClientTicketEmailConfig(
  clientId: string,
  payload: UpdateTicketEmailConfigPayload,
): Promise<ScopedTicketEmailConfigResponse> {
  return api.put<ScopedTicketEmailConfigResponse>(`${BASE}/settings/client/${clientId}`, payload);
}

export async function getSiteTicketEmailConfig(siteId: string): Promise<ScopedTicketEmailConfigResponse> {
  return api.get<ScopedTicketEmailConfigResponse>(`${BASE}/settings/site/${siteId}`);
}

export async function updateSiteTicketEmailConfig(
  siteId: string,
  payload: UpdateTicketEmailConfigPayload,
): Promise<ScopedTicketEmailConfigResponse> {
  return api.put<ScopedTicketEmailConfigResponse>(`${BASE}/settings/site/${siteId}`, payload);
}

export async function testImapConnection(payload: {
  host?: string;
  port: number;
  useSsl: boolean;
  mailboxFolder: string;
  username?: string;
  password?: string;
  clientId?: string;
  siteId?: string;
}): Promise<{ ok: boolean; message?: string; error?: string }> {
  return api.post<{ ok: boolean; message?: string; error?: string }>(
    `${BASE}/inbound/test`,
    payload,
  );
}

export async function previewOutboundAiSummary(payload: {
  customPrompt?: string | null;
  siteId?: string;
}): Promise<{ ok: boolean; summary?: string; actionRequired?: boolean; error?: string }> {
  return api.post<{ ok: boolean; summary?: string; actionRequired?: boolean; error?: string }>(
    `${BASE}/outbound/preview-summary`,
    payload,
  );
}

export async function listInboundEmailLogs(take = 30, ticketId?: string): Promise<EmailInboundLogItem[]> {
  const data = await api.get<{ items: EmailInboundLogItem[] }>(`${BASE}/inbound/logs`, {
    take,
    ticketId,
  });
  return data.items ?? [];
}

export async function createTicketAccessLink(
  ticketId: string,
  recipientEmail?: string,
): Promise<{ id: string; url: string; recipientEmail: string; requireOtp: boolean; expiresAtUtc: string }> {
  return api.post(`${BASE}/tickets/${ticketId}/links`, { recipientEmail });
}

export async function listTicketAccessLinks(ticketId: string): Promise<TicketAccessLinkItem[]> {
  const data = await api.get<{ items: TicketAccessLinkItem[] }>(`${BASE}/tickets/${ticketId}/links`);
  return data.items ?? [];
}

export async function revokeTicketAccessLink(ticketId: string, linkId: string): Promise<void> {
  await api.del(`${BASE}/tickets/${ticketId}/links/${linkId}`);
}
