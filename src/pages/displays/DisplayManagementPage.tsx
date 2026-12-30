import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { listExplorers } from "@/api/reportExplorers";
import {
  listDisplays,
  renewDisplay,
  revokeDisplay,
  updateDisplay,
  type DisplayDeviceDto,
  type DisplayPlaylistItem,
} from "@/api/wallboards";
import { useClients } from "@/hooks/useClients";
import { Badge, Button, Card, EmptyState, Icon, Loading } from "@/components/ui";
import { QrCodeIcon, QrScannerModal } from "./QrScannerModal";

function isOnline(lastSeenAt?: string | null): boolean {
  if (!lastSeenAt) return false;
  return Date.now() - new Date(lastSeenAt).getTime() < 3 * 60 * 1000;
}

function daysRemaining(expiresAt: string): number {
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000)));
}

export default function DisplayManagementPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<DisplayDeviceDto | null>(null);
  const [editExplorerId, setEditExplorerId] = useState("");
  const [editClientId, setEditClientId] = useState("");
  const [editTheme, setEditTheme] = useState<"dark_noc" | "light">("dark_noc");
  const [editMask, setEditMask] = useState(true);
  const [editRefresh, setEditRefresh] = useState(60);
  const [editPlaylist, setEditPlaylist] = useState<DisplayPlaylistItem[]>([]);
  const [scannerOpen, setScannerOpen] = useState(false);

  const { data: clients = [] } = useClients(false);

  const { data: displays = [], isLoading } = useQuery({
    queryKey: ["displays", "list"],
    queryFn: () => listDisplays(),
    refetchInterval: 30_000,
  });

  const { data: explorers = [] } = useQuery({
    queryKey: ["report-explorer", "saved"],
    queryFn: () => listExplorers(),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["displays"] });

  const handleRenew = async (id: string, days: number) => {
    try {
      await renewDisplay(id, days);
      toast.success(`Validade renovada por ${days} dias.`);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao renovar TV.");
    }
  };

  const handleRevoke = async (d: DisplayDeviceDto) => {
    if (!window.confirm(`Revogar o acesso da TV "${d.name}"? Ela voltará imediatamente para a tela de QR Code.`)) return;
    try {
      await revokeDisplay(d.id);
      toast.success("TV revogada.");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao revogar TV.");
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
        primaryExplorerId: editExplorerId || null,
        clientId: editClientId || null,
        theme: editTheme,
        maskSensitiveFields: editMask,
        refreshIntervalSeconds: editRefresh,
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
    const defaultExplorer = editExplorerId || explorers[0]?.id || "";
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

  return (
    <div className="space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Telas & Wallboards (TVs)</h1>
          <p className="text-sm text-muted">
            Gerencie dispositivos autorizados, troque painéis remotamente e controle prazos (máx. 30 dias).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => window.open("/display", "_blank", "noopener")}>
            <Icon name="open_in_new" className="h-4 w-4" />
            Abrir URL da TV
          </Button>
          <Button variant="secondary" onClick={() => setScannerOpen(true)}>
            <QrCodeIcon className="h-4 w-4 text-primary" />
            Ler QR Code
          </Button>
          <Button onClick={() => navigate("/reports/displays/pair")}>
            <Icon name="add" className="h-4 w-4" />
            + Parear TV
          </Button>
        </div>
      </div>

      {displays.length === 0 ? (
        <Card className="p-8">
          <EmptyState
            title="Nenhuma TV autorizada"
            description="Abra /display na TV ou Smart TV para gerar o QR Code e autorize aqui."
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {displays.map((d) => {
            const online = d.status === "active" && isOnline(d.lastSeenAt);
            const remDays = daysRemaining(d.expiresAt);
            return (
              <Card key={d.id} className="flex flex-col gap-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-foreground">{d.name}</h3>
                    {d.locationLabel && <p className="truncate text-xs text-muted">{d.locationLabel}</p>}
                  </div>
                  <Badge color={d.status !== "active" ? "danger" : online ? "success" : "slate"}>
                    {d.status !== "active" ? d.status : online ? "Online" : "Offline"}
                  </Badge>
                </div>

                <div className="space-y-1 text-xs text-muted">
                  <p>
                    <strong className="text-foreground">Painel:</strong>{" "}
                    {d.playlist.length > 1
                      ? `Playlist (${d.playlist.length} slides)`
                      : d.primaryExplorerName || (d.playlist.length === 1 ? "1 slide na playlist" : "Não vinculado")}
                  </p>
                  <p>
                    <strong className="text-foreground">Validade:</strong>{" "}
                    <span className={remDays <= 5 ? "font-semibold text-warning" : ""}>
                      {remDays} dia(s) restante(s)
                    </span>
                  </p>
                  <p>
                    <strong className="text-foreground">Refresh:</strong> {d.refreshIntervalSeconds}s •{" "}
                    {d.maskSensitiveFields ? "PII oculto" : "PII visível"}
                  </p>
                </div>

                {d.status === "active" && (
                  <div className="mt-auto flex flex-wrap gap-1.5 border-t border-border pt-3">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setEditing(d);
                        setEditExplorerId(d.primaryExplorerId ?? "");
                        setEditClientId(d.clientId ?? "");
                        setEditTheme(d.theme === "light" ? "light" : "dark_noc");
                        setEditMask(d.maskSensitiveFields);
                        setEditRefresh(d.refreshIntervalSeconds);
                        setEditPlaylist(d.playlist ?? []);
                      }}
                    >
                      <Icon name="edit" className="h-3.5 w-3.5" />
                      Trocar painel
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void handleRenew(d.id, 30)}>
                      +30d
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto text-error hover:bg-error/10"
                      onClick={() => void handleRevoke(d)}
                    >
                      Revogar
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Modal de configuração remota e playlist multi-slide */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl border border-border bg-surface p-5 shadow-2xl">
            <h2 className="text-base font-bold text-foreground">Configurar {editing.name}</h2>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Painel principal (fallback)</label>
              <select
                value={editExplorerId}
                onChange={(e) => setEditExplorerId(e.target.value)}
                className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground"
              >
                <option value="">Sem painel</option>
                {explorers.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Cliente (escopo opcional)</label>
              <select
                value={editClientId}
                onChange={(e) => setEditClientId(e.target.value)}
                className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground"
              >
                <option value="">Todos os clientes (escopo do autorizador)</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">Tema da TV</label>
                <select
                  value={editTheme}
                  onChange={(e) => setEditTheme(e.target.value as "dark_noc" | "light")}
                  className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground"
                >
                  <option value="dark_noc">Dark NOC</option>
                  <option value="light">Claro</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">Refresh (segundos)</label>
                <input
                  type="number"
                  min={30}
                  max={3600}
                  value={editRefresh}
                  onChange={(e) => setEditRefresh(Number(e.target.value))}
                  className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground"
                />
              </div>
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
                  disabled={editPlaylist.length >= 10 || explorers.length === 0}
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
                          {explorers.map((ex) => (
                            <option key={ex.id} value={ex.id}>
                              {ex.name}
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
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setEditing(null)}>
                Cancelar
              </Button>
              <Button onClick={() => void handleSaveEdit()}>Salvar</Button>
            </div>
          </div>
        </div>
      )}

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
