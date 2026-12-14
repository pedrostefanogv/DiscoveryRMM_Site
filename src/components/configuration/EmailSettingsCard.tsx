import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { Badge, Button, Card, CardHeader, Icon, Input, Select } from "@/components/ui";
import {
  EMAIL_TRANSPORT_SECURITY_OPTIONS,
  describeEmailTransport,
  emailApi,
  type EmailAutoconfigResult,
  type EmailAutoconfigStep,
  type EmailConnectionTestResult,
  type EmailDomainVerification,
  type EmailHistoryItem,
  type EmailHistoryResponse,
  type EmailOutboxItem,
  type EmailSendResult,
  type EmailSettingsDraft,
  type EmailTemplatePreviewResult,
  type EmailTransportSecurity,
} from "@/api/email";
import { InheritableFieldToggle } from "./InheritableFieldToggle";

/** Valores escalares de e-mail, com null = herda (Cliente/Site). */
export interface EmailScalarValues {
  enabled: boolean | null;
  testModeEnabled: boolean | null;
  testRecipients: string | null;
  defaultFromAddress: string | null;
  rateLimitPerMinute: number | null;
  allowInsecureTransport: boolean | null;
}

/**
 * Valores escalares vazios (tudo null = herda). Exportado como TIPO e como valor
 * interno: manter o valor aqui fora do export evita o aviso
 * react-refresh/only-export-components sem perder a tipagem usada pelas páginas.
 */
const EMPTY_EMAIL_SCALARS: EmailScalarValues = {
  enabled: null,
  testModeEnabled: null,
  testRecipients: null,
  defaultFromAddress: null,
  rateLimitPerMinute: null,
  allowInsecureTransport: null,
};

/** Escalares PARCIAIS gravados num save (undefined = não mexer, null = herdar). */
export type PartialEmailScalars = Partial<EmailScalarValues>;

export interface EmailSettingsCardProps {
  /** "server" grava os valores; "client"/"site" permitem herdar (null). */
  mode: "server" | "client" | "site";
  /** Blob emailSettingsJson já parseado (ou null quando ausente). */
  settings: Record<string, unknown> | null;
  /** Campos escalares atuais do nível (null = herda). */
  scalars?: EmailScalarValues;
  /** Valores EFETIVOS herdados, usados como dica no modo cliente/site. */
  inherited?: Record<string, unknown> | null;
  /** Valores efetivos dos escalares herdados (mostra o que está valendo). */
  effectiveScalars?: EmailScalarValues | null;
  /** Rótulo do nível de origem para o badge (Servidor/Cliente/Site). */
  origin?: "Server" | "Client" | "Site";
  clientId?: string | null;
  siteId?: string | null;
  passwordConfigured?: boolean;
  usernameConfigured?: boolean;
  canManage?: boolean;
  saving?: boolean;
  /** Omite o CardHeader interno quando a página já exibe um cabeçalho próprio. */
  hideHeader?: boolean;
  /** Renderiza sem o invólucro `<Card>` quando embutido em outro container de card. */
  bare?: boolean;
  /**
   * Persiste o formulário. Recebe o blob serializado + os escalares, com
   * `undefined` = não mexer e `null` = voltar a herdar.
   */
  onSave: (payload: {
    emailSettingsJson: string;
    scalars?: Partial<EmailScalarValues>;
    secrets?: { password?: string };
  }) => Promise<void>;
}

const SECURITY_SELECT_OPTIONS = EMAIL_TRANSPORT_SECURITY_OPTIONS.map((option) => ({
  value: option.value,
  label: option.label,
}));

function readString(source: Record<string, unknown> | null | undefined, key: string): string {
  const value = source?.[key];
  return typeof value === "string" ? value : "";
}

