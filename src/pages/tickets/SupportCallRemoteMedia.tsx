import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Button, Icon } from "@/components/ui";
import type { SupportCallRemoteStream } from "@/hooks/useSupportCallController";
import type { SupportCallSessionState } from "@/modules/support-call";

// ─────────────────────────────────────────────────────────────────────────────
// Mídia remota da chamada no console (layout compacto).
//
// SupportCallRemoteMedia: SÓ sinks de áudio ocultos e o alerta de autoplay.
// Não cria tiles, não mostra placeholder de câmera desligada e não ocupa
// espaço no fluxo do chat.
//
// SupportCallVideoOverlay: superfície recolhível, absoluta dentro da área da
// conversa. Só existe enquanto houver track de vídeo VIVA; o botão "Vídeo"
// aparece só nesse caso e abre o painel. Voltar a fechar não desconecta nada.
// ─────────────────────────────────────────────────────────────────────────────

function isAutoplayBlocked(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "NotAllowedError"
  );
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "AbortError"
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
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const maxAbortRetries = 2;

    const tryPlay = (attemptNumber: number) => {
      if (cancelled) return;
      try {
        const attempt = element.play();
        if (attempt && typeof attempt.then === "function") {
          void attempt.then(
            () => {
              if (!cancelled) onPlaying(entry.peerId);
            },
            (error: unknown) => {
              if (cancelled) return;
              if (isAutoplayBlocked(error)) {
                onBlocked(entry.peerId, element);
              } else if (isAbortError(error) && attemptNumber < maxAbortRetries) {
                retryTimer = setTimeout(() => {
                  retryTimer = null;
                  tryPlay(attemptNumber + 1);
                }, 150);
              }
            },
          );
        }
      } catch (error) {
        if (isAutoplayBlocked(error)) onBlocked(entry.peerId, element);
      }
    };

    tryPlay(0);

    return () => {
      cancelled = true;
      if (retryTimer !== null) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
    };
  }, [entry, onBlocked, onPlaying]);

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
      className="sr-only"
      data-support-call-audio={entry.peerId}
    />
  );
}

export interface SupportCallRemoteMediaProps {
  state: SupportCallSessionState | null;
  streams: readonly SupportCallRemoteStream[];
  /** @deprecated O componente só faz sinks de áudio; vídeo virou overlay recolhível. */
  showVideoPanel?: boolean;
}

/**
 * Apenas áudio. Não renderiza vídeo/tiles/placeholder; o overlay de vídeo é
 * outro componente e só existe com track viva. Retorna um fragmento: quando
 * não há alerta de autoplay, o contêiner oculto (display:none) não gera gap
 * no flex-column do chat.
 */
