export const PORTAL_API_BASE_URL = import.meta.env.VITE_API_URL ?? "";
export const PORTAL_API_VERSION_PREFIX = "/api/v1";

export interface PortalApiRequestInit extends RequestInit {
  auth?: boolean;
  retryOnAuthError?: boolean;
  timeoutMs?: number;
}

interface PortalApiClientConfig {
  getAccessToken: () => string | null;
  refreshAccessToken: () => Promise<string | null>;
  onAuthFailure: () => void;
}

const defaultPortalApiClientConfig: PortalApiClientConfig = {
  getAccessToken: () => null,
  refreshAccessToken: async () => null,
  onAuthFailure: () => {},
};

let portalApiClientConfig: PortalApiClientConfig = defaultPortalApiClientConfig;
let portalRefreshInFlight: Promise<string | null> | null = null;

export interface PortalValidationError {
  code?: string;
  field?: string;
  message: string;
}

export class PortalApiError extends Error {
  public code?: string;
  public errors?: PortalValidationError[];

  constructor(
    public status: number,
    message: string,
    options?: { code?: string; errors?: PortalValidationError[] },
  ) {
    super(message);
    this.name = "PortalApiError";
    this.code = options?.code;
    this.errors = options?.errors;
  }
}

const STATUS_FALLBACK_MESSAGE: Record<number, string> = {
  400: "Solicitação inválida",
  401: "Sessão não autenticada ou expirada",
  403: "Acesso negado",
  404: "Recurso não encontrado",
  408: "Tempo de resposta excedido",
  429: "Muitas tentativas. Aguarde um instante.",
  500: "Erro interno do servidor",
  502: "Serviço temporariamente indisponível",
  503: "Serviço indisponível",
  504: "Tempo de resposta excedido",
};

interface ParsedPortalError {
  message: string;
  code?: string;
  errors?: PortalValidationError[];
}

export async function parsePortalErrorBody(res: Response): Promise<ParsedPortalError> {
  const contentType = res.headers.get("content-type")?.toLowerCase() ?? "";
  let rawBody: string | null;
  try {
    rawBody = await res.text();
  } catch {
    rawBody = null;
  }

  if (contentType.includes("application/json") && rawBody !== null) {
    try {
      const payload = JSON.parse(rawBody) as
        | {
            message?: unknown;
            error?: unknown;
            detail?: unknown;
            title?: unknown;
            code?: unknown;
            errors?: unknown;
          }
        | string;

      if (typeof payload === "string" && payload.trim()) {
        return { message: payload };
      }

      if (payload && typeof payload === "object") {
        const code = typeof payload.code === "string" && payload.code.trim() ? payload.code : undefined;

        if (Array.isArray(payload.errors)) {
          const structured: PortalValidationError[] = [];
          const messages: string[] = [];
          for (const item of payload.errors) {
            if (typeof item === "string" && item.trim()) {
              structured.push({ message: item });
              messages.push(item);
            } else if (item && typeof item === "object") {
              const obj = item as {
                field?: unknown;
                fieldName?: unknown;
                message?: unknown;
                errorMessage?: unknown;
                code?: unknown;
              };
              const rawMsg =
                typeof obj.errorMessage === "string" && obj.errorMessage.trim()
                  ? obj.errorMessage
                  : obj.message;
              const msg = typeof rawMsg === "string" ? rawMsg.trim() : "";
              const rawField =
                typeof obj.fieldName === "string" && obj.fieldName.trim()
                  ? obj.fieldName
                  : obj.field;
              const field =
                typeof rawField === "string" && rawField.trim() ? rawField.trim() : undefined;
              const errCode =
                typeof obj.code === "string" && obj.code.trim() ? obj.code.trim() : undefined;
              if (msg) {
                structured.push({ field, message: msg, code: errCode });
                messages.push(field ? `${field}: ${msg}` : msg);
              }
            }
          }
          if (messages.length > 0) {
            return { message: messages.join("; "), code, errors: structured };
          }
        }

        const msg = payload.message ?? payload.error ?? payload.detail ?? payload.title;
        if (typeof msg === "string" && msg.trim()) {
          return { message: msg.trim(), code };
        }
      }
    } catch {
      // Fallback below
    }
  }

  if (rawBody !== null) {
    const text = rawBody.trim();
    if (text && !text.startsWith("<")) {
      return { message: text };
    }
  }

  return {
    message: STATUS_FALLBACK_MESSAGE[res.status] ?? res.statusText ?? "Erro de requisição",
  };
}

async function refreshPortalAccessToken(): Promise<string | null> {
  if (portalRefreshInFlight) {
    return portalRefreshInFlight;
  }

  portalRefreshInFlight = portalApiClientConfig
    .refreshAccessToken()
    .catch(() => null)
    .finally(() => {
      portalRefreshInFlight = null;
    });

  return portalRefreshInFlight;
}

export function configurePortalApiClient(config: Partial<PortalApiClientConfig>) {
  portalApiClientConfig = {
    ...portalApiClientConfig,
    ...config,
  };
}

