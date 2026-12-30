import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  clearStoredDisplayToken,
  fetchMyDisplayConfig,
  fetchMyDisplayData,
  getStoredDisplayToken,
  pollDisplayPairing,
  setStoredDisplayToken,
  startDisplayPairing,
  type DisplayPublicConfig,
  type StartDisplayPairingResponse,
} from "@/api/wallboards";
import type { ReportExploreResponse } from "@/api/reportExplorers";
import { Icon } from "@/components/ui";
import { isTechnicalIdColumn } from "@/pages/reports/explorer/columnUtils";
import { fullscreenApi } from "@/utils/fullscreen";

function formatClock(now: Date): string {
  return now.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatRemaining(expiresAtIso: string, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((new Date(expiresAtIso).getTime() - nowMs) / 1000));
  const m = Math.floor(diffSec / 60);
  const s = diffSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export default function DisplayTvPage() {
  const [token, setToken] = useState<string | null>(() => getStoredDisplayToken());
  const [config, setConfig] = useState<DisplayPublicConfig | null>(null);
  const [data, setData] = useState<ReportExploreResponse | null>(null);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  // Estado de pareamento (somente em RAM: deviceSecret nunca vai para localStorage/URL)
  const [pairing, setPairing] = useState<StartDisplayPairingResponse | null>(null);
  const [pairingError, setPairingError] = useState<string | null>(null);
  const failureCountRef = useRef(0);

  // Relógio de 1s
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // WakeLock para evitar descanso de tela em TVs/Kiosks
  useEffect(() => {
    let lock: { release?: () => Promise<void> } | null = null;
    const req = (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release?: () => Promise<void> }> } }).wakeLock;
    if (req) {
      req.request("screen").then((l) => { lock = l; }).catch(() => {});
    }
    return () => {
      lock?.release?.().catch(() => {});
    };
  }, []);

  // Reload silencioso a cada 24h (previne vazamento de memória em Raspberry Pi/Smart TVs 24/7)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      window.location.reload();
    }, 24 * 60 * 60 * 1000);
    return () => window.clearTimeout(timer);
  }, []);

  const resetToPairing = useCallback(() => {
    clearStoredDisplayToken();
    setToken(null);
    setConfig(null);
    setData(null);
    setLastUpdatedAt(null);
    setNetworkError(null);
    setActiveSlideIdx(0);
    failureCountRef.current = 0;
  }, []);

  // Fluxo de pareamento (sem token)
  const beginPairing = useCallback(async () => {
    try {
      setPairingError(null);
      const started = await startDisplayPairing();
      setPairing(started);
    } catch (err) {
      setPairingError(err instanceof Error ? err.message : "Erro ao iniciar pareamento.");
    }
  }, []);

  useEffect(() => {
    if (token) return;
    void beginPairing();
  }, [token, beginPairing]);

  useEffect(() => {
    if (token || !pairing) return;
    let cancelled = false;

    const timer = window.setInterval(async () => {
      try {
        const res = await pollDisplayPairing(pairing.pairingId, pairing.deviceSecret);
        if (cancelled) return;
        if (res.status === "approved" && res.displayToken) {
          setStoredDisplayToken(res.displayToken);
          setToken(res.displayToken);
          if (res.config) setConfig(res.config);
          setPairing(null);
        } else if (res.status === "expired" || res.status === "denied") {
          setPairing(null);
          void beginPairing();
        }
      } catch {
        // retry silencioso no próximo tick
      }
    }, Math.max(2, pairing.pollIntervalSeconds || 3) * 1000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [token, pairing, beginPairing]);

  // Lista de painéis da TV (playlist ou primaryExplorerId)
  const slides = useMemo(() => {
    if (!config) return [];
    if (config.playlist && config.playlist.length > 0) return config.playlist;
    if (config.primaryExplorerId) {
      return [{ explorerId: config.primaryExplorerId, title: config.name, durationSeconds: config.refreshIntervalSeconds || 60 }];
    }
    return [];
  }, [config]);

  const activeSlide = slides.length > 0 ? slides[activeSlideIdx % slides.length] : null;

  const activeSlideExplorerId = activeSlide?.explorerId ?? null;
  const activeSlideDuration = activeSlide?.durationSeconds ?? 60;

  // Rotação automática de Playlist (controlada apenas pelo admin)
  useEffect(() => {
    if (slides.length <= 1 || !activeSlideExplorerId) return;
    const ms = Math.max(15, activeSlideDuration || 60) * 1000;
    const timer = window.setTimeout(() => {
      setActiveSlideIdx((prev) => (prev + 1) % slides.length);
    }, ms);
    return () => window.clearTimeout(timer);
  }, [slides.length, activeSlideExplorerId, activeSlideDuration, activeSlideIdx]);

  // Fetch config + dados com jitter (±10%), backoff exponencial e wipe em 401/403
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    let timerId: number | undefined;
    const abort = new AbortController();

    const loadCycle = async () => {
      try {
        const nextConfig = await fetchMyDisplayConfig(token, abort.signal);
        if (cancelled) return;
        setConfig(nextConfig);

        const targetId =
          (nextConfig.playlist?.length > 0
            ? nextConfig.playlist[activeSlideIdx % nextConfig.playlist.length]?.explorerId
            : nextConfig.primaryExplorerId) ?? null;

        if (targetId) {
          const nextData = await fetchMyDisplayData(token, targetId, abort.signal);
          if (cancelled) return;
          setData(nextData);
          setLastUpdatedAt(new Date());
        } else {
          setData(null);
        }

        failureCountRef.current = 0;
        setNetworkError(null);

        const baseMs = Math.max(30, nextConfig.refreshIntervalSeconds || 60) * 1000;
        const jitter = baseMs * (0.9 + Math.random() * 0.2);
        timerId = window.setTimeout(() => void loadCycle(), jitter);
      } catch (err) {
        if (cancelled) return;
        const status = (err as { status?: number })?.status;
        if (status === 401 || status === 403) {
          // Fail-closed imediato: limpa dados sensíveis da tela e volta ao QR Code
          resetToPairing();
          return;
        }
        failureCountRef.current = Math.min(5, failureCountRef.current + 1);
        setNetworkError("Sem conexão — mantendo última atualização válida");
        const backoffMs = Math.min(300_000, 30_000 * 2 ** (failureCountRef.current - 1));
        timerId = window.setTimeout(() => void loadCycle(), backoffMs);
      }
    };

    void loadCycle();

    return () => {
      cancelled = true;
      abort.abort();
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [token, activeSlideIdx, resetToPairing]);

  const kpis = useMemo(
    () =>
      data
        ? Object.values(data.aggregations ?? {}).filter(
            (a) =>
              a.type?.toLowerCase() !== "table" &&
              (!a.points || a.points.length === 0),
          )
        : [],
    [data],
  );

  const charts = useMemo(
    () =>
      data
        ? Object.values(data.aggregations ?? {}).filter((a) => a.points && a.points.length > 0)
        : [],
    [data],
  );

  const visibleColumns = useMemo(() => {
    if (!data) return [];
    return data.columns.filter((c) => !isTechnicalIdColumn(c, data.rows)).slice(0, 10);
  }, [data]);

  // ── Tela de Pareamento (QR Code) ───────────────────────────────────────────
  if (!token) {
    const pairLink = pairing?.qrUrl || `${window.location.origin}/reports/displays/pair`;
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#030712] p-8 text-white">
        <div className="grid w-full max-w-4xl grid-cols-1 items-center gap-10 rounded-3xl border border-white/10 bg-[#0b1220] p-10 shadow-2xl md:grid-cols-2">
          <div className="flex flex-col items-center gap-4">
            <div className="rounded-2xl bg-white p-5 shadow-xl">
              {pairing ? (
                <QRCodeSVG value={pairLink} size={240} level="M" includeMargin={false} />
              ) : (
                <div className="flex h-[240px] w-[240px] items-center justify-center text-slate-600">
                  <Icon name="progress_activity" className="h-10 w-10 animate-spin" />
                </div>
              )}
            </div>
            <p className="text-xs text-slate-400">
              Escaneie com a câmera do celular para autorizar esta tela
            </p>
          </div>

          <div className="space-y-6">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-400">
                <Icon name="desktop_windows" className="h-3.5 w-3.5" />
                Discovery RMM • Wallboard TV
              </span>
              <h1 className="mt-4 text-3xl font-bold tracking-tight">Vincular esta TV</h1>
              <p className="mt-2 text-sm text-slate-300">
                Abra o menu <strong>Relatórios → Telas / Wallboards</strong> no sistema ou leia o QR Code ao lado e informe o código abaixo:
              </p>
            </div>

            <div className="rounded-2xl border border-white/15 bg-black/40 p-5 text-center">
              <div className="font-mono text-4xl font-bold tracking-[0.22em] text-emerald-400 tabular-nums">
                {pairing?.userCode ?? "---- ----"}
              </div>
              {pairing && (
                <p className="mt-2 text-xs text-slate-400 tabular-nums">
                  Código válido por {formatRemaining(pairing.expiresAt, now.getTime())}
                </p>
              )}
            </div>

            {pairingError && (
              <p className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
                {pairingError}
              </p>
            )}

            <p className="text-[11px] text-slate-500">
              Esta tela é 100% passiva. A liberação, troca de painel e revogação são feitas exclusivamente pelo administrador.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // ── Modo Wallboard Passivo (Dark NOC / Light) ──────────────────────────────
  const isDark = (config?.theme ?? "dark_noc") === "dark_noc";

  return (
    <div
      onDoubleClick={() => void fullscreenApi.toggle(document.documentElement)}
      className={`flex min-h-screen flex-col ${isDark ? "bg-[#030712] text-slate-100" : "bg-slate-50 text-slate-900"}`}
    >
      {/* Barra superior ultrafina (sem controles para trocar painel ou filtros) */}
      <header
        className={`grid h-11 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 border-b px-4 text-xs ${
          isDark ? "border-white/10 bg-[#0b1220]" : "border-slate-200 bg-white"
        }`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
          {config?.locationLabel && (
            <span className="hidden truncate text-slate-400 sm:inline">{config.locationLabel}</span>
          )}
          {slides.length > 1 && (
            <span className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-medium tabular-nums ${isDark ? "bg-white/10 text-slate-200" : "bg-slate-200 text-slate-700"}`}>
              {(activeSlideIdx % slides.length) + 1}/{slides.length}
            </span>
          )}
        </div>

        <h1 className="truncate text-center text-sm font-bold tracking-wide sm:text-base">
          {activeSlide?.title || config?.name || "Wallboard"}
        </h1>

        <div className="flex items-center justify-end gap-3 tabular-nums">
          {networkError && (
            <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-medium text-amber-300">
              {networkError}
            </span>
          )}
          {lastUpdatedAt && (
            <span className="hidden text-[11px] text-slate-400 sm:inline">
              Atualizado às {formatClock(lastUpdatedAt)}
            </span>
          )}
          <span className="font-mono text-sm font-bold">{formatClock(now)}</span>
        </div>
      </header>

      {/* Conteúdo */}
      <main className="flex-1 space-y-4 overflow-hidden p-4">
        {!data ? (
          <div className="flex h-[70vh] flex-col items-center justify-center gap-3 text-slate-400">
            <Icon name="progress_activity" className="h-8 w-8 animate-spin text-emerald-400" />
            <p className="text-sm">
              {config?.primaryExplorerId || slides.length > 0
                ? "Carregando painel..."
                : "Aguardando administrador vincular um painel a esta TV..."}
            </p>
          </div>
        ) : (
          <>
            {/* KPIs */}
            {kpis.length > 0 && (
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {kpis.map((kpi) => (
                  <div
                    key={kpi.widgetId}
                    className={`rounded-2xl border p-4 ${
                      isDark ? "border-white/10 bg-[#0b1220]" : "border-slate-200 bg-white"
                    }`}
                  >
                    <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                      {kpi.title || kpi.widgetId}
                    </p>
                    <p className="mt-2 text-4xl font-bold tabular-nums text-emerald-400">
                      {kpi.value !== null && kpi.value !== undefined
                        ? kpi.value.toLocaleString("pt-BR")
                        : "—"}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Gráficos resumidos em barras horizontais legíveis a 3-5m */}
            {charts.length > 0 && (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {charts.map((chart) => {
                  const pts = chart.points ?? [];
                  const maxVal = Math.max(1, ...pts.map((p) => p.value ?? 0));
                  return (
                    <div
                      key={chart.widgetId}
                      className={`rounded-2xl border p-4 ${
                        isDark ? "border-white/10 bg-[#0b1220]" : "border-slate-200 bg-white"
                      }`}
                    >
                      <h2 className="mb-3 text-sm font-semibold">{chart.title || chart.widgetId}</h2>
                      <div className="space-y-2">
                        {pts.slice(0, 8).map((pt) => {
                          const val = pt.value ?? 0;
                          const pct = Math.max(3, Math.round((val / maxVal) * 100));
                          return (
                            <div key={pt.label} className="space-y-1">
                              <div className="flex justify-between text-xs">
                                <span className="truncate pr-2">{pt.label || "(vazio)"}</span>
                                <span className="font-semibold tabular-nums">{val.toLocaleString("pt-BR")}</span>
                              </div>
                              <div className={`h-2.5 w-full overflow-hidden rounded-full ${isDark ? "bg-white/10" : "bg-slate-200"}`}>
                                <div className="h-full rounded-full bg-blue-500" style={{ width: `${pct}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Tabela resumida sem IDs técnicos */}
            {data.rows.length > 0 && visibleColumns.length > 0 && (
              <div
                className={`overflow-hidden rounded-2xl border ${
                  isDark ? "border-white/10 bg-[#0b1220]" : "border-slate-200 bg-white"
                }`}
              >
                <table className="w-full text-left text-xs">
                  <thead className={isDark ? "bg-white/5 text-slate-300" : "bg-slate-100 text-slate-600"}>
                    <tr>
                      {visibleColumns.map((col) => (
                        <th key={col.key} className="px-3 py-2 font-semibold">
                          {col.label || col.key}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${isDark ? "divide-white/5" : "divide-slate-200"}`}>
                    {data.rows.slice(0, 12).map((row, idx) => (
                      <tr key={idx}>
                        {visibleColumns.map((col) => (
                          <td key={col.key} className="truncate px-3 py-2 max-w-[220px]">
                            {row[col.key] === null || row[col.key] === undefined
                              ? "—"
                              : typeof row[col.key] === "boolean"
                                ? row[col.key]
                                  ? "Sim"
                                  : "Não"
                                : String(row[col.key])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
