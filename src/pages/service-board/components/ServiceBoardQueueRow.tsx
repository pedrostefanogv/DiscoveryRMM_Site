import { Link } from "react-router-dom";
import { Badge, Icon } from "@/components/ui";
import { TicketStateBadge } from "@/components/tickets/TicketStateBadge";
import type { ServiceBoardItemDto } from "@/api/serviceBoard";
import {
  ageToneClass,
  formatAge,
  formatRelativeUpdated,
  getSlaBadgeInfo,
  KIND_META,
  normalizePriority,
  resolveItemHref,
  statusBadgeColor,
  translateStatus,
} from "../serviceBoardUtils";

interface ServiceBoardQueueRowProps {
  item: ServiceBoardItemDto;
  isSelected: boolean;
  currentUserId: string | null;
  onSelect: (item: ServiceBoardItemDto) => void;
  onClaim?: (item: ServiceBoardItemDto) => void;
  claiming?: boolean;
}

export function ServiceBoardQueueRow({
  item,
  isSelected,
  currentUserId,
  onSelect,
  onClaim,
  claiming = false,
}: ServiceBoardQueueRowProps) {
  const meta = KIND_META[item.kind];
  const prio = normalizePriority(item.priority);
  const sla = getSlaBadgeInfo(item);
  const ageLabel = formatAge(item.ageHours);
  const updatedLabel = formatRelativeUpdated(item.updatedAtUtc);
  const statusLabel = translateStatus(item);
  const canClaimTicket =
    item.kind === "ticket" &&
    Boolean(onClaim) &&
    Boolean(currentUserId) &&
    item.assignedToUserId !== currentUserId &&
    item.canTreat !== false;

  const isTicket = item.kind === "ticket";
  const href = resolveItemHref(item);

  return (
    <div
      role="button"
      tabIndex={0}
      data-testid={`service-board-item-${item.kind}`}
      aria-selected={isSelected}
      onClick={() => onSelect(item)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(item);
        }
      }}
      className={`group relative flex cursor-pointer items-center gap-3 rounded-xl border border-l-4 ${prio.borderClass} px-3 py-2.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
        isSelected
          ? "border-primary/60 bg-primary/5 shadow-sm ring-1 ring-primary/25"
          : "border-border bg-surface/95 hover:border-border-strong hover:bg-surface-light/85"
      }`}
    >
      {/* Ícone compacto do tipo */}
      <span
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${meta.iconBoxClass}`}
        title={meta.label}
      >
        <Icon name={meta.icon} className="h-4 w-4" />
      </span>

      {/* Duas linhas de alta densidade */}
      <div className="min-w-0 flex-1 space-y-1">
        {/* Linha 1: sinal primário */}
        <div className="flex min-w-0 items-center gap-2">
          {item.shortCode && (
            <span className="shrink-0 font-mono text-[11px] font-medium text-muted">
              {item.shortCode}
            </span>
          )}
          <span
            className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground group-hover:text-primary"
            title={item.title}
          >
            {item.title}
          </span>

          {/* Estado real do workflow ou status traduzido */}
          <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
            {isTicket && item.workflowStateName ? (
              <TicketStateBadge
                name={item.workflowStateName}
                color={item.workflowStateColor}
                className="py-0 text-[11px]"
              />
            ) : (
              <Badge color={statusBadgeColor(statusLabel)} className="text-[11px]">
                {statusLabel}
              </Badge>
            )}
            <Badge color={prio.color} className="text-[11px]">
              {prio.label}
            </Badge>
          </div>
        </div>

        {/* Linha 2: contexto operacional */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted">
          {!isTicket && (
            <span className="font-medium text-muted-foreground">{meta.label}</span>
          )}
          {item.clientName && (
            <span className="inline-flex min-w-0 items-center gap-1 text-muted-foreground">
              <Icon name="apartment" className="h-3 w-3 shrink-0 text-muted" />
              <span className="truncate">
                {item.clientName}
                {item.siteName ? ` › ${item.siteName}` : ""}
              </span>
            </span>
          )}
          {item.departmentName && (
            <span className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-light px-1.5 py-0 text-[10px] font-medium text-foreground">
              <Icon name="account_tree" className="h-2.5 w-2.5 text-muted" />
              {item.departmentName}
            </span>
          )}
          {item.isAiEscalated && (
            <span
              className="inline-flex items-center gap-0.5 rounded-md border border-accent/35 bg-accent/10 px-1.5 py-0 text-[10px] font-semibold text-accent"
              title="Chamado escalonado pela IA"
            >
              <Icon name="auto_awesome" className="h-2.5 w-2.5" />
              IA
            </span>
          )}
          {isTicket && (
            item.assignedToName ? (
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <Icon name="person" className="h-3 w-3 shrink-0" />
                <span className="truncate">{item.assignedToName}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning/10 px-1.5 py-0 text-[10px] font-semibold text-warning">
                <Icon name="person_remove" className="h-2.5 w-2.5" />
                Sem dono
              </span>
            )
          )}
          {item.agentName && !isTicket && (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <Icon name="desktop_windows" className="h-3 w-3 shrink-0" />
              <span className="truncate">{item.agentName}</span>
            </span>
          )}
          {isTicket && item.hasWorklog === false && (
            <span
              className="hidden items-center gap-0.5 text-[10px] text-muted md:inline-flex"
              title="Sem apontamento de horas (worklog)"
            >
              <Icon name="schedule" className="h-2.5 w-2.5" />
              Sem horas
            </span>
          )}
          {updatedLabel && (
            <span className="hidden text-muted lg:inline">· {updatedLabel}</span>
          )}
        </div>
      </div>

      {/* Direita: SLA (prioritário) ou idade real + ações rápidas no hover/foco */}
      <div className="flex shrink-0 items-center gap-2">
        {sla ? (
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${sla.className}`}
            title={sla.tooltip}
          >
            <Icon name={sla.icon} className="h-3 w-3" />
            <span className="hidden sm:inline">{sla.label}</span>
          </span>
        ) : ageLabel ? (
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums ${ageToneClass(item.ageHours)}`}
            title="Idade do item na fila"
          >
            <Icon name="alarm" className="h-3 w-3" />
            {ageLabel}
          </span>
        ) : null}

        <div
          className="hidden items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 md:flex"
          onClick={(e) => e.stopPropagation()}
        >
          {canClaimTicket && (
            <button
              type="button"
              disabled={claiming}
              onClick={() => onClaim?.(item)}
              className="inline-flex items-center gap-1 rounded-lg border border-primary/40 bg-primary/10 px-2 py-1 text-[11px] font-semibold text-primary hover:bg-primary/20 disabled:opacity-50"
              title="Assumir chamado (atalho: A)"
            >
              <Icon name="how_to_reg" className="h-3 w-3" />
              Assumir
            </button>
          )}
          <Link
            to={href}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-surface text-muted hover:border-border-strong hover:text-foreground"
            title="Abrir tela completa"
            aria-label="Abrir tela completa"
          >
            <Icon name="open_in_new" className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}
