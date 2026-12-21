import { useEffect, useMemo, useState, type RefObject } from "react";
import { Button, Icon } from "@/components/ui";
import SupportCallHud from "@/modules/support-call-hud/SupportCallHud";
import type { SupportCallHudFeed, SupportCallHudStatus } from "@/modules/support-call-hud/types";
import {
  useSupportCallHandoffAnnouncer,
  useSupportCallHandoffOffers,
} from "@/hooks/useSupportCallHandoff";
import { useSupportCallController, type SupportCallRemoteStream } from "@/hooks/useSupportCallController";
import {
  supportCallHandoffOfferKey,
  type SupportCallHandoffAvailability,
  type SupportCallHandoffAvailableMessage,
} from "@/modules/support-call/supportCallHandoff";
import { SupportCallRemoteMedia } from "@/pages/tickets/SupportCallRemoteMedia";
import type { SupportCallMeshPeerSnapshot, SupportCallSessionState } from "@/modules/support-call";

// ─────────────────────────────────────────────────────────────────────────────
// HUD da chamada de suporte DENTRO da raiz do RemoteSession (não usa portal).
// A janela de chat anuncia a chamada ativa pelo BroadcastChannel; aqui o botão
// "Mostrar nesta janela" pede a posse explícita, espera a janela atual soltar
// malha/tracks (sem leave/end no servidor) e só então faz joinCall.
//
// O áudio remoto é reproduzido pelos MESMOS sinks de SupportCallRemoteMedia
// (showVideoPanel=false); o HUD recebe os vídeos mudos. As tracks continuam
// pertencendo à malha. Se o join falhar, o alvo fica retido para tentar de novo.
// ─────────────────────────────────────────────────────────────────────────────

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "Não foi possível concluir a operação da chamada.";
}

function hasLiveVideo(entry: SupportCallRemoteStream | undefined, peer: SupportCallMeshPeerSnapshot | undefined): boolean {
  if (!entry || peer?.connectionState !== "connected") return false;
  return entry.stream.getVideoTracks().some((track) => track.readyState !== "ended" && !track.muted);
}

/** Eventos de track mudam sem gerar novo snapshot; a revisão força o recálculo dos feeds. */
function useLiveVideoRevision(streams: readonly SupportCallRemoteStream[]): number {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const bump = () => setRevision((value) => value + 1);
    const cleanups: Array<() => void> = [];
    for (const entry of streams) {
      const stream = entry.stream;
      for (const track of stream.getVideoTracks()) {
        track.addEventListener("mute", bump);
        track.addEventListener("unmute", bump);
        track.addEventListener("ended", bump);
        cleanups.push(() => {
          track.removeEventListener("mute", bump);
          track.removeEventListener("unmute", bump);
          track.removeEventListener("ended", bump);
        });
      }
      if (typeof stream.addEventListener === "function") {
        stream.addEventListener("addtrack", bump);
        stream.addEventListener("removetrack", bump);
        cleanups.push(() => {
          stream.removeEventListener("addtrack", bump);
          stream.removeEventListener("removetrack", bump);
        });
      }
    }
    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [streams]);
  return revision;
}

function hudStatus(state: SupportCallSessionState, primaryPeer: SupportCallMeshPeerSnapshot | undefined): SupportCallHudStatus {
  if (state.connection === "not_joined" || state.connection === "joining") return "connecting";
  if (state.connection === "failed" || state.connection === "degraded") return "reconnecting";
  if (!primaryPeer) return "connecting";
  if (primaryPeer.connectionState === "new" || primaryPeer.connectionState === "connecting") return "connecting";
  return primaryPeer.connectionState === "connected" ? "connected" : "reconnecting";
}

export interface RemoteSupportCallHudProps {
  agentId: string;
  boundsRef: RefObject<HTMLElement | null>;
}

