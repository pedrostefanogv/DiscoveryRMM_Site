import { useMemo } from 'react';
import toast from 'react-hot-toast';
import type { AgentHeartbeatMetrics, BatteryInfo } from '@/api';
import { Badge, BatteryGauge, Icon, Select } from '@/components/ui';
import { useSetAgentMachineType } from '@/hooks/useAgents';
import { useNowTick } from '@/hooks/useNowTick';
import { isHeartbeatTimestampFresh, useAgentHeartbeat } from '@/stores/heartbeatStore';
import { isAgentLaptop, machineTypeLabel, resolveBatteryView } from '@/utils/agentPower';

interface AgentPowerPanelProps {
  agentId: string;
  /**
   * Métricas do heartbeat no polling HTTP — fallback quando não há evento ao
   * vivo no NATS. Só é usada se ainda estiver dentro da janela de frescor.
   */
  fallbackMetrics?: AgentHeartbeatMetrics | null;
  /** Baterias do inventário (24 h): saúde/desenho e retrato do estado. */
  batteries?: BatteryInfo[] | null;
  isLaptop?: boolean | null;
  machineType?: string | null;
  machineTypeOverride?: string | null;
  detectedMachineType?: string | null;
  machineTypeSource?: 'manual' | 'auto' | string | null;
  canManageMachineType?: boolean;
  /** Data da coleta do inventário, para rotular valor que NÃO é ao vivo. */
  inventoryCollectedAt?: string | null;
}

/**
 * Coluna de dispositivo/energia do card "Informações" do detalhe do agente.
 *
 * Não é um card: fica na mesma superfície do card de informações, separada
 * apenas por uma divisão lateral, e usa a MESMA tipografia dos dados
 * cadastrais (dt muted / dd foreground) para não parecer um bloco estranho.
 *
 * Isola a assinatura do heartbeat ao vivo (mesmo padrão do
 * LiveAgentHeartbeatCard) para que ticks de CPU/RAM/disco não re-renderizem a
 * página inteira de detalhe.
 *
 * Precedência explícita: heartbeat AO VIVO → inventário (rotulado) → nada. O
 * inventário roda a cada 24 h; mostrar aquele valor como se fosse atual diria
 * "na tomada" para um notebook já desplugado.
 */
function MachineTypeEditor({
  agentId,
  machineTypeOverride,
  detectedLabel,
}: {
  agentId: string;
  machineTypeOverride?: string | null;
  detectedLabel: string | null;
}) {
  const setMachineType = useSetAgentMachineType();
  const handleMachineTypeChange = (nextValue: string) => {
    const payload = nextValue === '' ? null : nextValue;
    setMachineType.mutate(
      { id: agentId, machineType: payload },
      {
        onSuccess: () => toast.success(payload ? 'Tipo de máquina atualizado.' : 'Tipo de máquina voltou para Automático.'),
        onError: (err) => toast.error(err instanceof Error ? err.message : 'Erro ao atualizar tipo de máquina.'),
      },
    );
  };

  return (
    <Select
      aria-label="Tipo de máquina"
      value={machineTypeOverride ?? ''}
      disabled={setMachineType.isPending}
      onChange={(e) => handleMachineTypeChange(e.target.value)}
      options={[
        {
          value: '',
          label: detectedLabel ? `Automático (${detectedLabel})` : 'Automático',
        },
        { value: 'server', label: 'Servidor' },
        { value: 'desktop', label: 'Desktop / Workstation' },
        { value: 'notebook', label: 'Notebook' },
        { value: 'tablet', label: 'Tablet' },
      ]}
    />
  );
}

