import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, Button, Icon, Input } from '@/components/ui';
import { useCreateTicketSubtask, useTicketSubtasks } from '@/hooks/useTickets';
import toast from 'react-hot-toast';

export function TicketSubtasksSection({
  ticketId,
  canEdit,
}: {
  ticketId: string;
  canEdit: boolean;
}) {
  const navigate = useNavigate();
  const subtasks = useTicketSubtasks(ticketId);
  const createSubtask = useCreateTicketSubtask();

  const [isAdding, setIsAdding] = useState(false);
  const [title, setTitle] = useState('');

  const data = subtasks.data;
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const completed = data?.completed ?? 0;
  const progressPercent = data?.progressPercent ?? 0;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    createSubtask.mutate(
      { ticketId, data: { title: trimmed } },
      {
        onSuccess: () => {
          toast.success('Sub-chamado criado');
          setTitle('');
          setIsAdding(false);
        },
        onError: (err) => {
          toast.error(err instanceof Error ? err.message : 'Erro ao criar sub-chamado');
        },
      },
    );
  };

  return (
    <div className="space-y-2">
      {data?.parent && (
        <button
          type="button"
          onClick={() => navigate(`/tickets/${data.parent!.id}`)}
          className="flex w-full items-center gap-1.5 rounded-lg border border-border/70 bg-surface-light/50 px-2.5 py-1.5 text-left text-xs transition-colors hover:border-primary/40 hover:bg-surface-light"
        >
          <Icon name="arrow_forward" className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span className="truncate text-muted-foreground">
            Pai: <strong className="text-foreground">{data.parent.title}</strong>
          </span>
        </button>
      )}

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Icon name="checklist" className="h-4 w-4" />
          <p className="text-sm font-medium">Sub-chamados</p>
          {total > 0 && (
            <Badge color={completed === total ? 'success' : undefined}>
              {completed}/{total}
            </Badge>
          )}
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => setIsAdding((v) => !v)}
            className="text-xs text-primary hover:underline"
          >
            {isAdding ? 'Cancelar' : '+ Sub-chamado'}
          </button>
        )}
      </div>

      {total > 0 && (
        <div className="space-y-1">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-light">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <p className="text-[11px] text-muted">{progressPercent}% concluído</p>
        </div>
      )}

      {isAdding && (
        <form onSubmit={handleCreate} className="flex items-center gap-1.5">
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Título do sub-chamado..."
            maxLength={200}
            className="flex-1"
          />
          <Button
            size="sm"
            variant="primary"
            type="submit"
            loading={createSubtask.isPending}
            disabled={!title.trim()}
          >
            Criar
          </Button>
        </form>
      )}

      {items.length > 0 && (
        <ul className="space-y-1">
          {items.map((child) => (
            <li key={child.id}>
              <button
                type="button"
                onClick={() => navigate(`/tickets/${child.id}`)}
                className="flex w-full items-center justify-between gap-2 rounded-lg border border-border/60 bg-surface-light/30 px-2 py-1.5 text-left text-xs transition-colors hover:border-primary/40 hover:bg-surface-light"
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <Icon
                    name={child.isCompleted ? 'check_circle' : 'schedule'}
                    className={`h-3.5 w-3.5 shrink-0 ${child.isCompleted ? 'text-success' : 'text-muted'}`}
                  />
                  <span
                    className={`truncate ${child.isCompleted ? 'line-through text-muted' : 'text-foreground'}`}
                    title={child.title}
                  >
                    {child.title}
                  </span>
                </div>
                {child.workflowStateName && (
                  <span className="shrink-0 text-[11px] text-muted">
                    {child.workflowStateName}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
