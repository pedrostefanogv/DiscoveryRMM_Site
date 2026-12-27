import type { MaterialSymbolName } from "@/components/ui";
import type { ServiceBoardItemDto, ServiceBoardItemKind } from "@/api/serviceBoard";

export interface KindMeta {
  /** Rótulo singular exibido na linha/cartão do item. */
  label: string;
  /** Rótulo plural exibido no cabeçalho de coluna / chip. */
  pluralLabel: string;
  icon: MaterialSymbolName;
  iconBoxClass: string;
  columnAccentClass: string;
}

export const KIND_META: Record<ServiceBoardItemKind, KindMeta> = {
  ticket: {
    label: "Chamado",
    pluralLabel: "Chamados",
    icon: "confirmation_number",
    iconBoxClass: "bg-primary/15 text-primary ring-1 ring-primary/25",
    columnAccentClass: "border-t-primary",
  },
  automation: {
    label: "Automação",
    pluralLabel: "Automação",
    icon: "smart_toy",
    iconBoxClass: "bg-accent/15 text-accent ring-1 ring-accent/25",
    columnAccentClass: "border-t-accent",
  },
  patch: {
    label: "Patch",
    pluralLabel: "Patches",
    icon: "gpp_maybe",
    iconBoxClass: "bg-warning/15 text-warning ring-1 ring-warning/25",
    columnAccentClass: "border-t-warning",
  },
  alert: {
    label: "Alerta",
    pluralLabel: "Alertas",
    icon: "sensors",
    iconBoxClass: "bg-danger/15 text-danger ring-1 ring-danger/25",
    columnAccentClass: "border-t-danger",
  },
};

export const KIND_ORDER: ServiceBoardItemKind[] = ["ticket", "alert", "automation", "patch"];

