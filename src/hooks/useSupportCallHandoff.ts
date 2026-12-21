import { useCallback, useEffect, useRef, useState } from "react";
import {
  SUPPORT_CALL_HANDOFF_ANNOUNCE_INTERVAL_MS,
  SUPPORT_CALL_HANDOFF_CLAIM_TIMEOUT_MS,
  SUPPORT_CALL_HANDOFF_CHANNEL,
  SUPPORT_CALL_HANDOFF_TTL_MS,
  SUPPORT_CALL_HANDOFF_VERSION,
  createSupportCallHandoffId,
  getSupportCallHandoffWindowId,
  parseSupportCallHandoffMessage,
  supportCallHandoffOfferKey,
  type SupportCallHandoffAvailability,
  type SupportCallHandoffAvailableMessage,
  type SupportCallHandoffMessage,
} from "@/modules/support-call/supportCallHandoff";

// ─────────────────────────────────────────────────────────────────────────────
// Coordenação de janelas do MESMO navegador (BroadcastChannel).
//
// Chat (doador): anuncia a chamada ativa e aceita UM claim por vez; após soltar
// sua malha local (sem leave/end) responde released.
// RemoteSession (receptor): ouve anúncios do MESMO agent, pede a posse e só
// devolve a posse ao chamador depois que o doador confirmou released.
//
// Não há posse compartilhada com o servidor: o lease continua sendo a verdade.
// Um claim é sempre endereçado a UMA janela (to = windowId) e tem requestId.
// ─────────────────────────────────────────────────────────────────────────────

export interface UseSupportCallHandoffAnnouncerParams {
  /** Necessário para abrir o canal mesmo antes/depois de haver disponibilidade. */
  agentId: string | null;
  availability: SupportCallHandoffAvailability | null;
  onRelease: () => void | Promise<void>;
  windowId?: string;
  announceIntervalMs?: number;
}

function availabilityKey(availability: SupportCallHandoffAvailability | null): string {
  return availability
    ? [
        availability.agentId,
        availability.sessionId,
        availability.callId,
        availability.participantId,
        availability.role,
        availability.displayName ?? "",
      ].join("|")
    : "";
}

