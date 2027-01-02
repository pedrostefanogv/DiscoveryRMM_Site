import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Badge, Card, CardHeader, HelpHint, Input, Select } from "@/components/ui";
import type { AssetOnSourceDeletePolicy, AssetTagFormat } from "@/api/assets";

export interface AssetAutoTagPolicyValues {
  assetAutoTagAgents: boolean;
  assetAutoTagNetworkDevices: boolean;
  assetTagFormat: AssetTagFormat;
  assetTagPrefixAgents: string;
  assetTagPrefixNetwork: string;
  assetOnSourceDeletePolicy: AssetOnSourceDeletePolicy;
}

export interface AssetAutoTagPolicyOverrides {
  assetAutoTagAgents: boolean | null;
  assetAutoTagNetworkDevices: boolean | null;
  assetTagFormat: AssetTagFormat | null;
  assetTagPrefixAgents: string | null;
  assetTagPrefixNetwork: string | null;
  assetOnSourceDeletePolicy: AssetOnSourceDeletePolicy | null;
}

interface AssetAutoTagPolicyCardProps {
  scope: "server" | "client";
  values: AssetAutoTagPolicyValues;
  overrides?: AssetAutoTagPolicyOverrides;
  inheritedValues?: AssetAutoTagPolicyValues;
  disabled?: boolean;
  onPatch: (patch: Partial<Record<keyof AssetAutoTagPolicyValues, string | boolean | null>>) => void;
}

function buildTagPreview(prefix: string, format: AssetTagFormat): string {
  const clean = (prefix || "AGT").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 12) || "AGT";
  return format === "RandomCode" ? `${clean}-A1B2C3D4` : `${clean}-0001`;
}

