import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { SupportChatCandidate, SupportChatParticipant } from "@/api/support-chat";
import { Button } from "@/components/ui";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useSupportChatCollaboratorCandidates } from "@/hooks/useSupportChatParticipants";

const SEARCH_DEBOUNCE_MS = 300;

interface SupportChatInviteModalProps {
  open: boolean;
  sessionId: string | null | undefined;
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

function candidateName(candidate: SupportChatCandidate): string {
  return (
    candidate.displayName?.trim() ||
    candidate.username?.trim() ||
    candidate.email?.trim() ||
    "Usuário interno"
  );
}

function candidateOptionLabel(candidate: SupportChatCandidate): string {
  const name = candidateName(candidate);
  const username = candidate.username?.trim();
  return username && username !== name ? `${name} (${username})` : name;
}

/**
 * Seletor de apoio interno. A fonte é o endpoint DEDICADO de candidatos
 * (SupportChat.Edit + ownership), que não exige Users.View e já devolve apenas
 * usuários ativos com acesso ao chat no escopo. Aqui ainda filtramos convite
 * ativo e o próprio chamador; a API continua sendo a autoridade do convite.
 *
 * A busca é feita no servidor (nome, username e e-mail), com debounce local e
 * limite 50. Reconvites continuam disponíveis para quem recusou/saiu.
 */
export function SupportChatInviteModal({
  open,
  sessionId,
  isLoading,
  currentUserId,
  participants,
  onConfirm,
  onClose,
}: SupportChatInviteModalProps) {
  const [query, setQuery] = useState("");
  const [selectedUserId, setSelectedUserId] = useState("");
  const debouncedQuery = useDebouncedValue(query, SEARCH_DEBOUNCE_MS);
  const candidatesQuery = useSupportChatCollaboratorCandidates(
    sessionId ?? undefined,
    debouncedQuery,
    open,
  );

  // Limpa a busca a cada abertura/fechamento (o pai mantém o modal montado).
  useEffect(() => {
    setQuery("");
    setSelectedUserId("");
  }, [open, sessionId]);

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
      (candidatesQuery.data ?? [])
        .filter((candidate) => !blockedUserIds.has(candidate.id))
        .sort((a, b) =>
          candidateName(a).localeCompare(candidateName(b), "pt-BR", { sensitivity: "base" }),
        ),
    [blockedUserIds, candidatesQuery.data],
  );

  const filtered = useMemo(() => {
    const needle = normalizeSearch(query);
    if (!needle) return candidates;
    return candidates.filter((candidate) =>
      normalizeSearch(
        `${candidate.displayName ?? ""} ${candidate.username ?? ""} ${candidate.email ?? ""}`,
      ).includes(needle),
    );
  }, [candidates, query]);

  // A busca nunca pode deixar selecionado um usuário que sumiu da lista visível.
  useEffect(() => {
    if (!open) return;
    if (!filtered.some((candidate) => candidate.id === selectedUserId)) {
      setSelectedUserId(filtered[0]?.id ?? "");
    }
  }, [filtered, open, selectedUserId]);

  if (!open) return null;

  const waitingForCandidates =
    query.trim() !== debouncedQuery.trim() || candidatesQuery.isFetching;
  const loadFailed = candidatesQuery.isError;
  const trimmedQuery = query.trim();

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isLoading && !waitingForCandidates && selectedUserId) onConfirm(selectedUserId);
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
            aria-describedby="support-chat-invite-results-status"
            className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
          />
        </div>

        <div className="mt-3">
          <label htmlFor="support-chat-invite-user" className="mb-1.5 block text-xs font-medium text-foreground">
            Usuário interno
          </label>
          <div id="support-chat-invite-results-status" aria-live="polite">
            {waitingForCandidates ? (
              <p role="status" className="text-xs text-muted">Buscando candidatos…</p>
            ) : loadFailed ? (
              <p role="alert" className="text-xs text-danger">
                Não foi possível carregar os candidatos a apoio.
              </p>
            ) : candidates.length === 0 ? (
              <p role="status" className="text-xs text-muted">
                {trimmedQuery
                  ? "Nenhum candidato corresponde à busca."
                  : "Nenhum candidato elegível encontrado. Todos já participam ou não têm permissão para apoiar o chat."}
              </p>
            ) : filtered.length === 0 ? (
              <p role="status" className="text-xs text-muted">Nenhum candidato corresponde à busca.</p>
            ) : (
              <select
                id="support-chat-invite-user"
                className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                value={selectedUserId}
                onChange={(event) => setSelectedUserId(event.target.value)}
              >
                {filtered.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidateOptionLabel(candidate)}
                  </option>
                ))}
              </select>
            )}
          </div>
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
            disabled={isLoading || waitingForCandidates || loadFailed || filtered.length === 0 || !selectedUserId}
          >
            {isLoading ? "Convidando…" : "Convidar"}
          </Button>
        </div>
      </form>
    </div>
  );
}