/** Lado do chat: publicação do anúncio e aceite do pedido de handoff. */
export function useSupportCallHandoffAnnouncer({
  agentId,
  availability,
  onRelease,
  windowId: windowIdProp,
  announceIntervalMs = SUPPORT_CALL_HANDOFF_ANNOUNCE_INTERVAL_MS,
}: UseSupportCallHandoffAnnouncerParams): { releasing: boolean; error: string | null } {
  const windowId = windowIdProp ?? getSupportCallHandoffWindowId();
  const availabilityRef = useRef(availability);
  availabilityRef.current = availability;
  const windowIdRef = useRef(windowId);
  windowIdRef.current = windowId;
  const onReleaseRef = useRef(onRelease);
  onReleaseRef.current = onRelease;
  const channelRef = useRef<BroadcastChannel | null>(null);
  const releasingRef = useRef(false);
  const suppressedKeyRef = useRef<string | null>(null);
  const [releasing, setReleasing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const key = availabilityKey(availability);
  useEffect(() => {
    if (!availability) suppressedKeyRef.current = null;
  }, [availability]);

  // O canal vive enquanto o agent desta janela existir. A disponibilidade pode
  // virar null durante o claim (onRelease) e ainda precisamos postar `released`.
  useEffect(() => {
    if (!agentId || typeof BroadcastChannel === "undefined") return undefined;
    const channel = new BroadcastChannel(SUPPORT_CALL_HANDOFF_CHANNEL);
    channelRef.current = channel;

    const post = (message: SupportCallHandoffMessage): void => {
      try {
        channel.postMessage(message);
      } catch {
        // canal fechado numa desmontagem concorrente
      }
    };

    const acceptedClaim = async (message: Extract<SupportCallHandoffMessage, { type: "claim" }>, current: SupportCallHandoffAvailability) => {
      const capturedKey = availabilityKey(current);
      try {
        await onReleaseRef.current();
        suppressedKeyRef.current = capturedKey;
        post({
          v: SUPPORT_CALL_HANDOFF_VERSION,
          type: "released",
          from: windowIdRef.current,
          to: message.from,
          requestId: message.requestId,
          agentId: message.agentId,
          sessionId: message.sessionId,
          callId: message.callId,
        });
        // Além de remover a oferta desta janela no receptor que pediu, avisa os
        // demais ouvintes do mesmo agent para não tentarem um claim já obsoleto.
        post({
          v: SUPPORT_CALL_HANDOFF_VERSION,
          type: "withdraw",
          from: windowIdRef.current,
          agentId: message.agentId,
          sessionId: message.sessionId,
          callId: message.callId,
        });
      } catch {
        post({
          v: SUPPORT_CALL_HANDOFF_VERSION,
          type: "claim-rejected",
          from: windowIdRef.current,
          to: message.from,
          requestId: message.requestId,
          agentId: message.agentId,
          sessionId: message.sessionId,
          callId: message.callId,
          reason: "release_failed",
        });
        setError("Não foi possível soltar a chamada desta janela para o handoff.");
      } finally {
        releasingRef.current = false;
        setReleasing(false);
      }
    };

    const handle = (event: MessageEvent<unknown>) => {
      const message = parseSupportCallHandoffMessage(event.data);
      if (!message || message.from === windowIdRef.current) return;
      if (message.agentId !== agentId) return;
      const current = availabilityRef.current;

      if (message.type === "probe") {
        if (!current || message.agentId !== current.agentId) return;
        if (availabilityKey(current) === suppressedKeyRef.current) return;
        post({
          v: SUPPORT_CALL_HANDOFF_VERSION,
          type: "available",
          from: windowIdRef.current,
          to: message.from,
          sentAt: Date.now(),
          ...current,
        });
        return;
      }

      if (message.type !== "claim" || message.to !== windowIdRef.current) return;
      if (!current || message.sessionId !== current.sessionId || message.callId !== current.callId) return;

      if (suppressedKeyRef.current === availabilityKey(current)) {
        post({
          v: SUPPORT_CALL_HANDOFF_VERSION,
          type: "claim-rejected",
          from: windowIdRef.current,
          to: message.from,
          requestId: message.requestId,
          agentId: message.agentId,
          sessionId: message.sessionId,
          callId: message.callId,
          reason: "unavailable",
        });
        return;
      }

      if (releasingRef.current) {
        post({
          v: SUPPORT_CALL_HANDOFF_VERSION,
          type: "claim-rejected",
          from: windowIdRef.current,
          to: message.from,
          requestId: message.requestId,
          agentId: message.agentId,
          sessionId: message.sessionId,
          callId: message.callId,
          reason: "busy",
        });
        return;
      }

      releasingRef.current = true;
      setReleasing(true);
      setError(null);
      void acceptedClaim(message, current);
    };

    channel.addEventListener("message", handle);
    return () => {
      channel.removeEventListener("message", handle);
      const current = availabilityRef.current;
      if (current && availabilityKey(current) !== suppressedKeyRef.current) {
        post({
          v: SUPPORT_CALL_HANDOFF_VERSION,
          type: "withdraw",
          from: windowIdRef.current,
          agentId: current.agentId,
          sessionId: current.sessionId,
          callId: current.callId,
        });
      }
      channel.close();
      if (channelRef.current === channel) channelRef.current = null;
      releasingRef.current = false;
    };
  }, [agentId]);

  // Anúncio periódico: compensa um probe que chegou antes deste listener e
  // expira no receptor se esta janela desaparecer sem withdraw.
  useEffect(() => {
    if (!key) return undefined;
    const announcedAvailability = availabilityRef.current;
    const announce = () => {
      const current = availabilityRef.current;
      const channel = channelRef.current;
      if (!current || !channel || suppressedKeyRef.current === key) return;
      try {
        channel.postMessage({
          v: SUPPORT_CALL_HANDOFF_VERSION,
          type: "available",
          from: windowIdRef.current,
          sentAt: Date.now(),
          ...current,
        } satisfies SupportCallHandoffAvailableMessage);
      } catch {
        // canal fechado
      }
    };
    announce();
    const timer = window.setInterval(announce, announceIntervalMs);
    return () => {
      window.clearInterval(timer);
      const channel = channelRef.current;
      // No cleanup o ref já pode apontar para null (a disponibilidade acabou de
      // virar null); usamos o anúncio capturado quando este efeito começou.
      if (!announcedAvailability || !channel || suppressedKeyRef.current === key) return;
      try {
        channel.postMessage({
          v: SUPPORT_CALL_HANDOFF_VERSION,
          type: "withdraw",
          from: windowIdRef.current,
          agentId: announcedAvailability.agentId,
          sessionId: announcedAvailability.sessionId,
          callId: announcedAvailability.callId,
        });
      } catch {
        // canal fechado
      }
    };
  }, [key, announceIntervalMs]);

  return { releasing, error };
}

export interface SupportCallHandoffGrant {
  from: string;
  requestId: string;
  agentId: string;
  sessionId: string;
  callId: string;
}

export interface UseSupportCallHandoffOffersParams {
  agentId: string | null;
  enabled?: boolean;
  windowId?: string;
  ttlMs?: number;
  claimTimeoutMs?: number;
  probeIntervalMs?: number;
}

type PendingClaim = {
  from: string;
  sessionId: string;
  callId: string;
  timeoutId: number;
  resolve: (grant: SupportCallHandoffGrant | null) => void;
};

/** Lado da janela remota: ofertas do mesmo agent e pedido explícito de posse. */
export function useSupportCallHandoffOffers({
  agentId,
  enabled = true,
  windowId: windowIdProp,
  ttlMs = SUPPORT_CALL_HANDOFF_TTL_MS,
  claimTimeoutMs = SUPPORT_CALL_HANDOFF_CLAIM_TIMEOUT_MS,
  probeIntervalMs = SUPPORT_CALL_HANDOFF_ANNOUNCE_INTERVAL_MS,
}: UseSupportCallHandoffOffersParams): {
  offers: readonly SupportCallHandoffAvailableMessage[];
  claimingKey: string | null;
  error: string | null;
  clearError: () => void;
  claim: (offer: SupportCallHandoffAvailableMessage) => Promise<SupportCallHandoffGrant | null>;
} {
  const windowId = windowIdProp ?? getSupportCallHandoffWindowId();
  const windowIdRef = useRef(windowId);
  windowIdRef.current = windowId;
  const channelRef = useRef<BroadcastChannel | null>(null);
  const entriesRef = useRef(new Map<string, { offer: SupportCallHandoffAvailableMessage; seenAt: number }>());
  const pendingRef = useRef(new Map<string, PendingClaim>());
  const [offers, setOffers] = useState<readonly SupportCallHandoffAvailableMessage[]>([]);
  const [claimingKey, setClaimingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const publish = useCallback(() => {
    setOffers(
      Array.from(entriesRef.current.values())
        .sort((left, right) => right.seenAt - left.seenAt)
        .map((entry) => entry.offer),
    );
  }, []);

  useEffect(() => {
    if (!enabled || !agentId || typeof BroadcastChannel === "undefined") return undefined;
    const channel = new BroadcastChannel(SUPPORT_CALL_HANDOFF_CHANNEL);
    channelRef.current = channel;
    const pendingClaims = pendingRef.current;
    entriesRef.current = new Map();
    setOffers([]);
    setClaimingKey(null);

    const postProbe = () => {
      try {
        channel.postMessage({ v: SUPPORT_CALL_HANDOFF_VERSION, type: "probe", from: windowIdRef.current, agentId });
      } catch {
        // canal fechado
      }
    };

    const prune = () => {
      const now = Date.now();
      let changed = false;
      for (const [from, entry] of entriesRef.current) {
        if (now - entry.seenAt > ttlMs) {
          entriesRef.current.delete(from);
          changed = true;
        }
      }
      if (changed) publish();
    };

    const handle = (event: MessageEvent<unknown>) => {
      const message = parseSupportCallHandoffMessage(event.data);
      if (!message || message.from === windowIdRef.current) return;
      if (message.agentId !== agentId) return;

      if (message.type === "available") {
        if (message.to && message.to !== windowIdRef.current) return;
        const previous = entriesRef.current.get(message.from);
        const changed =
          !previous ||
          previous.offer.agentId !== message.agentId ||
          previous.offer.sessionId !== message.sessionId ||
          previous.offer.callId !== message.callId ||
          previous.offer.participantId !== message.participantId ||
          previous.offer.role !== message.role ||
          previous.offer.displayName !== message.displayName;
        entriesRef.current.set(message.from, {
          offer: changed ? message : previous.offer,
          seenAt: Date.now(),
        });
        if (changed) publish();
        return;
      }
      if (message.type === "withdraw") {
        const current = entriesRef.current.get(message.from);
        if (current && current.offer.sessionId === message.sessionId && current.offer.callId === message.callId) {
          entriesRef.current.delete(message.from);
          publish();
        }
        return;
      }
      if (message.type !== "released" && message.type !== "claim-rejected") return;
      if (message.to !== windowIdRef.current) return;
      const pending = pendingClaims.get(message.requestId);
      if (!pending || pending.from !== message.from) return;
      if (pending.sessionId !== message.sessionId || pending.callId !== message.callId) return;
      pendingClaims.delete(message.requestId);
      window.clearTimeout(pending.timeoutId);
      setClaimingKey(null);
      if (message.type === "released") {
        entriesRef.current.delete(pending.from);
        publish();
        pending.resolve({
          from: message.from,
          requestId: message.requestId,
          agentId: message.agentId,
          sessionId: message.sessionId,
          callId: message.callId,
        });
      } else {
        setError(
          message.reason === "busy"
            ? "Outra janela já está assumindo a chamada. Tente novamente."
            : "A janela atual não conseguiu liberar a chamada. Tente novamente.",
        );
        pending.resolve(null);
      }
    };

    channel.addEventListener("message", handle);
    postProbe();
    const timer = window.setInterval(() => {
      postProbe();
      prune();
    }, probeIntervalMs);

    return () => {
      window.clearInterval(timer);
      channel.removeEventListener("message", handle);
      channel.close();
      if (channelRef.current === channel) channelRef.current = null;
      for (const [requestId, pending] of pendingClaims) {
        window.clearTimeout(pending.timeoutId);
        pendingClaims.delete(requestId);
        pending.resolve(null);
      }
      entriesRef.current = new Map();
      setOffers([]);
      setClaimingKey(null);
    };
  }, [agentId, enabled, windowId, ttlMs, probeIntervalMs, publish]);

  const claim = useCallback(
    (offer: SupportCallHandoffAvailableMessage): Promise<SupportCallHandoffGrant | null> => {
      const channel = channelRef.current;
      if (!channel) {
        setError("A coordenação entre janelas não está disponível neste navegador.");
        return Promise.resolve(null);
      }
      if (pendingRef.current.size > 0) {
        setError("Já existe um pedido de handoff em andamento nesta janela.");
        return Promise.resolve(null);
      }
      setError(null);
      const key = supportCallHandoffOfferKey(offer);
      setClaimingKey(key);
      const requestId = createSupportCallHandoffId("claim");

      return new Promise<SupportCallHandoffGrant | null>((resolve) => {
        const timeoutId = window.setTimeout(() => {
          const pending = pendingRef.current.get(requestId);
          if (!pending) return;
          pendingRef.current.delete(requestId);
          setClaimingKey(null);
          setError("A janela que está com a chamada não respondeu. Tente novamente.");
          resolve(null);
        }, claimTimeoutMs);
        pendingRef.current.set(requestId, {
          from: offer.from,
          sessionId: offer.sessionId,
          callId: offer.callId,
          timeoutId,
          resolve,
        });
        try {
          channel.postMessage({
            v: SUPPORT_CALL_HANDOFF_VERSION,
            type: "claim",
            from: windowIdRef.current,
            to: offer.from,
            requestId,
            agentId: offer.agentId,
            sessionId: offer.sessionId,
            callId: offer.callId,
          });
        } catch {
          pendingRef.current.delete(requestId);
          window.clearTimeout(timeoutId);
          setClaimingKey(null);
          setError("Não foi possível pedir a chamada para esta janela.");
          resolve(null);
        }
      });
    },
    [claimTimeoutMs],
  );

  const clearError = useCallback(() => setError(null), []);

  return {
    offers,
    claimingKey,
    error,
    clearError,
    claim,
  };
}