export function AssetAutoTagPolicyCard({
  scope,
  values,
  overrides,
  inheritedValues,
  disabled = false,
  onPatch,
}: AssetAutoTagPolicyCardProps) {
  const isClient = scope === "client";
  const propAgentsPrefix =
    isClient && overrides?.assetTagPrefixAgents === null ? "" : values.assetTagPrefixAgents;
  const propNetworkPrefix =
    isClient && overrides?.assetTagPrefixNetwork === null ? "" : values.assetTagPrefixNetwork;

  const [draftAgentsPrefix, setDraftAgentsPrefix] = useState(propAgentsPrefix);
  const [draftNetworkPrefix, setDraftNetworkPrefix] = useState(propNetworkPrefix);

  useEffect(() => {
    setDraftAgentsPrefix(propAgentsPrefix);
  }, [propAgentsPrefix]);

  useEffect(() => {
    setDraftNetworkPrefix(propNetworkPrefix);
  }, [propNetworkPrefix]);

  const effFormat =
    (isClient && overrides?.assetTagFormat === null ? inheritedValues?.assetTagFormat : values.assetTagFormat) ??
    "Sequential";
  const effPrefixAgents =
    draftAgentsPrefix.trim() ||
    (isClient && overrides?.assetTagPrefixAgents === null
      ? inheritedValues?.assetTagPrefixAgents
      : values.assetTagPrefixAgents) ||
    "AGT";
  const effPrefixNetwork =
    draftNetworkPrefix.trim() ||
    (isClient && overrides?.assetTagPrefixNetwork === null
      ? inheritedValues?.assetTagPrefixNetwork
      : values.assetTagPrefixNetwork) ||
    "NET";

  const commitPrefix = (
    key: "assetTagPrefixAgents" | "assetTagPrefixNetwork",
    raw: string,
    propValue: string,
  ) => {
    const clean = raw.trim().toUpperCase();
    if (clean === propValue.trim().toUpperCase()) return;
    if (clean === "") {
      if (isClient) {
        onPatch({ [key]: null });
      } else {
        toast.error("Prefixo obrigatório no escopo do servidor.");
        if (key === "assetTagPrefixAgents") setDraftAgentsPrefix(propValue);
        else setDraftNetworkPrefix(propValue);
      }
      return;
    }
    if (!/^[A-Z0-9_-]{1,12}$/.test(clean)) {
      toast.error("Prefixo deve conter 1–12 caracteres (A–Z, 0–9, _ ou -).");
      return;
    }
    onPatch({ [key]: clean });
  };

  const agentPreview = buildTagPreview(effPrefixAgents, effFormat);
  const netPreview = buildTagPreview(effPrefixNetwork, effFormat);

  const boolSelectValue = (key: "assetAutoTagAgents" | "assetAutoTagNetworkDevices") => {
    if (isClient && overrides && overrides[key] === null) return "inherit";
    return values[key] ? "true" : "false";
  };

  const handleBoolChange = (
    key: "assetAutoTagAgents" | "assetAutoTagNetworkDevices",
    raw: string,
  ) => {
    if (raw === "inherit") onPatch({ [key]: null });
    else onPatch({ [key]: raw === "true" });
  };

  return (
    <Card>
      <CardHeader
        title="Etiquetas de Patrimônio Automáticas (CMDB)"
        subtitle={
          isClient
            ? "Sobrescreve o padrão do servidor apenas para este cliente."
            : "Define o padrão global de geração automática de etiquetas QR para Agentes e Rede."
        }
        action={
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge color="primary">
              <span className="font-mono">{agentPreview}</span>
            </Badge>
            <Badge color="accent">
              <span className="font-mono">{netPreview}</span>
            </Badge>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-medium text-muted-foreground">
              Gerar etiquetas para Agentes
            </span>
            <HelpHint title="Auto-tag de Agentes">
              <p>Quando ativo, cada novo agente registrado recebe automaticamente um ativo 1:1 no CMDB com QR Code único de 192 bits.</p>
            </HelpHint>
          </div>
          <Select
            disabled={disabled}
            value={boolSelectValue("assetAutoTagAgents")}
            onChange={(e) => handleBoolChange("assetAutoTagAgents", e.target.value)}
            options={[
              ...(isClient
                ? [
                    {
                      value: "inherit",
                      label: `Herdar do servidor (${inheritedValues?.assetAutoTagAgents ? "Ativado" : "Desativado"})`,
                    },
                  ]
                : []),
              { value: "false", label: "Desativado (padrão)" },
              { value: "true", label: "Ativado automaticamente" },
            ]}
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-medium text-muted-foreground">
              Gerar etiquetas para Ativos de Rede
            </span>
            <HelpHint title="Auto-tag de Rede / SNMP">
              <p>Quando ativo, equipamentos de rede cadastrados ou aprovados na descoberta recebem automaticamente um ativo vinculado no CMDB.</p>
            </HelpHint>
          </div>
          <Select
            disabled={disabled}
            value={boolSelectValue("assetAutoTagNetworkDevices")}
            onChange={(e) => handleBoolChange("assetAutoTagNetworkDevices", e.target.value)}
            options={[
              ...(isClient
                ? [
                    {
                      value: "inherit",
                      label: `Herdar do servidor (${inheritedValues?.assetAutoTagNetworkDevices ? "Ativado" : "Desativado"})`,
                    },
                  ]
                : []),
              { value: "false", label: "Desativado (padrão)" },
              { value: "true", label: "Ativado automaticamente" },
            ]}
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-medium text-muted-foreground">Formato da etiqueta</span>
            <HelpHint title="Sequencial vs Código Aleatório">
              <p><strong>Sequencial:</strong> contador atômico por cliente e prefixo (ex.: <code>AGT-0001</code>).</p>
              <p><strong>Código aleatório:</strong> 8 caracteres hexadecimais (ex.: <code>AGT-A1B2C3D4</code>).</p>
            </HelpHint>
          </div>
          <Select
            disabled={disabled}
            value={isClient && overrides?.assetTagFormat === null ? "inherit" : values.assetTagFormat}
            onChange={(e) =>
              onPatch({ assetTagFormat: e.target.value === "inherit" ? null : e.target.value })
            }
            options={[
              ...(isClient
                ? [
                    {
                      value: "inherit",
                      label: `Herdar do servidor (${inheritedValues?.assetTagFormat === "RandomCode" ? "Aleatório" : "Sequencial"})`,
                    },
                  ]
                : []),
              { value: "Sequential", label: `Sequencial (${agentPreview.replace(/-.+$/, "")}-0001)` },
              { value: "RandomCode", label: `Código aleatório (${agentPreview.replace(/-.+$/, "")}-A1B2C3D4)` },
            ]}
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-medium text-muted-foreground">
              Ao excluir agente ou equipamento
            </span>
            <HelpHint title="Política de exclusão de fonte vinculada" align="right">
              <p><strong>Perguntar:</strong> abre modal perguntando ao operador (em chamadas de API sem escolha explícita, aplica <code>Retire</code>).</p>
              <p><strong>Desativar:</strong> preserva histórico e QR físico.</p>
              <p><strong>Manter ativo:</strong> desvincula e mantém o ativo ativo.</p>
              <p><strong>Excluir também:</strong> faz soft-delete do ativo junto com a fonte.</p>
            </HelpHint>
          </div>
          <Select
            disabled={disabled}
            value={
              isClient && overrides?.assetOnSourceDeletePolicy === null
                ? "inherit"
                : values.assetOnSourceDeletePolicy
            }
            onChange={(e) =>
              onPatch({
                assetOnSourceDeletePolicy: e.target.value === "inherit" ? null : e.target.value,
              })
            }
            options={[
              ...(isClient
                ? [
                    {
                      value: "inherit",
                      label: `Herdar do servidor (${inheritedValues?.assetOnSourceDeletePolicy ?? "Ask"})`,
                    },
                  ]
                : []),
              { value: "Ask", label: "Perguntar ao excluir (recomendado)" },
              { value: "Retire", label: "Marcar ativo como Desativado" },
              { value: "KeepActive", label: "Manter Ativo e desvincular" },
              { value: "DeleteAsset", label: "Excluir também o ativo" },
            ]}
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-medium text-muted-foreground">Prefixo padrão (Agentes)</span>
            <HelpHint title="Prefixo de Agentes">
              <p>Aceita letras maiúsculas, números, <code>_</code> e <code>-</code> (1 a 12 chars). Categorias customizadas têm prioridade.</p>
            </HelpHint>
          </div>
          <Input
            disabled={disabled}
            value={draftAgentsPrefix}
            placeholder={isClient ? `Herdar (${inheritedValues?.assetTagPrefixAgents ?? "AGT"})` : "AGT"}
            onChange={(e) => setDraftAgentsPrefix(e.target.value.toUpperCase())}
            onBlur={() =>
              commitPrefix("assetTagPrefixAgents", draftAgentsPrefix, propAgentsPrefix)
            }
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-medium text-muted-foreground">Prefixo padrão (Rede)</span>
            <HelpHint title="Prefixo de Rede" align="right">
              <p>Usado quando a categoria do equipamento não define prefixo específico.</p>
            </HelpHint>
          </div>
          <Input
            disabled={disabled}
            value={draftNetworkPrefix}
            placeholder={isClient ? `Herdar (${inheritedValues?.assetTagPrefixNetwork ?? "NET"})` : "NET"}
            onChange={(e) => setDraftNetworkPrefix(e.target.value.toUpperCase())}
            onBlur={() =>
              commitPrefix("assetTagPrefixNetwork", draftNetworkPrefix, propNetworkPrefix)
            }
          />
        </div>
      </div>
    </Card>
  );
}