/** Minúsculas sem acento para busca e normalização PT/EN. */
export function norm(value: string | null | undefined): string {
  return (value ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/**
 * Idade relativa compacta.
 * Corrige o bug anterior em que `ageHours = 0` exibia "+1h":
 * quando <= 0 (não disponível) retorna `null` para a UI omitir o badge.
 */
export function formatAge(ageHours: number | null | undefined): string | null {
  if (ageHours == null || !Number.isFinite(ageHours) || ageHours <= 0) return null;
  if (ageHours < 1) return "< 1h";
  if (ageHours < 24) return `+${Math.round(ageHours)}h`;
  return `+${Math.round(ageHours / 24)}d`;
}

export function formatRelativeUpdated(iso?: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  const diffMin = Math.floor((Date.now() - parsed.getTime()) / 60_000);
  if (diffMin < 1) return "agora";
  if (diffMin < 60) return `há ${diffMin}min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `há ${diffH}h`;
  return `há ${Math.floor(diffH / 24)}d`;
}

export interface NormalizedPriority {
  rank: number;
  label: string;
  color: "danger" | "warning" | "slate" | "success";
  borderClass: string;
}

/**
 * Normalização única PT/EN para prioridade.
 * Elimina a divergência anterior ("alta" = danger vs "high" = warning).
 */
export function normalizePriority(priority: string | null | undefined): NormalizedPriority {
  const p = norm(priority);
  if (p.includes("critic") || p.includes("urgent") || p === "error") {
    return { rank: 5, label: "Crítica", color: "danger", borderClass: "border-l-danger" };
  }
  if (p.includes("high") || p === "alta" || p === "warning") {
    return { rank: 4, label: "Alta", color: "warning", borderClass: "border-l-warning" };
  }
  if (p.includes("medium") || p === "media") {
    return { rank: 3, label: "Média", color: "success", borderClass: "border-l-primary/60" };
  }
  if (p.includes("normal") || p === "info") {
    return { rank: 3, label: "Normal", color: "slate", borderClass: "border-l-primary/50" };
  }
  if (p.includes("low") || p === "baixa" || p === "success") {
    return { rank: 2, label: "Baixa", color: "slate", borderClass: "border-l-border-strong" };
  }
  return { rank: 1, label: priority || "—", color: "slate", borderClass: "border-l-border-strong" };
}

const STATUS_TRANSLATIONS: Record<string, string> = {
  open: "Aberto",
  pending: "Pendente",
  failed: "Falhou",
  dispatched: "Em execução",
  acknowledged: "Confirmado",
  completed: "Concluído",
  cancelled: "Cancelado",
  failing: "Crítico",
  warning: "Alerta",
  passing: "OK",
  active: "Ativo",
};

export function translateStatus(item: ServiceBoardItemDto): string {
  if (item.workflowStateName?.trim()) return item.workflowStateName.trim();
  const key = norm(item.status);
  return STATUS_TRANSLATIONS[key] ?? item.status;
}

export function statusBadgeColor(status: string): "danger" | "warning" | "success" | "primary" | "slate" {
  const s = norm(status);
  if (s.includes("fail") || s.includes("error") || s.includes("breach") || s.includes("critic")) return "danger";
  if (s.includes("warn") || s.includes("alerta") || s.includes("pendent") || s.includes("pending")) return "warning";
  if (s.includes("resolved") || s.includes("closed") || s.includes("success") || s.includes("concl")) return "success";
  return "primary";
}

export interface SlaBadgeInfo {
  label: string;
  icon: MaterialSymbolName;
  className: string;
  tooltip: string;
}

function formatDurationCompact(ms: number): string {
  const absMin = Math.max(1, Math.round(Math.abs(ms) / 60_000));
  if (absMin < 60) return `${absMin}m`;
  const h = Math.floor(absMin / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  return `${d}d`;
}

export function getSlaBadgeInfo(item: ServiceBoardItemDto): SlaBadgeInfo | null {
  if (!item.slaStatus && !item.isSlaPaused) return null;

  if (item.isSlaPaused || item.slaStatus === "paused") {
    return {
      label: "SLA pausado",
      icon: "do_not_disturb_on",
      className: "border-border bg-surface-light text-muted-foreground",
      tooltip: "SLA pausado pelo estado atual do workflow",
    };
  }

  const targetIso = item.slaFirstResponseDueAtUtc ?? item.slaDueAtUtc ?? null;
  const targetLabel = item.slaFirstResponseDueAtUtc ? "1ª resposta" : "SLA";
  const now = Date.now();
  const targetMs = targetIso ? new Date(targetIso).getTime() : NaN;
  const hasTarget = Number.isFinite(targetMs);
  const diffMs = hasTarget ? targetMs - now : 0;

  if (item.slaStatus === "breached") {
    const suffix = hasTarget && diffMs < 0 ? ` -${formatDurationCompact(diffMs)}` : "";
    return {
      label: `SLA vencido${suffix}`,
      icon: "error",
      className: "border-danger/40 bg-danger/10 text-danger",
      tooltip: `${targetLabel} violado`,
    };
  }

  if (item.slaStatus === "at_risk") {
    const suffix = hasTarget && diffMs > 0 ? ` ${formatDurationCompact(diffMs)}` : "";
    return {
      label: `${targetLabel}${suffix}`,
      icon: "schedule",
      className: "border-warning/40 bg-warning/10 text-warning",
      tooltip: `${targetLabel} próximo do vencimento`,
    };
  }

  if (item.slaStatus === "ok") {
    const suffix = hasTarget && diffMs > 0 ? ` ${formatDurationCompact(diffMs)}` : "";
    return {
      label: `No prazo${suffix}`,
      icon: "check_circle",
      className: "border-success/30 bg-success/10 text-success",
      tooltip: `${targetLabel} dentro do prazo`,
    };
  }

  return null;
}

/**
 * Resolve sempre uma rota válida existente no `router.tsx` (elimina 404 de `/alerts`
 * e `/automation/tasks/:id`).
 */
export function resolveItemHref(item: ServiceBoardItemDto): string {
  const type = item.resourceType ?? item.kind;
  if (type === "ticket") return `/tickets/${item.id}`;
  if (type === "sensor" || item.kind === "alert") {
    return item.agentId ? `/sensors?agentId=${item.agentId}` : "/sensors";
  }
  if (type === "automation") return "/automation/operations";
  if (type === "patch") {
    return item.agentId ? `/agents/${item.agentId}` : "/patches/updates";
  }
  // Fallback defensivo caso backend legado envie rota quebrada.
  if (item.deepLink === "/alerts") return "/sensors";
  if (item.deepLink.startsWith("/automation/tasks/")) return "/automation/operations";
  return item.deepLink || "/tickets";
}

export function ageToneClass(ageHours: number): string {
  if (ageHours >= 72) return "border-danger/30 bg-danger/10 text-danger";
  if (ageHours >= 24) return "border-warning/30 bg-warning/10 text-warning";
  return "border-border bg-surface-light text-muted";
}

export function slaSortRank(status: string | null | undefined): number {
  switch (status) {
    case "breached":
      return 4;
    case "at_risk":
      return 3;
    case "ok":
      return 2;
    case "paused":
      return 1;
    default:
      return 0;
  }
}

export function formatSyncTime(iso?: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}
