import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import {
  createTicketUploadLink,
  listTicketUploadLinks,
  revokeTicketUploadLink,
  sendTicketUploadLinkEmail,
  setTicketUploadLinkDisabled,
  updateTicketUploadLink,
  type FileLinkPasscodeMode,
  type FileUploadLinkDto,
  type UpdateUploadLinkBody,
} from "@/api/files";
import { formatBytes } from "@/pages/public/PublicPortalLayout";
import { ConfirmDialog, Icon, Modal } from "@/components/ui";
import { LinkEmailAndPasscodeSection } from "@/components/files/LinkEmailAndPasscodeSection";

function toLocalDateTimeInput(date: Date): string {
  const copy = new Date(date.getTime());
  copy.setMinutes(copy.getMinutes() - copy.getTimezoneOffset());
  return copy.toISOString().slice(0, 16);
}

function defaultExpiryLocal(days = 7): string {
  return toLocalDateTimeInput(new Date(Date.now() + days * 24 * 60 * 60 * 1000));
}

function expiryOffsetLocal(hours: number): string {
  return toLocalDateTimeInput(new Date(Date.now() + hours * 60 * 60 * 1000));
}

function isoToLocalInput(iso?: string | null): string {
  if (!iso) return defaultExpiryLocal(7);
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return defaultExpiryLocal(7);
  return toLocalDateTimeInput(d);
}

