import { api, type ApiRequestInit } from "./client";

/**
 * Cliente HTTP do subsistema de e-mail (SMTP) do Discovery RMM.
 *
 * Contrato CONGELADO (PLANO_EMAIL_SMTP_CONTRATO.md):
 *  - base: api/v1/configurations
 *  - nenhum endpoint devolve senha/token (segredos são write-only)
 *  - `draft` permite testar antes de salvar e NUNCA é persistido
 */
const BASE = "/api/v1/configurations";

/** Segurança do transporte SMTP. Espelha Discovery.Core.ValueObjects.EmailTransportSecurity. */
export type EmailTransportSecurity =
  | "Auto"
  | "StartTls"
  | "StartTlsWhenAvailable"
  | "SslOnConnect"
  | "None";

export const EMAIL_TRANSPORT_SECURITY_OPTIONS: ReadonlyArray<{
  value: EmailTransportSecurity;
  label: string;
}> = [
  { value: "Auto", label: "Automático (pela porta)" },
  { value: "StartTls", label: "STARTTLS obrigatório" },
  { value: "StartTlsWhenAvailable", label: "STARTTLS se disponível" },
  { value: "SslOnConnect", label: "SSL/TLS direto" },
  { value: "None", label: "Sem TLS" },
];

/** Texto humano de cada modo (mesmo espírito de EmailSettingsCatalog.DescribeTransport). */
export function describeEmailTransport(security: EmailTransportSecurity): string {
  switch (security) {
    case "StartTls":
      return "Exige STARTTLS; aborta se o servidor não oferecer.";
    case "StartTlsWhenAvailable":
      return "Usa STARTTLS se oferecido; aceita texto claro se não — exige permitir transporte inseguro.";
    case "SslOnConnect":
      return "Criptografa desde a conexão (porta 465).";
    case "None":
      return "Sem TLS: a senha e o conteúdo trafegam em texto claro.";
    case "Auto":
    default:
      return "O servidor decide pela porta (587 → STARTTLS, 465 → SSL direto).";
  }
}

/**
 * Rascunho de configuração de e-mail enviado às APIs de teste/autoconfig.
 * Espelha EmailSettings; `password`/apiToken são segredos write-only: quando o
 * campo não foi alterado, envie string vazia (nunca o valor lido do servidor).
 */
export interface EmailSettingsDraft {
  enabled?: boolean;
  host?: string;
  port?: number;
  security?: EmailTransportSecurity;
  allowInsecureTransport?: boolean;
  username?: string;
  password?: string;
  apiToken?: string;
  fromAddress?: string;
  fromName?: string;
  replyTo?: string;
  timeoutSeconds?: number;
  provider?: string | null;
  detectionSource?: string | null;
  detectedAtUtc?: string | null;
}

/** Um passo do passo a passo devolvido pela descoberta automática. */
export interface EmailAutoconfigStep {
  name: string;
  success: boolean;
  detail: string;
  elapsedMs: number;
}

/** Resultado da descoberta automática (DNS MX/SRV, autoconfig, Autodiscover, heurística). */
export interface EmailAutoconfigResult {
  found: boolean;
  suggested: EmailSettingsDraft | null;
  steps: EmailAutoconfigStep[];
  provider: string | null;
  error: string | null;
}

/** Resultado do teste de conexão SMTP. */
export interface EmailConnectionTestResult {
  ok: boolean;
  transport: string | null;
  server: string | null;
  auth: boolean | null;
  error: string | null;
  warnings?: string[];
}

/** Resultado de um envio (real ou de teste). */
export interface EmailSendResult {
  sent: boolean;
  transport: string | null;
  messageId: string | null;
  error: string | null;
  retryable: boolean;
  fallbackReason?: string | null;
}

export interface EmailHistoryItem {
  id: string;
  toAddress: string;
  fromAddress: string | null;
  subject: string;
  status: "pending" | "processing" | "sent" | "failed" | "dead_letter" | "filedrop" | string;
  transport: string | null;
  messageId: string | null;
  attemptCount: number;
  maxAttempts: number;
  nextAttemptAtUtc: string;
  lastAttemptAtUtc: string | null;
  sentAtUtc: string | null;
  lastError: string | null;
  fallbackReason: string | null;
  source: string | null;
  createdAtUtc: string;
}

export interface EmailHistorySummary {
  pending: number;
  sent: number;
  failed: number;
  deadLetter: number;
  filedrop: number;
}

export interface EmailHistoryResponse {
  items: EmailHistoryItem[];
  summary: EmailHistorySummary;
}

export interface EmailTemplatePreviewResult {
  templateKey: string;
  subject: string;
  html: string;
  text: string;
}

/** Verificação de autenticação do domínio do remetente. */
export interface EmailDomainVerification {
  spf: string | null;
  dkim: string | null;
  dmarc: string | null;
  warnings: string[];
}

/** Um e-mail gravado na caixa de saída em arquivo (.eml) quando o envio real está desligado. */
export interface EmailOutboxItem {
  id: string;
  subject: string;
  to: string;
  fromAddress: string | null;
  createdAt: string;
  sizeBytes: number | null;
  body: string | null;
  htmlBody?: string | null;
  textBody?: string | null;
  transport?: string | null;
  hasAttachments?: boolean;
  attachmentNames?: string[];
  isTestMode: boolean;
}

