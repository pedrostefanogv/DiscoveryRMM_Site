import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Button, Icon, Modal } from "@/components/ui";
import type { Asset } from "@/api/assets";

export type QrLabelFormat = "a4-3x10" | "thermal-50x30";

interface QrLabelPrintModalProps {
  open: boolean;
  onClose: () => void;
  assets: Asset[];
}

export function QrLabelPrintModal({ open, onClose, assets }: QrLabelPrintModalProps) {
  const [format, setFormat] = useState<QrLabelFormat>("a4-3x10");

  const getAssetUrl = (asset: Asset) => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    return `${origin}/a/${encodeURIComponent(asset.qrToken)}`;
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Imprimir Etiquetas QR (${assets.length})`}
      maxWidth="max-w-4xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-1 rounded-xl border border-border bg-surface p-1">
            <button
              type="button"
              onClick={() => setFormat("a4-3x10")}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                format === "a4-3x10" ? "bg-primary text-white" : "text-muted hover:text-foreground"
              }`}
            >
              A4 (3×10 etiquetas)
            </button>
            <button
              type="button"
              onClick={() => setFormat("thermal-50x30")}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                format === "thermal-50x30"
                  ? "bg-primary text-white"
                  : "text-muted hover:text-foreground"
              }`}
            >
              Térmica (50×30mm)
            </button>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={onClose}>
              Fechar
            </Button>
            <Button variant="primary" onClick={handlePrint} disabled={assets.length === 0}>
              <Icon name="print" className="h-4 w-4" />
              Imprimir
            </Button>
          </div>
        </div>
      }
    >
      <style>{`
        @media print {
          body * {
            visibility: hidden;
          }
          #qr-label-print-sheet,
          #qr-label-print-sheet * {
            visibility: visible;
          }
          #qr-label-print-sheet {
            position: fixed;
            inset: 0;
            background: white !important;
            color: black !important;
            padding: ${format === "thermal-50x30" ? "0" : "8mm"};
            margin: 0;
          }
          .qr-label-thermal {
            width: 50mm;
            height: 30mm;
            page-break-after: always;
          }
          @page {
            size: ${format === "thermal-50x30" ? "50mm 30mm" : "A4 portrait"};
            margin: ${format === "thermal-50x30" ? "0" : "5mm"};
          }
        }
      `}</style>

      <div
        id="qr-label-print-sheet"
        className={
          format === "a4-3x10"
            ? "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
            : "flex flex-col items-center gap-3"
        }
      >
        {assets.map((asset) => {
          const url = getAssetUrl(asset);
          return (
            <div
              key={asset.id}
              data-testid={`qr-label-${asset.assetTag}`}
              className={`flex items-center gap-3 rounded-lg border border-border bg-white p-2.5 text-slate-900 ${
                format === "thermal-50x30"
                  ? "qr-label-thermal w-[240px] h-[144px]"
                  : "min-h-[96px]"
              }`}
            >
              <div className="shrink-0">
                <QRCodeSVG
                  value={url}
                  size={format === "thermal-50x30" ? 84 : 68}
                  level="M"
                  includeMargin={false}
                />
              </div>
              <div className="min-w-0 flex-1 space-y-0.5 leading-tight">
                <div className="truncate text-xs font-bold tracking-wide text-slate-900">
                  {asset.assetTag}
                </div>
                <div className="line-clamp-2 text-[11px] font-medium text-slate-700">
                  {asset.name}
                </div>
                {asset.serialNumber && (
                  <div className="truncate font-mono text-[10px] text-slate-500">
                    S/N: {asset.serialNumber}
                  </div>
                )}
                <div className="truncate text-[9px] text-slate-400">
                  Escaneie para abrir chamado
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}
