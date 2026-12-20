import { useId } from 'react';
import type { SupportChatParticipant, SupportChatParticipantStatus } from '@/api/support-chat';
import { Icon } from '@/components/ui';

// ─────────────────────────────────────────────────────────────────────────────
// Equipe do atendimento: participantes internos já vinculados à sessão.
//
// A UI apenas reflete a membership devolvida pelo servidor. Convite, remoção e
// transferência são recusados pelo backend para quem não é o Owner ativo;
// esconder os botões nunca substitui essa checagem.
// ─────────────────────────────────────────────────────────────────────────────

const STATUS_LABEL: Record<SupportChatParticipantStatus, string> = {
  Active: 'Ativo',
  Invited: 'Convite pendente',
  Declined: 'Recusou',
  Removed: 'Removido',
  Expired: 'Convite expirado',
};

const STATUS_CLASS: Record<SupportChatParticipantStatus, string> = {
  Active: 'text-success',
  Invited: 'text-warning',
  Declined: 'text-danger',
  Removed: 'text-muted-foreground',
  Expired: 'text-muted-foreground',
};

function displayName(participant: SupportChatParticipant): string {
  return participant.displayName?.trim() || 'Usuário interno';
}

function roleLabel(participant: SupportChatParticipant): string {
  return participant.role === 'Owner' ? 'Responsável' : 'Apoio';
}

function canBeRemoved(participant: SupportChatParticipant): boolean {
  return (
    participant.role === 'Collaborator' &&
    (participant.status === 'Active' || participant.status === 'Invited')
  );
}

interface SupportChatTeamProps {
  participants: SupportChatParticipant[];
  currentUserId: string | null;
  /** Owner ativo + permissão de edição + conversa ainda não terminal. */
  canManageParticipants: boolean;
  loading?: boolean;
  error?: boolean;
  /** Quando dentro do popover, o contêiner externo já fornece borda/fundo. */
  embedded?: boolean;
  onClose?: () => void;
  onInvite?: () => void;
  onRemove?: (participant: SupportChatParticipant) => void;
}

export function SupportChatTeam({
  participants,
  currentUserId,
  canManageParticipants,
  loading = false,
  error = false,
  embedded = false,
  onClose,
  onInvite,
  onRemove,
}: SupportChatTeamProps) {
  const activeCount = participants.filter((participant) => participant.status === 'Active').length;
  const pendingCount = participants.filter((participant) => participant.status === 'Invited').length;

  return (
    <section
      aria-label="Equipe do atendimento"
      className={
        embedded
          ? "bg-surface px-3 py-2.5"
          : "rounded-xl border border-border bg-surface-light/50 px-3 py-2"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <h3 className="text-xs font-semibold text-foreground">Equipe</h3>
          <span className="text-[11px] text-muted">
            {activeCount} ativo(s)
            {pendingCount > 0 ? ` · ${pendingCount} convite(s) pendente(s)` : ''}
          </span>
        </div>
        {canManageParticipants && onInvite && (
          <button
            type="button"
            onClick={onInvite}
            className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-primary transition-colors hover:bg-primary/20"
          >
            <Icon name="person_add" className="h-3.5 w-3.5" aria-hidden />
            Convidar apoio
          </button>
        )}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar equipe do atendimento"
            title="Fechar equipe"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            <Icon name="close" className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>

      {loading && participants.length === 0 ? (
        <p className="mt-2 text-[11px] text-muted">Carregando equipe…</p>
      ) : error && participants.length === 0 ? (
        <p className="mt-2 text-[11px] text-danger">Não foi possível carregar a equipe agora.</p>
      ) : participants.length === 0 ? (
        <p className="mt-2 text-[11px] text-muted">Nenhum participante interno encontrado.</p>
      ) : (
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Participantes internos">
          {participants.map((participant) => {
            const name = displayName(participant);
            const self = participant.userId === currentUserId;
            const removable = canManageParticipants && canBeRemoved(participant);
            const removalLabel =
              participant.status === 'Invited'
                ? `Cancelar convite de ${name}`
                : `Remover acesso de ${name}`;
            return (
              <li
                key={participant.id}
                className={`inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-1 text-[11px] ${
                  participant.status === 'Active'
                    ? 'border-border bg-surface text-foreground'
                    : 'border-border/70 bg-surface/60 text-muted'
                }`}
              >
                <span className="max-w-[13rem] truncate font-medium">
                  {name}
                  {self ? ' (você)' : ''}
                </span>
                <span className="text-muted">· {roleLabel(participant)}</span>
                <span
                  className={`whitespace-nowrap ${STATUS_CLASS[participant.status] ?? 'text-muted'}`}
                >
                  · {STATUS_LABEL[participant.status] ?? participant.status}
                </span>
                {removable && onRemove && (
                  <button
                    type="button"
                    aria-label={removalLabel}
                    title={removalLabel}
                    onClick={() => onRemove(participant)}
                    className="ml-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-danger/10 hover:text-danger"
                  >
                    <Icon name="close" className="h-3.5 w-3.5" aria-hidden />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-2 text-[11px] leading-relaxed text-muted">
        Mensagens de colaboradores são visíveis à pessoa atendida. O convite não dá
        acesso à tela remota nem a outras conversas.
      </p>
    </section>
  );
}

interface SupportPendingInvitesProps {
  invites: SupportChatParticipant[];
  /** Qual convite está sendo respondido e qual ação foi escolhida. */
  responseInFlight?: { participantId: string; accept: boolean } | null;
  onAccept: (invite: SupportChatParticipant) => void;
  onDecline: (invite: SupportChatParticipant) => void;
}

export function SupportPendingInvites({
  invites,
  responseInFlight = null,
  onAccept,
  onDecline,
}: SupportPendingInvitesProps) {
  const idBase = useId();
  if (invites.length === 0) return null;

  return (
    <section
      aria-label="Convites pendentes de apoio"
      className="space-y-2 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2.5"
    >
      {invites.map((invite, index) => {
        const inviter = invite.invitedByName?.trim() || 'O responsável';
        const titleId = `${idBase}-${index}-title`;
        const busy = responseInFlight?.participantId === invite.id;
        const accepting = Boolean(busy && responseInFlight?.accept);
        const respondingSomething = responseInFlight !== null;
        return (
          <article key={invite.id} aria-labelledby={titleId}>
            <p id={titleId} className="text-xs font-semibold text-foreground">
              {inviter} convidou você para acompanhar esta conversa como apoio.
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">
              Ao aceitar, você verá o histórico e os anexos desta conversa e poderá enviar
              mensagens visíveis à pessoa atendida. O convite não dá acesso à tela remota
              nem a outras conversas.
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={respondingSomething}
                onClick={() => onAccept(invite)}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-60"
              >
                <Icon name="check" className="h-3.5 w-3.5" aria-hidden />
                {accepting ? 'Aceitando…' : 'Aceitar convite'}
              </button>
              <button
                type="button"
                disabled={respondingSomething}
                onClick={() => onDecline(invite)}
                className="inline-flex min-h-9 items-center rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-surface-hover disabled:cursor-wait disabled:opacity-60"
              >
                {busy && !accepting ? 'Recusando…' : 'Recusar'}
              </button>
            </div>
          </article>
        );
      })}
    </section>
  );
}
