import { useMemo, useState } from 'react';
import { Badge, Button, Icon, Input, Select } from '@/components/ui';
import { useIamUsers } from '@/hooks/useIdentity';
import {
  useCancelTicketApproval,
  useCreateTicketApproval,
  useDecideTicketApproval,
  useTicketApprovals,
} from '@/hooks/useTickets';
import { formatDateTime } from '@/utils/format';
import toast from 'react-hot-toast';
import type { TicketApprovalStatus } from '@/api/tickets';

const STATUS_BADGE: Record<TicketApprovalStatus, { label: string; color: 'warning' | 'success' | 'danger' | 'slate' }> = {
  Pending: { label: 'Pendente', color: 'warning' },
  Approved: { label: 'Aprovado', color: 'success' },
  Rejected: { label: 'Rejeitado', color: 'danger' },
  Cancelled: { label: 'Cancelado', color: 'slate' },
};

export function TicketApprovalsSection({
  ticketId,
  canEdit,
  canDelete,
  currentUserId,
}: {
  ticketId: string;
  canEdit: boolean;
  canDelete: boolean;
  currentUserId: string | null;
}) {
  const approvalsQuery = useTicketApprovals(ticketId);
  const createApproval = useCreateTicketApproval();
  const decideApproval = useDecideTicketApproval();
  const cancelApproval = useCancelTicketApproval();

  const [isAdding, setIsAdding] = useState(false);
  const iamUsers = useIamUsers(canEdit && isAdding);
  const [title, setTitle] = useState('');
  const [reason, setReason] = useState('');
  const [selectedApprovers, setSelectedApprovers] = useState<string[]>([]);
  const [pickerValue, setPickerValue] = useState('');
  const [pauseSla, setPauseSla] = useState(true);
  const [blockClose, setBlockClose] = useState(true);
  const [commentsByApproval, setCommentsByApproval] = useState<Record<string, string>>({});

  const usersById = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of iamUsers.data ?? []) {
      map.set(u.id, u.fullName?.trim() || u.login);
    }
    return map;
  }, [iamUsers.data]);

  const availableApproverOptions = useMemo(() => {
    const selectedSet = new Set(selectedApprovers);
    return [
      { value: '', label: 'Selecionar aprovador...' },
      ...(iamUsers.data ?? [])
        .filter((u) => u.isActive && !selectedSet.has(u.id))
        .map((u) => ({
          value: u.id,
          label: u.fullName?.trim() ? `${u.fullName} (${u.login})` : u.login,
        })),
    ];
  }, [iamUsers.data, selectedApprovers]);

  const data = approvalsQuery.data;
  const items = data?.items ?? [];
  const pendingCount = data?.pendingCount ?? 0;

  const handleAddApprover = (userId: string) => {
    if (!userId) return;
    setSelectedApprovers((prev) => (prev.includes(userId) ? prev : [...prev, userId]));
    setPickerValue('');
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      toast.error('Informe o título/motivo da aprovação.');
      return;
    }
    if (selectedApprovers.length === 0) {
      toast.error('Selecione pelo menos um aprovador.');
      return;
    }
    createApproval.mutate(
      {
        ticketId,
        data: {
          title: trimmedTitle,
          approverUserIds: selectedApprovers,
          reason: reason.trim() || undefined,
          pauseSla,
          blockCloseUntilApproved: blockClose,
        },
      },
      {
        onSuccess: () => {
          toast.success(
            selectedApprovers.length > 1
              ? `${selectedApprovers.length} aprovações solicitadas`
              : 'Aprovação solicitada',
          );
          setTitle('');
          setReason('');
          setSelectedApprovers([]);
          setIsAdding(false);
        },
        onError: (err) => {
          toast.error(err instanceof Error ? err.message : 'Erro ao solicitar aprovação');
        },
      },
    );
  };

  const handleDecision = (approvalId: string, approved: boolean) => {
    const comment = (commentsByApproval[approvalId] ?? '').trim() || undefined;
    decideApproval.mutate(
      { ticketId, approvalId, data: { approved, comment } },
      {
        onSuccess: () => {
          toast.success(approved ? 'Aprovação registrada' : 'Rejeição registrada');
          setCommentsByApproval((prev) => {
            const next = { ...prev };
            delete next[approvalId];
            return next;
          });
        },
        onError: (err) => {
          toast.error(err instanceof Error ? err.message : 'Erro ao registrar decisão');
        },
      },
    );
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Icon name="verified_user" className="h-4 w-4" />
          <p className="text-sm font-medium">Aprovações</p>
          {pendingCount > 0 && <Badge color="warning">{pendingCount} pendente(s)</Badge>}
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => setIsAdding((v) => !v)}
            className="text-xs text-primary hover:underline"
          >
            {isAdding ? 'Cancelar' : '+ Solicitar aprovação'}
          </button>
        )}
      </div>

      {data?.templateRequiresApproval && items.length === 0 && (
        <div className="rounded-lg border border-warning/40 bg-warning/10 p-2 text-xs text-foreground">
          <p className="font-medium">Este modelo requer aprovação.</p>
          {data.templateApprovalPrompt && (
            <p className="mt-0.5 text-muted-foreground">{data.templateApprovalPrompt}</p>
          )}
        </div>
      )}

      {isAdding && (
        <form
          onSubmit={handleCreate}
          className="space-y-2 rounded-lg border border-border/70 bg-surface-light/40 p-2.5"
        >
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="O que precisa ser aprovado? (ex: Restaurar backup financeiro)"
            maxLength={200}
          />
          <Select
            value={pickerValue}
            onChange={(e) => handleAddApprover(e.target.value)}
            options={availableApproverOptions}
          />
          {selectedApprovers.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {selectedApprovers.map((uid) => (
                <span
                  key={uid}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] text-foreground"
                >
                  {usersById.get(uid) ?? uid}
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedApprovers((prev) => prev.filter((id) => id !== uid))
                    }
                    className="text-muted hover:text-destructive"
                    aria-label="Remover aprovador"
                  >
                    <Icon name="close" className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Detalhes / contexto adicional (opcional)"
            maxLength={1000}
          />
          <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={pauseSla}
                onChange={(e) => setPauseSla(e.target.checked)}
              />
              Pausar SLA enquanto aguarda
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={blockClose}
                onChange={(e) => setBlockClose(e.target.checked)}
              />
              Bloquear fechamento
            </label>
          </div>
          <Button
            size="sm"
            variant="primary"
            type="submit"
            loading={createApproval.isPending}
            className="w-full"
          >
            Enviar solicitação
          </Button>
        </form>
      )}

      {items.length > 0 && (
        <ul className="space-y-2">
          {items.map((item) => {
            const badge = STATUS_BADGE[item.status] ?? { label: item.status, color: 'slate' as const };
            const isPending = item.status === 'Pending';
            const canDecide =
              isPending && ((currentUserId && item.approverUserId === currentUserId) || canDelete);
            const canCancel =
              isPending &&
              canEdit &&
              ((currentUserId && item.requestedByUserId === currentUserId) || canDelete);

            return (
              <li
                key={item.id}
                className="space-y-1.5 rounded-lg border border-border/70 bg-surface-light/30 p-2 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">{item.title}</p>
                    <p className="text-[11px] text-muted-foreground">
                      Aprovador: <strong className="text-foreground">{item.approverName}</strong>
                    </p>
                  </div>
                  <Badge color={badge.color}>{badge.label}</Badge>
                </div>

                {item.reason && (
                  <p className="text-[11px] text-muted-foreground">{item.reason}</p>
                )}

                {item.decisionComment && (
                  <p className="rounded bg-surface px-2 py-1 text-[11px] text-foreground">
                    “{item.decisionComment}”
                  </p>
                )}

                <p className="text-[11px] text-muted">
                  Solicitado em {formatDateTime(item.createdAt)}
                  {item.decidedAt && ` · Decidido em ${formatDateTime(item.decidedAt)}`}
                </p>

                {canDecide && (
                  <div className="space-y-1.5 border-t border-border/60 pt-1.5">
                    <Input
                      value={commentsByApproval[item.id] ?? ''}
                      onChange={(e) =>
                        setCommentsByApproval((prev) => ({
                          ...prev,
                          [item.id]: e.target.value,
                        }))
                      }
                      placeholder="Comentário / justificativa (opcional)"
                    />
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="primary"
                        type="button"
                        loading={decideApproval.isPending}
                        onClick={() => handleDecision(item.id, true)}
                        className="flex-1"
                      >
                        Aprovar
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        type="button"
                        loading={decideApproval.isPending}
                        onClick={() => handleDecision(item.id, false)}
                        className="flex-1"
                      >
                        Rejeitar
                      </Button>
                    </div>
                  </div>
                )}

                {canCancel && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        cancelApproval.mutate(
                          { ticketId, approvalId: item.id },
                          {
                            onSuccess: () => toast.success('Solicitação cancelada'),
                            onError: () => toast.error('Não foi possível cancelar'),
                          },
                        )
                      }
                      className="text-[11px] text-muted hover:text-destructive hover:underline"
                    >
                      Cancelar solicitação
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