function generatePin(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

const EXPIRY_PRESETS = [
  { label: "+24h", hours: 24 },
  { label: "+7 dias", hours: 24 * 7 },
  { label: "+30 dias", hours: 24 * 30 },
] as const;

export function TicketUploadLinksPanel({
  ticketId,
  defaultRecipientEmail,
}: {
  ticketId: string;
  defaultRecipientEmail?: string | null;
}) {
  const qc = useQueryClient();

  // Create modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [title, setTitle] = useState("Envio de arquivos para o chamado");
  const [description, setDescription] = useState("");
  const [expires, setExpires] = useState(() => defaultExpiryLocal(7));
  const [requirePasscode, setRequirePasscode] = useState(false);
  const [passcodeMode, setPasscodeMode] = useState<FileLinkPasscodeMode>(0);
  const [passcode, setPasscode] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [notifyByEmail, setNotifyByEmail] = useState(false);
  const [allowMultiple, setAllowMultiple] = useState(true);
  const [maxFiles, setMaxFiles] = useState("5");
  const [maxFileMb, setMaxFileMb] = useState("100");
  const [maxTotalMb, setMaxTotalMb] = useState("500");
  const [extensions, setExtensions] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Send email modal state
  const [emailTarget, setEmailTarget] = useState<FileUploadLinkDto | null>(null);
  const [emailInput, setEmailInput] = useState("");
  const [sendingEmail, setSendingEmail] = useState(false);

  // Edit modal state
  const [editingLink, setEditingLink] = useState<FileUploadLinkDto | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editExpires, setEditExpires] = useState("");
  const [editAllowMultiple, setEditAllowMultiple] = useState(true);
  const [editMaxFiles, setEditMaxFiles] = useState("5");
  const [editMaxFileMb, setEditMaxFileMb] = useState("100");
  const [editMaxTotalMb, setEditMaxTotalMb] = useState("500");
  const [editExtensions, setEditExtensions] = useState("");
  const [editRecipientEmail, setEditRecipientEmail] = useState("");
  const [editRequirePasscode, setEditRequirePasscode] = useState(false);
  const [editPasscodeMode, setEditPasscodeMode] = useState<FileLinkPasscodeMode>(0);
  const [editPasscode, setEditPasscode] = useState("");
  const [editNotifyOnSave, setEditNotifyOnSave] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // Revoke / toggle state
  const [revokeTarget, setRevokeTarget] = useState<FileUploadLinkDto | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const linksQuery = useQuery({
    queryKey: ["ticket-upload-links", ticketId],
    queryFn: () => listTicketUploadLinks(ticketId),
    enabled: Boolean(ticketId),
  });

  const buildUrl = (shortCode: string) =>
    `${window.location.origin}/download/upload/${shortCode}`;

  const copyLink = async (shortCode: string, pin?: string, successMsg = "Link de envio copiado!") => {
    const url = buildUrl(shortCode);
    const text = pin ? `${url}\nContra-senha: ${pin}` : url;
    try {
      await navigator.clipboard.writeText(text);
      toast.success(successMsg);
    } catch {
      toast.error("Não foi possível copiar automaticamente. Copie o link manualmente.");
    }
  };

  const openCreateModal = () => {
    const initialEmail = defaultRecipientEmail?.trim() ?? "";
    setTitle("Envio de arquivos para o chamado");
    setDescription("");
    setExpires(defaultExpiryLocal(7));
    setRecipientEmail(initialEmail);
    setNotifyByEmail(Boolean(initialEmail));
    setRequirePasscode(false);
    setPasscodeMode(initialEmail ? 1 : 0);
    setPasscode("");
    setAllowMultiple(true);
    setMaxFiles("5");
    setMaxFileMb("100");
    setMaxTotalMb("500");
    setExtensions("");
    setShowCreateModal(true);
  };

  const openEditModal = (link: FileUploadLinkDto) => {
    setEditingLink(link);
    setEditTitle(link.title);
    setEditDescription(link.description ?? "");
    setEditExpires(isoToLocalInput(link.expiresAtUtc));
    setEditAllowMultiple(link.allowMultiple);
    setEditMaxFiles(String(link.maxFiles));
    setEditMaxFileMb(String(Math.max(1, Math.round(link.maxFileSizeBytes / 1048576))));
    setEditMaxTotalMb(String(Math.max(1, Math.round(link.maxTotalSizeBytes / 1048576))));
    setEditExtensions((link.allowedExtensions || []).join(", "));
    setEditRecipientEmail(link.recipientEmail ?? defaultRecipientEmail?.trim() ?? "");
    setEditRequirePasscode(Boolean(link.requirePasscode));
    setEditPasscodeMode(link.passcodeMode ?? 0);
    setEditPasscode("");
    setEditNotifyOnSave(false);
  };

  const openSendEmailModal = (link: FileUploadLinkDto) => {
    setEmailTarget(link);
    setEmailInput(link.recipientEmail || defaultRecipientEmail?.trim() || "");
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = recipientEmail.trim();
    if (requirePasscode && passcodeMode === 1 && !cleanEmail) {
      toast.error("Informe o e-mail do destinatário para usar OTP por e-mail.");
      return;
    }

    setSubmitting(true);
    try {
      const staticPin = requirePasscode && passcodeMode === 0 ? passcode.trim() : undefined;
      const shouldNotify = Boolean(notifyByEmail && cleanEmail);
      const created = await createTicketUploadLink(ticketId, {
        title: title.trim() || "Envio de arquivos para o chamado",
        description: description.trim() || null,
        expiresAtUtc: new Date(expires).toISOString(),
        requirePasscode,
        passcode: staticPin || null,
        passcodeMode: requirePasscode ? passcodeMode : 0,
        recipientEmail: cleanEmail || null,
        notifyByEmail: shouldNotify,
        allowMultiple,
        maxFiles: Number(maxFiles) || 5,
        maxFileSizeBytes: (Number(maxFileMb) || 100) * 1024 * 1024,
        maxTotalSizeBytes: (Number(maxTotalMb) || 500) * 1024 * 1024,
        allowedExtensions: extensions.split(",").map((s) => s.trim()).filter(Boolean),
        notifyOnUpload: true,
      });

      setShowCreateModal(false);
      setPasscode("");
      qc.invalidateQueries({ queryKey: ["ticket-upload-links", ticketId] });
      await copyLink(created.shortCode, staticPin);

      if (shouldNotify) {
        if (created.emailNotificationSent === true) {
          toast.success(created.emailNotificationMessage || `E-mail enviado para ${cleanEmail}.`);
        } else if (created.emailNotificationSent === false) {
          toast.error(created.emailNotificationMessage || "Link criado, mas o envio de e-mail falhou.");
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar link de envio.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailTarget) return;
    const cleanEmail = emailInput.trim();
    if (!cleanEmail) {
      toast.error("Informe o e-mail do destinatário.");
      return;
    }

    setSendingEmail(true);
    try {
      const res = await sendTicketUploadLinkEmail(ticketId, emailTarget.id, cleanEmail);
      qc.invalidateQueries({ queryKey: ["ticket-upload-links", ticketId] });
      setEmailTarget(null);
      if (res.sent) {
        toast.success(res.message || `E-mail enviado para ${cleanEmail}.`);
      } else {
        toast.error(res.message || "Falha ao enviar e-mail.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao enviar e-mail.");
    } finally {
      setSendingEmail(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLink) return;

    const cleanEmail = editRecipientEmail.trim();
    if (editRequirePasscode && editPasscodeMode === 1 && !cleanEmail) {
      toast.error("Informe o e-mail do destinatário para usar OTP por e-mail.");
      return;
    }

    const newStaticPin =
      editRequirePasscode && editPasscodeMode === 0 && editPasscode.trim()
        ? editPasscode.trim()
        : undefined;

    const payload: UpdateUploadLinkBody = {
      title: editTitle.trim(),
      description: editDescription.trim() || null,
      expiresAtUtc: editExpires ? new Date(editExpires).toISOString() : undefined,
      allowMultiple: editAllowMultiple,
      maxFiles: editAllowMultiple ? Number(editMaxFiles) || 5 : 1,
      maxFileSizeBytes: (Number(editMaxFileMb) || 100) * 1024 * 1024,
      maxTotalSizeBytes: (Number(editMaxTotalMb) || 500) * 1024 * 1024,
      allowedExtensions: editExtensions.split(",").map((s) => s.trim()).filter(Boolean),
      recipientEmail: cleanEmail,
      requirePasscode: editRequirePasscode,
      passcodeMode: editRequirePasscode ? editPasscodeMode : 0,
      ...(newStaticPin ? { passcode: newStaticPin } : {}),
    };

    setSavingEdit(true);
    try {
      const updated = await updateTicketUploadLink(ticketId, editingLink.id, payload);
      qc.invalidateQueries({ queryKey: ["ticket-upload-links", ticketId] });
      setEditingLink(null);

      if (newStaticPin) {
        await copyLink(updated.shortCode, newStaticPin, "Link atualizado e nova contra-senha copiada!");
      } else {
        toast.success("Link de upload atualizado.");
      }

      if (editNotifyOnSave && cleanEmail && !updated.isRevoked && !updated.isDisabled) {
        try {
          const emailRes = await sendTicketUploadLinkEmail(ticketId, updated.id, cleanEmail);
          if (emailRes.sent) {
            toast.success(emailRes.message || `E-mail enviado para ${cleanEmail}.`);
          } else {
            toast.error(emailRes.message || "Falha ao enviar notificação por e-mail.");
          }
        } catch (emailErr) {
          toast.error(emailErr instanceof Error ? emailErr.message : "Erro ao enviar e-mail.");
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar link.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleDisabled = async (link: FileUploadLinkDto) => {
    const nextDisabled = !link.isDisabled;
    setTogglingId(link.id);
    try {
      await setTicketUploadLinkDisabled(ticketId, link.id, nextDisabled);
      qc.invalidateQueries({ queryKey: ["ticket-upload-links", ticketId] });
      toast.success(nextDisabled ? "Link desativado temporariamente." : "Link reativado.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao alterar status do link.");
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      await revokeTicketUploadLink(ticketId, revokeTarget.id);
      qc.invalidateQueries({ queryKey: ["ticket-upload-links", ticketId] });
      toast.success("Link revogado.");
      setRevokeTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao revogar link.");
    } finally {
      setRevoking(false);
    }
  };

  const links = linksQuery.data || [];

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold flex items-center gap-1.5">
            <Icon name="drive_folder_upload" size={18} className="text-blue-600" />
            <span>Receber arquivos de outro local (sem Agent)</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Gere um link temporário (com validade, contra-senha opcional e envio por e-mail) para o cliente enviar arquivos diretamente para este chamado.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium shrink-0"
        >
          <Icon name="link" size={15} />
          <span>Gerar link de envio</span>
        </button>
      </div>

      {links.length > 0 && (
        <div className="space-y-2 pt-1">
          {links.map((l) => {
            const isQuotaReached =
              l.uploadedFilesCount >= l.maxFiles ||
              l.uploadedTotalBytes >= l.maxTotalSizeBytes;
            const canSendEmail = !l.isRevoked && !l.isExpired && !l.isDisabled;
            const passcodeLabel = l.requirePasscode
              ? l.passcodeMode === 1
                ? " • OTP por e-mail (5 min)"
                : " • Senha fixa"
              : "";

            return (
              <div
                key={l.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium truncate">
                    {l.title}
                    {passcodeLabel}
                    {l.recipientEmail ? ` • ${l.recipientEmail}` : ""}
                  </div>
                  <div className="text-slate-500 font-mono truncate">
                    /download/upload/{l.shortCode} • {l.uploadedFilesCount}/{l.maxFiles} arq(s) ({formatBytes(l.uploadedTotalBytes)}) • Expira em{" "}
                    {new Date(l.expiresAtUtc).toLocaleString("pt-BR")}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                      l.isRevoked
                        ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
                        : l.isDisabled
                          ? "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          : l.isExpired
                            ? "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                            : isQuotaReached
                              ? "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                              : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                    }`}
                  >
                    {l.isRevoked
                      ? "Revogado"
                      : l.isDisabled
                        ? "Desativado"
                        : l.isExpired
                          ? "Expirado"
                          : isQuotaReached
                            ? "Cota atingida"
                            : "Ativo"}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyLink(l.shortCode)}
                    className="inline-flex items-center gap-1 text-blue-600 hover:underline font-medium"
                    title="Copiar link de envio"
                  >
                    <Icon name="content_copy" size={14} />
                    <span>Copiar</span>
                  </button>
                  {canSendEmail && (
                    <button
                      type="button"
                      onClick={() => openSendEmailModal(l)}
                      className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:underline font-medium"
                      title="Enviar ou reenviar link por e-mail"
                    >
                      <Icon name="send" size={14} />
                      <span>Enviar e-mail</span>
                    </button>
                  )}
                  {!l.isRevoked && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditModal(l)}
                        className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:underline font-medium"
                        title="Editar validade, limites ou contra-senha"
                      >
                        <Icon name="edit" size={14} />
                        <span>Editar</span>
                      </button>
                      <button
                        type="button"
                        disabled={togglingId === l.id}
                        onClick={() => handleToggleDisabled(l)}
                        className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 hover:underline disabled:opacity-50"
                        title={l.isDisabled ? "Reativar link" : "Pausar link temporariamente"}
                      >
                        <Icon name={l.isDisabled ? "play_arrow" : "power_settings_new"} size={14} />
                        <span>{l.isDisabled ? "Reativar" : "Desativar"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRevokeTarget(l)}
                        className="inline-flex items-center gap-1 text-red-600 hover:underline"
                        title="Revogar link permanentemente"
                      >
                        <Icon name="block" size={14} />
                        <span>Revogar</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal: Criar link */}
      <Modal
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        title="Gerar Link de Upload para o Chamado"
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleCreate} className="space-y-3 text-sm">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Título"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
            required
          />
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Instruções opcionais para o cliente..."
            rows={2}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
          />
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs text-slate-500">Válido até</label>
              <div className="flex items-center gap-1">
                {EXPIRY_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setExpires(expiryOffsetLocal(preset.hours))}
                    className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <input
              type="datetime-local"
              value={expires}
              onChange={(e) => setExpires(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
              required
            />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div>
              <label className="text-xs text-slate-500">Máx. arq.</label>
              <input
                type="number"
                min={1}
                value={maxFiles}
                onChange={(e) => setMaxFiles(e.target.value)}
                disabled={!allowMultiple}
                className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm disabled:opacity-50"
              />
            </div>
            <div>
              <label className="text-xs text-slate-500">Máx/arq MB</label>
              <input
                type="number"
                min={1}
                value={maxFileMb}
                onChange={(e) => setMaxFileMb(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
              />
            </div>
            <div>
              <label className="text-xs text-slate-500">Total MB</label>
              <input
                type="number"
                min={1}
                value={maxTotalMb}
                onChange={(e) => setMaxTotalMb(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
              />
            </div>
          </div>
          <input
            type="text"
            value={extensions}
            onChange={(e) => setExtensions(e.target.value)}
            placeholder="Extensões permitidas (ex.: .zip, .log, .pdf) — vazio = todas"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
          />
          <LinkEmailAndPasscodeSection
            recipientEmail={recipientEmail}
            onRecipientEmailChange={setRecipientEmail}
            notifyByEmail={notifyByEmail}
            onNotifyByEmailChange={setNotifyByEmail}
            requirePasscode={requirePasscode}
            onRequirePasscodeChange={setRequirePasscode}
            passcodeMode={passcodeMode}
            onPasscodeModeChange={setPasscodeMode}
            passcode={passcode}
            onPasscodeChange={setPasscode}
            onGeneratePasscode={() => setPasscode(generatePin())}
            extraToggle={
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={allowMultiple}
                  onChange={(e) => setAllowMultiple(e.target.checked)}
                />
                <span>Múltiplos arquivos</span>
              </label>
            }
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowCreateModal(false)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium disabled:opacity-50"
            >
              {submitting
                ? "Gerando..."
                : notifyByEmail && recipientEmail.trim()
                  ? "Criar, Enviar E-mail e Copiar"
                  : "Criar e Copiar Link"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Enviar link por e-mail */}
      <Modal
        open={Boolean(emailTarget)}
        onClose={() => setEmailTarget(null)}
        title="Enviar Link de Upload por E-mail"
        maxWidth="max-w-md"
      >
        {emailTarget && (
          <form onSubmit={handleSendEmail} className="space-y-3 text-sm">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-3 text-xs space-y-1">
              <div className="font-medium text-slate-800 dark:text-slate-100">{emailTarget.title}</div>
              <div className="font-mono text-slate-500 break-all">{buildUrl(emailTarget.shortCode)}</div>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">E-mail do destinatário</span>
              <input
                type="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="cliente@empresa.com.br"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
                required
              />
            </label>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {emailTarget.requirePasscode
                ? emailTarget.passcodeMode === 1
                  ? "Ao acessar o link, o destinatário receberá um código temporário (OTP) neste e-mail."
                  : "Este link exige contra-senha fixa. Caso necessário, informe a contra-senha separadamente ao destinatário."
                : "O destinatário receberá o link direto para envio dos arquivos."}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEmailTarget(null)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={sendingEmail}
                className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium disabled:opacity-50"
              >
                {sendingEmail ? "Enviando..." : "Enviar E-mail"}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: Editar link */}
      <Modal
        open={Boolean(editingLink)}
        onClose={() => setEditingLink(null)}
        title="Editar Link de Upload"
        maxWidth="max-w-lg"
      >
        {editingLink && (
          <form onSubmit={handleSaveEdit} className="space-y-3 text-sm">
            <label className="block space-y-1">
              <span className="text-xs text-slate-500">Título</span>
              <input
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
                required
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-slate-500">Instruções</span>
              <textarea
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                rows={2}
                placeholder="Instruções opcionais para o cliente..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
              />
            </label>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs text-slate-500">Válido até</label>
                <div className="flex items-center gap-1">
                  {EXPIRY_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setEditExpires(expiryOffsetLocal(preset.hours))}
                      className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="datetime-local"
                value={editExpires}
                onChange={(e) => setEditExpires(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
                required
              />
              {editingLink.isExpired && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400">
                  Este link está expirado. Escolha uma nova data futura ou use um atalho acima para reativá-lo.
                </p>
              )}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div>
                <label className="text-xs text-slate-500">Máx. arq.</label>
                <input
                  type="number"
                  min={1}
                  value={editMaxFiles}
                  onChange={(e) => setEditMaxFiles(e.target.value)}
                  disabled={!editAllowMultiple}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm disabled:opacity-50"
                />
              </div>
              <div>
                <label className="text-xs text-slate-500">Máx/arq MB</label>
                <input
                  type="number"
                  min={1}
                  value={editMaxFileMb}
                  onChange={(e) => setEditMaxFileMb(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
                />
              </div>
              <div>
                <label className="text-xs text-slate-500">Total MB</label>
                <input
                  type="number"
                  min={1}
                  value={editMaxTotalMb}
                  onChange={(e) => setEditMaxTotalMb(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
                />
              </div>
            </div>
            <input
              type="text"
              value={editExtensions}
              onChange={(e) => setEditExtensions(e.target.value)}
              placeholder="Extensões permitidas (ex.: .zip, .log, .pdf) — vazio = todas"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
            />
            <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 p-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  E-mail do destinatário (opcional)
                </span>
                <input
                  type="email"
                  value={editRecipientEmail}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEditRecipientEmail(val);
                    if (!val.trim() && editNotifyOnSave) setEditNotifyOnSave(false);
                  }}
                  placeholder="cliente@empresa.com.br"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </label>

              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editAllowMultiple}
                    onChange={(e) => setEditAllowMultiple(e.target.checked)}
                  />
                  <span>Múltiplos arquivos</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editRequirePasscode}
                    onChange={(e) => setEditRequirePasscode(e.target.checked)}
                  />
                  <span>Exigir contra-senha / código</span>
                </label>
              </div>

              {editRequirePasscode && (
                <div className="space-y-2 pt-1">
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 text-xs font-medium">
                    <button
                      type="button"
                      onClick={() => setEditPasscodeMode(1)}
                      className={`px-2.5 py-1.5 rounded-lg transition-colors ${
                        editPasscodeMode === 1
                          ? "bg-white dark:bg-slate-800 shadow text-blue-600 dark:text-blue-400"
                          : "text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      OTP por e-mail (5 min)
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditPasscodeMode(0)}
                      className={`px-2.5 py-1.5 rounded-lg transition-colors ${
                        editPasscodeMode === 0
                          ? "bg-white dark:bg-slate-800 shadow text-blue-600 dark:text-blue-400"
                          : "text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      Senha fixa
                    </button>
                  </div>
                  {editPasscodeMode === 0 ? (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={editPasscode}
                        onChange={(e) => setEditPasscode(e.target.value)}
                        placeholder={
                          editingLink.requirePasscode && editingLink.passcodeMode === 0
                            ? "Nova contra-senha (vazio = manter atual)"
                            : "Digite a nova contra-senha"
                        }
                        className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setEditPasscode(generatePin())}
                        className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium shrink-0"
                      >
                        Gerar
                      </button>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Ao abrir o link, a pessoa informará o e-mail e receberá um código de 6 dígitos válido por 5 minutos.
                    </p>
                  )}
                </div>
              )}

              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={editNotifyOnSave}
                  disabled={!editRecipientEmail.trim() || editingLink.isDisabled}
                  onChange={(e) => setEditNotifyOnSave(e.target.checked)}
                />
                <span className={!editRecipientEmail.trim() || editingLink.isDisabled ? "text-slate-400" : ""}>
                  Enviar notificação por e-mail ao salvar
                </span>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingLink(null)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium disabled:opacity-50"
              >
                {savingEdit ? "Salvando..." : "Salvar alterações"}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Confirmação de revogação */}
      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title="Revogar link de envio"
        confirmLabel="Revogar"
        tone="danger"
        isLoading={revoking}
        message={
          revokeTarget
            ? `O link "${revokeTarget.title}" será revogado e deixará de funcionar imediatamente. Esta ação não pode ser desfeita — para pausar temporariamente, use Desativar.`
            : ""
        }
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => void handleConfirmRevoke()}
      />
    </div>
  );
}
