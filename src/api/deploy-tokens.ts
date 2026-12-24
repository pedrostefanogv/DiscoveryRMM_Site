import {
  ApiError,
  API_BASE_URL,
  API_VERSION_PREFIX,
  api,
  apiFetchResponse,
  parseErrorMessage,
} from "./client";
import type {
  CreateDeployTokenAndDownloadRequest,
  CreateDeployTokenRequest,
  DownloadDeployPackageRequest,
  DeployInstallerOptionsResponse,
  DeployInstallerPayload,
  DeployInstallerType,
  DeployInstallerTypeInput,
  DeployScriptChannel,
  DeployScriptLimits,
  DeployScriptNumericLimit,
  DeployScriptSettings,
  DeployToken,
  DeployTokenDeliveryRequest,
  DeployTokenDeliveryResponse,
  ListDeployTokensParams,
  PrebuildAgentRequest,
  SendDeployTokenEmailRequest,
  SendDeployTokenEmailResponse,
} from "./types";
const BASE = "/api/v1/deploy-tokens";

function parseContentDispositionFileName(
  contentDisposition: string | null,
  fallbackFileName = "discovery-agent-bootstrap.exe",
): string {
  if (!contentDisposition) return fallbackFileName;

  const utf8Match = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1]);
    } catch {
      return utf8Match[1];
    }
  }

  const quotedMatch = contentDisposition.match(/filename="([^"]+)"/i);
  if (quotedMatch?.[1]) return quotedMatch[1];

  const plainMatch = contentDisposition.match(/filename=([^;]+)/i);
  return plainMatch?.[1]?.trim() || fallbackFileName;
}

function normalizeInstallerType(type: DeployInstallerTypeInput): DeployInstallerType {
  if (type === "installer") return "online";
  if (type === "portable") return "offline";
  return type;
}

function installerFallbackFileName(type: DeployInstallerType): string {
  return type === "offline"
    ? "discovery-installer-offline.zip"
    : "discovery-agent-bootstrap.exe";
}

function packageFallbackFileName(artifact: string | null | undefined): string {
  const trimmed = artifact?.trim();
  return trimmed ? trimmed : "discovery-package.bin";
}

/** Limite defensivo para a pasta de instalação (a API não envia este limite). */
export const DEPLOY_INSTALL_DIR_MAX_LENGTH = 260;

export const DEFAULT_DEPLOY_SCRIPT_SETTINGS: DeployScriptSettings = {
  channel: "online",
  installDir: "",
  downloadTimeoutSec: 600,
  installTimeoutSec: 1800,
  retryCount: 3,
  retryIntervalSec: 10,
  verboseLog: false,
};

