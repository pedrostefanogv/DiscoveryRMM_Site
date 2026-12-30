import type { DisplayDeviceDto } from "@/api/wallboards";

export type DisplayPresenceState =
  | "online"
  | "offline"
  | "indeterminate"
  | "revoked"
  | "expired";

export interface DisplayPresenceInfo {
  state: DisplayPresenceState;
  label: string;
  color: "success" | "slate" | "warning" | "danger";
  lastSeenLabel: string;
  tooltip: string;
  isInactive: boolean;
}

const MIN_ONLINE_THRESHOLD_MS = 3 * 60 * 1000;
const MIN_OFFLINE_THRESHOLD_MS = 15 * 60 * 1000;

export function formatRelativeTimePtBr(lastSeenAt?: string | null, nowMs = Date.now()): string {
  if (!lastSeenAt) return "Sem contato registrado";
  const seenMs = new Date(lastSeenAt).getTime();
  if (!Number.isFinite(seenMs)) return "Sem contato registrado";

  const diffSec = Math.max(0, Math.floor((nowMs - seenMs) / 1000));
  if (diffSec < 60) return `há ${diffSec}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `há ${diffHours}h`;
  const diffDays = Math.floor(diffHours / 24);
  return `há ${diffDays} dia(s)`;
}

export function formatOfflineDuration(minutes?: number | null): string {
  const m = Math.max(5, Number(minutes) || 1440);
  if (m < 60) return `${m} min`;
  if (m < 1440 && m % 60 === 0) return `${m / 60}h`;
  if (m >= 1440 && m % 1440 === 0) return `${m / 1440} dia(s)`;
  const hours = Math.round(m / 60);
  return `${hours}h`;
}

export function formatExpirationPolicy(
  device: Pick<DisplayDeviceDto, "expirationMode" | "offlineRevokeMinutes" | "expiresAt">,
  nowMs = Date.now(),
): { text: string; isExpiringSoon: boolean } {
  if (device.expirationMode === "offline_timeout") {
    return {
      text: `Offline > ${formatOfflineDuration(device.offlineRevokeMinutes)}`,
      isExpiringSoon: false,
    };
  }
  const remDays = Math.max(
    0,
    Math.ceil((new Date(device.expiresAt).getTime() - nowMs) / (24 * 60 * 60 * 1000)),
  );
  return {
    text: `${remDays} dia(s) restante(s)`,
    isExpiringSoon: remDays <= 5,
  };
}

/**
 * Calcula o estado de presença e status efetivo da TV:
 * - Revogada / Revogada (offline) / Expirada
 * - Online: último contato dentro de max(3 min, refreshIntervalSeconds * 2.5)
 * - Indeterminado: meio-termo entre Online e Offline (ou sem primeiro check-in ainda),
 *   até max(15 min, janelaOnline * 3)
 * - Offline: sem contato há mais de max(15 min, janelaOnline * 3)
 */
export function resolveDisplayPresence(
  device: Pick<
    DisplayDeviceDto,
    "status" | "effectiveStatus" | "revokeReason" | "offlineRevokeMinutes" | "lastSeenAt" | "refreshIntervalSeconds"
  >,
  nowMs = Date.now(),
): DisplayPresenceInfo {
  const status = device.effectiveStatus ?? device.status;
  const lastSeenLabel = formatRelativeTimePtBr(device.lastSeenAt, nowMs);

  if (status === "revoked") {
    const isOfflineRevoke = device.revokeReason === "offline_timeout";
    return {
      state: "revoked",
      label: isOfflineRevoke ? "Revogada (offline)" : "Revogada",
      color: "danger",
      lastSeenLabel,
      tooltip: isOfflineRevoke
        ? `Acesso revogado automaticamente após ficar offline por mais de ${formatOfflineDuration(device.offlineRevokeMinutes)}.`
        : "Acesso revogado pelo administrador.",
      isInactive: true,
    };
  }

  if (status === "expired") {
    return {
      state: "expired",
      label: "Expirada",
      color: "danger",
      lastSeenLabel,
      tooltip: "O prazo de autorização desta TV expirou.",
      isInactive: true,
    };
  }

  const refreshSec = Math.max(30, Number(device.refreshIntervalSeconds) || 60);
  const onlineThresholdMs = Math.max(MIN_ONLINE_THRESHOLD_MS, refreshSec * 2.5 * 1000);
  const offlineThresholdMs = Math.max(MIN_OFFLINE_THRESHOLD_MS, onlineThresholdMs * 3);

  if (!device.lastSeenAt) {
    return {
      state: "indeterminate",
      label: "Indeterminado",
      color: "warning",
      lastSeenLabel,
      tooltip: "Sem registro de contato recente (aguardando primeiro check-in).",
      isInactive: false,
    };
  }

  const seenMs = new Date(device.lastSeenAt).getTime();
  if (!Number.isFinite(seenMs)) {
    return {
      state: "indeterminate",
      label: "Indeterminado",
      color: "warning",
      lastSeenLabel,
      tooltip: "Data de último contato inválida.",
      isInactive: false,
    };
  }

  const ageMs = Math.max(0, nowMs - seenMs);

  if (ageMs < onlineThresholdMs) {
    return {
      state: "online",
      label: "Online",
      color: "success",
      lastSeenLabel,
      tooltip: `Último contato ${lastSeenLabel} (limite online: ${Math.round(onlineThresholdMs / 60000)} min).`,
      isInactive: false,
    };
  }

  if (ageMs < offlineThresholdMs) {
    return {
      state: "indeterminate",
      label: "Indeterminado",
      color: "warning",
      lastSeenLabel,
      tooltip: `Último contato ${lastSeenLabel} (aguardando confirmação; offline após ${Math.round(offlineThresholdMs / 60000)} min).`,
      isInactive: false,
    };
  }

  return {
    state: "offline",
    label: "Offline",
    color: "slate",
    lastSeenLabel,
    tooltip: `Sem contato ${lastSeenLabel} (offline após ${Math.round(offlineThresholdMs / 60000)} min).`,
    isInactive: false,
  };
}
