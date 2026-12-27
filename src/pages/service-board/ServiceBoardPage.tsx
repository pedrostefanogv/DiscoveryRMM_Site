import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorDisplay,
  Icon,
  Input,
  Loading,
  PageHeader,
  Select,
  type MaterialSymbolName,
} from "@/components/ui";
import { useAuth } from "@/auth/AuthContext";
import { getUserIdFromJwt } from "@/auth/jwt";
import { useAuthorization } from "@/auth/authorization";
import { useClients } from "@/hooks/useClients";
import { useSites } from "@/hooks/useSites";
import { useDepartments } from "@/hooks/useDepartments";
import { useMyDepartments } from "@/hooks/useTicketCapabilities";
import { useWorkflowStates } from "@/hooks/useWorkflow";
import { useUpdateTicket, useUpdateTicketWorkflow } from "@/hooks/useTickets";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useServiceBoard } from "@/hooks/useServiceBoard";
import { TicketKanbanBoard } from "@/pages/tickets/TicketKanbanBoard";
import type { Ticket, TicketPriority } from "@/api";
import type {
  ServiceBoardItemDto,
  ServiceBoardItemKind,
  ServiceBoardLens,
} from "@/api/serviceBoard";
import {
  ageToneClass,
  formatAge,
  formatSyncTime,
  getSlaBadgeInfo,
  KIND_META,
  KIND_ORDER,
  normalizePriority,
  slaSortRank,
  statusBadgeColor,
  translateStatus,
} from "./serviceBoardUtils";
import { ServiceBoardQueueRow } from "./components/ServiceBoardQueueRow";
import { ServiceBoardTriageDrawer } from "./components/ServiceBoardTriageDrawer";
import { ServiceBoardManagerBar } from "./components/ServiceBoardManagerBar";

export { formatAge };

type SeverityFilter = "" | "urgent" | "normal" | "low";
type BoardViewMode = "list" | "kanban" | "rmm";

const SEVERITY_OPTIONS: { value: SeverityFilter; label: string }[] = [
  { value: "", label: "Todas" },
  { value: "urgent", label: "Crítica / Alta" },
  { value: "normal", label: "Normal" },
  { value: "low", label: "Baixa" },
];

const MANAGER_MODE_STORAGE_KEY = "discovery.serviceBoard.managerMode";

