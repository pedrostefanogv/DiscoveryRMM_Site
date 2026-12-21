import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { SupportChatParticipant } from '@/api/support-chat';
import { Icon } from '@/components/ui';
import { SupportChatTeam } from './SupportChatTeam';
import { SupportHeaderPopover } from './SupportHeaderPopover';

interface SupportChatTeamMenuProps {
  sessionId: string;
  participants: SupportChatParticipant[];
  currentUserId: string | null;
  canManageParticipants: boolean;
  loading?: boolean;
  error?: boolean;
  onInvite: () => void;
  onRemove: (participant: SupportChatParticipant) => void;
}

/**
 * Botão compacto de Equipe no cabeçalho + popover/bottom-sheet. Tira o card
 * fixo do fluxo da conversa: a lista, remoção e Convite apoio só aparecem
 * quando o operador abre o painel.
 */
export function SupportChatTeamMenu({
  sessionId,
  participants,
  currentUserId,
  canManageParticipants,
  loading = false,
  error = false,
  onInvite,
  onRemove,
}: SupportChatTeamMenuProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelId = `support-chat-team-${useId().replace(/:/g, '')}`;

  useEffect(() => {
    setOpen(false);
  }, [sessionId]);

  const close = useCallback(() => setOpen(false), []);
  const closeAndFocusTrigger = useCallback(() => {
    setOpen(false);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  // Remover abre um ConfirmDialog no painel. O popover precisa sair antes para
  // não concorrer com o foco/Escape do modal (o modal cuida do próprio foco).
  const handleRemove = useCallback(
    (participant: SupportChatParticipant) => {
      setOpen(false);
      onRemove(participant);
    },
    [onRemove],
  );

  const teamCount = participants.filter(
    (participant) => participant.status === 'Active' || participant.status === 'Invited',
  ).length;

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        data-testid="support-chat-team-button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label="Equipe do atendimento"
        title={`Equipe do atendimento: ${teamCount} participante(s)`}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-surface-light px-2 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
      >
        <Icon name="group" className="h-3.5 w-3.5 text-muted" aria-hidden />
        <span className="hidden lg:inline">Equipe</span>
        {teamCount > 0 && (
          <span className="rounded-full bg-surface-hover px-1.5 text-[10px] leading-4 text-muted">
            {teamCount}
          </span>
        )}
      </button>

      <SupportHeaderPopover
        id={panelId}
        open={open}
        onClose={close}
        triggerRef={triggerRef}
        ariaLabel="Equipe do atendimento"
        align="left"
      >
        <SupportChatTeam
          participants={participants}
          currentUserId={currentUserId}
          canManageParticipants={canManageParticipants}
          loading={loading}
          error={error}
          embedded
          onClose={closeAndFocusTrigger}
          onInvite={() => {
            setOpen(false);
            onInvite();
          }}
          onRemove={handleRemove}
        />
      </SupportHeaderPopover>
    </div>
  );
}
