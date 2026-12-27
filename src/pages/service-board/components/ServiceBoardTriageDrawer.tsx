import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import { Badge, Button, Icon, Input, Select, TextArea } from "@/components/ui";
import { TicketStateBadge } from "@/components/tickets/TicketStateBadge";
import {
  useAddComment,
  useCreateTicketWorklog,
  useTicket,
  useTicketComments,
  useUpdateTicket,
  useUpdateTicketWorkflow,
} from "@/hooks/useTickets";
import { useTicketCapabilities } from "@/hooks/useTicketCapabilities";
import { useWorkflowStates } from "@/hooks/useWorkflow";
import { useIamUsers } from "@/hooks/useIdentity";
import type { ServiceBoardItemDto } from "@/api/serviceBoard";
import { formatDateTime } from "@/utils/format";
import {
  formatAge,
  getSlaBadgeInfo,
  KIND_META,
  normalizePriority,
  resolveItemHref,
  statusBadgeColor,
  translateStatus,
} from "../serviceBoardUtils";

interface ServiceBoardTriageDrawerProps {
  item: ServiceBoardItemDto;
  currentUserId: string | null;
  onClose: () => void;
  onUpdated: () => void;
}

const WORKLOG_PRESETS = [15, 30, 60];

export function ServiceBoardTriageDrawer({
  item,
  currentUserId,
  onClose,
  onUpdated,
}: ServiceBoardTriageDrawerProps) {
  const isTicket = item.kind === "ticket";
  const href = resolveItemHref(item);
  const meta = KIND_META[item.kind];
  const prio = normalizePriority(item.priority);
  const sla = getSlaBadgeInfo(item);
  const ageLabel = formatAge(item.ageHours);

  return (
    <aside
      data-testid="service-board-drawer"
      aria-label="Painel rápido de triagem"
      className="flex h-full max-h-[calc(100vh-8rem)] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-lg"
    >
      {/* Cabeçalho do drawer */}
      <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3.5">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${meta.iconBoxClass}`}
            >
              <Icon name={meta.icon} className="h-3.5 w-3.5" />
            </span>
            <span className="text-xs font-semibold text-muted">{meta.label}</span>
            {item.shortCode && (
              <span className="font-mono text-xs text-muted">{item.shortCode}</span>
            )}
            <Badge color={prio.color}>{prio.label}</Badge>
            {item.isAiEscalated && (
              <Badge color="accent" className="gap-1">
                <Icon name="auto_awesome" className="h-3 w-3" />
                Escalonamento IA
              </Badge>
            )}
          </div>
          <h2 className="line-clamp-2 text-sm font-bold text-foreground" title={item.title}>
            {item.title}
          </h2>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar painel lateral"
          className="rounded-lg p-1.5 text-muted hover:bg-surface-light hover:text-foreground"
        >
          <Icon name="close" className="h-4 w-4" />
        </button>
      </div>

      {/* Corpo com scroll independente */}
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3.5">
        {/* Contexto comum */}
        <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-surface-light/60 p-3 text-xs">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Cliente / Site</p>
            <p className="mt-0.5 truncate font-medium text-foreground">
              {item.clientName ?? "—"}
              {item.siteName ? ` › ${item.siteName}` : ""}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">
              {sla ? "SLA" : "Idade"}
            </p>
            <div className="mt-0.5">
              {sla ? (
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${sla.className}`}
                >
                  <Icon name={sla.icon} className="h-3 w-3" />
                  {sla.label}
                </span>
              ) : (
                <span className="font-medium text-foreground">{ageLabel ?? "—"}</span>
              )}
            </div>
          </div>
          {item.departmentName && (
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Departamento</p>
              <p className="mt-0.5 truncate font-medium text-foreground">{item.departmentName}</p>
            </div>
          )}
          {item.agentName && (
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Máquina</p>
              <p className="mt-0.5 truncate font-medium text-foreground">{item.agentName}</p>
            </div>
          )}
        </div>

        {isTicket ? (
          <TicketDrawerBody
            key={item.id}
            item={item}
            currentUserId={currentUserId}
            onUpdated={onUpdated}
          />
        ) : (
          <OperationalDrawerBody item={item} />
        )}
      </div>

      {/* Rodapé com navegação para tela completa */}
      <div className="flex items-center justify-between gap-2 border-t border-border bg-surface-light/40 px-4 py-2.5">
        <span className="text-[11px] text-muted">Esc para fechar</span>
        <Link to={href}>
          <Button variant="secondary" size="sm">
            <Icon name="open_in_new" className="h-3.5 w-3.5" />
            {isTicket ? "Abrir chamado completo" : "Abrir detalhes"}
          </Button>
        </Link>
      </div>
    </aside>
  );
}

function TicketDrawerBody({
  item,
  currentUserId,
  onUpdated,
}: {
  item: ServiceBoardItemDto;
  currentUserId: string | null;
  onUpdated: () => void;
}) {
  const [replyText, setReplyText] = useState("");
  const [isInternal, setIsInternal] = useState(true);
  const [worklogMinutes, setWorklogMinutes] = useState("30");
  const [worklogDesc, setWorklogDesc] = useState("");
  const [worklogBillable, setWorklogBillable] = useState(true);

  const ticketQuery = useTicket(item.id);
  const commentsQuery = useTicketComments(item.id, { limit: 6 });
  const { capabilities } = useTicketCapabilities(item.id);
  const statesQuery = useWorkflowStates(item.clientId ?? undefined);
  const usersQuery = useIamUsers();

  const updateTicket = useUpdateTicket();
  const updateWorkflow = useUpdateTicketWorkflow();
  const addComment = useAddComment();
  const createWorklog = useCreateTicketWorklog();

  const ticket = ticketQuery.data;
  const effectiveStateId = ticket?.workflowStateId ?? item.workflowStateId ?? "";
  const effectiveAssignee = ticket?.assignedToUserId ?? item.assignedToUserId ?? "";

  const availableStates = useMemo(() => {
    const all = statesQuery.data ?? [];
    if (capabilities.canTreat || capabilities.shadowMode) return all;
    if (capabilities.closableStateIds.length > 0) {
      const allowed = new Set(capabilities.closableStateIds);
      return all.filter((s) => allowed.has(s.id) || s.id === effectiveStateId);
    }
    return all;
  }, [statesQuery.data, capabilities, effectiveStateId]);

  const userOptions = useMemo(() => {
    const users = usersQuery.data ?? [];
    return [
      { value: "", label: "Sem responsável" },
      ...users.map((u) => ({
        value: u.id,
        label: u.fullName || u.login || u.email || u.id,
      })),
    ];
  }, [usersQuery.data]);

  const comments = useMemo(() => {
    const raw = commentsQuery.data as unknown as
      | { items?: Array<{ id: string; author?: string; content?: string; isInternal?: boolean; createdAt?: string }> }
      | Array<{ id: string; author?: string; content?: string; isInternal?: boolean; createdAt?: string }>
      | undefined;
    if (!raw) return [];
    const list = Array.isArray(raw) ? raw : (raw.items ?? []);
    return list.slice(-5);
  }, [commentsQuery.data]);

  const canModify = capabilities.canTreat || item.canTreat !== false;

  const handleClaim = async () => {
    if (!currentUserId) return;
    try {
      await updateTicket.mutateAsync({
        id: item.id,
        data: { assignedToUserId: currentUserId },
      });
      toast.success("Chamado assumido!");
      onUpdated();
    } catch {
      toast.error("Não foi possível assumir o chamado.");
    }
  };

  const handleAssignChange = async (userId: string) => {
    try {
      await updateTicket.mutateAsync({
        id: item.id,
        data: { assignedToUserId: userId || null },
      });
      toast.success(userId ? "Responsável atualizado." : "Chamado marcado como sem dono.");
      onUpdated();
    } catch {
      toast.error("Não foi possível alterar o responsável.");
    }
  };

  const handleStateChange = async (nextStateId: string) => {
    if (!nextStateId || nextStateId === effectiveStateId) return;
    try {
      await updateWorkflow.mutateAsync({
        id: item.id,
        data: { workflowStateId: nextStateId },
      });
      toast.success("Status atualizado.");
      onUpdated();
    } catch {
      toast.error("Transição de status não permitida.");
    }
  };

  const canUseInternalNotes = capabilities.canSeeInternalNotes;
  const effectiveIsInternal = canUseInternalNotes && isInternal;

  const handleSendComment = async () => {
    const trimmed = replyText.trim();
    if (!trimmed) return;
    try {
      await addComment.mutateAsync({
        id: item.id,
        data: { content: trimmed, isInternal: effectiveIsInternal },
      });
      setReplyText("");
      toast.success(effectiveIsInternal ? "Nota interna adicionada." : "Resposta enviada.");
      onUpdated();
    } catch {
      toast.error("Erro ao enviar comentário.");
    }
  };

  const handleLogWorklog = async () => {
    const minutes = Number(worklogMinutes);
    if (!Number.isFinite(minutes) || minutes <= 0) {
      toast.error("Informe um tempo válido em minutos.");
      return;
    }
    try {
      await createWorklog.mutateAsync({
        ticketId: item.id,
        data: {
          minutes: Math.round(minutes),
          description: worklogDesc.trim() || undefined,
          isBillable: worklogBillable,
        },
      });
      setWorklogDesc("");
      toast.success(`${Math.round(minutes)} min lançados (${worklogBillable ? "faturável" : "não faturável"}).`);
      onUpdated();
    } catch {
      toast.error("Erro ao registrar worklog.");
    }
  };

  return (
    <>
      {/* Controles rápidos: status, responsável e assumir */}
      <div className="space-y-3 rounded-xl border border-border bg-surface p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-foreground">Triagem rápida</span>
          {currentUserId && effectiveAssignee !== currentUserId && canModify && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => void handleClaim()}
              disabled={updateTicket.isPending}
            >
              <Icon name="how_to_reg" className="h-3.5 w-3.5" />
              Assumir para mim
            </Button>
          )}
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-muted">Status</label>
            <Select
              aria-label="Status do chamado"
              value={effectiveStateId}
              disabled={updateWorkflow.isPending || availableStates.length === 0 || (!canModify && capabilities.closableStateIds.length === 0)}
              onChange={(e) => void handleStateChange(e.target.value)}
              options={
                availableStates.length > 0
                  ? availableStates.map((s) => ({ value: s.id, label: s.name }))
                  : [{ value: effectiveStateId, label: item.workflowStateName ?? translateStatus(item) }]
              }
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-muted">Responsável</label>
            <Select
              aria-label="Responsável pelo chamado"
              value={effectiveAssignee}
              disabled={updateTicket.isPending || !canModify}
              onChange={(e) => void handleAssignChange(e.target.value)}
              options={userOptions}
            />
          </div>
        </div>

        {item.workflowStateName && (
          <div className="flex items-center gap-2 text-[11px] text-muted">
            <span>Estado atual:</span>
            <TicketStateBadge
              name={item.workflowStateName}
              color={item.workflowStateColor}
              className="py-0 text-[11px]"
            />
          </div>
        )}
      </div>

      {/* Descrição resumida */}
      {ticket?.description && (
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Descrição</p>
          <p className="line-clamp-4 whitespace-pre-wrap rounded-xl border border-border bg-surface-light/40 p-2.5 text-xs text-foreground">
            {ticket.description}
          </p>
        </div>
      )}

      {/* Resposta rápida / nota interna */}
      <div className="space-y-2 rounded-xl border border-border bg-surface p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-foreground">
            {effectiveIsInternal ? "Nota interna" : "Resposta ao solicitante"}
          </span>
          {canUseInternalNotes && (
            <div className="flex items-center gap-1 rounded-lg border border-border bg-surface-light p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setIsInternal(true)}
                className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                  effectiveIsInternal ? "bg-surface text-foreground shadow-sm" : "text-muted hover:text-foreground"
                }`}
              >
                Interna
              </button>
              <button
                type="button"
                onClick={() => setIsInternal(false)}
                className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                  !effectiveIsInternal ? "bg-surface text-foreground shadow-sm" : "text-muted hover:text-foreground"
                }`}
              >
                Pública
              </button>
            </div>
          )}
        </div>

        <TextArea
          rows={3}
          aria-label={effectiveIsInternal ? "Escrever nota interna" : "Escrever resposta ao solicitante"}
          placeholder={effectiveIsInternal ? "Registre uma nota para a equipe…" : "Responda diretamente ao solicitante…"}
          value={replyText}
          onChange={(e) => setReplyText(e.target.value)}
        />

        <div className="flex justify-end">
          <Button
            size="sm"
            variant="primary"
            disabled={!replyText.trim() || addComment.isPending}
            onClick={() => void handleSendComment()}
          >
            <Icon name="send" className="h-3.5 w-3.5" />
            {effectiveIsInternal ? "Salvar nota" : "Enviar resposta"}
          </Button>
        </div>
      </div>

      {/* Lançamento rápido de Worklog (faturável) */}
      <div className="space-y-2 rounded-xl border border-border bg-surface p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Icon name="timer" className="h-3.5 w-3.5 text-primary" />
            Lançar tempo (Worklog)
          </span>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
            <input
              type="checkbox"
              checked={worklogBillable}
              onChange={(e) => setWorklogBillable(e.target.checked)}
              className="rounded border-border text-primary focus:ring-primary"
            />
            Faturável
          </label>
        </div>

        <div className="flex items-center gap-1.5">
          {WORKLOG_PRESETS.map((mins) => (
            <button
              key={mins}
              type="button"
              onClick={() => setWorklogMinutes(String(mins))}
              className={`rounded-md border px-2 py-1 text-[11px] font-medium tabular-nums transition-colors ${
                Number(worklogMinutes) === mins
                  ? "border-primary/50 bg-primary/15 text-primary"
                  : "border-border bg-surface-light text-muted-foreground hover:text-foreground"
              }`}
            >
              {mins}m
            </button>
          ))}
          <Input
            type="number"
            min={1}
            aria-label="Minutos trabalhados"
            value={worklogMinutes}
            onChange={(e) => setWorklogMinutes(e.target.value)}
            className="w-20 text-xs"
            placeholder="min"
          />
        </div>

        <div className="flex gap-2">
          <Input
            aria-label="Descrição do trabalho"
            placeholder="Atividade realizada (opcional)…"
            value={worklogDesc}
            onChange={(e) => setWorklogDesc(e.target.value)}
            className="flex-1 text-xs"
          />
          <Button
            size="sm"
            variant="secondary"
            disabled={createWorklog.isPending}
            onClick={() => void handleLogWorklog()}
          >
            <Icon name="add" className="h-3.5 w-3.5" />
            Lançar
          </Button>
        </div>
      </div>

      {/* Últimas interações */}
      {comments.length > 0 && (
        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
            Últimas interações
          </p>
          <div className="space-y-2">
            {comments.map((c) => (
              <div
                key={c.id}
                className={`rounded-xl border p-2.5 text-xs ${
                  c.isInternal
                    ? "border-warning/30 bg-warning/5"
                    : "border-border bg-surface-light/40"
                }`}
              >
                <div className="mb-1 flex items-center justify-between gap-2 text-[10px] text-muted">
                  <span className="font-semibold text-foreground">
                    {c.author ?? "Sistema"}
                    {c.isInternal ? " · Nota interna" : ""}
                  </span>
                  {c.createdAt && <span>{formatDateTime(c.createdAt)}</span>}
                </div>
                <p className="line-clamp-3 whitespace-pre-wrap text-foreground/90">{c.content}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function OperationalDrawerBody({ item }: { item: ServiceBoardItemDto }) {
  const statusLabel = translateStatus(item);
  const href = resolveItemHref(item);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge color={statusBadgeColor(statusLabel)}>{statusLabel}</Badge>
        {item.agentName && (
          <Badge color="slate" className="gap-1">
            <Icon name="desktop_windows" className="h-3 w-3" />
            {item.agentName}
          </Badge>
        )}
      </div>

      <p className="rounded-xl border border-border bg-surface-light/40 p-3 text-xs leading-relaxed text-muted-foreground">
        {item.kind === "alert" &&
          "Alerta ativo detectado por sensor de monitoramento. Verifique a telemetria e a timeline do agente."}
        {item.kind === "automation" &&
          "Execução recente de automação (últimas 24h) que falhou ou ainda está em andamento."}
        {item.kind === "patch" &&
          "Agente com atualizações do Windows pendentes de aprovação ou instalação."}
      </p>

      <div className="flex flex-wrap gap-2">
        {item.agentId && (
          <Link to={`/agents/${item.agentId}`}>
            <Button variant="primary" size="sm">
              <Icon name="desktop_windows" className="h-3.5 w-3.5" />
              Ver agente
            </Button>
          </Link>
        )}
        <Link to={href}>
          <Button variant="secondary" size="sm">
            <Icon name="open_in_new" className="h-3.5 w-3.5" />
            Ir para painel
          </Button>
        </Link>
      </div>
    </div>
  );
}
