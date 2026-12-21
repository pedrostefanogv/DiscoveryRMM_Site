import { parseSupportCallMeshSignal, type SupportCallMeshSignal } from "./meshTypes";

/**
 * Envelope efêmero publicado nos subjects `.supportcall.{call}.{participant}.out`.
 *
 * O remetente NUNCA vem do corpo: ele é o ID do subject, atribuído pelo broker
 * (o participante só pode publicar no próprio `.out`). O `to` é necessário
 * porque o subject é um broadcast da chamada: sem ele, numa malha de três ou
 * quatro pessoas um offer destinado a B também seria interpretado por C.
 *
 * `ready` não carrega mídia; serve para o ofertante só enviar a oferta depois
 * de o outro lado já estar inscrito no wildcard da chamada. `to: "*"` anuncia
 * presença; um `ready` direcionado é a resposta e não gera outra resposta.
 */
export const SUPPORT_CALL_WIRE_VERSION = 1;

export interface SupportCallWireSignalMessage {
  v: typeof SUPPORT_CALL_WIRE_VERSION;
  type: "signal";
  to: string;
  signal: SupportCallMeshSignal;
}

export interface SupportCallWireReadyMessage {
  v: typeof SUPPORT_CALL_WIRE_VERSION;
  type: "ready";
  /** ID do participante destino, ou "*" para anunciar a todos. */
  to: string;
  /** Identificador único da instância da malha local (opcional p/ compatibilidade). */
  instanceId?: string;
}

export type SupportCallWireMessage = SupportCallWireSignalMessage | SupportCallWireReadyMessage;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseSupportCallWireMessage(input: unknown): SupportCallWireMessage | null {
  let value = input;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return null;
    }
  }
  if (!isRecord(value) || value.v !== SUPPORT_CALL_WIRE_VERSION) return null;
  if (typeof value.to !== "string" || value.to.trim().length === 0) return null;

  if (value.type === "ready") {
    const instanceId =
      typeof value.instanceId === "string" && value.instanceId.trim().length > 0
        ? value.instanceId.trim()
        : undefined;
    return instanceId
      ? { v: SUPPORT_CALL_WIRE_VERSION, type: "ready", to: value.to, instanceId }
      : { v: SUPPORT_CALL_WIRE_VERSION, type: "ready", to: value.to };
  }
  if (value.type === "signal") {
    // Signal é ponto a ponto; o curinga é reservado ao anúncio de presença.
    if (value.to === "*") return null;
    const signal = parseSupportCallMeshSignal(value.signal);
    if (!signal) return null;
    return { v: SUPPORT_CALL_WIRE_VERSION, type: "signal", to: value.to, signal };
  }
  return null;
}

export function serializeSupportCallWireMessage(message: SupportCallWireMessage): string {
  return JSON.stringify(message);
}

/** Chave estável para comparar o GUID do DTO com o GUID "N" do subject. */
export function supportCallParticipantKey(value: string): string {
  return value.trim().toLowerCase().replace(/-/g, "");
}

/**
 * Extrai o ID do remetente do subject efetivo da mensagem, validando-o contra
 * o padrão devolvido pelo join (`...supportcall.{call}.*.out`).
 * Retorna null para subject fora do padrão ou sem a posição de participante.
 */
export function supportCallSenderKeyFromSubject(
  inboundPattern: string,
  subject: string,
): string | null {
  const patternParts = inboundPattern.split(".");
  const subjectParts = subject.split(".");
  if (patternParts.length === 0 || patternParts.length !== subjectParts.length) return null;
  if (patternParts[patternParts.length - 1] !== "out") return null;
  if (patternParts[patternParts.length - 2] !== "*") return null;

  for (let index = 0; index < patternParts.length; index += 1) {
    if (patternParts[index] === "*") continue;
    if (patternParts[index] !== subjectParts[index]) return null;
  }

  const sender = subjectParts[subjectParts.length - 2];
  return sender ? supportCallParticipantKey(sender) : null;
}
