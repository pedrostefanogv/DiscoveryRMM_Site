import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import {
  OFFLINE_REVOKE_PRESETS,
  previewDisplayPairing,
  repairDisplay,
  type DisplayDeviceDto,
  type DisplayExpirationMode,
} from "@/api/wallboards";
import { Button, Icon } from "@/components/ui";
import { formatDisplayPairingCode, QrScannerModal } from "./QrScannerModal";

const VALID_DAY_PRESETS = [7, 15, 30];

interface RepairDisplayModalProps {
  device: DisplayDeviceDto | null;
  onClose: () => void;
  onRepaired: () => Promise<void> | void;
}

export function RepairDisplayModal({ device, onClose, onRepaired }: RepairDisplayModalProps) {
  const [code, setCode] = useState("");
  const [expirationMode, setExpirationMode] = useState<DisplayExpirationMode>("fixed_days");
  const [validDays, setValidDays] = useState(30);
  const [offlineMinutes, setOfflineMinutes] = useState(1440);
  const [submitting, setSubmitting] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  useEffect(() => {
    if (!device) return;
    setCode("");
    setExpirationMode(device.expirationMode === "offline_timeout" ? "offline_timeout" : "fixed_days");
    setValidDays(30);
    setOfflineMinutes(device.offlineRevokeMinutes ?? 1440);
  }, [device]);

  useEffect(() => {
    if (!device) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !scannerOpen) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [device, scannerOpen, onClose]);

  const normalizedCode = code.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  const { data: preview, isError: previewError } = useQuery({
    queryKey: ["displays", "pair-preview", normalizedCode],
    queryFn: () => previewDisplayPairing(normalizedCode),
    enabled: Boolean(device) && normalizedCode.length === 8,
    retry: false,
  });

  if (!device) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (normalizedCode.length !== 8) {
      toast.error("Informe o código completo exibido na TV (XXXX-XXXX).");
      return;
    }

    setSubmitting(true);
    try {
      await repairDisplay(device.id, {
        userCode: code.trim(),
        expirationMode,
        validDays: expirationMode === "fixed_days" ? validDays : null,
        offlineRevokeMinutes: expirationMode === "offline_timeout" ? offlineMinutes : null,
      });
      toast.success(`TV "${device.name}" vinculada novamente!`);
      await onRepaired();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao vincular TV novamente.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-0 sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="repair-display-title"
      >
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex h-full w-full flex-col justify-between overflow-y-auto bg-surface p-5 shadow-2xl sm:h-auto sm:max-h-[90vh] sm:max-w-md sm:rounded-2xl sm:border sm:border-border"
        >
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 id="repair-display-title" className="text-base font-bold text-foreground">
                  Vincular TV novamente
                </h2>
                <p className="text-xs text-muted">
                  O painel, playlist, cliente/site e configurações de <strong>{device.name}</strong> serão mantidos.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar"
                className="rounded-lg p-1 text-muted hover:bg-surface-light hover:text-foreground"
              >
                <Icon name="close" className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-xl border border-border bg-surface-light/60 p-3 text-xs text-muted space-y-1">
              <p>
                <strong className="text-foreground">Escopo:</strong>{" "}
                {device.clientName
                  ? `${device.clientName}${device.siteName ? ` • ${device.siteName}` : ""}`
                  : "Escopo Global"}
              </p>
              <p>
                <strong className="text-foreground">Painel:</strong>{" "}
                {device.playlist.length > 1
                  ? `Playlist (${device.playlist.length} slides)`
                  : device.primaryExplorerName || "Não vinculado"}
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="repair-code-input" className="text-xs font-semibold text-foreground">
                  Novo código exibido na TV
                </label>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setScannerOpen(true)}
                >
                  <Icon name="qr_code_scanner" className="h-4 w-4 text-primary" />
                  Ler QR Code
                </Button>
              </div>
              <input
                id="repair-code-input"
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

            <div className="space-y-2">
              <span className="text-xs font-semibold text-foreground">Política de autorização</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={expirationMode === "fixed_days"}
                  onClick={() => setExpirationMode("fixed_days")}
                  className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${
                    expirationMode === "fixed_days"
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-surface-light text-muted hover:text-foreground"
                  }`}
                >
                  Dias corridos
                </button>
                <button
                  type="button"
                  aria-pressed={expirationMode === "offline_timeout"}
                  onClick={() => setExpirationMode("offline_timeout")}
                  className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${
                    expirationMode === "offline_timeout"
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-surface-light text-muted hover:text-foreground"
                  }`}
                >
                  Tempo offline
                </button>
              </div>

              {expirationMode === "fixed_days" ? (
                <div className="flex flex-wrap gap-2 pt-1">
                  {VALID_DAY_PRESETS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={validDays === d}
                      onClick={() => setValidDays(d)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                        validDays === d
                          ? "border-primary bg-primary text-white"
                          : "border-border bg-surface-light text-foreground"
                      }`}
                    >
                      {d} dias
                    </button>
                  ))}
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {OFFLINE_REVOKE_PRESETS.map((p) => (
                    <button
                      key={p.minutes}
                      type="button"
                      aria-pressed={offlineMinutes === p.minutes}
                      onClick={() => setOfflineMinutes(p.minutes)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                        offlineMinutes === p.minutes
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
          </div>

          <div className="mt-5 flex justify-end gap-2 border-t border-border pt-3">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={submitting || normalizedCode.length !== 8}>
              {submitting ? "Vinculando..." : "Vincular novamente"}
            </Button>
          </div>
        </form>
      </div>

      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={(scannedCode) => {
          setCode(scannedCode);
          setScannerOpen(false);
          toast.success(`Código ${scannedCode} lido!`);
        }}
      />
    </>
  );
}
