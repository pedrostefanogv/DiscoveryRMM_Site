import {
  createNatsService,
  type NatsConnectionState,
  type NatsCredentialsResponse,
} from "@/api/nats";
import type { SupportCallSignalCredentialsDto } from "@/api/support-calls";

export type SupportCallTransportState = NatsConnectionState;

export interface SupportCallNatsMessage {
  subject: string;
  data: Uint8Array;
}

export interface SupportCallTransportOptions {
  url: string;
  initialCredentials: SupportCallSignalCredentialsDto;
  /** Novo join quando o JWT escopado estiver para expirar ou for recusado. */
  refreshCredentials: () => Promise<SupportCallSignalCredentialsDto>;
  onStateChange?: (state: SupportCallTransportState) => void;
}

/** Fronteira NATS da chamada; testes podem substituir por uma implementação em memória. */
export interface SupportCallNatsTransport {
  connect(): Promise<void>;
  subscribe(subject: string, handler: (message: SupportCallNatsMessage) => void): Promise<void>;
  publish(subject: string, payload: string): Promise<void>;
  close(): Promise<void>;
}

export type SupportCallNatsTransportFactory = (
  options: SupportCallTransportOptions,
) => SupportCallNatsTransport;

export class SupportCallTransportError extends Error {
  constructor(
    public readonly code: "nats_url_missing" | "nats_connect_failed" | "nats_subscribe_failed",
    message: string,
  ) {
    super(message);
    this.name = "SupportCallTransportError";
  }
}

function toNatsCredentials(credentials: SupportCallSignalCredentialsDto): NatsCredentialsResponse {
  return {
    jwt: credentials.jwt,
    nkeySeed: credentials.nkeySeed,
    publicKey: credentials.publicKey,
    expiresAtUtc: credentials.expiresAtUtc,
    publishSubjects: [...credentials.publishSubjects],
    subscribeSubjects: [...credentials.subscribeSubjects],
  };
}

/**
 * Conexão NATS WS isolada da chamada. Usa o mesmo modo `jwt_credentials` das
 * sessões remotas do console: o JWT escopado é enviado como auth_token para o
 * auth_callout do broker (o servidor em modo config descarta o campo JWT de
 * uma credencial NKey; o seed continua opaco aqui e nunca é logado).
 *
 * O `credentialsProvider` do NatsService chama o novo join da sessão quando o
 * JWT está para expirar — a sessão atualiza geração/lease ao recebê-lo.
 */
export const createBrowserSupportCallTransport: SupportCallNatsTransportFactory = (options) => {
  if (!options.url.trim()) {
    throw new SupportCallTransportError(
      "nats_url_missing",
      "Não há URL WebSocket do NATS configurada para sinalizar a chamada.",
    );
  }

  const service = createNatsService({
    url: options.url,
    enabled: true,
    authMode: "jwt_credentials",
    scopeMode: "preserve",
    credentialsProvider: async () =>
      toNatsCredentials(await options.refreshCredentials()),
  });
  service.setPreSuppliedCredentials(toNatsCredentials(options.initialCredentials));

  const offState = service.onConnectionStateChange((state) => {
    options.onStateChange?.(state);
  });

  return {
    async connect() {
      const connected = await service.connect();
      if (!connected) {
        const detail = service.getConnectionDiagnostics().lastErrorMessage;
        throw new SupportCallTransportError(
          "nats_connect_failed",
          detail
            ? `Não foi possível conectar à sinalização da chamada: ${detail}`
            : "Não foi possível conectar à sinalização da chamada.",
        );
      }
    },

    async subscribe(subject, handler) {
      const subscribed = await service.subscribeRaw(
        subject,
        (data, actualSubject) => handler({ subject: actualSubject, data }),
        { connectIfNeeded: false },
      );
      if (!subscribed) {
        throw new SupportCallTransportError(
          "nats_subscribe_failed",
          "O NATS recusou a assinatura da sinalização desta chamada.",
        );
      }
    },

    async publish(subject, payload) {
      await service.publishRaw(subject, new TextEncoder().encode(payload));
    },

    async close() {
      offState();
      await service.dispose();
    },
  };
};