function loadManagerMode(): boolean {
  try {
    return window.localStorage.getItem(MANAGER_MODE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function toTicketPriority(raw: string | null): TicketPriority {
  const n = normalizePriority(raw);
  if (n.rank >= 5) return "Critical";
  if (n.rank === 4) return "High";
  if (n.rank === 3) return "Medium";
  return "Low";
}

function BoardColumnCard({
  item,
  isSelected,
  onSelect,
}: {
  item: ServiceBoardItemDto;
  isSelected: boolean;
  onSelect: (item: ServiceBoardItemDto) => void;
}) {
  const prio = normalizePriority(item.priority);
  const sla = getSlaBadgeInfo(item);
  const ageLabel = formatAge(item.ageHours);
  const statusLabel = translateStatus(item);

  return (
    <button
      type="button"
      data-testid={`service-board-item-${item.kind}`}
      onClick={() => onSelect(item)}
      className={`group block w-full rounded-xl border border-l-4 ${prio.borderClass} bg-surface p-3 text-left transition-all hover:-translate-y-px hover:border-border-strong hover:bg-surface-light/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
        isSelected ? "border-primary/60 ring-1 ring-primary/30" : "border-border"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="line-clamp-2 text-sm font-semibold text-foreground group-hover:text-primary" title={item.title}>
          {item.title}
        </p>
        {sla ? (
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums ${sla.className}`}
          >
            <Icon name={sla.icon} className="h-3 w-3" />
            {sla.label}
          </span>
        ) : ageLabel ? (
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium tabular-nums ${ageToneClass(item.ageHours)}`}
          >
            {ageLabel}
          </span>
        ) : null}
      </div>

      {item.clientName && (
        <p className="mt-1.5 flex items-center gap-1 truncate text-xs text-muted">
          <Icon name="apartment" className="h-3 w-3 shrink-0" />
          <span className="truncate">
            {item.clientName}
            {item.siteName ? ` › ${item.siteName}` : ""}
          </span>
        </p>
      )}

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge color={statusBadgeColor(statusLabel)}>{statusLabel}</Badge>
          <Badge color={prio.color}>{prio.label}</Badge>
          {item.isAiEscalated && <Badge color="accent">IA</Badge>}
        </div>
        {item.assignedToName ? (
          <span className="truncate text-[10px] text-muted">{item.assignedToName}</span>
        ) : item.kind === "ticket" ? (
          <span className="text-[10px] font-semibold text-warning">Sem dono</span>
        ) : null}
      </div>
    </button>
  );
}

export default function ServiceBoardPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { session } = useAuth();
  const { hasAnyPermission } = useAuthorization();

  const currentUserId = useMemo(
    () => getUserIdFromJwt(session?.accessToken ?? null),
    [session?.accessToken],
  );
  const canUseManagerMode = useMemo(
    () => hasAnyPermission(["reports.*", "reports.read", "reports.view", "dashboard.*", "admin.*"]),
    [hasAnyPermission],
  );

  // Estado sincronizado com URLSearchParams (links compartilháveis e preservação no reload).
  const [selectedClientId, setSelectedClientId] = useState(() => searchParams.get("clientId") ?? "");
  const [selectedSiteId, setSelectedSiteId] = useState(() => searchParams.get("siteId") ?? "");
  const [selectedDepartmentId, setSelectedDepartmentId] = useState(() => searchParams.get("departmentId") ?? "");
  const [kindFilter, setKindFilter] = useState<ServiceBoardItemKind | "">(
    () => (searchParams.get("kind") as ServiceBoardItemKind) || "",
  );
  const [lens, setLens] = useState<ServiceBoardLens>(
    () => (searchParams.get("lens") as ServiceBoardLens) || "",
  );
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>(
    () => (searchParams.get("severity") as SeverityFilter) || "",
  );
  const [searchQuery, setSearchQuery] = useState(() => searchParams.get("q") ?? "");
  const [viewMode, setViewMode] = useState<BoardViewMode>(
    () => (searchParams.get("view") as BoardViewMode) || "list",
  );
  const [page, setPage] = useState(() => Math.max(1, Number(searchParams.get("page") ?? 1) || 1));
  const [managerMode, setManagerMode] = useState<boolean>(() => loadManagerMode());
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const debouncedSearch = useDebouncedValue(searchQuery.trim(), 250);
  const searchWrapperRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    const next = new URLSearchParams();
    if (selectedClientId) next.set("clientId", selectedClientId);
    if (selectedSiteId) next.set("siteId", selectedSiteId);
    if (selectedDepartmentId) next.set("departmentId", selectedDepartmentId);
    if (kindFilter) next.set("kind", kindFilter);
    if (lens) next.set("lens", lens);
    if (severityFilter) next.set("severity", severityFilter);
    if (searchQuery.trim()) next.set("q", searchQuery.trim());
    if (viewMode !== "list") next.set("view", viewMode);
    if (page > 1) next.set("page", String(page));
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [
    selectedClientId,
    selectedSiteId,
    selectedDepartmentId,
    kindFilter,
    lens,
    severityFilter,
    searchQuery,
    viewMode,
    page,
    searchParams,
    setSearchParams,
  ]);

  const toggleManagerMode = () => {
    setManagerMode((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(MANAGER_MODE_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const clients = useClients();
  const sites = useSites(selectedClientId || undefined);
  const departmentsQuery = useDepartments({ allClients: true, activeOnly: true });
  const myDeptsQuery = useMyDepartments();
  const workflowStatesQuery = useWorkflowStates(selectedClientId || undefined);

  const updateTicket = useUpdateTicket();
  const updateWorkflow = useUpdateTicketWorkflow();

  const board = useServiceBoard({
    clientId: selectedClientId || undefined,
    siteId: selectedSiteId || undefined,
    departmentId: selectedDepartmentId || undefined,
    lens: lens || undefined,
    kinds: kindFilter || undefined,
    severity: severityFilter || undefined,
    search: debouncedSearch || undefined,
    page,
    limit: 50,
    includeManagerMetrics: canUseManagerMode && managerMode,
  });

  const counts = board.data?.counts;
  const kpis = board.data?.kpis;
  const allItems = useMemo(() => board.data?.items ?? [], [board.data?.items]);

  // Adaptação multi-departamental: mostra apenas fontes autorizadas pelo backend.
  const allowedKinds = useMemo<ServiceBoardItemKind[]>(() => {
    if (board.data?.allowedKinds && board.data.allowedKinds.length > 0) {
      return board.data.allowedKinds;
    }
    return KIND_ORDER;
  }, [board.data?.allowedKinds]);

  const hasRmmKinds = useMemo(
    () => allowedKinds.some((k) => k !== "ticket"),
    [allowedKinds],
  );
  const canViewTickets = allowedKinds.includes("ticket");

  const effectiveViewMode: BoardViewMode = useMemo(() => {
    if (viewMode === "rmm" && !hasRmmKinds) return "list";
    if (viewMode === "kanban" && !canViewTickets) return "list";
    return viewMode;
  }, [viewMode, hasRmmKinds, canViewTickets]);

  const viewTabs = useMemo(() => {
    const tabs: { id: BoardViewMode; label: string; icon: MaterialSymbolName }[] = [
      { id: "list", label: "Fila operacional", icon: "view_list" },
    ];
    if (canViewTickets) {
      tabs.push({ id: "kanban", label: "Kanban por status", icon: "grid_view" });
    }
    if (hasRmmKinds) {
      tabs.push({ id: "rmm", label: "Unificada RMM", icon: "view_quilt" });
    }
    return tabs;
  }, [canViewTickets, hasRmmKinds]);

  const clientOptions = useMemo(
    () => [
      { value: "", label: "Todos os clientes" },
      ...(clients.data ?? []).map((client) => ({ value: client.id, label: client.name })),
    ],
    [clients.data],
  );
  const siteOptions = useMemo(
    () => [
      { value: "", label: "Todos os sites" },
      ...(sites.data ?? []).map((site) => ({ value: site.id, label: site.name })),
    ],
    [sites.data],
  );
  const departmentOptions = useMemo(() => {
    const list = departmentsQuery.data ?? [];
    const mySet = new Set<string>(myDeptsQuery.data?.departmentIds ?? []);
    return [
      { value: "", label: "Todos os departamentos" },
      ...list.map((d) => ({
        value: d.id,
        label: mySet.has(d.id) ? `${d.name} (meu)` : d.name,
      })),
    ];
  }, [departmentsQuery.data, myDeptsQuery.data]);

  // Ordenação defensiva no cliente (espelha backend: SLA > prioridade > IA > idade).
  const visibleItems = useMemo(() => {
    return [...allItems].sort(
      (a, b) =>
        slaSortRank(b.slaStatus) - slaSortRank(a.slaStatus) ||
        normalizePriority(b.priority).rank - normalizePriority(a.priority).rank ||
        Number(Boolean(b.isAiEscalated)) - Number(Boolean(a.isAiEscalated)) ||
        b.ageHours - a.ageHours,
    );
  }, [allItems]);

  const selectedItem = useMemo(
    () => visibleItems.find((i) => `${i.kind}:${i.id}` === selectedKey) ?? null,
    [visibleItems, selectedKey],
  );

  const itemsByKind = useMemo(() => {
    const grouped: Record<ServiceBoardItemKind, ServiceBoardItemDto[]> = {
      ticket: [],
      automation: [],
      patch: [],
      alert: [],
    };
    for (const item of visibleItems) {
      grouped[item.kind].push(item);
    }
    return grouped;
  }, [visibleItems]);

  const nonEmptyRmmKinds = useMemo(
    () => allowedKinds.filter((k) => itemsByKind[k].length > 0),
    [allowedKinds, itemsByKind],
  );
  const emptyRmmKinds = useMemo(
    () => allowedKinds.filter((k) => itemsByKind[k].length === 0),
    [allowedKinds, itemsByKind],
  );

  const totalKnown = counts
    ? allowedKinds.reduce((sum, kind) => sum + (counts[kind] ?? 0), 0)
    : allItems.length;
  const filteredTotal = board.data?.filteredTotal ?? visibleItems.length;
  const pageSize = board.data?.pageSize ?? 50;
  const totalPages = Math.max(1, Math.ceil(filteredTotal / pageSize));
  const hidden = Math.max(0, filteredTotal - visibleItems.length);
  const lastSync = formatSyncTime(board.data?.generatedAtUtc);

  const handleClaimItem = useCallback(
    async (item: ServiceBoardItemDto) => {
      if (item.kind !== "ticket" || !currentUserId) return;
      try {
        await updateTicket.mutateAsync({
          id: item.id,
          data: { assignedToUserId: currentUserId },
        });
        toast.success(`Chamado ${item.shortCode ?? ""} assumido!`);
        void board.refetch();
      } catch {
        toast.error("Não foi possível assumir este chamado.");
      }
    },
    [currentUserId, updateTicket, board],
  );

  // Atalhos de teclado (padrão Linear): J/K navegam, Enter abre Drawer, A assume, / busca, Esc fecha.
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (event.key === "Escape" && selectedKey) {
        event.preventDefault();
        setSelectedKey(null);
        return;
      }
      if (isTyping) return;

      if (event.key === "/") {
        event.preventDefault();
        searchWrapperRef.current?.querySelector("input")?.focus();
        return;
      }
      if (visibleItems.length === 0) return;

      if (event.key === "j" || event.key === "J") {
        event.preventDefault();
        const idx = visibleItems.findIndex((i) => `${i.kind}:${i.id}` === selectedKey);
        const nextIdx = idx < 0 ? 0 : Math.min(visibleItems.length - 1, idx + 1);
        setSelectedKey(`${visibleItems[nextIdx].kind}:${visibleItems[nextIdx].id}`);
        return;
      }
      if (event.key === "k" || event.key === "K") {
        event.preventDefault();
        const idx = visibleItems.findIndex((i) => `${i.kind}:${i.id}` === selectedKey);
        const prevIdx = idx <= 0 ? 0 : idx - 1;
        setSelectedKey(`${visibleItems[prevIdx].kind}:${visibleItems[prevIdx].id}`);
        return;
      }
      if ((event.key === "a" || event.key === "A") && selectedItem?.kind === "ticket") {
        event.preventDefault();
        void handleClaimItem(selectedItem);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedKey, selectedItem, visibleItems, handleClaimItem]);

  // Dados adaptados para o Kanban por WorkflowState.
  const kanbanTickets = useMemo<Ticket[]>(() => {
    return visibleItems
      .filter((i) => i.kind === "ticket")
      .map((i) => ({
        id: i.id,
        clientId: i.clientId ?? "",
        siteId: i.siteId ?? null,
        agentId: i.agentId ?? null,
        departmentId: i.departmentId ?? null,
        title: i.title,
        description: "",
        workflowStateId: i.workflowStateId ?? "",
        priority: toTicketPriority(i.priority),
        assignedToUserId: i.assignedToUserId ?? null,
        slaBreached: i.slaStatus === "breached",
        onHold: Boolean(i.isSlaPaused),
        createdAt: i.updatedAtUtc ?? new Date().toISOString(),
        updatedAt: i.updatedAtUtc ?? new Date().toISOString(),
        closedAt: null,
      })) as Ticket[];
  }, [visibleItems]);

  const clientNamesMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const i of visibleItems) {
      if (i.clientId && i.clientName) map.set(i.clientId, i.clientName);
    }
    return map;
  }, [visibleItems]);

  const userNamesMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const i of visibleItems) {
      if (i.assignedToUserId && i.assignedToName) map.set(i.assignedToUserId, i.assignedToName);
    }
    return map;
  }, [visibleItems]);

  const hasLocalFilters = Boolean(
    kindFilter ||
      severityFilter ||
      searchQuery.trim() ||
      selectedClientId ||
      selectedSiteId ||
      selectedDepartmentId ||
      lens,
  );

  const clearAllFilters = () => {
    setKindFilter("");
    setSeverityFilter("");
    setSearchQuery("");
    setSelectedClientId("");
    setSelectedSiteId("");
    setSelectedDepartmentId("");
    setLens("");
    setPage(1);
  };

  const handleViewTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % viewTabs.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + viewTabs.length) % viewTabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = viewTabs.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const target = viewTabs[nextIndex];
    setViewMode(target.id);
    tabRefs.current[target.id]?.focus();
  };

  const lensItems = useMemo(() => {
    const list: { id: ServiceBoardLens; label: string; count?: number; tone?: "danger" | "warning" | "accent" | "default" }[] = [
      { id: "", label: "Todos", count: totalKnown },
    ];
    if (canViewTickets) {
      list.push(
        { id: "mine", label: "Meus", count: kpis?.mine },
        { id: "unassigned", label: "Sem dono", count: kpis?.unassigned, tone: kpis?.unassigned ? "warning" : "default" },
        { id: "my_departments", label: "Meu depto", count: kpis?.myDepartments },
        {
          id: "sla_risk",
          label: "SLA em risco",
          count: (kpis?.slaBreached ?? 0) + (kpis?.slaAtRisk ?? 0),
          tone: kpis?.slaBreached ? "danger" : kpis?.slaAtRisk ? "warning" : "default",
        },
        {
          id: "ai_escalated",
          label: "Escalonados IA",
          count: kpis?.aiEscalated,
          tone: kpis?.aiEscalated ? "accent" : "default",
        },
        { id: "paused", label: "Pausados", count: kpis?.paused },
      );
      if (lens === "without_worklog" || (canUseManagerMode && managerMode)) {
        list.push({
          id: "without_worklog",
          label: "Sem worklog",
          count: kpis?.withoutWorklog,
          tone: kpis?.withoutWorklog ? "warning" : "default",
        });
      }
    }
    return list;
  }, [canViewTickets, kpis, totalKnown, lens, canUseManagerMode, managerMode]);

  if (clients.isLoading) return <Loading />;
  if (clients.isError) return <ErrorDisplay onRetry={() => clients.refetch()} />;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Service Board"
        description={
          hasRmmKinds
            ? "Cockpit de triagem unificado: chamados, alertas de sensores, automações e patches."
            : "Cockpit de atendimento e triagem rápida de chamados por prioridade e SLA."
        }
      >
        {canUseManagerMode && (
          <Button
            variant={managerMode ? "primary" : "secondary"}
            size="sm"
            onClick={toggleManagerMode}
            aria-pressed={managerMode}
          >
            <Icon name="bar_chart" className="h-4 w-4" />
            Visão Gestão
          </Button>
        )}

        <span
          className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1 text-xs text-muted-foreground"
          title="Atualização automática a cada 30s com ETag"
          aria-live="polite"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              board.isFetching ? "animate-pulse bg-warning" : "bg-success"
            }`}
            aria-hidden="true"
          />
          <span>{board.isFetching ? "Sincronizando…" : "Ao vivo · 30s"}</span>
          {lastSync && <span className="hidden text-muted sm:inline">· {lastSync}</span>}
        </span>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => void board.refetch()}
          disabled={board.isFetching}
        >
          <Icon name="refresh" className={`h-4 w-4 ${board.isFetching ? "animate-spin" : ""}`} />
          Atualizar
        </Button>
      </PageHeader>

      {/* Modo Gestor (Fase 3) — colapsável e sob demanda */}
      {canUseManagerMode && managerMode && board.data?.managerSummary && (
        <ServiceBoardManagerBar
          summary={board.data.managerSummary}
          activeDepartmentId={selectedDepartmentId}
          onSelectDepartment={(deptId) => {
            setSelectedDepartmentId(deptId);
            setPage(1);
          }}
          onSelectLens={(nextLens) => {
            setLens(nextLens);
            setPage(1);
          }}
        />
      )}

      {/* Barra enxuta de Lentes Rápidas (substitui os antigos KPI cards altos) */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-border bg-surface/95 p-2 shadow-sm">
        {lensItems.map((item) => {
          const active = lens === item.id;
          const badgeTone =
            item.tone === "danger"
              ? "bg-danger/15 text-danger"
              : item.tone === "warning"
                ? "bg-warning/15 text-warning"
                : item.tone === "accent"
                  ? "bg-accent/15 text-accent"
                  : "bg-surface-light text-muted";

          return (
            <button
              key={item.id || "all"}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setLens(item.id);
                setPage(1);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? "border-primary/50 bg-primary/15 text-primary"
                  : "border-transparent text-muted-foreground hover:bg-surface-light hover:text-foreground"
              }`}
            >
              <span>{item.label}</span>
              {typeof item.count === "number" && (
                <span className={`rounded-full px-1.5 py-0 text-[10px] font-bold tabular-nums ${active ? "bg-primary/20 text-primary" : badgeTone}`}>
                  {item.count}
                </span>
              )}
            </button>
          );
        })}

        {/* Chips compactos de categoria (apenas quando há fontes RMM autorizadas) */}
        {hasRmmKinds && (
          <div className="ml-auto flex flex-wrap items-center gap-1 border-l border-border pl-2">
            {allowedKinds.map((kind) => {
              const meta = KIND_META[kind];
              const count = counts?.[kind] ?? 0;
              const active = kindFilter === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setKindFilter(active ? "" : kind);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? "border-primary/50 bg-primary/15 text-primary"
                      : count === 0
                        ? "border-border/60 text-muted opacity-70 hover:opacity-100"
                        : "border-border bg-surface-light text-foreground hover:border-border-strong"
                  }`}
                >
                  <Icon name={meta.icon} className="h-3.5 w-3.5" />
                  <span>{meta.pluralLabel}</span>
                  <span className="tabular-nums font-semibold">{count}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Barra unificada de busca, filtros e seletor de visualização */}
      <Card padding={false} className="p-3">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="grid flex-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            <div ref={searchWrapperRef} className="relative sm:col-span-2">
              <Icon
                name="search"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
              />
              <Input
                aria-label="Buscar na fila"
                placeholder="Buscar título, cliente, #código ou responsável… ( / )"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                className="pl-9 pr-8"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setPage(1);
                  }}
                  aria-label="Limpar busca"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted hover:text-foreground"
                >
                  <Icon name="close" className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <Select
              aria-label="Cliente"
              value={selectedClientId}
              onChange={(e) => {
                setSelectedClientId(e.target.value);
                setSelectedSiteId("");
                setPage(1);
              }}
              options={clientOptions}
            />

            <Select
              aria-label="Site"
              value={selectedSiteId}
              onChange={(e) => {
                setSelectedSiteId(e.target.value);
                setPage(1);
              }}
              options={siteOptions}
              disabled={!selectedClientId}
            />

            <Select
              aria-label="Departamento"
              value={selectedDepartmentId}
              onChange={(e) => {
                setSelectedDepartmentId(e.target.value);
                setPage(1);
              }}
              options={departmentOptions}
            />
          </div>

          <div
            role="tablist"
            aria-label="Modo de visualização da fila"
            className="flex flex-nowrap items-center gap-1 overflow-x-auto border-b border-border xl:shrink-0 xl:border-b-0"
          >
            {viewTabs.map((tab, index) => {
              const selected = effectiveViewMode === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[tab.id] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setViewMode(tab.id)}
                  onKeyDown={(e) => handleViewTabKeyDown(e, index)}
                  className={`relative flex-none inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    selected
                      ? "bg-primary/15 text-primary"
                      : "text-muted hover:bg-surface-light hover:text-foreground"
                  }`}
                >
                  <Icon name={tab.icon} className="h-4 w-4" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-medium text-muted">Prioridade:</span>
            {SEVERITY_OPTIONS.map((option) => {
              const active = severityFilter === option.value;
              return (
                <button
                  key={option.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setSeverityFilter(option.value);
                    setPage(1);
                  }}
                  className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                    active
                      ? "border-primary/50 bg-primary/15 text-primary"
                      : "border-border bg-surface-light text-muted-foreground hover:border-border-strong hover:text-foreground"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <span className="hidden text-[11px] lg:inline">Atalhos: J/K · A · / · Esc</span>
            <span className="tabular-nums font-medium text-foreground">
              {visibleItems.length}
              {filteredTotal > visibleItems.length ? ` de ${filteredTotal}` : ""}{" "}
              {visibleItems.length === 1 ? "item" : "itens"}
            </span>
            {hasLocalFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="text-xs font-medium text-primary underline-offset-2 hover:underline"
              >
                Limpar filtros
              </button>
            )}
          </div>
        </div>
      </Card>

      {/* Conteúdo principal + Split-View Drawer */}
      {board.isLoading ? (
        <Loading />
      ) : board.isError ? (
        <ErrorDisplay onRetry={() => board.refetch()} />
      ) : visibleItems.length === 0 ? (
        <EmptyState
          title="Fila vazia"
          description={
            hasLocalFilters
              ? "Nenhum item encontrado com os filtros atuais."
              : "Tudo em dia! Nenhuma pendência ativa no seu escopo."
          }
        />
      ) : (
        <div
          className={`grid gap-4 ${
            selectedItem ? "xl:grid-cols-[minmax(0,1fr)_440px]" : "grid-cols-1"
          }`}
        >
          <div className="min-w-0 space-y-3">
            {effectiveViewMode === "list" && (
              <div className="flex flex-col gap-1.5">
                {visibleItems.map((item) => {
                  const key = `${item.kind}:${item.id}`;
                  return (
                    <ServiceBoardQueueRow
                      key={key}
                      item={item}
                      isSelected={selectedKey === key}
                      currentUserId={currentUserId}
                      onSelect={(it) => setSelectedKey(`${it.kind}:${it.id}`)}
                      onClaim={(it) => void handleClaimItem(it)}
                      claiming={updateTicket.isPending}
                    />
                  );
                })}
              </div>
            )}

            {effectiveViewMode === "kanban" && (
              <Card padding={false} className="overflow-hidden">
                <TicketKanbanBoard
                  tickets={kanbanTickets}
                  states={workflowStatesQuery.data ?? []}
                  clientNames={clientNamesMap}
                  userNames={userNamesMap}
                  onOpenTicket={(ticketId) => setSelectedKey(`ticket:${ticketId}`)}
                  onMoveState={async (ticket, targetStateId) => {
                    try {
                      await updateWorkflow.mutateAsync({
                        id: ticket.id,
                        data: { workflowStateId: targetStateId },
                      });
                      toast.success("Status atualizado.");
                      void board.refetch();
                    } catch {
                      toast.error("Transição não permitida.");
                    }
                  }}
                />
              </Card>
            )}

            {effectiveViewMode === "rmm" && (
              <div className="space-y-3">
                <div
                  className={`grid gap-3 ${
                    nonEmptyRmmKinds.length <= 1
                      ? "grid-cols-1"
                      : nonEmptyRmmKinds.length === 2
                        ? "md:grid-cols-2"
                        : "md:grid-cols-2 2xl:grid-cols-4"
                  }`}
                >
                  {nonEmptyRmmKinds.map((kind) => {
                    const meta = KIND_META[kind];
                    const colItems = itemsByKind[kind];
                    return (
                      <Card
                        key={kind}
                        padding={false}
                        className={`flex flex-col border-t-4 ${meta.columnAccentClass} p-3`}
                      >
                        <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-border/70 pb-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`flex h-7 w-7 items-center justify-center rounded-lg ${meta.iconBoxClass}`}
                            >
                              <Icon name={meta.icon} className="h-4 w-4" />
                            </span>
                            <h2 className="text-sm font-semibold text-foreground">
                              {meta.pluralLabel}
                            </h2>
                          </div>
                          <Badge color="slate">{colItems.length}</Badge>
                        </div>

                        <div className="flex flex-col gap-2">
                          {colItems.map((item) => {
                            const key = `${item.kind}:${item.id}`;
                            return (
                              <BoardColumnCard
                                key={key}
                                item={item}
                                isSelected={selectedKey === key}
                                onSelect={(it) => setSelectedKey(`${it.kind}:${it.id}`)}
                              />
                            );
                          })}
                        </div>
                      </Card>
                    );
                  })}
                </div>

                {/* Categorias zeradas colapsam em chips discretos (sem caixas vazias gigantes) */}
                {emptyRmmKinds.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <span>Sem pendências em:</span>
                    {emptyRmmKinds.map((kind) => (
                      <span
                        key={kind}
                        className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-surface-light px-2.5 py-0.5"
                      >
                        <Icon name={KIND_META[kind].icon} className="h-3.5 w-3.5" />
                        {KIND_META[kind].pluralLabel}: 0
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Banner de truncamento + paginação */}
            {(hidden > 0 || page > 1) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs text-muted">
                <span>
                  Mostrando {visibleItems.length} de {filteredTotal} itens
                  {hidden > 0 ? ` — ${hidden} em outras páginas` : ""}.
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Anterior
                  </Button>
                  <span className="px-2 tabular-nums text-foreground">
                    {page} / {totalPages}
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Próxima
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Drawer lateral sticky em desktop */}
          {selectedItem && (
            <div className="xl:sticky xl:top-4 xl:self-start">
              <ServiceBoardTriageDrawer
                item={selectedItem}
                currentUserId={currentUserId}
                onClose={() => setSelectedKey(null)}
                onUpdated={() => void board.refetch()}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
