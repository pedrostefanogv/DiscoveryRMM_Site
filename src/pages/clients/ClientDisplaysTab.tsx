import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { listDisplays, renewDisplay, revokeDisplay } from "@/api/wallboards";
import { Badge, Button, Card, EmptyState, Icon, Loading } from "@/components/ui";

interface Props {
  clientId: string;
  clientName: string;
}

export function ClientDisplaysTab({ clientId, clientName }: Props) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: displays = [], isLoading } = useQuery({
    queryKey: ["displays", "by-client", clientId],
    queryFn: () => listDisplays(clientId),
  });

  if (isLoading) return <Loading />;

  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-foreground">TVs / Painéis vinculados</h3>
          <p className="text-xs text-muted">
            Telas e Wallboards exibindo dados de {clientName}.
          </p>
        </div>
        <Button size="sm" onClick={() => navigate("/reports/displays")}>
          <Icon name="desktop_windows" className="h-4 w-4" />
          Gerenciar TVs
        </Button>
      </div>

      {displays.length === 0 ? (
        <EmptyState
          title="Nenhuma TV vinculada a este cliente"
          description="Ao parear uma TV em /reports/displays/pair, selecione este cliente para fixar o escopo."
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {displays.map((d) => {
            const remDays = Math.max(
              0,
              Math.ceil((new Date(d.expiresAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000)),
            );
            return (
              <div
                key={d.id}
                className="flex flex-col gap-2 rounded-xl border border-border bg-surface-light p-3.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">{d.name}</span>
                  <Badge color={d.status === "active" ? "success" : "danger"}>{d.status}</Badge>
                </div>
                <p className="text-muted">
                  Painel: <strong className="text-foreground">{d.primaryExplorerName || "Não vinculado"}</strong>
                </p>
                <p className="text-muted">Validade: {remDays} dia(s) restante(s) • Refresh {d.refreshIntervalSeconds}s</p>
                {d.status === "active" && (
                  <div className="flex gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        await renewDisplay(d.id, 30);
                        toast.success("Renovada por 30 dias.");
                        await queryClient.invalidateQueries({ queryKey: ["displays"] });
                      }}
                    >
                      Renovar 30d
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-error"
                      onClick={async () => {
                        await revokeDisplay(d.id);
                        toast.success("TV revogada.");
                        await queryClient.invalidateQueries({ queryKey: ["displays"] });
                      }}
                    >
                      Revogar
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
