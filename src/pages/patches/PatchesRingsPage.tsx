import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  DataTable,
  EmptyState,
  ErrorDisplay,
  Icon,
  Input,
  Loading,
  MetricBar,
  Modal,
  PageHeader,
  Select,
  StatCard,
  type Column,
} from "@/components/ui";
import { useAuthorization } from "@/auth/authorization";
import { useClients } from "@/hooks/useClients";
import { useSites } from "@/hooks/useSites";
import { useAgentLabels } from "@/hooks/useAgentLabels";
import {
  useAssignAgentsToRing,
  useCreatePatchPackagePin,
  useCreatePatchRing,
  useDeletePatchPackagePin,
  useDeletePatchRing,
  usePatchKillSwitch,
  usePatchPackagePins,
  usePatchRingRolloutAudits,
  usePatchRingRollouts,
  usePatchRings,
  usePausePatchRollout,
  usePromotePatchRollout,
  useResumePatchRollout,
  useUpdatePatchRing,
} from "@/hooks/usePatchRings";
import type {
  PatchPackagePin,
  PatchRing,
  PatchRingRollout,
  PatchRingRolloutAudit,
  PatchRingRolloutStatus,
  PatchRingScopeType,
  PatchRingSource,
  UpsertPatchRingRequest,
} from "@/api/patchRings";
import { ensureArray } from "@/utils/ensureArray";
import { formatDate } from "@/utils/format";

type RingsTab = "pipeline" | "config" | "pins" | "audit";

type BadgeColor = "primary" | "success" | "warning" | "danger" | "slate" | "accent";

const STATUS_BADGE: Record<PatchRingRolloutStatus, { label: string; color: BadgeColor }> = {
  Pending: { label: "Pendente", color: "slate" },
  Deploying: { label: "Implantando", color: "accent" },
  Soaking: { label: "Em observação (Soak)", color: "primary" },
  AwaitingManualGate: { label: "Gate Manual", color: "warning" },
  Promoted: { label: "Promovido", color: "success" },
  PausedByHealth: { label: "Pausado (Saúde)", color: "danger" },
  PausedByOperator: { label: "Pausado (Operador)", color: "warning" },
  Killed: { label: "Kill-Switch Ativo", color: "danger" },
};

function formatRemainingSoak(soakEndsAt?: string | null): string {
  if (!soakEndsAt) return "—";
  const diffMs = new Date(soakEndsAt).getTime() - Date.now();
  if (!Number.isFinite(diffMs)) return "—";
  if (diffMs <= 0) return "Concluído";
  const hours = Math.floor(diffMs / 3_600_000);
  const mins = Math.floor((diffMs % 3_600_000) / 60_000);
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    return `${days}d ${hours % 24}h`;
  }
  return `${hours}h ${mins}m`;
}

function calcSuccessRate(rollout?: PatchRingRollout): number {
  if (!rollout) return 100;
  const total = rollout.succeededAgents + rollout.failedAgents;
  if (total === 0) return 100;
  return Math.round((rollout.succeededAgents / total) * 100);
}

const DEFAULT_RING_FORM: UpsertPatchRingRequest = {
  scopeType: "Global",
  name: "",
  ringOrder: 0,
  isDefault: false,
  deferralDays: 0,
  soakHours: 48,
  maxFailureRatePercent: 5,
  postRebootOfflineMinutes: 30,
  autoPauseOnBreach: true,
  requireManualPromotion: false,
  autoAssignLabelId: null,
  isActive: true,
};