export function AgentPowerPanel({
  agentId,
  fallbackMetrics,
  batteries,
  isLaptop,
  machineType,
  machineTypeOverride,
  detectedMachineType,
  machineTypeSource,
  canManageMachineType = false,
  inventoryCollectedAt,
}: AgentPowerPanelProps) {
  const liveHeartbeat = useAgentHeartbeat(agentId);
  const now = useNowTick(15_000);

  const liveMetrics = useMemo<AgentHeartbeatMetrics | undefined>(() => {
    const hasFreshLive =
      liveHeartbeat &&
      isHeartbeatTimestampFresh(
        liveHeartbeat.timestampUtc,
        now,
        undefined,
        liveHeartbeat.receivedAtUtc,
      );

    if (hasFreshLive) {
      return {
        hasBattery: liveHeartbeat.hasBattery,
        batteryPercent: liveHeartbeat.batteryPercent,
        batteryOnAc: liveHeartbeat.batteryOnAc,
        batteryCharging: liveHeartbeat.batteryCharging,
      };
    }

    if (
      fallbackMetrics &&
      isHeartbeatTimestampFresh(
        fallbackMetrics.timestampUtc,
        now,
        undefined,
        fallbackMetrics.receivedAtUtc,
      )
    ) {
      return fallbackMetrics;
    }

    return undefined;
  }, [liveHeartbeat, fallbackMetrics, now]);

  const resolved = resolveBatteryView(liveMetrics, batteries);
  const machineLabel = machineTypeLabel({ machineType, isLaptop, machineTypeOverride });
  const isManual = machineTypeSource === 'manual' || Boolean(machineTypeOverride?.trim());
  const detectedLabel = machineTypeLabel({ machineType: detectedMachineType ?? null, isLaptop: null });
  // Mesma regra do card/listagem: override manual vence booleano e vocabulário canônico.
  const isLaptopDevice = isAgentLaptop({ isLaptop, machineType, machineTypeOverride });

  // Sem nada a dizer e sem permissão para classificar manualmente, a coluna não aparece.
  if (!machineLabel && !resolved && !canManageMachineType) return null;

  const isInventoryOnly = resolved?.source === 'inventory';
  const inventoryHint =
    isInventoryOnly && inventoryCollectedAt
      ? 'Inventário de ' + formatCollectedAt(inventoryCollectedAt)
      : null;

  return (
    <div className="border-t border-border pt-4 sm:border-t-0 sm:border-l sm:border-border sm:pl-6 sm:pt-0">
      <dl className="space-y-3 text-sm">
        <div>
          <dt className="flex items-center gap-2 text-muted">
            <span>Tipo de máquina</span>
            <Badge color={isManual ? 'accent' : 'slate'}>
              {isManual ? 'Manual' : 'Automático'}
            </Badge>
          </dt>
          <dd className="mt-1 space-y-1.5 text-foreground">
            {canManageMachineType ? (
              <MachineTypeEditor
                agentId={agentId}
                machineTypeOverride={machineTypeOverride}
                detectedLabel={detectedLabel}
              />
            ) : (
              <span className="flex items-center gap-1.5">
                {isLaptopDevice && <Icon name="laptop_mac" className="h-4 w-4 shrink-0 text-accent" />}
                {machineLabel ?? '—'}
              </span>
            )}
          </dd>
        </div>

        <div>
          <dt className="text-muted">Energia</dt>
          <dd className="mt-0.5 flex flex-wrap items-center gap-2 text-foreground">
            {resolved ? (
              <BatteryGauge
                size="md"
                percent={resolved.view.percent}
                onAc={resolved.view.onAc}
                charging={resolved.view.charging}
                state={resolved.view.state}
              />
            ) : (
              <span>—</span>
            )}
            {inventoryHint && <span className="text-xs text-muted">{inventoryHint}</span>}
          </dd>
        </div>
      </dl>

      {/*
        O detalhamento por bateria ("Bateria 1", desenho/máxima/saúde/ciclos)
        saiu deste painel a pedido: a energia fica resumida no indicador acima,
        que já mostra percentual e o estado (na tomada / na bateria /
        carregando). A prop `batteries` continua sendo usada como FONTE do
        resumo quando não há heartbeat ao vivo.
      */}
    </div>
  );
}

/** Data curta (pt-BR) da coleta de inventário, sem depender de util de página. */
function formatCollectedAt(value: string): string {
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return value;
  return parsed.toLocaleDateString('pt-BR');
}
