import { ApiError } from '@/api';
import type { DeployScriptChannel, DeployScriptLimits, DeployScriptSettings } from '@/api';

/** Limite defensivo para a pasta de instalação (não vem em `limits`). */
export const INSTALL_DIR_MAX_LENGTH = 260;

export interface DeployScriptDraft {
  channel: DeployScriptChannel;
  installDir: string;
  downloadTimeoutSec: string;
  installTimeoutSec: string;
  retryCount: string;
  retryIntervalSec: string;
  verboseLog: boolean;
}

export type DeployScriptField = keyof DeployScriptDraft;
export type DeployScriptErrors = Partial<Record<DeployScriptField, string>>;

export const NUMERIC_SCRIPT_FIELDS = [
  'downloadTimeoutSec',
  'installTimeoutSec',
  'retryCount',
  'retryIntervalSec',
] as const;

export type DeployNumericScriptField = (typeof NUMERIC_SCRIPT_FIELDS)[number];

export function toDeployScriptDraft(settings: DeployScriptSettings): DeployScriptDraft {
  return {
    channel: settings.channel,
    installDir: settings.installDir ?? '',
    downloadTimeoutSec: String(settings.downloadTimeoutSec),
    installTimeoutSec: String(settings.installTimeoutSec),
    retryCount: String(settings.retryCount),
    retryIntervalSec: String(settings.retryIntervalSec),
    verboseLog: Boolean(settings.verboseLog),
  };
}

export function toDeployScriptSettings(draft: DeployScriptDraft): DeployScriptSettings {
  return {
    channel: draft.channel,
    installDir: draft.installDir.trim(),
    downloadTimeoutSec: Number(draft.downloadTimeoutSec.trim()),
    installTimeoutSec: Number(draft.installTimeoutSec.trim()),
    retryCount: Number(draft.retryCount.trim()),
    retryIntervalSec: Number(draft.retryIntervalSec.trim()),
    verboseLog: draft.verboseLog,
  };
}

function validateIntegerField(
  raw: string,
  limit: { min: number; max: number },
): string | null {
  const text = raw.trim();
  if (text === '') return `Informe um valor entre ${limit.min} e ${limit.max}.`;
  if (!/^-?\d+$/.test(text)) return `Use um número inteiro entre ${limit.min} e ${limit.max}.`;
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value < limit.min || value > limit.max) {
    return `Use um valor entre ${limit.min} e ${limit.max}.`;
  }
  return null;
}

function validateInstallDir(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > INSTALL_DIR_MAX_LENGTH) {
    return `A pasta de instalação deve ter no máximo ${INSTALL_DIR_MAX_LENGTH} caracteres.`;
  }
  if (/["<>|?*\u0000-\u001f]/.test(trimmed)) {
    return 'A pasta de instalação contém caracteres inválidos.';
  }
  const absolute = /^[A-Za-z]:[\\/]/.test(trimmed) || /^\\\\[^\\/\s]+\\[^\\/\s]+/.test(trimmed);
  if (!absolute) {
    return 'Informe um caminho absoluto do Windows (ex.: C:\\Program Files\\Discovery).';
  }
  if (/^[A-Za-z]:[\\/]?$/.test(trimmed)) {
    return 'Informe uma pasta, não a raiz de uma unidade.';
  }
  return null;
}

export function validateDeployScriptDraft(
  draft: DeployScriptDraft,
  limits: DeployScriptLimits,
): DeployScriptErrors {
  const errors: DeployScriptErrors = {};

  if (!limits.channel.values.includes(draft.channel)) {
    errors.channel = 'Canal indisponível neste servidor.';
  }

  for (const field of NUMERIC_SCRIPT_FIELDS) {
    const error = validateIntegerField(draft[field], limits[field]);
    if (error) errors[field] = error;
  }

  const installDirError = validateInstallDir(draft.installDir);
  if (installDirError) errors.installDir = installDirError;

  return errors;
}

export function hasDeployScriptErrors(errors: DeployScriptErrors): boolean {
  return Object.values(errors).some(Boolean);
}

/**
 * Mensagens específicas da entrega/reemissão do convite: token expirado/revogado,
 * convite inválido, servidor inalcançável, configuração inválida e vínculo
 * existente.
 */
export function describeDeployDeliveryError(error: unknown): string {
  if (error instanceof ApiError) {
    const details = (error.errors ?? [])
      .map(entry => entry.message?.trim())
      .filter((message): message is string => Boolean(message))
      .join('; ');

    if (error.status === 400) {
      return details
        ? `Configuração inválida: ${details}`
        : 'Configuração inválida. Revise os campos e tente novamente.';
    }
    if (error.status === 401) {
      return 'Convite inválido, expirado ou revogado. Gere um novo convite.';
    }
    if (error.status === 403) {
      return 'Sem permissão para gerar a entrega deste convite.';
    }
    if (error.status === 404) {
      return 'Convite não encontrado. Gere um novo convite.';
    }
    if (error.status === 409) {
      return 'Esta máquina já está vinculada; nenhum registro foi alterado.';
    }
    if (error.status === 429) {
      return 'Muitas tentativas. Aguarde alguns segundos e tente novamente.';
    }
    if (error.status >= 500) {
      return 'Servidor indisponível no momento. Tente novamente em instantes.';
    }
    return details || error.message || 'Não foi possível gerar o convite.';
  }

  if (error instanceof TypeError) {
    return 'Não foi possível alcançar o servidor. Verifique a conexão e tente novamente.';
  }

  if (error instanceof Error && error.message) return error.message;
  return 'Não foi possível gerar o convite.';
}

export function describeDeployCreateError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 400) {
      return error.message || 'Não foi possível gerar o convite: dados inválidos.';
    }
    if (error.status === 401 || error.status === 403) {
      return 'Sem permissão para gerar convite de instalação.';
    }
    if (error.status >= 500) {
      return 'Servidor indisponível no momento. Tente novamente em instantes.';
    }
    return error.message || 'Não foi possível gerar o convite.';
  }
  if (error instanceof TypeError) {
    return 'Não foi possível alcançar o servidor. Verifique a conexão e tente novamente.';
  }
  return error instanceof Error && error.message
    ? error.message
    : 'Não foi possível gerar o convite.';
}

export function scriptDownloadName(dotAgentFileName: string): string {
  const base = dotAgentFileName.replace(/\.dagent$/i, '').trim();
  return base ? `${base}.install.ps1` : 'discovery-agent-install.ps1';
}

/** Gera download local (Blob) — o segredo nunca vai para armazenamento persistente. */
export function downloadTextFile(fileName: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
