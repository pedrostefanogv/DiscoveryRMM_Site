import { useMemo, useState } from "react";
import {
  Badge,
  BatteryGauge,
  Card,
  CardHeader,
  EmptyState,
  ErrorDisplay,
  Input,
  Loading,
  MetricBar,
  PageHeader,
  Select,
  StatCard,
} from "@/components/ui";
import { useClients } from "@/hooks/useClients";
import { useNetworkDevices } from "@/hooks/useNetwork";
import {
  parseDeviceSummary,
  type NetworkDevice,
  type NetworkDeviceCategory,
  type NetworkDeviceStatus,
} from "@/api/network";
import { ensureArray } from "@/utils/ensureArray";
import { NetworkDeviceDrawer } from "@/components/network/NetworkDeviceDrawer";

export default function NetworkNocPage() {
  const [clientId, setClientId] = useState("");
  const [category, setCategory] = useState<"" | NetworkDeviceCategory>("");
  const [status, setStatus] = useState<"" | NetworkDeviceStatus>("");
  const [search, setSearch] = useState("");
  const [selectedDevice, setSelectedDevice] = useState<NetworkDevice | null>(null);

  const clients = useClients();
  const devicesQuery = useNetworkDevices({
    clientId: clientId || undefined,
    category,
    status,
    search: search.trim() || undefined,
  });

  const devices = useMemo(() => {
    const all = ensureArray<NetworkDevice>(devicesQuery.data);
    const term = search.trim().toLowerCase();
    if (!term) return all;
    return all.filter(
      (d) =>
        d.name.toLowerCase().includes(term) ||
        d.ipAddress.toLowerCase().includes(term) ||
        (d.clientName ?? "").toLowerCase().includes(term) ||
        (d.siteName ?? "").toLowerCase().includes(term),
    );
  }, [devicesQuery.data, search]);
  const counts = useMemo(() => {
    const online = devices.filter((d) => d.status === "Online").length;
    const warning = devices.filter((d) => d.status === "Warning").length;
    const critical = devices.filter((d) => d.status === "Critical" || d.status === "Offline").length;
    return { total: devices.length, online, warning, critical };
  }, [devices]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="NOC de Rede / SNMP"
        description="Visão cross-cliente de firewalls, switches, impressoras, nobreaks e hypervisors."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Total" value={counts.total} icon="lan" />
        <StatCard label="Online" value={counts.online} icon="wifi" tone="success" />
        <StatCard label="Atenção" value={counts.warning} icon="warning" tone="warning" />
        <StatCard label="Crítico / Offline" value={counts.critical} icon="wifi_off" tone={counts.critical > 0 ? "warning" : "success"} />
      </div>

      <Card>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <Input placeholder="Buscar por nome ou IP..." value={search} onChange={(e) => setSearch(e.target.value)} />
          <Select
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            options={[
              { value: "", label: "Todos os clientes" },
              ...ensureArray<{ id: string; name: string }>(clients.data).map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
          <Select
            value={category}
            onChange={(e) => setCategory(e.target.value as "" | NetworkDeviceCategory)}
            options={[
              { value: "", label: "Todas as categorias" },
              { value: "Firewall", label: "Firewall" },
              { value: "Switch", label: "Switch" },
              { value: "Printer", label: "Impressora" },
              { value: "Ups", label: "Nobreak / UPS" },
              { value: "Hypervisor", label: "Hypervisor" },
            ]}
          />
          <Select
            value={status}
            onChange={(e) => setStatus(e.target.value as "" | NetworkDeviceStatus)}
            options={[
              { value: "", label: "Todos os status" },
              { value: "Online", label: "Online" },
              { value: "Warning", label: "Warning" },
              { value: "Critical", label: "Critical" },
              { value: "Offline", label: "Offline" },
            ]}
          />
        </div>
      </Card>

      <Card>
        <CardHeader title="Equipamentos Monitorados" />
        {devicesQuery.isLoading ? (
          <Loading />
        ) : devicesQuery.isError ? (
          <ErrorDisplay message="Erro ao carregar NOC de rede." onRetry={() => devicesQuery.refetch()} />
        ) : devices.length === 0 ? (
          <EmptyState icon="lan" title="Nenhum equipamento encontrado" />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {devices.map((d) => {
              const summary = parseDeviceSummary(d);
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setSelectedDevice(d)}
                  className="text-left rounded-xl border border-border bg-surface-light/30 p-4 space-y-2 hover:border-primary/40"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-foreground">{d.name}</div>
                      <div className="truncate text-xs text-muted">
                        {d.clientName || "—"} · {d.siteName || "—"}
                      </div>
                    </div>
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
        )}
      </Card>

      <NetworkDeviceDrawer device={selectedDevice} onClose={() => setSelectedDevice(null)} />
    </div>
  );
}
