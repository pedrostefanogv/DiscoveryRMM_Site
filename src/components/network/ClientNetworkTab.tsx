import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  Badge,
  BatteryGauge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorDisplay,
  Icon,
  Input,
  Loading,
  MetricBar,
  Modal,
  Select,
  StatCard,
} from "@/components/ui";
import { useAuthorization } from "@/auth/authorization";
import { useSites } from "@/hooks/useSites";
import { useCreateNetworkDevice, useNetworkDevices } from "@/hooks/useNetwork";
import { parseDeviceSummary, type NetworkDevice, type NetworkDeviceCategory } from "@/api/network";
import { ensureArray } from "@/utils/ensureArray";
import { NetworkDeviceDrawer } from "./NetworkDeviceDrawer";

type SiteOption = { id: string; name: string };

interface ClientNetworkTabProps {
  clientId: string;
}

export function ClientNetworkTab({ clientId }: ClientNetworkTabProps) {
  const [selectedDevice, setSelectedDevice] = useState<NetworkDevice | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [siteId, setSiteId] = useState("");
  const [name, setName] = useState("");
  const [ipAddress, setIpAddress] = useState("");
  const [category, setCategory] = useState<NetworkDeviceCategory>("Switch");

  const { hasAnyPermission } = useAuthorization();
  const canCreate = hasAnyPermission(["NetworkDevices.Create", "networkdevices.*", "admin.*"]);

  const sitesQuery = useSites(clientId);
  const devicesQuery = useNetworkDevices({ clientId });
  const createDevice = useCreateNetworkDevice();

  const sites = useMemo(() => ensureArray<SiteOption>(sitesQuery.data), [sitesQuery.data]);
  const devices = useMemo(() => ensureArray<NetworkDevice>(devicesQuery.data), [devicesQuery.data]);

  const groupedBySite = useMemo(() => {
    const map = new Map<string, { siteName: string; items: NetworkDevice[] }>();
    for (const s of sites) {
      map.set(s.id, { siteName: s.name, items: [] });
    }
    for (const d of devices) {
      const existing = map.get(d.siteId) ?? { siteName: d.siteName || "Site", items: [] };
      existing.items.push(d);
      map.set(d.siteId, existing);
    }
    return Array.from(map.entries()).filter(([, g]) => g.items.length > 0);
  }, [sites, devices]);

  const stats = useMemo(() => {
    const online = devices.filter((d) => d.status === "Online").length;
    const issues = devices.filter((d) => d.status === "Warning" || d.status === "Critical" || d.status === "Offline").length;
    return { total: devices.length, online, issues };
  }, [devices]);

  const handleCreate = async () => {
    if (!siteId || !name.trim() || !ipAddress.trim()) {
      toast.error("Selecione o site e informe nome e IP.");
      return;
    }
    try {
      await createDevice.mutateAsync({
        clientId,
        siteId,
        name: name.trim(),
        ipAddress: ipAddress.trim(),
        category,
        profileKey: category === "Printer" ? "printer_rfc3805" : category === "Ups" ? "ups_rfc1628" : "switch_ifmib",
        icmpEnabled: true,
        autoTicketEnabled: true,
      });
      toast.success("Equipamento cadastrado.");
      setCreateOpen(false);
      setName("");
      setIpAddress("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao cadastrar equipamento.");
    }
  };

  if (devicesQuery.isLoading) return <Loading />;
  if (devicesQuery.isError) {
    return (
      <ErrorDisplay
        message="Erro ao carregar equipamentos de rede do cliente."
        onRetry={() => devicesQuery.refetch()}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Equipamentos Totais" value={stats.total} icon="lan" />
        <StatCard label="Online" value={stats.online} icon="wifi" tone="success" />
        <StatCard
          label="Alertas / Offline"
          value={stats.issues}
          icon="warning"
          tone={stats.issues > 0 ? "warning" : "success"}
        />
      </div>

      <Card>
        <CardHeader
          title="Rede / SNMP (Visão Consolidada por Site)"
          subtitle="Acompanhe equipamentos agentless de todos os sites deste cliente."
          action={
            canCreate ? (
              <Button size="sm" variant="primary" onClick={() => setCreateOpen(true)}>
                <Icon name="add" className="h-4 w-4" />
                Cadastrar Equipamento
              </Button>
            ) : undefined
          }
        />

        {groupedBySite.length === 0 ? (
          <EmptyState
            icon="lan"
            title="Nenhum equipamento cadastrado"
            description="Cadastre switches, firewalls, impressoras ou nobreaks em qualquer site deste cliente."
            action={canCreate ? { label: "+ Cadastrar Equipamento", onClick: () => setCreateOpen(true) } : undefined}
          />
        ) : (
          <div className="space-y-5">
            {groupedBySite.map(([sId, group]) => (
              <div key={sId} className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-foreground">
                  <div className="flex items-center gap-2">
                    <Icon name="apartment" className="h-4 w-4 text-primary" />
                    <span>{group.siteName}</span>
                    <Badge color="slate">{group.items.length}</Badge>
                  </div>
                  <Badge
                    color={
                      group.items.some((d) => d.status === "Offline" || d.status === "Critical")
                        ? "danger"
                        : group.items.some((d) => d.status === "Warning")
                          ? "warning"
                          : "success"
                    }
                  >
                    {group.items.filter((d) => d.status === "Online").length}/{group.items.length} online
                  </Badge>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {group.items.map((d) => {
                    const summary = parseDeviceSummary(d);
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setSelectedDevice(d)}
                        className="text-left rounded-xl border border-border bg-surface-light/30 p-3.5 space-y-2 hover:border-primary/40"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium text-foreground">{d.name}</span>
                          <Badge
                            color={
                              d.status === "Online"
                                ? "success"
                                : d.status === "Warning"
                                  ? "warning"
                                  : d.status === "Critical" || d.status === "Offline"
                                    ? "danger"
                                    : "slate"
                            }
                          >
                            {d.status}
                          </Badge>
                        </div>
                        <div className="text-xs font-mono text-muted">
                          {d.ipAddress} · {d.category}
                        </div>
                        {d.category === "Printer" && (
                          <div className="grid grid-cols-2 gap-1">
                            <MetricBar label="C" value={summary.tonerCyan ?? null} color="accent" compact />
                            <MetricBar label="M" value={summary.tonerMagenta ?? null} color="danger" compact />
                            <MetricBar label="Y" value={summary.tonerYellow ?? null} color="warning" compact />
                            <MetricBar label="K" value={summary.tonerBlack ?? null} color="primary" compact />
                          </div>
                        )}
                        {d.category === "Ups" && (
                          <BatteryGauge
                            percent={summary.batteryPercent ?? null}
                            onAc={summary.upsStatus !== "OnBattery"}
                            size="sm"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <NetworkDeviceDrawer device={selectedDevice} onClose={() => setSelectedDevice(null)} />

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Cadastrar Equipamento"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancelar</Button>
            <Button variant="primary" onClick={handleCreate}>Salvar</Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Select
            label="Site"
            value={siteId}
            onChange={(e) => setSiteId(e.target.value)}
            options={[
              { value: "", label: "Selecione o site..." },
              ...sites.map((s) => ({ value: s.id, label: s.name })),
            ]}
          />
          <Input label="Nome" value={name} onChange={(e) => setName(e.target.value)} />
          <Input label="Endereço IP" value={ipAddress} onChange={(e) => setIpAddress(e.target.value)} />
          <Select
            label="Categoria"
            value={category}
            onChange={(e) => setCategory(e.target.value as NetworkDeviceCategory)}
            options={[
              { value: "Firewall", label: "Firewall" },
              { value: "Switch", label: "Switch" },
              { value: "Printer", label: "Impressora" },
              { value: "Ups", label: "Nobreak / UPS" },
              { value: "Hypervisor", label: "Hypervisor" },
              { value: "Other", label: "Outro" },
            ]}
          />
        </div>
      </Modal>
    </div>
  );
}
