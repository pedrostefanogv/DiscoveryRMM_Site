import { useState } from "react";
import toast from "react-hot-toast";
import { ApiError } from "@/api/client";
import { Button, Icon, Input, Modal } from "@/components/ui";
import { useSetAgentMaintenance, useSetBulkAgentsMaintenance } from "@/hooks/useAgents";
import { useSetSiteMaintenance } from "@/hooks/useSites";
import { useSetClientMaintenance } from "@/hooks/useClients";

export type MaintenanceTarget =
  | { scope: "agent"; id: string; name: string }
  | { scope: "bulk"; ids: string[]; label?: string }
  | { scope: "site"; id: string; name: string; agentCount?: number }
  | { scope: "client"; id: string; name: string; agentCount?: number };

interface MaintenanceModeModalProps {
  open: boolean;
  mode: "enable" | "disable";
  target: MaintenanceTarget | null;
  onClose: () => void;
  onSuccess?: () => void;
}

type DurationPreset = "1h" | "2h" | "4h" | "8h" | "eod" | "custom" | "indefinite";

const DURATION_OPTIONS: Array<{ id: DurationPreset; label: string }> = [
  { id: "1h", label: "1 hora" },
  { id: "2h", label: "2 horas" },
  { id: "4h", label: "4 horas" },
  { id: "8h", label: "8 horas" },
  { id: "eod", label: "Até fim do dia" },
  { id: "custom", label: "Personalizado" },
  { id: "indefinite", label: "Indeterminado" },
];

const QUICK_REASONS = [
  "Troca de hardware",
  "Atualização manual",
  "Formatação / Reinstalação",
  "Manutenção programada",
  "Janela do cliente",
];

function computeUntilUtc(preset: DurationPreset, customLocal: string): string | null {
  const now = new Date();
  switch (preset) {
    case "1h":
      return new Date(now.getTime() + 60 * 60 * 1000).toISOString();
    case "2h":
      return new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString();
    case "4h":
      return new Date(now.getTime() + 4 * 60 * 60 * 1000).toISOString();
    case "8h":
      return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString();
    case "eod": {
      const eod = new Date(now);
      eod.setHours(23, 59, 59, 0);
      if (eod.getTime() <= now.getTime()) {
        eod.setDate(eod.getDate() + 1);
      }
      return eod.toISOString();
    }
    case "custom": {
      if (!customLocal) return null;
      const parsed = new Date(customLocal);
      return Number.isFinite(parsed.getTime()) && parsed.getTime() > now.getTime()
        ? parsed.toISOString()
        : null;
    }
    case "indefinite":
    default:
      return null;
  }
}

function describeTarget(target: MaintenanceTarget): string {
  switch (target.scope) {
    case "agent":
      return `o agente ${target.name}`;
    case "bulk":
      return target.label ?? `${target.ids.length} agente(s) selecionado(s)`;
    case "site":
      return target.agentCount !== undefined
        ? `todos os ${target.agentCount} agente(s) do site ${target.name}`
        : `todos os agentes do site ${target.name}`;
    case "client":
      return target.agentCount !== undefined
        ? `todos os ${target.agentCount} agente(s) do cliente ${target.name}`
        : `todos os agentes do cliente ${target.name}`;
  }
}

