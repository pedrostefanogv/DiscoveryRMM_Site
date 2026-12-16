import { useCallback, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { api } from "@/api/client";
import {
  createManagedFolder,
  createShareLink,
  createUploadLink,
  deleteManagedFile,
  deleteManagedFolder,
  getFileHubStats,
  getManagedFileDownloadUrl,
  listFileAccessLogs,
  listManagedFiles,
  listManagedFolders,
  listShareLinks,
  listUploadLinks,
  revokeShareLink,
  revokeUploadLink,
  sendUploadLinkEmail,
  setShareLinkDisabled,
  setUploadLinkDisabled,
  updateManagedFile,
  updateManagedFolder,
  updateShareLink,
  updateUploadLink,
  uploadManagedFile,
  type FileLinkPasscodeMode,
  type FileScope,
  type FileShareLinkDto,
  type FileUploadLinkDto,
  type FileVisibility,
  type ManagedFileDto,
  type ManagedFileFolderDto,
  type UpdateShareLinkBody,
  type UpdateUploadLinkBody,
} from "@/api/files";
import { formatBytes } from "@/pages/public/PublicPortalLayout";
import { Icon } from "@/components/ui/Icon";
import { MobileFilterDrawer } from "@/components/ui";
import { useIsBelowSm } from "@/hooks/useMediaQuery";
import {
  FILE_ACTION_BTN,
  FILE_ACTION_BTN_PRIMARY,
} from "@/components/files/fileActionStyles";
import { ticketsApi } from "@/api/tickets";
import { FileIcon } from "@/modules/remote-files/fileIcons";
import { ConfirmDialog, ContextMenu, Modal, type ContextMenuItem } from "@/components/ui";
import { LinkEmailAndPasscodeSection } from "@/components/files/LinkEmailAndPasscodeSection";

type HubTab = "files" | "shares" | "uploads" | "logs";

/** Nome do parâmetro de URL que guarda a aba ativa. */
const TAB_PARAM = "tab";

/** Aba padrão — é também a que OMITIMOS da URL (ver writeTabToParams). */
const DEFAULT_HUB_TAB: HubTab = "files";

/**
 * Normaliza o valor de ?tab= para uma aba válida. Ausência do parâmetro (ou lixo,
 * ou uma aba removida numa versão futura) cai no padrão em vez de quebrar a tela.
 */
function normalizeHubTab(value: string | null | undefined): HubTab {
  switch ((value || "").trim().toLowerCase()) {
    case "shares":
      return "shares";
    case "uploads":
      return "uploads";
    case "logs":
      return "logs";
    case "files":
    default:
      return DEFAULT_HUB_TAB;
  }
}

/**
 * Aplica a aba numa cópia dos search params, PRESERVANDO o resto (pasta, busca,
 * escopo...): trocar de aba não pode descartar o contexto em que o usuário estava.
 * "files" é OMITIDA da URL para mantê-la legível — a ausência do parâmetro já
 * significa a aba padrão (é o que normalizeHubTab faz).
 */
function writeTabToParams(params: URLSearchParams, tab: HubTab): URLSearchParams {
  const next = new URLSearchParams(params);
  if (tab === DEFAULT_HUB_TAB) {
    next.delete(TAB_PARAM);
  } else {
    next.set(TAB_PARAM, tab);
  }
  return next;
}

/** Modo de exibição da listagem de arquivos. */
type FilesViewMode = "list" | "grid";

/** Chave do localStorage que lembra o modo escolhido entre visitas. */
const FILES_VIEW_MODE_KEY = "discovery.files.viewMode";

/**
 * Quantos eventos de auditoria pedimos ao servidor ao abrir o modal de detalhes.
 * Alto de propósito: o backend corta com .Take(limit) sobre TODOS os logs (não por
 * arquivo), então um limite pequeno esconderia eventos do arquivo aberto. O teto do
 * servidor é 500 (clamp 1..500).
 */
const AUDIT_FETCH_LIMIT = 200;

/** Quantos eventos exibimos no modal, para ele não ficar gigante. */
const AUDIT_VISIBLE_LIMIT = 20;

/**
 * Normaliza um valor arbitrário (localStorage adulterado, chave antiga) em um modo
 * válido. Qualquer coisa diferente de "grid" cai no padrão, para nunca propagarmos
 * lixo para a tela.
 */
function normalizeFilesViewMode(value: unknown): FilesViewMode {
  return typeof value === "string" && value.trim().toLowerCase() === "grid" ? "grid" : "list";
}

/**
 * Lê o modo salvo. O acesso ao localStorage fica dentro de try/catch de propósito:
 * em navegação privada, com storage bloqueado por política ou em iframe de terceiros,
 * só o acesso à propriedade já lança SecurityError. Uma preferência de exibição nunca
 * pode derrubar o render da página.
 */
function readFilesViewMode(): FilesViewMode {
  try {
    return normalizeFilesViewMode(window.localStorage.getItem(FILES_VIEW_MODE_KEY));
  } catch {
    return "list";
  }
}

/** Grava o modo; falha de escrita (cota/private mode) é silenciosa e inofensiva. */
function writeFilesViewMode(mode: FilesViewMode): void {
  try {
    window.localStorage.setItem(FILES_VIEW_MODE_KEY, mode);
  } catch {
    // Sem persistência: a alternância continua valendo só nesta sessão.
  }
}

/**
 * Rótulos pt-BR dos eventos de auditoria (`eventType` cru na API).
 *
 * O mapa é um ACRÉSCIMO, nunca um filtro: `accessLogEventLabel` devolve o valor cru
 * quando o evento não está aqui. Isso é deliberado — o backend registra eventos novos
 * em paralelo (folder_created/updated/deleted, file_uploaded/updated/deleted, limpeza
 * por TTL) e um evento desconhecido precisa APARECER na tela (legível, com o
 * identificador cru) em vez de sumir ou virar "desconhecido".
 */
const ACCESS_LOG_EVENT_LABELS: Record<string, string> = {
  // Downloads
  agent_download: "Download pelo Agent",
  public_download: "Download público",
  share_download: "Download por link de compartilhamento",
  // Links de compartilhamento
  share_link_created: "Link de compartilhamento criado",
  share_link_revoked: "Link de compartilhamento revogado",
  share_passcode_fail: "Senha incorreta no link de compartilhamento",
  // Links de upload (File Drop)
  upload_link_created: "Link de upload criado",
  upload_link_revoked: "Link de upload revogado",
  upload_completed: "Upload concluído",
  upload_rejected: "Upload recusado",
  upload_passcode_fail: "Senha incorreta no link de upload",
  // Pastas (backend em ampliação — task-24)
  folder_created: "Pasta criada",
  folder_updated: "Pasta atualizada",
  folder_deleted: "Pasta excluída",
  // Arquivos (backend em ampliação — task-24)
  file_created: "Arquivo criado",
  file_uploaded: "Arquivo enviado",
  file_updated: "Arquivo atualizado",
  file_deleted: "Arquivo excluído",
  file_downloaded: "Arquivo baixado",
  // Limpeza automática por retenção (TTL)
  retention_cleanup: "Limpeza por retenção (TTL)",
  ttl_cleanup: "Limpeza por retenção (TTL)",
};

/**
 * Texto legível de um `eventType`. FALLBACK = valor cru (nunca vazio, nunca "—"),
 * para que um evento novo do backend continue visível para o operador.
 */
export function accessLogEventLabel(eventType?: string | null): string {
  const raw = (eventType || "").trim();
  if (!raw) return "—";
  return ACCESS_LOG_EVENT_LABELS[raw] || raw;
}

/**
 * Rótulos de `FileSource` (0|1 — ver src/api/files.ts). Sem isto o modal exibia
 * "Origem: 0" para o operador. Mesma regra do eventType: FALLBACK para o valor cru,
 * porque a API pode passar a devolver uma origem nova (ex.: 2) antes do frontend
 * conhecer o rótulo — melhor mostrar "2" do que sumir com o campo.
 */
const FILE_SOURCE_LABELS: Record<number, string> = {
  0: "Upload administrativo",
  1: "Link de upload",
};

/** Rótulo legível da origem do arquivo; fallback = valor cru. */
export function fileSourceLabel(source?: number | null): string {
  if (source === null || source === undefined) return "—";
  return FILE_SOURCE_LABELS[source] ?? String(source);
}

/** Lista de rótulo/valor do modal de LINK (mesmo visual do DetailsField). */
function LinkDetailsFields({ rows }: { rows: [string, string, boolean?][] }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
      {rows.map(([label, value, mono]) => (
        <div key={label} className="min-w-0">
          <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
          <dd className={`mt-1 break-words ${mono ? "font-mono text-xs" : ""}`}>{value}</dd>
        </div>
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Status e filtros dos LINKS (shares/uploads)                                 */
/* -------------------------------------------------------------------------- */

/** Filtro de status aplicado às abas de links. "all" = sem filtro. */
export type LinkStatusFilter = "all" | "active" | "expired" | "revoked" | "inactive";

export const LINK_STATUS_FILTERS: { value: LinkStatusFilter; label: string; emptyMessage: string }[] = [
  { value: "all", label: "Todos", emptyMessage: "Nenhum link cadastrado." },
  { value: "active", label: "Ativos", emptyMessage: "Nenhum link ativo." },
  { value: "expired", label: "Expirados", emptyMessage: "Nenhum link expirado." },
  { value: "revoked", label: "Revogados", emptyMessage: "Nenhum link revogado." },
  { value: "inactive", label: "Desativados", emptyMessage: "Nenhum link desativado." },
];

/**
 * Status efetivo de um link. A ORDEM importa e espelha a precedência do servidor:
 * revogado vence expirado (um link revogado continua revogado depois de vencer), e
 * desativado (isActive === false) é um estado temporário distinto dos dois.
 *
 * `isActive` é opcional porque o campo só existe depois da task-31; quando vier
 * ausente o link é tratado como ativo (comportamento anterior).
 */
export function linkStatus(link: {
  isRevoked?: boolean;
  isExpired?: boolean;
  isActive?: boolean;
}): Exclude<LinkStatusFilter, "all"> {
  if (link.isRevoked) return "revoked";
  if (link.isExpired) return "expired";
  if (link.isActive === false) return "inactive";
  return "active";
}

const LINK_STATUS_LABELS: Record<Exclude<LinkStatusFilter, "all">, string> = {
  active: "Ativo",
  expired: "Expirado",
  revoked: "Revogado",
  inactive: "Desativado",
};

/** Texto do status; fallback para o valor cru se surgir um estado novo. */
export function linkStatusLabel(status: string): string {
  return LINK_STATUS_LABELS[status as Exclude<LinkStatusFilter, "all">] ?? status;
}

/** Aplica o filtro de status + a busca por título/shortCode sobre a lista de links. */
export function filterLinks<T extends { title?: string | null; shortCode?: string | null; isRevoked?: boolean; isExpired?: boolean; isActive?: boolean }>(
  links: T[],
  status: LinkStatusFilter,
  search: string,
): T[] {
  const term = search.trim().toLowerCase();
  return links.filter((link) => {
    if (status !== "all" && linkStatus(link) !== status) return false;
    if (!term) return true;
    const haystack = `${link.title || ""} ${link.shortCode || ""}`.toLowerCase();
    return haystack.includes(term);
  });
}

interface ClientItem {
  id: string;
  name: string;
}

interface SiteItem {
  id: string;
  name: string;
  clientId: string;
}

const SCOPE_LABELS: Record<FileScope, string> = {
  0: "Global",
  1: "Cliente",
  2: "Site",
};

const VISIBILITY_LABELS: Record<FileVisibility, string> = {
  0: "Privado",
  1: "Somente Agent",
  2: "Público (/download + Agent)",
  3: "Somente Página Web (/download)",
};

function isWebPublicVisibility(vis: FileVisibility): boolean {
  return vis === 2 || vis === 3;
}

function getVisibilityRowBorder(vis: FileVisibility): string {
  if (vis === 2) return "border-l-4 border-l-emerald-500";
  if (vis === 3) return "border-l-4 border-l-teal-500";
  if (vis === 1) return "border-l-4 border-l-blue-500";
  return "border-l-4 border-l-slate-400 dark:border-l-slate-600";
}

function getFolderIconColor(vis: FileVisibility): string {
  if (vis === 2) return "text-emerald-500";
  if (vis === 3) return "text-teal-500";
  if (vis === 1) return "text-blue-500";
  return "text-slate-500";
}

function renderVisibilityBadge(vis: FileVisibility) {
  if (vis === 2) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70">
        <Icon name="download" size={12} />
        <span>Público (/download + Agent)</span>
      </span>
    );
  }
  if (vis === 3) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-teal-100 text-teal-800 border border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800/70">
        <Icon name="download" size={12} />
        <span>Somente Página Web</span>
      </span>
    );
  }
  if (vis === 1) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-100 text-blue-800 border border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/70">
        <span>Somente Agent</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-200/80 text-slate-800 border border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700">
      <Icon name="lock" size={12} />
      <span>Privado</span>
    </span>
  );
}

/** Rótulo + valor dentro do modal de detalhes (evita repetir <dt>/<dd> 20 vezes). */
function DetailsField({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className={`mt-1 break-words ${mono ? "font-mono text-xs" : ""}`}>{value}</dd>
    </div>
  );
}

function generateRandomPasscode(length = 10): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

const UPLOAD_FILE_TYPE_PRESETS: { label: string; extensions: string[]; mimes: string[] }[] = [
  { label: "Imagens", extensions: [".png", ".jpg", ".jpeg", ".webp", ".gif"], mimes: ["image/*"] },
  { label: "PDF", extensions: [".pdf"], mimes: ["application/pdf"] },
  {
    label: "Documentos Office",
    extensions: [".doc", ".docx", ".xls", ".xlsx", ".csv", ".txt"],
    mimes: [
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.ms-excel",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "text/csv",
      "text/plain",
    ],
  },
  { label: "Compactados", extensions: [".zip", ".7z", ".rar", ".tar", ".gz"], mimes: ["application/zip", "application/x-7z-compressed", "application/gzip"] },
  { label: "Logs / Diagnóstico", extensions: [".log", ".txt", ".json", ".xml", ".evtx", ".dmp"], mimes: ["text/plain", "application/json", "application/xml"] },
  { label: "Instaladores", extensions: [".exe", ".msi", ".msix"], mimes: ["application/x-msdownload", "application/x-msi"] },
];

function defaultExpiryLocal(days = 7): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

