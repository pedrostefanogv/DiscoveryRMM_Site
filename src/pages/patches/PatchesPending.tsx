import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { Icon, Badge, Button, Card, CardHeader, DataTable, ErrorDisplay, Input, Loading, PageHeader, Pagination, Select, type Column } from "@/components/ui";
import { useClients } from "@/hooks/useClients";
import { useSites } from "@/hooks/useSites";
import { useCursorPagination } from "@/hooks/useCursorPagination";
import { usePatchPending, useScanPatchScope } from "@/hooks/usePatches";
import { useApproveAgentPendingWindowsUpdates, useInstallApprovedWindowsUpdates, useScanAgentWindowsUpdates } from "@/hooks/useAgentWindowsUpdates";
import { useNowTick } from "@/hooks/useNowTick";
import { useAuthorization } from "@/auth/authorization";
import { isAgentOnlineNow } from "@/utils/agentStatus";
import type { PatchPendingAgent, PatchScope } from "@/api/types";
import { PatchPendingContextMenu } from "@/components/patches/PatchPendingContextMenu";
import { formatPatchDate, PATCH_SCOPE_OPTIONS } from "./patchesUtils";

/**
 * Indicador de agente online da lista de pendências.
 *
 * ── PRECEDÊNCIA INVERTIDA EM RELAÇÃO A isAgentOnlineNow ───────────────────────
 * Aqui o campo AUTORITATIVO do servidor (`isOnline`, lido do Redis pelo backend)
 * VENCE o frescor. Motivo: nesta lista NÃO existe sinal fresco.
 * - `lastSeenAt` chega do BANCO e é o ÚLTIMO valor PERSISTIDO: o backend só grava
 *   na TRANSIÇÃO de heartbeat, e a cada ~180s o TTL da chave Redis expira e o job
 *   de expiração grava "Offline". Para um agente que pulsa a cada ~60s esse valor
 *   fica com até ~3 minutos de idade.
 * - O `now` da tela vem do useNowTick (5s) e só CRESCE entre dois fetches.
 * Comparar um dado congelado com um `now` que avança fazia TODO agente virar
 * "Offline" sozinho em 120s (a janela VITE_AGENT_OFFLINE_FALLBACK_MS); o F5
 * corrigia porque refazia o fetch. Com `isOnline` do servidor na frente, a tela
 * depende do fetch (usePatchPending tem refetchInterval) e não do relógio local.
 *
 * Isso NÃO contradiz agentStatus.ts: lá o frescor continua vindo primeiro, porque
 * nas telas de agente (AgentListView, AgentCard) o `lastSeenAt` é atualizado ao
 * vivo pelo heartbeat. Só desviamos no call site, e só quando o payload traz o
 * campo autoritativo — sem ele (payload antigo), vale a regra compartilhada.
 *
 * O `now` vem de fora (useNowTick no componente) para que a decisão seja
 * determinística em teste e se atualize sozinha na tela a cada tick.
 *
 * Segurança do cast abaixo: o endpoint desta lista SEMPRE serializa "Online" ou
 * "Offline" — o handler do backend reduz o enum a esses dois valores antes do DTO
 * (PatchQueryHandlers, GetPatchPendingQueryHandler), então Maintenance/Error do
 * enum AgentStatus nunca chegam aqui. Se isso mudar no servidor, o badge passaria a
 * tratar Manutenção como Offline e este comentário denuncia o ponto a revisar.
 */
export function isPendingAgentOnline(agent: PatchPendingAgent, now: number): boolean {
  // 1) Servidor (Redis) manda, quando o payload traz o campo — ver comentário acima.
  if (typeof agent.isOnline === "boolean") {
    return agent.isOnline;
  }

  // 2) Payload antigo (sem isOnline): frescor de lastSeenAt e, na falta dele, o
  //    status persistido — exatamente a regra compartilhada do console.
  return isAgentOnlineNow(
    {
      status: (agent.status ?? undefined) as "Online" | "Offline" | undefined,
      lastSeenAt: agent.lastSeenAt,
    },
    now,
  );
}

