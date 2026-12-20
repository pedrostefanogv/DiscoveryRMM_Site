import { useEffect, useMemo, useState, type FormEvent } from "react";
import { iamApi, type UserDto } from "@/api/iam";
import type { SupportChatParticipant } from "@/api/support-chat";
import { Button } from "@/components/ui";

interface SupportChatInviteModalProps {
  open: boolean;
  isLoading: boolean;
  currentUserId: string | null;
  /** Membros atuais da sessão (Owner, apoios e convidados). */
  participants: SupportChatParticipant[];
  onConfirm: (userId: string) => void;
  onClose: () => void;
}

function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Seletor de apoio interno. A fonte é a lista de usuários do IAM (o mesmo
 * seletor já usado em transferência), filtrada para usuários ativos e que ainda
 * não são Owner, colaborador ativo ou convidado pendente. Reconvites são
 * permitidos pelo backend e continuam disponíveis para quem recusou/saiu.
 */
export function SupportChatInviteModal({
  open,
  isLoading,
  currentUserId,
  participants,
  onConfirm,
  onClose,
}: SupportChatInviteModalProps) {
  const [users, setUsers] = useState<UserDto[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedUserId, setSelectedUserId] = useState("");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadingUsers(true);
    setLoadFailed(false);
    setUsers([]);
    setQuery("");
    setSelectedUserId("");
    void iamApi
      .listUsers()
      .then((list) => {
        if (cancelled) return;
        setUsers(Array.isArray(list) ? list.filter((user) => user.isActive !== false) : []);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoadingUsers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isLoading) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, isLoading, onClose]);

  const blockedUserIds = useMemo(() => {
    const blocked = new Set<string>();
    if (currentUserId) blocked.add(currentUserId);
    for (const participant of participants) {
      if (participant.status === "Active" || participant.status === "Invited") {
        blocked.add(participant.userId);
      }
    }
    return blocked;
  }, [currentUserId, participants]);

  const candidates = useMemo(
    () =>
      users
        .filter((user) => !blockedUserIds.has(user.id))
        .sort((a, b) =>
          (a.fullName || a.login).localeCompare(b.fullName || b.login, "pt-BR", {
            sensitivity: "base",
          }),
        ),
    [blockedUserIds, users],
  );

  const filtered = useMemo(() => {
    const needle = normalizeSearch(query);
    if (!needle) return candidates;
    return candidates.filter((user) =>
      normalizeSearch(`${user.fullName} ${user.login} ${user.email}`).includes(needle),
    );
  }, [candidates, query]);

  // A busca nunca pode deixar selecionado um usuário que sumiu da lista visível.
  useEffect(() => {
    if (!open) return;
    if (!filtered.some((user) => user.id === selectedUserId)) {
      setSelectedUserId(filtered[0]?.id ?? "");
    }
  }, [filtered, open, selectedUserId]);

  if (!open) return null;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isLoading && selectedUserId) onConfirm(selectedUserId);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={() => {
        if (!isLoading) onClose();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="invite-collaborator-modal-title"
        className="w-full max-w-md rounded-xl border border-border bg-surface p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
        onSubmit={submit}
      >
        <h3 id="invite-collaborator-modal-title" className="text-base font-semibold text-foreground">
          Convidar apoio interno
        </h3>
        <p className="mt-1 text-xs text-muted">
          Convide um usuário interno para acompanhar esta conversa como apoio.
        </p>

        <div className="mt-4">
          <label htmlFor="support-chat-invite-search" className="mb-1.5 block text-xs font-medium text-foreground">
            Buscar usuário
          </label>
          <input
            id="support-chat-invite-search"
            autoFocus
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Nome, login ou e-mail"
            autoComplete="off"
            className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
          />
        </div>

        <div className="mt-3">
          <label htmlFor="support-chat-invite-user" className="mb-1.5 block text-xs font-medium text-foreground">
            Usuário interno
          </label>
          {loadingUsers ? (
            <p className="text-xs text-muted">Carregando usuários…</p>
          ) : loadFailed ? (
            <p className="text-xs text-danger">Não foi possível carregar os usuários internos.</p>
          ) : candidates.length === 0 ? (
            <p className="text-xs text-muted">
              Nenhum usuário interno elegível encontrado. Todos já participam ou não estão ativos.
            </p>
          ) : filtered.length === 0 ? (
            <p className="text-xs text-muted">Nenhum usuário corresponde à busca.</p>
          ) : (
            <select
              id="support-chat-invite-user"
              className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
              value={selectedUserId}
              onChange={(event) => setSelectedUserId(event.target.value)}
            >
              {filtered.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.fullName ? `${user.fullName} (${user.login})` : user.login}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="mt-4 rounded-lg border border-border bg-surface-light px-3 py-2 text-[11px] leading-relaxed text-muted">
          Ao aceitar, a pessoa verá o histórico e os anexos desta conversa e poderá enviar
          mensagens <strong className="font-medium text-foreground">visíveis à pessoa atendida</strong>.
          O convite não dá acesso à tela remota nem a outras conversas.
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={onClose} disabled={isLoading}>
            Cancelar
          </Button>
          <Button
            type="submit"
            size="sm"
            disabled={isLoading || loadingUsers || filtered.length === 0 || !selectedUserId}
          >
            {isLoading ? "Convidando…" : "Convidar"}
          </Button>
        </div>
      </form>
    </div>
  );
}
