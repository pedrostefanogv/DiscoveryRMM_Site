import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { listExplorers } from "@/api/reportExplorers";
import {
  approveDisplayPairing,
  OFFLINE_REVOKE_PRESETS,
  previewDisplayPairing,
  type DisplayExpirationMode,
} from "@/api/wallboards";
import { useClients } from "@/hooks/useClients";
import { useSites } from "@/hooks/useSites";
import { Button, Icon } from "@/components/ui";
import { formatDisplayPairingCode, QrCodeIcon, QrScannerModal } from "./QrScannerModal";

const VALID_DAY_PRESETS = [7, 15, 30];
const REFRESH_PRESETS = [30, 60, 120, 300];

export default function DisplayPairApprovePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const initialCode = formatDisplayPairingCode(searchParams.get("code") ?? "");
  const initialClientId = searchParams.get("clientId") ?? "";

  const [code, setCode] = useState(initialCode);
  const [name, setName] = useState("");
  const [locationLabel, setLocationLabel] = useState("");
  const [clientId, setClientId] = useState<string>(initialClientId);
  const [siteId, setSiteId] = useState<string>("");
  const [primaryExplorerId, setPrimaryExplorerId] = useState<string>("");
  const [expirationMode, setExpirationMode] = useState<DisplayExpirationMode>("fixed_days");
  const [validDays, setValidDays] = useState<number>(30);
  const [offlineMinutes, setOfflineMinutes] = useState<number>(1440);
  const [refreshSeconds, setRefreshSeconds] = useState<number>(60);
  const [theme, setTheme] = useState<"dark_noc" | "light">("dark_noc");
  const [maskSensitiveFields, setMaskSensitiveFields] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [showReportsAlso, setShowReportsAlso] = useState(false);

  const { data: allExplorers = [] } = useQuery({
    queryKey: ["report-explorer", "saved"],
    queryFn: () => listExplorers(),
  });
  const explorers = useMemo(
    () =>
      showReportsAlso
        ? allExplorers
        : allExplorers.filter((ex) => (ex.kind ?? "report") === "dashboard"),
    [allExplorers, showReportsAlso],
  );
  const { data: clients = [] } = useClients(false);
  const { data: sites = [] } = useSites(clientId || undefined, false);

  const normalizedCode = code.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  const { data: preview, isError: previewError } = useQuery({
    queryKey: ["displays", "pair-preview", normalizedCode],
    queryFn: () => previewDisplayPairing(normalizedCode),
    enabled: normalizedCode.length === 8,
    retry: false,
  });

  useEffect(() => {
    if (explorers.length > 0 && !primaryExplorerId) {
      setPrimaryExplorerId(explorers[0].id);
    }
  }, [explorers, primaryExplorerId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !name.trim()) {
      toast.error("Informe o código da TV e um nome para identificá-la.");
      return;
    }

    setSubmitting(true);
    try {
      await approveDisplayPairing({
        userCode: code.trim(),
        name: name.trim(),
        locationLabel: locationLabel.trim() || null,
        clientId: clientId || null,
        siteId: siteId || null,
        primaryExplorerId: primaryExplorerId || null,
        refreshIntervalSeconds: refreshSeconds,
        theme,
        maskSensitiveFields,
        validDays: Math.min(30, Math.max(1, validDays)),
        expirationMode,
        offlineRevokeMinutes: expirationMode === "offline_timeout" ? offlineMinutes : null,
      });
      toast.success("TV autorizada com sucesso!");
      navigate("/reports/displays");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao autorizar TV.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl space-y-5 p-4 sm:p-6">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <Icon name="desktop_windows" className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-foreground">Autorizar TV / Wallboard</h1>
          <p className="text-xs text-muted">
            Valide o código exibido na tela e vincule qual painel ela deve exibir (validade máxima: 30 dias).
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-2xl border border-border bg-surface p-5 shadow-sm"
      >
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-semibold text-foreground">Código exibido na TV</label>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setScannerOpen(true)}
            >
              <QrCodeIcon className="h-4 w-4 text-primary" />
              Ler QR Code
            </Button>
          </div>
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(formatDisplayPairingCode(e.target.value))}
            placeholder="ABCD-1234"
            maxLength={9}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            required
            className="w-full rounded-xl border border-border bg-surface-light px-3 py-2.5 text-center font-mono text-2xl font-bold tracking-[0.2em] text-primary focus:border-primary focus:outline-none"
          />
          {preview && (
            <p className="text-[11px] text-success">
              ✓ Código válido • IP: {preview.clientIp || "desconhecido"}
            </p>
          )}
          {previewError && normalizedCode.length === 8 && (
            <p className="text-[11px] text-error">Código não encontrado ou expirado.</p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-foreground">Nome da TV</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: TV NOC Parede Norte"
              required
              className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-foreground">Local (opcional)</label>
            <input
              type="text"
              value={locationLabel}
              onChange={(e) => setLocationLabel(e.target.value)}
              placeholder="Ex.: Sala de Suporte"
              className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-semibold text-foreground">Painel vinculado</label>
          <select
            value={primaryExplorerId}
            onChange={(e) => setPrimaryExplorerId(e.target.value)}
            className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
          >
            <option value="">Sem painel (vincular depois)</option>
            {explorers.map((ex) => (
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
            <label className="text-xs font-semibold text-foreground">Fixar Cliente (opcional)</label>
            <select
              value={clientId}
              onChange={(e) => {
                setClientId(e.target.value);
                setSiteId("");
              }}
              className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            >
              <option value="">Usar escopo do painel</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-foreground">Fixar Site (opcional)</label>
            <select
              value={siteId}
              disabled={!clientId}
              onChange={(e) => setSiteId(e.target.value)}
              className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-60"
            >
              <option value="">Todos os sites</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-semibold text-foreground">Política de autorização</label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              aria-pressed={expirationMode === "fixed_days"}
              onClick={() => setExpirationMode("fixed_days")}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                expirationMode === "fixed_days"
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-surface-light text-muted hover:text-foreground"
              }`}
            >
              Dias corridos após aprovação
            </button>
            <button
              type="button"
              aria-pressed={expirationMode === "offline_timeout"}
              onClick={() => setExpirationMode("offline_timeout")}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                expirationMode === "offline_timeout"
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-surface-light text-muted hover:text-foreground"
              }`}
            >
              Revogar se ficar offline
            </button>
          </div>
          {expirationMode === "fixed_days" ? (
            <div className="flex flex-wrap gap-2">
              {VALID_DAY_PRESETS.map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={validDays === d}
                  onClick={() => setValidDays(d)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    validDays === d
                      ? "border-primary bg-primary text-white"
                      : "border-border bg-surface-light text-foreground hover:border-primary/50"
                  }`}
                >
                  {d} dias
                </button>
              ))}
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="flex flex-wrap gap-1.5">
                {OFFLINE_REVOKE_PRESETS.map((p) => (
                  <button
                    key={p.minutes}
                    type="button"
                    aria-pressed={offlineMinutes === p.minutes}
                    onClick={() => setOfflineMinutes(p.minutes)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      offlineMinutes === p.minutes
                        ? "border-primary bg-primary text-white"
                        : "border-border bg-surface-light text-foreground hover:border-primary/50"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-muted">
                Enquanto a TV estiver online ela permanece ativa (teto deslizante de 30 dias). Se ficar sem contato além do limite, é revogada automaticamente e volta ao QR Code.
              </p>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-foreground">Atualização automática</label>
            <select
              value={refreshSeconds}
              onChange={(e) => setRefreshSeconds(Number(e.target.value))}
              className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            >
              {REFRESH_PRESETS.map((s) => (
                <option key={s} value={s}>
                  A cada {s < 60 ? `${s}s` : `${s / 60} min`}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-foreground">Tema da TV</label>
            <select
              value={theme}
              onChange={(e) => setTheme(e.target.value as "dark_noc" | "light")}
              className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            >
              <option value="dark_noc">Dark NOC (alto contraste)</option>
              <option value="light">Claro</option>
            </select>
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-border bg-surface-light p-3 text-xs">
          <input
            type="checkbox"
            checked={maskSensitiveFields}
            onChange={(e) => setMaskSensitiveFields(e.target.checked)}
            className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
          />
          <span>
            <strong className="text-foreground">Ocultar dados sensíveis na TV</strong>
            <span className="block text-muted">
              Mascara e-mails, telefones e IPs públicos automaticamente nas tabelas exibidas.
            </span>
          </span>
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={() => navigate("/reports/displays")}>
            Cancelar
          </Button>
          <Button type="submit" disabled={submitting}>
            <Icon name="check_circle" className="h-4 w-4" />
            {submitting ? "Autorizando..." : "Autorizar TV"}
          </Button>
        </div>
      </form>

      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={(scannedCode) => {
          setCode(scannedCode);
          setScannerOpen(false);
          toast.success(`Código ${scannedCode} lido com sucesso!`);
        }}
      />
    </div>
  );
}
