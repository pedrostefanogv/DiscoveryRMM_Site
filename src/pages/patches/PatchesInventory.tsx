import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { Icon, Badge, Button, Card, CardHeader, DataTable, ErrorDisplay, Input, Loading, Modal, PageHeader, Pagination, Select, type Column } from "@/components/ui";
import { useClients } from "@/hooks/useClients";
import { useSites } from "@/hooks/useSites";
import { useCursorPagination } from "@/hooks/useCursorPagination";
import { useCreatePatchApproval, useInstallPatchScope, usePatchInventory, usePatchInventoryAgents, useScanPatchScope } from "@/hooks/usePatches";
import { useSetAgentWindowsUpdateApproval } from "@/hooks/useAgentWindowsUpdates";
import { useAuthorization } from "@/auth/authorization";
import { UpdateDetailsSection } from "@/components/patches/UpdateInfoModal";
import type { PatchInventoryAgent, PatchInventoryGroup, PatchScope } from "@/api/types";
import {
  approvalColor,
  approvalLabel,
  formatKbList,
  formatPatchDate,
  PATCH_SCOPE_OPTIONS,
  PATCH_SEVERITY_OPTIONS,
  PATCH_STATUS_OPTIONS,
  severityColor,
  statusColor,
  statusLabel,
} from "./patchesUtils";