export function resetPortalApiClient() {
  portalApiClientConfig = defaultPortalApiClientConfig;
  portalRefreshInFlight = null;
}

export function getPortalAccessToken(): string | null {
  return portalApiClientConfig.getAccessToken();
}

const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;

function buildRequestSignal(init: PortalApiRequestInit): AbortSignal | undefined {
  const signals: AbortSignal[] = [];
  if (init.signal) signals.push(init.signal);

  const timeoutMs = init.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  if (
    timeoutMs > 0 &&
    typeof AbortSignal !== "undefined" &&
    typeof AbortSignal.timeout === "function"
  ) {
    signals.push(AbortSignal.timeout(timeoutMs));
  }

  if (signals.length === 0) return undefined;
  if (signals.length === 1) return signals[0];

  const anyFn = (
    AbortSignal as unknown as { any?: (signals: AbortSignal[]) => AbortSignal }
  ).any;
  return anyFn ? anyFn(signals) : signals[0];
}

function normalizePortalApiPath(path: string): string {
  if (!path.startsWith("/")) return path;
  if (path.startsWith("/api/v")) return path;
  if (path === "/api") return PORTAL_API_VERSION_PREFIX;
  if (path.startsWith("/api/")) return `${PORTAL_API_VERSION_PREFIX}${path.slice(4)}`;
  return path;
}

export async function portalApiFetchResponse(
  path: string,
  init: PortalApiRequestInit = {},
): Promise<Response> {
  const normalizedPath = normalizePortalApiPath(path);
  const url = `${PORTAL_API_BASE_URL}${normalizedPath}`;
  const headers = new Headers(init.headers);
  const useAuth = init.auth !== false;

  if (useAuth && !headers.has("Authorization")) {
    const accessToken = portalApiClientConfig.getAccessToken();
    if (accessToken) {
      headers.set("Authorization", `Bearer ${accessToken}`);
    }
  }

  const signal = buildRequestSignal(init);
  const response = await fetch(url, { ...init, headers, signal });

  if (response.status === 401 && useAuth && init.retryOnAuthError !== false) {
    const refreshed = await refreshPortalAccessToken();
    if (!refreshed) {
      portalApiClientConfig.onAuthFailure();
      return response;
    }

    const retryHeaders = new Headers(init.headers);
    retryHeaders.set("Authorization", `Bearer ${refreshed}`);
    const retried = await fetch(url, { ...init, headers: retryHeaders, signal });

    if (retried.status === 401) {
      portalApiClientConfig.onAuthFailure();
    }
    return retried;
  }

  return response;
}

function isBlob(value: unknown): value is Blob {
  return Object.prototype.toString.call(value) === "[object Blob]";
}

async function request<T>(path: string, init?: PortalApiRequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  const method = (init?.method ?? "GET").toUpperCase();
  const jsonMethods = new Set(["POST", "PUT", "PATCH"]);

  if (jsonMethods.has(method) && !headers.has("Content-Type")) {
    const hasRawBody =
      init?.body instanceof FormData ||
      init?.body instanceof URLSearchParams ||
      isBlob(init?.body);
    if (!hasRawBody) {
      headers.set("Content-Type", "application/json");
    }
  }

  const res = await portalApiFetchResponse(path, { ...init, headers });

  if (!res.ok) {
    const parsed = await parsePortalErrorBody(res);
    throw new PortalApiError(res.status, parsed.message, {
      code: parsed.code,
      errors: parsed.errors,
    });
  }

  if (res.status === 204 || res.headers.get("content-length") === "0") {
    return undefined as T;
  }

  return res.json() as Promise<T>;
}

function qs(params: Record<string, unknown>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v)) {
      for (const item of v) {
        if (item !== undefined && item !== null && item !== "") {
          sp.append(k, String(item));
        }
      }
      continue;
    }
    if (typeof v === "object") continue;
    sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export const portalApi = {
  get: <T>(
    path: string,
    params: Record<string, unknown> = {},
    init?: PortalApiRequestInit,
  ) => request<T>(`${path}${qs(params)}`, init),

  post: <T>(path: string, body?: unknown, init?: PortalApiRequestInit) => {
    const isRawBody =
      body instanceof FormData ||
      body instanceof URLSearchParams ||
      isBlob(body) ||
      body instanceof ArrayBuffer ||
      ArrayBuffer.isView(body);

    return request<T>(path, {
      ...init,
      method: "POST",
      body: isRawBody
        ? (body as BodyInit)
        : body !== undefined
          ? JSON.stringify(body)
          : "{}",
    });
  },

  put: <T>(path: string, body: unknown, init?: PortalApiRequestInit) =>
    request<T>(path, {
      ...init,
      method: "PUT",
      body: JSON.stringify(body),
    }),

  patch: <T>(path: string, body: unknown, init?: PortalApiRequestInit) =>
    request<T>(path, {
      ...init,
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  del: <T>(path: string, init?: PortalApiRequestInit) =>
    request<T>(path, { ...init, method: "DELETE" }),
};
