import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SupportCallMeshPeerSnapshot } from "@/modules/support-call";
import type { SupportCallRemoteStream } from "@/hooks/useSupportCallController";
import type { SupportCallSessionState } from "@/modules/support-call";
import { Button } from "@/components/ui";

// ─────────────────────────────────────────────────────────────────────────────
// Mídia remota da chamada no console.
//
// - UM <audio> por participante remoto (fora do card de controles), sem controls
//   e com o MediaStream inteiro: o áudio nunca é duplicado por um <video>.
// - os <video> ficam mudos (muted), com o mesmo stream, em tiles próprios;
// - um observador de mute/unmute/ended das tracks de vídeo troca o vídeo por um
//   placeholder quando a câmera desliga ou o par fica desconectado.
//
// O browser pode bloquear play() fora de um gesto do usuário. Tentamos assim
// que a track chega e, se a Policy de autoplay recusar, mostramos um botão que
// chama play() diretamente no clique (o único caminho garantido em Safari/iOS).
// Limitações assumidas: (1) a decisão final do autoplay é do browser; o botão
// só aparece quando play() rejeita com NotAllowedError; (2) não trocamos a
// saída física (setSinkId) — cada sink segue o dispositivo padrão do sistema e
// uma troca de saída exige novo gesto, como em qualquer HTMLMediaElement;
// (3) o placeholder de câmera depende de track.muted/ended e do
// connectionState do par; não há um sinal aplicacional de "câmera ligada".
// ─────────────────────────────────────────────────────────────────────────────

function isAutoplayBlocked(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "NotAllowedError"
  );
}

function liveAudioTracks(stream: MediaStream): MediaStreamTrack[] {
  return stream.getAudioTracks().filter((track) => track.readyState !== "ended");
}

function RemoteAudioSink({
  entry,
  onBlocked,
  onPlaying,
}: {
  entry: SupportCallRemoteStream;
  onBlocked: (peerId: string, element: HTMLAudioElement) => void;
  onPlaying: (peerId: string) => void;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const element = audioRef.current;
    if (!element) return;
    element.muted = false;
    element.volume = 1;
    if (element.srcObject !== entry.stream) element.srcObject = entry.stream;
    if (liveAudioTracks(entry.stream).length === 0) return;

    let cancelled = false;
    try {
      const attempt = element.play();
      if (attempt && typeof attempt.then === "function") {
        void attempt.then(
          () => {
            if (!cancelled) onPlaying(entry.peerId);
          },
          (error: unknown) => {
            if (!cancelled && isAutoplayBlocked(error)) onBlocked(entry.peerId, element);
          },
        );
      }
    } catch (error) {
      if (isAutoplayBlocked(error)) onBlocked(entry.peerId, element);
    }

    return () => {
      cancelled = true;
    };
  }, [entry, onBlocked, onPlaying]);

  // O srcObject é limpo no unmount/troca do componente; o MediaStream é da
  // malha e só ela encerra as tracks. Aqui só desligamos o sink local.
  useEffect(() => {
    const element = audioRef.current;
    return () => {
      if (element) {
        try {
          element.pause();
        } catch {
          // jsdom/browser sem implementação de pause
        }
        element.srcObject = null;
      }
    };
  }, []);

  return (
    <audio
      ref={audioRef}
      autoPlay
      playsInline
      preload="auto"
      aria-hidden="true"
      className="hidden"
      data-support-call-audio={entry.peerId}
    />
  );
}

function videoPlaceholder(peer: SupportCallMeshPeerSnapshot): string {
  switch (peer.connectionState) {
    case "connected":
      return "Câmera desligada";
    case "new":
    case "connecting":
      return "Conectando vídeo…";
    case "disconnected":
      return "Reconectando vídeo…";
    case "failed":
      return "Vídeo indisponível";
    case "closed":
      return "Participante saiu";
    default:
      return "Sem vídeo";
  }
}

function RemoteVideoTile({
  peer,
  name,
  entry,
}: {
  peer: SupportCallMeshPeerSnapshot;
  name: string;
  entry: SupportCallRemoteStream | undefined;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [, setTrackVersion] = useState(0);

  // onRemoteStream já chega a cada track nova; os eventos abaixo cobrem também
  // câmera desligando/religando sem renegociação (track.muted/ended).
  useEffect(() => {
    const stream = entry?.stream;
    if (!stream) return;
    const bump = () => setTrackVersion((version) => version + 1);
    const tracks = stream.getVideoTracks();
    for (const track of tracks) {
      track.addEventListener("mute", bump);
      track.addEventListener("unmute", bump);
      track.addEventListener("ended", bump);
    }
    const events = ["addtrack", "removetrack"] as const;
    if (typeof stream.addEventListener === "function") {
      for (const event of events) stream.addEventListener(event, bump);
    }
    return () => {
      for (const track of tracks) {
        track.removeEventListener("mute", bump);
        track.removeEventListener("unmute", bump);
        track.removeEventListener("ended", bump);
      }
      if (typeof stream.removeEventListener === "function") {
        for (const event of events) stream.removeEventListener(event, bump);
      }
    };
  }, [entry]);

  const videoTrack = (entry?.stream.getVideoTracks() ?? []).find(
    (track) => track.readyState !== "ended" && !track.muted,
  );
  const peerConnected = peer.connectionState === "connected";
  const showVideo = Boolean(entry) && peerConnected && Boolean(videoTrack);
  const placeholder = showVideo ? null : videoPlaceholder(peer);

  useEffect(() => {
    if (!showVideo || !entry) return;
    const element = videoRef.current;
    if (!element) return;
    const stream = entry.stream;
    // muted ANTES de anexar: o <audio> é o único caminho do som remoto.
    element.muted = true;
    element.defaultMuted = true;
    element.playsInline = true;
    if (element.srcObject !== stream) element.srcObject = stream;
    try {
      const attempt = element.play();
      if (attempt && typeof attempt.then === "function") {
        void attempt.catch(() => {
          // Vídeo mudo: aqui a falha de autoplay não esconde a track; o áudio
          // tem seu próprio alerta e botão de ativação.
        });
      }
    } catch {
      // idem para navegadores que lançam de forma síncrona
    }
    return () => {
      if (element.srcObject === stream) element.srcObject = null;
      try {
        element.pause();
      } catch {
        // jsdom/browser sem implementação de pause
      }
    };
  }, [showVideo, entry]);

  return (
    <div
      role="group"
      aria-label={`Vídeo de ${name}`}
      className="relative aspect-video min-h-24 overflow-hidden rounded-lg border border-border bg-black"
    >
      {showVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          preload="auto"
          aria-label={`Vídeo de ${name}`}
          className="h-full w-full object-contain"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-surface-light/70 px-2 text-center text-[11px] text-muted">
          <span className="font-medium text-foreground">{name}</span>
          <span>{placeholder}</span>
        </div>
      )}
      <span className="pointer-events-none absolute bottom-1 left-1 max-w-[90%] truncate rounded bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white">
        {name}
      </span>
    </div>
  );
}

