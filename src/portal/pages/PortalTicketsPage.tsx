import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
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
} from "@/components/ui";
import { TicketStateBadge } from "@/components/tickets/TicketStateBadge";
import { RequesterIdentityBadge } from "@/components/tickets/RequesterIdentityBadge";
import { portalTicketsApi } from "@/portal/api/portalTickets";
import { usePortalAuth } from "@/portal/auth/PortalAuthContext";
import { getTicketPriorityMeta } from "@/utils/labels";
import { formatDate } from "@/utils/format";

const STATUS_OPTIONS = [
  { value: "", label: "Todos" },
  { value: "false", label: "Abertos" },
  { value: "true", label: "Encerrados" },
];

export default function PortalTicketsPage() {
  const navigate = useNavigate();
  const { clientUser } = usePortalAuth();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | "true" | "false">("false");

  const ticketsQuery = useQuery({
    queryKey: ["portal", "tickets", statusFilter, search.trim()],
    queryFn: () =>
      portalTicketsApi.listTickets({
        isClosed: statusFilter === "" ? undefined : statusFilter === "true",
        text: search.trim() || undefined,
        limit: 50,
      }),
  });

  const statesQuery = useQuery({
    queryKey: ["portal", "workflow-states"],
    queryFn: () => portalTicketsApi.getWorkflowStates(),
  });

  const stateMap = useMemo(
    () => new Map((statesQuery.data ?? []).map((s) => [s.id, s])),
    [statesQuery.data],
  );

  const items = ticketsQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Meus Chamados"
        description={
          clientUser
            ? `Acompanhamento de solicitações de ${clientUser.fullName || clientUser.email}`
            : "Acompanhe suas solicitações de suporte"
        }
      >
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void ticketsQuery.refetch()}
          disabled={ticketsQuery.isFetching}
        >
          <Icon
            name="refresh"
            className={`h-4 w-4 ${ticketsQuery.isFetching ? "animate-spin" : ""}`}
          />
          Atualizar
        </Button>
        <Button size="sm" onClick={() => navigate("/portal/tickets/new")}>
          <Icon name="add" className="h-4 w-4" />
          Novo Chamado
        </Button>
      </PageHeader>

      <Card>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Input
              label="Buscar"
              placeholder="Pesquisar por título ou descrição..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Select
            label="Situação"
            options={STATUS_OPTIONS}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "" | "true" | "false")}
          />
        </div>
      </Card>

      {ticketsQuery.isLoading ? (
        <Loading message="Carregando chamados..." />
      ) : ticketsQuery.isError ? (
        <ErrorDisplay
          message="Não foi possível carregar seus chamados."
          onRetry={() => void ticketsQuery.refetch()}
        />
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon="confirmation_number"
            title="Nenhum chamado encontrado"
            description="Você ainda não possui chamados com os filtros selecionados."
            action={{
              label: "Abrir novo chamado",
              onClick: () => navigate("/portal/tickets/new"),
            }}
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {items.map((ticket) => {
            const prio = getTicketPriorityMeta(ticket.priority);
            const state = ticket.workflowStateId
              ? stateMap.get(ticket.workflowStateId)
              : undefined;
            const stateName = ticket.workflowStateName ?? state?.name ?? null;
            const stateColor = ticket.workflowStateColor ?? state?.color ?? null;

            return (
              <Card
                key={ticket.id}
                className="glass-card-interactive"
                padding={false}
              >
                <button
                  type="button"
                  onClick={() => navigate(`/portal/tickets/${ticket.id}`)}
                  className="flex w-full flex-col gap-3 p-4 text-left sm:flex-row sm:items-center sm:justify-between sm:p-5"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-muted">
                        #{ticket.id.slice(0, 8)}
                      </span>
                      <Badge color={prio.color}>{prio.label}</Badge>
                      {stateName && (
                        <TicketStateBadge name={stateName} color={stateColor} />
                      )}
                      <Badge color={ticket.closedAt ? "slate" : "success"}>
                        {ticket.closedAt ? "Encerrado" : "Aberto"}
                      </Badge>
                      <RequesterIdentityBadge
                        requesterClientUserId={ticket.requesterClientUserId}
                        requesterAuthMethod={ticket.requesterAuthMethod}
                      />
                      {ticket.agentId && (
                        <Badge color="slate">
                          <Icon name="devices" className="mr-1 h-3 w-3" />
                          Via Agente
                        </Badge>
                      )}
                    </div>
                    <p className="truncate text-base font-semibold text-foreground">
                      {ticket.title}
                    </p>
                    <p className="line-clamp-1 text-xs text-muted">
                      {ticket.description}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-3 text-xs text-muted">
                    <span>Atualizado em {formatDate(ticket.updatedAt || ticket.createdAt)}</span>
                    <Icon name="chevron_right" className="h-4 w-4" />
                  </div>
                </button>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