export default function PatchesInventory({
  embedded = false,
  sourceFilter = "all",
}: { embedded?: boolean; sourceFilter?: "all" | "os" | "winget" } = {}) {
  const navigate = useNavigate();
  const [scope, setScope] = useState<PatchScope>("global");
  const [selectedClientId, setSelectedClientId] = useState("");
  const [selectedSiteId, setSelectedSiteId] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [searchApplied, setSearchApplied] = useState("");
  const [severity, setSeverity] = useState("");
  const [status, setStatus] = useState("");
  const [order, setOrder] = useState<"asc" | "desc">("asc");
  const pag = useCursorPagination({ initialLimit: 25 });

  const [selectedGroup, setSelectedGroup] = useState<PatchInventoryGroup | null>(null);
  const agentsPag = useCursorPagination({ initialLimit: 50 });

  const clients = useClients();
  const sites = useSites(selectedClientId || undefined);
  const list = usePatchInventory({
    scope,
    clientId: selectedClientId || undefined,
    siteId: selectedSiteId || undefined,
    cursor: pag.cursor,
    limit: pag.limit,
    search: searchApplied,
    severity: severity || undefined,
    status: status || undefined,
    order,
  });
  const agents = usePatchInventoryAgents({
    groupKey: selectedGroup?.groupKey ?? "",
    scope,
    clientId: selectedClientId || undefined,
    siteId: selectedSiteId || undefined,
    cursor: agentsPag.cursor,
    limit: agentsPag.limit,
  });
  const scan = useScanPatchScope();
  const setApproval = useSetAgentWindowsUpdateApproval();
  const createScopeApproval = useCreatePatchApproval();
  const installScope = useInstallPatchScope();
  const { hasAnyPermission } = useAuthorization();
  const canApprove = hasAnyPermission(["Patches.Edit", "patches.*", "admin.*"]);
  const canExecute = hasAnyPermission(["Patches.Execute", "patches.*", "admin.*"]);

  const applyScopeApproval = async (group: PatchInventoryGroup, action: "Approve" | "Deny") => {
    const scopeType = scope === "global" ? "Global" : scope === "client" ? "Client" : "Site";
    const scopeId = scope === "global" ? null : scope === "client" ? selectedClientId : selectedSiteId;
    if (scopeType !== "Global" && !scopeId) {
      toast.error("Selecione o cliente/site.");
      return;
    }
    try {
      await createScopeApproval.mutateAsync({
        scopeType,
        scopeId,
        updateKey: group.groupKey,
        action,
        reason: action === "Deny" ? "recusada no inventário de atualizações" : "aprovada no inventário de atualizações",
      });
      toast.success(action === "Deny" ? "Atualização recusada no escopo." : "Atualização aprovada no escopo.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao salvar aprovação.");
    }
  };

  const installInScope = async (group: PatchInventoryGroup) => {
    const scopeId = scope === "global" ? null : scope === "client" ? selectedClientId : selectedSiteId;
    if (scope !== "global" && !scopeId) {
      toast.error("Selecione o cliente/site.");
      return;
    }
    try {
      const result = await installScope.mutateAsync({
        scope,
        scopeId,
        updateKeys: [group.groupKey],
      });
      toast.success(result.message);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao instalar atualizações no escopo.");
    }
  };

  const handleApproval = async (
    agent: PatchInventoryAgent,
    action: "approve" | "deny",
  ) => {
    try {
      await setApproval.mutateAsync({
        agentId: agent.agentId,
        updateKey: agent.updateKey,
        action,
        scope: "Agent",
        reason: action === "deny" ? "recusada no inventário de atualizações" : "aprovada no inventário de atualizações",
      });
      toast.success(action === "deny" ? "Atualização recusada." : "Atualização aprovada.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao salvar aprovação.");
    }
  };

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
  const filteredItems = useMemo(() => {
    const raw = list.data?.items ?? [];
    if (sourceFilter === "all") return raw;
    return raw.filter((item) => {
      const isWinget =
        item.updateType?.toLowerCase().includes("winget") ||
        item.updateType?.toLowerCase().includes("third_party") ||
        item.groupKey?.toLowerCase().startsWith("winget:");
      return sourceFilter === "winget" ? Boolean(isWinget) : !isWinget;
    });
  }, [list.data?.items, sourceFilter]);

  const handleScan = async () => {
    try {
      const result = await scan.mutateAsync({ scope, scopeId: scopeId ?? null });
      toast.success(result.message);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao solicitar varredura.");
    }
  };

  const columns: Column<PatchInventoryGroup>[] = [
    {
      key: "update",
      header: "Atualização",
      render: (item) => (
        <div className="min-w-0 max-w-md space-y-0.5">
          <button
            type="button"
            className="block max-w-full truncate text-left font-medium text-foreground hover:text-primary hover:underline"
            title={item.title}
            onClick={(event) => {
              event.stopPropagation();
              setSelectedGroup(item);
              agentsPag.reset();
            }}
          >
            {item.title}
          </button>
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted">
            <span className="font-mono text-[11px] text-foreground/80">{formatKbList(item.kbIds)}</span>
            <span aria-hidden>·</span>
            <span>{item.classification ?? "Sem classificação"}</span>
            {item.updateType === "feature" ? <Badge color="accent">recursos</Badge> : null}
            {item.isOptional ? <Badge color="slate">opcional</Badge> : null}
            {item.requiresReboot ? <Badge color="warning">reinício</Badge> : null}
          </p>
          {item.description ? (
            <p className="line-clamp-1 text-xs text-muted/90" title={item.description}>
              {item.description}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: "severity",
      header: "Severidade",
      render: (item) => (
        <Badge color={severityColor(item.severity)}>{item.severity ?? "—"}</Badge>
      ),
    },
    { key: "pending", header: "Pendentes", className: "text-right tabular-nums", render: (item) => item.pendingAgents },
    { key: "installed", header: "Instaladas", className: "text-right tabular-nums", render: (item) => item.installedAgents },
    { key: "denied", header: "Recusadas", className: "text-right tabular-nums", render: (item) => item.deniedAgents },
    { key: "last", header: "Última coleta", render: (item) => formatPatchDate(item.lastSeenAt) },
    {
      key: "details",
      header: "",
      className: "text-right",
      render: (item) => (
        <div className="flex flex-wrap justify-end gap-1.5">
          {canApprove && (
            <>
              <Button
                size="sm"
                variant="secondary"
                onClick={(event) => {
                  event.stopPropagation();
                  void applyScopeApproval(item, "Approve");
                }}
                disabled={createScopeApproval.isPending}
                title="Aprovar esta atualização no escopo selecionado"
              >
                Aprovar
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={(event) => {
                  event.stopPropagation();
                  void applyScopeApproval(item, "Deny");
                }}
                disabled={createScopeApproval.isPending}
                title="Recusar esta atualização no escopo selecionado"
              >
                Recusar
              </Button>
            </>
          )}
          {canExecute && (
            <Button
              size="sm"
              variant="secondary"
              onClick={(event) => {
                event.stopPropagation();
                void installInScope(item);
              }}
              disabled={installScope.isPending}
              title="Instalar as aprovadas desta atualização nos agentes do escopo"
            >
              Instalar
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            onClick={(event) => {
              event.stopPropagation();
              setSelectedGroup(item);
              agentsPag.reset();
            }}
          >
            <Icon name="visibility" className="h-4 w-4" />
            Agentes
          </Button>
        </div>
      ),
    },
  ];

  const agentColumns: Column<PatchInventoryAgent>[] = [
    {
      key: "agent",
      header: "Agente",
      render: (agent) => (
        <button
          type="button"
          className="text-left text-primary hover:underline"
          onClick={() => navigate(`/agents/${agent.agentId}?tab=atualizacoes`)}
        >
          <span className="block font-medium">{agent.agentDisplayName ?? agent.hostname}</span>
          <span className="block text-xs text-muted">{agent.clientName} · {agent.siteName}</span>
        </button>
      ),
    },
    { key: "status", header: "Status", render: (agent) => <Badge color={statusColor(agent.status)}>{statusLabel(agent.status)}</Badge> },
    { key: "approval", header: "Aprovação", render: (agent) => <Badge color={approvalColor(agent.approvalState)}>{approvalLabel(agent.approvalState)}</Badge> },
    { key: "severity", header: "Severidade", render: (agent) => <Badge color={severityColor(agent.severity)}>{agent.severity ?? "—"}</Badge> },
    { key: "reported", header: "Reportada", render: (agent) => formatPatchDate(agent.reportedAt) },
    {
      key: "actions",
      header: "",
      className: "text-right",
      render: (agent) => (
        <div className="flex justify-end gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            onClick={(event) => {
              event.stopPropagation();
              void handleApproval(agent, "approve");
            }}
            disabled={setApproval.isPending || !canApprove}
            title="Aprovar para este agente"
          >
            Aprovar
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={(event) => {
              event.stopPropagation();
              void handleApproval(agent, "deny");
            }}
            disabled={setApproval.isPending || !canApprove}
            title="Recusar para este agente"
          >
            Recusar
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
          title="Inventário de atualizações"
          description="Visão por atualização (KB) com contagem de agentes pendentes/instalados e drill-down."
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
        <Select label="Severidade" fullWidth={false} value={severity} onChange={(event) => { setSeverity(event.target.value); pag.reset(); }} options={PATCH_SEVERITY_OPTIONS} />
        <Select label="Status" fullWidth={false} value={status} onChange={(event) => { setStatus(event.target.value); pag.reset(); }} options={PATCH_STATUS_OPTIONS} />
        <Select
          label="Ordem"
          fullWidth={false}
          value={order}
          onChange={(event) => {
            setOrder(event.target.value === "desc" ? "desc" : "asc");
            pag.reset();
          }}
          options={[{ value: "asc", label: "A–Z" }, { value: "desc", label: "Z–A" }]}
        />
        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setSearchApplied(searchInput.trim());
            pag.reset();
          }}
        >
          <Input label="Buscar" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="KB, título ou classificação" />
          <Button type="submit" variant="secondary">Buscar</Button>
        </form>
      </div>

      {!canQuery ? (
        <Card><CardHeader title="Selecione o escopo" subtitle="Escolha cliente ou site para carregar o inventário." /></Card>
      ) : list.isLoading ? (
        <Loading />
      ) : list.isError ? (
        <ErrorDisplay onRetry={() => list.refetch()} />
      ) : (
        <Card padding={false}>
          <div className="p-4">
            <DataTable
              columns={columns}
              data={filteredItems}
              keyExtractor={(item) => item.groupKey}
              showPagination={false}
              emptyMessage="Nenhuma atualização inventariada"
            />
          </div>
          <Pagination
            className="border-t border-border px-4 py-3"
            page={pag.page}
            totalPages={1}
            onPageChange={() => {}}
            itemLabel={`${filteredItems.length} atualização(ões)`}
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

      <Modal
        open={selectedGroup !== null}
        onClose={() => setSelectedGroup(null)}
        title={selectedGroup ? selectedGroup.title : "Detalhes da atualização"}
        maxWidth="max-w-4xl"
      >
        <div className="space-y-4">
          {selectedGroup ? (
            <UpdateDetailsSection
              item={{
                title: selectedGroup.title,
                description: selectedGroup.description,
                kbIds: selectedGroup.kbIds,
                groupKey: selectedGroup.groupKey,
                classification: selectedGroup.classification,
                severity: selectedGroup.severity,
                updateType: selectedGroup.updateType,
                isOptional: selectedGroup.isOptional,
                requiresReboot: selectedGroup.requiresReboot,
                source: selectedGroup.source,
                supportUrl: selectedGroup.supportUrl,
                publishedAt: selectedGroup.publishedAt,
              }}
            />
          ) : null}
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-foreground">
              Agentes neste escopo ({selectedGroup?.pendingAgents ?? 0} pendente(s) · {selectedGroup?.installedAgents ?? 0} instalada(s))
            </h4>
          </div>
          {agents.isLoading ? (
            <Loading />
          ) : agents.isError ? (
            <ErrorDisplay onRetry={() => agents.refetch()} />
          ) : (
            <>
              <DataTable
                columns={agentColumns}
                data={agents.data?.items ?? []}
                keyExtractor={(agent) => agent.agentId}
                showPagination={false}
                emptyMessage="Nenhum agente neste escopo possui esta atualização"
              />
              <Pagination
                page={agentsPag.page}
                totalPages={1}
                onPageChange={() => {}}
                cursor={{
                  hasPrev: agentsPag.page > 1,
                  hasNext: Boolean(agents.data?.hasMore),
                  onPrev: agentsPag.goToPrev,
                  onNext: () => agentsPag.goToNext(agents.data?.nextCursor),
                  loading: agents.isFetching,
                }}
              />
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
