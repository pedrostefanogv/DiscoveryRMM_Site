import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import jsQR from "jsqr";
import { Button, Icon } from "@/components/ui";

/**
 * Formata um código de pareamento enquanto o usuário digita no padrão XXXX-XXXX.
 */
export function formatDisplayPairingCode(raw: string): string {
  const clean = raw.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 8);
  if (clean.length <= 4) return clean;
  return `${clean.slice(0, 4)}-${clean.slice(4)}`;
}

/**
 * Extrai um código de pareamento de TV (Crockford Base32, 8 chars) a partir de:
 * - URL completa: https://host/reports/displays/pair?code=ABCD-1234
 * - URL relativa: /reports/displays/pair?code=ABCD-1234
 * - Código puro: ABCD-1234 ou ABCD1234
 */
export function extractDisplayPairingCode(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let candidate: string | null = null;

  try {
    const parsed = trimmed.startsWith("http://") || trimmed.startsWith("https://")
      ? new URL(trimmed)
      : trimmed.includes("?")
        ? new URL(trimmed, "https://local.invalid")
        : null;
    if (parsed) {
      candidate = parsed.searchParams.get("code");
    }
  } catch {
    // fallback para parse direto
  }

  if (!candidate) {
    const match = /[?&]code=([A-Za-z0-9-]{8,12})/i.exec(trimmed);
    candidate = match ? match[1] : trimmed;
  }

  const normalized = candidate.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (normalized.length !== 8) return null;

  return `${normalized.slice(0, 4)}-${normalized.slice(4)}`;
}

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (formattedCode: string) => void;
}

export function QrScannerModal({ open, onClose, onDetected }: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastScanRef = useRef(0);
  const handledRef = useRef(false);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const handleDecoded = useCallback(
    (rawValue: string) => {
      if (handledRef.current) return;
      const code = extractDisplayPairingCode(rawValue);
      if (!code) return;

      handledRef.current = true;
      try {
        navigator.vibrate?.(60);
      } catch {
        // ignore vibrate errors
      }
      stopCamera();
      onDetected(code);
    },
    [onDetected, stopCamera],
  );

  useEffect(() => {
    if (!open) {
      stopCamera();
      setCameraError(null);
      handledRef.current = false;
      return;
    }

    let cancelled = false;
    handledRef.current = false;
    setCameraError(null);

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "Câmera em tempo real indisponível neste navegador. Use o botão abaixo para tirar uma foto do QR Code.",
      );
      return;
    }

    setStarting(true);

    navigator.mediaDevices
      .getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      })
      .then(async (stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => {});
        }
        setStarting(false);

        const tick = (timestamp: number) => {
          if (cancelled || handledRef.current) return;
          if (timestamp - lastScanRef.current >= 120) {
            lastScanRef.current = timestamp;
            const v = videoRef.current;
            const c = canvasRef.current;
            if (v && c && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
              const scale = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
              const w = Math.max(1, Math.round(v.videoWidth * scale));
              const h = Math.max(1, Math.round(v.videoHeight * scale));
              if (c.width !== w) c.width = w;
              if (c.height !== h) c.height = h;
              const ctx = c.getContext("2d", { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(v, 0, 0, w, h);
                const imageData = ctx.getImageData(0, 0, w, h);
                const qr = jsQR(imageData.data, w, h, { inversionAttempts: "dontInvert" });
                if (qr?.data) {
                  handleDecoded(qr.data);
                  return;
                }
              }
            }
          }
          rafRef.current = window.requestAnimationFrame(tick);
        };

        rafRef.current = window.requestAnimationFrame(tick);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setStarting(false);
        const name = err instanceof DOMException ? err.name : "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          setCameraError(
            "Permissão de câmera negada. Libere o acesso à câmera ou use a opção de tirar/escolher foto do QR Code.",
          );
        } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
          setCameraError(
            "Nenhuma câmera encontrada neste dispositivo. Digite o código exibido na TV manualmente.",
          );
        } else {
          setCameraError(
            "Não foi possível abrir a câmera. Verifique se o site está em HTTPS e se o acesso à câmera foi permitido.",
          );
        }
      });

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, handleDecoded, stopCamera]);

  if (!open) return null;

  const modalContent = (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Ler QR Code da TV"
    >
      <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-white/15 bg-[#0b1220] text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div className="flex items-center gap-2">
            <Icon name="qr_code_scanner" className="h-5 w-5 text-emerald-400" />
            <h2 className="text-sm font-semibold">Ler QR Code da TV</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar leitor"
            className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <Icon name="close" className="h-5 w-5" />
          </button>
        </div>

        <div className="relative aspect-square w-full overflow-hidden bg-black">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="h-full w-full object-cover"
          />
          <canvas ref={canvasRef} className="hidden" />

          {/* Mira do scanner contida apenas dentro da área da câmera */}
          {!cameraError && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="relative h-56 w-56 rounded-2xl border border-white/25 shadow-[0_0_0_9999px_rgba(0,0,0,0.42)]">
                <span className="absolute -left-0.5 -top-0.5 h-6 w-6 rounded-tl-xl border-l-4 border-t-4 border-emerald-400" />
                <span className="absolute -right-0.5 -top-0.5 h-6 w-6 rounded-tr-xl border-r-4 border-t-4 border-emerald-400" />
                <span className="absolute -bottom-0.5 -left-0.5 h-6 w-6 rounded-bl-xl border-b-4 border-l-4 border-emerald-400" />
                <span className="absolute -bottom-0.5 -right-0.5 h-6 w-6 rounded-br-xl border-b-4 border-r-4 border-emerald-400" />
              </div>
            </div>
          )}

          {starting && !cameraError && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-xs text-slate-200">
              Iniciando câmera...
            </div>
          )}

          {cameraError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/85 p-5 text-center">
              <Icon name="warning" className="h-8 w-8 text-amber-400" />
              <p className="text-xs leading-relaxed text-slate-200">{cameraError}</p>
            </div>
          )}
        </div>

        <div className="space-y-3 p-4">
          <p className="text-center text-[11px] text-slate-400">
            Aponte a câmera ao vivo para o QR Code exibido na TV.
          </p>

          <Button
            type="button"
            variant="secondary"
            className="w-full"
            onClick={onClose}
          >
            Cancelar
          </Button>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modalContent, document.body) : modalContent;
}
