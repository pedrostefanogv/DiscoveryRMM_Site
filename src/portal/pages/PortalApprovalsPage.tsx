import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
} from "@/components/ui";
import { portalTicketsApi } from "@/portal/api/portalTickets";
import { PortalApiError } from "@/portal/api/portalClient";
import type { TicketApprovalStatus } from "@/api/tickets";
import { formatDateTime } from "@/utils/format";

const STATUS_BADGE: Record<
  TicketApprovalStatus,
  { label: string; color: "warning" | "success" | "danger" | "slate" }
> = {
  Pending: { label: "Pendente", color: "warning" },
  Approved: { label: "Aprovado", color: "success" },
  Rejected: { label: "Rejeitado", color: "danger" },
  Cancelled: { label: "Cancelado", color: "slate" },
};

export default function PortalApprovalsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [comments, setComments] = useState<Record<string, string>>({});
  const [decidingId, setDecidingId] = useState<string | null>(null);

  const approvalsQuery = useQuery({
    queryKey: ["portal", "approvals"],
    queryFn: () => portalTicketsApi.listApprovals(),
  });

  const decideMutation = useMutation({
    mutationFn: ({
      approvalId,
      approved,
      comment,
    }: {
      approvalId: string;
      approved: boolean;
      comment?: string;
    }) => portalTicketsApi.decideApproval(approvalId, { approved, comment }),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({ queryKey: ["portal", "approvals"] });
      toast.success(vars.approved ? "Solicitação aprovada." : "Solicitação rejeitada.");
      setComments((prev) => {
        const next = { ...prev };
        delete next[vars.approvalId];
        return next;
      });
    },
    onError: (err) => {
      if (err instanceof PortalApiError && err.code === "strong_sso_required") {
        toast.error(
          "Esta aprovação exige autenticação forte via provedor SSO (OIDC ou SAML 2.0).",
        );
        return;
      }
      toast.error(err instanceof Error ? err.message : "Erro ao registrar decisão.");
    },
    onSettled: () => setDecidingId(null),
  });

  const items = approvalsQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Aprovações"
        description="Solicitações de mudança ou execução aguardando sua decisão."
      >
        <Button
          size="sm"
          variant="secondary"
          onClick={() => void approvalsQuery.refetch()}
          disabled={approvalsQuery.isFetching}
        >
          <Icon
            name="refresh"
            className={`h-4 w-4 ${approvalsQuery.isFetching ? "animate-spin" : ""}`}
          />
          Atualizar
        </Button>
      </PageHeader>

      {approvalsQuery.isLoading ? (
        <Loading message="Carregando aprovações..." />
      ) : approvalsQuery.isError ? (
        <ErrorDisplay
          message="Não foi possível carregar suas aprovações."
          onRetry={() => void approvalsQuery.refetch()}
        />
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon="verified_user"
            title="Nenhuma aprovação pendente ou registrada"
            description="Quando uma solicitação de aprovação for atribuída a você, ela aparecerá aqui."
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {items.map((item) => {
            const statusMeta = STATUS_BADGE[item.status] ?? {
              label: item.status,
              color: "slate" as const,
            };
            const isPending = item.status === "Pending";
            const busy = decidingId === item.id && decideMutation.isPending;

            return (
              <Card key={item.id}>
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-semibold text-foreground">
                          {item.title}
                        </h2>
                        <Badge color={statusMeta.color}>{statusMeta.label}</Badge>
                      </div>
                      {item.ticketTitle && (
                        <button
                          type="button"
                          onClick={() => navigate(`/portal/tickets/${item.ticketId}`)}
                          className="text-xs font-medium text-primary hover:underline"
                        >
                          Chamado: {item.ticketTitle} (#{item.ticketId.slice(0, 8)})
                        </button>
                      )}
                      {item.requestedByName && (
                        <p className="text-xs text-muted">
                          Solicitado por {item.requestedByName} em{" "}
                          {formatDateTime(item.createdAt)}
                        </p>
                      )}
                    </div>
                  </div>

                  {item.reason && (
                    <p className="rounded-xl border border-border bg-surface-light px-3 py-2 text-sm text-foreground">
                      {item.reason}
                    </p>
                  )}

                  {item.decisionComment && (
                    <p className="text-xs text-muted-foreground">
                      Justificativa: “{item.decisionComment}”
                    </p>
                  )}

                  {isPending && (
                    <div className="space-y-3 border-t border-border pt-3">
                      <Input
                        placeholder="Comentário ou justificativa (opcional)"
                        value={comments[item.id] ?? ""}
                        onChange={(e) =>
                          setComments((prev) => ({
                            ...prev,
                            [item.id]: e.target.value,
                          }))
                        }
                      />
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={busy}
                          onClick={() => {
                            setDecidingId(item.id);
                            decideMutation.mutate({
                              approvalId: item.id,
                              approved: false,
                              comment: comments[item.id]?.trim() || undefined,
                            });
                          }}
                        >
                          <Icon name="close" className="h-4 w-4" />
                          Rejeitar
                        </Button>
                        <Button
                          size="sm"
                          disabled={busy}
                          loading={busy}
                          onClick={() => {
                            setDecidingId(item.id);
                            decideMutation.mutate({
                              approvalId: item.id,
                              approved: true,
                              comment: comments[item.id]?.trim() || undefined,
                            });
                          }}
                        >
                          <Icon name="check" className="h-4 w-4" />
                          Aprovar
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