/** Converte ISO em valor de <input type="datetime-local"> (hora local). */
function isoToLocalInput(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

/**
 * Modal de EDIÇÃO de um link de compartilhamento.
 *
 * Reusa o Modal do projeto. Os campos são exatamente os do FileShareLinkDto — não
 * inventamos nenhum. A senha NUNCA é carregada da API (ela não é devolvida): o campo
 * só serve para DEFINIR uma nova senha, por isso é opcional e vem vazio.
 */
function ShareLinkEditModal({
  link,
  saving,
  onClose,
  onSave,
}: {
  link: FileShareLinkDto | null;
  saving: boolean;
  onClose: () => void;
  onSave: (id: string, body: UpdateShareLinkBody) => void;
}) {
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [expires, setExpires] = useState("");
  const [maxDownloads, setMaxDownloads] = useState("");
  const [requirePasscode, setRequirePasscode] = useState(false);
  const [passcodeMode, setPasscodeMode] = useState<FileLinkPasscodeMode>(0);
  const [passcode, setPasscode] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");

  // Recarrega os campos sempre que OUTRO link é aberto.
  const key = link?.id ?? null;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  if (key !== loadedKey) {
    setLoadedKey(key);
    setTitle(link?.title ?? "");
    setMessage(link?.message ?? "");
    setExpires(isoToLocalInput(link?.expiresAtUtc));
    setMaxDownloads(link?.maxDownloads ? String(link.maxDownloads) : "");
    setRequirePasscode(Boolean(link?.requirePasscode));
    setPasscodeMode(link?.passcodeMode ?? 0);
    setRecipientEmail(link?.recipientEmail ?? "");
    setPasscode("");
  }

  return (
    <Modal open={Boolean(link)} onClose={onClose} title="Editar link de download">
      {link && (
        <form
          className="space-y-3 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            onSave(link.id, {
              title: title.trim(),
              message: message.trim() || null,
              expiresAtUtc: expires ? new Date(expires).toISOString() : undefined,
              maxDownloads: maxDownloads ? Number(maxDownloads) : null,
              recipientEmail: recipientEmail.trim() || "",
              requirePasscode,
              passcodeMode: requirePasscode ? passcodeMode : 0,
              // Só envia senha quando o usuário digitou uma nova.
              ...(passcode.trim() ? { passcode: passcode.trim() } : {}),
            });
          }}
        >
          <label className="block">
            <span className="text-xs text-slate-500 dark:text-slate-400">Título</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
              required
            />
          </label>
          <label className="block">
            <span className="text-xs text-slate-500 dark:text-slate-400">Mensagem</span>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={3}
              className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
            />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs text-slate-500 dark:text-slate-400">Expira em</span>
              <input
                type="datetime-local"
                value={expires}
                onChange={(e) => setExpires(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
              />
            </label>
            <label className="block">
              <span className="text-xs text-slate-500 dark:text-slate-400">Máx. downloads</span>
              <input
                type="number"
                min={1}
                value={maxDownloads}
                onChange={(e) => setMaxDownloads(e.target.value)}
                placeholder="Ilimitado"
                className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
              />
            </label>
          </div>
          <label className="block">
            <span className="text-xs text-slate-500 dark:text-slate-400">E-mail do destinatário (opcional)</span>
            <input
              type="email"
              value={recipientEmail}
              onChange={(e) => setRecipientEmail(e.target.value)}
              placeholder="cliente@empresa.com.br"
              className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
            />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={requirePasscode} onChange={(e) => setRequirePasscode(e.target.checked)} />
            <span>Exigir contra-senha / código</span>
          </label>
          {requirePasscode && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setPasscodeMode(1)}
                  className={`px-2.5 py-1.5 rounded-lg ${passcodeMode === 1 ? "bg-white dark:bg-slate-900 shadow text-blue-600" : "text-slate-500"}`}
                >
                  OTP por e-mail (5 min)
                </button>
                <button
                  type="button"
                  onClick={() => setPasscodeMode(0)}
                  className={`px-2.5 py-1.5 rounded-lg ${passcodeMode === 0 ? "bg-white dark:bg-slate-900 shadow text-blue-600" : "text-slate-500"}`}
                >
                  Senha fixa
                </button>
              </div>
              {passcodeMode === 0 && (
                <label className="block">
                  <span className="text-xs text-slate-500 dark:text-slate-400">Nova senha (deixe vazio para manter)</span>
                  <input
                    type="password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                  />
                </label>
              )}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className={FILE_ACTION_BTN}>
              Cancelar
            </button>
            <button type="submit" disabled={saving} className={FILE_ACTION_BTN_PRIMARY}>
              {saving ? "Salvando..." : "Salvar"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/** Modal de EDIÇÃO de um link de upload — mesmos princípios do de share. */
function UploadLinkEditModal({
  link,
  saving,
  onClose,
  onSave,
}: {
  link: FileUploadLinkDto | null;
  saving: boolean;
  onClose: () => void;
  onSave: (
    id: string,
    body: UpdateUploadLinkBody,
    options?: {
      notifyByEmail?: boolean;
      recipientEmail?: string;
      newPasscode?: string;
      shortCode?: string;
    },
  ) => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [expires, setExpires] = useState("");
  const [allowMultiple, setAllowMultiple] = useState(true);
  const [maxFiles, setMaxFiles] = useState("10");
  const [maxFileMb, setMaxFileMb] = useState("100");
  const [maxTotalMb, setMaxTotalMb] = useState("500");
  const [extensions, setExtensions] = useState("");
  const [retentionDays, setRetentionDays] = useState("");
  const [notifyOnUpload, setNotifyOnUpload] = useState(true);
  const [requirePasscode, setRequirePasscode] = useState(false);
  const [passcodeMode, setPasscodeMode] = useState<FileLinkPasscodeMode>(0);
  const [passcode, setPasscode] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [notifyOnSave, setNotifyOnSave] = useState(false);

  const key = link?.id ?? null;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  if (key !== loadedKey) {
    setLoadedKey(key);
    setTitle(link?.title ?? "");
    setDescription(link?.description ?? "");
    setExpires(isoToLocalInput(link?.expiresAtUtc));
    setAllowMultiple(link?.allowMultiple ?? true);
    setMaxFiles(String(link?.maxFiles ?? 10));
    setMaxFileMb(String(Math.round((link?.maxFileSizeBytes ?? 104857600) / 1048576)));
    setMaxTotalMb(String(Math.round((link?.maxTotalSizeBytes ?? 524288000) / 1048576)));
    setExtensions((link?.allowedExtensions || []).join(", "));
    setRetentionDays(link?.fileRetentionDays ? String(link.fileRetentionDays) : "");
    setNotifyOnUpload(link?.notifyOnUpload ?? true);
    setRequirePasscode(Boolean(link?.requirePasscode));
    setPasscodeMode(link?.passcodeMode ?? 0);
    setRecipientEmail(link?.recipientEmail ?? "");
    setPasscode("");
    setNotifyOnSave(false);
  }

  return (
    <Modal open={Boolean(link)} onClose={onClose} title="Editar link de upload" maxWidth="max-w-2xl">
      {link && (
        <form
          className="space-y-3 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            const cleanEmail = recipientEmail.trim();
            const newPin = requirePasscode && passcodeMode === 0 && passcode.trim() ? passcode.trim() : undefined;
            onSave(
              link.id,
              {
                title: title.trim(),
                description: description.trim() || null,
                expiresAtUtc: expires ? new Date(expires).toISOString() : undefined,
                allowMultiple,
                maxFiles: Number(maxFiles) || 1,
                maxFileSizeBytes: (Number(maxFileMb) || 100) * 1024 * 1024,
                maxTotalSizeBytes: (Number(maxTotalMb) || 500) * 1024 * 1024,
                allowedExtensions: extensions.split(",").map((s) => s.trim()).filter(Boolean),
                fileRetentionDays: retentionDays ? Number(retentionDays) : null,
                notifyOnUpload,
                recipientEmail: cleanEmail,
                requirePasscode,
                passcodeMode: requirePasscode ? passcodeMode : 0,
                ...(newPin ? { passcode: newPin } : {}),
              },
              {
                notifyByEmail: Boolean(notifyOnSave && cleanEmail && !link.isDisabled && !link.isRevoked),
                recipientEmail: cleanEmail,
                newPasscode: newPin,
                shortCode: link.shortCode,
              },
            );
          }}
        >
          <label className="block">
            <span className="text-xs text-slate-500 dark:text-slate-400">Título</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" required />
          </label>
          <label className="block">
            <span className="text-xs text-slate-500 dark:text-slate-400">Descrição</span>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs text-slate-500 dark:text-slate-400">Expira em</span>
              <input type="datetime-local" value={expires} onChange={(e) => setExpires(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
            </label>
            <label className="block">
              <span className="text-xs text-slate-500 dark:text-slate-400">Máx. arquivos</span>
              <input type="number" min={1} value={maxFiles} onChange={(e) => setMaxFiles(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
            </label>
            <label className="block">
              <span className="text-xs text-slate-500 dark:text-slate-400">Máx. por arquivo (MB)</span>
              <input type="number" min={1} value={maxFileMb} onChange={(e) => setMaxFileMb(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
            </label>
            <label className="block">
              <span className="text-xs text-slate-500 dark:text-slate-400">Máx. total (MB)</span>
              <input type="number" min={1} value={maxTotalMb} onChange={(e) => setMaxTotalMb(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
            </label>
            <label className="block">
              <span className="text-xs text-slate-500 dark:text-slate-400">Extensões permitidas</span>
              <input value={extensions} onChange={(e) => setExtensions(e.target.value)} placeholder=".pdf, .zip" className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
            </label>
            <label className="block">
              <span className="text-xs text-slate-500 dark:text-slate-400">Retenção (dias)</span>
              <input type="number" min={1} value={retentionDays} onChange={(e) => setRetentionDays(e.target.value)} placeholder="Sem expurgo" className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
            </label>
          </div>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={allowMultiple} onChange={(e) => setAllowMultiple(e.target.checked)} />
            <span>Permitir múltiplos arquivos</span>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={notifyOnUpload} onChange={(e) => setNotifyOnUpload(e.target.checked)} />
            <span>Notificar a cada upload</span>
          </label>
          <label className="block">
            <span className="text-xs text-slate-500 dark:text-slate-400">E-mail do destinatário (opcional)</span>
            <input
              type="email"
              value={recipientEmail}
              onChange={(e) => setRecipientEmail(e.target.value)}
              placeholder="cliente@empresa.com.br"
              className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
            />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={requirePasscode} onChange={(e) => setRequirePasscode(e.target.checked)} />
            <span>Exigir contra-senha / código</span>
          </label>
          {requirePasscode && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setPasscodeMode(1)}
                  className={`px-2.5 py-1.5 rounded-lg ${passcodeMode === 1 ? "bg-white dark:bg-slate-900 shadow text-blue-600" : "text-slate-500"}`}
                >
                  OTP por e-mail (5 min)
                </button>
                <button
                  type="button"
                  onClick={() => setPasscodeMode(0)}
                  className={`px-2.5 py-1.5 rounded-lg ${passcodeMode === 0 ? "bg-white dark:bg-slate-900 shadow text-blue-600" : "text-slate-500"}`}
                >
                  Senha fixa
                </button>
              </div>
              {passcodeMode === 0 && (
                <div className="space-y-1">
                  <span className="text-xs text-slate-500 dark:text-slate-400">Nova contra-senha (deixe vazio para manter)</span>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      placeholder="Digite ou gere uma nova contra-senha"
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 font-mono text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setPasscode(generateRandomPasscode(10))}
                      className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium shrink-0"
                    >
                      Gerar
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={notifyOnSave}
              disabled={!recipientEmail.trim() || Boolean(link.isDisabled) || link.isRevoked}
              onChange={(e) => setNotifyOnSave(e.target.checked)}
            />
            <span className={!recipientEmail.trim() || Boolean(link.isDisabled) || link.isRevoked ? "text-slate-400" : ""}>
              Enviar notificação por e-mail ao salvar
            </span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className={FILE_ACTION_BTN}>
              Cancelar
            </button>
            <button type="submit" disabled={saving} className={FILE_ACTION_BTN_PRIMARY}>
              {saving ? "Salvando..." : "Salvar"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export default function FilesHubPage() {
  const qc = useQueryClient();
  /**
   * A ABA É DERIVADA DA URL — não existe useState para ela.
   *
   * Fonte única da verdade: ?tab=files|shares|uploads|logs. Com isto, F5 preserva a
   * aba e voltar/avançar do navegador troca de aba sem recarregar a página, de graça.
   * Manter um useState espelhado exigiria sincronizar nos dois sentidos (URL->estado
   * e estado->URL) e criaria estados divergentes — ex.: o botão "voltar" mudando a URL
   * sem que o estado acompanhasse.
   */
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = normalizeHubTab(searchParams.get(TAB_PARAM));

  /**
   * Troca de aba ESCREVENDO NA URL, com replace: false para o navegador criar uma
   * entrada de histórico — é isso que faz voltar/avançar funcionarem. Os demais
   * parâmetros (folder, busca...) são preservados a partir do estado atual.
   */
  const setTab = useCallback(
    (next: HubTab) => {
      setSearchParams((prev) => writeTabToParams(prev, next), { replace: false });
    },
    [setSearchParams],
  );
  const [currentFolder, setCurrentFolder] = useState("/");
  const [search, setSearch] = useState("");
  const isBelowSm = useIsBelowSm();
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [scopeFilter, setScopeFilter] = useState<string>("");
  const [visFilter, setVisFilter] = useState<string>("");
  // Link de upload cujos arquivos recebidos estão sendo exibidos na aba Arquivos
  // ("Ver arquivos" na aba de Links de Upload).
  const [linkFilter, setLinkFilter] = useState<{ id: string; title: string } | null>(null);
  // Modo de exibição. É estado à parte: alternar lista<->grade não toca em busca,
  // filtros, pasta atual, aba nem paginação.
  const [viewMode, setViewMode] = useState<FilesViewMode>(() => readFilesViewMode());
  // Menu de contexto (botão direito) — posição em coordenadas de viewport.
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null);
  // Menu do botão kebab. Guarda a âncora para devolver o foco ao fechar.
  const [menuAnchor, setMenuAnchor] = useState<{
    x: number;
    y: number;
    items: ContextMenuItem[];
    trigger: HTMLElement | null;
    /** Identidade do item dono do menu, para aria-expanded no kebab certo. */
    ownerId: string;
  } | null>(null);
  // Item cujo modal de detalhes/auditoria está aberto.
  const [detailsTarget, setDetailsTarget] = useState<
    { item: ManagedFileDto | ManagedFileFolderDto; isFolder: boolean } | null
  >(null);

  // Upload modal state
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadName, setUploadName] = useState("");
  const [uploadDesc, setUploadDesc] = useState("");
  const [uploadCategory, setUploadCategory] = useState("");
  const [uploadFolderPath, setUploadFolderPath] = useState("/");
  const [uploadScope, setUploadScope] = useState<FileScope>(0);
  const [uploadClientId, setUploadClientId] = useState("");
  const [uploadSiteId, setUploadSiteId] = useState("");
  const [uploadVisibility, setUploadVisibility] = useState<FileVisibility>(1);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Folder modals state
  const [showNewFolderModal, setShowNewFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderDesc, setNewFolderDesc] = useState("");
  const [newFolderScope, setNewFolderScope] = useState<FileScope>(0);
  const [newFolderClientId, setNewFolderClientId] = useState("");
  const [newFolderSiteId, setNewFolderSiteId] = useState("");
  const [newFolderVisibility, setNewFolderVisibility] = useState<FileVisibility>(2);

  const [editingFolder, setEditingFolder] = useState<ManagedFileFolderDto | null>(null);
  const [editFolderName, setEditFolderName] = useState("");
  const [editFolderDesc, setEditFolderDesc] = useState("");
  const [editFolderVisibility, setEditFolderVisibility] = useState<FileVisibility>(2);

  /* ---- LINKS (shares / uploads): filtros, menus, modais (task-32) ---- */
  // Filtro de status + busca das abas de links. Estado local (não vai para a URL):
  // a URL já carrega a ABA; um filtro efêmero de leitura não precisa de histórico,
  // e poluiria o ?tab= com parâmetros que o usuário não pediu para compartilhar.
  const [shareStatusFilter, setShareStatusFilter] = useState<LinkStatusFilter>("all");
  const [uploadStatusFilter, setUploadStatusFilter] = useState<LinkStatusFilter>("all");
  const [shareLinkSearch, setShareLinkSearch] = useState("");
  const [uploadLinkSearch, setUploadLinkSearch] = useState("");
  // Item cujo modal de DETALHES + auditoria está aberto.
  const [linkDetailsTarget, setLinkDetailsTarget] = useState<
    { kind: "share"; link: FileShareLinkDto } | { kind: "upload"; link: FileUploadLinkDto } | null
  >(null);
  // Item cujo modal de EDIÇÃO está aberto.
  const [editingShareLink, setEditingShareLink] = useState<FileShareLinkDto | null>(null);
  const [editingUploadLink, setEditingUploadLink] = useState<FileUploadLinkDto | null>(null);
  const [emailUploadLinkTarget, setEmailUploadLinkTarget] = useState<FileUploadLinkDto | null>(null);
  const [emailUploadInput, setEmailUploadInput] = useState("");
  const [sendingUploadEmail, setSendingUploadEmail] = useState(false);
  // Confirmação de revogação (destrutiva): guarda o alvo até o usuário confirmar.
  const [revokeTarget, setRevokeTarget] = useState<
    { kind: "share"; link: FileShareLinkDto } | { kind: "upload"; link: FileUploadLinkDto } | null
  >(null);
  const [linkSaving, setLinkSaving] = useState(false);

  // Edit/move file modal state
  const [editingFile, setEditingFile] = useState<ManagedFileDto | null>(null);
  const [editFileName, setEditFileName] = useState("");
  const [editFileCategory, setEditFileCategory] = useState("");
  const [editFileDesc, setEditFileDesc] = useState("");
  const [editFileFolderPath, setEditFileFolderPath] = useState("/");
  const [editFileVisibility, setEditFileVisibility] = useState<FileVisibility>(1);

  // Share link modal
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareMode, setShareMode] = useState<"folder" | "file">("folder");
  const [shareFolderPath, setShareFolderPath] = useState("");
  const [shareFolderScope, setShareFolderScope] = useState<FileScope | null>(null);
  const [shareClientId, setShareClientId] = useState<string | null>(null);
  const [shareSiteId, setShareSiteId] = useState<string | null>(null);
  const [shareFileFolderFilter, setShareFileFolderFilter] = useState("/");
  const [shareTitle, setShareTitle] = useState("");
  const [shareMessage, setShareMessage] = useState("");
  const [shareFileIds, setShareFileIds] = useState<string[]>([]);
  const [shareExpires, setShareExpires] = useState(() => defaultExpiryLocal(7));
  const [shareRequirePasscode, setShareRequirePasscode] = useState(false);
  const [sharePasscodeMode, setSharePasscodeMode] = useState<FileLinkPasscodeMode>(0);
  const [sharePasscode, setSharePasscode] = useState("");
  const [shareRecipientEmail, setShareRecipientEmail] = useState("");
  const [shareNotifyByEmail, setShareNotifyByEmail] = useState(false);
  const [shareMaxDownloads, setShareMaxDownloads] = useState("");

  // Upload link (File Drop) modal
  const [showUploadLinkModal, setShowUploadLinkModal] = useState(false);
  const [ulTitle, setUlTitle] = useState("");
  const [ulDesc, setUlDesc] = useState("");
  const [ulTargetFolder, setUlTargetFolder] = useState("/recebidos");
  const [ulClientId, setUlClientId] = useState("");
  const [ulSiteId, setUlSiteId] = useState("");
  const [ulTicketId, setUlTicketId] = useState("");
  const [ulExpires, setUlExpires] = useState(() => defaultExpiryLocal(7));
  const [ulRequirePasscode, setUlRequirePasscode] = useState(false);
  const [ulPasscodeMode, setUlPasscodeMode] = useState<FileLinkPasscodeMode>(0);
  const [ulPasscode, setUlPasscode] = useState("");
  const [ulRecipientEmail, setUlRecipientEmail] = useState("");
  const [ulNotifyByEmail, setUlNotifyByEmail] = useState(false);
  const [ulAllowMultiple, setUlAllowMultiple] = useState(true);
  const [ulMaxFiles, setUlMaxFiles] = useState("10");
  const [ulMaxFileMb, setUlMaxFileMb] = useState("100");
  const [ulMaxTotalMb, setUlMaxTotalMb] = useState("500");
  const [ulExtensions, setUlExtensions] = useState("");
  const [ulMimes, setUlMimes] = useState("");
  const [ulRetentionDays, setUlRetentionDays] = useState("30");

  const isSearching = search.trim().length > 0;
  const statsQuery = useQuery({ queryKey: ["files-stats"], queryFn: getFileHubStats });
  const filesQuery = useQuery({
    queryKey: ["managed-files", currentFolder, search, scopeFilter, visFilter, linkFilter?.id],
    queryFn: () =>
      listManagedFiles({
        // Com filtro de link ativo, pasta/busca não se aplicam: o objetivo é
        // ver TODOS os arquivos recebidos por aquele link.
        folderPath: linkFilter || isSearching ? undefined : currentFolder,
        search: linkFilter ? undefined : search || undefined,
        sourceUploadLinkId: linkFilter?.id,
        scope: scopeFilter !== "" ? (Number(scopeFilter) as FileScope) : undefined,
        visibility: visFilter !== "" ? (Number(visFilter) as FileVisibility) : undefined,
        pageSize: 100,
      }),
  });
  const foldersQuery = useQuery({
    queryKey: ["managed-folders", currentFolder, scopeFilter, visFilter],
    queryFn: () =>
      listManagedFolders({
        parentPath: currentFolder,
        scope: scopeFilter !== "" ? (Number(scopeFilter) as FileScope) : undefined,
        visibility: visFilter !== "" ? (Number(visFilter) as FileVisibility) : undefined,
      }),
    // Com o filtro de link ativo as pastas não são exibidas: evita a busca inútil.
    enabled: tab === "files" && !isSearching && !linkFilter,
  });
  const allFoldersQuery = useQuery({
    queryKey: ["managed-folders-all"],
    queryFn: () => listManagedFolders({ includeAll: true }),
    enabled: tab === "files" || showUploadModal || showNewFolderModal || showShareModal || Boolean(editingFile) || showUploadLinkModal,
  });
  const shareFilesQuery = useQuery({
    queryKey: ["managed-files-share-picker", shareFileFolderFilter],
    queryFn: () => listManagedFiles({ folderPath: shareFileFolderFilter || "/", pageSize: 200 }),
    enabled: showShareModal && shareMode === "file",
  });
  const ticketsQuery = useQuery({
    queryKey: ["tickets-for-upload-link", ulClientId],
    queryFn: () => ticketsApi.list({ limit: 50, clientId: ulClientId || undefined }),
    enabled: showUploadLinkModal,
  });
  const shareLinksQuery = useQuery({ queryKey: ["file-share-links"], queryFn: () => listShareLinks(), enabled: tab === "shares" });
  const uploadLinksQuery = useQuery({ queryKey: ["file-upload-links"], queryFn: () => listUploadLinks(), enabled: tab === "uploads" });
  const logsQuery = useQuery({ queryKey: ["file-access-logs"], queryFn: () => listFileAccessLogs(), enabled: tab === "logs" });

  const clientsQuery = useQuery({
    queryKey: ["clients-minimal-files"],
    queryFn: () => api.get<ClientItem[]>("/api/v1/clients"),
  });
  const sitesQuery = useQuery({
    queryKey: ["sites-minimal-files"],
    queryFn: () => api.get<SiteItem[]>("/api/v1/sites"),
  });

  const filteredUploadSites = (sitesQuery.data || []).filter((s) => !uploadClientId || s.clientId === uploadClientId);
  const filteredNewFolderSites = (sitesQuery.data || []).filter((s) => !newFolderClientId || s.clientId === newFolderClientId);
  const filteredUlSites = (sitesQuery.data || []).filter((s) => !ulClientId || s.clientId === ulClientId);

  const uniqueFolderPaths = Array.from(
    new Set(["/", ...(allFoldersQuery.data || []).map((f) => f.path)]),
  ).sort((a, b) => a.localeCompare(b));

  const nonPublicFolderPaths = Array.from(
    new Set(["/recebidos", ...(allFoldersQuery.data || []).filter((f) => !isWebPublicVisibility(f.visibility)).map((f) => f.path)]),
  ).sort((a, b) => a.localeCompare(b));

  const shareableFolders = (allFoldersQuery.data || []).filter((f) => f.path !== "/");

  const findFolderMeta = (path: string) =>
    (allFoldersQuery.data || []).find((f) => f.path.toLowerCase() === (path || "/").toLowerCase());

  const currentFolderMeta = currentFolder === "/" ? undefined : findFolderMeta(currentFolder);
  const selectedUploadFolder = uploadFolderPath === "/" ? undefined : findFolderMeta(uploadFolderPath);
  const selectedEditFileFolder = editFileFolderPath === "/" ? undefined : findFolderMeta(editFileFolderPath);

  const breadcrumbSegments = currentFolder === "/" ? [] : currentFolder.split("/").filter(Boolean);

  // "Ver arquivos": leva para a aba Arquivos já filtrada pelos arquivos que este
  // link de upload recebeu — sem precisar procurar na pasta de destino.
  const openUploadedFiles = (link: { id: string; title: string }) => {
    setLinkFilter({ id: link.id, title: link.title });
    setSearch("");
    setCurrentFolder("/");
    // Os arquivos recebidos por um link são Visibility=Private, no escopo do
    // link. Sem limpar os filtros da barra, um filtro de visibilidade/escopo
    // ativo esconderia exatamente os arquivos que o usuário pediu para ver.
    setScopeFilter("");
    setVisFilter("");
    setTab("files");
  };

  // Persistir é best-effort: se o localStorage recusar, o modo vale só nesta sessão.
  const changeViewMode = (mode: FilesViewMode) => {
    setViewMode(normalizeFilesViewMode(mode));
    writeFilesViewMode(mode);
  };

  const copyLink = async (path: string, passcode?: string) => {
    const fullUrl = `${window.location.origin}${path}`;
    const text = passcode ? `${fullUrl}\nCódigo/Senha: ${passcode}` : fullUrl;
    await navigator.clipboard.writeText(text);
    toast.success("Link copiado para a área de transferência!");
  };

  const openUploadModal = () => {
    const folderMeta = (allFoldersQuery.data || []).find(
      (f) => f.path.toLowerCase() === currentFolder.toLowerCase(),
    );
    setUploadFolderPath(currentFolder);
    if (folderMeta) {
      setUploadScope(folderMeta.scope);
      setUploadClientId(folderMeta.clientId || "");
      setUploadSiteId(folderMeta.siteId || "");
      setUploadVisibility(folderMeta.visibility);
    } else {
      setUploadScope(0);
      setUploadClientId("");
      setUploadSiteId("");
      setUploadVisibility(1);
    }
    setShowUploadModal(true);
  };

  const openNewFolderModal = () => {
    const folderMeta = (allFoldersQuery.data || []).find(
      (f) => f.path.toLowerCase() === currentFolder.toLowerCase(),
    );
    if (folderMeta) {
      setNewFolderScope(folderMeta.scope);
      setNewFolderClientId(folderMeta.clientId || "");
      setNewFolderSiteId(folderMeta.siteId || "");
      setNewFolderVisibility(folderMeta.visibility);
    } else {
      setNewFolderScope(0);
      setNewFolderClientId("");
      setNewFolderSiteId("");
      setNewFolderVisibility(2);
    }
    setShowNewFolderModal(true);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) {
      toast.error("Selecione um arquivo.");
      return;
    }
    try {
      setUploadProgress(0);
      await uploadManagedFile(
        uploadFile,
        {
          name: uploadName.trim() || uploadFile.name,
          description: uploadDesc.trim() || undefined,
          category: uploadCategory.trim() || undefined,
          folderPath: uploadFolderPath || "/",
          scope: uploadScope,
          clientId: uploadScope >= 1 ? uploadClientId : null,
          siteId: uploadScope === 2 ? uploadSiteId : null,
          visibility: selectedUploadFolder ? selectedUploadFolder.visibility : uploadVisibility,
        },
        setUploadProgress,
      );
      toast.success("Arquivo enviado para o S3!");
      setShowUploadModal(false);
      setUploadFile(null);
      setUploadName("");
      setUploadDesc("");
      setUploadProgress(null);
      qc.invalidateQueries({ queryKey: ["managed-files"] });
      qc.invalidateQueries({ queryKey: ["managed-folders"] });
      qc.invalidateQueries({ queryKey: ["managed-folders-all"] });
      qc.invalidateQueries({ queryKey: ["files-stats"] });
    } catch (err) {
      setUploadProgress(null);
      toast.error(err instanceof Error ? err.message : "Erro ao enviar arquivo.");
    }
  };

  const handleDownload = async (file: ManagedFileDto) => {
    try {
      const res = await getManagedFileDownloadUrl(file.id);
      window.open(res.downloadUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar link.");
    }
  };

  const handleDelete = async (file: ManagedFileDto) => {
    if (!window.confirm(`Excluir "${file.name}" do storage S3?`)) return;
    try {
      await deleteManagedFile(file.id);
      toast.success("Arquivo excluído.");
      qc.invalidateQueries({ queryKey: ["managed-files"] });
      qc.invalidateQueries({ queryKey: ["managed-folders"] });
      qc.invalidateQueries({ queryKey: ["files-stats"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao excluir.");
    }
  };

  const handleCreateFolderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) {
      toast.error("Informe o nome da pasta.");
      return;
    }
    try {
      await createManagedFolder({
        name: newFolderName.trim(),
        parentPath: currentFolder,
        description: newFolderDesc.trim() || null,
        scope: newFolderScope,
        clientId: newFolderScope >= 1 ? newFolderClientId || null : null,
        siteId: newFolderScope === 2 ? newFolderSiteId || null : null,
        visibility: currentFolderMeta ? currentFolderMeta.visibility : newFolderVisibility,
      });
      toast.success("Pasta criada!");
      setShowNewFolderModal(false);
      setNewFolderName("");
      setNewFolderDesc("");
      qc.invalidateQueries({ queryKey: ["managed-folders"] });
      qc.invalidateQueries({ queryKey: ["managed-folders-all"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao criar pasta.");
    }
  };

  const openEditFolderModal = (folder: ManagedFileFolderDto) => {
    setEditingFolder(folder);
    setEditFolderName(folder.name);
    setEditFolderDesc(folder.description || "");
    setEditFolderVisibility(folder.visibility);
  };

  const openShareForFile = (file: ManagedFileDto) => {
    setShareMode("file");
    setShareFolderPath("");
    setShareFolderScope(null);
    setShareClientId(file.clientId || null);
    setShareSiteId(file.siteId || null);
    setShareFileFolderFilter(file.folderPath || "/");
    setShareFileIds([file.id]);
    setShareTitle(`Download: ${file.name}`);
    setShowShareModal(true);
  };

  const openShareForFolder = (folder: ManagedFileFolderDto) => {
    setShareMode("folder");
    setShareFolderPath(folder.path);
    setShareFolderScope(folder.scope);
    setShareClientId(folder.clientId || null);
    setShareSiteId(folder.siteId || null);
    setShareFileIds([]);
    setShareTitle(`Pasta: ${folder.name}`);
    setShowShareModal(true);
  };

  const openGenericShareModal = () => {
    if (currentFolderMeta) {
      openShareForFolder(currentFolderMeta);
      return;
    }
    const firstFolder = shareableFolders[0];
    setShareMode("folder");
    setShareFolderPath(firstFolder?.path || "");
    setShareFolderScope(firstFolder ? firstFolder.scope : null);
    setShareClientId(firstFolder?.clientId || null);
    setShareSiteId(firstFolder?.siteId || null);
    setShareFileFolderFilter("/");
    setShareFileIds([]);
    setShareTitle(firstFolder ? `Pasta: ${firstFolder.name}` : "Arquivos Compartilhados");
    setShowShareModal(true);
  };

  const handleEditFolderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFolder) return;
    if (
      editingFolder.parentPath === "/" &&
      editFolderVisibility !== editingFolder.visibility &&
      !window.confirm(
        `Alterar a visibilidade da pasta "${editingFolder.name}" para "${VISIBILITY_LABELS[editFolderVisibility]}" será aplicado em cascata para todas as subpastas e arquivos dentro dela. Deseja continuar?`,
      )
    ) {
      return;
    }
    try {
      if (editingFolder.isVirtual) {
        await createManagedFolder({
          name: editFolderName.trim() || editingFolder.name,
          parentPath: editingFolder.parentPath,
          description: editFolderDesc.trim() || null,
          scope: editingFolder.scope,
          clientId: editingFolder.clientId || null,
          siteId: editingFolder.siteId || null,
          visibility: editFolderVisibility,
        });
      } else {
        await updateManagedFolder(editingFolder.id, {
          name: editFolderName.trim() || undefined,
          description: editFolderDesc.trim(),
          visibility: editingFolder.parentPath === "/" ? editFolderVisibility : undefined,
        });
      }
      toast.success("Pasta atualizada!");
      setEditingFolder(null);
      qc.invalidateQueries({ queryKey: ["managed-folders"] });
      qc.invalidateQueries({ queryKey: ["managed-folders-all"] });
      qc.invalidateQueries({ queryKey: ["managed-files"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar pasta.");
    }
  };

  const handleDeleteFolder = async (folder: ManagedFileFolderDto) => {
    const msg =
      folder.fileCount > 0 || folder.subfolderCount > 0
        ? `Excluir a pasta "${folder.name}"? Os ${folder.fileCount} arquivo(s) e subpastas serão movidos para a pasta pai.`
        : `Excluir a pasta vazia "${folder.name}"?`;
    if (!window.confirm(msg)) return;
    try {
      await deleteManagedFolder(folder.id, true);
      toast.success("Pasta excluída.");
      qc.invalidateQueries({ queryKey: ["managed-folders"] });
      qc.invalidateQueries({ queryKey: ["managed-folders-all"] });
      qc.invalidateQueries({ queryKey: ["managed-files"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao excluir pasta.");
    }
  };

  const openEditFileModal = (file: ManagedFileDto) => {
    setEditingFile(file);
    setEditFileName(file.name);
    setEditFileCategory(file.category || "");
    setEditFileDesc(file.description || "");
    setEditFileFolderPath(file.folderPath || "/");
    setEditFileVisibility(file.visibility);
  };

  const handleEditFileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFile) return;
    try {
      await updateManagedFile(editingFile.id, {
        name: editFileName.trim() || undefined,
        category: editFileCategory.trim(),
        description: editFileDesc.trim(),
        folderPath: editFileFolderPath || "/",
        visibility: selectedEditFileFolder ? selectedEditFileFolder.visibility : editFileVisibility,
      });
      toast.success("Arquivo atualizado!");
      setEditingFile(null);
      qc.invalidateQueries({ queryKey: ["managed-files"] });
      qc.invalidateQueries({ queryKey: ["managed-folders"] });
      qc.invalidateQueries({ queryKey: ["managed-folders-all"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar arquivo.");
    }
  };

  const handleCreateShareLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (shareMode === "folder" && !shareFolderPath) {
      toast.error("Selecione uma pasta específica para compartilhar.");
      return;
    }
    if (shareMode === "file" && shareFileIds.length === 0) {
      toast.error("Selecione ao menos um arquivo.");
      return;
    }
    const emailTrimmed = shareRecipientEmail.trim();
    if ((shareNotifyByEmail || (shareRequirePasscode && sharePasscodeMode === 1)) && !emailTrimmed) {
      toast.error("Informe o e-mail do destinatário para notificação ou OTP por e-mail.");
      return;
    }
    try {
      const created = await createShareLink({
        title: shareTitle.trim() || "Arquivos Compartilhados",
        message: shareMessage.trim() || null,
        clientId: shareClientId,
        siteId: shareSiteId,
        fileIds: shareMode === "file" ? shareFileIds : undefined,
        folderPath: shareMode === "folder" ? shareFolderPath : null,
        folderScope: shareMode === "folder" ? shareFolderScope : null,
        expiresAtUtc: new Date(shareExpires).toISOString(),
        requirePasscode: shareRequirePasscode,
        passcode: shareRequirePasscode && sharePasscodeMode === 0 ? sharePasscode.trim() : null,
        maxDownloads: shareMaxDownloads ? Number(shareMaxDownloads) : null,
        recipientEmail: emailTrimmed || null,
        notifyByEmail: shareNotifyByEmail,
        passcodeMode: shareRequirePasscode ? sharePasscodeMode : 0,
      });
      await copyLink(
        `/download/share/${created.shortCode}`,
        shareRequirePasscode && sharePasscodeMode === 0 ? sharePasscode.trim() : undefined,
      );
      if (created.emailNotificationMessage) {
        if (created.emailNotificationSent) toast.success(created.emailNotificationMessage);
        else toast(created.emailNotificationMessage, { icon: "⚠️" });
      }
      setShowShareModal(false);
      setShareTitle("");
      setShareMessage("");
      setShareFileIds([]);
      setSharePasscode("");
      setShareRecipientEmail("");
      setShareNotifyByEmail(false);
      setSharePasscodeMode(0);
      setTab("shares");
      qc.invalidateQueries({ queryKey: ["file-share-links"] });
      qc.invalidateQueries({ queryKey: ["files-stats"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao criar link.");
    }
  };

  const handleCreateUploadLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const emailTrimmed = ulRecipientEmail.trim();
    if ((ulNotifyByEmail || (ulRequirePasscode && ulPasscodeMode === 1)) && !emailTrimmed) {
      toast.error("Informe o e-mail do destinatário para notificação ou OTP por e-mail.");
      return;
    }
    try {
      const created = await createUploadLink({
        title: ulTitle.trim() || "Envio de Arquivos",
        description: ulDesc.trim() || null,
        clientId: ulClientId || null,
        siteId: ulSiteId || null,
        targetFolderPath: ulTargetFolder.trim() || "/recebidos",
        expiresAtUtc: new Date(ulExpires).toISOString(),
        requirePasscode: ulRequirePasscode,
        passcode: ulRequirePasscode && ulPasscodeMode === 0 ? ulPasscode.trim() : null,
        allowMultiple: ulAllowMultiple,
        maxFiles: Number(ulMaxFiles) || 10,
        maxFileSizeBytes: (Number(ulMaxFileMb) || 100) * 1024 * 1024,
        maxTotalSizeBytes: (Number(ulMaxTotalMb) || 500) * 1024 * 1024,
        allowedExtensions: ulExtensions.split(",").map((s) => s.trim()).filter(Boolean),
        allowedMimeTypes: ulMimes.split(",").map((s) => s.trim()).filter(Boolean),
        fileRetentionDays: ulRetentionDays ? Number(ulRetentionDays) : null,
        notifyOnUpload: true,
        ticketId: ulTicketId || null,
        recipientEmail: emailTrimmed || null,
        notifyByEmail: ulNotifyByEmail,
        passcodeMode: ulRequirePasscode ? ulPasscodeMode : 0,
      });
      await copyLink(
        `/download/upload/${created.shortCode}`,
        ulRequirePasscode && ulPasscodeMode === 0 ? ulPasscode.trim() : undefined,
      );
      if (created.emailNotificationMessage) {
        if (created.emailNotificationSent) toast.success(created.emailNotificationMessage);
        else toast(created.emailNotificationMessage, { icon: "⚠️" });
      }
      setShowUploadLinkModal(false);
      setUlTitle("");
      setUlDesc("");
      setUlTicketId("");
      setUlPasscode("");
      setUlRecipientEmail("");
      setUlNotifyByEmail(false);
      setUlPasscodeMode(0);
      setTab("uploads");
      qc.invalidateQueries({ queryKey: ["file-upload-links"] });
      qc.invalidateQueries({ queryKey: ["files-stats"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao criar link de upload.");
    }
  };

  /**
   * Botão de menu (kebab) — substitui a fileira de botões na coluna Ações e no rodapé
   * do card. Abre as MESMAS ações do menu de contexto, ancoradas no próprio botão.
   * Devolve o foco ao botão quando o menu fecha (o ContextMenu fecha no mousedown
   * externo e no Esc).
   */
  const renderKebab = (item: ManagedFileDto | ManagedFileFolderDto, isFolder: boolean) => (
    <button
      type="button"
      data-row-action=""
      aria-haspopup="menu"
      aria-expanded={menuAnchor?.ownerId === item.id}
      aria-label={`Ações de ${item.name}`}
      title="Ações"
      onClick={(e) => {
        e.stopPropagation();
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        setMenuAnchor({
          x: rect.right,
          y: rect.bottom + 4,
          items: itemActions(item, isFolder),
          trigger: e.currentTarget as HTMLElement,
          ownerId: item.id,
        });
      }}
      className="inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
    >
      <Icon name="more_vert" size={18} />
    </button>
  );

  /** Abre o menu de contexto no ponto do mouse. Só para itens da lista/card. */
  const handleItemContextMenu = (
    event: React.MouseEvent,
    item: ManagedFileDto | ManagedFileFolderDto,
    isFolder: boolean,
  ) => {
    // preventDefault APENAS aqui: o menu nativo (copiar/colar texto) continua valendo
    // em qualquer outro lugar da página.
    event.preventDefault();
    event.stopPropagation();
    setMenuAnchor(null);
    setContextMenu({ x: event.clientX, y: event.clientY, items: itemActions(item, isFolder) });
  };

  /**
   * FONTE ÚNICA da lista de ações de um item. Devolve itens no formato do ContextMenu
   * do projeto e é consumida pelo menu de contexto (botão direito), pelo botão de menu
   * (kebab) e pelo menu do card. Nenhuma ação é reimplementada por superfície.
   */
  const itemActions = (
    item: ManagedFileDto | ManagedFileFolderDto,
    isFolder: boolean,
  ): ContextMenuItem[] => {
    if (isFolder) {
      const folder = item as ManagedFileFolderDto;
      const items: ContextMenuItem[] = [];
      items.push({
        key: "open",
        label: "Abrir",
        icon: <Icon name="folder" size={16} />,
        onClick: () => setCurrentFolder(folder.path),
      });
      if (isWebPublicVisibility(folder.visibility)) {
        items.push({
          key: "link",
          label: "Copiar link /download",
          icon: <Icon name="link" size={16} />,
          onClick: () => void copyLink(`/download?folder=${encodeURIComponent(folder.path)}`),
        });
      }
      items.push({
        key: "share",
        label: "Compartilhar",
        icon: <Icon name="open_in_new" size={16} />,
        onClick: () => openShareForFolder(folder),
      });
      items.push({
        key: "details",
        label: "Detalhes e auditoria",
        icon: <Icon name="info" size={16} />,
        onClick: () => setDetailsTarget({ item: folder, isFolder: true }),
      });
      if (!folder.isVirtual || folder.parentPath === "/") {
        items.push({
          key: "edit",
          label: "Editar",
          icon: <Icon name="edit" size={16} />,
          separatorBefore: true,
          onClick: () => openEditFolderModal(folder),
        });
      }
      if (!folder.isVirtual) {
        items.push({
          key: "delete",
          label: "Excluir",
          icon: <Icon name="delete" size={16} />,
          danger: true,
          onClick: () => void handleDeleteFolder(folder),
        });
      }
      return items;
    }

    const file = item as ManagedFileDto;
    return [
      {
        key: "download",
        label: "Baixar",
        icon: <Icon name="download" size={16} />,
        onClick: () => void handleDownload(file),
      },
      {
        key: "share",
        label: "Compartilhar",
        icon: <Icon name="open_in_new" size={16} />,
        onClick: () => openShareForFile(file),
      },
      {
        key: "details",
        label: "Detalhes e auditoria",
        icon: <Icon name="info" size={16} />,
        onClick: () => setDetailsTarget({ item: file, isFolder: false }),
      },
      {
        key: "edit",
        label: "Editar/Mover",
        icon: <Icon name="edit" size={16} />,
        separatorBefore: true,
        onClick: () => openEditFileModal(file),
      },
      {
        key: "delete",
        label: "Excluir",
        icon: <Icon name="delete" size={16} />,
        danger: true,
        onClick: () => void handleDelete(file),
      },
    ];
  };

  /* ------------------------------------------------------------------------ */
  /* LINKS: ir para os arquivos, menus, edição, detalhes e desativar (task-32)  */
  /* ------------------------------------------------------------------------ */

  /**
   * Levar o operador aos ARQUIVOS de um link de compartilhamento.
   *
   * Um share tem DOIS formatos (ver FileShareLinkDto):
   *  - POR PASTA: `folderPath` preenchido -> a lista é dinâmica (tudo da pasta).
   *  - POR ARQUIVOS ESTÁTICOS: `files[]` -> não existe uma única pasta.
   *
   * Escolha: com folderPath, navegamos para a pasta na aba Arquivos (o caminho mais
   * direto e o que o usuário espera de "ir para os arquivos"). Sem folderPath, se
   * TODOS os arquivos do link estiverem na mesma pasta usamos essa pasta; se estiverem
   * espalhados, abrimos a aba Arquivos SEM filtro de pasta (não há pasta única que os
   * represente e filtrar por uma delas esconderia o resto) e avisamos o operador.
   * Filtrar arquivos por share link exigiria endpoint novo — não existe hoje.
   */
  const openShareFiles = (link: FileShareLinkDto) => {
    const folders = new Set(
      (link.files || [])
        .map((f) => f.folderPath)
        .filter((p): p is string => Boolean(p)),
    );
    const targetFolder =
      link.folderPath || (folders.size === 1 ? [...folders][0] : "/");

    setSearch("");
    setScopeFilter("");
    setVisFilter("");
    setLinkFilter(null);
    setCurrentFolder(targetFolder || "/");
    setTab("files");

    if (!link.folderPath && folders.size > 1) {
      toast(
        "Este link reúne arquivos de pastas diferentes: mostrando a raiz da aba Arquivos.",
        { icon: "ℹ️" },
      );
    }
  };

  /** Ações de um LINK DE COMPARTILHAMENTO — única fonte (kebab + botão direito). */
  const shareLinkActions = (link: FileShareLinkDto): ContextMenuItem[] => {
    const items: ContextMenuItem[] = [
      {
        key: "copy",
        label: "Copiar link",
        icon: <Icon name="link" size={16} />,
        onClick: () => void copyLink(`/download/share/${link.shortCode}`),
      },
    ];

    if (link.folderPath || (link.files || []).length > 0) {
      items.push({
        key: "open-files",
        label: "Ver arquivos",
        icon: <Icon name="folder" size={16} />,
        onClick: () => openShareFiles(link),
      });
    }

    items.push(
      {
        key: "details",
        label: "Detalhes e auditoria",
        icon: <Icon name="info" size={16} />,
        onClick: () => setLinkDetailsTarget({ kind: "share", link }),
      },
      {
        key: "edit",
        label: "Editar",
        icon: <Icon name="edit" size={16} />,
        separatorBefore: true,
        onClick: () => setEditingShareLink(link),
      },
    );

    if (!link.isRevoked) {
      items.push({
        key: "deactivate",
        // O rótulo é auto-suficiente ("Reativar"/"Desativar"). Sem `hint`: o
        // ContextMenu concatena o hint ao texto do botão, e o nome acessível virava
        // "Desativartemporário" para o leitor de tela.
        label: link.isActive === false ? "Reativar" : "Desativar",
        icon: <Icon name="block" size={16} />,
        onClick: () => void toggleShareLinkActive(link),
      });
    }

    if (!link.isRevoked) {
      items.push({
        key: "revoke",
        label: "Revogar",
        icon: <Icon name="delete" size={16} />,
        danger: true,
        separatorBefore: true,
        onClick: () => setRevokeTarget({ kind: "share", link }),
      });
    }

    return items;
  };

  /** Ações de um LINK DE UPLOAD — mesma estrutura, rótulos próprios. */
  const uploadLinkActions = (link: FileUploadLinkDto): ContextMenuItem[] => {
    const items: ContextMenuItem[] = [
      {
        key: "copy",
        label: "Copiar link",
        icon: <Icon name="link" size={16} />,
        onClick: () => void copyLink(`/download/upload/${link.shortCode}`),
      },
    ];

    if (link.uploadedFilesCount > 0) {
      items.push({
        key: "open-files",
        label: `Ver arquivos recebidos (${link.uploadedFilesCount})`,
        icon: <Icon name="folder" size={16} />,
        onClick: () => openUploadedFiles(link),
      });
    }

    items.push(
      {
        key: "details",
        label: "Detalhes e auditoria",
        icon: <Icon name="info" size={16} />,
        onClick: () => setLinkDetailsTarget({ kind: "upload", link }),
      },
      ...(!link.isRevoked && !link.isExpired && !link.isDisabled && link.isActive !== false
        ? [
            {
              key: "send-email",
              label: "Enviar por e-mail",
              icon: <Icon name="send" size={16} />,
              onClick: () => {
                setEmailUploadLinkTarget(link);
                setEmailUploadInput(link.recipientEmail ?? "");
              },
            },
          ]
        : []),
      {
        key: "edit",
        label: "Editar",
        icon: <Icon name="edit" size={16} />,
        separatorBefore: true,
        onClick: () => setEditingUploadLink(link),
      },
    );

    if (!link.isRevoked) {
      items.push({
        key: "deactivate",
        // Ver a nota em shareLinkActions: sem `hint` para não poluir o nome acessível.
        label: link.isActive === false ? "Reativar" : "Desativar",
        icon: <Icon name="block" size={16} />,
        onClick: () => void toggleUploadLinkActive(link),
      });
    }

    if (!link.isRevoked) {
      items.push({
        key: "revoke",
        label: "Revogar",
        icon: <Icon name="delete" size={16} />,
        danger: true,
        separatorBefore: true,
        onClick: () => setRevokeTarget({ kind: "upload", link }),
      });
    }

    return items;
  };

  /**
   * Desativar / REATIVAR (temporário, diferente de revogar/excluir).
   * O endpoint é da task-31; se ainda não existir, o erro chega tratado pela camada
   * de API (mensagem clara) e o toast mostra — a tela segue funcionando.
   */
  const toggleShareLinkActive = async (link: FileShareLinkDto) => {
    const nextDisabled = !link.isDisabled && link.isActive !== false;
    try {
      await setShareLinkDisabled(link.id, nextDisabled);
      qc.invalidateQueries({ queryKey: ["file-share-links"] });
      toast.success(nextDisabled ? "Link desativado. Você pode reativá-lo depois." : "Link reativado.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao alterar o link.");
    }
  };

  const toggleUploadLinkActive = async (link: FileUploadLinkDto) => {
    const nextDisabled = !link.isDisabled && link.isActive !== false;
    try {
      await setUploadLinkDisabled(link.id, nextDisabled);
      qc.invalidateQueries({ queryKey: ["file-upload-links"] });
      toast.success(nextDisabled ? "Link desativado. Você pode reativá-lo depois." : "Link reativado.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao alterar o link.");
    }
  };

  /**
   * Salva a edição de um link de compartilhamento. O endpoint é da task-31: se ainda
   * não existir, a camada de API traduz o 404/405 numa mensagem acionável e o toast
   * mostra — a tela continua funcionando.
   */
  const handleSaveShareLink = async (id: string, body: UpdateShareLinkBody) => {
    setLinkSaving(true);
    try {
      await updateShareLink(id, body);
      qc.invalidateQueries({ queryKey: ["file-share-links"] });
      setEditingShareLink(null);
      toast.success("Link atualizado.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar o link.");
    } finally {
      setLinkSaving(false);
    }
  };

  /** Salva a edição de um link de upload (mesmo tratamento de erro). */
  const handleSaveUploadLink = async (
    id: string,
    body: UpdateUploadLinkBody,
    options?: {
      notifyByEmail?: boolean;
      recipientEmail?: string;
      newPasscode?: string;
      shortCode?: string;
    },
  ) => {
    setLinkSaving(true);
    try {
      const updated = await updateUploadLink(id, body);
      qc.invalidateQueries({ queryKey: ["file-upload-links"] });
      setEditingUploadLink(null);

      if (options?.newPasscode && (options?.shortCode || updated.shortCode)) {
        const url = `${window.location.origin}/download/upload/${options.shortCode || updated.shortCode}`;
        try {
          await navigator.clipboard.writeText(`${url}\nContra-senha: ${options.newPasscode}`);
          toast.success("Link atualizado e nova contra-senha copiada!");
        } catch {
          toast.success("Link atualizado.");
        }
      } else {
        toast.success("Link atualizado.");
      }

      if (options?.notifyByEmail && options?.recipientEmail && !updated.isDisabled && !updated.isRevoked) {
        try {
          const emailRes = await sendUploadLinkEmail(id, options.recipientEmail);
          if (emailRes.sent) {
            toast.success(emailRes.message || `E-mail enviado para ${options.recipientEmail}.`);
          } else {
            toast.error(emailRes.message || "Falha ao enviar notificação por e-mail.");
          }
        } catch (emailErr) {
          toast.error(emailErr instanceof Error ? emailErr.message : "Erro ao enviar e-mail.");
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar o link.");
    } finally {
      setLinkSaving(false);
    }
  };

  const handleSendUploadLinkEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailUploadLinkTarget) return;
    const cleanEmail = emailUploadInput.trim();
    if (!cleanEmail) {
      toast.error("Informe o e-mail do destinatário.");
      return;
    }

    setSendingUploadEmail(true);
    try {
      const res = await sendUploadLinkEmail(emailUploadLinkTarget.id, cleanEmail);
      qc.invalidateQueries({ queryKey: ["file-upload-links"] });
      setEmailUploadLinkTarget(null);
      if (res.sent) {
        toast.success(res.message || `E-mail enviado para ${cleanEmail}.`);
      } else {
        toast.error(res.message || "Falha ao enviar e-mail.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao enviar e-mail.");
    } finally {
      setSendingUploadEmail(false);
    }
  };

  /** Confirmação de revogação (destrutiva e sem volta). */
  const confirmRevokeLink = async () => {
    if (!revokeTarget) return;
    try {
      if (revokeTarget.kind === "share") {
        await revokeShareLink(revokeTarget.link.id);
        qc.invalidateQueries({ queryKey: ["file-share-links"] });
      } else {
        await revokeUploadLink(revokeTarget.link.id);
        qc.invalidateQueries({ queryKey: ["file-upload-links"] });
      }
      toast.success("Link revogado.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao revogar o link.");
    } finally {
      setRevokeTarget(null);
    }
  };

  /** Clique na LINHA/CARD de um link -> ir para os arquivos. */
  const openLinkItem = (target: { kind: "share"; link: FileShareLinkDto } | { kind: "upload"; link: FileUploadLinkDto }) => {
    if (target.kind === "share") {
      openShareFiles(target.link);
      return;
    }
    // Upload sem arquivos recebidos: não há para onde ir (a linha nem parece clicável).
    if (target.link.uploadedFilesCount === 0) return;
    openUploadedFiles(target.link);
  };

  /**
   * Abrir um item = o que o clique na linha/card faz. É a MESMA fonte usada pela
   * tabela (modo lista) e pelos cards (modo grade): pasta entra nela, arquivo baixa.
   * Reaproveita handleDownload, então não existe uma segunda lógica de download.
   */
  const openItem = (item: ManagedFileDto | ManagedFileFolderDto, isFolder: boolean) => {
    if (isFolder) setCurrentFolder((item as ManagedFileFolderDto).path);
    else void handleDownload(item as ManagedFileDto);
  };

  /**
   * O clique veio de um controle interno (botão de ação, menu, link)? Então a linha
   * NÃO pode tratar como "abrir o item" — senão clicar em Excluir também baixaria o
   * arquivo. Cobrimos os elementos interativos e os portais de menu/modal.
   */
  const isInteractiveTarget = (target: EventTarget | null): boolean =>
    target instanceof Element &&
    Boolean(target.closest('button, a, input, select, textarea, [role="menu"], [role="menuitem"], [data-row-action]'));

  /**
   * Handler de clique compartilhado por linha e card. Ignora o clique quando:
   *  - veio de um controle interno (acima);
   *  - o usuário acabou de selecionar texto (arrastar para copiar não deve baixar).
   */
  const handleItemClick = (
    event: React.MouseEvent,
    item: ManagedFileDto | ManagedFileFolderDto,
    isFolder: boolean,
  ) => {
    if (isInteractiveTarget(event.target)) return;
    const selection = window.getSelection?.();
    if (selection && selection.toString().trim().length > 0) return;
    openItem(item, isFolder);
  };

  /** Enter/Espaço abrem o item quando o foco está na própria linha/card. */
  const handleItemKeyDown = (
    event: React.KeyboardEvent,
    item: ManagedFileDto | ManagedFileFolderDto,
    isFolder: boolean,
  ) => {
    if (event.target !== event.currentTarget) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    openItem(item, isFolder);
  };

  // Condição e texto do estado vazio valem para os DOIS modos: a tabela usa numa <tr>
  // com colSpan e a grade usa num card que ocupa a largura toda.
  const isListEmpty =
    (filesQuery.data?.items || []).length === 0 &&
    (isSearching || Boolean(linkFilter) || (foldersQuery.data || []).length === 0);
  const emptyMessage = linkFilter
    ? "Nenhum arquivo recebido por este link até agora."
    : isSearching
      ? "Nenhum arquivo encontrado para a busca."
      : "Esta pasta está vazia.";

  /**
   * Auditoria do item aberto no modal de detalhes.
   *
   * PEDIMOS O FILTRO AO SERVIDOR (managedFileId) E TAMBÉM FILTRAMOS NO CLIENTE:
   *  - o backend passou a aceitar ?managedFileId=, mas enquanto isso não estiver no ar
   *    ele IGNORA o parâmetro em silêncio. O filtro do cliente é a defesa que impede um
   *    evento de OUTRO arquivo de vazar para este modal.
   *  - o limite é explícito e alto (AUDIT_FETCH_LIMIT) de propósito: o servidor aplica
   *    .Take(limit) sobre TODOS os logs (não por arquivo), então o corte pode esconder
   *    eventos deste arquivo. Pedir mais eventos reduz a chance do truncamento silencioso.
   * Não inventamos eventos: exibimos só o que a API devolver.
   */
  const auditTargetFileId = detailsTarget && !detailsTarget.isFolder
    ? (detailsTarget.item as ManagedFileDto).id
    : null;

  const auditQuery = useQuery({
    queryKey: ["file-access-logs", "details", auditTargetFileId],
    queryFn: () => listFileAccessLogs({ managedFileId: auditTargetFileId!, limit: AUDIT_FETCH_LIMIT }),
    enabled: Boolean(auditTargetFileId),
  });

  const auditLogsReturned = auditQuery.data?.length ?? 0;

  /**
   * O servidor pode ter cortado a lista no limite (devolveu exatamente AUDIT_FETCH_LIMIT
   * eventos). Nesse caso NÃO podemos afirmar ausência: os eventos deste arquivo podem ter
   * ficado fora do corte. Só declaramos "nenhum evento" quando a resposta veio INTEIRA
   * (menos que o limite) — aí a ausência é uma conclusão válida.
   */
  const auditMayBeTruncated = !auditQuery.isLoading && !auditQuery.isError && auditLogsReturned >= AUDIT_FETCH_LIMIT;

  const itemAuditLogs = (auditTargetFileId
    ? (auditQuery.data || []).filter((log) => log.managedFileId === auditTargetFileId)
    : []
  ).slice(0, AUDIT_VISIBLE_LIMIT);

  /**
   * Auditoria do LINK aberto no modal de detalhes.
   *
   * Mesmo princípio do modal de arquivo: pedimos o filtro ao servidor (task-31 está
   * adicionando ?shareLinkId=/?uploadLinkId=) E filtramos no cliente — enquanto o
   * backend não aceitar o parâmetro, o filtro do cliente é o que impede um evento de
   * OUTRO link de vazar para este modal. O limite alto reduz o truncamento silencioso
   * (o servidor corta .Take(limit) sobre TODOS os logs, não por link).
   */
  const linkAuditTarget = linkDetailsTarget
    ? linkDetailsTarget.kind === "share"
      ? { shareLinkId: linkDetailsTarget.link.id }
      : { uploadLinkId: linkDetailsTarget.link.id }
    : null;

  const linkAuditQuery = useQuery({
    queryKey: [
      "file-access-logs",
      "link-details",
      linkAuditTarget ? Object.values(linkAuditTarget)[0] : null,
    ],
    queryFn: () =>
      listFileAccessLogs({ ...linkAuditTarget!, limit: AUDIT_FETCH_LIMIT }),
    enabled: Boolean(linkAuditTarget),
  });

  const linkAuditLogsReturned = linkAuditQuery.data?.length ?? 0;
  /** Mesma regra de honestidade do modal de arquivo: lista cheia == pode estar cortada. */
  const linkAuditMayBeTruncated =
    !linkAuditQuery.isLoading && !linkAuditQuery.isError && linkAuditLogsReturned >= AUDIT_FETCH_LIMIT;

  const linkAuditLogs = (linkAuditTarget
    ? (linkAuditQuery.data || []).filter((log) =>
        linkAuditTarget.shareLinkId
          ? log.shareLinkId === linkAuditTarget.shareLinkId
          : log.uploadLinkId === linkAuditTarget.uploadLinkId,
      )
    : []
  ).slice(0, AUDIT_VISIBLE_LIMIT);

  /* ---- LINKS: listas filtradas + clique/menu (task-32) ---- */
  const visibleShareLinks = filterLinks(shareLinksQuery.data || [], shareStatusFilter, shareLinkSearch);
  const visibleUploadLinks = filterLinks(uploadLinksQuery.data || [], uploadStatusFilter, uploadLinkSearch);
  const shareEmptyMessage =
    LINK_STATUS_FILTERS.find((f) => f.value === shareStatusFilter)?.emptyMessage ?? "Nenhum link.";
  const uploadEmptyMessage =
    LINK_STATUS_FILTERS.find((f) => f.value === uploadStatusFilter)?.emptyMessage ?? "Nenhum link.";

  /** Linha/card de LINK clicável: mesma blindagem dos arquivos. */
  const handleLinkClick = (
    event: React.MouseEvent,
    target: { kind: "share"; link: FileShareLinkDto } | { kind: "upload"; link: FileUploadLinkDto },
  ) => {
    if (isInteractiveTarget(event.target)) return;
    const selection = window.getSelection?.();
    if (selection && selection.toString().trim().length > 0) return;
    openLinkItem(target);
  };

  const handleLinkKeyDown = (
    event: React.KeyboardEvent,
    target: { kind: "share"; link: FileShareLinkDto } | { kind: "upload"; link: FileUploadLinkDto },
  ) => {
    if (event.target !== event.currentTarget) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    openLinkItem(target);
  };

  const handleLinkContextMenu = (
    event: React.MouseEvent,
    items: ContextMenuItem[],
    trigger?: HTMLElement | null,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    setContextMenu({ x: event.clientX, y: event.clientY, items });
    if (trigger) setMenuAnchor(null);
  };

  /** Barra de filtros das abas de LINKS: busca + segmentado de status. */
  const renderLinkFilters = (
    status: LinkStatusFilter,
    onStatus: (s: LinkStatusFilter) => void,
    search: string,
    onSearch: (s: string) => void,
    searchLabel: string,
  ) => (
    <div className="flex flex-col sm:flex-row sm:items-center gap-3">
      <div className="relative flex-1">
        <Icon name="search" size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder={searchLabel}
          aria-label={searchLabel}
          className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>
      <div className="flex items-center gap-1 flex-wrap" role="group" aria-label="Filtrar por status">
        {LINK_STATUS_FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={status === f.value}
            onClick={() => onStatus(f.value)}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              status === f.value
                ? "border-blue-200 dark:border-blue-800/70 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300"
                : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>
    </div>
  );

  /**
   * Kebab de um LINK. Mesmo desenho do kebab de arquivo/pasta: guarda a âncora para
   * devolver o foco ao fechar e marca aria-expanded só no item dono do menu.
   */
  const renderLinkKebab = (id: string, label: string, items: ContextMenuItem[]) => (
    <button
      type="button"
      data-row-action=""
      aria-haspopup="menu"
      aria-expanded={menuAnchor?.ownerId === id}
      aria-label={`Ações de ${label}`}
      title="Ações"
      onClick={(e) => {
        e.stopPropagation();
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        setMenuAnchor({
          x: rect.right,
          y: rect.bottom + 4,
          items,
          trigger: e.currentTarget as HTMLElement,
          ownerId: id,
        });
      }}
      className="inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
    >
      <Icon name="more_vert" size={18} />
    </button>
  );

  /** Um link é "navegável"? Upload sem arquivos recebidos não é. */
  const isLinkNavigable = (
    target: { kind: "share"; link: FileShareLinkDto } | { kind: "upload"; link: FileUploadLinkDto },
  ) => (target.kind === "share" ? true : target.link.uploadedFilesCount > 0);

  const stats = statsQuery.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-600/10 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
            <Icon name="folder" size={22} />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Central de Arquivos (S3)</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Gerencie arquivos públicos (/download), distribuição para Agents (Global → Cliente → Site) e links temporários.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => copyLink("/download")}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition-colors"
          >
            <Icon name="link" size={16} />
            <span>Copiar /download</span>
          </button>
          <button
            type="button"
            onClick={() => setShowUploadLinkModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition-colors"
          >
            <Icon name="drive_folder_upload" size={16} />
            <span>Solicitar Upload</span>
          </button>
          <button
            type="button"
            onClick={openGenericShareModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition-colors"
          >
            <Icon name="link" size={16} />
            <span>Link de Download</span>
          </button>
          <button
            type="button"
            onClick={openUploadModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium shadow-sm transition-colors"
          >
            <Icon name="upload" size={16} />
            <span>Enviar Arquivo</span>
          </button>
        </div>
      </div>

      {stats && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Arquivos Ativos</div>
              <div className="text-2xl font-bold mt-1">{stats.totalFiles}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{formatBytes(stats.totalBytes)} no S3</div>
            </div>
            <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
              <Icon name="folder" size={18} />
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Downloads Totais</div>
              <div className="text-2xl font-bold mt-1">{stats.totalDownloads}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Global: {formatBytes(stats.globalBytes)}</div>
            </div>
            <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Icon name="download" size={18} />
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Links de Download Ativos</div>
              <div className="text-2xl font-bold mt-1">{stats.activeShareLinks}</div>
            </div>
            <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Icon name="link" size={18} />
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Links de Upload Ativos</div>
              <div className="text-2xl font-bold mt-1">{stats.activeUploadLinks}</div>
            </div>
            <div className="w-9 h-9 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Icon name="drive_folder_upload" size={18} />
            </div>
          </div>
        </div>
      )}

      {/* Abas */}
      <div className="border-b border-slate-200 dark:border-slate-800 flex gap-6 text-sm">
        {(
          [
            ["files", "Arquivos"],
            ["shares", "Links de Download"],
            ["uploads", "Links de Upload (File Drop)"],
            ["logs", "Auditoria"],
          ] as [HubTab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            // A aba ativa agora é navegável de verdade (vai para a URL), então
            // anunciamos o estado ao leitor de tela.
            aria-current={tab === key ? "page" : undefined}
            className={`pb-2.5 border-b-2 font-medium transition-colors ${
              tab === key
                ? "border-blue-600 text-blue-600 dark:text-blue-400"
                : "border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "files" && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <div className="relative w-full min-w-0 sm:min-w-[220px] sm:flex-1">
              <Icon name="search" size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nome ou arquivo..."
                className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  title="Limpar busca"
                >
                  <Icon name="close" size={15} />
                </button>
              )}
            </div>
            {isBelowSm ? (
              <MobileFilterDrawer
                open={mobileFiltersOpen}
                onOpen={() => setMobileFiltersOpen(true)}
                onClose={() => setMobileFiltersOpen(false)}
                activeCount={[scopeFilter, visFilter].filter(Boolean).length}
                onClear={() => {
                  setScopeFilter("");
                  setVisFilter("");
                }}
              >
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted">Escopo</label>
                  <select
                    value={scopeFilter}
                    onChange={(e) => setScopeFilter(e.target.value)}
                    className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-900"
                  >
                    <option value="">Todos os escopos</option>
                    <option value="0">Global</option>
                    <option value="1">Cliente</option>
                    <option value="2">Site</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted">Visibilidade</label>
                  <select
                    value={visFilter}
                    onChange={(e) => setVisFilter(e.target.value)}
                    className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-900"
                  >
                    <option value="">Todas visibilidades</option>
                    <option value="2">Público (/download + Agent)</option>
                    <option value="3">Somente Página Web (/download)</option>
                    <option value="1">Somente Agent</option>
                    <option value="0">Privado</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="filesViewMode" className="text-xs font-medium text-muted">
                    Modo de exibição
                  </label>
                  <select
                    id="filesViewMode"
                    value={viewMode}
                    onChange={(e) => changeViewMode(e.target.value as FilesViewMode)}
                    className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-900"
                  >
                    <option value="list">Lista</option>
                    <option value="grid">Miniaturas</option>
                  </select>
                </div>
              </MobileFilterDrawer>
            ) : (
              <>
                <select
                  value={scopeFilter}
                  onChange={(e) => setScopeFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
                >
                  <option value="">Todos os escopos</option>
                  <option value="0">Global</option>
                  <option value="1">Cliente</option>
                  <option value="2">Site</option>
                </select>
                <select
                  value={visFilter}
                  onChange={(e) => setVisFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
                >
                  <option value="">Todas visibilidades</option>
                  <option value="2">Público (/download + Agent)</option>
                  <option value="3">Somente Página Web (/download)</option>
                  <option value="1">Somente Agent</option>
                  <option value="0">Privado</option>
                </select>
                <label htmlFor="filesViewMode" className="sr-only">
                  Modo de exibição
                </label>
                <select
                  id="filesViewMode"
                  value={viewMode}
                  onChange={(e) => changeViewMode(e.target.value as FilesViewMode)}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
                  title="Modo de exibição"
                >
                  <option value="list">Lista</option>
                  <option value="grid">Miniaturas</option>
                </select>
              </>
            )}
            <button
              type="button"
              onClick={openNewFolderModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/70 text-xs font-semibold transition-colors"
            >
              <Icon name="create_new_folder" size={16} />
              <span>Nova Pasta</span>
            </button>
          </div>

          {linkFilter && (
            <div className="flex items-center justify-between gap-2 flex-wrap text-xs bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl px-3.5 py-2.5 text-blue-800 dark:text-blue-200">
              <div className="flex items-center gap-2">
                <Icon name="filter_alt" size={15} />
                <span>
                  Mostrando os arquivos recebidos pelo link <strong>{linkFilter.title}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setLinkFilter(null)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-950/70 font-medium"
              >
                <Icon name="close" size={13} />
                <span>Limpar filtro</span>
              </button>
            </div>
          )}

          {!isSearching && !linkFilter && (
            <div className="flex items-center justify-between gap-2 flex-wrap text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                {currentFolder !== "/" && (
                  <button
                    type="button"
                    onClick={() => {
                      const parent = breadcrumbSegments.length <= 1 ? "/" : `/${breadcrumbSegments.slice(0, -1).join("/")}`;
                      setCurrentFolder(parent);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 mr-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium"
                  >
                    <Icon name="arrow_back" size={13} />
                    <span>Voltar</span>
                  </button>
                )}
                <Icon
                  name="folder"
                  size={15}
                  className={currentFolderMeta ? getFolderIconColor(currentFolderMeta.visibility) : "text-amber-500"}
                />
                <button
                  type="button"
                  onClick={() => setCurrentFolder("/")}
                  className={`hover:underline font-medium ${currentFolder === "/" ? "text-slate-900 dark:text-slate-100" : "text-blue-600 dark:text-blue-400"}`}
                >
                  Raiz (/)
                </button>
                {breadcrumbSegments.map((seg, idx) => {
                  const path = `/${breadcrumbSegments.slice(0, idx + 1).join("/")}`;
                  const isLast = idx === breadcrumbSegments.length - 1;
                  return (
                    <span key={path} className="inline-flex items-center gap-1.5">
                      <Icon name="chevron_right" size={14} className="text-slate-400" />
                      {isLast ? (
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{seg}</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setCurrentFolder(path)}
                          className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                        >
                          {seg}
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
              {currentFolderMeta && (
                <div className="flex items-center gap-2">
                  {renderVisibilityBadge(currentFolderMeta.visibility)}
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isWebPublicVisibility(currentFolderMeta.visibility)
                      ? "Todos os itens aqui aparecem em /download"
                      : "Invisível em /download (herdado nos novos uploads)"}
                  </span>
                </div>
              )}
            </div>
          )}

          {viewMode === "list" && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/50 text-left text-xs text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Arquivo / Pasta</th>
                  <th className="px-4 py-3">Escopo</th>
                  <th className="px-4 py-3">Visibilidade</th>
                  <th className="px-4 py-3">Tamanho / Itens</th>
                  <th className="px-4 py-3">Downloads</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {!isSearching &&
                  !linkFilter &&
                  (foldersQuery.data || []).map((folder) => (
                    <tr
                      key={`folder-${folder.scope}-${folder.clientId || ""}-${folder.siteId || ""}-${folder.path}`}
                      className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/30 cursor-pointer ${getVisibilityRowBorder(folder.visibility)}`}
                      onClick={(e) => handleItemClick(e, folder, true)}
                      onContextMenu={(e) => handleItemContextMenu(e, folder, true)}
                      onKeyDown={(e) => handleItemKeyDown(e, folder, true)}
                      tabIndex={0}
                      aria-label={`Abrir pasta ${folder.name}`}
                    >
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => setCurrentFolder(folder.path)}
                          className="flex items-center gap-2 text-left font-medium hover:text-blue-600 dark:hover:text-blue-400"
                        >
                          <Icon name="folder" size={18} className={`${getFolderIconColor(folder.visibility)} shrink-0`} />
                          <span>{folder.name}</span>
                        </button>
                        {folder.description && (
                          <div className="text-xs text-slate-500 ml-6 truncate max-w-md">{folder.description}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700">
                          {SCOPE_LABELS[folder.scope]}
                          {folder.clientName ? ` • ${folder.clientName}` : ""}
                          {folder.siteName ? ` / ${folder.siteName}` : ""}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs">{renderVisibilityBadge(folder.visibility)}</td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {folder.fileCount} {folder.fileCount === 1 ? "arquivo" : "arquivos"}
                        {folder.subfolderCount > 0 ? ` • ${folder.subfolderCount} subpasta(s)` : ""}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-400">-</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end">
                          {renderKebab(folder, true)}
                        </div>
                      </td>
                    </tr>
                  ))}
                {(filesQuery.data?.items || []).map((f) => (
                  <tr
                    key={f.id}
                    className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/30 cursor-pointer ${getVisibilityRowBorder(f.visibility)}`}
                    onClick={(e) => handleItemClick(e, f, false)}
                    onContextMenu={(e) => handleItemContextMenu(e, f, false)}
                    onKeyDown={(e) => handleItemKeyDown(e, f, false)}
                    tabIndex={0}
                    aria-label={`Baixar arquivo ${f.name}`}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2 flex-wrap">
                        {/* O tipo vem do fileName (é ele que tem a extensão); f.name é o rótulo amigável. */}
                        <FileIcon name={f.fileName} size={18} />
                        <span className="font-medium">{f.name}</span>
                        {isSearching && f.folderPath && f.folderPath !== "/" && (
                          <button
                            type="button"
                            onClick={() => {
                              setSearch("");
                              setCurrentFolder(f.folderPath);
                            }}
                            className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-[11px] font-mono hover:underline"
                          >
                            {f.folderPath}
                          </button>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 font-mono">{f.fileName}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700">
                        {SCOPE_LABELS[f.scope]}
                        {f.clientName ? ` • ${f.clientName}` : ""}
                        {f.siteName ? ` / ${f.siteName}` : ""}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs">{renderVisibilityBadge(f.visibility)}</td>
                    <td className="px-4 py-3 text-xs">{formatBytes(f.sizeBytes)}</td>
                    <td className="px-4 py-3 text-xs">{f.downloadCount}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center justify-end">
                        {renderKebab(f, false)}
                      </div>
                    </td>
                  </tr>
                ))}
                {isListEmpty && (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center">
                      <div className="flex flex-col items-center gap-2 text-slate-500">
                        <Icon name="folder" size={32} className="text-slate-300 dark:text-slate-700" />
                        <div className="text-sm font-medium">{emptyMessage}</div>
                        {!isSearching && !linkFilter && (
                          <div className="flex items-center gap-2 mt-1">
                            <button
                              type="button"
                              onClick={openNewFolderModal}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200"
                            >
                              <Icon name="create_new_folder" size={14} />
                              <span>Nova Pasta</span>
                            </button>
                            <button
                              type="button"
                              onClick={openUploadModal}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
                            >
                              <Icon name="upload" size={14} />
                              <span>Enviar Arquivo</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          )}

          {viewMode === "grid" && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {!isSearching &&
                !linkFilter &&
                (foldersQuery.data || []).map((folder) => (
                  <div
                    key={`folder-${folder.scope}-${folder.clientId || ""}-${folder.siteId || ""}-${folder.path}`}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col gap-3 hover:border-blue-300 dark:hover:border-blue-800 transition-colors cursor-pointer"
                    onClick={(e) => handleItemClick(e, folder, true)}
                    onContextMenu={(e) => handleItemContextMenu(e, folder, true)}
                    onKeyDown={(e) => handleItemKeyDown(e, folder, true)}
                    tabIndex={0}
                    aria-label={`Abrir pasta ${folder.name}`}
                  >
                    <div className="flex items-start gap-3">
                      <Icon name="folder" size={32} className={`${getFolderIconColor(folder.visibility)} shrink-0`} />
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => setCurrentFolder(folder.path)}
                          className="font-medium text-left truncate hover:text-blue-600 dark:hover:text-blue-400"
                          title={folder.name}
                        >
                          {folder.name}
                        </button>
                        <div className="text-[11px] text-slate-500 font-mono truncate">{folder.path}</div>
                      </div>
                    </div>
                    {folder.description && (
                      <p className="text-xs text-slate-500 line-clamp-2">{folder.description}</p>
                    )}
                    <div className="flex items-center gap-1.5 flex-wrap text-xs">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700">
                        {SCOPE_LABELS[folder.scope]}
                        {folder.clientName ? ` • ${folder.clientName}` : ""}
                        {folder.siteName ? ` / ${folder.siteName}` : ""}
                      </span>
                      {renderVisibilityBadge(folder.visibility)}
                    </div>
                    <div className="text-xs text-slate-500">
                      {folder.fileCount} {folder.fileCount === 1 ? "arquivo" : "arquivos"}
                      {folder.subfolderCount > 0 ? ` • ${folder.subfolderCount} subpasta(s)` : ""}
                    </div>
                    <div className="mt-auto pt-1 flex items-center justify-end">
                      {renderKebab(folder, true)}
                    </div>
                  </div>
                ))}
              {(filesQuery.data?.items || []).map((f) => (
                <div
                  key={f.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col gap-3 hover:border-blue-300 dark:hover:border-blue-800 transition-colors cursor-pointer"
                  onClick={(e) => handleItemClick(e, f, false)}
                  onContextMenu={(e) => handleItemContextMenu(e, f, false)}
                  onKeyDown={(e) => handleItemKeyDown(e, f, false)}
                  tabIndex={0}
                  aria-label={`Baixar arquivo ${f.name}`}
                >
                  <div className="flex items-start gap-3">
                    <FileIcon name={f.fileName} size={32} />
                    <div className="min-w-0">
                      <div className="font-medium truncate" title={f.name}>{f.name}</div>
                      <div className="text-[11px] text-slate-500 font-mono truncate">{f.fileName}</div>
                    </div>
                  </div>
                  {f.description && <p className="text-xs text-slate-500 line-clamp-2">{f.description}</p>}
                  {isSearching && f.folderPath && f.folderPath !== "/" && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearch("");
                        setCurrentFolder(f.folderPath);
                      }}
                      className="self-start px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-[11px] font-mono hover:underline"
                    >
                      {f.folderPath}
                    </button>
                  )}
                  <div className="flex items-center gap-1.5 flex-wrap text-xs">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700">
                      {SCOPE_LABELS[f.scope]}
                      {f.clientName ? ` • ${f.clientName}` : ""}
                      {f.siteName ? ` / ${f.siteName}` : ""}
                    </span>
                    {renderVisibilityBadge(f.visibility)}
                  </div>
                  <div className="text-xs text-slate-500">
                    {formatBytes(f.sizeBytes)} • {f.downloadCount} download(s)
                  </div>
                  <div className="mt-auto pt-1 flex items-center justify-end">
                    {renderKebab(f, false)}
                  </div>
                </div>
              ))}
              {isListEmpty && (
                <div className="sm:col-span-2 lg:col-span-3 xl:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-12 text-center">
                  <div className="flex flex-col items-center gap-2 text-slate-500">
                    <Icon name="folder" size={32} className="text-slate-300 dark:text-slate-700" />
                    <div className="text-sm font-medium">{emptyMessage}</div>
                    {!isSearching && !linkFilter && (
                      <div className="flex items-center gap-2 mt-1">
                        <button
                          type="button"
                          onClick={openNewFolderModal}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200"
                        >
                          <Icon name="create_new_folder" size={14} />
                          <span>Nova Pasta</span>
                        </button>
                        <button
                          type="button"
                          onClick={openUploadModal}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
                        >
                          <Icon name="upload" size={14} />
                          <span>Enviar Arquivo</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Menu de contexto (botão direito) e menu do kebab usam o MESMO componente e a
          MESMA lista de itens (itemActions). onClose devolve o foco ao botão de origem. */}
      {contextMenu && (
        <ContextMenu
          position={{ x: contextMenu.x, y: contextMenu.y }}
          items={contextMenu.items}
          onClose={() => setContextMenu(null)}
        />
      )}
      {menuAnchor && (
        <ContextMenu
          position={{ x: menuAnchor.x, y: menuAnchor.y }}
          items={menuAnchor.items}
          onClose={() => {
            menuAnchor.trigger?.focus?.();
            setMenuAnchor(null);
          }}
        />
      )}

      {/* Modal de detalhes/auditoria. Mostra SOMENTE campos que o DTO realmente tem. */}
      <Modal
        open={Boolean(detailsTarget)}
        onClose={() => setDetailsTarget(null)}
        title={detailsTarget?.isFolder ? "Detalhes da pasta" : "Detalhes do arquivo"}
        maxWidth="max-w-2xl"
      >
        {detailsTarget && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
              <DetailsField label="Nome" value={detailsTarget.item.name} />
              {!detailsTarget.isFolder && (
                <DetailsField label="Arquivo (fileName)" value={(detailsTarget.item as ManagedFileDto).fileName} mono />
              )}
              <DetailsField
                label="Caminho"
                value={detailsTarget.isFolder ? (detailsTarget.item as ManagedFileFolderDto).path : (detailsTarget.item as ManagedFileDto).folderPath}
                mono
              />
              <DetailsField label="Escopo" value={SCOPE_LABELS[detailsTarget.item.scope]} />
              <DetailsField label="Cliente / Site" value={[detailsTarget.item.clientName, detailsTarget.item.siteName].filter(Boolean).join(" / ") || "—"} />
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Visibilidade</dt>
                <dd className="mt-1">{renderVisibilityBadge(detailsTarget.item.visibility)}</dd>
              </div>
              <DetailsField label="ID" value={detailsTarget.item.id} mono />
              {detailsTarget.isFolder ? (
                <>
                  <DetailsField label="Conteúdo" value={`${(detailsTarget.item as ManagedFileFolderDto).fileCount} arquivo(s) • ${(detailsTarget.item as ManagedFileFolderDto).subfolderCount} subpasta(s)`} />
                  <DetailsField label="Pasta virtual" value={(detailsTarget.item as ManagedFileFolderDto).isVirtual ? "Sim" : "Não"} />
                </>
              ) : (
                <>
                  <DetailsField label="Categoria" value={(detailsTarget.item as ManagedFileDto).category || "—"} />
                  <DetailsField label="Tipo de conteúdo" value={(detailsTarget.item as ManagedFileDto).contentType} mono />
                  <DetailsField label="Tamanho" value={formatBytes((detailsTarget.item as ManagedFileDto).sizeBytes)} />
                  <DetailsField label="Downloads" value={String((detailsTarget.item as ManagedFileDto).downloadCount)} />
                  <DetailsField label="SHA-256" value={(detailsTarget.item as ManagedFileDto).sha256 || "—"} mono />
                  <DetailsField label="Origem" value={fileSourceLabel((detailsTarget.item as ManagedFileDto).source)} />
                  {/* Vínculo com o link de upload que originou o arquivo — é o que permite
                      rastrear de qual File Drop o arquivo veio. Só aparece quando existe. */}
                  {(detailsTarget.item as ManagedFileDto).sourceUploadLinkId && (
                    <DetailsField
                      label="Link de upload de origem"
                      value={(detailsTarget.item as ManagedFileDto).sourceUploadLinkId as string}
                      mono
                    />
                  )}
                  <DetailsField label="Ativo" value={(detailsTarget.item as ManagedFileDto).isActive ? "Sim" : "Não"} />
                  <DetailsField label="Expira em" value={(detailsTarget.item as ManagedFileDto).expiresAtUtc ? new Date((detailsTarget.item as ManagedFileDto).expiresAtUtc as string).toLocaleString("pt-BR") : "—"} />
                </>
              )}
              <DetailsField label="Criado por" value={detailsTarget.item.createdBy || "—"} />
              <DetailsField label="Criado em" value={new Date(detailsTarget.item.createdAt).toLocaleString("pt-BR")} />
              {!detailsTarget.isFolder && (
                <DetailsField label="Atualizado em" value={new Date((detailsTarget.item as ManagedFileDto).updatedAt).toLocaleString("pt-BR")} />
              )}
            </div>

            {detailsTarget.item.description && (
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Descrição</dt>
                <dd className="mt-1 whitespace-pre-wrap">{detailsTarget.item.description}</dd>
              </div>
            )}

            {detailsTarget.isFolder ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 border-t border-slate-200 dark:border-slate-800 pt-3">
                A auditoria por pasta ainda não é registrada pela API: os eventos guardam o arquivo
                (managedFileId), não a pasta. Assim que o backend vincular os eventos à pasta, eles
                aparecem aqui.
              </p>
            ) : (
              <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
                <h3 className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400 mb-2">Auditoria de acesso</h3>
                {auditQuery.isLoading && <p className="text-xs text-slate-500">Carregando auditoria…</p>}
                {auditQuery.isError && (
                  <p className="text-xs text-red-600 dark:text-red-400">
                    Não foi possível carregar a auditoria. Os dados do arquivo continuam disponíveis acima.
                  </p>
                )}
                {!auditQuery.isLoading && !auditQuery.isError && itemAuditLogs.length === 0 && (
                  auditMayBeTruncated ? (
                    <p className="text-xs text-slate-500">
                      Não há eventos deste arquivo entre os {AUDIT_FETCH_LIMIT} eventos mais recentes do
                      sistema. A auditoria pode estar incompleta — eventos mais antigos não foram consultados.
                    </p>
                  ) : (
                    <p className="text-xs text-slate-500">Nenhum evento registrado para este arquivo.</p>
                  )
                )}
                {itemAuditLogs.length > 0 && (
                  <>
                    <ul className="space-y-1.5">
                      {itemAuditLogs.map((log) => (
                        <li key={log.id} className="flex items-start gap-2 text-xs">
                          <span className="font-mono text-slate-500 shrink-0">
                            {new Date(log.createdAt).toLocaleString("pt-BR")}
                          </span>
                          {/* accessLogEventLabel: rótulo pt-BR e FALLBACK para o valor cru
                              (evento novo do backend continua visível em vez de sumir). */}
                          <span className="font-medium">{accessLogEventLabel(log.eventType)}</span>
                          {log.clientIp && <span className="text-slate-500 font-mono">{log.clientIp}</span>}
                        </li>
                      ))}
                    </ul>
                    {auditMayBeTruncated && (
                      <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                        Mostrando os {itemAuditLogs.length} eventos mais recentes deste arquivo. A consulta
                        foi limitada aos {AUDIT_FETCH_LIMIT} eventos mais recentes do sistema.
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Modal: Detalhes + auditoria de um LINK (share/upload) — task-32 */}
      <Modal
        open={Boolean(linkDetailsTarget)}
        onClose={() => setLinkDetailsTarget(null)}
        title={linkDetailsTarget?.kind === "upload" ? "Detalhes do link de upload" : "Detalhes do link de download"}
        maxWidth="max-w-2xl"
      >
        {linkDetailsTarget && (
          <div className="space-y-4 text-sm">
            {linkDetailsTarget.kind === "share" ? (
              <LinkDetailsFields
                rows={[
                  ["Título", linkDetailsTarget.link.title],
                  ["Código", linkDetailsTarget.link.shortCode, true],
                  ["Caminho /download", `/download/share/${linkDetailsTarget.link.shortCode}`, true],
                  ["Pasta alvo", linkDetailsTarget.link.folderPath || "—", true],
                  ["Arquivos no link", String((linkDetailsTarget.link.files || []).length)],
                  ["Validade", new Date(linkDetailsTarget.link.expiresAtUtc).toLocaleString("pt-BR")],
                  ["Downloads", `${linkDetailsTarget.link.downloadCount}${linkDetailsTarget.link.maxDownloads ? ` / ${linkDetailsTarget.link.maxDownloads}` : ""}`],
                  ["Status", linkStatusLabel(linkStatus(linkDetailsTarget.link))],
                  ["Exige senha", linkDetailsTarget.link.requirePasscode ? "Sim" : "Não"],
                  ["Criado por", linkDetailsTarget.link.createdBy || "—"],
                  ["Criado em", new Date(linkDetailsTarget.link.createdAt).toLocaleString("pt-BR")],
                  ["ID", linkDetailsTarget.link.id, true],
                ]}
              />
            ) : (
              <LinkDetailsFields
                rows={[
                  ["Título", linkDetailsTarget.link.title],
                  ["Código", linkDetailsTarget.link.shortCode, true],
                  ["Caminho /download", `/download/upload/${linkDetailsTarget.link.shortCode}`, true],
                  ["Pasta de destino", linkDetailsTarget.link.targetFolderPath || "—", true],
                  ["Limite por arquivo", formatBytes(linkDetailsTarget.link.maxFileSizeBytes)],
                  ["Limite total", formatBytes(linkDetailsTarget.link.maxTotalSizeBytes)],
                  ["Múltiplos arquivos", linkDetailsTarget.link.allowMultiple ? `Sim (até ${linkDetailsTarget.link.maxFiles})` : "Não (único)"],
                  ["Recebidos", `${linkDetailsTarget.link.uploadedFilesCount} (${formatBytes(linkDetailsTarget.link.uploadedTotalBytes)})`],
                  ["Validade", new Date(linkDetailsTarget.link.expiresAtUtc).toLocaleString("pt-BR")],
                  ["Status", linkStatusLabel(linkStatus(linkDetailsTarget.link))],
                  ["Extensões", (linkDetailsTarget.link.allowedExtensions || []).join(", ") || "—", true],
                  ["Retenção (dias)", linkDetailsTarget.link.fileRetentionDays ? String(linkDetailsTarget.link.fileRetentionDays) : "—"],
                  ["Notificar no upload", linkDetailsTarget.link.notifyOnUpload ? "Sim" : "Não"],
                  ["Exige senha", linkDetailsTarget.link.requirePasscode ? "Sim" : "Não"],
                  ["Criado por", linkDetailsTarget.link.createdBy || "—"],
                  ["Criado em", new Date(linkDetailsTarget.link.createdAt).toLocaleString("pt-BR")],
                  ["ID", linkDetailsTarget.link.id, true],
                ]}
              />
            )}

            <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
              <h3 className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400 mb-2">Histórico de auditoria</h3>
              {linkAuditQuery.isLoading && <p className="text-xs text-slate-500">Carregando auditoria…</p>}
              {linkAuditQuery.isError && (
                <p className="text-xs text-red-600 dark:text-red-400">
                  Não foi possível carregar a auditoria. Os dados do link continuam disponíveis acima.
                </p>
              )}
              {!linkAuditQuery.isLoading && !linkAuditQuery.isError && linkAuditLogs.length === 0 && (
                linkAuditMayBeTruncated ? (
                  <p className="text-xs text-slate-500">
                    Não há eventos deste link entre os {AUDIT_FETCH_LIMIT} eventos mais recentes do sistema.
                    A auditoria pode estar incompleta — eventos mais antigos não foram consultados.
                  </p>
                ) : (
                  <p className="text-xs text-slate-500">Nenhum evento registrado para este link.</p>
                )
              )}
              {linkAuditLogs.length > 0 && (
                <>
                  <ul className="space-y-1.5">
                    {linkAuditLogs.map((log) => (
                      <li key={log.id} className="flex items-start gap-2 text-xs">
                        <span className="font-mono text-slate-500 shrink-0">
                          {new Date(log.createdAt).toLocaleString("pt-BR")}
                        </span>
                        <span className="font-medium">{accessLogEventLabel(log.eventType)}</span>
                        {log.clientIp && <span className="text-slate-500 font-mono">{log.clientIp}</span>}
                      </li>
                    ))}
                  </ul>
                  {linkAuditMayBeTruncated && (
                    <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                      Mostrando os {linkAuditLogs.length} eventos mais recentes deste link. A consulta foi
                      limitada aos {AUDIT_FETCH_LIMIT} eventos mais recentes do sistema.
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Editar link de DOWNLOAD (share) — task-32 */}
      <ShareLinkEditModal
        link={editingShareLink}
        saving={linkSaving}
        onClose={() => setEditingShareLink(null)}
        onSave={handleSaveShareLink}
      />

      {/* Modal: Editar link de UPLOAD — task-32 */}
      <UploadLinkEditModal
        link={editingUploadLink}
        saving={linkSaving}
        onClose={() => setEditingUploadLink(null)}
        onSave={handleSaveUploadLink}
      />

      {/* Modal: Enviar link de upload por e-mail */}
      <Modal
        open={Boolean(emailUploadLinkTarget)}
        onClose={() => setEmailUploadLinkTarget(null)}
        title="Enviar Link de Upload por E-mail"
        maxWidth="max-w-md"
      >
        {emailUploadLinkTarget && (
          <form onSubmit={handleSendUploadLinkEmail} className="space-y-3 text-sm">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-3 text-xs space-y-1">
              <div className="font-medium text-slate-800 dark:text-slate-100">{emailUploadLinkTarget.title}</div>
              <div className="font-mono text-slate-500 break-all">
                {`${window.location.origin}/download/upload/${emailUploadLinkTarget.shortCode}`}
              </div>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">E-mail do destinatário</span>
              <input
                type="email"
                value={emailUploadInput}
                onChange={(e) => setEmailUploadInput(e.target.value)}
                placeholder="cliente@empresa.com.br"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
                required
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEmailUploadLinkTarget(null)}
                className={FILE_ACTION_BTN}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={sendingUploadEmail}
                className={FILE_ACTION_BTN_PRIMARY}
              >
                {sendingUploadEmail ? "Enviando..." : "Enviar E-mail"}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Confirmação de revogação (destrutiva) — task-32 */}
      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title="Revogar link"
        confirmLabel="Revogar"
        tone="danger"
        message={
          revokeTarget
            ? `O link "${revokeTarget.link.title}" será revogado e deixará de funcionar imediatamente. ` +
              "Esta ação não pode ser desfeita — para uma pausa temporária, use Desativar."
            : ""
        }
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => void confirmRevokeLink()}
      />

      {tab === "shares" && (
        <div className="space-y-3">
        {renderLinkFilters(
          shareStatusFilter,
          setShareStatusFilter,
          shareLinkSearch,
          setShareLinkSearch,
          "Buscar link de download por título ou código...",
        )}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/50 text-left text-xs text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3">Título</th>
                <th className="px-4 py-3">Arquivos</th>
                <th className="px-4 py-3">Validade</th>
                <th className="px-4 py-3">Downloads</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visibleShareLinks.map((l) => (
                <tr
                  key={l.id}
                  // SEM data-row-action aqui: esse atributo marca controles internos e
                  // isInteractiveTarget() faria a própria linha ser ignorada no clique.
                  tabIndex={0}
                  role="button"
                  aria-label={`Abrir arquivos do link ${l.title}`}
                  onClick={(e) => handleLinkClick(e, { kind: "share", link: l })}
                  onKeyDown={(e) => handleLinkKeyDown(e, { kind: "share", link: l })}
                  onContextMenu={(e) => handleLinkContextMenu(e, shareLinkActions(l))}
                  className="cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium">{l.title}</span>
                      {l.folderPath && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-[11px] font-mono">
                          <Icon name="folder" size={12} />
                          <span>{l.folderPath}</span>
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 font-mono">
                      /download/share/{l.shortCode}{" "}
                      {l.requirePasscode
                        ? l.passcodeMode === 1
                          ? "• ✉️ OTP E-mail (5 min)"
                          : "• 🔒 Senha fixa"
                        : ""}
                      {l.recipientEmail ? ` • ${l.recipientEmail}` : ""}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs">{l.files.length}</td>
                  <td className="px-4 py-3 text-xs">{new Date(l.expiresAtUtc).toLocaleString("pt-BR")}</td>
                  <td className="px-4 py-3 text-xs">{l.downloadCount}{l.maxDownloads ? ` / ${l.maxDownloads}` : ""}</td>
                  <td className="px-4 py-3 text-xs">{linkStatusLabel(linkStatus(l))}</td>
                  <td className="px-4 py-3 text-right">
                    {renderLinkKebab(l.id, l.title, shareLinkActions(l))}
                  </td>
                </tr>
              ))}
              {visibleShareLinks.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-sm text-slate-500">
                    {shareEmptyMessage}
                    {shareStatusFilter !== "all" && (
                      <button
                        type="button"
                        onClick={() => setShareStatusFilter("all")}
                        className="ml-2 text-blue-600 dark:text-blue-400 hover:underline font-medium"
                      >
                        Limpar filtro
                      </button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        </div>
      )}

      {tab === "uploads" && (
        <div className="space-y-3">
        {renderLinkFilters(
          uploadStatusFilter,
          setUploadStatusFilter,
          uploadLinkSearch,
          setUploadLinkSearch,
          "Buscar link de upload por título ou código...",
        )}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/50 text-left text-xs text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3">Título</th>
                <th className="px-4 py-3">Limites</th>
                <th className="px-4 py-3">Recebidos</th>
                <th className="px-4 py-3">Validade</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visibleUploadLinks.map((l) => (
                <tr
                  key={l.id}
                  // Ver a nota na tabela de shares: a linha não leva data-row-action.
                  tabIndex={isLinkNavigable({ kind: "upload", link: l }) ? 0 : -1}
                  role={isLinkNavigable({ kind: "upload", link: l }) ? "button" : undefined}
                  aria-label={`Ver arquivos recebidos pelo link ${l.title}`}
                  onClick={(e) => handleLinkClick(e, { kind: "upload", link: l })}
                  onKeyDown={(e) => handleLinkKeyDown(e, { kind: "upload", link: l })}
                  onContextMenu={(e) => handleLinkContextMenu(e, uploadLinkActions(l))}
                  // Sem arquivos recebidos não há destino: a linha não finge ser clicável.
                  className={
                    isLinkNavigable({ kind: "upload", link: l })
                      ? "cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                      : "hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                  }
                >
                  <td className="px-4 py-3">
                    <div className="font-medium">{l.title}</div>
                    <div className="text-xs text-slate-500 font-mono">
                      /download/upload/{l.shortCode}{" "}
                      {l.requirePasscode
                        ? l.passcodeMode === 1
                          ? "• ✉️ OTP E-mail (5 min)"
                          : "• 🔒 Senha fixa"
                        : ""}
                      {l.recipientEmail ? ` • ${l.recipientEmail}` : ""}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {l.allowMultiple ? `Até ${l.maxFiles} arqs` : "Único"} • Máx {formatBytes(l.maxFileSizeBytes)}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {l.uploadedFilesCount > 0 ? (
                      <button
                        type="button"
                        data-row-action=""
                        onClick={(e) => {
                          e.stopPropagation();
                          openUploadedFiles(l);
                        }}
                        className="hover:underline font-medium text-blue-600 dark:text-blue-400"
                        title="Ver os arquivos recebidos por este link"
                      >
                        {l.uploadedFilesCount} ({formatBytes(l.uploadedTotalBytes)})
                      </button>
                    ) : (
                      <span>{l.uploadedFilesCount} ({formatBytes(l.uploadedTotalBytes)})</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs">{new Date(l.expiresAtUtc).toLocaleString("pt-BR")}</td>
                  <td className="px-4 py-3 text-xs">{linkStatusLabel(linkStatus(l))}</td>
                  <td className="px-4 py-3 text-right">
                    {renderLinkKebab(l.id, l.title, uploadLinkActions(l))}
                  </td>
                </tr>
              ))}
              {visibleUploadLinks.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-sm text-slate-500">
                    {uploadEmptyMessage}
                    {uploadStatusFilter !== "all" && (
                      <button
                        type="button"
                        onClick={() => setUploadStatusFilter("all")}
                        className="ml-2 text-blue-600 dark:text-blue-400 hover:underline font-medium"
                      >
                        Limpar filtro
                      </button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        </div>
      )}

      {tab === "logs" && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/50 text-left text-xs text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3">Data</th>
                <th className="px-4 py-3">Evento</th>
                <th className="px-4 py-3">IP</th>
                <th className="px-4 py-3">Detalhes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(logsQuery.data || []).map((log) => (
                <tr key={log.id}>
                  <td className="px-4 py-2.5 text-xs">{new Date(log.createdAt).toLocaleString("pt-BR")}</td>
                  {/* Mesmo mapa do modal: rótulo pt-BR com fallback para o valor cru. */}
                  <td className="px-4 py-2.5 text-xs">{accessLogEventLabel(log.eventType)}</td>
                  <td className="px-4 py-2.5 text-xs font-mono">{log.clientIp || "-"}</td>
                  <td className="px-4 py-2.5 text-xs font-mono truncate max-w-md">{log.detailsJson || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal: Upload de Arquivo */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleUploadSubmit} className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold">Enviar Arquivo para o S3</h2>
              <button type="button" onClick={() => setShowUploadModal(false)} className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                <Icon name="close" size={18} />
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              onChange={(e) => {
                const f = e.target.files?.[0] || null;
                setUploadFile(f);
                if (f && !uploadName) setUploadName(f.name);
              }}
              className="w-full text-sm"
              required
            />
            <input
              type="text"
              value={uploadName}
              onChange={(e) => setUploadName(e.target.value)}
              placeholder="Nome de exibição"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
            />
            <input
              type="text"
              value={uploadCategory}
              onChange={(e) => setUploadCategory(e.target.value)}
              placeholder="Categoria (ex.: Instaladores, Drivers, Ferramentas)"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
            />
            <div>
              <label className="text-xs text-slate-500">Pasta de destino</label>
              <select
                value={uploadFolderPath}
                onChange={(e) => {
                  const nextPath = e.target.value;
                  setUploadFolderPath(nextPath);
                  const meta = nextPath === "/" ? undefined : findFolderMeta(nextPath);
                  if (meta) {
                    setUploadVisibility(meta.visibility);
                    setUploadScope(meta.scope);
                    setUploadClientId(meta.clientId || "");
                    setUploadSiteId(meta.siteId || "");
                  }
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                {Array.from(new Set([uploadFolderPath || "/", ...uniqueFolderPaths])).map((p) => (
                  <option key={p} value={p}>{p === "/" ? "/ (Raiz)" : p}</option>
                ))}
              </select>
            </div>
            <textarea
              value={uploadDesc}
              onChange={(e) => setUploadDesc(e.target.value)}
              placeholder="Descrição opcional..."
              rows={2}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                value={uploadScope}
                onChange={(e) => setUploadScope(Number(e.target.value) as FileScope)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value={0}>Global</option>
                <option value={1}>Cliente</option>
                <option value={2}>Site</option>
              </select>
              <div>
                <select
                  value={selectedUploadFolder ? selectedUploadFolder.visibility : uploadVisibility}
                  onChange={(e) => setUploadVisibility(Number(e.target.value) as FileVisibility)}
                  disabled={Boolean(selectedUploadFolder)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm disabled:opacity-60"
                >
                  <option value={2}>Público (/download + Agent)</option>
                  <option value={3}>Somente Página Web (/download)</option>
                  <option value={1}>Somente Agent</option>
                  <option value={0}>Privado (Links/Admin)</option>
                </select>
                {selectedUploadFolder && (
                  <div className="text-[11px] text-slate-500 mt-1">Herdado da pasta selecionada</div>
                )}
              </div>
            </div>
            {uploadScope >= 1 && (
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={uploadClientId}
                  onChange={(e) => { setUploadClientId(e.target.value); setUploadSiteId(""); }}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  required
                >
                  <option value="">Selecione o Cliente</option>
                  {(clientsQuery.data || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                {uploadScope === 2 && (
                  <select
                    value={uploadSiteId}
                    onChange={(e) => setUploadSiteId(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    required
                  >
                    <option value="">Selecione o Site</option>
                    {filteredUploadSites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                )}
              </div>
            )}
            {uploadProgress !== null && (
              <div className="space-y-1">
                <div className="text-xs text-slate-500">Enviando: {uploadProgress}%</div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div className="h-full bg-blue-600 transition-all" style={{ width: `${uploadProgress}%` }} />
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowUploadModal(false)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
                Cancelar
              </button>
              <button type="submit" disabled={uploadProgress !== null} className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-medium disabled:opacity-50">
                Enviar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Criar Link de Download */}
      {showShareModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={handleCreateShareLink} className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold">Criar Link de Download</h2>
              <button type="button" onClick={() => setShowShareModal(false)} className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                <Icon name="close" size={18} />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium">
              <button
                type="button"
                onClick={() => setShareMode("folder")}
                className={`py-1.5 rounded-lg transition-colors ${shareMode === "folder" ? "bg-white dark:bg-slate-900 shadow-sm text-blue-600 dark:text-blue-400" : "text-slate-600 dark:text-slate-300"}`}
              >
                Pasta específica (dinâmico)
              </button>
              <button
                type="button"
                onClick={() => setShareMode("file")}
                className={`py-1.5 rounded-lg transition-colors ${shareMode === "file" ? "bg-white dark:bg-slate-900 shadow-sm text-blue-600 dark:text-blue-400" : "text-slate-600 dark:text-slate-300"}`}
              >
                Arquivo(s) de uma pasta
              </button>
            </div>
            <input
              type="text"
              value={shareTitle}
              onChange={(e) => setShareTitle(e.target.value)}
              placeholder="Título do compartilhamento"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
              required
            />
            <textarea
              value={shareMessage}
              onChange={(e) => setShareMessage(e.target.value)}
              placeholder="Mensagem opcional para o cliente..."
              rows={2}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
            />
            {shareMode === "folder" ? (
              <div>
                <label className="text-xs text-slate-500">Pasta vinculada ao link</label>
                <select
                  value={shareFolderPath}
                  onChange={(e) => {
                    const nextPath = e.target.value;
                    setShareFolderPath(nextPath);
                    const meta = shareableFolders.find((f) => f.path.toLowerCase() === nextPath.toLowerCase());
                    setShareFolderScope(meta ? meta.scope : null);
                    setShareClientId(meta?.clientId || null);
                    setShareSiteId(meta?.siteId || null);
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  required
                >
                  <option value="">Selecione uma pasta específica...</option>
                  {shareableFolders.map((f) => (
                    <option key={`${f.scope}-${f.clientId || ""}-${f.siteId || ""}-${f.path}`} value={f.path}>
                      {f.path} ({f.fileCount} {f.fileCount === 1 ? "arquivo" : "arquivos"})
                    </option>
                  ))}
                </select>
                <div className="text-[11px] text-slate-500 mt-1">
                  O link compartilha dinamicamente apenas os arquivos desta pasta e subpastas.
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div>
                  <label className="text-xs text-slate-500">Filtrar por pasta</label>
                  <select
                    value={shareFileFolderFilter}
                    onChange={(e) => {
                      setShareFileFolderFilter(e.target.value);
                      setShareFileIds([]);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {uniqueFolderPaths.map((p) => (
                      <option key={p} value={p}>{p === "/" ? "/ (Raiz)" : p}</option>
                    ))}
                  </select>
                </div>
                <div className="max-h-36 overflow-y-auto border border-slate-200 dark:border-slate-700 rounded-xl p-2 space-y-1">
                  {(shareFilesQuery.data?.items || []).map((f) => (
                    <label key={f.id} className="flex items-center gap-2 text-xs cursor-pointer p-1 hover:bg-slate-50 dark:hover:bg-slate-800 rounded">
                      <input
                        type="checkbox"
                        checked={shareFileIds.includes(f.id)}
                        onChange={(e) =>
                          setShareFileIds((prev) => (e.target.checked ? [...prev, f.id] : prev.filter((id) => id !== f.id)))
                        }
                      />
                      <span className="truncate">{f.name} ({formatBytes(f.sizeBytes)})</span>
                    </label>
                  ))}
                  {(shareFilesQuery.data?.items || []).length === 0 && (
                    <div className="text-xs text-slate-400 text-center py-3">
                      Nenhum arquivo nesta pasta.
                    </div>
                  )}
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-slate-500">Válido até</label>
                <input
                  type="datetime-local"
                  value={shareExpires}
                  onChange={(e) => setShareExpires(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
                  required
                />
              </div>
              <div>
                <label className="text-xs text-slate-500">Limite de downloads (opc.)</label>
                <input
                  type="number"
                  min={1}
                  value={shareMaxDownloads}
                  onChange={(e) => setShareMaxDownloads(e.target.value)}
                  placeholder="Ilimitado"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
                />
              </div>
            </div>
            <LinkEmailAndPasscodeSection
              recipientEmail={shareRecipientEmail}
              onRecipientEmailChange={setShareRecipientEmail}
              notifyByEmail={shareNotifyByEmail}
              onNotifyByEmailChange={setShareNotifyByEmail}
              requirePasscode={shareRequirePasscode}
              onRequirePasscodeChange={setShareRequirePasscode}
              passcodeMode={sharePasscodeMode}
              onPasscodeModeChange={setSharePasscodeMode}
              passcode={sharePasscode}
              onPasscodeChange={setSharePasscode}
              onGeneratePasscode={() => setSharePasscode(generateRandomPasscode(10))}
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowShareModal(false)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
                Cancelar
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-medium">
                Criar e Copiar Link
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Criar Link de Upload (File Drop) */}
      {showUploadLinkModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={handleCreateUploadLink} className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold">Criar Link de Upload (File Drop)</h2>
              <button type="button" onClick={() => setShowUploadLinkModal(false)} className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                <Icon name="close" size={18} />
              </button>
            </div>
            <input
              type="text"
              value={ulTitle}
              onChange={(e) => setUlTitle(e.target.value)}
              placeholder="Título (ex.: Envio de Logs / Backup)"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
              required
            />
            <textarea
              value={ulDesc}
              onChange={(e) => setUlDesc(e.target.value)}
              placeholder="Instruções para o cliente..."
              rows={2}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
            />
            <div>
              <label className="text-xs text-slate-500">Pasta de destino dos uploads</label>
              <input
                type="text"
                list="filehub-folder-options"
                value={ulTargetFolder}
                onChange={(e) => setUlTargetFolder(e.target.value)}
                placeholder="/recebidos"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
              />
              <datalist id="filehub-folder-options">
                {nonPublicFolderPaths.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
              <div className="text-[11px] text-slate-500 mt-1">
                Por segurança, links de upload aceitam apenas pastas privadas (ex.: /recebidos).
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <select
                value={ulClientId}
                onChange={(e) => { setUlClientId(e.target.value); setUlSiteId(""); }}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="">Cliente (opcional)</option>
                {(clientsQuery.data || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <select
                value={ulSiteId}
                onChange={(e) => setUlSiteId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="">Site (opcional)</option>
                {filteredUlSites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs text-slate-500">Vincular a um chamado (opcional)</label>
              <select
                value={ulTicketId}
                onChange={(e) => setUlTicketId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="">Nenhum chamado vinculado</option>
                {(ticketsQuery.data?.items || []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-slate-500">Válido até</label>
                <input
                  type="datetime-local"
                  value={ulExpires}
                  onChange={(e) => setUlExpires(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
                  required
                />
              </div>
              <div>
                <label className="text-xs text-slate-500">Retenção (dias, opc.)</label>
                <input
                  type="number"
                  min={1}
                  value={ulRetentionDays}
                  onChange={(e) => setUlRetentionDays(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div>
                <label className="text-xs text-slate-500">Máx. arquivos</label>
                <input type="number" min={1} value={ulMaxFiles} onChange={(e) => setUlMaxFiles(e.target.value)} disabled={!ulAllowMultiple} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
              </div>
              <div>
                <label className="text-xs text-slate-500">Máx/arq (MB)</label>
                <input type="number" min={1} value={ulMaxFileMb} onChange={(e) => setUlMaxFileMb(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
              </div>
              <div>
                <label className="text-xs text-slate-500">Cota total (MB)</label>
                <input type="number" min={1} value={ulMaxTotalMb} onChange={(e) => setUlMaxTotalMb(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-500">Tipos de arquivo permitidos (presets rápidos)</span>
                {(ulExtensions || ulMimes) && (
                  <button
                    type="button"
                    onClick={() => { setUlExtensions(""); setUlMimes(""); }}
                    className="text-[11px] text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 underline"
                  >
                    Limpar (todos permitidos)
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {UPLOAD_FILE_TYPE_PRESETS.map((preset) => {
                  const currentExts = ulExtensions.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
                  const active = preset.extensions.every((ext) => currentExts.includes(ext));
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        const nextExts = new Set(currentExts);
                        const nextMimes = new Set(ulMimes.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
                        if (active) {
                          preset.extensions.forEach((e) => nextExts.delete(e));
                          preset.mimes.forEach((m) => nextMimes.delete(m));
                        } else {
                          preset.extensions.forEach((e) => nextExts.add(e));
                          preset.mimes.forEach((m) => nextMimes.add(m));
                        }
                        setUlExtensions(Array.from(nextExts).join(", "));
                        setUlMimes(Array.from(nextMimes).join(", "));
                      }}
                      className={`px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                        active
                          ? "bg-blue-600 text-white border-blue-600"
                          : "border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
              <input
                type="text"
                value={ulExtensions}
                onChange={(e) => setUlExtensions(e.target.value)}
                placeholder="Extensões permitidas (ex.: .pdf, .zip, .png) — vazio = todas"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
              />
              <input
                type="text"
                value={ulMimes}
                onChange={(e) => setUlMimes(e.target.value)}
                placeholder="MIMEs permitidos (ex.: application/pdf, image/*) — vazio = todos"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
              />
            </div>
            <LinkEmailAndPasscodeSection
              recipientEmail={ulRecipientEmail}
              onRecipientEmailChange={setUlRecipientEmail}
              notifyByEmail={ulNotifyByEmail}
              onNotifyByEmailChange={setUlNotifyByEmail}
              requirePasscode={ulRequirePasscode}
              onRequirePasscodeChange={setUlRequirePasscode}
              passcodeMode={ulPasscodeMode}
              onPasscodeModeChange={setUlPasscodeMode}
              passcode={ulPasscode}
              onPasscodeChange={setUlPasscode}
              onGeneratePasscode={() => setUlPasscode(generateRandomPasscode(10))}
              extraToggle={
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={ulAllowMultiple} onChange={(e) => setUlAllowMultiple(e.target.checked)} />
                  <span>Permitir múltiplos arquivos</span>
                </label>
              }
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowUploadLinkModal(false)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
                Cancelar
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-medium">
                Criar e Copiar Link
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Nova Pasta */}
      {showNewFolderModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateFolderSubmit} className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold">Nova Pasta</h2>
              <button type="button" onClick={() => setShowNewFolderModal(false)} className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                <Icon name="close" size={18} />
              </button>
            </div>
            <div className="text-xs text-slate-500">
              Será criada dentro de: <span className="font-mono">{currentFolder}</span>
            </div>
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Nome da pasta (ex.: Drivers, Instaladores)"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
              required
              autoFocus
            />
            <textarea
              value={newFolderDesc}
              onChange={(e) => setNewFolderDesc(e.target.value)}
              placeholder="Descrição opcional..."
              rows={2}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                value={newFolderScope}
                onChange={(e) => setNewFolderScope(Number(e.target.value) as FileScope)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value={0}>Global</option>
                <option value={1}>Cliente</option>
                <option value={2}>Site</option>
              </select>
              <div>
                <select
                  value={currentFolderMeta ? currentFolderMeta.visibility : newFolderVisibility}
                  onChange={(e) => setNewFolderVisibility(Number(e.target.value) as FileVisibility)}
                  disabled={Boolean(currentFolderMeta)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm disabled:opacity-60"
                >
                  <option value={2}>Público (/download + Agent)</option>
                  <option value={3}>Somente Página Web (/download)</option>
                  <option value={1}>Somente Agent</option>
                  <option value={0}>Privado</option>
                </select>
                {currentFolderMeta && (
                  <div className="text-[11px] text-slate-500 mt-1">
                    Herdado da pasta pai — subpastas seguem a visibilidade da pasta raiz.
                  </div>
                )}
              </div>
            </div>
            {newFolderScope >= 1 && (
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={newFolderClientId}
                  onChange={(e) => { setNewFolderClientId(e.target.value); setNewFolderSiteId(""); }}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  required
                >
                  <option value="">Selecione o Cliente</option>
                  {(clientsQuery.data || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                {newFolderScope === 2 && (
                  <select
                    value={newFolderSiteId}
                    onChange={(e) => setNewFolderSiteId(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    required
                  >
                    <option value="">Selecione o Site</option>
                    {filteredNewFolderSites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                )}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowNewFolderModal(false)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
                Cancelar
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-medium">
                Criar Pasta
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Renomear/Editar Pasta */}
      {editingFolder && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleEditFolderSubmit} className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold">Editar Pasta</h2>
              <button type="button" onClick={() => setEditingFolder(null)} className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                <Icon name="close" size={18} />
              </button>
            </div>
            <input
              type="text"
              value={editFolderName}
              onChange={(e) => setEditFolderName(e.target.value)}
              placeholder="Nome da pasta"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
              required
            />
            <textarea
              value={editFolderDesc}
              onChange={(e) => setEditFolderDesc(e.target.value)}
              placeholder="Descrição opcional..."
              rows={2}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
            />
            <div>
              <select
                value={editFolderVisibility}
                onChange={(e) => setEditFolderVisibility(Number(e.target.value) as FileVisibility)}
                disabled={editingFolder.parentPath !== "/"}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm disabled:opacity-60"
              >
                <option value={2}>Público (/download + Agent)</option>
                <option value={3}>Somente Página Web (/download)</option>
                <option value={1}>Somente Agent</option>
                <option value={0}>Privado</option>
              </select>
              {editingFolder.parentPath !== "/" ? (
                <div className="text-[11px] text-slate-500 mt-1">
                  A visibilidade de subpastas é herdada da pasta raiz.
                </div>
              ) : editFolderVisibility !== editingFolder.visibility ? (
                <div className="mt-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                  A alteração de visibilidade será aplicada em cascata para todas as subpastas e arquivos dentro desta pasta.
                </div>
              ) : null}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingFolder(null)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
                Cancelar
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-medium">
                Salvar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Editar / Mover Arquivo */}
      {editingFile && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleEditFileSubmit} className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold">Editar / Mover Arquivo</h2>
              <button type="button" onClick={() => setEditingFile(null)} className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                <Icon name="close" size={18} />
              </button>
            </div>
            <input
              type="text"
              value={editFileName}
              onChange={(e) => setEditFileName(e.target.value)}
              placeholder="Nome de exibição"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
              required
            />
            <div>
              <label className="text-xs text-slate-500">Pasta</label>
              <select
                value={editFileFolderPath}
                onChange={(e) => {
                  const nextPath = e.target.value;
                  setEditFileFolderPath(nextPath);
                  const meta = nextPath === "/" ? undefined : findFolderMeta(nextPath);
                  if (meta) {
                    setEditFileVisibility(meta.visibility);
                  }
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                {Array.from(new Set([editFileFolderPath || "/", ...uniqueFolderPaths])).map((p) => (
                  <option key={p} value={p}>{p === "/" ? "/ (Raiz)" : p}</option>
                ))}
              </select>
            </div>
            <input
              type="text"
              value={editFileCategory}
              onChange={(e) => setEditFileCategory(e.target.value)}
              placeholder="Categoria"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
            />
            <textarea
              value={editFileDesc}
              onChange={(e) => setEditFileDesc(e.target.value)}
              placeholder="Descrição"
              rows={2}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
            />
            <div>
              <select
                value={selectedEditFileFolder ? selectedEditFileFolder.visibility : editFileVisibility}
                onChange={(e) => setEditFileVisibility(Number(e.target.value) as FileVisibility)}
                disabled={Boolean(selectedEditFileFolder)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm disabled:opacity-60"
              >
                <option value={2}>Público (/download + Agent)</option>
                <option value={3}>Somente Página Web (/download)</option>
                <option value={1}>Somente Agent</option>
                <option value={0}>Privado</option>
              </select>
              {selectedEditFileFolder && (
                <div className="text-[11px] text-slate-500 mt-1">Herdado da pasta selecionada</div>
              )}
              {selectedEditFileFolder && selectedEditFileFolder.visibility !== editingFile.visibility && (
                <div className="mt-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                  Ao mover para esta pasta, a visibilidade mudará de{" "}
                  <strong>{VISIBILITY_LABELS[editingFile.visibility]}</strong> para{" "}
                  <strong>{VISIBILITY_LABELS[selectedEditFileFolder.visibility]}</strong>.
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingFile(null)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
                Cancelar
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-medium">
                Salvar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