export default function PatchesPending({
  embedded = false,
  sourceFilter = "all",
}: { embedded?: boolean; sourceFilter?: "all" | "os" | "winget" } = {}) {
  const navigate = useNavigate();
  const [scope, setScope] = useState<PatchScope>("global");
  const [selectedClientId, setSelectedClientId] = useState("");
  const [selectedSiteId, setSelectedSiteId] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [searchApplied, setSearchApplied] = useState("");
  const [scanningAgentId, setScanningAgentId] = useState<string | null>(null);
  // Menu de contexto (botão direito na linha): guarda a posição do clique E o
  // agente daquela linha. O menu completo fica aqui; a coluna de ações mantém
  // apenas os atalhos de uso frequente.
  const [contextMenu, setContextMenu] = useState<{ agent: PatchPendingAgent; x: number; y: number } | null>(null);
  const pag = useCursorPagination({ initialLimit: 25 });
  // Tick de 5s: mantém o indicador Online/Offline coerente com o frescor de
  // lastSeenAt sem depender de um novo fetch da lista.
  const now = useNowTick();

  const clients = useClients();
  const sites = useSites(selectedClientId || undefined);
  const list = usePatchPending({
    scope,
    clientId: selectedClientId || undefined,
    siteId: selectedSiteId || undefined,
    cursor: pag.cursor,
    limit: pag.limit,
    search: searchApplied,
    source: sourceFilter === "all" ? undefined : sourceFilter,
  });
  const scan = useScanPatchScope();
  const installApproved = useInstallApprovedWindowsUpdates();
  const approvePending = useApproveAgentPendingWindowsUpdates();
  const scanAgent = useScanAgentWindowsUpdates();
  const { hasAnyPermission } = useAuthorization();
  const canExecute = hasAnyPermission(["Patches.Execute", "patches.*", "admin.*"]);
  const canApprove = hasAnyPermission(["Patches.Edit", "patches.*", "admin.*"]);

  const clientOptions = useMemo(
    () => [{ value: "", label: "Selecione um cliente..." }, ...(clients.data ?? []).map((client) => ({ value: client.id, label: client.name }))],
    [clients.data],
  );
  const siteOptions = useMemo(
    () => [{ value: "", label: "Selecione um site..." }, ...(sites.data ?? []).map((site) => ({ value: site.id, label: site.name }))],
    [sites.data],
  );

  const scopeId = scope === "client" ? selectedClientId : scope === "site" ? selectedSiteId : undefined;
  const canQuery = scope === "global" || Boolean(scopeId);

  const handleScan = async () => {
    try {
      const result = await scan.mutateAsync({ scope, scopeId: scopeId ?? null });
      toast.success(result.message);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao solicitar varredura.");
    }
  };

  const handleApprovePending = async (agent: PatchPendingAgent) => {
    try {
      const result = await approvePending.mutateAsync({
        agentId: agent.agentId,
        action: "Approve",
        scope: "Agent",
        reason: "aprovação em lote na página de pendências",
      });
      toast.success(result.message);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao aprovar pendências.");
    }
  };

  const handleInstallApproved = async (agent: PatchPendingAgent) => {
    try {
      const result = await installApproved.mutateAsync({ agentId: agent.agentId, postAction: "none" });
      toast.success(result.message);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao instalar atualizações aprovadas.");
    }
  };

  const handleScanAgent = async (agent: PatchPendingAgent) => {
    setScanningAgentId(agent.agentId);
    try {
      const result = await scanAgent.mutateAsync({
        agentId: agent.agentId,
        reason: "varredura individual na página de pendências",
      });
      toast.success(result.message);
      // O hook já invalida as queries de patches; refetch garante o status visível nesta lista.
      await list.refetch();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao solicitar varredura do agente.");
    } finally {
      setScanningAgentId(null);
    }
  };

  const columns: Column<PatchPendingAgent>[] = [
    {
      key: "agent",
      header: "Agente",
      render: (agent) => {
        const online = isPendingAgentOnline(agent, now);
        // Offline com lastSeenAt conhecido: o title mostra quando o agente foi
        // visto pela última vez (o Badge em si não aceita title). A data é a do
        // ÚLTIMO VISTO PERSISTIDO no banco — pode estar defasada em relação ao
        // acesso remoto, por isso o rótulo diz explicitamente que é o persistido.
        const vistoPorUltimo =
          !online && agent.lastSeenAt
            ? `Visto por último (persistido) em ${formatPatchDate(agent.lastSeenAt)}`
            : undefined;
        return (
          <div>
            <div className="flex items-center gap-2">
              <p className="font-medium text-foreground">{agent.agentDisplayName ?? agent.hostname}</p>
              <span className="inline-flex" title={vistoPorUltimo}>
                <Badge color={online ? "success" : "slate"}>
                  <span className="flex items-center gap-1">
                    <Icon name={online ? "wifi" : "wifi_off"} className="h-2.5 w-2.5" />
                    {online ? "Online" : "Offline"}
                  </span>
                </Badge>
              </span>
            </div>
            <p className="text-xs text-muted">{agent.clientName} · {agent.siteName}</p>
          </div>
        );
      },
    },
    { key: "pending", header: "Pendentes", className: "text-right tabular-nums", sortValue: (agent) => agent.pendingCount, render: (agent) => agent.pendingCount },
    { key: "critical", header: "Críticas", className: "text-right tabular-nums", sortValue: (agent) => agent.criticalCount, render: (agent) => (
      <Badge color={agent.criticalCount > 0 ? "danger" : "slate"}>{agent.criticalCount}</Badge>
    ) },
    { key: "denied", header: "Recusadas", className: "text-right tabular-nums", render: (agent) => agent.deniedCount },
    { key: "reboot", header: "Reinício", render: (agent) => (
      agent.pendingReboot ? <Badge color="warning"><Icon name="restart_alt" className="mr-1 h-3 w-3" />Pendente</Badge> : <span className="text-xs text-muted">—</span>
    ) },
    { key: "scan", header: "Último scan", render: (agent) => (
      <div>
        <p className="text-sm">{formatPatchDate(agent.lastScanAt)}</p>
        {agent.scanStatus && agent.scanStatus !== "ok" && (
          <p className="text-xs text-danger">scan: {agent.scanStatus}</p>
        )}
      </div>
    ) },
    {
      key: "actions",
      header: "",
      className: "text-right",
      // A LINHA inteira é clicável (navega para o agente), então todo clique
      // dentro da célula de ações precisa parar a propagação — senão aprovar,
      // verificar ou instalar também abriria a aba do agente. O <tr> do DataTable
      // não filtra cliques de controles internos (DataTable.tsx linha 503), então
      // o stopPropagation é responsabilidade de quem renderiza os controles.
      render: (agent) => (
        <div className="flex flex-wrap justify-end gap-2" onClick={(event) => event.stopPropagation()}>
          {/* Sem texto visível: o title serve de tooltip nativo e o aria-label
              mantém o botão acessível (leitor de tela e getByRole por nome). */}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void handleApprovePending(agent)}
            disabled={approvePending.isPending || !canApprove}
            title="Aprovar pendentes"
            aria-label="Aprovar pendentes"
          >
            <Icon name="check_circle" className="h-4 w-4" />
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void handleScanAgent(agent)}
            disabled={scanningAgentId !== null || !canExecute}
            title="Verificar atualizações somente neste agente"
            aria-label={scanningAgentId === agent.agentId ? "Verificando atualizações" : "Verificar atualizações"}
          >
            <Icon name="refresh" className={`h-4 w-4${scanningAgentId === agent.agentId ? " animate-spin" : ""}`} />
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void handleInstallApproved(agent)}
            disabled={installApproved.isPending || !canExecute}
            title="Instalar atualizações aprovadas"
            aria-label="Instalar aprovadas"
          >
            <Icon name="download" className="h-4 w-4" />
          </Button>
        </div>
      ),
    },
  ];

  if (clients.isLoading) return <Loading />;
  if (clients.isError) return <ErrorDisplay onRetry={() => clients.refetch()} />;

  return (
    <div className="space-y-6">
      {embedded ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="secondary" onClick={() => void list.refetch()} disabled={list.isFetching}>
            <Icon name="refresh" className="h-4 w-4" />
            Atualizar
          </Button>
          <Button onClick={() => void handleScan()} disabled={!canQuery || scan.isPending}>
            <Icon name="download" className="h-4 w-4" />
            {scan.isPending ? "Solicitando..." : "Verificar atualizações"}
          </Button>
        </div>
      ) : (
        <PageHeader
          title="Pendências de atualizações"
          description="Agentes com patches pendentes. Use a aba do agente para aprovar/recusar cada KB."
        >
          <Button variant="secondary" onClick={() => void list.refetch()} disabled={list.isFetching}>
            <Icon name="refresh" className="h-4 w-4" />
            Atualizar
          </Button>
          <Button onClick={() => void handleScan()} disabled={!canQuery || scan.isPending}>
            <Icon name="download" className="h-4 w-4" />
            {scan.isPending ? "Solicitando..." : "Verificar atualizações"}
          </Button>
        </PageHeader>
      )}

      <div className="flex flex-wrap items-end gap-3">
        {sourceFilter !== "all" && (
          <Badge color={sourceFilter === "winget" ? "accent" : "primary"}>
            Origem: {sourceFilter === "winget" ? "Winget" : "SO (Windows Update)"}
          </Badge>
        )}
        <Select
          label="Escopo"
          fullWidth={false}
          value={scope}
          onChange={(event) => {
            setScope(event.target.value as PatchScope);
            setSelectedSiteId("");
            pag.reset();
          }}
          options={PATCH_SCOPE_OPTIONS}
        />
        {scope !== "global" && (
          <Select
            label="Cliente"
            fullWidth={false}
            value={selectedClientId}
            onChange={(event) => {
              setSelectedClientId(event.target.value);
              setSelectedSiteId("");
              pag.reset();
            }}
            options={clientOptions}
          />
        )}
        {scope === "site" && (
          <Select
            label="Site"
            fullWidth={false}
            value={selectedSiteId}
            onChange={(event) => {
              setSelectedSiteId(event.target.value);
              pag.reset();
            }}
            options={siteOptions}
          />
        )}
        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setSearchApplied(searchInput.trim());
            pag.reset();
          }}
        >
          <Input label="Buscar" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="hostname, cliente ou site" />
          <Button type="submit" variant="secondary">Buscar</Button>
        </form>
        <Select
          label="Por página"
          fullWidth={false}
          value={String(pag.limit)}
          onChange={(event) => pag.setLimit(Number(event.target.value))}
          options={[10, 25, 50].map((value) => ({ value: String(value), label: String(value) }))}
        />
      </div>

      {!canQuery ? (
        <Card><CardHeader title="Selecione o escopo" subtitle="Escolha cliente ou site para listar as pendências." /></Card>
      ) : list.isLoading ? (
        <Loading />
      ) : list.isError ? (
        <ErrorDisplay onRetry={() => list.refetch()} />
      ) : (
        <Card padding={false}>
          <div className="p-4">
            <DataTable
              columns={columns}
              data={list.data?.items ?? []}
              keyExtractor={(agent) => agent.agentId}
              showPagination={false}
              emptyMessage="Nenhum agente com atualizações pendentes"
              // Mesma navegação que o antigo botão "Abrir" fazia. O DataTable ativa
              // cursor/hover e a navegação por Enter/espaço a partir desta prop.
              onRowClick={(agent) => navigate(`/agents/${agent.agentId}?tab=atualizacoes`)}
              // Botão direito abre o menu completo do agente na posição do clique.
              // preventDefault evita o menu nativo do navegador por cima do nosso.
              onRowContextMenu={(event, agent) => {
                event.preventDefault();
                setContextMenu({ agent, x: event.clientX, y: event.clientY });
              }}
            />
          </div>
          <Pagination
            className="border-t border-border px-4 py-3"
            page={pag.page}
            totalPages={1}
            onPageChange={() => {}}
            itemLabel={`${list.data?.items.length ?? 0} agente(s)`}
            cursor={{
              hasPrev: pag.page > 1,
              hasNext: Boolean(list.data?.hasMore),
              onPrev: pag.goToPrev,
              onNext: () => pag.goToNext(list.data?.nextCursor),
              loading: list.isFetching,
            }}
          />
        </Card>
      )}

      {contextMenu && (
        <PatchPendingContextMenu
          agent={contextMenu.agent}
          now={now}
          position={{ x: contextMenu.x, y: contextMenu.y }}
          scanning={scanningAgentId === contextMenu.agent.agentId}
          onApprove={(agent) => void handleApprovePending(agent)}
          onScan={(agent) => void handleScanAgent(agent)}
          onInstall={(agent) => void handleInstallApproved(agent)}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
}
