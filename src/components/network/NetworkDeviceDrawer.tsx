import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Badge,
  BatteryGauge,
  Button,
  Icon,
  Loading,
  MetricBar,
  StatCard,
} from "@/components/ui";
import { useAuthorization } from "@/auth/authorization";
import {
  useNetworkDeviceEvents,
  useNetworkDeviceInterfaces,
  useNetworkDeviceMetrics,
  useToggleInterfaceMonitor,
} from "@/hooks/useNetwork";
import {
  parseDeviceSummary,
  type NetworkDevice,
  type NetworkDeviceEvent,
  type NetworkDeviceInterface,
  type NetworkMetricPoint,
} from "@/api/network";
import { ensureArray } from "@/utils/ensureArray";
import { formatDate } from "@/utils/format";

interface NetworkDeviceDrawerProps {
  device: NetworkDevice | null;
  onClose: () => void;
}

function formatUptime(seconds?: number | null): string {
  if (!seconds || seconds <= 0) return "—";
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3_600);
  return d > 0 ? `${d}d ${h}h` : `${h}h`;
}

export function NetworkDeviceDrawer({ device, onClose }: NetworkDeviceDrawerProps) {
  const [range, setRange] = useState<"24h" | "7d" | "30d">("24h");
  const { hasAnyPermission } = useAuthorization();
  const canEdit = hasAnyPermission(["NetworkDevices.Edit", "networkdevices.*", "admin.*"]);
  const interfacesQuery = useNetworkDeviceInterfaces(device?.id);
  const metricsQuery = useNetworkDeviceMetrics(device?.id, undefined, range);
  const eventsQuery = useNetworkDeviceEvents(device?.id);
  const toggleInterface = useToggleInterfaceMonitor();

  const summary = useMemo(() => (device ? parseDeviceSummary(device) : {}), [device]);
  const interfaces = useMemo(() => ensureArray<NetworkDeviceInterface>(interfacesQuery.data), [interfacesQuery.data]);
  const events = useMemo(() => ensureArray<NetworkDeviceEvent>(eventsQuery.data), [eventsQuery.data]);

  const { chartData, seriesKeys } = useMemo(() => {
    const raw = ensureArray<NetworkMetricPoint>(metricsQuery.data);
    const byTime = new Map<string, Record<string, string | number>>();
    const keys = new Set<string>();
    for (const p of raw) {
      if (!p || !p.metricKey || !Number.isFinite(p.value)) continue;
      const dt = new Date(p.collectedAt);
      const label = Number.isNaN(dt.getTime())
        ? "—"
        : dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
      const existing = byTime.get(label) ?? { time: label };
      existing[p.metricKey] = Math.round(p.value * 100) / 100;
      byTime.set(label, existing);
      keys.add(p.metricKey);
    }
    return { chartData: Array.from(byTime.values()), seriesKeys: Array.from(keys).slice(0, 6) };
  }, [metricsQuery.data]);

  if (!device) return null;

  const statusColor =
    device.status === "Online"
      ? "success"
      : device.status === "Warning"
        ? "warning"
        : device.status === "Critical" || device.status === "Offline"
          ? "danger"
          : "slate";

  const handleToggle = async (ifIndex: number, current: boolean) => {
    try {
      await toggleInterface.mutateAsync({
        deviceId: device.id,
        interfaceId: String(ifIndex),
        isMonitored: !current,
      });
      toast.success(!current ? "Interface adicionada ao polling." : "Interface removida do polling.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar interface.");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs"
      role="dialog"
      aria-label={`Detalhes de ${device.name}`}
      onClick={onClose}
    >
      <div
        className="h-full w-full max-w-2xl overflow-y-auto border-l border-border bg-surface p-5 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-foreground">{device.name}</h2>
              <Badge color={statusColor}>{device.status}</Badge>
            </div>
            <p className="text-xs text-muted font-mono">
              {device.ipAddress} · {device.vendor || device.profileKey} {device.model || ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link to="/reports/displays">
              <Button size="sm" variant="secondary">
                <Icon name="tv" className="h-4 w-4" />
                Adicionar ao Painel TV
              </Button>
            </Link>
            <Button size="sm" variant="ghost" onClick={onClose} aria-label="Fechar">
              <Icon name="close" className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <StatCard
            label="Latência"
            value={device.lastLatencyMs != null ? `${Math.round(device.lastLatencyMs)} ms` : "—"}
            icon="speed"
          />
          <StatCard
            label="Perda"
            value={device.packetLossPct != null ? `${Math.round(device.packetLossPct)}%` : "0%"}
            icon="wifi"
            tone={(device.packetLossPct ?? 0) > 5 ? "warning" : "success"}
          />
          <StatCard
            label="Uptime"
            value={formatUptime(device.uptimeSeconds)}
            icon="schedule"
          />
        </div>

        {/* Printer CMYK */}
        {device.category === "Printer" && (
          <div className="rounded-xl border border-border bg-surface-light/40 p-4 space-y-2">
            <h3 className="text-sm font-semibold text-foreground">Níveis de Toner (CMYK)</h3>
            <MetricBar label="Ciano (C)" value={summary.tonerCyan ?? null} color="accent" />
            <MetricBar label="Magenta (M)" value={summary.tonerMagenta ?? null} color="danger" />
            <MetricBar label="Amarelo (Y)" value={summary.tonerYellow ?? null} color="warning" />
            <MetricBar label="Preto (K)" value={summary.tonerBlack ?? null} color="primary" />
            {summary.pageCount != null && (
              <p className="text-xs text-muted pt-1">
                Contador de páginas: <strong className="text-foreground">{summary.pageCount}</strong>
              </p>
            )}
          </div>
        )}

        {/* UPS Battery */}
        {device.category === "Ups" && (
          <div className="rounded-xl border border-border bg-surface-light/40 p-4 flex flex-wrap items-center justify-between gap-4">
            <BatteryGauge
              percent={summary.batteryPercent ?? null}
              onAc={summary.upsStatus !== "OnBattery"}
              state={summary.upsStatus ?? null}
              size="md"
            />
            <div className="text-xs text-muted space-y-0.5">
              <div>
                Autonomia: <strong className="text-foreground">{summary.runtimeMinutes ?? "—"} min</strong>
              </div>
              <div>
                Carga de saída:{" "}
                <strong className="text-foreground">{summary.outputLoadPercent ?? "—"}%</strong>
              </div>
            </div>
          </div>
        )}

        {/* Recharts */}
        <div className="rounded-xl border border-border bg-surface-light/20 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground">Telemetria / Tráfego</h3>
            <div className="flex items-center gap-1 rounded-lg border border-border bg-surface p-0.5">
              {(["24h", "7d", "30d"] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRange(r)}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                    range === r ? "bg-primary text-white" : "text-muted hover:text-foreground"
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>
          {metricsQuery.isLoading ? (
            <Loading size="sm" message="Carregando métricas..." />
          ) : chartData.length === 0 ? (
            <p className="text-xs text-muted py-6 text-center">
              Nenhuma amostra registrada para o período.
            </p>
          ) : (
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                  <XAxis dataKey="time" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip />
                  {(seriesKeys.length > 0 ? seriesKeys : ["icmp.latency_ms", "device.cpu_pct", "if.in_bps", "if.out_bps"]).map(
                    (key, idx) => {
                      const palette = ["#3b82f6", "#f59e0b", "#10b981", "#8b5cf6", "#ef4444", "#06b6d4"];
                      return (
                        <Line
                          key={key}
                          type="monotone"
                          dataKey={key}
                          name={key}
                          stroke={palette[idx % palette.length]}
                          dot={false}
                        />
                      );
                    },
                  )}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Interfaces */}
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-foreground">
            Interfaces ({interfaces.length})
          </h3>
          {interfaces.length === 0 ? (
            <p className="text-xs text-muted">Nenhuma interface SNMP descoberta.</p>
          ) : (
            <div className="max-h-56 overflow-y-auto divide-y divide-border rounded-xl border border-border">
              {interfaces.map((iface) => (
                <div
                  key={iface.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-foreground truncate">
                      {iface.name} {iface.alias ? `(${iface.alias})` : ""}
                    </div>
                    <div className="text-muted">
                      Status: {iface.operStatus || "—"} · {iface.speedMbps ?? "—"} Mbps
                    </div>
                  </div>
                  <label className={`flex shrink-0 items-center gap-1.5 ${canEdit ? "cursor-pointer" : "opacity-60"}`}>
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={iface.isMonitored}
                      onChange={() => handleToggle(iface.ifIndex, iface.isMonitored)}
                    />
                    <span className="text-muted">Monitorar</span>
                  </label>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Events */}
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-foreground">Eventos Recentes</h3>
          {events.length === 0 ? (
            <p className="text-xs text-muted">Sem eventos registrados.</p>
          ) : (
            <div className="space-y-1.5">
              {events.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-start justify-between gap-2 rounded-lg border border-border p-2.5 text-xs"
                >
                  <div>
                    <Badge
                      color={
                        ev.severity === "Critical"
                          ? "danger"
                          : ev.severity === "Warning"
                            ? "warning"
                            : "slate"
                      }
                    >
                      {ev.severity}
                    </Badge>{" "}
                    <span className="text-foreground">{ev.message}</span>
                  </div>
                  <span className="shrink-0 text-muted">{formatDate(ev.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