export function RemoteSupportCallHud({ agentId, boundsRef }: RemoteSupportCallHudProps) {
  const offersApi = useSupportCallHandoffOffers({ agentId });
  const [target, setTarget] = useState<SupportCallHandoffAvailableMessage | null>(null);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const activeOffer = offersApi.offers.find((offer) => supportCallHandoffOfferKey(offer) !== dismissedKey) ?? null;
  const callSource = target ?? activeOffer;
  const controller = useSupportCallController({
    sessionId: callSource?.sessionId ?? null,
    currentUserId: null,
    enabled: Boolean(callSource),
  });
  const { session, state, remoteStreams } = controller;
  const videoRevision = useLiveVideoRevision(remoteStreams);

  const local = state?.local ?? null;
  const localJoined = Boolean(local) && state?.phase === "active";
  const claiming = Boolean(offersApi.claimingKey);
  const joining = state?.busy === "join" || state?.connection === "joining";

  // Enquanto esta janela estiver com a chamada ativa, anuncia disponibilidade
  // para que o chat ("Retomar no chat") possa coordenar o release imediato
  // via BroadcastChannel sem duplicar áudio até o próximo heartbeat.
  const hudAvailability = useMemo<SupportCallHandoffAvailability | null>(() => {
    if (!localJoined || !state?.local || !state.call || !agentId) return null;
    const me = state.call.participants.find((participant) => participant.id === state.local?.participantId);
    return {
      agentId,
      sessionId: state.sessionId,
      callId: state.call.id,
      participantId: state.local.participantId,
      role: state.local.role === "Host" ? "Host" : "Guest",
      displayName: me?.displayName?.trim() || null,
    };
  }, [agentId, localJoined, state]);

  useSupportCallHandoffAnnouncer({
    agentId: agentId || null,
    availability: hudAvailability,
    onRelease: () => {
      session?.suspendLocalParticipation();
      setTarget(null);
    },
  });

  useEffect(() => {
    // O alvo não pode ser esquecido enquanto o join ainda está resolvendo; só
    // quando o servidor já mostra a chamada como terminal.
    if (!target) return;
    if (state?.phase === "ended" || (state?.error && !state.error.recoverable)) setTarget(null);
  }, [target, state?.phase, state?.error]);

  useEffect(() => {
    if (offersApi.offers.length === 0) setDismissedKey(null);
  }, [offersApi.offers.length]);

  const error = actionError ?? (target ? state?.error?.message ?? null : offersApi.error ?? state?.error?.message ?? null);

  const clearErrors = () => {
    setActionError(null);
    offersApi.clearError();
    session?.clearError();
  };

  const run = (action: () => void | Promise<unknown>) => {
    setActionError(null);
    try {
      const result = action();
      if (result && typeof (result as Promise<unknown>).then === "function") {
        void (result as Promise<unknown>).catch((failure: unknown) => setActionError(errorMessage(failure)));
      }
    } catch (failure) {
      setActionError(errorMessage(failure));
    }
  };

  const showHere = (offer: SupportCallHandoffAvailableMessage): void => {
    if (!session) {
      setActionError("A sessão de chamada desta janela ainda está sendo preparada. Tente novamente.");
      return;
    }
    setActionError(null);
    setTarget(offer);
    void (async () => {
      const grant = await offersApi.claim(offer);
      if (!grant) {
        setTarget(null);
        return;
      }
      try {
        await session.joinCall(grant.callId);
      } catch (failure) {
        setActionError(errorMessage(failure));
      }
    })();
  };

  const toggleMicrophone = () => {
    if (!session || !state) return;
    run(() => session.setAudioMuted(!state.media.audioMuted));
  };

  const toggleCamera = () => {
    if (!session || !state) return;
    if (!state.media.hasVideoTrack) {
      if (state.media.videoMuted) session.setVideoMuted(false);
      run(() => session.enableCamera());
    } else if (state.media.videoMuted) {
      run(() => session.setVideoMuted(false));
    } else {
      run(() => session.disableCamera());
    }
  };

  const endOrLeave = () => {
    if (!session || !state?.local) return;
    const call = state.local.role === "Host" ? session.endCall() : session.leaveCall();
    void call.then(() => {
      setTarget(null);
    }, (failure: unknown) => setActionError(errorMessage(failure)));
  };

  const streamsByPeer = useMemo(() => {
    const map = new Map<string, SupportCallRemoteStream>();
    for (const entry of remoteStreams) map.set(entry.peerId, entry);
    return map;
  }, [remoteStreams]);

  const feeds = useMemo(() => {
    void videoRevision;
    const peers = new Map((state?.mesh?.peers ?? []).map((peer) => [peer.peerId, peer]));
    const participants = state?.call?.participants ?? [];
    const endUser = participants.find((participant) => participant.role === "EndUser");
    const primaryPeer = endUser ? peers.get(endUser.id) : undefined;
    const primaryEntry = endUser ? streamsByPeer.get(endUser.id) : undefined;
    const primaryVideo: SupportCallHudFeed = {
      id: endUser?.id ?? "end-user",
      label: endUser?.displayName?.trim() || "Pessoa atendida",
      stream: hasLiveVideo(primaryEntry, primaryPeer) ? primaryEntry!.stream : null,
    };
    const guestVideos: SupportCallHudFeed[] = [];
    for (const participant of participants) {
      if (participant.role !== "Guest" || participant.status !== "Active") continue;
      const entry = streamsByPeer.get(participant.id);
      if (!hasLiveVideo(entry, peers.get(participant.id))) continue;
      guestVideos.push({
        id: participant.id,
        label: participant.displayName?.trim() || "Apoio interno",
        stream: entry!.stream,
      });
    }
    return { primaryPeer, primaryVideo, guestVideos };
  }, [state?.mesh?.peers, state?.call?.participants, streamsByPeer, videoRevision]);

  if (!agentId) return null;

  const offerKey = activeOffer ? supportCallHandoffOfferKey(activeOffer) : null;
  const offerClaiming = Boolean(offerKey && offersApi.claimingKey === offerKey);
  const canShowOffer = Boolean(activeOffer) && !target && !localJoined;
  const topError = error && !localJoined;

  return (
    <>
      <div className="pointer-events-none absolute left-1/2 top-2 z-40 flex w-[min(92vw,28rem)] -translate-x-1/2 flex-col gap-2">
        {canShowOffer && activeOffer && (
          <div
            role="region"
            aria-label="Chamada de suporte em outra janela"
            className="pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/40 bg-surface/95 px-3 py-2 text-xs text-foreground shadow-xl backdrop-blur"
          >
            <div className="flex min-w-0 items-start gap-2">
              <Icon name="videocam" className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
              <div className="min-w-0">
                <p className="font-semibold">Chamada de suporte ativa</p>
                <p className="text-[11px] text-muted">
                  {activeOffer.displayName
                    ? `${activeOffer.displayName} está com a chamada no chat.`
                    : "A chamada está sendo controlada pelo chat."}{" "}
                  Traga o áudio e o vídeo para esta janela.
                </p>
              </div>
            </div>
            <span className="flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                disabled={offerClaiming || claiming || !session}
                loading={offerClaiming}
                onClick={() => showHere(activeOffer)}
              >
                Mostrar nesta janela
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={claiming}
                onClick={() => setDismissedKey(offerKey)}
              >
                Agora não
              </Button>
            </span>
          </div>
        )}

        {target && !localJoined && (
          <div
            role="status"
            className="pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/40 bg-surface/95 px-3 py-2 text-xs text-foreground shadow-xl backdrop-blur"
          >
            <p>
              {claiming || joining
                ? "Assumindo a chamada nesta janela…"
                : state?.error || actionError
                  ? "Não foi possível entrar na chamada nesta janela."
                  : "Preparando a chamada nesta janela…"}
            </p>
            {!claiming && !joining && session && (
              <span className="flex flex-wrap items-center gap-1.5">
                <Button size="sm" variant="secondary" onClick={() => run(() => session.joinCall(target.callId))}>
                  Tentar entrar novamente
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setTarget(null)}>
                  Cancelar
                </Button>
              </span>
            )}
          </div>
        )}

        {topError && (
          <div
            role="alert"
            className="pointer-events-auto flex items-start justify-between gap-2 rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger shadow-xl"
          >
            <p className="min-w-0 flex-1">{error}</p>
            <button
              type="button"
              onClick={clearErrors}
              aria-label="Fechar aviso de erro da chamada remota"
              className="shrink-0 text-[11px] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/50"
            >
              Fechar
            </button>
          </div>
        )}
      </div>

      {localJoined && (
        <>
          <SupportCallHud
            boundsRef={boundsRef}
            primaryVideo={feeds.primaryVideo}
            guestVideos={feeds.guestVideos}
            status={hudStatus(state!, feeds.primaryPeer)}
            muted
            controls={
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={toggleMicrophone}
                  disabled={!state?.media.hasAudioTrack || state.busy !== null}
                  aria-label={state?.media.audioMuted ? "Ativar microfone" : "Silenciar microfone"}
                >
                  {state?.media.audioMuted ? "Ativar microfone" : "Silenciar microfone"}
                </Button>
                <Button size="sm" variant="secondary" onClick={toggleCamera} disabled={state?.busy !== null}>
                  {state?.media.hasVideoTrack
                    ? state.media.videoMuted
                      ? "Retomar câmera"
                      : "Desligar câmera"
                    : "Ligar câmera"}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={endOrLeave}
                  disabled={state?.busy !== null}
                  loading={state?.busy === "end" || state?.busy === "leave"}
                >
                  {state?.local?.role === "Host" ? "Encerrar chamada" : "Sair da chamada"}
                </Button>
              </>
            }
          />
          <div className="pointer-events-none absolute bottom-4 left-4 z-40 w-[min(92vw,26rem)]">
            <SupportCallRemoteMedia
              state={state}
              streams={remoteStreams}
              showVideoPanel={false}
            />
          </div>
        </>
      )}
    </>
  );
}
