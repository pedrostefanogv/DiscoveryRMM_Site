import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  Badge,
  BatteryGauge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorDisplay,
  HelpHint,
  Icon,
  Input,
  Loading,
  MetricBar,
  Modal,
  SearchableSelect,
  Select,
  type MaterialSymbolName,
} from "@/components/ui";
import { useAuthorization } from "@/auth/authorization";
import { useAgentsBySite } from "@/hooks/useAgents";
import { useClientEffectiveConfig } from "@/hooks/useConfigurationApi";
import {
  useApproveNetworkCandidate,
  useCreateNetworkCredential,
  useCreateNetworkDevice,
  useDeleteNetworkCredential,
  useDeleteNetworkDevice,
  useIgnoreNetworkCandidate,
  useNetworkCandidates,
  useNetworkCredentials,
  useNetworkDevices,
  useSiteProbeConfig,
  useTriggerNetworkDiscovery,
  useUpdateSiteProbeConfig,
} from "@/hooks/useNetwork";
import {
  parseDeviceSummary,
  type NetworkCredentialProfile,
  type NetworkDevice,
  type NetworkDeviceCategory,
  type NetworkDiscoveryCandidate,
  type NetworkProtocol,
} from "@/api/network";
import { ensureArray } from "@/utils/ensureArray";
import { NetworkDeviceDrawer } from "./NetworkDeviceDrawer";

const CATEGORY_OPTIONS: Array<{ value: NetworkDeviceCategory; label: string; icon: MaterialSymbolName }> = [
  { value: "Firewall", label: "Firewall", icon: "shield" },
  { value: "Switch", label: "Switch", icon: "lan" },
  { value: "AccessPoint", label: "Access Point", icon: "wifi" },
  { value: "Printer", label: "Impressora", icon: "print" },
  { value: "Ups", label: "Nobreak / UPS", icon: "bolt" },
  { value: "Hypervisor", label: "Hypervisor", icon: "dns" },
  { value: "Camera", label: "Câmera", icon: "videocam" },
  { value: "ServerAgentless", label: "Servidor Agentless", icon: "storage" },
  { value: "Other", label: "Outro", icon: "devices" },
];

const CATEGORY_ICON: Record<NetworkDeviceCategory, MaterialSymbolName> = Object.fromEntries(
  CATEGORY_OPTIONS.map((c) => [c.value, c.icon]),
) as Record<NetworkDeviceCategory, MaterialSymbolName>;

const STATUS_COLOR = {
  Online: "success",
  Warning: "warning",
  Critical: "danger",
  Offline: "danger",
  Unknown: "slate",
} as const;

interface SiteNetworkTabProps {
  clientId: string;
  siteId: string;
}

