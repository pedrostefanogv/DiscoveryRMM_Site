import { Badge, Card, CardHeader, Icon, Select } from "@/components/ui";
import type { AssetQrPublicMode } from "@/api/assets";

export type HierarchicalAssetQrPublicMode = AssetQrPublicMode | "InheritServer";

interface AssetQrPublicModeSelectorProps {
  scope: "server" | "client";
  value: HierarchicalAssetQrPublicMode;
  inheritedValue?: AssetQrPublicMode;
  disabled?: boolean;
  onChange: (next: HierarchicalAssetQrPublicMode) => void;
}

export function AssetQrPublicModeSelector({
  scope,
  value,
  inheritedValue = "AuthenticatedOnly",
  disabled = false,
  onChange,
}: AssetQrPublicModeSelectorProps) {
  const effectiveMode: AssetQrPublicMode =
    scope === "client" && value === "InheritServer" ? inheritedValue : (value as AssetQrPublicMode);

  const options = [
    ...(scope === "client"
      ? [
          {
            value: "InheritServer",
            label: `Herdar do Servidor (${inheritedValue === "PublicMinimalTicket" ? "Abertura pública mínima" : "Exigir login"})`,
          },
        ]
      : []),
    {
      value: "AuthenticatedOnly",
      label: "Exigir login (AuthenticatedOnly — padrão seguro)",
    },
    {
      value: "PublicMinimalTicket",
      label: "Abertura rápida de chamado sem dados do ativo (PublicMinimalTicket)",
    },
  ];

  return (
    <Card>
      <CardHeader
        title="Modo público de QR Code de Ativos (CMDB)"
        subtitle={
          scope === "server"
            ? "Define o comportamento padrão ao escanear uma etiqueta QR (/a/:token) sem sessão autenticada."
            : "Sobrescreve o padrão do servidor apenas para os ativos deste cliente."
        }
        action={
          <Badge color={effectiveMode === "PublicMinimalTicket" ? "warning" : "success"}>
            <span className="inline-flex items-center gap-1">
              <Icon
                name={effectiveMode === "PublicMinimalTicket" ? "public" : "lock"}
                className="h-3 w-3"
              />
              {effectiveMode === "PublicMinimalTicket" ? "Público mínimo" : "Somente autenticado"}
            </span>
          </Badge>
        }
      />

      <div className="space-y-2">
        <Select
          label="Política de acesso via QR Code"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value as HierarchicalAssetQrPublicMode)}
          options={options}
        />
        <p className="text-xs text-muted">
          No modo <strong>PublicMinimalTicket</strong>, nenhum dado sensível (IP, serial, notas,
          custos ou nome do cliente) é exposto sem login — apenas um formulário mínimo de abertura
          de chamado protegido por rate-limit.
        </p>
      </div>
    </Card>
  );
}