function formatLocalDateTimeMin(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getTargetKey(target: MaintenanceTarget): string {
  return target.scope === "bulk"
    ? `bulk:${[...target.ids].sort().join(",")}`
    : `${target.scope}:${target.id}`;
}

export function MaintenanceModeModal(props: MaintenanceModeModalProps) {
  if (!props.open || !props.target) return null;
  const contentKey = `${props.mode}:${getTargetKey(props.target)}`;
  return <MaintenanceModeModalContent key={contentKey} {...props} target={props.target} />;
}

function MaintenanceModeModalContent({
  open,
  mode,
  target,
  onClose,
  onSuccess,
}: Omit<MaintenanceModeModalProps, "target"> & { target: MaintenanceTarget }) {
  const [duration, setDuration] = useState<DurationPreset>("2h");
  const [customDateTime, setCustomDateTime] = useState("");
  const [reason, setReason] = useState("");

  const setAgentMaintenance = useSetAgentMaintenance();
  const setBulkMaintenance = useSetBulkAgentsMaintenance();
  const setSiteMaintenance = useSetSiteMaintenance();
  const setClientMaintenance = useSetClientMaintenance();

  const isPending =
    setAgentMaintenance.isPending ||
    setBulkMaintenance.isPending ||
    setSiteMaintenance.isPending ||
    setClientMaintenance.isPending;

  const isEnable = mode === "enable";
  const customInvalid = isEnable && duration === "custom" && !computeUntilUtc("custom", customDateTime);

  const handleSubmit = async () => {
    if (customInvalid) {
      toast.error("Informe uma data e hora futura válida para o término.");
      return;
    }

    const normalizedReason = reason.trim() || null;
    const untilUtc = isEnable ? computeUntilUtc(duration, customDateTime) : null;

    try {
      if (target.scope === "agent") {
        await setAgentMaintenance.mutateAsync({
          id: target.id,
          enabled: isEnable,
          reason: normalizedReason,
          untilUtc,
        });
      } else if (target.scope === "bulk") {
        await setBulkMaintenance.mutateAsync({
          agentIds: target.ids,
          enabled: isEnable,
          reason: normalizedReason,
          untilUtc,
        });
      } else if (target.scope === "site") {
        await setSiteMaintenance.mutateAsync({
          siteId: target.id,
          enabled: isEnable,
          reason: normalizedReason,
          untilUtc,
        });
      } else {
        await setClientMaintenance.mutateAsync({
          clientId: target.id,
          enabled: isEnable,
          reason: normalizedReason,
          untilUtc,
        });
      }

      toast.success(
        isEnable
          ? `Modo de manutenção ativado para ${describeTarget(target)}.`
          : `Modo de manutenção desativado para ${describeTarget(target)}.`,
      );
      onSuccess?.();
      onClose();
    } catch (error) {
      const msg =
        error instanceof ApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : "Falha ao atualizar modo de manutenção.";
      toast.error(msg);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEnable ? "Ativar modo de manutenção" : "Desativar modo de manutenção"}
    >
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          {isEnable
            ? `Você está colocando ${describeTarget(target)} em modo de manutenção.`
            : `Você está removendo ${describeTarget(target)} do modo de manutenção.`}
        </p>

        {isEnable ? (
          <>
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
              <p className="mb-1 flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-300">
                <Icon name="build" className="h-4 w-4" />
                O que é pausado automaticamente:
              </p>
              <ul className="list-disc space-y-0.5 pl-4 text-amber-900/90 dark:text-amber-200/90">
                <li>Políticas e scripts agendados, sensores e coleta periódica de inventário</li>
                <li>Instalação automática de patches, auto-update da loja e self-update do agente</li>
                <li>Alertas de monitoramento e abertura automática de chamados (Auto-Ticket)</li>
              </ul>
              <p className="mt-1.5 text-[11px] text-amber-800 dark:text-amber-200/80">
                Acesso remoto, chat de suporte, debug e comandos manuais continuam disponíveis.
              </p>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-foreground">
                Duração da manutenção
              </label>
              <div className="flex flex-wrap gap-1.5">
                {DURATION_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={duration === opt.id}
                    onClick={() => setDuration(opt.id)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                      duration === opt.id
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border bg-surface-light text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {duration === "custom" && (
                <div>
                  <input
                    type="datetime-local"
                    min={formatLocalDateTimeMin()}
                    aria-invalid={Boolean(customDateTime && customInvalid)}
                    value={customDateTime}
                    onChange={(e) => setCustomDateTime(e.target.value)}
                    className="mt-2 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                  />
                  {customDateTime && customInvalid && (
                    <p className="mt-1 text-xs text-danger">
                      Informe uma data e hora futura para o término da manutenção.
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-foreground">
                Motivo rápido (opcional)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_REASONS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    aria-pressed={reason === chip}
                    onClick={() => setReason((prev) => (prev === chip ? "" : chip))}
                    className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
                      reason === chip
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border bg-surface-light text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {chip}
                  </button>
                ))}
              </div>
              <Input
                label="Motivo detalhado (opcional)"
                placeholder="Ex.: Troca de SSD e reinstalação de drivers"
                value={reason}
                onChange={(e) => setReason(e.target.value.slice(0, 500))}
                hint={reason.length > 0 ? `${reason.length}/500` : undefined}
              />
            </div>
          </>
        ) : (
          <div className="rounded-lg border border-border bg-surface-light p-3 text-xs text-muted-foreground">
            Ao sair do modo de manutenção, o agente retomará imediatamente o envio de sensores,
            políticas de automação, patches e abertura automática de chamados.
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose} disabled={isPending}>
            Cancelar
          </Button>
          <Button
            variant={isEnable ? "primary" : "secondary"}
            onClick={() => {
              void handleSubmit();
            }}
            disabled={isPending || customInvalid}
            loading={isPending}
          >
            {isEnable ? "Ativar manutenção" : "Desativar manutenção"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
