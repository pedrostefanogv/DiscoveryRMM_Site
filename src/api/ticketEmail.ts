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
  const data = await api.get<ServerTicketEmailConfigResponse>(`${BASE}/settings/server`);
  return { ...data, ticketEmail: normalizeTicketEmailDto(data.ticketEmail) };
}

export async function updateServerTicketEmailConfig(
  payload: UpdateTicketEmailConfigPayload,
): Promise<ServerTicketEmailConfigResponse> {
  const data = await api.put<ServerTicketEmailConfigResponse>(`${BASE}/settings/server`, payload);
  return { ...data, ticketEmail: normalizeTicketEmailDto(data.ticketEmail) };
}

export async function getClientTicketEmailConfig(clientId: string): Promise<ScopedTicketEmailConfigResponse> {
  const data = await api.get<ScopedTicketEmailConfigResponse>(`${BASE}/settings/client/${clientId}`);
  return { ...data, effective: { ...data.effective, ticketEmail: normalizeTicketEmailDto(data.effective.ticketEmail) } };
}

export async function updateClientTicketEmailConfig(
  clientId: string,
  payload: UpdateTicketEmailConfigPayload,
): Promise<ScopedTicketEmailConfigResponse> {
  const data = await api.put<ScopedTicketEmailConfigResponse>(`${BASE}/settings/client/${clientId}`, payload);
  return { ...data, effective: { ...data.effective, ticketEmail: normalizeTicketEmailDto(data.effective.ticketEmail) } };
}

export async function getSiteTicketEmailConfig(siteId: string): Promise<ScopedTicketEmailConfigResponse> {
  const data = await api.get<ScopedTicketEmailConfigResponse>(`${BASE}/settings/site/${siteId}`);
  return { ...data, effective: { ...data.effective, ticketEmail: normalizeTicketEmailDto(data.effective.ticketEmail) } };
}

export async function updateSiteTicketEmailConfig(
  siteId: string,
  payload: UpdateTicketEmailConfigPayload,
): Promise<ScopedTicketEmailConfigResponse> {
  const data = await api.put<ScopedTicketEmailConfigResponse>(`${BASE}/settings/site/${siteId}`, payload);
  return { ...data, effective: { ...data.effective, ticketEmail: normalizeTicketEmailDto(data.effective.ticketEmail) } };
}

function parseEnum<T extends number>(value: unknown, map: Record<string, T>, fallback: T): T {
  if (typeof value === "number" && Number.isFinite(value)) return value as T;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed in map) return map[trimmed];
    const asNum = Number(trimmed);
    if (!Number.isNaN(asNum)) return asNum as T;
  }
  return fallback;
}

export function normalizeTicketEmailDto(raw: TicketEmailSettingsDto): TicketEmailSettingsDto {
  return {
    ...raw,
    triggerScope: parseEnum<TicketEmailTriggerScope>(
      raw.triggerScope,
      { Never: 0, OnlyWithoutAgent: 1, SmartAgentFallback: 2, Always: 3 },
      2,
    ),
    contentMode: parseEnum<TicketEmailContentMode>(
      raw.contentMode,
      { NotificationWithLinkOnly: 0, FullUpdateContent: 1, AiSummary: 2 },
      0,
    ),
    aiSummaryFallbackMode: parseEnum<TicketEmailAiSummaryFallback>(
      raw.aiSummaryFallbackMode,
      { NotificationWithLinkOnly: 0, FullUpdateContent: 1 },
      0,
    ),
    deliveryMode: parseEnum<TicketEmailDeliveryMode>(
      raw.deliveryMode,
      { Immediate: 0, CoalescedDigest: 1 },
      1,
    ),
    linkMode: parseEnum<TicketEmailLinkMode>(
      raw.linkMode,
      { Disabled: 0, PortalSso: 1, MagicLink: 2 },
      0,
    ),
    inboundSenderPolicy: parseEnum<TicketEmailInboundSenderPolicy>(
      raw.inboundSenderPolicy,
      { RequesterAndWatchersOnly: 0, SameClientRegisteredUsers: 1 },
      0,
    ),
    aiImportMode: parseEnum<TicketEmailAiImportMode>(
      raw.aiImportMode,
      { Disabled: 0, EnrichOnly: 1, CleanAndEnrich: 2 },
      0,
    ),
  };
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
