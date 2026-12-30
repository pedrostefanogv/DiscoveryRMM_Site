import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import {
  listDisplays,
  renewDisplay,
  revokeDisplay,
  type DisplayDeviceDto,
} from "@/api/wallboards";
import { Badge, Button, Card, EmptyState, Icon, Loading } from "@/components/ui";
import { formatExpirationPolicy, resolveDisplayPresence } from "@/pages/displays/displayStatus";
import { RepairDisplayModal } from "@/pages/displays/RepairDisplayModal";

interface Props {
  clientId: string;
  clientName: string;
}

export function ClientDisplaysTab({ clientId, clientName }: Props) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [repairing, setRepairing] = useState<DisplayDeviceDto | null>(null);

  const { data: displays = [], isLoading } = useQuery({
    queryKey: ["displays", "by-client", clientId],
    queryFn: () => listDisplays(clientId),
  });

  if (isLoading) return <Loading />;

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["displays"] });

  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-foreground">TVs / Painéis vinculados</h3>
          <p className="text-xs text-muted">
            Telas e Wallboards exibindo dados de {clientName}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => navigate(`/reports/displays/pair?clientId=${encodeURIComponent(clientId)}`)}
          >
            <Icon name="add" className="h-4 w-4" />
            Parear TV
          </Button>
          <Button size="sm" onClick={() => navigate("/reports/displays")}>
            <Icon name="desktop_windows" className="h-4 w-4" />
            Gerenciar TVs
          </Button>
        </div>
      </div>

      {displays.length === 0 ? (
        <EmptyState
          title="Nenhuma TV vinculada a este cliente"
          description="Clique em Parear TV para autorizar uma tela já vinculada a este cliente."
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {displays.map((d) => {
            const presence = resolveDisplayPresence(d);
            const policy = formatExpirationPolicy(d);
            const canRepair = presence.isInactive || presence.state === "offline" || presence.state === "indeterminate";

            return (
              <div
                key={d.id}
                className="flex flex-col gap-2 rounded-xl border border-border bg-surface-light p-3.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-semibold text-foreground">{d.name}</span>
                    {d.siteName && <span className="ml-1.5 text-[11px] text-muted">• {d.siteName}</span>}
                  </div>
                  <span title={presence.tooltip}>
                    <Badge color={presence.color}>{presence.label}</Badge>
                  </span>
                </div>
                <p className="text-muted">
                  Painel:{" "}
                  <strong className="text-foreground">
                    {d.playlist.length > 1
                      ? `Playlist (${d.playlist.length} slides)`
                      : d.primaryExplorerName || "Não vinculado"}
                  </strong>
                </p>
                <div className="grid grid-cols-2 gap-1 text-muted">
                  <p>Contato: {presence.lastSeenLabel}</p>
                  <p className="font-mono">IP: {d.lastIp || "—"}</p>
                  <p className={policy.isExpiringSoon ? "font-semibold text-warning" : ""}>
                    {policy.text}
                  </p>
                  <p>Refresh {d.refreshIntervalSeconds}s</p>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  {canRepair && (
                    <Button size="sm" variant="primary" onClick={() => setRepairing(d)}>
                      Vincular novamente
                    </Button>
                  )}
                  {!presence.isInactive && d.expirationMode !== "offline_timeout" && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        await renewDisplay(d.id, 30);
                        toast.success("Renovada por 30 dias.");
                        await refresh();
                      }}
                    >
                      Renovar 30d
                    </Button>
                  )}
                  {!presence.isInactive && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-error"
                      onClick={async () => {
                        await revokeDisplay(d.id);
                        toast.success("TV revogada.");
                        await refresh();
                      }}
                    >
                      Revogar
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <RepairDisplayModal
        device={repairing}
        onClose={() => setRepairing(null)}
        onRepaired={refresh}
      />
    </Card>
  );
}