/** Usados apenas se a resposta não trouxer limites (compatibilidade defensiva). */
const FALLBACK_DEPLOY_SCRIPT_LIMITS: DeployScriptLimits = {
  channel: { values: ["online", "offline"] },
  downloadTimeoutSec: { min: 30, max: 3600 },
  installTimeoutSec: { min: 60, max: 7200 },
  retryCount: { min: 0, max: 20 },
  retryIntervalSec: { min: 1, max: 300 },
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asFiniteNumber(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function asString(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function normalizeNumericLimit(
  raw: unknown,
  fallback: DeployScriptNumericLimit,
): DeployScriptNumericLimit {
  const record = asRecord(raw);
  if (!record) return fallback;
  const min = asFiniteNumber(record.min, fallback.min);
  const max = asFiniteNumber(record.max, fallback.max);
  return min <= max ? { min, max } : fallback;
}

function normalizeChannelValues(raw: unknown): DeployScriptChannel[] {
  const record = asRecord(raw);
  const values = Array.isArray(raw)
    ? raw
    : record && Array.isArray(record.values)
      ? record.values
      : null;
  const channels = (values ?? []).filter(
    (value): value is DeployScriptChannel => value === "online" || value === "offline",
  );
  return channels.length > 0
    ? Array.from(new Set(channels))
    : FALLBACK_DEPLOY_SCRIPT_LIMITS.channel.values;
}

export function normalizeDeployScriptSettings(raw: unknown): DeployScriptSettings {
  const record = asRecord(raw) ?? {};
  return {
    channel: record.channel === "offline" ? "offline" : "online",
    installDir: asString(record.installDir, DEFAULT_DEPLOY_SCRIPT_SETTINGS.installDir),
    downloadTimeoutSec: asFiniteNumber(
      record.downloadTimeoutSec,
      DEFAULT_DEPLOY_SCRIPT_SETTINGS.downloadTimeoutSec,
    ),
    installTimeoutSec: asFiniteNumber(
      record.installTimeoutSec,
      DEFAULT_DEPLOY_SCRIPT_SETTINGS.installTimeoutSec,
    ),
    retryCount: asFiniteNumber(record.retryCount, DEFAULT_DEPLOY_SCRIPT_SETTINGS.retryCount),
    retryIntervalSec: asFiniteNumber(
      record.retryIntervalSec,
      DEFAULT_DEPLOY_SCRIPT_SETTINGS.retryIntervalSec,
    ),
    verboseLog:
      typeof record.verboseLog === "boolean"
        ? record.verboseLog
        : DEFAULT_DEPLOY_SCRIPT_SETTINGS.verboseLog,
  };
}

export function normalizeDeployScriptLimits(raw: unknown): DeployScriptLimits {
  const record = asRecord(raw) ?? {};
  return {
    channel: { values: normalizeChannelValues(record.channel) },
    downloadTimeoutSec: normalizeNumericLimit(
      record.downloadTimeoutSec,
      FALLBACK_DEPLOY_SCRIPT_LIMITS.downloadTimeoutSec,
    ),
    installTimeoutSec: normalizeNumericLimit(
      record.installTimeoutSec,
      FALLBACK_DEPLOY_SCRIPT_LIMITS.installTimeoutSec,
    ),
    retryCount: normalizeNumericLimit(record.retryCount, FALLBACK_DEPLOY_SCRIPT_LIMITS.retryCount),
    retryIntervalSec: normalizeNumericLimit(
      record.retryIntervalSec,
      FALLBACK_DEPLOY_SCRIPT_LIMITS.retryIntervalSec,
    ),
  };
}

/** Normaliza a resposta de delivery (limites/defaults sempre presentes). */
export function normalizeDeployTokenDelivery(raw: unknown): DeployTokenDeliveryResponse {
  const record = asRecord(raw) ?? {};
  return {
    tokenId: asString(record.tokenId, ""),
    serverUrl: asString(record.serverUrl, ""),
    instanceId: asString(record.instanceId, ""),
    enrollmentCode: asString(record.enrollmentCode, ""),
    fileContent: asString(record.fileContent, ""),
    fileName: asString(record.fileName, "discovery-agent.dagent"),
    deepLink: asString(record.deepLink, ""),
    installCommand: asString(record.installCommand, ""),
    scriptContent: asString(record.scriptContent, ""),
    scriptSha256: asString(record.scriptSha256, ""),
    defaults: normalizeDeployScriptSettings(record.defaults),
    limits: normalizeDeployScriptLimits(record.limits),
  };
}

export const deployTokensApi = {
  list: (params: ListDeployTokensParams = {}) =>
    api.get<DeployToken[]>(BASE, params as Record<string, unknown>),

  create: (data: CreateDeployTokenRequest) =>
    api.post<DeployToken>(BASE, data),

  /**
   * Entrega o convite completo (comando, .dagent, link, script) e respectivos
   * padrões/limites. Autenticada; exige o rawToken (só existe na criação).
   * Reenviar com settings alteradas NÃO gera outro token.
   */
  deliver: async (
    id: string,
    data: DeployTokenDeliveryRequest,
  ): Promise<DeployTokenDeliveryResponse> => {
    const response = await api.post<unknown>(`${BASE}/${id}/delivery`, data);
    return normalizeDeployTokenDelivery(response);
  },

  /**
   * Envia o convite de provisionamento por e-mail (URL do instalador + anexo
   * .dagent e/ou link/código de registro e/ou comando PowerShell).
   * Não consome o token e suporta múltiplos destinatários quando multiuso.
   */
  sendEmail: (
    id: string,
    data: SendDeployTokenEmailRequest,
  ): Promise<SendDeployTokenEmailResponse> =>
    api.post<SendDeployTokenEmailResponse>(`${BASE}/${id}/send-email`, data),

  createAndDownload: async (
    data: CreateDeployTokenAndDownloadRequest,
  ): Promise<DeployInstallerPayload> => {
    // timeoutMs: 0 — installer/zip grande; ver downloadGenericInstaller.
    const response = await apiFetchResponse(`${BASE}/create-and-download`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
      timeoutMs: 0,
    });

    if (!response.ok) {
      const message = await parseErrorMessage(response);
      throw new ApiError(response.status, message);
    }

    const blob = await response.blob();
    return {
      fileName: parseContentDispositionFileName(
        response.headers.get("content-disposition"),
        data.installerType === "offline"
          ? "discovery-installer-offline.zip"
          : "discovery-agent-bootstrap.exe",
      ),
      blob,
    };
  },

  getInstallerOptions: (rawToken: string) =>
    api.post<DeployInstallerOptionsResponse>(
      `${BASE}/installer-options`,
      { rawToken },
    ),

  // O backend expõe apenas DELETE /deploy-tokens/{id} (POST /{id}/revoke dá 404).
  revoke: (id: string) => api.del<void>(`${BASE}/${id}`),

  prebuild: (data?: PrebuildAgentRequest) =>
    api.post<unknown>(`${BASE}/prebuild`, data),

  downloadPackage: async (
    id: string,
    data: DownloadDeployPackageRequest,
  ): Promise<DeployInstallerPayload> => {
    // timeoutMs: 0 — pacote de deploy grande; ver downloadGenericInstaller.
    const response = await apiFetchResponse(`${BASE}/${id}/download`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
      timeoutMs: 0,
    });

    if (!response.ok) {
      const message = await parseErrorMessage(response);
      throw new ApiError(response.status, message);
    }

    const blob = await response.blob();
    return {
      fileName: parseContentDispositionFileName(
        response.headers.get("content-disposition"),
        packageFallbackFileName(data.artifact),
      ),
      blob,
    };
  },

  downloadInstaller: async (
    rawToken: string,
    installerType: DeployInstallerTypeInput,
  ): Promise<DeployInstallerPayload> => {
    const normalizedType = normalizeInstallerType(installerType);
    const response = await apiFetchResponse(
      `${BASE}/download-installer`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          rawToken,
          installerType: normalizedType,
        }),
        // timeoutMs: 0 — instalador grande; ver downloadGenericInstaller.
        timeoutMs: 0,
      },
    );

    if (!response.ok) {
      const message = await parseErrorMessage(response);
      throw new ApiError(response.status, message);
    }

    const blob = await response.blob();
    return {
      fileName: parseContentDispositionFileName(
        response.headers.get("content-disposition"),
        installerFallbackFileName(normalizedType),
      ),
      blob,
    };
  },

  /**
   * Sonda o instalador generico (zero-touch) SEM consumir o corpo.
   *
   * O download em si e feito pelo proprio navegador, via `<a download>`
   * apontando para {@link genericInstallerUrl} — streaming nativo para o disco,
   * sem bufferizar os ~61 MB em memoria e sem o timeout de 60s que truncava o
   * arquivo em ~13-14 MB com HTTP 200 ja enviado.
   *
   * Esta sonda existe apenas para dar um caminho de ERRO visivel: sem ela, um
   * 503/500 da API (sem build disponivel / falha de build) viraria uma
   * navegacao para o corpo JSON do erro e a UI ainda diria "download iniciado".
   *
   * Le so os headers e cancela o corpo. NAO detecta truncamento no meio do
   * stream (isso exigiria ler o arquivo inteiro).
   */
  probeGenericInstaller: async (): Promise<void> => {
    // timeoutMs: 0 — em cache miss o servidor roda o build NSIS antes do
    // primeiro byte (~54s medidos), o que estoura o default de 60s.
    const response = await apiFetchResponse(genericInstallerUrl(), {
      method: "GET",
      timeoutMs: 0,
      retryOnAuthError: false,
    });

    if (!response.ok) {
      const message = await parseErrorMessage(response);
      throw new ApiError(response.status, message);
    }

    try {
      await response.body?.cancel();
    } catch {
      // Corpo ja fechado/consumido — irrelevante para a sonda.
    }
  },
};

/**
 * URL publica do instalador generico (zero-touch).
 *
 * Composta com API_BASE_URL para respeitar VITE_API_URL. Com API_BASE_URL=""
 * (default, same-origin) o resultado e "/api/v1/download/agent/generic".
 * O atributo `download` so e honrado pelo navegador em URLs same-origin.
 */
export function genericInstallerUrl(): string {
  return `${API_BASE_URL}${API_VERSION_PREFIX}/download/agent/generic`;
}