export function SiteNetworkTab({ clientId, siteId }: SiteNetworkTabProps) {
  const [categoryFilter, setCategoryFilter] = useState<"" | NetworkDeviceCategory>("");
  const [selectedDevice, setSelectedDevice] = useState<NetworkDevice | null>(null);
  const [createAssetOnApprove, setCreateAssetOnApprove] = useState(true);

  const [probeModalOpen, setProbeModalOpen] = useState(false);
  const [primaryAgentId, setPrimaryAgentId] = useState("");
  const [backupAgentId, setBackupAgentId] = useState("");
  const [allowedSubnets, setAllowedSubnets] = useState("192.168.1.0/24");

  const [credModalOpen, setCredModalOpen] = useState(false);
  const [credName, setCredName] = useState("SNMPv3 Padrão");
  const [credProtocol, setCredProtocol] = useState<NetworkProtocol>("SnmpV3");
  const [credCommunity, setCredCommunity] = useState("");
  const [credUser, setCredUser] = useState("");
  const [credAuthPass, setCredAuthPass] = useState("");
  const [credPrivPass, setCredPrivPass] = useState("");

  const [deviceModalOpen, setDeviceModalOpen] = useState(false);
  const [devName, setDevName] = useState("");
  const [devIp, setDevIp] = useState("");
  const [devCategory, setDevCategory] = useState<NetworkDeviceCategory>("Switch");
  const [devProfile, setDevProfile] = useState("switch_ifmib");
  const [devCredId, setDevCredId] = useState("");

  const [discoverModalOpen, setDiscoverModalOpen] = useState(false);
  const [discoverSubnets, setDiscoverSubnets] = useState("");
  const [deleteTargetDevice, setDeleteTargetDevice] = useState<NetworkDevice | null>(null);
  const [linkedAssetAction, setLinkedAssetAction] = useState<"Retire" | "KeepActive" | "DeleteAsset">("Retire");

  const { hasAnyPermission } = useAuthorization();
  const canCreate = hasAnyPermission(["NetworkDevices.Create", "networkdevices.*", "admin.*"]);
  const canEdit = hasAnyPermission(["NetworkDevices.Edit", "networkdevices.*", "admin.*"]);
  const canDelete = hasAnyPermission(["NetworkDevices.Delete", "networkdevices.*", "admin.*"]);
  const canExecute = hasAnyPermission(["NetworkDevices.Execute", "networkdevices.*", "admin.*"]);
  const canViewClientConfig = hasAnyPermission(["ClientConfig.View", "clientconfig.*", "admin.*"]);

  const effectiveConfigQuery = useClientEffectiveConfig(canViewClientConfig ? clientId : "");
  const effectiveDeletePolicy = String(
    effectiveConfigQuery.data?.assetOnSourceDeletePolicy ?? "Ask",
  );
  const shouldAskOnDelete = effectiveDeletePolicy === "Ask";

  useEffect(() => {
    if (effectiveConfigQuery.data) {
      setCreateAssetOnApprove(Boolean(effectiveConfigQuery.data.assetAutoTagNetworkDevices));
    }
  }, [effectiveConfigQuery.data]);

  const probeQuery = useSiteProbeConfig(siteId);
  const candidatesQuery = useNetworkCandidates(siteId, "Pending");
  const devicesQuery = useNetworkDevices({ clientId, siteId, category: categoryFilter });
  const credentialsQuery = useNetworkCredentials(clientId, siteId);
  const agentsQuery = useAgentsBySite(siteId);

  const updateProbe = useUpdateSiteProbeConfig(siteId);
  const triggerDiscovery = useTriggerNetworkDiscovery();
  const createCredential = useCreateNetworkCredential();
  const deleteCredential = useDeleteNetworkCredential();
  const approveCandidate = useApproveNetworkCandidate();
  const ignoreCandidate = useIgnoreNetworkCandidate();
  const createDevice = useCreateNetworkDevice();
  const deleteDevice = useDeleteNetworkDevice();

  const probe = probeQuery.data;
  const candidates = useMemo(() => ensureArray<NetworkDiscoveryCandidate>(candidatesQuery.data), [candidatesQuery.data]);
  const devices = useMemo(() => ensureArray<NetworkDevice>(devicesQuery.data), [devicesQuery.data]);
  const credentials = useMemo(() => ensureArray<NetworkCredentialProfile>(credentialsQuery.data), [credentialsQuery.data]);
  const agents = useMemo(
    () =>
      ensureArray<{
        id: string;
        hostname: string;
        displayName?: string | null;
        operatingSystem?: string | null;
        isOnline?: boolean;
        status?: string | null;
      }>(agentsQuery.data),
    [agentsQuery.data],
  );
  const primaryAgentFallback = useMemo(
    () => agents.find((a) => a.id === probe?.primaryAgentId),
    [agents, probe?.primaryAgentId],
  );
  const backupAgentFallback = useMemo(
    () => agents.find((a) => a.id === probe?.backupAgentId),
    [agents, probe?.backupAgentId],
  );
  const primaryLabel =
    probe?.primaryAgentHostname || primaryAgentFallback?.displayName || primaryAgentFallback?.hostname;
  const backupLabel =
    probe?.backupAgentHostname || backupAgentFallback?.displayName || backupAgentFallback?.hostname;

  const openProbeModal = () => {
    setPrimaryAgentId(probe?.primaryAgentId ?? "");
    setBackupAgentId(probe?.backupAgentId ?? "");
    try {
      const parsed = probe?.allowedSubnetsJson ? (JSON.parse(probe.allowedSubnetsJson) as string[]) : [];
      setAllowedSubnets(parsed.join(", ") || "192.168.1.0/24");
    } catch {
      setAllowedSubnets("192.168.1.0/24");
    }
    setProbeModalOpen(true);
  };

  const handleSaveProbe = async () => {
    const subnets = allowedSubnets
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await updateProbe.mutateAsync({
        primaryAgentId: primaryAgentId || null,
        backupAgentId: backupAgentId || null,
        allowedSubnetsJson: JSON.stringify(subnets),
        allowCgnatOverride: false,
        defaultPollIntervalSeconds: 300,
      });
      toast.success("Configuração do Probe salva.");
      setProbeModalOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar Probe.");
    }
  };

  const handleTriggerDiscover = async () => {
    const subnets = discoverSubnets
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await triggerDiscovery.mutateAsync({
        siteId,
        subnets: subnets.length > 0 ? subnets : undefined,
      });
      toast.success("Varredura de rede enviada ao Probe!");
      setDiscoverModalOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao iniciar descoberta.");
    }
  };

  const handleSaveCredential = async () => {
    if (!credName.trim()) {
      toast.error("Informe o nome do perfil.");
      return;
    }
    if (credProtocol === "SnmpV2c" && !credCommunity.trim()) {
      toast.error("Informe a community SNMPv2c.");
      return;
    }
    if (credProtocol === "SnmpV3" && (!credUser.trim() || !credAuthPass.trim() || !credPrivPass.trim())) {
      toast.error("Preencha usuário, senha Auth e senha Priv para SNMPv3.");
      return;
    }
    try {
      await createCredential.mutateAsync({
        clientId,
        siteId,
        name: credName.trim(),
        protocol: credProtocol,
        snmpPort: 161,
        v2cCommunity: credProtocol === "SnmpV2c" ? credCommunity : null,
        v3Username: credProtocol === "SnmpV3" ? credUser : null,
        v3SecurityLevel: credProtocol === "SnmpV3" ? "AuthPriv" : null,
        v3AuthProtocol: credProtocol === "SnmpV3" ? "SHA256" : null,
        v3AuthPassphrase: credProtocol === "SnmpV3" ? credAuthPass : null,
        v3PrivProtocol: credProtocol === "SnmpV3" ? "AES256" : null,
        v3PrivPassphrase: credProtocol === "SnmpV3" ? credPrivPass : null,
      });
      toast.success("Credencial SNMP salva (criptografada fail-closed).");
      setCredModalOpen(false);
      setCredCommunity("");
      setCredAuthPass("");
      setCredPrivPass("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar credencial.");
    }
  };

  const handleCreateDevice = async () => {
    if (!devName.trim() || !devIp.trim()) {
      toast.error("Informe nome e endereço IP.");
      return;
    }
    try {
      await createDevice.mutateAsync({
        clientId,
        siteId,
        name: devName.trim(),
        ipAddress: devIp.trim(),
        category: devCategory,
        profileKey: devProfile,
        credentialProfileId: devCredId || null,
        icmpEnabled: true,
        autoTicketEnabled: true,
      });
      toast.success("Equipamento cadastrado.");
      setDeviceModalOpen(false);
      setDevName("");
      setDevIp("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao cadastrar equipamento.");
    }
  };

  const handleApprove = async (id: string) => {
    try {
      await approveCandidate.mutateAsync({ id, body: { createCmdbAsset: createAssetOnApprove } });
      toast.success("Equipamento aprovado e adicionado ao monitoramento!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao aprovar candidato.");
    }
  };

  const handleIgnore = async (id: string) => {
    try {
      await ignoreCandidate.mutateAsync(id);
      toast.success("Candidato ignorado.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao ignorar candidato.");
    }
  };

  return (
    <div className="space-y-4">
      {/* Probe Primary / Backup Header */}
      <Card>
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 flex-1">
            <div className="rounded-xl border border-border bg-surface-light/40 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-muted">
                  Probe Primário
                  <HelpHint title="Probe Primário & Failover">
                    <p>O Probe é o agente Windows/Linux responsável por coletar SNMP, ICMP e TCP na LAN deste site.</p>
                    <p>Se o primário perder lease (&gt;90s), o backup assume automaticamente.</p>
                  </HelpHint>
                </span>
                <Badge color={probe?.primaryAgentOnline ? "success" : "slate"}>
                  {primaryLabel ? (probe?.primaryAgentOnline ? "Online" : "Offline") : "Não definido"}
                </Badge>
              </div>
              <div className="mt-1 text-sm font-medium text-foreground">
                {primaryLabel || "Selecione um agente Win/Linux"}
              </div>
            </div>
            <div className="rounded-xl border border-border bg-surface-light/40 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                  Probe Backup (Failover)
                </span>
                <Badge color={probe?.backupAgentOnline ? "success" : "slate"}>
                  {backupLabel ? (probe?.backupAgentOnline ? "Online" : "Offline") : "Opcional"}
                </Badge>
              </div>
              <div className="mt-1 text-sm font-medium text-foreground">
                {backupLabel || "Sem failover configurado"}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <>
                <Button size="sm" variant="secondary" onClick={() => setCredModalOpen(true)}>
                  <Icon name="lock" className="h-4 w-4" />
                  Credenciais SNMP ({credentials.length})
                </Button>
                <Button size="sm" variant="secondary" onClick={openProbeModal}>
                  <Icon name="settings" className="h-4 w-4" />
                  Configurar Probe & Sub-redes
                </Button>
              </>
            )}
            {canExecute && (
              <Button size="sm" variant="primary" onClick={() => setDiscoverModalOpen(true)}>
                <Icon name="search" className="h-4 w-4" />
                Descobrir Rede agora
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Pending Discovery Candidates Banner */}
      {candidates.length > 0 && (
        <Card className="border-primary/40 bg-primary/5">
          <CardHeader
            title={`Descobertos (${candidates.length} pendentes)`}
            subtitle="Equipamentos encontrados na LAN aguardando aprovação."
            action={
              <label className="flex items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={createAssetOnApprove}
                  onChange={(e) => setCreateAssetOnApprove(e.target.checked)}
                />
                <span>Criar também no CMDB</span>
                <HelpHint title="Etiqueta CMDB automática" align="right">
                  <p>Quando marcado, o equipamento aprovado recebe automaticamente um ativo 1:1 no CMDB com etiqueta de patrimônio e QR Code.</p>
                </HelpHint>
              </label>
            }
          />
          <div className="space-y-2">
            {candidates.map((c) => (
              <div
                key={c.id}
                className="flex flex-col justify-between gap-2 rounded-xl border border-border bg-surface p-3 md:flex-row md:items-center"
              >
                <div className="flex items-center gap-3">
                  <Icon name={CATEGORY_ICON[c.detectedCategory] ?? "devices"} className="h-5 w-5 text-primary" />
                  <div>
                    <div className="text-sm font-medium text-foreground">
                      {c.hostname || c.ipAddress}{" "}
                      <span className="font-mono text-xs text-muted">({c.ipAddress})</span>
                    </div>
                    <div className="text-xs text-muted">
                      {c.vendor || "Fabricante desconhecido"} · {c.detectedCategory}
                      {c.snmpReachable ? " · SNMP OK" : " · ICMP/TCP"}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="primary" onClick={() => handleApprove(c.id)}>
                    Aprovar e Monitorar
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => handleIgnore(c.id)}>
                    Ignorar
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Devices Grid */}
      <Card>
        <CardHeader
          title="Equipamentos de Rede & SNMP"
          subtitle="Switches, firewalls, impressoras (toner CMYK), nobreaks (UPS) e hypervisors."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-44">
                <Select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value as "" | NetworkDeviceCategory)}
                  options={[
                    { value: "", label: "Todas as categorias" },
                    ...CATEGORY_OPTIONS.map((c) => ({ value: c.value, label: c.label })),
                  ]}
                />
              </div>
              {canCreate && (
                <Button size="sm" variant="primary" onClick={() => setDeviceModalOpen(true)}>
                  <Icon name="add" className="h-4 w-4" />
                  Cadastrar Equipamento
                </Button>
              )}
            </div>
          }
        />

        {devicesQuery.isLoading ? (
          <Loading />
        ) : devicesQuery.isError ? (
          <ErrorDisplay
            message="Erro ao carregar equipamentos de rede."
            onRetry={() => devicesQuery.refetch()}
          />
        ) : devices.length === 0 ? (
          <EmptyState
            icon="lan"
            title="Nenhum equipamento monitorado"
            description="Execute uma descoberta de rede ou cadastre um equipamento manualmente."
            action={
              canCreate
                ? { label: "+ Cadastrar Equipamento", onClick: () => setDeviceModalOpen(true) }
                : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {devices.map((d) => {
              const summary = parseDeviceSummary(d);
              return (
                <div
                  key={d.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedDevice(d)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedDevice(d);
                    }
                  }}
                  className="cursor-pointer text-left rounded-xl border border-border bg-surface-light/30 p-4 space-y-3 transition-colors hover:border-primary/40 hover:bg-surface-light/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        name={CATEGORY_ICON[d.category] ?? "devices"}
                        className="h-5 w-5 shrink-0 text-primary"
                      />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-foreground">{d.name}</div>
                        <div className="truncate font-mono text-xs text-muted">{d.ipAddress}</div>
                      </div>
                    </div>
                    <Badge color={STATUS_COLOR[d.status] ?? "slate"}>{d.status}</Badge>
                  </div>

                  {/* Printer 4 CMYK MetricBars */}
                  {d.category === "Printer" && (
                    <div className="space-y-1.5 pt-1" data-testid={`printer-cmyk-${d.id}`}>
                      <MetricBar label="C" value={summary.tonerCyan ?? null} color="accent" compact />
                      <MetricBar label="M" value={summary.tonerMagenta ?? null} color="danger" compact />
                      <MetricBar label="Y" value={summary.tonerYellow ?? null} color="warning" compact />
                      <MetricBar label="K" value={summary.tonerBlack ?? null} color="primary" compact />
                    </div>
                  )}

                  {/* UPS BatteryGauge */}
                  {d.category === "Ups" && (
                    <div className="flex items-center justify-between pt-1" data-testid={`ups-gauge-${d.id}`}>
                      <BatteryGauge
                        percent={summary.batteryPercent ?? null}
                        onAc={summary.upsStatus !== "OnBattery"}
                        state={summary.upsStatus ?? null}
                        size="sm"
                      />
                      {summary.runtimeMinutes != null && (
                        <span className="text-xs text-muted tabular-nums">
                          {summary.runtimeMinutes} min autonomia
                        </span>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between text-[11px] text-muted pt-1 border-t border-border/60">
                    <span>{d.vendor || d.profileKey}</span>
                    <div className="flex items-center gap-2">
                      <span className="tabular-nums">
                        {d.lastLatencyMs != null ? `${Math.round(d.lastLatencyMs)} ms` : "—"}
                      </span>
                      {canDelete && (
                        <button
                          type="button"
                          title="Excluir equipamento"
                          onClick={(e) => {
                            e.stopPropagation();
                            setLinkedAssetAction("Retire");
                            setDeleteTargetDevice(d);
                          }}
                          className="text-muted hover:text-danger"
                        >
                          <Icon name="delete" className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <NetworkDeviceDrawer device={selectedDevice} onClose={() => setSelectedDevice(null)} />

      {/* Probe Config Modal */}
      <Modal
        open={probeModalOpen}
        onClose={() => setProbeModalOpen(false)}
        title="Configurar Probe & Sub-redes Permitidas"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setProbeModalOpen(false)}>Cancelar</Button>
            <Button variant="primary" onClick={handleSaveProbe}>Salvar</Button>
          </div>
        }
      >
        <div className="space-y-3">
          <SearchableSelect
            label="Probe Primário (Windows/Linux)"
            placeholder="Selecione o agente primário..."
            searchPlaceholder="Buscar por hostname..."
            value={primaryAgentId}
            onChange={setPrimaryAgentId}
            options={agents.map((a) => {
              const online = a.isOnline === true || a.status === "Online";
              return {
                value: a.id,
                label: a.displayName || a.hostname,
                sublabel: [a.hostname, a.operatingSystem].filter(Boolean).join(" · "),
                badge: online ? "Online" : "Offline",
                badgeTone: online ? "success" : "muted",
              };
            })}
          />
          <SearchableSelect
            label="Probe Backup (Failover)"
            placeholder="Nenhum (opcional)"
            searchPlaceholder="Buscar por hostname..."
            value={backupAgentId}
            onChange={setBackupAgentId}
            options={agents.map((a) => {
              const online = a.isOnline === true || a.status === "Online";
              return {
                value: a.id,
                label: a.displayName || a.hostname,
                sublabel: [a.hostname, a.operatingSystem].filter(Boolean).join(" · "),
                badge: online ? "Online" : "Offline",
                badgeTone: online ? "success" : "muted",
              };
            })}
          />
          <div className="space-y-1">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-medium text-muted-foreground">Sub-redes RFC 1918 permitidas</span>
              <HelpHint title="Allowlist de Sub-redes">
                <p>Somente IPs privados RFC 1918 (10.x, 172.16-31.x, 192.168.x) com máscara até /22 são aceitos (fail-closed contra SSRF).</p>
              </HelpHint>
            </div>
            <Input
              value={allowedSubnets}
              onChange={(e) => setAllowedSubnets(e.target.value)}
              placeholder="192.168.1.0/24, 10.0.10.0/24"
            />
          </div>
        </div>
      </Modal>

      {/* Discovery Trigger Modal */}
      <Modal
        open={discoverModalOpen}
        onClose={() => setDiscoverModalOpen(false)}
        title="Descobrir Rede agora"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDiscoverModalOpen(false)}>Cancelar</Button>
            <Button variant="primary" onClick={handleTriggerDiscover} loading={triggerDiscovery.isPending}>
              Iniciar Varredura
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-muted">
            O Probe ativo executará varredura rate-limited apenas nas sub-redes RFC 1918 autorizadas.
          </p>
          <Input
            label="Sub-redes (opcional — vazio usa as configuradas)"
            value={discoverSubnets}
            onChange={(e) => setDiscoverSubnets(e.target.value)}
            placeholder="Ex.: 192.168.1.0/24"
          />
        </div>
      </Modal>

      {/* SNMP Credentials Modal */}
      <Modal
        open={credModalOpen}
        onClose={() => setCredModalOpen(false)}
        title="Nova Credencial SNMP (Write-Only)"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCredModalOpen(false)}>Cancelar</Button>
            <Button variant="primary" onClick={handleSaveCredential}>Salvar Credencial</Button>
          </div>
        }
      >
        <div className="space-y-3">
          {credentials.length > 0 && (
            <div className="space-y-1.5 border-b border-border pb-3">
              <div className="text-xs font-semibold text-muted uppercase">Perfis existentes</div>
              {credentials.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between rounded-lg border border-border bg-surface-light/40 px-3 py-1.5 text-xs"
                >
                  <span>
                    <strong className="text-foreground">{c.name}</strong> ({c.protocol})
                  </span>
                  {canDelete && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        void deleteCredential
                          .mutateAsync(c.id)
                          .then(() => toast.success("Credencial removida."))
                          .catch((err) =>
                            toast.error(
                              err instanceof Error ? err.message : "Erro ao remover credencial.",
                            ),
                          )
                      }
                    >
                      <Icon name="delete" className="h-3.5 w-3.5 text-danger" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
          <Input label="Nome do Perfil" value={credName} onChange={(e) => setCredName(e.target.value)} />
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-medium text-muted-foreground">Protocolo SNMP</span>
            <HelpHint title="SNMPv3 vs SNMPv2c">
              <p><strong>SNMPv3 (authPriv):</strong> criptografado com SHA-256 + AES-256 (recomendado).</p>
              <p><strong>SNMPv2c:</strong> apenas leitura por community; use somente em redes isoladas.</p>
              <p>Todas as credenciais são write-only e cifradas com AES-GCM.</p>
            </HelpHint>
          </div>
          <Select
            value={credProtocol}
            onChange={(e) => setCredProtocol(e.target.value as NetworkProtocol)}
            options={[
              { value: "SnmpV3", label: "SNMPv3 (AuthPriv SHA-256/AES — Recomendado)" },
              { value: "SnmpV2c", label: "SNMPv2c (Read-Only)" },
            ]}
          />
          {credProtocol === "SnmpV2c" ? (
            <Input
              label="Community (Read-Only)"
              type="password"
              value={credCommunity}
              onChange={(e) => setCredCommunity(e.target.value)}
            />
          ) : (
            <>
              <Input label="Usuário SNMPv3" value={credUser} onChange={(e) => setCredUser(e.target.value)} />
              <Input
                label="Senha Auth (SHA-256)"
                type="password"
                value={credAuthPass}
                onChange={(e) => setCredAuthPass(e.target.value)}
              />
              <Input
                label="Senha Priv (AES-256)"
                type="password"
                value={credPrivPass}
                onChange={(e) => setCredPrivPass(e.target.value)}
              />
            </>
          )}
        </div>
      </Modal>

      {/* Create Device Modal */}
      <Modal
        open={deviceModalOpen}
        onClose={() => setDeviceModalOpen(false)}
        title="Cadastrar Equipamento"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeviceModalOpen(false)}>Cancelar</Button>
            <Button variant="primary" onClick={handleCreateDevice}>Salvar</Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Input label="Nome" value={devName} onChange={(e) => setDevName(e.target.value)} placeholder="Ex.: Switch Core Rack A" />
          <Input label="Endereço IP" value={devIp} onChange={(e) => setDevIp(e.target.value)} placeholder="192.168.1.2" />
          <Select
            label="Categoria"
            value={devCategory}
            onChange={(e) => setDevCategory(e.target.value as NetworkDeviceCategory)}
            options={CATEGORY_OPTIONS.map((c) => ({ value: c.value, label: c.label }))}
          />
          <Select
            label="Perfil MIB/OID"
            value={devProfile}
            onChange={(e) => setDevProfile(e.target.value)}
            options={[
              { value: "switch_ifmib", label: "Switch (IF-MIB)" },
              { value: "mikrotik", label: "MikroTik RouterOS" },
              { value: "fortigate", label: "FortiGate" },
              { value: "pfsense", label: "pfSense / OPNsense" },
              { value: "printer_rfc3805", label: "Impressora (RFC 3805 CMYK)" },
              { value: "ups_rfc1628", label: "Nobreak / UPS (RFC 1628 / APC)" },
              { value: "hypervisor_snmp", label: "Hypervisor SNMP" },
              { value: "icmp_tcp", label: "Genérico ICMP / TCP" },
            ]}
          />
          <Select
            label="Credencial SNMP (opcional)"
            value={devCredId}
            onChange={(e) => setDevCredId(e.target.value)}
            options={[
              { value: "", label: "Sem SNMP (apenas ICMP/TCP)" },
              ...credentials.map((c) => ({ value: c.id, label: `${c.name} (${c.protocol})` })),
            ]}
          />
        </div>
      </Modal>

      {/* Delete NetworkDevice + Linked Asset Policy Modal */}
      <Modal
        open={Boolean(deleteTargetDevice)}
        onClose={() => setDeleteTargetDevice(null)}
        title={`Excluir ${deleteTargetDevice?.name ?? "equipamento"}`}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleteTargetDevice(null)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              loading={deleteDevice.isPending}
              onClick={() => {
                if (!deleteTargetDevice) return;
                const actionToSend = shouldAskOnDelete
                  ? linkedAssetAction
                  : (["Retire", "KeepActive", "DeleteAsset"].includes(effectiveDeletePolicy)
                      ? (effectiveDeletePolicy as "Retire" | "KeepActive" | "DeleteAsset")
                      : undefined);
                void deleteDevice
                  .mutateAsync({ id: deleteTargetDevice.id, linkedAssetAction: actionToSend })
                  .then(() => {
                    toast.success("Equipamento removido.");
                    setDeleteTargetDevice(null);
                  })
                  .catch((err) =>
                    toast.error(err instanceof Error ? err.message : "Erro ao remover equipamento."),
                  );
              }}
            >
              Confirmar Exclusão
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-muted">
            O que deseja fazer caso exista um ativo (etiqueta QR) no CMDB vinculado a{" "}
            <strong className="text-foreground">{deleteTargetDevice?.name}</strong>?
          </p>
          {shouldAskOnDelete ? (
            <Select
              label="Ação sobre o ativo vinculado"
              value={linkedAssetAction}
              onChange={(e) =>
                setLinkedAssetAction(e.target.value as "Retire" | "KeepActive" | "DeleteAsset")
              }
              options={[
                { value: "Retire", label: "Desativar ativo (preserva histórico e QR — recomendado)" },
                { value: "KeepActive", label: "Manter Ativo e desvincular do equipamento" },
                { value: "DeleteAsset", label: "Excluir também o ativo (soft-delete)" },
              ]}
            />
          ) : (
            <p className="text-xs text-muted">
              Política configurada para este cliente:{" "}
              <strong className="text-foreground">{effectiveDeletePolicy}</strong>.
            </p>
          )}
        </div>
      </Modal>
    </div>
  );
}