export interface SupportCallRemoteMediaProps {
  state: SupportCallSessionState | null;
  streams: readonly SupportCallRemoteStream[];
  /** false = somente sinks de áudio e alerta de autoplay (HUD cuida do vídeo). */
  showVideoPanel?: boolean;
}

export function SupportCallRemoteMedia({ state, streams, showVideoPanel = true }: SupportCallRemoteMediaProps) {
  const blockedRef = useRef(new Map<string, HTMLAudioElement>());
  const [blockedPeers, setBlockedPeers] = useState<ReadonlySet<string>>(new Set());

  const onBlocked = useCallback((peerId: string, element: HTMLAudioElement) => {
    blockedRef.current.set(peerId, element);
    setBlockedPeers((previous) => {
      if (previous.has(peerId)) return previous;
      const next = new Set(previous);
      next.add(peerId);
      return next;
    });
  }, []);

  const onPlaying = useCallback((peerId: string) => {
    if (!blockedRef.current.delete(peerId)) return;
    setBlockedPeers((previous) => {
      if (!previous.has(peerId)) return previous;
      const next = new Set(previous);
      next.delete(peerId);
      return next;
    });
  }, []);

  // Um participante que saiu não pode deixar o alerta de autoplay apontando
  // para um elemento de áudio já desmontado.
  useEffect(() => {
    const allowed = new Set(streams.map((entry) => entry.peerId));
    let changed = false;
    for (const peerId of Array.from(blockedRef.current.keys())) {
      if (!allowed.has(peerId)) {
        blockedRef.current.delete(peerId);
        changed = true;
      }
    }
    if (changed) setBlockedPeers(new Set(blockedRef.current.keys()));
  }, [streams]);

  const retryAudio = () => {
    for (const [peerId, element] of Array.from(blockedRef.current.entries())) {
      try {
        // Chamado diretamente no clique: é o gesto que a política de autoplay
        // (Safari/iOS inclusive) exige para liberar o áudio.
        const attempt = element.play();
        if (attempt && typeof attempt.then === "function") {
          void attempt.then(
            () => onPlaying(peerId),
            () => undefined,
          );
        } else {
          onPlaying(peerId);
        }
      } catch {
        // continua bloqueado; o botão permanece para nova tentativa
      }
    }
  };

  const streamsByPeer = useMemo(() => {
    const map = new Map<string, SupportCallRemoteStream>();
    for (const entry of streams) map.set(entry.peerId, entry);
    return map;
  }, [streams]);

  const local = state?.local;
  if (!state || !local) return null;

  const peers = (state.mesh?.peers ?? []).filter((peer) => peer.peerId !== local.participantId);
  const names = new Map(
    (state.call?.participants ?? []).map((participant) => [participant.id, participant.displayName?.trim() || ""]),
  );
  const peerName = (peerId: string): string => names.get(peerId) || "Participante remoto";

  return (
    <div className="space-y-2">
      <div aria-hidden="true" className="hidden" data-support-call-audio-sinks>
        {Array.from(streamsByPeer.values()).map((entry) => (
          <RemoteAudioSink
            key={entry.peerId}
            entry={entry}
            onBlocked={onBlocked}
            onPlaying={onPlaying}
          />
        ))}
      </div>

      {blockedPeers.size > 0 && (
        <div
          role="alert"
          className="pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/50 bg-warning/10 px-3 py-2 text-xs text-foreground"
        >
          <p>
            <span className="font-semibold">O navegador bloqueou o áudio automático da chamada.</span>{" "}
            Clique para ouvir quem está falando.
          </p>
          <Button size="sm" onClick={retryAudio}>
            Ativar som da chamada
          </Button>
        </div>
      )}

      {showVideoPanel && peers.length > 0 && (
        <section
          aria-label="Vídeo dos participantes remotos"
          className="rounded-xl border border-border bg-surface-light/50 px-3 py-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-foreground">Vídeo da chamada</h3>
            <span className="text-[11px] text-muted">{peers.length} remoto(s)</span>
          </div>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {peers.map((peer) => (
              <RemoteVideoTile
                key={peer.peerId}
                peer={peer}
                name={peerName(peer.peerId)}
                entry={streamsByPeer.get(peer.peerId)}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