function readNumber(source: Record<string, unknown> | null | undefined, key: string): number | undefined {
  const value = source?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function readBool(source: Record<string, unknown> | null | undefined, key: string): boolean | undefined {
  const value = source?.[key];
  return typeof value === "boolean" ? value : undefined;
}

/** A senha NUNCA vem do servidor; saber se existe evita pedir de novo à toa. */
function hasStoredSecret(source: Record<string, unknown> | null | undefined, key: string): boolean {
  return Boolean(source?.[key]);
}

function parseRecipients(value: string): string[] {
  return value
    .split(/[,;\s]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Mensagem legível em pt-BR a partir do erro do cliente HTTP. */
function readError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return "erro inesperado";
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("pt-BR");
}

function ResultBox({ ok, title, lines }: { ok: boolean; title: string; lines: string[] }) {
  const visible = lines.filter((line) => line && line.trim().length > 0);
  return (
    <div
      className={
        "space-y-1 rounded-lg border p-2 text-[11px] " +
        (ok ? "border-success/30 bg-success/10 text-success" : "border-danger/40 bg-danger/10 text-danger")
      }
      role="status"
    >
      <p className="flex items-center gap-1 font-medium">
        <Icon name={ok ? "check_circle" : "cancel"} className="h-3.5 w-3.5" />
        {title}
      </p>
      {visible.map((line, index) => (
        <p key={index} className="break-words opacity-90">{line}</p>
      ))}
    </div>
  );
}

function ToggleSwitch({
  checked,
  label,
  disabled,
  onToggle,
}: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className={
        "relative h-5 w-9 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 " +
        (checked ? "bg-sky-500" : "bg-muted")
      }
    >
      <span
        className={
          "absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform " +
          (checked ? "translate-x-4" : "translate-x-0")
        }
      />
    </button>
  );
}
/**
 * Card de configuração de e-mail (SMTP).
 *
 * Regras que NÃO podem regredir:
 *  - a senha é write-only: nunca é renderizada, e quando o campo fica
 *    inalterado sai como string vazia (o backend mantém a credencial atual);
 *  - "Sem TLS" exige confirmação explícita e só vale com AllowInsecureTransport;
 *  - todo teste/descoberta é explícito (botão), nunca no mount;
 *  - em Cliente/Site, null = herda o nível acima.
 */
export function EmailSettingsCard({
  mode,
  settings,
  scalars = EMPTY_EMAIL_SCALARS,
  inherited = null,
  effectiveScalars = null,
  origin = "Server",
  clientId = null,
  siteId = null,
  passwordConfigured = false,
  usernameConfigured = false,
  canManage = true,
  saving = false,
  hideHeader = false,
  bare = false,
  onSave,
}: EmailSettingsCardProps) {
  const isInheritable = mode !== "server";

  const [enabled, setEnabled] = useState(false);
  const [host, setHost] = useState("");
  const [port, setPort] = useState(587);
  const [security, setSecurity] = useState<EmailTransportSecurity>("Auto");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fromAddress, setFromAddress] = useState("");
  const [fromName, setFromName] = useState("");
  const [replyTo, setReplyTo] = useState("");
  const [timeoutSeconds, setTimeoutSeconds] = useState(30);

  const [testModeEnabled, setTestModeEnabled] = useState(true);
  const [testRecipients, setTestRecipients] = useState("");
  const [rateLimitPerMinute, setRateLimitPerMinute] = useState(30);
  const [allowInsecureTransport, setAllowInsecureTransport] = useState(false);

  const [detecting, setDetecting] = useState(false);
  const [autoconfig, setAutoconfig] = useState<EmailAutoconfigResult | null>(null);

  const [testing, setTesting] = useState(false);
  const [connectionResult, setConnectionResult] = useState<EmailConnectionTestResult | null>(null);

  const [testTo, setTestTo] = useState("");
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState<EmailSendResult | null>(null);

  const [verifying, setVerifying] = useState(false);
  const [domainResult, setDomainResult] = useState<EmailDomainVerification | null>(null);

  const [outboxOpen, setOutboxOpen] = useState(false);
  const [outbox, setOutbox] = useState<EmailOutboxItem[]>([]);
  const [outboxLoading, setOutboxLoading] = useState(false);
  const [outboxClearing, setOutboxClearing] = useState(false);
  const [resendingOutboxId, setResendingOutboxId] = useState<string | null>(null);
  const [outboxError, setOutboxError] = useState<string | null>(null);
  const [openMail, setOpenMail] = useState<EmailOutboxItem | null>(null);
  const [outboxViewMode, setOutboxViewMode] = useState<"text" | "html">("text");

  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<EmailHistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [retryingHistoryId, setRetryingHistoryId] = useState<string | null>(null);

  const [previewKey, setPreviewKey] = useState("ticket-created");
  const [previewResult, setPreviewResult] = useState<EmailTemplatePreviewResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewViewMode, setPreviewViewMode] = useState<"html" | "text">("html");

  const [overrides, setOverrides] = useState<Set<string>>(new Set());

  // Chave por CONTEÚDO: o pai recria os objetos a cada render e usá-los como
  // dependência resetaria as edições do usuário (mesmo cuidado do
  // BackgroundProcessingCard).
  const settingsKey = useMemo(() => JSON.stringify(settings ?? null), [settings]);
  const scalarsKey = useMemo(() => JSON.stringify(scalars), [scalars]);

  useEffect(() => {
    const source = settings ?? {};
    setEnabled(scalars.enabled ?? readBool(source, "enabled") ?? false);
    setHost(readString(source, "host"));
    setPort(readNumber(source, "port") ?? 587);
    setSecurity((readString(source, "security") as EmailTransportSecurity) || "Auto");
    setUsername(readString(source, "username"));
    // Nunca semeia a senha: o campo nasce (e permanece) vazio.
    setPassword("");
    setFromAddress(readString(source, "fromAddress"));
    setFromName(readString(source, "fromName"));
    setReplyTo(readString(source, "replyTo"));
    setTimeoutSeconds(readNumber(source, "timeoutSeconds") ?? 30);

    setTestModeEnabled(scalars.testModeEnabled ?? true);
    setTestRecipients(scalars.testRecipients ?? "");
    setRateLimitPerMinute(scalars.rateLimitPerMinute ?? 30);
    setAllowInsecureTransport(scalars.allowInsecureTransport ?? false);

    if (isInheritable) {
      const initialOverrides = new Set<string>();
      (Object.keys(scalars) as Array<keyof EmailScalarValues>).forEach((key) => {
        if (scalars[key] !== null && scalars[key] !== undefined) {
          initialOverrides.add(key);
        }
      });
      setOverrides(initialOverrides);
    } else {
      setOverrides(new Set());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsKey, scalarsKey, isInheritable]);

  const inheritedSource = inherited ?? null;
  const effective = effectiveScalars ?? null;

  const storedPassword = Boolean(passwordConfigured || hasStoredSecret(settings, "password"));
  const storedUsername = Boolean(usernameConfigured || Boolean(readString(settings, "username")));
  const insecureSelected = security === "None";
  const parsedTestRecipients = useMemo(() => parseRecipients(testRecipients), [testRecipients]);
  const testModeWithoutRecipients = testModeEnabled && parsedTestRecipients.length === 0;

  function buildDraft(): EmailSettingsDraft {
    return {
      enabled,
      host: host.trim(),
      port: Number.isFinite(port) && port > 0 ? port : 587,
      security,
      allowInsecureTransport: allowInsecureTransport || insecureSelected,
      username: username.trim(),
      // Write-only: inalterado sai como string vazia; o backend preserva a atual.
      password: password ? password : "",
      fromAddress: fromAddress.trim(),
      fromName: fromName.trim(),
      replyTo: replyTo.trim(),
      timeoutSeconds: Number.isFinite(timeoutSeconds) ? timeoutSeconds : 30,
    };
  }

  function applySuggestion(suggested: EmailSettingsDraft) {
    if (typeof suggested.host === "string") setHost(suggested.host);
    if (typeof suggested.port === "number" && suggested.port > 0) setPort(suggested.port);
    if (suggested.security) setSecurity(suggested.security);
    if (typeof suggested.username === "string") setUsername(suggested.username);
    if (typeof suggested.fromAddress === "string" && suggested.fromAddress) {
      setFromAddress(suggested.fromAddress);
    }
    if (typeof suggested.allowInsecureTransport === "boolean") {
      setAllowInsecureTransport(suggested.allowInsecureTransport);
    }
    if (typeof suggested.timeoutSeconds === "number" && suggested.timeoutSeconds > 0) {
      setTimeoutSeconds(suggested.timeoutSeconds);
    }
    // Senha sugerida jamais é aplicada: quem digita é o operador.
  }

  async function handleAutoconfig() {
    const trimmedUser = username.trim();
    const trimmedFrom = fromAddress.trim();
    const email = trimmedUser.includes("@")
      ? trimmedUser
      : trimmedFrom.includes("@")
        ? trimmedFrom
        : trimmedUser || trimmedFrom;
    if (!email) {
      toast.error("Informe o e-mail em Usuário ou Remetente para detectar automaticamente.");
      return;
    }

    setDetecting(true);
    setAutoconfig(null);
    try {
      const result =
        mode === "client" && clientId
          ? await emailApi.autoconfigClient(clientId, email)
          : mode === "site" && siteId
            ? await emailApi.autoconfigSite(siteId, email)
            : await emailApi.autoconfigServer(email);

      setAutoconfig(result);
      if (result.found && result.suggested) {
        applySuggestion(result.suggested);
        toast.success(
          result.provider
            ? "Configuração sugerida por " + result.provider + "."
            : "Configuração detectada automaticamente.",
        );
      } else {
        toast.error(result.error ?? "Não foi possível detectar a configuração automaticamente.");
      }
    } catch (error) {
      setAutoconfig({
        found: false,
        suggested: null,
        steps: [],
        provider: null,
        error: readError(error),
      });
      toast.error("Falha ao detectar automaticamente: " + readError(error));
    } finally {
      setDetecting(false);
    }
  }

  async function handleTestConnection() {
    setTesting(true);
    setConnectionResult(null);
    try {
      const result = await emailApi.testServerConnection(buildDraft());
      setConnectionResult(result);
      if (result.ok) toast.success("Conexão SMTP bem-sucedida.");
      else toast.error(result.error ?? "Falha ao conectar no servidor SMTP.");
    } catch (error) {
      setConnectionResult({
        ok: false,
        transport: null,
        server: null,
        auth: null,
        error: readError(error),
      });
      toast.error("Falha ao testar conexão: " + readError(error));
    } finally {
      setTesting(false);
    }
  }

  async function handleSendTest() {
    const to = testTo.trim();
    if (!to) {
      toast.error("Informe o destinatário do e-mail de teste.");
      return;
    }

    setSending(true);
    setSendResult(null);
    try {
      const result = await emailApi.sendTestEmail(to, buildDraft());
      setSendResult(result);
      if (result.sent) toast.success("E-mail de teste enviado.");
      else toast.error(result.error ?? "O envio do e-mail de teste falhou.");
    } catch (error) {
      setSendResult({
        sent: false,
        transport: null,
        messageId: null,
        error: readError(error),
        retryable: false,
      });
      toast.error("Falha ao enviar e-mail de teste: " + readError(error));
    } finally {
      setSending(false);
    }
  }

  async function handleVerifyDomain() {
    const from = fromAddress.trim();
    if (!from) {
      toast.error("Informe o remetente (from) para verificar o domínio.");
      return;
    }

    setVerifying(true);
    setDomainResult(null);
    try {
      const result = await emailApi.verifyDomain(from);
      setDomainResult(result);
      toast.success("Verificação de domínio concluída.");
    } catch (error) {
      setDomainResult({ spf: null, dkim: null, dmarc: null, warnings: [readError(error)] });
      toast.error("Falha ao verificar domínio: " + readError(error));
    } finally {
      setVerifying(false);
    }
  }

  async function loadOutbox() {
    setOutboxOpen(true);
    setOutboxLoading(true);
    setOutboxError(null);
    try {
      setOutbox(await emailApi.getServerOutbox(50));
    } catch (error) {
      setOutboxError(readError(error));
    } finally {
      setOutboxLoading(false);
    }
  }

  async function handleClearOutbox() {
    if (!window.confirm("Limpar todos os arquivos .eml da caixa de saída?")) return;
    setOutboxClearing(true);
    try {
      const res = await emailApi.clearServerOutbox();
      setOutbox([]);
      setOpenMail(null);
      toast.success(`${res.deleted} arquivo(s) removido(s) da caixa de saída.`);
    } catch (error) {
      toast.error("Falha ao limpar caixa de saída: " + readError(error));
    } finally {
      setOutboxClearing(false);
    }
  }

  async function handleResendOutbox(id: string) {
    setResendingOutboxId(id);
    try {
      const res = await emailApi.resendOutboxItem(id);
      if (res.sent && res.transport !== "filedrop") {
        toast.success("E-mail reenviado via SMTP.");
        await loadOutbox();
      } else if (res.transport === "filedrop") {
        toast.error(res.fallbackReason ?? "Envio caiu novamente na caixa de saída (.eml).");
      } else {
        toast.error(res.error ?? "Falha ao reenviar e-mail.");
      }
      if (historyOpen) void loadHistory();
    } catch (error) {
      toast.error("Erro ao reenviar: " + readError(error));
    } finally {
      setResendingOutboxId(null);
    }
  }

  async function loadHistory() {
    setHistoryOpen(true);
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      setHistory(await emailApi.getServerEmailHistory(50));
    } catch (error) {
      setHistoryError(readError(error));
    } finally {
      setHistoryLoading(false);
    }
  }

  async function handleRetryHistory(item: EmailHistoryItem) {
    setRetryingHistoryId(item.id);
    try {
      const updated = await emailApi.retryEmailHistoryItem(item.id);
      if (updated.status === "sent") {
        toast.success("E-mail reenviado com sucesso.");
      } else {
        toast.error(updated.lastError ?? updated.fallbackReason ?? `Status: ${updated.status}`);
      }
      await loadHistory();
    } catch (error) {
      toast.error("Falha ao reenviar: " + readError(error));
    } finally {
      setRetryingHistoryId(null);
    }
  }

  async function handlePreviewTemplate() {
    setPreviewLoading(true);
    try {
      setPreviewResult(await emailApi.previewEmailTemplate(previewKey));
    } catch (error) {
      toast.error("Falha ao gerar preview: " + readError(error));
    } finally {
      setPreviewLoading(false);
    }
  }

  function toggleOverride(key: string) {
    setOverrides((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function setOverride(key: keyof EmailScalarValues, active: boolean) {
    if (!isInheritable) return;
    setOverrides((current) => {
      const has = current.has(key);
      if (has === active) return current;
      const next = new Set(current);
      if (active) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  /** Em modo herdável: sem override marcado, o campo grava null (herda). */
  function scalarFor<T>(key: keyof EmailScalarValues, value: T): T | null {
    if (!isInheritable) return value;
    return overrides.has(key) ? value : null;
  }

  function scalarPayload(): Partial<EmailScalarValues> {
    if (!isInheritable) {
      return {
        enabled,
        testModeEnabled,
        testRecipients,
        defaultFromAddress: fromAddress.trim(),
        rateLimitPerMinute,
        allowInsecureTransport: allowInsecureTransport || insecureSelected,
      };
    }
    return {
      enabled: scalarFor("enabled", enabled),
      testModeEnabled: scalarFor("testModeEnabled", testModeEnabled),
      testRecipients: scalarFor("testRecipients", testRecipients),
      defaultFromAddress: scalarFor("defaultFromAddress", fromAddress.trim()),
      rateLimitPerMinute: scalarFor("rateLimitPerMinute", rateLimitPerMinute),
      allowInsecureTransport: scalarFor(
        "allowInsecureTransport",
        allowInsecureTransport || insecureSelected,
      ),
    };
  }

  async function handleSave() {
    if (
      insecureSelected &&
      !window.confirm(
        "Sem TLS: usuário e senha vão trafegar em texto claro. Confirma o uso de transporte inseguro?",
      )
    ) {
      return;
    }

    const blob: Record<string, unknown> = {
      enabled,
      host: host.trim(),
      port: Number.isFinite(port) && port > 0 ? port : 587,
      security,
      allowInsecureTransport: allowInsecureTransport || insecureSelected,
      username: username.trim(),
      fromAddress: fromAddress.trim(),
      fromName: fromName.trim(),
      replyTo: replyTo.trim(),
      timeoutSeconds: Number.isFinite(timeoutSeconds) ? timeoutSeconds : 30,
    };
    try {
      await onSave({
        emailSettingsJson: JSON.stringify(blob),
        scalars: scalarPayload(),
        secrets: password ? { password } : undefined,
      });
      setPassword("");
      toast.success("Configuração de e-mail salva.");
    } catch (error) {
      toast.error("Erro ao salvar a configuração de e-mail: " + readError(error));
    }
  }

  /** Dica do valor herdado (modo cliente/site, campo não sobrescrito). */
  function inheritedHint(key: string): string {
    if (!isInheritable || overrides.has(key)) return "";
    const value = inheritedSource?.[key];
    if (value === undefined || value === null || value === "") return "";
    return "Herdado: " + String(value);
  }

  /** O que está valendo de fato para um escalar herdado. */
  function effectiveLabel(key: keyof EmailScalarValues): string {
    if (!isInheritable) return "";
    const value = effective?.[key];
    if (value === null || value === undefined || value === "") return "";
    const formatted = value === true ? "Sim" : value === false ? "Não" : String(value);
    return "Efetivo (herdado): " + formatted;
  }

  const Wrapper = bare ? "div" : Card;

  return (
    <Wrapper id="email-settings-card">
      {!hideHeader && (
        <CardHeader
          title={mode === "server" ? "E-mail (SMTP)" : "E-mail (SMTP) — " + origin}
          subtitle="Envio transacional de e-mail pelos chamados e alertas. Host, credenciais e modo de teste são herdados do nível acima quando não sobrescritos."
          action={
            <Badge color={origin === "Site" ? "accent" : origin === "Client" ? "warning" : "primary"}>
              Origem: {origin}
            </Badge>
          }
        />
      )}

      <div className="space-y-5">
      <form
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          void handleSave();
        }}
      >
        {/* Barra unificada: ativação + badges de estado */}
        <div className="flex items-start justify-between gap-3 rounded-xl border border-border bg-surface-light p-3.5">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium text-foreground">Habilitar envio de e-mail</p>
              <Badge color={enabled ? "success" : "slate"}>
                {enabled ? "Envio ativo" : "Envio desligado"}
              </Badge>
              <Badge color={testModeEnabled ? "warning" : "primary"}>
                {testModeEnabled ? "Modo de teste" : "Produção"}
              </Badge>
              <Badge color={storedPassword ? "success" : "slate"}>
                {storedPassword ? "Senha salva" : "Sem senha"}
              </Badge>
              {hideHeader && (
                <Badge color={origin === "Site" ? "accent" : origin === "Client" ? "warning" : "primary"}>
                  Origem: {origin}
                </Badge>
              )}
              {host.trim() ? (
                <span className="font-mono text-[11px] text-muted">
                  {host.trim()}:{Number.isFinite(port) && port > 0 ? port : 587}
                </span>
              ) : null}
            </div>
            <p className="text-[11px] leading-snug text-muted">
              Desligado, nenhum e-mail sai por este nível — nem os de teste.
            </p>
            {effectiveLabel("enabled") && (
              <p className="text-[11px] text-muted">{effectiveLabel("enabled")}</p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {isInheritable && (
              <InheritableFieldToggle
                checked={!overrides.has("enabled")}
                disabled={!canManage}
                onChange={() => toggleOverride("enabled")}
              />
            )}
            <ToggleSwitch
              checked={enabled}
              label="Habilitar envio de e-mail"
              disabled={!canManage || (isInheritable && !overrides.has("enabled"))}
              onToggle={() => setEnabled((value) => !value)}
            />
          </div>
        </div>

        {/* Servidor SMTP e credenciais */}
        <fieldset className="space-y-3">
          <legend className="text-xs font-semibold uppercase tracking-wider text-muted">
            Servidor SMTP e credenciais
          </legend>

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Usuário"
              placeholder={storedUsername ? "•••••••• (configurado)" : "usuario@empresa.com.br"}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={username}
              disabled={!canManage}
              onChange={(event) => setUsername(event.target.value)}
              hint={
                inheritedHint("username") ||
                (storedUsername && !username
                  ? "Usuário já salvo no servidor; informe para substituir."
                  : undefined)
              }
            />
            <div className="relative">
              <Input
                label="Senha"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                // Write-only: o valor do servidor nunca é renderizado. O placeholder
                // só sinaliza que já existe uma credencial gravada.
                placeholder={storedPassword ? "•••••••• (inalterada)" : "Informe a senha"}
                value={password}
                disabled={!canManage}
                className="pr-10"
                onChange={(event) => setPassword(event.target.value)}
                hint={
                  storedPassword
                    ? "Deixe em branco para manter a senha atual (o servidor nunca devolve o valor)."
                    : undefined
                }
              />
              <button
                type="button"
                aria-pressed={showPassword}
                aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-[31px] rounded p-1 text-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <Icon name={showPassword ? "lock" : "visibility"} className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface-light px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[11px] leading-snug text-muted">
              Detecte host, porta e segurança pelo domínio do e-mail informado em Usuário ou
              Remetente (nenhuma credencial é enviada).
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="shrink-0"
              loading={detecting}
              disabled={!canManage || detecting}
              onClick={handleAutoconfig}
            >
              <Icon name="search" className="h-4 w-4" /> Detectar automaticamente
            </Button>
          </div>

          {autoconfig && (
            <div className="space-y-2 rounded-lg border border-border bg-surface p-2">
              <p className="text-xs font-medium text-foreground">
                {autoconfig.found
                  ? "Configuração encontrada" +
                    (autoconfig.provider ? " (" + autoconfig.provider + ")" : "")
                  : "Nenhuma configuração encontrada"}
              </p>
              <ol className="space-y-1">
                {autoconfig.steps.map((step: EmailAutoconfigStep, index: number) => (
                  <li key={step.name + index} className="flex items-start gap-2 text-[11px]">
                    <Icon
                      name={step.success ? "check_circle" : "cancel"}
                      className={
                        "mt-0.5 h-3.5 w-3.5 shrink-0 " +
                        (step.success ? "text-success" : "text-danger")
                      }
                    />
                    <span className="min-w-0">
                      <span className="font-medium text-foreground">{step.name}</span>
                      {step.detail ? <span className="text-muted"> — {step.detail}</span> : null}
                      {typeof step.elapsedMs === "number" ? (
                        <span className="text-muted"> ({step.elapsedMs} ms)</span>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ol>
              {autoconfig.steps.length === 0 && (
                <p className="text-[11px] text-muted">
                  O provedor não retornou nenhum passo de descoberta.
                </p>
              )}
              {autoconfig.error ? (
                <p className="text-[11px] text-danger">{autoconfig.error}</p>
              ) : null}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-6">
              <Input
                label="Host"
                placeholder="smtp.empresa.com.br"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={host}
                disabled={!canManage}
                onChange={(event) => setHost(event.target.value)}
                hint={inheritedHint("host") || undefined}
              />
            </div>
            <div className="sm:col-span-3">
              <Input
                label="Porta"
                type="number"
                inputMode="numeric"
                min={1}
                max={65535}
                value={String(port)}
                disabled={!canManage}
                onChange={(event) => setPort(Number(event.target.value))}
              />
            </div>
            <div className="sm:col-span-3">
              <Input
                label="Timeout (s)"
                type="number"
                inputMode="numeric"
                min={5}
                max={120}
                value={String(timeoutSeconds)}
                disabled={!canManage}
                onChange={(event) => setTimeoutSeconds(Number(event.target.value))}
              />
            </div>
          </div>

          <Select
            label="Segurança do transporte"
            options={SECURITY_SELECT_OPTIONS}
            value={security}
            disabled={!canManage}
            hint={describeEmailTransport(security)}
            onChange={(event) => {
              const next = event.target.value as EmailTransportSecurity;
              setSecurity(next);
              if (next === "SslOnConnect" && (port === 587 || port === 25)) {
                setPort(465);
              } else if (next === "StartTls" && port === 465) {
                setPort(587);
              }
            }}
          />

          {insecureSelected && (
            <div className="space-y-2 rounded-lg border border-danger/40 bg-danger/10 p-3">
              <p className="text-xs font-medium text-danger">
                Sem TLS: usuário e senha trafegam em texto claro.
              </p>
              <p className="text-[11px] leading-snug text-danger">
                O contrato só aceita este modo com "permitir transporte inseguro" e para hosts
                locais/loopback. A validação reprova os demais com mensagem explícita.
              </p>
              <label className="flex items-center gap-2 text-[11px] text-danger">
                <input
                  type="checkbox"
                  checked={allowInsecureTransport}
                  disabled={!canManage}
                  onChange={(event) => setAllowInsecureTransport(event.target.checked)}
                  className="h-4 w-4 rounded border-border-strong bg-surface-light"
                />
                Confirmo explicitamente o uso de transporte sem TLS
              </label>
            </div>
          )}
        </fieldset>

        {/* Remetente e limites */}
        <fieldset className="space-y-3">
          <legend className="text-xs font-semibold uppercase tracking-wider text-muted">
            Remetente e limites
          </legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Remetente (from)"
              type="email"
              placeholder="suporte@empresa.com.br"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={fromAddress}
              disabled={!canManage}
              onChange={(event) => {
                const nextValue = event.target.value;
                setFromAddress(nextValue);
                setOverride("defaultFromAddress", nextValue.trim().length > 0);
              }}
            />
            <Input
              label="Nome do remetente"
              placeholder="Suporte TI"
              value={fromName}
              disabled={!canManage}
              onChange={(event) => setFromName(event.target.value)}
            />
            <Input
              label="Responder para (reply-to)"
              type="email"
              placeholder="opcional@empresa.com.br"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={replyTo}
              disabled={!canManage}
              onChange={(event) => setReplyTo(event.target.value)}
            />
            <Input
              label="Limite por minuto"
              type="number"
              inputMode="numeric"
              min={1}
              max={600}
              value={String(rateLimitPerMinute)}
              disabled={!canManage}
              onChange={(event) => {
                setRateLimitPerMinute(Number(event.target.value));
                setOverride("rateLimitPerMinute", true);
              }}
              hint="Acima do limite, o envio é recusado (fail-closed)."
            />
          </div>
        </fieldset>

        {/* Modo de teste */}
        <section
          className={
            "space-y-3 rounded-lg border p-3 " +
            (testModeEnabled ? "border-warning/30 bg-warning/10" : "border-border bg-surface-light")
          }
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">Modo de teste</p>
              <p className="text-[11px] leading-snug text-muted">
                Quando ativo, todo e-mail é redirecionado para a lista abaixo com [TESTE] no assunto.
              </p>
              {effectiveLabel("testModeEnabled") && (
                <p className="text-[11px] text-muted">{effectiveLabel("testModeEnabled")}</p>
              )}
            </div>
            <div className="flex items-center gap-2">
              {isInheritable && (
                <InheritableFieldToggle
                  checked={!overrides.has("testModeEnabled")}
                  disabled={!canManage}
                  onChange={() => toggleOverride("testModeEnabled")}
                />
              )}
              <ToggleSwitch
                checked={testModeEnabled}
                label="Modo de teste"
                disabled={!canManage || (isInheritable && !overrides.has("testModeEnabled"))}
                onToggle={() => setTestModeEnabled((value) => !value)}
              />
            </div>
          </div>

          {(testModeEnabled || (isInheritable && overrides.has("testRecipients"))) && (
            <>
              <Input
                label="Destinatários permitidos (separe por vírgula)"
                placeholder="ti@empresa.com.br, qa@empresa.com.br"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={testRecipients}
                disabled={!canManage}
                onChange={(event) => {
                  const nextValue = event.target.value;
                  setTestRecipients(nextValue);
                  setOverride("testRecipients", nextValue.trim().length > 0);
                }}
                hint={isInheritable ? "Deixe vazio para herdar a lista do nível acima." : undefined}
              />

              {parsedTestRecipients.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {parsedTestRecipients.map((recipient, index) => (
                    <Badge key={`${recipient}-${index}`} color="slate">
                      {recipient}
                    </Badge>
                  ))}
                </div>
              )}

              {testModeWithoutRecipients && (
                <div className="rounded-lg border border-warning/40 bg-warning/10 p-2.5 text-[11px] text-warning">
                  <strong>Modo de teste ativo sem destinatários permitidos:</strong> o envio
                  real/teste será bloqueado até que você informe pelo menos um e-mail na lista acima
                  ou desative o modo de teste.
                </div>
              )}
            </>
          )}
        </section>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" loading={saving} disabled={!canManage || saving}>
            Salvar configuração de e-mail
          </Button>
          {isInheritable && (
            <p className="text-[11px] text-muted">
              Campo com "Herdar" marcado grava null e volta a usar o valor do nível acima.
            </p>
          )}
        </div>
      </form>

        {/* Diagnóstico */}
        <section className="space-y-3 rounded-lg border border-border bg-surface-light p-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">Diagnóstico</p>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              loading={testing}
              disabled={!canManage || testing}
              onClick={handleTestConnection}
            >
              <Icon name="bolt" className="h-4 w-4" /> Testar conexão
            </Button>
            <Button
              type="button"
              variant="secondary"
              loading={verifying}
              disabled={!canManage || verifying}
              onClick={handleVerifyDomain}
            >
              <Icon name="verified_user" className="h-4 w-4" /> Verificar domínio (SPF/DKIM/DMARC)
            </Button>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1">
              <Input
                label="Enviar e-mail de teste para"
                type="email"
                placeholder="destinatario@empresa.com.br"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={testTo}
                disabled={!canManage || sending}
                onChange={(event) => setTestTo(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing && canManage && !sending) {
                    event.preventDefault();
                    void handleSendTest();
                  }
                }}
              />
            </div>
            <Button
              type="button"
              variant="secondary"
              className="shrink-0"
              loading={sending}
              disabled={!canManage || sending}
              onClick={handleSendTest}
            >
              <Icon name="send" className="h-4 w-4" /> Enviar e-mail de teste
            </Button>
          </div>

          {connectionResult && (
            <ResultBox
              ok={connectionResult.ok}
              title={connectionResult.ok ? "Conexão bem-sucedida" : "Falha na conexão"}
              lines={[
                connectionResult.transport ? "Transporte: " + connectionResult.transport : "",
                connectionResult.server ? "Servidor: " + connectionResult.server : "",
                connectionResult.auth === true
                  ? "Autenticação: OK"
                  : connectionResult.auth === false
                    ? connectionResult.ok
                      ? "Autenticação: não executada (sem credencial)"
                      : "Autenticação: falhou"
                    : "",
                connectionResult.error ?? "",
                ...(connectionResult.warnings ?? []),
              ]}
            />
          )}

          {sendResult && (
            <ResultBox
              ok={sendResult.sent && sendResult.transport !== "filedrop"}
              title={
                sendResult.transport === "filedrop"
                  ? "Não enviado por SMTP — gravado na caixa de saída (.eml)"
                  : sendResult.sent
                    ? "E-mail de teste enviado"
                    : "Envio falhou"
              }
              lines={[
                sendResult.transport ? "Transporte: " + sendResult.transport : "",
                sendResult.transport === "filedrop"
                  ? "Motivo: " +
                    (sendResult.fallbackReason ??
                      "Envio real desabilitado ou configuração SMTP incompleta.")
                  : "",
                sendResult.messageId ? "Message-Id: " + sendResult.messageId : "",
                sendResult.error ?? "",
                sendResult.retryable ? "Erro temporário: pode ser reenviado." : "",
              ]}
            />
          )}

          {domainResult && (
            <ResultBox
              ok={Boolean(domainResult.spf || domainResult.dkim || domainResult.dmarc)}
              title="Verificação de domínio (SPF/DKIM/DMARC)"
              lines={[
                "SPF: " + (domainResult.spf ?? "não encontrado"),
                "DKIM: " + (domainResult.dkim ?? "não encontrado"),
                "DMARC: " + (domainResult.dmarc ?? "não encontrado"),
                ...domainResult.warnings,
              ]}
            />
          )}
        </section>

        {/* Caixa de saída */}
        <section className="space-y-2 rounded-lg border border-border bg-surface-light p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                Caixa de saída
              </p>
              <p className="text-[11px] leading-snug text-muted">
                Com o envio real desligado, os e-mails são gravados em arquivo (.eml) para inspeção.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {!isInheritable && outbox.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  loading={outboxClearing}
                  disabled={!canManage || outboxClearing}
                  onClick={handleClearOutbox}
                >
                  <Icon name="delete" className="h-4 w-4" /> Limpar
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                loading={outboxLoading}
                disabled={!canManage || outboxLoading}
                onClick={loadOutbox}
              >
                <Icon name="refresh" className="h-4 w-4" /> Carregar caixa de saída
              </Button>
            </div>
          </div>

          {outboxOpen && (
            <div className="space-y-2">
              {outboxError && <p className="text-[11px] text-danger">{outboxError}</p>}
              {!outboxError && outbox.length === 0 && !outboxLoading && (
                <p className="py-3 text-center text-[11px] text-muted">
                  Nenhum e-mail gravado na caixa de saída.
                </p>
              )}
              {outbox.map((mail) => (
                <div
                  key={mail.id}
                  className="flex items-start gap-2 rounded-lg border border-border bg-surface p-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-foreground">
                      {mail.subject || "(sem assunto)"}
                      {mail.isTestMode ? <span className="ml-1 text-warning">[TESTE]</span> : null}
                    </p>
                    <p className="truncate text-[11px] text-muted">
                      Para: {mail.to}
                      {mail.fromAddress ? ` · De: ${mail.fromAddress}` : ""}
                      {mail.transport ? ` · ${mail.transport}` : ""}
                      {" · "}
                      {formatDate(mail.createdAt)}
                      {mail.sizeBytes ? " · " + mail.sizeBytes + " B" : ""}
                      {mail.attachmentNames && mail.attachmentNames.length > 0
                        ? ` · Anexos: ${mail.attachmentNames.join(", ")}`
                        : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {!isInheritable && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        loading={resendingOutboxId === mail.id}
                        disabled={!canManage || resendingOutboxId === mail.id}
                        onClick={() => handleResendOutbox(mail.id)}
                      >
                        Reenviar via SMTP
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setOpenMail(openMail?.id === mail.id ? null : mail);
                        setOutboxViewMode("text");
                      }}
                    >
                      {openMail?.id === mail.id ? "Fechar" : "Abrir"}
                    </Button>
                  </div>
                </div>
              ))}

              {openMail && (
                <div className="space-y-2 rounded-lg border border-border bg-surface p-3">
                  {openMail.htmlBody && (
                    <div className="flex items-center gap-2 border-b border-border pb-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setOutboxViewMode("text")}
                        className={
                          "rounded px-2 py-0.5 font-medium " +
                          (outboxViewMode === "text"
                            ? "bg-primary/15 text-primary"
                            : "text-muted hover:text-foreground")
                        }
                      >
                        Texto
                      </button>
                      <button
                        type="button"
                        onClick={() => setOutboxViewMode("html")}
                        className={
                          "rounded px-2 py-0.5 font-medium " +
                          (outboxViewMode === "html"
                            ? "bg-primary/15 text-primary"
                            : "text-muted hover:text-foreground")
                        }
                      >
                        HTML
                      </button>
                    </div>
                  )}
                  {outboxViewMode === "html" && openMail.htmlBody ? (
                    <iframe
                      title={openMail.subject || "Preview HTML"}
                      sandbox=""
                      srcDoc={openMail.htmlBody}
                      className="h-72 w-full rounded border border-border bg-white"
                    />
                  ) : (
                    <pre className="max-h-72 overflow-auto whitespace-pre-wrap text-[11px] text-foreground">
                      {openMail.textBody ?? openMail.body ?? "(conteúdo não disponível)"}
                    </pre>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        {!isInheritable && (
          <>
            {/* Histórico e Fila de Envios */}
            <section className="space-y-2 rounded-lg border border-border bg-surface-light p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                    Histórico e fila de envios
                  </p>
                  <p className="text-[11px] leading-snug text-muted">
                    Envios persistidos com retry automático (a cada 15s, backoff exponencial) e reenvio manual.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  loading={historyLoading}
                  disabled={!canManage || historyLoading}
                  onClick={loadHistory}
                >
                  <Icon name="refresh" className="h-4 w-4" /> Atualizar
                </Button>
              </div>

              {historyOpen && (
                <div className="space-y-2">
                  {history?.summary && (
                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      <Badge color="success">Enviados: {history.summary.sent}</Badge>
                      <Badge color="slate">Na fila: {history.summary.pending}</Badge>
                      <Badge color="warning">Falhas (retry): {history.summary.failed}</Badge>
                      <Badge color="danger">Dead-letter: {history.summary.deadLetter}</Badge>
                      <Badge color="slate">Filedrop: {history.summary.filedrop}</Badge>
                    </div>
                  )}
                  {historyError && <p className="text-[11px] text-danger">{historyError}</p>}
                  {!historyError && (!history || history.items.length === 0) && !historyLoading && (
                    <p className="py-3 text-center text-[11px] text-muted">
                      Nenhum registro de envio encontrado.
                    </p>
                  )}
                  {history?.items.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-start justify-between gap-2 rounded-lg border border-border bg-surface p-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            color={
                              item.status === "sent"
                                ? "success"
                                : item.status === "dead_letter"
                                  ? "danger"
                                  : item.status === "failed" || item.status === "filedrop"
                                    ? "warning"
                                    : "slate"
                            }
                          >
                            {item.status}
                          </Badge>
                          <p className="truncate text-xs font-medium text-foreground">
                            {item.subject}
                          </p>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-muted">
                          Para: {item.toAddress} · Tentativas: {item.attemptCount}/{item.maxAttempts} ·{" "}
                          {formatDate(item.createdAtUtc)}
                        </p>
                        {(item.lastError || item.fallbackReason) && (
                          <p className="mt-0.5 truncate text-[11px] text-danger">
                            {item.lastError ?? item.fallbackReason}
                          </p>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        loading={retryingHistoryId === item.id}
                        disabled={!canManage || retryingHistoryId === item.id}
                        onClick={() => handleRetryHistory(item)}
                      >
                        Reenviar
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Preview de Templates com Branding */}
            <section className="space-y-3 rounded-lg border border-border bg-surface-light p-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                  Preview de templates com branding
                </p>
                <p className="text-[11px] leading-snug text-muted">
                  Visualize como os e-mails transacionais serão renderizados com o branding atual do servidor.
                </p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="min-w-0 flex-1">
                  <Select
                    label="Template"
                    value={previewKey}
                    onChange={(e) => setPreviewKey(e.target.value)}
                    options={[
                      { value: "ticket-created", label: "Chamado aberto" },
                      { value: "ticket-updated", label: "Chamado atualizado" },
                      { value: "sensor-alert", label: "Alerta de sensor" },
                      { value: "file-share", label: "Compartilhamento de arquivo" },
                      { value: "test", label: "E-mail de teste" },
                    ]}
                  />
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  loading={previewLoading}
                  disabled={!canManage || previewLoading}
                  onClick={handlePreviewTemplate}
                >
                  <Icon name="visibility" className="h-4 w-4" /> Visualizar preview
                </Button>
              </div>

              {previewResult && (
                <div className="space-y-2 rounded-lg border border-border bg-surface p-3">
                  <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
                    <p className="truncate text-xs font-medium text-foreground">
                      Assunto: {previewResult.subject}
                    </p>
                    <div className="flex items-center gap-1 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setPreviewViewMode("html")}
                        className={
                          "rounded px-2 py-0.5 font-medium " +
                          (previewViewMode === "html"
                            ? "bg-primary/15 text-primary"
                            : "text-muted hover:text-foreground")
                        }
                      >
                        HTML
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewViewMode("text")}
                        className={
                          "rounded px-2 py-0.5 font-medium " +
                          (previewViewMode === "text"
                            ? "bg-primary/15 text-primary"
                            : "text-muted hover:text-foreground")
                        }
                      >
                        Texto
                      </button>
                    </div>
                  </div>
                  {previewViewMode === "html" ? (
                    <iframe
                      title="Preview do e-mail"
                      sandbox=""
                      srcDoc={previewResult.html}
                      className="h-96 w-full rounded-lg border border-border bg-white"
                    />
                  ) : (
                    <pre className="max-h-96 overflow-auto whitespace-pre-wrap text-[11px] text-foreground">
                      {previewResult.text}
                    </pre>
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </Wrapper>
  );
}
