import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { listExplorers } from "@/api/reportExplorers";
import {
  archiveDisplay,
  listDisplays,
  OFFLINE_REVOKE_PRESETS,
  renewDisplay,
  revokeDisplay,
  updateDisplay,
  type DisplayDeviceDto,
  type DisplayExpirationMode,
  type DisplayPlaylistItem,
} from "@/api/wallboards";
import { useClients } from "@/hooks/useClients";
import { useSites } from "@/hooks/useSites";
import { Badge, Button, Card, EmptyState, Icon, Loading } from "@/components/ui";
import { QrScannerModal } from "./QrScannerModal";
import { formatExpirationPolicy, resolveDisplayPresence } from "./displayStatus";
import { RepairDisplayModal } from "./RepairDisplayModal";

type StatusFilter = "all" | "online" | "indeterminate" | "offline" | "expiring" | "inactive";

export default function DisplayManagementPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [clientFilter, setClientFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [showInactive, setShowInactive] = useState(true);
  const [showReportsAlso, setShowReportsAlso] = useState(false);

  const [editing, setEditing] = useState<DisplayDeviceDto | null>(null);
  const [editName, setEditName] = useState("");
  const [editLocation, setEditLocation] = useState("");
  const [editExplorerId, setEditExplorerId] = useState("");
  const [editClientId, setEditClientId] = useState("");
  const [editSiteId, setEditSiteId] = useState("");
  const [editTheme, setEditTheme] = useState<"dark_noc" | "light">("dark_noc");
  const [editMask, setEditMask] = useState(true);
  const [editRefresh, setEditRefresh] = useState(60);
  const [editExpMode, setEditExpMode] = useState<DisplayExpirationMode>("fixed_days");
  const [editOfflineMinutes, setEditOfflineMinutes] = useState(1440);
  const [editPlaylist, setEditPlaylist] = useState<DisplayPlaylistItem[]>([]);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [repairing, setRepairing] = useState<DisplayDeviceDto | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    kind: "revoke" | "archive";
    device: DisplayDeviceDto;
  } | null>(null);

  const { data: clients = [] } = useClients(false);
  const { data: editSites = [] } = useSites(editClientId || undefined, false);

  const { data: displays = [], isLoading } = useQuery({
    queryKey: ["displays", "list"],
    queryFn: () => listDisplays(),
    refetchInterval: 30_000,
  });

  const { data: explorers = [] } = useQuery({
    queryKey: ["report-explorer", "saved"],
    queryFn: () => listExplorers(),
  });

  const selectableExplorers = useMemo(() => {
    if (showReportsAlso) return explorers;
    const pinnedIds = new Set<string>();
    if (editExplorerId) pinnedIds.add(editExplorerId);
    for (const s of editPlaylist) {
      if (s.explorerId) pinnedIds.add(s.explorerId);
    }
    return explorers.filter(
      (ex) => (ex.kind ?? "report") === "dashboard" || pinnedIds.has(ex.id),
    );
  }, [explorers, showReportsAlso, editExplorerId, editPlaylist]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (confirmAction) setConfirmAction(null);
        else if (editing) setEditing(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editing, confirmAction]);

  const enriched = useMemo(() => {
    const now = Date.now();
    return displays.map((d) => ({
      device: d,
      presence: resolveDisplayPresence(d, now),
      policy: formatExpirationPolicy(d, now),
    }));
  }, [displays]);

  const kpis = useMemo(() => {
    let online = 0;
    let indeterminate = 0;
    let offline = 0;
    let expiring = 0;
    let inactive = 0;
    for (const item of enriched) {
      if (item.presence.isInactive) {
        inactive++;
      } else {
        if (item.presence.state === "online") online++;
        else if (item.presence.state === "indeterminate") indeterminate++;
        else if (item.presence.state === "offline") offline++;
        if (item.policy.isExpiringSoon) expiring++;
      }
    }
    return { total: enriched.length, online, indeterminate, offline, expiring, inactive };
  }, [enriched]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return enriched.filter(({ device, presence, policy }) => {
      if (!showInactive && statusFilter !== "inactive" && presence.isInactive) return false;
      if (clientFilter === "__global__" && device.clientId) return false;
      if (clientFilter && clientFilter !== "__global__" && device.clientId !== clientFilter) return false;

      if (statusFilter === "online" && presence.state !== "online") return false;
      if (statusFilter === "indeterminate" && presence.state !== "indeterminate") return false;
      if (statusFilter === "offline" && presence.state !== "offline") return false;
      if (statusFilter === "expiring" && (!policy.isExpiringSoon || presence.isInactive)) return false;
      if (statusFilter === "inactive" && !presence.isInactive) return false;

      if (needle) {
        const hay = [
          device.name,
          device.locationLabel,
          device.lastIp,
          device.clientName,
          device.siteName,
          device.primaryExplorerName,
          device.authorizedByName,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(needle)) return false;
      }

      return true;
    });
  }, [enriched, search, clientFilter, statusFilter, showInactive]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["displays"] });

  const openEditModal = (d: DisplayDeviceDto) => {
    setEditing(d);
    setEditName(d.name);
    setEditLocation(d.locationLabel ?? "");
    setEditExplorerId(d.primaryExplorerId ?? "");
    setEditClientId(d.clientId ?? "");
    setEditSiteId(d.siteId ?? "");
    setEditTheme(d.theme === "light" ? "light" : "dark_noc");
    setEditMask(d.maskSensitiveFields);
    setEditRefresh(d.refreshIntervalSeconds);
    setEditExpMode(d.expirationMode === "offline_timeout" ? "offline_timeout" : "fixed_days");
    setEditOfflineMinutes(d.offlineRevokeMinutes ?? 1440);
    setEditPlaylist(d.playlist ?? []);
  };

  const handleRenew = async (id: string, days: number) => {
    try {
      await renewDisplay(id, days);
      toast.success(`Validade renovada por ${days} dias.`);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao renovar TV.");
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmAction) return;
    const { kind, device } = confirmAction;
    try {
      if (kind === "revoke") {
        await revokeDisplay(device.id);
        toast.success(`TV "${device.name}" revogada.`);
      } else {
        await archiveDisplay(device.id);
        toast.success(`TV "${device.name}" arquivada.`);
      }
      setConfirmAction(null);
      await refresh();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : kind === "revoke"
            ? "Erro ao revogar TV."
            : "Erro ao arquivar TV.",
      );
    }
  };

  const handleSaveEdit = async () => {
    if (!editing) return;
    try {
      const cleanedPlaylist = editPlaylist
        .filter((item) => item.explorerId)
        .map((item) => ({
          explorerId: item.explorerId,
          durationSeconds: Math.min(600, Math.max(15, Number(item.durationSeconds) || 60)),
          titleOverride: item.titleOverride?.trim() || null,
        }));

      await updateDisplay(editing.id, {
        name: editName.trim() || editing.name,
        locationLabel: editLocation.trim(),
        primaryExplorerId: editExplorerId || null,
        clientId: editClientId || null,
        siteId: editClientId && editSiteId ? editSiteId : null,
        theme: editTheme,
        maskSensitiveFields: editMask,
        refreshIntervalSeconds: editRefresh,
        expirationMode: editExpMode,
        offlineRevokeMinutes: editExpMode === "offline_timeout" ? editOfflineMinutes : null,
        playlist: cleanedPlaylist,
      });
      toast.success("Configuração da TV atualizada.");
      setEditing(null);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar TV.");
    }
  };

  const addPlaylistSlide = () => {
    if (editPlaylist.length >= 10) return;
    const defaultExplorer = editExplorerId || selectableExplorers[0]?.id || "";
    setEditPlaylist((prev) => [
      ...prev,
      { explorerId: defaultExplorer, durationSeconds: 60, titleOverride: null },
    ]);
  };

  const updatePlaylistSlide = (idx: number, patch: Partial<DisplayPlaylistItem>) => {
    setEditPlaylist((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const movePlaylistSlide = (idx: number, dir: -1 | 1) => {
    setEditPlaylist((prev) => {
      const nextIdx = idx + dir;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const removePlaylistSlide = (idx: number) => {
    setEditPlaylist((prev) => prev.filter((_, i) => i !== idx));
  };

  if (isLoading) return <Loading />;

  const kpiCards: Array<{ key: StatusFilter; label: string; value: number; tone: string }> = [
    { key: "all", label: "Total", value: kpis.total, tone: "text-foreground" },
    { key: "online", label: "Online", value: kpis.online, tone: "text-success" },
    { key: "indeterminate", label: "Indeterminado", value: kpis.indeterminate, tone: "text-warning" },
    { key: "offline", label: "Offline", value: kpis.offline, tone: "text-muted" },
    { key: "expiring", label: "Expirando (≤5d)", value: kpis.expiring, tone: "text-warning" },
    { key: "inactive", label: "Revogadas / Expiradas", value: kpis.inactive, tone: "text-error" },
  ];

  return (
    <div className="space-y-5 p-4 sm:p-6">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Telas & Wallboards (TVs)</h1>
          <p className="text-sm text-muted">
            Gerencie dispositivos autorizados, acompanhe IP/escopo e re-vincule TVs revogadas ou offline.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => window.open("/display", "_blank", "noopener")}>
            <Icon name="open_in_new" className="h-4 w-4" />
            Abrir URL da TV
          </Button>
          <Button variant="secondary" onClick={() => setScannerOpen(true)}>
            <Icon name="qr_code_scanner" className="h-4 w-4 text-primary" />
            Ler QR Code
          </Button>
          <Button onClick={() => navigate("/reports/displays/pair")}>
            <Icon name="add" className="h-4 w-4" />
            Parear TV
          </Button>
        </div>
      </div>

      {/* Faixa de KPIs clicáveis */}
      {displays.length > 0 && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {kpiCards.map((k) => {
            const active = statusFilter === k.key;
            return (
              <button
                key={k.key}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(k.key)}
                className={`rounded-xl border p-3 text-left transition-colors ${
                  active
                    ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                    : "border-border bg-surface hover:border-primary/40"
                }`}
              >
                <p className="truncate text-[11px] font-medium text-muted">{k.label}</p>
                <p className={`mt-1 text-2xl font-bold tabular-nums ${k.tone}`}>{k.value}</p>
              </button>
            );
          })}
        </div>
      )}

      {/* Barra de filtros */}
      {displays.length > 0 && (
        <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-surface p-3 sm:flex-row sm:flex-wrap sm:items-center">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, local, IP, cliente ou painel..."
            aria-label="Buscar TVs"
            className="min-w-0 flex-1 rounded-lg border border-border bg-surface-light px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none sm:min-w-[220px]"
          />
          <select
            value={clientFilter}
            onChange={(e) => setClientFilter(e.target.value)}
            aria-label="Filtrar por cliente"
            className="rounded-lg border border-border bg-surface-light px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
          >
            <option value="">Todos os clientes</option>
            <option value="__global__">Escopo Global</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="h-4 w-4 rounded border-border text-primary"
            />
            Exibir inativas
          </label>
        </div>
      )}

      {/* Lista de TVs */}
      {displays.length === 0 ? (
        <Card className="p-8">
          <EmptyState
            title="Nenhuma TV autorizada"
            description="Abra /display na TV ou Smart TV para gerar o QR Code e autorize aqui."
          />
        </Card>
      ) : filtered.length === 0 ? (
        <Card className="p-8">
          <EmptyState
            title="Nenhuma TV encontrada com os filtros atuais"
            description="Ajuste a busca ou limpe os filtros de status e cliente."
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map(({ device: d, presence, policy }) => {
            const scopeLabel = d.clientName
              ? `${d.clientName}${d.siteName ? ` • ${d.siteName}` : ""}`
              : d.clientId
                ? "Cliente vinculado"
                : "Escopo Global";
            const ipChangedRecently =
              d.lastIpChangedAt &&
              Date.now() - new Date(d.lastIpChangedAt).getTime() < 24 * 60 * 60 * 1000;
            const canRepair =
              presence.isInactive || presence.state === "offline" || presence.state === "indeterminate";

            return (
              <Card
                key={d.id}
                className={`flex flex-col gap-3 p-4 ${
                  presence.isInactive
                    ? "border-error/30 bg-surface/80"
                    : policy.isExpiringSoon
                      ? "border-warning/40"
                      : ""
                }`}
              >
                {/* Cabeçalho: identidade + presença */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-foreground">{d.name}</h3>
                    {d.locationLabel && <p className="truncate text-xs text-muted">{d.locationLabel}</p>}
                  </div>
                  <span title={presence.tooltip} className="shrink-0">
                    <Badge color={presence.color}>{presence.label}</Badge>
                  </span>
                </div>

                {/* Chip Cliente / Site */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-light px-2 py-0.5 text-[11px] font-medium text-foreground">
                    <Icon name="apartment" className="h-3 w-3 text-muted" />
                    <span className="truncate max-w-[240px]">{scopeLabel}</span>
                  </span>
                  {ipChangedRecently && (
                    <span
                      title="O endereço IP desta TV mudou nas últimas 24 horas."
                      className="inline-flex items-center gap-1 rounded-md bg-warning/15 px-2 py-0.5 text-[10px] font-semibold text-warning"
                    >
                      IP alterado
                    </span>
                  )}
                </div>

                {/* Telemetria & Governança (grid 2x2) */}
                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs text-muted">
                  <div className="col-span-2 truncate">
                    <strong className="text-foreground">Painel:</strong>{" "}
                    {d.playlist.length > 1
                      ? `Playlist (${d.playlist.length} slides)`
                      : d.primaryExplorerName ||
                        (d.playlist.length === 1 ? "1 slide na playlist" : "Não vinculado")}
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase tracking-wide text-muted/80">
                      Último contato
                    </span>
                    <span className="text-foreground">{presence.lastSeenLabel}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase tracking-wide text-muted/80">
                      Último IP
                    </span>
                    <span className="font-mono text-foreground">{d.lastIp || "—"}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase tracking-wide text-muted/80">
                      Política / Validade
                    </span>
                    <span className={policy.isExpiringSoon ? "font-semibold text-warning" : "text-foreground"}>
                      {policy.text}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase tracking-wide text-muted/80">
                      Refresh / PII
                    </span>
                    <span className="text-foreground">
                      {d.refreshIntervalSeconds}s • {d.maskSensitiveFields ? "Oculto" : "Visível"}
                    </span>
                  </div>
                </div>

                {/* Auditoria discreta */}
                <p className="truncate text-[10px] text-muted/80">
                  {d.authorizedByName ? `Por: ${d.authorizedByName} • ` : ""}
                  Token: <span className="font-mono">{d.tokenPrefix}…</span>
                </p>

                {/* Rodapé de ações */}
                <div className="mt-auto flex flex-wrap gap-1.5 border-t border-border pt-3">
                  {presence.isInactive ? (
                    <>
                      <Button size="sm" onClick={() => setRepairing(d)}>
                        <Icon name="qr_code_2" className="h-3.5 w-3.5" />
                        Vincular novamente
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="ml-auto text-muted hover:bg-error/10 hover:text-error"
                        onClick={() => setConfirmAction({ kind: "archive", device: d })}
                      >
                        Arquivar
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button size="sm" variant="secondary" onClick={() => openEditModal(d)}>
                        <Icon name="edit" className="h-3.5 w-3.5" />
                        Configurar
                      </Button>
                      {canRepair && (
                        <Button size="sm" variant="secondary" onClick={() => setRepairing(d)}>
                          <Icon name="qr_code_2" className="h-3.5 w-3.5 text-primary" />
                          Vincular
                        </Button>
                      )}
                      {d.expirationMode !== "offline_timeout" && (
                        <Button size="sm" variant="ghost" onClick={() => void handleRenew(d.id, 30)}>
                          +30d
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="ml-auto text-error hover:bg-error/10"
                        onClick={() => setConfirmAction({ kind: "revoke", device: d })}
                      >
                        Revogar
                      </Button>
                    </>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Modal de configuração completa e playlist multi-slide */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-display-title"
        >
          <div className="flex h-full w-full flex-col justify-between overflow-y-auto bg-surface p-5 shadow-2xl sm:h-auto sm:max-h-[90vh] sm:max-w-lg sm:rounded-2xl sm:border sm:border-border">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <h2 id="edit-display-title" className="text-base font-bold text-foreground">
                  Configurar {editing.name}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  aria-label="Fechar"
                  className="rounded-lg p-1 text-muted hover:bg-surface-light hover:text-foreground"
                >
                  <Icon name="close" className="h-5 w-5" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="edit-tv-name" className="text-xs font-semibold text-foreground">
                    Nome da TV
                  </label>
                  <input
                    id="edit-tv-name"
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="edit-tv-location" className="text-xs font-semibold text-foreground">
                    Local (opcional)
                  </label>
                  <input
                    id="edit-tv-location"
                    type="text"
                    value={editLocation}
                    onChange={(e) => setEditLocation(e.target.value)}
                    className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="edit-tv-explorer" className="text-xs font-semibold text-foreground">
                  Painel principal (fallback)
                </label>
                <select
                  id="edit-tv-explorer"
                  value={editExplorerId}
                  onChange={(e) => setEditExplorerId(e.target.value)}
                  className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground"
                >
                  <option value="">Sem painel</option>
                  {selectableExplorers.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.name}
                      {ex.kind === "dashboard" ? "" : " (Relatório)"}
                    </option>
                  ))}
                </select>
                <label className="inline-flex cursor-pointer items-center gap-1.5 pt-1 text-[11px] text-muted">
                  <input
                    type="checkbox"
                    checked={showReportsAlso}
                    onChange={(e) => setShowReportsAlso(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-border text-primary"
                  />
                  Mostrar também relatórios
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="edit-tv-client" className="text-xs font-semibold text-foreground">
                    Cliente (escopo)
                  </label>
                  <select
                    id="edit-tv-client"
                    value={editClientId}
                    onChange={(e) => {
                      setEditClientId(e.target.value);
                      setEditSiteId("");
                    }}
                    className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground"
                  >
                    <option value="">Escopo Global</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="edit-tv-site" className="text-xs font-semibold text-foreground">
                    Site (opcional)
                  </label>
                  <select
                    id="edit-tv-site"
                    value={editSiteId}
                    disabled={!editClientId}
                    onChange={(e) => setEditSiteId(e.target.value)}
                    className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground disabled:opacity-60"
                  >
                    <option value="">Todos os sites</option>
                    {editSites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="edit-tv-theme" className="text-xs font-semibold text-foreground">
                    Tema da TV
                  </label>
                  <select
                    id="edit-tv-theme"
                    value={editTheme}
                    onChange={(e) => setEditTheme(e.target.value as "dark_noc" | "light")}
                    className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground"
                  >
                    <option value="dark_noc">Dark NOC</option>
                    <option value="light">Claro</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="edit-tv-refresh" className="text-xs font-semibold text-foreground">
                    Refresh (segundos)
                  </label>
                  <input
                    id="edit-tv-refresh"
                    type="number"
                    min={30}
                    max={3600}
                    value={editRefresh}
                    onChange={(e) => setEditRefresh(Number(e.target.value))}
                    className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground"
                  />
                </div>
              </div>

              {/* Política de expiração */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-foreground">Política de autorização</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    aria-pressed={editExpMode === "fixed_days"}
                    onClick={() => setEditExpMode("fixed_days")}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-semibold ${
                      editExpMode === "fixed_days"
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-surface-light text-muted"
                    }`}
                  >
                    Dias corridos
                  </button>
                  <button
                    type="button"
                    aria-pressed={editExpMode === "offline_timeout"}
                    onClick={() => setEditExpMode("offline_timeout")}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-semibold ${
                      editExpMode === "offline_timeout"
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-surface-light text-muted"
                    }`}
                  >
                    Revogar se offline
                  </button>
                </div>
                {editExpMode === "offline_timeout" && (
                  <div className="flex flex-wrap gap-1.5">
                    {OFFLINE_REVOKE_PRESETS.map((p) => (
                      <button
                        key={p.minutes}
                        type="button"
                        aria-pressed={editOfflineMinutes === p.minutes}
                        onClick={() => setEditOfflineMinutes(p.minutes)}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                          editOfflineMinutes === p.minutes
                            ? "border-primary bg-primary text-white"
                            : "border-border bg-surface-light text-foreground"
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Playlist multi-slide */}
              <div className="space-y-2 rounded-xl border border-border bg-surface-light/50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-foreground">
                      Playlist multi-slide ({editPlaylist.length}/10)
                    </p>
                    <p className="text-[11px] text-muted">
                      Quando configurada, a TV alterna automaticamente entre os painéis na ordem abaixo.
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={editPlaylist.length >= 10 || selectableExplorers.length === 0}
                    onClick={addPlaylistSlide}
                  >
                    <Icon name="add" className="h-3.5 w-3.5" />
                    Slide
                  </Button>
                </div>

                {editPlaylist.length === 0 ? (
                  <p className="text-[11px] italic text-muted">
                    Nenhum slide na playlist — a TV exibirá apenas o painel principal.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {editPlaylist.map((slide, idx) => (
                      <div
                        key={`${idx}-${slide.explorerId}`}
                        className="space-y-1.5 rounded-lg border border-border bg-surface p-2.5"
                      >
                        <div className="flex items-center gap-2">
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-bold text-primary">
                            {idx + 1}
                          </span>
                          <select
                            value={slide.explorerId}
                            onChange={(e) => updatePlaylistSlide(idx, { explorerId: e.target.value })}
                            className="min-w-0 flex-1 rounded-md border border-border bg-surface-light px-2 py-1 text-xs text-foreground"
                          >
                            <option value="">Selecione um painel...</option>
                            {selectableExplorers.map((ex) => (
                              <option key={ex.id} value={ex.id}>
                                {ex.name}
                                {ex.kind === "dashboard" ? "" : " (Relatório)"}
                              </option>
                            ))}
                          </select>
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => movePlaylistSlide(idx, -1)}
                              title="Subir"
                              className="rounded p-1 text-muted hover:bg-surface-light hover:text-foreground disabled:opacity-30"
                            >
                              <Icon name="arrow_upward" className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === editPlaylist.length - 1}
                              onClick={() => movePlaylistSlide(idx, 1)}
                              title="Descer"
                              className="rounded p-1 text-muted hover:bg-surface-light hover:text-foreground disabled:opacity-30"
                            >
                              <Icon name="arrow_downward" className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removePlaylistSlide(idx)}
                              title="Remover slide"
                              className="rounded p-1 text-muted hover:bg-error/10 hover:text-error"
                            >
                              <Icon name="delete" className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={slide.titleOverride ?? ""}
                            onChange={(e) => updatePlaylistSlide(idx, { titleOverride: e.target.value })}
                            placeholder="Título na TV (opcional)"
                            className="col-span-2 rounded-md border border-border bg-surface-light px-2 py-1 text-xs text-foreground"
                          />
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min={15}
                              max={600}
                              value={slide.durationSeconds}
                              onChange={(e) =>
                                updatePlaylistSlide(idx, { durationSeconds: Number(e.target.value) })
                              }
                              className="w-full rounded-md border border-border bg-surface-light px-2 py-1 text-xs text-foreground tabular-nums"
                            />
                            <span className="text-[11px] text-muted">seg</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={editMask}
                  onChange={(e) => setEditMask(e.target.checked)}
                  className="h-4 w-4 rounded border-border text-primary"
                />
                Ocultar dados sensíveis na TV
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-border pt-3">
              <Button variant="ghost" onClick={() => setEditing(null)}>
                Cancelar
              </Button>
              <Button onClick={() => void handleSaveEdit()}>Salvar</Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal acessível de confirmação (Revogar / Arquivar) */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-display-title"
        >
          <div className="w-full max-w-sm space-y-4 rounded-2xl border border-border bg-surface p-5 shadow-2xl">
            <h2 id="confirm-display-title" className="text-base font-bold text-foreground">
              {confirmAction.kind === "revoke"
                ? `Revogar "${confirmAction.device.name}"?`
                : `Arquivar "${confirmAction.device.name}"?`}
            </h2>
            <p className="text-xs text-muted">
              {confirmAction.kind === "revoke"
                ? "A TV voltará imediatamente para a tela de QR Code. O registro continuará listado para você vincular novamente quando quiser."
                : "A TV será removida da lista operacional, preservando o histórico de auditoria no banco de dados."}
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setConfirmAction(null)}>
                Cancelar
              </Button>
              <Button
                variant="danger"
                onClick={() => void handleConfirmAction()}
              >
                {confirmAction.kind === "revoke" ? "Revogar acesso" : "Arquivar"}
              </Button>
            </div>
          </div>
        </div>
      )}

      <RepairDisplayModal
        device={repairing}
        onClose={() => setRepairing(null)}
        onRepaired={refresh}
      />

      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={(scannedCode) => {
          setScannerOpen(false);
          navigate(`/reports/displays/pair?code=${encodeURIComponent(scannedCode)}`);
        }}
      />
    </div>
  );
}