interface RawServerOutboxItem {
  id: string;
  to?: string;
  from?: string | null;
  fromAddress?: string | null;
  subject?: string;
  date?: string;
  createdAt?: string;
  transport?: string | null;
  sizeBytes?: number | null;
  hasAttachments?: boolean;
  htmlBody?: string | null;
  textBody?: string | null;
  body?: string | null;
  attachmentNames?: string[];
  isTestMode?: boolean;
}

interface RawServerOutboxResponse {
  total?: number;
  items?: RawServerOutboxItem[];
}

function normalizeOutboxItem(item: RawServerOutboxItem): EmailOutboxItem {
  const subject = item.subject ?? "";
  const body = item.body ?? item.textBody ?? item.htmlBody ?? null;
  return {
    id: item.id,
    subject,
    to: item.to ?? "",
    fromAddress: item.fromAddress ?? item.from ?? null,
    createdAt: item.createdAt ?? item.date ?? "",
    sizeBytes: item.sizeBytes ?? null,
    body,
    htmlBody: item.htmlBody ?? null,
    textBody: item.textBody ?? null,
    transport: item.transport ?? null,
    hasAttachments: item.hasAttachments ?? false,
    attachmentNames: item.attachmentNames ?? [],
    isTestMode:
      typeof item.isTestMode === "boolean"
        ? item.isTestMode
        : subject.startsWith("[TESTE]"),
  };
}

/** Corpo opcional dos endpoints de teste: o rascunho só vai quando informado. */
function draftBody<T extends Record<string, unknown>>(
  extra: T,
  draft?: EmailSettingsDraft | null,
): Record<string, unknown> {
  return draft ? { ...extra, draft } : { ...extra };
}

export const emailApi = {
  /** Descobre host/porta/segurança a partir do e-mail do operador (escopo servidor). */
  autoconfigServer: (email: string) =>
    api.post<EmailAutoconfigResult>(`${BASE}/server/email/autoconfig`, { email }),

  /** Igual ao anterior, no escopo de um cliente (mesma descoberta, sem persistir). */
  autoconfigClient: (clientId: string, email: string) =>
    api.post<EmailAutoconfigResult>(
      `${BASE}/clients/${encodeURIComponent(clientId)}/email/autoconfig`,
      { email },
    ),

  /** Igual ao anterior, no escopo de um site. */
  autoconfigSite: (siteId: string, email: string) =>
    api.post<EmailAutoconfigResult>(
      `${BASE}/sites/${encodeURIComponent(siteId)}/email/autoconfig`,
      { email },
    ),

  /** Testa a conexão SMTP; sem rascunho usa a configuração já salva. */
  testServerConnection: (draft?: EmailSettingsDraft | null, init?: ApiRequestInit) =>
    api.post<EmailConnectionTestResult>(
      `${BASE}/server/email/test-connection`,
      draft ?? {},
      init,
    ),

  /** Envia um e-mail de teste para `to` (respeita o modo de teste do servidor). */
  sendTestEmail: (to: string, draft?: EmailSettingsDraft | null, init?: ApiRequestInit) =>
    api.post<EmailSendResult>(`${BASE}/server/email/test-send`, draftBody({ to }, draft), init),

  /** Verifica SPF/DKIM/DMARC do domínio do remetente informado. */
  verifyDomain: (fromAddress: string, init?: ApiRequestInit) =>
    api.post<EmailDomainVerification>(
      `${BASE}/server/email/verify-domain`,
      { fromAddress },
      init,
    ),

  /** Caixa de saída em arquivo: metadados + corpo dos e-mails gravados. */
  getServerOutbox: async (take = 50, init?: ApiRequestInit): Promise<EmailOutboxItem[]> => {
    const resp = await api.get<RawServerOutboxResponse | RawServerOutboxItem[]>(
      `${BASE}/server/email/outbox`,
      { take },
      init,
    );
    const rawItems = Array.isArray(resp) ? resp : Array.isArray(resp?.items) ? resp.items : [];
    return rawItems.map(normalizeOutboxItem);
  },

  clearServerOutbox: (init?: ApiRequestInit) =>
    api.del<{ deleted: number }>(`${BASE}/server/email/outbox`, init),

  resendOutboxItem: (id: string, init?: ApiRequestInit) =>
    api.post<EmailSendResult>(
      `${BASE}/server/email/outbox/${encodeURIComponent(id)}/resend`,
      {},
      init,
    ),

  getServerEmailHistory: (take = 50, status?: string, init?: ApiRequestInit) =>
    api.get<EmailHistoryResponse>(
      `${BASE}/server/email/history`,
      status ? { take, status } : { take },
      init,
    ),

  retryEmailHistoryItem: (id: string, init?: ApiRequestInit) =>
    api.post<EmailHistoryItem>(
      `${BASE}/server/email/history/${encodeURIComponent(id)}/retry`,
      {},
      init,
    ),

  previewEmailTemplate: (templateKey: string, init?: ApiRequestInit) =>
    api.post<EmailTemplatePreviewResult>(
      `${BASE}/server/email/preview-template`,
      { templateKey },
      init,
    ),
};

/** Aliases soltos, no estilo das demais telas de configuração. */
export const autoconfigServer = emailApi.autoconfigServer;
export const autoconfigClient = emailApi.autoconfigClient;
export const autoconfigSite = emailApi.autoconfigSite;
export const testServerConnection = emailApi.testServerConnection;
export const sendTestEmail = emailApi.sendTestEmail;
export const verifyDomain = emailApi.verifyDomain;
export const getServerOutbox = emailApi.getServerOutbox;