export default function PatchesRingsPage() {
  const [activeTab, setActiveTab] = useState<RingsTab>("pipeline");
  const [scopeType, setScopeType] = useState<PatchRingScopeType>("Global");
  const [clientId, setClientId] = useState("");
  const [siteId, setSiteId] = useState("");
  const [sourceFilter, setSourceFilter] = useState<"" | PatchRingSource>("");

  const [ringModalOpen, setRingModalOpen] = useState(false);
  const [editingRing, setEditingRing] = useState<PatchRing | null>(null);
  const [ringForm, setRingForm] = useState<UpsertPatchRingRequest>(DEFAULT_RING_FORM);

  const [actionModal, setActionModal] = useState<{
    kind: "promote" | "pause" | "resume" | "kill-switch";
    rollout: PatchRingRollout;
  } | null>(null);
  const [actionReason, setActionReason] = useState("");

  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinPackageId, setPinPackageId] = useState("");
  const [pinVersion, setPinVersion] = useState("");
  const [pinReason, setPinReason] = useState("");

  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignRingId, setAssignRingId] = useState("");
  const [assignAgentIdsText, setAssignAgentIdsText] = useState("");
  const [assignManualOverride, setAssignManualOverride] = useState(true);

  const { hasAnyPermission } = useAuthorization();
  const canEdit = hasAnyPermission(["Patches.Edit", "patches.*", "admin.*"]);
  const canExecute = hasAnyPermission(["Patches.Execute", "patches.*", "admin.*"]);

  const clients = useClients();
  const sites = useSites(clientId || undefined);
  const labels = useAgentLabels([]);

  const scopeParams = useMemo(
    () => ({
      scopeType,
      clientId: scopeType !== "Global" ? clientId || undefined : undefined,
      siteId: scopeType === "Site" ? siteId || undefined : undefined,
    }),
    [scopeType, clientId, siteId],
  );

  const ringsQuery = usePatchRings(scopeParams);
  const rolloutsQuery = usePatchRingRollouts({ ...scopeParams, source: sourceFilter });
  const pinsQuery = usePatchPackagePins(scopeParams);
  const auditsQuery = usePatchRingRolloutAudits(undefined, 50);

  const createRing = useCreatePatchRing();
  const updateRing = useUpdatePatchRing();
  const deleteRing = useDeletePatchRing();
  const promoteRollout = usePromotePatchRollout();
  const pauseRollout = usePausePatchRollout();
  const resumeRollout = useResumePatchRollout();
  const killSwitch = usePatchKillSwitch();
  const createPin = useCreatePatchPackagePin();
  const deletePin = useDeletePatchPackagePin();
  const assignAgents = useAssignAgentsToRing();

  const rings = useMemo(
    () => [...ensureArray<PatchRing>(ringsQuery.data)].sort((a, b) => a.ringOrder - b.ringOrder),
    [ringsQuery.data],
  );
  const rollouts = useMemo(() => ensureArray<PatchRingRollout>(rolloutsQuery.data), [rolloutsQuery.data]);
  const pins = useMemo(() => ensureArray<PatchPackagePin>(pinsQuery.data), [pinsQuery.data]);
  const audits = useMemo(() => ensureArray<PatchRingRolloutAudit>(auditsQuery.data), [auditsQuery.data]);
  const labelOptions = useMemo(
    () => [
      { value: "", label: "Nenhuma label (manual)" },
      ...ensureArray<{ id: string; name: string }>(labels.data).map((l) => ({ value: l.id, label: l.name })),
    ],
    [labels.data],
  );

  const summary = useMemo(() => {
    const activeRollouts = rollouts.filter((r) => r.status !== "Promoted");
    const breached = rollouts.filter(
      (r) => r.status === "PausedByHealth" || r.status === "Killed",
    );
    const awaitingGate = rollouts.filter((r) => r.status === "AwaitingManualGate");
    const totalAgents = rings.reduce((acc, r) => acc + (r.agentCount ?? 0), 0);
    return {
      ringCount: rings.length,
      totalAgents,
      activeCount: activeRollouts.length,
      breachedCount: breached.length,
      awaitingGateCount: awaitingGate.length,
    };
  }, [rings, rollouts]);

  const openCreateRing = () => {
    setEditingRing(null);
    setRingForm({
      ...DEFAULT_RING_FORM,
      scopeType,
      clientId: scopeType !== "Global" ? clientId || null : null,
      siteId: scopeType === "Site" ? siteId || null : null,
      ringOrder: rings.length,
    });
    setRingModalOpen(true);
  };

  const openEditRing = (ring: PatchRing) => {
    setEditingRing(ring);
    setRingForm({
      scopeType: ring.scopeType,
      clientId: ring.clientId ?? null,
      siteId: ring.siteId ?? null,
      name: ring.name,
      ringOrder: ring.ringOrder,
      isDefault: ring.isDefault,
      deferralDays: ring.deferralDays,
      soakHours: ring.soakHours,
      maxFailureRatePercent: ring.maxFailureRatePercent,
      postRebootOfflineMinutes: ring.postRebootOfflineMinutes,
      autoPauseOnBreach: ring.autoPauseOnBreach,
      requireManualPromotion: ring.requireManualPromotion,
      autoAssignLabelId: ring.autoAssignLabelId ?? null,
      isActive: ring.isActive,
    });
    setRingModalOpen(true);
  };

  const handleSaveRing = async () => {
    if (!ringForm.name.trim()) {
      toast.error("Informe o nome do anel.");
      return;
    }
    try {
      if (editingRing) {
        await updateRing.mutateAsync({ id: editingRing.id, body: ringForm });
        toast.success("Anel atualizado com sucesso.");
      } else {
        await createRing.mutateAsync(ringForm);
        toast.success("Anel criado com sucesso.");
      }
      setRingModalOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar anel.");
    }
  };

  const handleDeleteRing = async (ring: PatchRing) => {
    try {
      await deleteRing.mutateAsync(ring.id);
      toast.success(`Anel "${ring.name}" removido.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao remover anel.");
    }
  };

  const handleConfirmAction = async () => {
    if (!actionModal) return;
    const reason = actionReason.trim();
    if (!reason) {
      toast.error("Informe o motivo obrigatório para auditoria.");
      return;
    }
    try {
      const { kind, rollout } = actionModal;
      if (kind === "promote") {
        await promoteRollout.mutateAsync({ id: rollout.id, body: { reason } });
        toast.success("Rollout promovido para o próximo anel.");
      } else if (kind === "pause") {
        await pauseRollout.mutateAsync({ id: rollout.id, body: { reason } });
        toast.success("Rollout pausado.");
      } else if (kind === "resume") {
        await resumeRollout.mutateAsync({ id: rollout.id, body: { reason } });
        toast.success("Rollout retomado.");
      } else {
        await killSwitch.mutateAsync({
          groupKey: rollout.groupKey,
          scopeType: rollout.scopeType,
          clientId: rollout.clientId ?? undefined,
          siteId: rollout.siteId ?? undefined,
          reason,
        });
        toast.success("Kill-Switch Global ativado.");
      }
      setActionModal(null);
      setActionReason("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha na ação operacional.");
    }
  };

  const handleCreatePin = async () => {
    if (!pinPackageId.trim()) {
      toast.error("Informe o ID do pacote Winget.");
      return;
    }
    if (!pinReason.trim()) {
      toast.error("Informe o motivo do congelamento (obrigatório).");
      return;
    }
    try {
      await createPin.mutateAsync({
        ...scopeParams,
        packageId: pinPackageId.trim(),
        pinnedVersion: pinVersion.trim() || null,
        reason: pinReason.trim() || null,
      });
      toast.success("Pacote Winget congelado.");
      setPinModalOpen(false);
      setPinPackageId("");
      setPinVersion("");
      setPinReason("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao criar pin.");
    }
  };

  const handleDeletePin = async (pin: PatchPackagePin) => {
    try {
      await deletePin.mutateAsync(pin.id);
      toast.success(`Pin de ${pin.packageId} removido.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao remover pin.");
    }
  };

  const handleAssignAgents = async () => {
    const agentIds = assignAgentIdsText
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (agentIds.length === 0) {
      toast.error("Informe ao menos um ID de agente.");
      return;
    }
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const invalidIds = agentIds.filter((id) => !uuidRegex.test(id));
    if (invalidIds.length > 0) {
      toast.error(`ID(s) de agente inválido(s): ${invalidIds.slice(0, 3).join(", ")}`);
      return;
    }
    try {
      const res = await assignAgents.mutateAsync({
        agentIds,
        ringId: assignRingId || null,
        manualOverride: assignManualOverride,
      });
      toast.success(`${res.updated} agente(s) atualizado(s) no anel.`);
      setAssignModalOpen(false);
      setAssignAgentIdsText("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao atribuir agentes ao anel.");
    }
  };

  const rolloutColumns: Column<PatchRingRollout>[] = [
    {
      key: "groupKey",
      header: "Atualização / Pacote",
      render: (r) => (
        <div className="space-y-0.5">
          <div className="font-medium text-foreground">{r.title || r.groupKey}</div>
          <div className="flex items-center gap-1.5 text-xs text-muted">
            <Badge color={r.source === "winget" ? "accent" : "primary"}>
              {r.source === "winget" ? "Winget" : "Windows Update"}
            </Badge>
            <span className="font-mono">{r.groupKey}</span>
          </div>
        </div>
      ),
    },
    {
      key: "ring",
      header: "Anel Atual",
      render: (r) => {
        const matched = rings.find((ring) => ring.id === r.currentRingId);
        return (
          <span className="text-sm text-foreground">
            {r.currentRingName ?? matched?.name ?? `R${r.currentRingOrder ?? matched?.ringOrder ?? 0}`}
          </span>
        );
      },
    },
    {
      key: "status",
      header: "Saúde",
      render: (r) => {
        const meta = STATUS_BADGE[r.status] ?? { label: r.status, color: "slate" as BadgeColor };
        return <Badge color={meta.color}>{meta.label}</Badge>;
      },
    },
    {
      key: "progress",
      header: "Sucesso / Falhas",
      render: (r) => {
        const rate = calcSuccessRate(r);
        return (
          <div className="w-40 space-y-1">
            <MetricBar
              label=""
              value={rate}
              compact
              color={r.failedAgents > 0 ? (rate < 95 ? "danger" : "warning") : "success"}
            />
            <div className="text-[11px] text-muted tabular-nums">
              {r.succeededAgents}/{r.eligibleAgents} ok · {r.failedAgents} falhas
              {r.offlinePostRebootAgents > 0 ? ` · ${r.offlinePostRebootAgents} offline` : ""}
            </div>
          </div>
        );
      },
    },
    {
      key: "soak",
      header: "Soak Restante",
      render: (r) => (
        <span className="text-xs tabular-nums text-muted">
          {formatRemainingSoak(r.soakEndsAt)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Ações",
      render: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          {canExecute && r.status !== "Promoted" && r.status !== "Killed" && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setActionReason("");
                setActionModal({ kind: "promote", rollout: r });
              }}
            >
              Promover
            </Button>
          )}
          {canExecute &&
            (r.status === "Deploying" ||
              r.status === "Soaking" ||
              r.status === "AwaitingManualGate") && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setActionReason("");
                  setActionModal({ kind: "pause", rollout: r });
                }}
              >
                Pausar
              </Button>
            )}
          {canExecute &&
            (r.status === "PausedByHealth" || r.status === "PausedByOperator") && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setActionReason("");
                  setActionModal({ kind: "resume", rollout: r });
                }}
              >
                Retomar
              </Button>
            )}
          {canExecute && r.status !== "Killed" && (
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                setActionReason("");
                setActionModal({ kind: "kill-switch", rollout: r });
              }}
            >
              Kill-Switch
            </Button>
          )}
        </div>
      ),
    },
  ];

  const pinColumns: Column<PatchPackagePin>[] = [
    {
      key: "packageId",
      header: "Pacote Winget",
      render: (p) => (
        <span className="font-mono text-sm font-medium text-foreground">{p.packageId}</span>
      ),
    },
    {
      key: "pinnedVersion",
      header: "Versão Congelada",
      render: (p) => (
        <Badge color={p.pinnedVersion ? "warning" : "danger"}>
          {p.pinnedVersion || "Bloqueado (qualquer versão)"}
        </Badge>
      ),
    },
    {
      key: "scopeType",
      header: "Escopo",
      render: (p) => <span className="text-xs text-muted">{p.scopeType}</span>,
    },
    {
      key: "reason",
      header: "Motivo",
      render: (p) => <span className="text-xs text-muted">{p.reason || "—"}</span>,
    },
    {
      key: "createdAt",
      header: "Criado em",
      render: (p) => <span className="text-xs text-muted">{formatDate(p.createdAt)}</span>,
    },
    {
      key: "actions",
      header: "",
      render: (p) =>
        canEdit ? (
          <Button size="sm" variant="danger" onClick={() => handleDeletePin(p)}>
            Remover
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Anéis de Patch (Windows + Winget)"
        description="Implantação progressiva com soak time, detecção de host offline pós-reboot e circuit-breaker automático."
      >
        {canEdit && (
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setAssignRingId(rings[0]?.id ?? "");
                setAssignModalOpen(true);
              }}
            >
              <Icon name="desktop_windows" className="h-4 w-4" />
              Atribuir Agentes
            </Button>
            <Button variant="secondary" onClick={() => setPinModalOpen(true)}>
              <Icon name="lock" className="h-4 w-4" />
              Congelar App Winget
            </Button>
            <Button variant="primary" onClick={openCreateRing}>
              <Icon name="add" className="h-4 w-4" />
              Novo Anel
            </Button>
          </>
        )}
      </PageHeader>

      <Card>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <Select
            label="Escopo"
            value={scopeType}
            onChange={(e) => {
              setScopeType(e.target.value as PatchRingScopeType);
              setClientId("");
              setSiteId("");
            }}
            options={[
              { value: "Global", label: "Global (todos os clientes)" },
              { value: "Client", label: "Cliente específico" },
              { value: "Site", label: "Site específico" },
            ]}
          />
          {scopeType !== "Global" && (
            <Select
              label="Cliente"
              value={clientId}
              onChange={(e) => {
                setClientId(e.target.value);
                setSiteId("");
              }}
              options={[
                { value: "", label: "Selecione..." },
                ...ensureArray<{ id: string; name: string }>(clients.data).map((c) => ({ value: c.id, label: c.name })),
              ]}
            />
          )}
          {scopeType === "Site" && (
            <Select
              label="Site"
              value={siteId}
              onChange={(e) => setSiteId(e.target.value)}
              options={[
                { value: "", label: "Selecione..." },
                ...ensureArray<{ id: string; name: string }>(sites.data).map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
          )}
          <div className="flex flex-col justify-end">
            <div className="flex items-center gap-1 rounded-xl border border-border bg-surface p-1">
              {(
                [
                  { id: "", label: "Todos" },
                  { id: "os", label: "SO" },
                  { id: "winget", label: "Winget" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id || "all"}
                  type="button"
                  onClick={() => setSourceFilter(opt.id)}
                  className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    sourceFilter === opt.id
                      ? "bg-primary text-white"
                      : "text-muted hover:text-foreground"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Anéis Ativos" value={summary.ringCount} icon="layers" />
        <StatCard label="Agentes Mapeados" value={summary.totalAgents} icon="desktop_windows" />
        <StatCard
          label="Rollouts Ativos"
          value={summary.activeCount}
          icon="schedule"
          trend={`${summary.awaitingGateCount} aguardando gate manual`}
        />
        <StatCard
          label="Alertas / Pausados"
          value={summary.breachedCount}
          icon="warning"
          tone={summary.breachedCount > 0 ? "warning" : "success"}
        />
      </div>

      <div className="flex items-center gap-1 overflow-x-auto border-b border-border" role="tablist">
        {(
          [
            { id: "pipeline", label: "Pipeline & Rollouts", icon: "account_tree" },
            { id: "config", label: "Configuração de Anéis", icon: "tune" },
            { id: "pins", label: `Apps Congelados (${pins.length})`, icon: "lock" },
            { id: "audit", label: "Auditoria", icon: "history" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`relative inline-flex items-center gap-2 whitespace-nowrap px-4 py-2.5 text-sm font-medium transition-colors ${
              activeTab === tab.id
                ? "text-foreground after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-primary"
                : "text-muted hover:text-foreground"
            }`}
          >
            <Icon name={tab.icon} className="h-4 w-4" />
            {tab.label}
          </button>
        ))}
      </div>

      {ringsQuery.isLoading ? (
        <Loading />
      ) : ringsQuery.isError ? (
        <ErrorDisplay
          message="Não foi possível carregar os anéis de patch."
          onRetry={() => ringsQuery.refetch()}
        />
      ) : activeTab === "pipeline" ? (
        <div className="space-y-6">
          <Card>
            <CardHeader
              title="Pipeline de Implantação"
              subtitle="Progressão automática após soak limpo, com circuit-breaker por taxa de falha e offline pós-reboot."
            />
            {rings.length === 0 ? (
              <EmptyState
                icon="layers"
                title="Nenhum anel configurado"
                description="Crie os anéis R0 Piloto, R1 Canário, R2 Produção e R3 Servidores para iniciar o rollout progressivo."
                action={canEdit ? { label: "Criar primeiro anel", onClick: openCreateRing } : undefined}
              />
            ) : (
              <div className="flex flex-col gap-3 lg:flex-row lg:items-stretch lg:overflow-x-auto">
                {rings.map((ring, idx) => {
                  const ringRollouts = rollouts.filter((r) => r.currentRingId === ring.id);
                  const breached = ringRollouts.some(
                    (r) => r.status === "PausedByHealth" || r.status === "Killed",
                  );
                  const awaiting = ringRollouts.some((r) => r.status === "AwaitingManualGate");
                  const healthColor: BadgeColor = breached
                    ? "danger"
                    : awaiting
                      ? "warning"
                      : ring.isActive
                        ? "success"
                        : "slate";
                  const totalOk = ringRollouts.reduce((a, r) => a + r.succeededAgents, 0);
                  const totalFail = ringRollouts.reduce((a, r) => a + r.failedAgents, 0);
                  const pct =
                    totalOk + totalFail > 0 ? Math.round((totalOk / (totalOk + totalFail)) * 100) : 100;
                  const nextSoak = ringRollouts.find((r) => r.soakEndsAt)?.soakEndsAt;

                  return (
                    <div key={ring.id} className="flex flex-1 items-center gap-2 lg:min-w-[230px]">
                      <div className="flex-1 space-y-3 rounded-xl border border-border bg-surface-light/40 p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-xs font-semibold uppercase tracking-wide text-muted">
                              R{ring.ringOrder}
                            </div>
                            <h3 className="text-sm font-semibold text-foreground">{ring.name}</h3>
                          </div>
                          <Badge color={healthColor}>
                            {breached ? "Alerta" : awaiting ? "Gate" : ring.isActive ? "Saudável" : "Inativo"}
                          </Badge>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div>
                            <div className="text-muted">Agentes</div>
                            <div className="font-semibold text-foreground tabular-nums">
                              {ring.agentCount ?? 0}
                            </div>
                          </div>
                          <div>
                            <div className="text-muted">Falhas</div>
                            <div
                              className={`font-semibold tabular-nums ${
                                totalFail > 0 ? "text-danger" : "text-foreground"
                              }`}
                            >
                              {totalFail}
                            </div>
                          </div>
                          <div>
                            <div className="text-muted">Soak</div>
                            <div className="font-semibold text-foreground tabular-nums">
                              {nextSoak ? formatRemainingSoak(nextSoak) : `${ring.soakHours}h`}
                            </div>
                          </div>
                          <div>
                            <div className="text-muted">Atraso</div>
                            <div className="font-semibold text-foreground tabular-nums">
                              D+{ring.deferralDays}
                            </div>
                          </div>
                        </div>

                        <MetricBar
                          label="Sucesso"
                          value={pct}
                          color={pct < 95 ? "danger" : "success"}
                        />

                        <div className="flex flex-wrap gap-1">
                          {ring.requireManualPromotion && <Badge color="warning">Gate Manual</Badge>}
                          {ring.autoAssignLabelName && (
                            <Badge color="accent">{ring.autoAssignLabelName}</Badge>
                          )}
                        </div>
                      </div>
                      {idx < rings.length - 1 && (
                        <Icon
                          name="chevron_right"
                          className="hidden h-5 w-5 shrink-0 text-muted lg:block"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card>
            <CardHeader
              title="Rollouts Ativos"
              subtitle="Acompanhe cada KB ou pacote Winget pelos anéis e execute ações auditadas."
            />
            {rolloutsQuery.isLoading ? (
              <Loading />
            ) : rollouts.length === 0 ? (
              <EmptyState
                icon="verified_user"
                title="Nenhum rollout ativo"
                description="Quando patches ou pacotes Winget forem aprovados, o progresso aparecerá aqui."
              />
            ) : (
              <DataTable data={rollouts} columns={rolloutColumns} keyExtractor={(r) => r.id} />
            )}
          </Card>
        </div>
      ) : activeTab === "config" ? (
        <Card>
          <CardHeader
            title="Configuração de Anéis"
            subtitle="Defina ordem, soak time, limiar de falha, label automática e gate manual."
          />
          <div className="space-y-3">
            {rings.map((ring) => (
              <div
                key={ring.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-border p-4 md:flex-row md:items-center"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Badge color="primary">R{ring.ringOrder}</Badge>
                    <span className="font-semibold text-foreground">{ring.name}</span>
                    {ring.isDefault && <Badge color="accent">Padrão</Badge>}
                    {!ring.isActive && <Badge color="slate">Desativado</Badge>}
                  </div>
                  <div className="text-xs text-muted">
                    Deferral: D+{ring.deferralDays} · Soak: {ring.soakHours}h · Máx. falha:{" "}
                    {ring.maxFailureRatePercent}% · Offline pós-reboot:{" "}
                    {ring.postRebootOfflineMinutes}min
                    {ring.requireManualPromotion ? " · Gate Manual" : " · Promoção Automática"}
                    {ring.autoAssignLabelName ? ` · Label: ${ring.autoAssignLabelName}` : ""}
                  </div>
                </div>
                {canEdit && (
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="secondary" onClick={() => openEditRing(ring)}>
                      Editar
                    </Button>
                    <Button size="sm" variant="danger" onClick={() => handleDeleteRing(ring)}>
                      Excluir
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>
      ) : activeTab === "pins" ? (
        <Card>
          <CardHeader
            title="Apps Congelados (Pins Winget)"
            subtitle="Impede atualização automática de softwares críticos (ex.: sistemas fiscais, Java, Adobe)."
            action={
              canEdit ? (
                <Button size="sm" variant="primary" onClick={() => setPinModalOpen(true)}>
                  Novo Pin
                </Button>
              ) : undefined
            }
          />
          {pins.length === 0 ? (
            <EmptyState
              icon="lock"
              title="Nenhum pacote congelado"
              description="Adicione um packageId Winget para congelar versão ou bloquear atualizações automáticas."
            />
          ) : (
            <DataTable data={pins} columns={pinColumns} keyExtractor={(p) => p.id} />
          )}
        </Card>
      ) : (
        <Card>
          <CardHeader
            title="Auditoria de Rollouts"
            subtitle="Histórico imutável de promoções, pausas, retomadas e Kill-Switch Global."
          />
          <div className="space-y-2">
            {audits.length === 0 ? (
              <EmptyState icon="history" title="Sem registros de auditoria" />
            ) : (
              audits.map((a) => (
                <div
                  key={a.id}
                  className="flex flex-col justify-between gap-1 rounded-xl border border-border p-3 text-xs md:flex-row md:items-center"
                >
                  <div>
                    <span className="font-semibold text-foreground">{a.action}</span>{" "}
                    <span className="font-mono text-muted">({a.groupKey})</span>
                    {a.reason && <div className="text-muted">Motivo: {a.reason}</div>}
                  </div>
                  <div className="text-muted">
                    {a.actorName || "Sistema"} · {formatDate(a.createdAt)}
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      )}

      <Modal
        open={ringModalOpen}
        onClose={() => setRingModalOpen(false)}
        title={editingRing ? `Editar Anel: ${editingRing.name}` : "Novo Anel de Patch"}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRingModalOpen(false)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              onClick={handleSaveRing}
              loading={createRing.isPending || updateRing.isPending}
            >
              Salvar Anel
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Input
            label="Nome do Anel"
            value={ringForm.name}
            onChange={(e) => setRingForm((prev) => ({ ...prev, name: e.target.value }))}
            placeholder="Ex.: R0 Piloto TI"
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Ordem (0 = primeiro)"
              type="number"
              min={0}
              value={String(ringForm.ringOrder)}
              onChange={(e) =>
                setRingForm((prev) => ({ ...prev, ringOrder: Number(e.target.value) || 0 }))
              }
            />
            <Input
              label="Atraso (dias)"
              type="number"
              min={0}
              value={String(ringForm.deferralDays)}
              onChange={(e) =>
                setRingForm((prev) => ({ ...prev, deferralDays: Number(e.target.value) || 0 }))
              }
            />
            <Input
              label="Soak time (horas)"
              type="number"
              min={0}
              value={String(ringForm.soakHours)}
              onChange={(e) =>
                setRingForm((prev) => ({ ...prev, soakHours: Number(e.target.value) || 0 }))
              }
            />
            <Input
              label="Limiar máx. falha (%)"
              type="number"
              min={0}
              max={100}
              value={String(ringForm.maxFailureRatePercent)}
              onChange={(e) =>
                setRingForm((prev) => ({
                  ...prev,
                  maxFailureRatePercent: Number(e.target.value) || 0,
                }))
              }
            />
          </div>
          <Input
            label="Offline pós-reboot p/ alerta (min)"
            type="number"
            min={5}
            value={String(ringForm.postRebootOfflineMinutes)}
            onChange={(e) =>
              setRingForm((prev) => ({
                ...prev,
                postRebootOfflineMinutes: Number(e.target.value) || 30,
              }))
            }
          />
          <Select
            label="Auto-atribuir via Agent Label"
            value={ringForm.autoAssignLabelId ?? ""}
            onChange={(e) =>
              setRingForm((prev) => ({
                ...prev,
                autoAssignLabelId: e.target.value || null,
              }))
            }
            options={labelOptions}
          />
          <div className="space-y-2 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={ringForm.autoPauseOnBreach}
                onChange={(e) =>
                  setRingForm((prev) => ({ ...prev, autoPauseOnBreach: e.target.checked }))
                }
              />
              <span>Auto-pausar rollout quando violar saúde (circuit-breaker)</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={ringForm.requireManualPromotion}
                onChange={(e) =>
                  setRingForm((prev) => ({ ...prev, requireManualPromotion: e.target.checked }))
                }
              />
              <span>Exigir gate manual antes de promover (recomendado p/ Servidores)</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={ringForm.isActive}
                onChange={(e) =>
                  setRingForm((prev) => ({ ...prev, isActive: e.target.checked }))
                }
              />
              <span>Anel ativo</span>
            </label>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(actionModal)}
        onClose={() => setActionModal(null)}
        title={
          actionModal?.kind === "kill-switch"
            ? "Kill-Switch Global"
            : actionModal?.kind === "promote"
              ? "Promover Rollout"
              : actionModal?.kind === "pause"
                ? "Pausar Rollout"
                : "Retomar Rollout"
        }
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setActionModal(null)}>
              Cancelar
            </Button>
            <Button
              variant={actionModal?.kind === "kill-switch" ? "danger" : "primary"}
              onClick={handleConfirmAction}
            >
              Confirmar
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-muted">
            Pacote/KB:{" "}
            <strong className="font-mono text-foreground">{actionModal?.rollout.groupKey}</strong>
          </p>
          <Input
            label="Motivo (obrigatório para auditoria)"
            value={actionReason}
            onChange={(e) => setActionReason(e.target.value)}
            placeholder="Descreva a justificativa operacional..."
          />
        </div>
      </Modal>

      <Modal
        open={pinModalOpen}
        onClose={() => setPinModalOpen(false)}
        title="Congelar Pacote Winget (Pin)"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPinModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" onClick={handleCreatePin} loading={createPin.isPending}>
              Salvar Pin
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Input
            label="ID do Pacote Winget"
            value={pinPackageId}
            onChange={(e) => setPinPackageId(e.target.value)}
            placeholder="Ex.: Adobe.Acrobat.Reader.64-bit"
          />
          <Input
            label="Versão congelada (vazio = bloquear todas)"
            value={pinVersion}
            onChange={(e) => setPinVersion(e.target.value)}
            placeholder="Ex.: 24.001.20643"
          />
          <Input
            label="Motivo"
            value={pinReason}
            onChange={(e) => setPinReason(e.target.value)}
            placeholder="Ex.: Compatibilidade com sistema fiscal"
          />
        </div>
      </Modal>

      <Modal
        open={assignModalOpen}
        onClose={() => setAssignModalOpen(false)}
        title="Atribuir Agentes ao Anel"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAssignModalOpen(false)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              loading={assignAgents.isPending}
              onClick={() => void handleAssignAgents()}
            >
              Aplicar
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Select
            label="Anel de destino"
            value={assignRingId}
            onChange={(e) => setAssignRingId(e.target.value)}
            options={[
              { value: "", label: "Remover atribuição (usar padrão)" },
              ...rings.map((r) => ({ value: r.id, label: `R${r.ringOrder} · ${r.name}` })),
            ]}
          />
          <Input
            label="IDs dos agentes (separados por vírgula ou espaço)"
            value={assignAgentIdsText}
            onChange={(e) => setAssignAgentIdsText(e.target.value)}
            placeholder="uuid-1, uuid-2"
          />
          <label className="flex items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={assignManualOverride}
              onChange={(e) => setAssignManualOverride(e.target.checked)}
            />
            <span>Marcar como override manual (ignorar auto-atribuição por label)</span>
          </label>
        </div>
      </Modal>
    </div>
  );
}
