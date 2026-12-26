import { useEffect, useState } from "react";
import { Button, Card, CardHeader, Input } from "@/components/ui";
import {
  getClientTicketEmailConfig,
  getServerTicketEmailConfig,
  getSiteTicketEmailConfig,
  listInboundEmailLogs,
  previewOutboundAiSummary,
  testImapConnection,
  updateClientTicketEmailConfig,
  updateServerTicketEmailConfig,
  updateSiteTicketEmailConfig,
  type EmailInboundLogItem,
  type EmailInboundSettingsDto,
  type PrimaryEmailSummaryDto,
  type TicketEmailAiImportMode,
  type TicketEmailAiSummaryFallback,
  type TicketEmailContentMode,
  type TicketEmailDeliveryMode,
  type TicketEmailInboundSenderPolicy,
  type TicketEmailLinkMode,
  type TicketEmailSettingsDto,
  type TicketEmailTriggerScope,
} from "@/api/ticketEmail";

export interface TicketEmailEvolutionCardProps {
  mode?: "server" | "client" | "site";
  scopeId?: string;
  bare?: boolean;
}

const STATUS_LABELS: Record<string, string> = {
  imported: "Importado",
  ignored_auto_reply: "Auto-resposta ignorada",
  ignored_duplicate: "Duplicado ignorado",
  ignored_unregistered_sender: "Usuário não cadastrado",
  rejected_unauthorized_sender: "Sem permissão no chamado",
  failed: "Falha",
};