export function SupportCallRemoteMedia({ state, streams }: SupportCallRemoteMediaProps) {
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

  const streamsByPeer = useMemo(() => {
    const map = new Map<string, SupportCallRemoteStream>();
    for (const entry of streams) map.set(entry.peerId, entry);
    return map;
  }, [streams]);

  const retryAudio = () => {
    for (const [peerId, element] of Array.from(blockedRef.current.entries())) {
      try {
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

  if (!state || !state.local) return null;

  const sinks = (
    <div aria-hidden="true" className="sr-only" data-support-call-audio-sinks>
      {Array.from(streamsByPeer.values()).map((entry) => (
        <RemoteAudioSink
          key={entry.peerId}
          entry={entry}
          onBlocked={onBlocked}
          onPlaying={onPlaying}
        />
      ))}
    </div>
  );

  if (blockedPeers.size === 0) return sinks;

  return (
    <>
      {sinks}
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
    </>
  );
}

export interface SupportCallLiveVideoFeed {
  peerId: string;
  name: string;
  stream: MediaStream;
  isLocal?: boolean;
}

/**
 * Coleta apenas os pares conectados cuja track de vídeo está viva (nem ended
 * nem muted). Escuta mute/unmute/ended/addtrack/removetrack para atualizar o
 * overlay sem renegociação (replaceTrack).
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useLiveRemoteVideoFeeds(
  state: SupportCallSessionState | null,
  streams: readonly SupportCallRemoteStream[],
): SupportCallLiveVideoFeed[] {
  const [version, bumpVersion] = useState(0);

  useEffect(() => {
    const bump = () => bumpVersion((current) => current + 1);
    const cleanups: (() => void)[] = [];
    const boundTracks = new Set<MediaStreamTrack>();

    const bindTrack = (track: MediaStreamTrack) => {
      if (track.kind !== "video" || boundTracks.has(track)) return;
      boundTracks.add(track);
      track.addEventListener("mute", bump);
      track.addEventListener("unmute", bump);
      track.addEventListener("ended", bump);
      cleanups.push(() => {
        track.removeEventListener("mute", bump);
        track.removeEventListener("unmute", bump);
        track.removeEventListener("ended", bump);
      });
    };

    for (const entry of streams) {
      const stream = entry.stream;
      for (const track of stream.getVideoTracks()) {
        bindTrack(track);
      }
      if (typeof stream.addEventListener === "function") {
        const onAddTrack = (event: Event) => {
          const track = (event as MediaStreamTrackEvent).track;
          if (track) bindTrack(track);
          for (const videoTrack of stream.getVideoTracks()) {
            bindTrack(videoTrack);
          }
          bump();
        };
        stream.addEventListener("addtrack", onAddTrack);
        stream.addEventListener("removetrack", bump);
        cleanups.push(() => {
          stream.removeEventListener("addtrack", onAddTrack);
          stream.removeEventListener("removetrack", bump);
        });
      }
    }
    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [streams]);

  return useMemo(() => {
    void version;
    if (!state || !state.local) return [];

    const byPeer = new Map(streams.map((entry) => [entry.peerId, entry]));
    const names = new Map(
      (state.call?.participants ?? []).map((participant) => [
        participant.id,
        participant.displayName?.trim() || "",
      ]),
    );
    const feeds: SupportCallLiveVideoFeed[] = [];
    for (const peer of state.mesh?.peers ?? []) {
      if (peer.peerId === state.local.participantId || peer.connectionState !== "connected") {
        continue;
      }
      const entry = byPeer.get(peer.peerId);
      if (!entry) continue;
      const live = entry.stream
        .getVideoTracks()
        .some((track) => track.readyState !== "ended" && !track.muted);
      if (!live) continue;
      feeds.push({
        peerId: peer.peerId,
        name: names.get(peer.peerId) || "Participante remoto",
        stream: entry.stream,
      });
    }
    return feeds;
  }, [state, streams, version]);
}

function LiveVideoTile({ feed }: { feed: SupportCallLiveVideoFeed }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    // Mudo ANTES de anexar: o <audio> oculto é o único caminho do som remoto.
    element.muted = true;
    element.defaultMuted = true;
    element.playsInline = true;
    if (element.srcObject !== feed.stream) element.srcObject = feed.stream;
    try {
      const attempt = element.play();
      if (attempt && typeof attempt.then === "function") void attempt.catch(() => undefined);
    } catch {
      // Vídeo mudo: autoplay bloqueado não apaga a track; o áudio tem seu alerta.
    }
    return () => {
      if (element.srcObject === feed.stream) element.srcObject = null;
      try {
        element.pause();
      } catch {
        // jsdom/browser sem implementação de pause
      }
    };
  }, [feed.stream]);

  return (
    <figure
      className="relative overflow-hidden rounded-lg border border-border bg-black"
      data-support-call-video-tile={feed.isLocal ? "local" : feed.peerId}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        preload="auto"
        aria-label={`Vídeo de ${feed.name}`}
        className={`aspect-video w-full object-contain${feed.isLocal ? " scale-x-[-1]" : ""}`}
      />
      <figcaption className="pointer-events-none absolute bottom-1 left-1 max-w-[90%] truncate rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white">
        {feed.name}
      </figcaption>
    </figure>
  );
}

/**
 * Overlay recolhível de vídeo, para ficar dentro da área relativa da conversa.
 * Sem track viva não renderiza nem o botão: não há placeholder de câmera
 * desligada. O botão compacto não ocupa espaço no fluxo.
 *
 * Enquanto aberto, o gatilho permanece montado com aria-expanded=true e o
 * painel recebe foco. Recolher (clique, botão do painel ou Escape) devolve o
 * foco ao gatilho.
 */
export function SupportCallVideoOverlay({
  state,
  streams,
}: {
  state: SupportCallSessionState | null;
  streams: readonly SupportCallRemoteStream[];
}) {
  const remoteFeeds = useLiveRemoteVideoFeeds(state, streams);
  const feeds = useMemo<SupportCallLiveVideoFeed[]>(() => {
    const localStream =
      state?.local &&
      state.media.hasVideoTrack &&
      !state.media.videoMuted &&
      state.localVideoStream
        ? state.localVideoStream
        : null;
    if (!localStream) return remoteFeeds;
    return [
      ...remoteFeeds,
      {
        peerId: "__local__",
        name: "Você",
        stream: localStream,
        isLocal: true,
      },
    ];
  }, [remoteFeeds, state?.local, state?.localVideoStream, state?.media.hasVideoTrack, state?.media.videoMuted]);
  const panelId = `support-call-video-${useId().replace(/:/g, "")}`;
  const callKey = `${state?.call?.id ?? ""}|${state?.local?.participantId ?? ""}`;
  const [openForKey, setOpenForKey] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const open = openForKey === callKey;
  const [autoOpenedForKey, setAutoOpenedForKey] = useState<string | null>(null);
  const focusOnOpenRef = useRef(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);

  // Abre automaticamente o vídeo na primeira câmera remota recebida nesta chamada,
  // sem roubar o foco do compositor. Se o técnico recolher manualmente, não reabre.
  const hasCallIdentity = Boolean(state?.call?.id || state?.local?.participantId);
  useEffect(() => {
    if (!hasCallIdentity || remoteFeeds.length === 0 || autoOpenedForKey === callKey) return;
    setAutoOpenedForKey(callKey);
    focusOnOpenRef.current = false;
    setOpenForKey(callKey);
  }, [hasCallIdentity, callKey, remoteFeeds.length, autoOpenedForKey]);

  const closeOverlay = useCallback(() => {
    focusOnOpenRef.current = false;
    setOpenForKey(null);
    triggerRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!open || !focusOnOpenRef.current) return;
    focusOnOpenRef.current = false;
    panelRef.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closeOverlay();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, closeOverlay]);

  if (feeds.length === 0) return null;

  const hasRemoteVideoWhileCollapsed = !open && remoteFeeds.length > 0;
  const toggleLabel = open
    ? `Recolher vídeo da chamada (${feeds.length})`
    : `Abrir vídeo da chamada (${feeds.length})`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-testid="support-call-video-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={toggleLabel}
        title={open ? "Recolher vídeo da chamada" : "Abrir vídeo da chamada"}
        onClick={() => {
          if (open) {
            closeOverlay();
            return;
          }
          focusOnOpenRef.current = true;
          setOpenForKey(callKey);
        }}
        className={`absolute right-2 top-2 z-20 inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium shadow-md backdrop-blur-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
          hasRemoteVideoWhileCollapsed
            ? "border-primary/50 bg-primary/15 text-primary hover:bg-primary/25"
            : "border-border bg-surface/95 text-foreground hover:bg-surface-hover"
        }`}
      >
        {hasRemoteVideoWhileCollapsed && (
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary"
          />
        )}
        <Icon name="videocam" className="h-3.5 w-3.5" aria-hidden />
        Vídeo
        <span
          className={`rounded-full px-1.5 text-[10px] leading-4 ${
            hasRemoteVideoWhileCollapsed
              ? "bg-primary/20 text-primary"
              : "bg-surface-hover text-muted"
          }`}
        >
          {feeds.length}
        </span>
      </button>
      {open && (
        <section
          ref={panelRef}
          id={panelId}
          role="region"
          aria-label="Vídeo da chamada"
          data-testid="support-call-video-overlay"
          data-expanded={expanded ? "true" : "false"}
          tabIndex={-1}
          className={`absolute right-2 top-11 z-20 max-h-[75%] overflow-y-auto rounded-xl border border-border bg-surface/95 p-1.5 shadow-2xl outline-none backdrop-blur-md transition-[width] duration-150 ${
            expanded ? "w-[min(36rem,calc(100%-1rem))]" : "w-[min(19rem,calc(100%-1rem))]"
          }`}
        >
          <div className="flex items-center justify-between gap-2 px-1 py-0.5">
            <p className="text-[11px] font-semibold text-foreground">Vídeo da chamada</p>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                data-testid="support-call-video-expand"
                onClick={() => setExpanded((current) => !current)}
                aria-label={expanded ? "Reduzir painel de vídeo" : "Expandir painel de vídeo"}
                title={expanded ? "Reduzir painel" : "Expandir painel"}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                {expanded ? (
                  <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden="true">
                    <path
                      d="M6 2.5V6H2.5M10 13.5V10h3.5M6 6L2.5 2.5M10 10l3.5 3.5"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                ) : (
                  <Icon name="open_in_full" className="h-3.5 w-3.5" aria-hidden />
                )}
              </button>
              <button
                type="button"
                onClick={closeOverlay}
                aria-label="Fechar painel de vídeo"
                title="Recolher vídeo"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <Icon name="close" className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>
          </div>
          {remoteFeeds.length === 1 && feeds.length === 2 ? (
            <div className="relative mt-1" data-testid="support-call-video-pip">
              <LiveVideoTile key={remoteFeeds[0].peerId} feed={remoteFeeds[0]} />
              <div className="absolute bottom-2 right-2 z-10 w-24 overflow-hidden rounded-lg shadow-lg ring-1 ring-white/25">
                <LiveVideoTile key={feeds[1].peerId} feed={feeds[1]} />
              </div>
            </div>
          ) : (
            <div
              className={`mt-1 grid gap-1.5 ${
                feeds.length === 1 ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2"
              }`}
            >
              {feeds.map((feed) => (
                <LiveVideoTile key={feed.peerId} feed={feed} />
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}
