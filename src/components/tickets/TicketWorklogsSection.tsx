import { useEffect, useState } from 'react';
import { Badge, Button, Icon, Input } from '@/components/ui';
import {
  useCreateTicketWorklog,
  useDeleteTicketWorklog,
  useTicketWorklogs,
  useUpdateTicketWorklog,
} from '@/hooks/useTickets';
import { formatDateTime } from '@/utils/format';
import toast from 'react-hot-toast';

interface TimerStorageState {
  running: boolean;
  startedAtMs: number | null;
  accumulatedMs: number;
}

function formatDurationMinutes(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

function formatStopwatch(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

function loadTimer(key: string): TimerStorageState {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { running: false, startedAtMs: null, accumulatedMs: 0 };
    const parsed = JSON.parse(raw) as Partial<TimerStorageState>;
    return {
      running: Boolean(parsed.running),
      startedAtMs: typeof parsed.startedAtMs === 'number' ? parsed.startedAtMs : null,
      accumulatedMs: typeof parsed.accumulatedMs === 'number' ? parsed.accumulatedMs : 0,
    };
  } catch {
    return { running: false, startedAtMs: null, accumulatedMs: 0 };
  }
}

export function TicketWorklogsSection({
  ticketId,
  canEdit,
}: {
  ticketId: string;
  canEdit: boolean;
}) {
  const storageKey = `ticket-worklog-timer:${ticketId}`;
  const worklogs = useTicketWorklogs(ticketId);
  const createWorklog = useCreateTicketWorklog();
  const updateWorklog = useUpdateTicketWorklog();
  const deleteWorklog = useDeleteTicketWorklog();

  const [timer, setTimer] = useState<TimerStorageState>(() => loadTimer(storageKey));
  const [loadedKey, setLoadedKey] = useState(storageKey);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualMinutes, setManualMinutes] = useState('15');
  const [description, setDescription] = useState('');
  const [isBillable, setIsBillable] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editMinutes, setEditMinutes] = useState('15');
  const [editDescription, setEditDescription] = useState('');
  const [editBillable, setEditBillable] = useState(true);

  useEffect(() => {
    setTimer(loadTimer(storageKey));
    setLoadedKey(storageKey);
  }, [storageKey]);

  useEffect(() => {
    if (loadedKey !== storageKey) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(timer));
    } catch {
      // ignora quota/storage indisponivel
    }
  }, [loadedKey, storageKey, timer]);

  useEffect(() => {
    if (!timer.running) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [timer.running]);

  const elapsedMs =
    timer.accumulatedMs +
    (timer.running && timer.startedAtMs ? Math.max(0, nowMs - timer.startedAtMs) : 0);

  const startTimer = () => {
    const now = Date.now();
    setNowMs(now);
    setTimer((prev) => ({
      running: true,
      startedAtMs: now,
      accumulatedMs: prev.accumulatedMs,
    }));
  };

  const pauseTimer = () => {
    const now = Date.now();
    setTimer((prev) => ({
      running: false,
      startedAtMs: null,
      accumulatedMs:
        prev.accumulatedMs +
        (prev.running && prev.startedAtMs ? Math.max(0, now - prev.startedAtMs) : 0),
    }));
  };

  const resetTimer = () => {
    setTimer({ running: false, startedAtMs: null, accumulatedMs: 0 });
  };

  const commitMinutes = (minutes: number, desc?: string, onDone?: () => void) => {
    createWorklog.mutate(
      {
        ticketId,
        data: {
          minutes,
          description: desc?.trim() || undefined,
          isBillable,
        },
      },
      {
        onSuccess: () => {
          toast.success('Tempo registrado');
          setDescription('');
          onDone?.();
        },
        onError: (err) => {
          toast.error(err instanceof Error ? err.message : 'Falha ao registrar tempo');
        },
      },
    );
  };

  const saveTimerEntry = () => {
    const minutes = Math.max(1, Math.round(elapsedMs / 60000));
    commitMinutes(minutes, description || 'Atendimento cronometrado', resetTimer);
  };

  const submitManual = (e: React.FormEvent) => {
    e.preventDefault();
    const minutes = Number.parseInt(manualMinutes, 10);
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 14400) {
      toast.error('Informe entre 1 e 14.400 minutos.');
      return;
    }
    commitMinutes(minutes, description, () => setShowManualForm(false));
  };

  const data = worklogs.data;
  const items = data?.items ?? [];

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Icon name="timer" className="h-4 w-4" />
          <p className="text-sm font-medium">Tempo &amp; Worklogs</p>
        </div>
        <span className="text-xs font-semibold text-foreground">
          {formatDurationMinutes(data?.totalMinutes ?? 0)}
        </span>
      </div>

      {(data?.totalMinutes ?? 0) > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          <Badge color="success">
            Faturável: {formatDurationMinutes(data?.billableMinutes ?? 0)}
          </Badge>
          {(data?.nonBillableMinutes ?? 0) > 0 && (
            <Badge>
              Não faturável: {formatDurationMinutes(data?.nonBillableMinutes ?? 0)}
            </Badge>
          )}
        </div>
      )}

      {canEdit && (
        <div className="mb-2 space-y-2 rounded-lg border border-border/70 bg-surface-light/40 p-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
              {formatStopwatch(elapsedMs)}
            </span>
            <div className="flex items-center gap-1">
              {!timer.running ? (
                <Button size="sm" variant="secondary" type="button" onClick={startTimer}>
                  Iniciar
                </Button>
              ) : (
                <Button size="sm" variant="secondary" type="button" onClick={pauseTimer}>
                  Pausar
                </Button>
              )}
              {elapsedMs > 0 && (
                <>
                  <Button
                    size="sm"
                    variant="primary"
                    type="button"
                    loading={createWorklog.isPending}
                    onClick={saveTimerEntry}
                  >
                    Salvar
                  </Button>
                  <button
                    type="button"
                    onClick={resetTimer}
                    title="Descartar cronômetro"
                    className="rounded p-1 text-muted hover:text-foreground"
                  >
                    <Icon name="close" className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px]">
            <label className="flex cursor-pointer items-center gap-1.5 text-muted-foreground">
              <input
                type="checkbox"
                checked={isBillable}
                onChange={(e) => setIsBillable(e.target.checked)}
              />
              Faturável
            </label>
            <button
              type="button"
              onClick={() => setShowManualForm((v) => !v)}
              className="text-primary hover:underline"
            >
              {showManualForm ? 'Fechar lançamento' : '+ Lançar manual'}
            </button>
          </div>

          {showManualForm && (
            <form onSubmit={submitManual} className="space-y-1.5 pt-1">
              <div className="flex items-center gap-1.5">
                <Input
                  type="number"
                  min={1}
                  max={14400}
                  value={manualMinutes}
                  onChange={(e) => setManualMinutes(e.target.value)}
                  placeholder="Minutos"
                  className="w-24"
                />
                <Input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="O que foi feito..."
                  className="flex-1"
                />
              </div>
              <Button
                size="sm"
                variant="primary"
                type="submit"
                loading={createWorklog.isPending}
                className="w-full"
              >
                Registrar tempo
              </Button>
            </form>
          )}
        </div>
      )}

      {items.length > 0 && (
        <ul className="space-y-1.5">
          {items.slice(0, 5).map((item) => (
            <li
              key={item.id}
              className="rounded-lg border border-border/60 bg-surface-light/30 px-2 py-1.5 text-xs"
            >
              {editingId === item.id ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const mins = Number.parseInt(editMinutes, 10);
                    if (!Number.isFinite(mins) || mins < 1 || mins > 14400) {
                      toast.error('Informe entre 1 e 14.400 minutos.');
                      return;
                    }
                    updateWorklog.mutate(
                      {
                        ticketId,
                        worklogId: item.id,
                        data: {
                          minutes: mins,
                          description: editDescription.trim(),
                          isBillable: editBillable,
                        },
                      },
                      {
                        onSuccess: () => {
                          toast.success('Worklog atualizado');
                          setEditingId(null);
                        },
                        onError: () => toast.error('Não foi possível atualizar o worklog.'),
                      },
                    );
                  }}
                  className="space-y-1.5"
                >
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="number"
                      min={1}
                      max={14400}
                      value={editMinutes}
                      onChange={(e) => setEditMinutes(e.target.value)}
                      className="w-20"
                    />
                    <Input
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                      placeholder="Descrição..."
                      className="flex-1"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={editBillable}
                        onChange={(e) => setEditBillable(e.target.checked)}
                      />
                      Faturável
                    </label>
                    <div className="flex items-center gap-1">
                      <Button size="sm" variant="secondary" type="button" onClick={() => setEditingId(null)}>
                        Cancelar
                      </Button>
                      <Button size="sm" variant="primary" type="submit" loading={updateWorklog.isPending}>
                        Salvar
                      </Button>
                    </div>
                  </div>
                </form>
              ) : (
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-foreground">
                        {formatDurationMinutes(item.minutes)}
                      </span>
                      <span className="text-[11px] text-muted">
                        {item.isBillable ? '· Faturável' : '· Interno'}
                      </span>
                    </div>
                    {item.description && (
                      <p className="truncate text-muted-foreground" title={item.description}>
                        {item.description}
                      </p>
                    )}
                    <p className="text-[11px] text-muted">
                      {item.userName} · {formatDateTime(item.workDate)}
                    </p>
                  </div>
                  {canEdit && (
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(item.id);
                          setEditMinutes(String(item.minutes));
                          setEditDescription(item.description ?? '');
                          setEditBillable(item.isBillable);
                        }}
                        aria-label="Editar worklog"
                        title="Editar worklog"
                        className="rounded p-0.5 text-muted hover:text-foreground"
                      >
                        <Icon name="edit" className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          deleteWorklog.mutate(
                            { ticketId, worklogId: item.id },
                            { onError: () => toast.error('Não foi possível remover o worklog.') },
                          )
                        }
                        aria-label="Remover worklog"
                        title="Remover worklog"
                        className="rounded p-0.5 text-muted hover:text-destructive"
                      >
                        <Icon name="delete" className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