export function TicketEmailEvolutionCard({
  mode = "server",
  scopeId,
  bare = false,
}: TicketEmailEvolutionCardProps = {}) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [previewingAi, setPreviewingAi] = useState(false);
  const [aiPreview, setAiPreview] = useState<{ ok: boolean; text: string; actionRequired?: boolean } | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [defaultPrompt, setDefaultPrompt] = useState("");
  const [detectedUrl, setDetectedUrl] = useState<string | null>(null);
  const [detectedUrlSource, setDetectedUrlSource] = useState<string | null>(null);
  const [primarySummary, setPrimarySummary] = useState<PrimaryEmailSummaryDto | null>(null);
  const [inboundUserConfigured, setInboundUserConfigured] = useState(false);
  const [inboundPassConfigured, setInboundPassConfigured] = useState(false);
  const [inboundUsername, setInboundUsername] = useState("");
  const [inboundPassword, setInboundPassword] = useState("");
  const [logs, setLogs] = useState<EmailInboundLogItem[]>([]);
  const [ticketEmail, setTicketEmail] = useState<TicketEmailSettingsDto | null>(null);
  const [inbound, setInbound] = useState<EmailInboundSettingsDto | null>(null);

  useEffect(() => {
    void loadAll();
  }, [mode, scopeId]);

  async function loadAll() {
    setLoading(true);
    setLoadError(null);
    try {
      if (mode === "client" && scopeId) {
        const cfg = await getClientTicketEmailConfig(scopeId);
        setTicketEmail(cfg.effective.ticketEmail);
        setInbound(cfg.effective.inbound);
        if (cfg.defaultSummaryPrompt) setDefaultPrompt(cfg.defaultSummaryPrompt);
        setDetectedUrl(cfg.detectedPublicBaseUrl ?? null);
        setDetectedUrlSource(cfg.detectedPublicBaseUrlSource ?? null);
        setPrimarySummary(cfg.primaryEmailSummary ?? null);
        setInboundUserConfigured(cfg.inboundUsernameConfigured);
        setInboundPassConfigured(cfg.inboundPasswordConfigured);
        setLogs([]);
      } else if (mode === "site" && scopeId) {
        const cfg = await getSiteTicketEmailConfig(scopeId);
        setTicketEmail(cfg.effective.ticketEmail);
        setInbound(cfg.effective.inbound);
        if (cfg.defaultSummaryPrompt) setDefaultPrompt(cfg.defaultSummaryPrompt);
        setDetectedUrl(cfg.detectedPublicBaseUrl ?? null);
        setDetectedUrlSource(cfg.detectedPublicBaseUrlSource ?? null);
        setPrimarySummary(cfg.primaryEmailSummary ?? null);
        setInboundUserConfigured(cfg.inboundUsernameConfigured);
        setInboundPassConfigured(cfg.inboundPasswordConfigured);
        setLogs([]);
      } else {
        const cfg = await getServerTicketEmailConfig();
        setTicketEmail(cfg.ticketEmail);
        setInbound(cfg.inbound);
        setDefaultPrompt(cfg.defaultSummaryPrompt);
        setDetectedUrl(cfg.detectedPublicBaseUrl ?? null);
        setDetectedUrlSource(cfg.detectedPublicBaseUrlSource ?? null);
        setPrimarySummary(cfg.primaryEmailSummary ?? null);
        setInboundUserConfigured(cfg.inboundUsernameConfigured);
        setInboundPassConfigured(cfg.inboundPasswordConfigured);
        const recent = await listInboundEmailLogs(20).catch(() => []);
        setLogs(recent);
      }
    } catch (err) {
      const detail = err instanceof Error && err.message ? err.message : "Erro ao comunicar com a API.";
      setLoadError(`Não foi possível carregar as políticas de e-mail de chamados (${detail}).`);
    } finally {
      setLoading(false);
    }
  }

  async function handleSave() {
    if (!ticketEmail || !inbound) return;
    setSaving(true);
    setMessage(null);
    try {
      const payload = {
        ticketEmail,
        inbound,
        inboundUsername: inboundUsername.trim() || undefined,
        inboundPassword: inboundPassword || undefined,
      };
      if (mode === "client" && scopeId) {
        const updated = await updateClientTicketEmailConfig(scopeId, payload);
        setTicketEmail(updated.effective.ticketEmail);
        setInbound(updated.effective.inbound);
        setInboundUserConfigured(updated.inboundUsernameConfigured);
        setInboundPassConfigured(updated.inboundPasswordConfigured);
      } else if (mode === "site" && scopeId) {
        const updated = await updateSiteTicketEmailConfig(scopeId, payload);
        setTicketEmail(updated.effective.ticketEmail);
        setInbound(updated.effective.inbound);
        setInboundUserConfigured(updated.inboundUsernameConfigured);
        setInboundPassConfigured(updated.inboundPasswordConfigured);
      } else {
        const updated = await updateServerTicketEmailConfig(payload);
        setTicketEmail(updated.ticketEmail);
        setInbound(updated.inbound);
        setInboundUserConfigured(updated.inboundUsernameConfigured);
        setInboundPassConfigured(updated.inboundPasswordConfigured);
      }
      setInboundUsername("");
      setInboundPassword("");
      setMessage({ kind: "ok", text: "Configurações de chamados por e-mail salvas com sucesso." });
    } catch (err) {
      const detail = err instanceof Error && err.message ? err.message : "Falha ao salvar as configurações.";
      setMessage({ kind: "err", text: detail });
    } finally {
      setSaving(false);
    }
  }

  async function handleTestImap() {
    if (!inbound) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testImapConnection({
        host: inbound.host ?? "",
        port: inbound.port,
        useSsl: inbound.useSsl,
        mailboxFolder: inbound.mailboxFolder,
        username: inboundUsername.trim() || undefined,
        password: inboundPassword || undefined,
        clientId: mode === "client" ? scopeId : undefined,
        siteId: mode === "site" ? scopeId : undefined,
      });
      setTestResult({
        ok: res.ok,
        text: res.ok ? res.message ?? "Conexão IMAP validada." : res.error ?? "Falha na conexão IMAP.",
      });
    } catch (err) {
      const detail = err instanceof Error && err.message ? err.message : "Erro ao testar conexão IMAP.";
      setTestResult({ ok: false, text: detail });
    } finally {
      setTesting(false);
    }
  }

  async function handlePreviewAiSummary() {
    if (!ticketEmail) return;
    setPreviewingAi(true);
    setAiPreview(null);
    try {
      const res = await previewOutboundAiSummary({
        customPrompt: ticketEmail.aiOutboundSummaryPrompt ?? undefined,
        siteId: mode === "site" ? scopeId : undefined,
      });
      setAiPreview({
        ok: res.ok,
        text: res.ok ? res.summary ?? "" : res.error ?? "Não foi possível gerar o preview.",
        actionRequired: res.actionRequired,
      });
    } catch (err) {
      const detail = err instanceof Error && err.message ? err.message : "Erro ao testar prompt de resumo.";
      setAiPreview({ ok: false, text: detail });
    } finally {
      setPreviewingAi(false);
    }
  }

  if (loading) {
    return bare ? (
      <p className="text-xs text-muted">Carregando políticas de e-mail de chamados...</p>
    ) : (
      <Card>
        <CardHeader title="Chamados por E-mail, Link Seguro e Recebimento IMAP" subtitle="Carregando..." />
      </Card>
    );
  }

  if (loadError || !ticketEmail || !inbound) {
    const errContent = (
      <div className="space-y-3 p-4 pt-0 text-xs">
        <p className="text-red-500">{loadError ?? "Não foi possível carregar as configurações."}</p>
        <p className="text-muted">
          Verifique se a API foi atualizada/reiniciada com a migration M329 aplicada e se o seu usuário possui permissão de configuração.
        </p>
        <Button type="button" variant="secondary" onClick={() => void loadAll()}>
          Tentar novamente
        </Button>
      </div>
    );
    return bare ? (
      errContent
    ) : (
      <Card>
        <CardHeader
          title="Chamados por E-mail, Link Seguro e Recebimento IMAP"
          subtitle="Falha ao carregar configurações"
        />
        {errContent}
      </Card>
    );
  }

  const content = (
    <div className={bare ? "space-y-6 text-sm" : "space-y-6 p-4 pt-0 text-sm"}>
        {/* 1. Outbound */}
        <section className="space-y-3 rounded-lg border border-border p-4">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">1. Envio ao Solicitante (Outbound)</h3>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={ticketEmail.notifyRequesterEnabled}
                onChange={(e) => setTicketEmail({ ...ticketEmail, notifyRequesterEnabled: e.target.checked })}
              />
              Habilitar notificações por e-mail
            </label>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <label className="space-y-1">
              <span className="text-xs text-muted">Gatilho de envio</span>
              <select
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                value={ticketEmail.triggerScope}
                onChange={(e) =>
                  setTicketEmail({ ...ticketEmail, triggerScope: Number(e.target.value) as TicketEmailTriggerScope })
                }
              >
                <option value={2}>Inteligente: sem Agent ou sem atividade recente</option>
                <option value={1}>Apenas chamados sem Agent vinculado</option>
                <option value={3}>Sempre (todos os chamados com solicitante cadastrado)</option>
                <option value={0}>Nunca</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-xs text-muted">Conteúdo do e-mail</span>
              <select
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                value={ticketEmail.contentMode}
                onChange={(e) =>
                  setTicketEmail({ ...ticketEmail, contentMode: Number(e.target.value) as TicketEmailContentMode })
                }
              >
                <option value={0}>Apenas aviso de atualização + link (mais privado)</option>
                <option value={1}>Conteúdo completo da atualização</option>
                <option value={2}>Resumo gerado por IA (prompt configurável)</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-xs text-muted">Cadência de entrega</span>
              <select
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                value={ticketEmail.deliveryMode}
                onChange={(e) =>
                  setTicketEmail({ ...ticketEmail, deliveryMode: Number(e.target.value) as TicketEmailDeliveryMode })
                }
              >
                <option value={1}>Agrupar por inatividade (Debounce / Digest)</option>
                <option value={0}>Enviar imediatamente a cada atualização</option>
              </select>
            </label>

            {ticketEmail.triggerScope === 2 && (
              <label className="space-y-1">
                <span className="text-xs text-muted">Inatividade do usuário no Agent (min)</span>
                <Input
                  type="number"
                  min={1}
                  max={240}
                  value={ticketEmail.smartFallbackQuietMinutes}
                  onChange={(e) =>
                    setTicketEmail({ ...ticketEmail, smartFallbackQuietMinutes: Number(e.target.value) || 15 })
                  }
                />
              </label>
            )}
          </div>

          {ticketEmail.deliveryMode === 1 && (
            <div className="grid gap-3 rounded-md bg-muted/30 p-3 md:grid-cols-3">
              <label className="space-y-1">
                <span className="text-xs text-muted">Janela de silêncio (min)</span>
                <Input
                  type="number"
                  min={1}
                  max={60}
                  value={ticketEmail.digestQuietWindowMinutes}
                  onChange={(e) =>
                    setTicketEmail({ ...ticketEmail, digestQuietWindowMinutes: Number(e.target.value) || 5 })
                  }
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-muted">Atraso máximo (min)</span>
                <Input
                  type="number"
                  min={ticketEmail.digestQuietWindowMinutes}
                  max={180}
                  value={ticketEmail.digestMaxDelayMinutes}
                  onChange={(e) =>
                    setTicketEmail({ ...ticketEmail, digestMaxDelayMinutes: Number(e.target.value) || 20 })
                  }
                />
              </label>
              <div className="flex flex-col justify-center gap-1 text-xs">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={ticketEmail.suppressDigestIfRequesterInteracted}
                    onChange={(e) =>
                      setTicketEmail({ ...ticketEmail, suppressDigestIfRequesterInteracted: e.target.checked })
                    }
                  />
                  Cancelar se o solicitante interagir
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={ticketEmail.bypassDigestOnCreated}
                    onChange={(e) => setTicketEmail({ ...ticketEmail, bypassDigestOnCreated: e.target.checked })}
                  />
                  Envio imediato na abertura
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={ticketEmail.bypassDigestOnClosed}
                    onChange={(e) => setTicketEmail({ ...ticketEmail, bypassDigestOnClosed: e.target.checked })}
                  />
                  Envio imediato no encerramento
                </label>
              </div>
            </div>
          )}

          {ticketEmail.contentMode === 0 && ticketEmail.linkMode === 0 && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-400">
              Atenção: o modo <strong>Apenas aviso + link</strong> está selecionado, mas o <strong>Link de Acompanhamento</strong> abaixo está desabilitado. Habilite <em>Portal do Cliente</em> ou <em>Link Seguro</em> para incluir o link no e-mail.
            </div>
          )}

          {ticketEmail.contentMode === 2 && (
            <div className="space-y-2 rounded-md border border-border bg-muted/20 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold">Prompt do Resumo (LLM)</span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={previewingAi}
                    className="text-xs font-medium text-primary hover:underline disabled:opacity-50"
                    onClick={() => void handlePreviewAiSummary()}
                  >
                    {previewingAi ? "Gerando preview..." : "Testar prompt (Preview)"}
                  </button>
                  <button
                    type="button"
                    className="text-xs text-muted hover:text-foreground hover:underline"
                    onClick={() => setTicketEmail({ ...ticketEmail, aiOutboundSummaryPrompt: defaultPrompt })}
                  >
                    Restaurar padrão
                  </button>
                </div>
              </div>
              {aiPreview && (
                <div
                  className={`rounded-md border p-2.5 text-xs ${
                    aiPreview.ok
                      ? "border-emerald-500/30 bg-emerald-500/10 text-foreground"
                      : "border-red-500/30 bg-red-500/10 text-red-500"
                  }`}
                >
                  <div className="mb-1 font-semibold">
                    {aiPreview.ok ? "Preview do resumo (exemplo de chamado):" : "Preview indisponível:"}
                  </div>
                  <div className="whitespace-pre-wrap">{aiPreview.text}</div>
                  {aiPreview.ok && aiPreview.actionRequired && (
                    <div className="mt-1 font-medium text-amber-600 dark:text-amber-400">
                      Sinalizado como: ação solicitada ao usuário.
                    </div>
                  )}
                </div>
              )}
              <textarea
                rows={4}
                maxLength={2000}
                className="w-full rounded-md border border-border bg-background p-2 text-xs"
                placeholder={defaultPrompt}
                value={ticketEmail.aiOutboundSummaryPrompt ?? ""}
                onChange={(e) => setTicketEmail({ ...ticketEmail, aiOutboundSummaryPrompt: e.target.value })}
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <label className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={ticketEmail.aiSummaryIncludePrivateLink}
                    onChange={(e) =>
                      setTicketEmail({ ...ticketEmail, aiSummaryIncludePrivateLink: e.target.checked })
                    }
                  />
                  Incluir link privado/seguro do chamado junto ao resumo
                </label>
                <span className="text-muted">
                  {(ticketEmail.aiOutboundSummaryPrompt ?? "").length}/2000 caracteres · Notas internas nunca são enviadas à IA.
                </span>
                <label className="flex items-center gap-2">
                  Fallback se IA indisponível/bloqueada:
                  <select
                    className="rounded border border-border bg-background px-2 py-1"
                    value={ticketEmail.aiSummaryFallbackMode}
                    onChange={(e) =>
                      setTicketEmail({
                        ...ticketEmail,
                        aiSummaryFallbackMode: Number(e.target.value) as TicketEmailAiSummaryFallback,
                      })
                    }
                  >
                    <option value={0}>Apenas aviso + link</option>
                    <option value={1}>Conteúdo completo</option>
                  </select>
                </label>
              </div>
            </div>
          )}
        </section>

        {/* 2. Link de revisão */}
        <section className="space-y-3 rounded-lg border border-border p-4">
          <h3 className="font-semibold">2. Link de Acompanhamento e Evolução</h3>
          <div className="grid gap-3 md:grid-cols-3">
            <label className="space-y-1">
              <span className="text-xs text-muted">Modo do link no e-mail</span>
              <select
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                value={ticketEmail.linkMode}
                onChange={(e) =>
                  setTicketEmail({ ...ticketEmail, linkMode: Number(e.target.value) as TicketEmailLinkMode })
                }
              >
                <option value={0}>Desabilitado</option>
                <option value={1}>Portal do Cliente (exige SSO/login)</option>
                <option value={2}>Link Seguro (Magic Link com OTP opcional)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted">URL pública base (opcional — automática se vazio)</span>
              {(() => {
                const isBrowserLocal =
                  window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
                const isDetectedLocal =
                  Boolean(detectedUrl) && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(detectedUrl ?? "");
                const effectiveDetectedUrl =
                  !detectedUrl || (!isBrowserLocal && isDetectedLocal) ? window.location.origin : detectedUrl;
                const effectiveSource =
                  !detectedUrl || (!isBrowserLocal && isDetectedLocal) ? "request_origin" : detectedUrlSource;
                return (
                  <>
                    <Input
                      placeholder={effectiveDetectedUrl}
                      value={ticketEmail.publicBaseUrl ?? ""}
                      onChange={(e) => setTicketEmail({ ...ticketEmail, publicBaseUrl: e.target.value })}
                    />
                    <span className="block text-[11px] text-muted">
                      {ticketEmail.publicBaseUrl?.trim()
                        ? "Usando URL customizada informada acima."
                        : `Detectada automaticamente (${
                            effectiveSource === "client_custom_domain"
                              ? "domínio customizado SSO/Portal do cliente"
                              : effectiveSource === "portal_wildcard"
                                ? "subdomínio Portal do cliente"
                                : effectiveSource === "portal_config"
                                  ? "URL configurada do Portal"
                                  : "origem do painel"
                          }): ${effectiveDetectedUrl}`}
                    </span>
                  </>
                );
              })()}
            </label>
            {ticketEmail.linkMode === 2 && (
              <label className="space-y-1">
                <span className="text-xs text-muted">Validade do link (dias)</span>
                <Input
                  type="number"
                  min={1}
                  max={90}
                  value={ticketEmail.magicLinkTtlDays}
                  onChange={(e) => setTicketEmail({ ...ticketEmail, magicLinkTtlDays: Number(e.target.value) || 7 })}
                />
              </label>
            )}
          </div>
          {ticketEmail.linkMode === 2 && (
            <div className="flex flex-wrap gap-4 text-xs">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={ticketEmail.magicLinkRequireOtp}
                  onChange={(e) => setTicketEmail({ ...ticketEmail, magicLinkRequireOtp: e.target.checked })}
                />
                Exigir código OTP por e-mail
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={ticketEmail.magicLinkAllowComment}
                  onChange={(e) => setTicketEmail({ ...ticketEmail, magicLinkAllowComment: e.target.checked })}
                />
                Permitir comentários
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={ticketEmail.magicLinkAllowAttachments}
                  onChange={(e) => setTicketEmail({ ...ticketEmail, magicLinkAllowAttachments: e.target.checked })}
                />
                Permitir envio de anexos
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={ticketEmail.magicLinkAllowReopen}
                  onChange={(e) => setTicketEmail({ ...ticketEmail, magicLinkAllowReopen: e.target.checked })}
                />
                Permitir reabrir chamado encerrado
              </label>
            </div>
          )}
        </section>

        {/* 3. Inbound IMAP + Anexos + IA */}
        <section className="space-y-3 rounded-lg border border-border p-4">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">3. Recebimento por E-mail (IMAP) & Análise por IA</h3>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={ticketEmail.inboundReplyEnabled}
                onChange={(e) => {
                  const enabled = e.target.checked;
                  setTicketEmail({ ...ticketEmail, inboundReplyEnabled: enabled });
                  setInbound({ ...inbound, enabled });
                }}
              />
              Importar respostas de usuários cadastrados
            </label>
          </div>

          <div className="rounded-md border border-border bg-muted/20 p-3 space-y-2 text-xs">
            <label className="flex items-center gap-2 font-medium">
              <input
                type="checkbox"
                checked={inbound.usePrimaryEmailCredentials}
                onChange={(e) => setInbound({ ...inbound, usePrimaryEmailCredentials: e.target.checked })}
              />
              Usar a mesma conta de e-mail cadastrada acima (SMTP geral)
            </label>
            {inbound.usePrimaryEmailCredentials && (
              <p className="text-muted">
                {primarySummary?.fromAddress || primarySummary?.smtpHost
                  ? `Reutilizando conta ${primarySummary.fromAddress ?? "(usuário SMTP)"} · Reply-To: ${primarySummary.replyTo ?? "padrão"} · Host IMAP sugerido: ${primarySummary.derivedImapHost ?? "informe abaixo"}`
                  : "Reutilizará usuário, senha e Reply-To do cadastro geral de E-mail/SMTP acima assim que configurado."}
              </p>
            )}
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <label className="space-y-1">
              <span className="text-xs text-muted">
                Host IMAP {inbound.usePrimaryEmailCredentials ? "(automático se vazio)" : ""}
              </span>
              <Input
                placeholder={primarySummary?.derivedImapHost ?? "imap.seuprovedor.com.br"}
                value={inbound.host ?? ""}
                onChange={(e) => setInbound({ ...inbound, host: e.target.value })}
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted">Porta</span>
              <Input
                type="number"
                value={inbound.port}
                onChange={(e) => setInbound({ ...inbound, port: Number(e.target.value) || 993 })}
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted">Pasta monitorada</span>
              <Input
                value={inbound.mailboxFolder}
                onChange={(e) => setInbound({ ...inbound, mailboxFolder: e.target.value })}
              />
            </label>

            {!inbound.usePrimaryEmailCredentials && (
              <>
                <label className="space-y-1">
                  <span className="text-xs text-muted">Endereço Reply-To</span>
                  <Input
                    placeholder="suporte@suaempresa.com.br"
                    value={inbound.replyToAddress ?? ""}
                    onChange={(e) => setInbound({ ...inbound, replyToAddress: e.target.value })}
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-muted">
                    Usuário IMAP {inboundUserConfigured ? "(configurado)" : ""}
                  </span>
                  <Input
                    autoComplete="off"
                    placeholder={inboundUserConfigured ? "Manter usuário salvo" : "suporte@suaempresa.com.br"}
                    value={inboundUsername}
                    onChange={(e) => setInboundUsername(e.target.value)}
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-muted">
                    Senha IMAP {inboundPassConfigured ? "(configurada)" : ""}
                  </span>
                  <Input
                    type="password"
                    autoComplete="new-password"
                    placeholder={inboundPassConfigured ? "••••••••" : "Senha ou senha de app"}
                    value={inboundPassword}
                    onChange={(e) => setInboundPassword(e.target.value)}
                  />
                </label>
              </>
            )}
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <label className="space-y-1">
              <span className="text-xs text-muted">Quem pode responder (sempre exige usuário cadastrado)</span>
              <select
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                value={ticketEmail.inboundSenderPolicy}
                onChange={(e) =>
                  setTicketEmail({
                    ...ticketEmail,
                    inboundSenderPolicy: Number(e.target.value) as TicketEmailInboundSenderPolicy,
                  })
                }
              >
                <option value={0}>Somente solicitante, watchers ou técnico responsável</option>
                <option value={1}>Qualquer usuário cadastrado ativo do mesmo cliente</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted">Análise por IA na importação</span>
              <select
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                value={ticketEmail.aiImportMode}
                onChange={(e) =>
                  setTicketEmail({ ...ticketEmail, aiImportMode: Number(e.target.value) as TicketEmailAiImportMode })
                }
              >
                <option value={0}>Desligada (importação determinística)</option>
                <option value={1}>Enriquecer com nota interna (EnrichOnly)</option>
                <option value={2}>Limpar texto + enriquecer (preserva original)</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap gap-4 text-xs">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={inbound.useSsl}
                onChange={(e) => setInbound({ ...inbound, useSsl: e.target.checked })}
              />
              Usar SSL/TLS
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={inbound.useSubAddressing}
                onChange={(e) => setInbound({ ...inbound, useSubAddressing: e.target.checked })}
              />
              Sub-addressing assinado (+tkt-...)
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={ticketEmail.inboundAllowAttachments}
                onChange={(e) => setTicketEmail({ ...ticketEmail, inboundAllowAttachments: e.target.checked })}
              />
              Importar anexos do e-mail
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={ticketEmail.inboundReopenOnReplyIfClosed}
                onChange={(e) => setTicketEmail({ ...ticketEmail, inboundReopenOnReplyIfClosed: e.target.checked })}
              />
              Reabrir chamado encerrado ao receber resposta
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={ticketEmail.aiBlockOnPromptInjection}
                onChange={(e) => setTicketEmail({ ...ticketEmail, aiBlockOnPromptInjection: e.target.checked })}
              />
              Bloquear IA em suspeita de Prompt Injection (fail-closed)
            </label>
          </div>

          <div className="flex items-center gap-3">
            <Button type="button" variant="secondary" disabled={testing} onClick={handleTestImap}>
              {testing ? "Testando..." : "Testar conexão IMAP"}
            </Button>
            {testResult && (
              <span className={`text-xs ${testResult.ok ? "text-emerald-500" : "text-red-500"}`}>
                {testResult.text}
              </span>
            )}
          </div>
        </section>

        {/* Logs recentes */}
        {logs.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
              Últimos e-mails processados
            </h3>
            <div className="max-h-56 overflow-auto rounded-md border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/40 text-muted">
                  <tr>
                    <th className="p-2">Remetente</th>
                    <th className="p-2">Assunto</th>
                    <th className="p-2">Status</th>
                    <th className="p-2">Anexos</th>
                    <th className="p-2">IA / Segurança</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((item) => (
                    <tr key={item.id} className="border-t border-border">
                      <td className="p-2">{item.fromAddress}</td>
                      <td className="p-2 truncate max-w-[200px]">{item.subject ?? "—"}</td>
                      <td className="p-2">{STATUS_LABELS[item.status] ?? item.status}</td>
                      <td className="p-2">{item.attachmentsImported}/{item.attachmentsReceived}</td>
                      <td className="p-2">
                        {item.promptInjectionFlagged ? (
                          <span className="font-semibold text-amber-500">Alerta injection</span>
                        ) : item.aiAnalyzed ? (
                          <span className="text-emerald-500">Analisado</span>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <div className="flex items-center gap-3">
          <Button type="button" disabled={saving} onClick={handleSave}>
            {saving ? "Salvando..." : "Salvar políticas de chamados"}
          </Button>
          {message && (
            <span className={`text-xs ${message.kind === "ok" ? "text-emerald-500" : "text-red-500"}`}>
              {message.text}
            </span>
          )}
        </div>
      </div>
  );

  if (bare) {
    return content;
  }

  return (
    <Card>
      <CardHeader
        title="Chamados por E-mail, Link Seguro e Recebimento IMAP"
        subtitle="Controle o envio ao solicitante, agrupamento por inatividade, resumo com IA, link de acompanhamento e importação de respostas com proteção contra prompt injection."
      />
      {content}
    </Card>
  );
}
