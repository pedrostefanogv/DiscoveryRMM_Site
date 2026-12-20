import { useEffect, useMemo, useState } from "react";
import type { SupportChatParticipant } from "@/api/support-chat";
import type { SupportCallDto, SupportCallParticipantDto } from "@/api/support-calls";
import { Button, Icon } from "@/components/ui";
import {
  type SupportCallConnection,
  type SupportCallSession,
  type SupportCallSessionState,
} from "@/modules/support-call";

// ─────────────────────────────────────────────────────────────────────────────
// Controles de chamada de voz/vídeo no painel do chat.
//
// A API é a autoridade: esconder um botão não substitui a checagem de Owner,
// Host, membership ou política de chamadas. Este componente só espelha o
// snapshot do SupportCallSession e encaminha gestos explícitos do atendente —
// em especial, nada aqui chama getUserMedia durante o render.
// ─────────────────────────────────────────────────────────────────────────────

export interface SupportCallViewError {
  code?: string;
  message: string;
}

const CONNECTION_LABEL: Record<SupportCallConnection, string> = {
  not_joined: "Ainda não entrou na chamada",
  joining: "Conectando a chamada…",
  connected: "Chamada conectada",
  degraded: "Conexão instável",
  failed: "Falha na conexão da chamada",
};

const CONNECTION_CLASS: Record<SupportCallConnection, string> = {
  not_joined: "text-muted",
  joining: "text-warning",
  connected: "text-success",
  degraded: "text-warning",
  failed: "text-danger",
};

const PARTICIPANT_ROLE_LABEL: Record<string, string> = {
  Host: "Anfitrião",
  Guest: "Apoio",
  EndUser: "Pessoa atendida",
};

const PARTICIPANT_STATUS_LABEL: Record<string, string> = {
  Active: "na chamada",
  Invited: "convidado(a)",
  Left: "saiu",
  Declined: "recusou",
  Expired: "convite expirado",
  Removed: "removido(a)",
};

function participantName(participant: SupportCallParticipantDto): string {
  return participant.displayName?.trim() || PARTICIPANT_ROLE_LABEL[participant.role] || "Participante";
}

function inviteHostName(invite: SupportCallDto): string | null {
  const host = invite.participants.find((participant) => participant.role === "Host");
  return host?.displayName?.trim() || null;
}

function chatParticipantName(participant: SupportChatParticipant): string {
  return participant.displayName?.trim() || "Apoio interno";
}

function viewErrorFromUnknown(error: unknown): SupportCallViewError {
  if (error instanceof Error) {
    const candidate = error as Error & { code?: unknown };
    return {
      code: typeof candidate.code === "string" ? candidate.code : undefined,
      message: error.message || "Não foi possível concluir a operação da chamada.",
    };
  }
  return { message: "Não foi possível concluir a operação da chamada." };
}

export interface SupportCallControlsViewProps {
  state: SupportCallSessionState;
  pendingInvites: readonly SupportCallDto[];
  chatParticipants: readonly SupportChatParticipant[];
  currentUserId: string | null;
  conversationActive: boolean;
  isOwner: boolean;
  canManage: boolean;
  error: SupportCallViewError | null;
  onDismissError: () => void;
  onStartCall: () => void;
  onJoinCall: (callId: string) => void;
  onLeaveCall: () => void;
  onEndCall: () => void;
  onInviteGuest: (userId: string) => void;
  onToggleMicrophone: () => void;
  onToggleCamera: () => void;
  /** Só será ligado quando o backend passar a oferecer recusa de convite pelo console. */
  onDeclineInvite?: (callId: string) => void;
}

/**
 * Violação de convite ainda não refletida no snapshot (por exemplo, logo após
 * o polling de convites responder antes do GET da chamada). A lista some quando
 * o controlador assume o mesmo convite, evitando dois botões "Entrar".
 */
export function SupportCallPendingInvitesList({
  invites,
  onJoinCall,
  onDeclineInvite,
  busy = false,
}: {
  invites: readonly SupportCallDto[];
  onJoinCall: (callId: string) => void;
  onDeclineInvite?: (callId: string) => void;
  busy?: boolean;
}) {
  if (invites.length === 0) return null;
  return (
    <section
      aria-label="Convites pendentes de chamada"
      className="rounded-xl border border-primary/35 bg-primary/5 px-3 py-2"
    >
      <p className="text-xs font-semibold text-foreground">Convite para chamada de suporte</p>
      <ul className="mt-1.5 space-y-1.5">
        {invites.map((invite) => {
          const host = inviteHostName(invite);
          return (
            <li key={invite.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-muted">
                {host ? `${host} convidou você` : "Você foi convidado"} para entrar nesta chamada.
              </span>
              <span className="flex shrink-0 flex-wrap items-center gap-1.5">
                <Button size="sm" onClick={() => onJoinCall(invite.id)} disabled={busy}>
                  Entrar na chamada
                </Button>
                {onDeclineInvite && (
                  <Button size="sm" variant="ghost" onClick={() => onDeclineInvite(invite.id)} disabled={busy}>
                    Recusar
                  </Button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function SupportCallControlsView({
  state,
  pendingInvites,
  chatParticipants,
  currentUserId,
  conversationActive,
  isOwner,
  canManage,
  error,
  onDismissError,
  onStartCall,
  onJoinCall,
  onLeaveCall,
  onEndCall,
  onInviteGuest,
  onToggleMicrophone,
  onToggleCamera,
  onDeclineInvite,
}: SupportCallControlsViewProps) {
  const call = state.call;
  const local = state.local;
  const busy = state.busy !== null || state.connection === "joining";
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteUserId, setInviteUserId] = useState("");
  const [confirmEnd, setConfirmEnd] = useState(false);

  useEffect(() => {
    setInviteOpen(false);
    setInviteUserId("");
    setConfirmEnd(false);
  }, [call?.id, local?.participantId]);

  const visibleCallParticipants = useMemo(
    () =>
      (call?.participants ?? []).filter(
        (participant) => participant.status === "Active" || participant.status === "Invited",
      ),
    [call?.participants],
  );

  const eligibleCollaborators = useMemo(() => {
    const occupied = new Set(
      (call?.participants ?? [])
        .filter((participant) => participant.status === "Active" || participant.status === "Invited")
        .map((participant) => participant.userId?.toLowerCase())
        .filter((value): value is string => Boolean(value)),
    );
    const self = currentUserId?.toLowerCase();
    return chatParticipants.filter(
      (participant) =>
        participant.role === "Collaborator" &&
        participant.status === "Active" &&
        participant.userId.toLowerCase() !== self &&
        !occupied.has(participant.userId.toLowerCase()),
    );
  }, [call?.participants, chatParticipants, currentUserId]);

  const selectedInviteUserId = eligibleCollaborators.some(
    (participant) => participant.userId === inviteUserId,
  )
    ? inviteUserId
    : (eligibleCollaborators[0]?.userId ?? "");

  const canOfferStart =
    conversationActive && isOwner && canManage && (state.phase === "idle" || state.phase === "ended");
  const isHost = local?.role === "Host";
  const currentInvite = call ? pendingInvites.find((invite) => invite.id === call.id) : undefined;
  // O convite da chamada corrente já tem sua própria ação "Entrar" abaixo.
  const otherInvites = pendingInvites.filter((invite) => invite.id !== call?.id);

  const errorBanner = error ? (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-xl border border-danger/40 bg-danger/5 px-3 py-2 text-xs text-danger"
    >
      <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{error.message}</p>
        {error.code && <p className="mt-0.5 text-[10px] opacity-80">Código: {error.code}</p>}
      </div>
      <button
        type="button"
        onClick={onDismissError}
        aria-label="Fechar aviso de erro da chamada"
        className="shrink-0 rounded-lg px-1.5 py-0.5 text-[11px] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/50"
      >
        Fechar
      </button>
    </div>
  ) : null;

  const participantsList = visibleCallParticipants.length > 0 && (
    <ul
      aria-label="Participantes da chamada"
      className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted"
    >
      {visibleCallParticipants.map((participant) => {
        const self = participant.id === local?.participantId || participant.id === state.me?.id;
        return (
          <li
            key={participant.id}
            className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5"
          >
            <span className="font-medium text-foreground">
              {participantName(participant)}
              {self ? " (você)" : ""}
            </span>
            <span className="text-muted">
              · {PARTICIPANT_ROLE_LABEL[participant.role] ?? participant.role} ·{" "}
              {PARTICIPANT_STATUS_LABEL[participant.status] ?? participant.status}
            </span>
          </li>
        );
      })}
    </ul>
  );

  const idleStart = canOfferStart ? (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-light/50 px-3 py-2">
      <div className="flex min-w-0 items-center gap-2">
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Icon name="videocam" className="h-4 w-4" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-foreground">Chamada de voz</p>
          <p className="text-[11px] text-muted">
            {state.phase === "ended"
              ? "A chamada anterior terminou. Inicie outra quando precisar."
              : "Fale com a pessoa atendida sem sair do chat. O microfone só será pedido ao ligar."}
          </p>
        </div>
      </div>
      <Button
        size="sm"
        onClick={onStartCall}
        disabled={busy}
        loading={state.busy === "start"}
      >
        Ligar
      </Button>
    </div>
  ) : null;

  const ringing = state.phase === "ringing" ? (
    <div className="rounded-xl border border-primary/35 bg-primary/5 px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
            <Icon name="videocam" className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <p role="status" className="text-xs font-semibold text-foreground">
              Chamando a pessoa atendida…
            </p>
            <p className="text-[11px] text-muted">
              O computador dela está tocando. A chamada começa quando aceitar.
            </p>
          </div>
        </div>
        {isOwner && canManage && (
          <Button
            size="sm"
            variant="danger"
            onClick={onEndCall}
            disabled={busy}
            loading={state.busy === "end"}
          >
            Cancelar chamada
          </Button>
        )}
      </div>
      <div className="mt-2">{participantsList}</div>
    </div>
  ) : null;

  let activeCall = null as React.ReactNode;

  if (state.phase === "active" && call) {
    if (local) {
      activeCall = (
        <div className="rounded-xl border border-border bg-surface-light/50 px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <p className="text-xs font-semibold text-foreground">Chamada em andamento</p>
                <span role="status" className={"text-[11px] font-medium " + CONNECTION_CLASS[state.connection]}>
                  {CONNECTION_LABEL[state.connection]}
                </span>
              </div>
              <p className="text-[11px] text-muted">
                {isHost ? "Você é o anfitrião desta chamada." : "Você está participando como apoio."}
              </p>
              {state.transport !== "connected" && (
                <p className="mt-0.5 text-[11px] text-warning">Reconectando a sinalização da chamada…</p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                variant="secondary"
                onClick={onToggleMicrophone}
                disabled={busy || !state.media.hasAudioTrack}
                aria-label={state.media.audioMuted ? "Ativar microfone" : "Silenciar microfone"}
                title={!state.media.hasAudioTrack ? "Microfone indisponível" : undefined}
              >
                {state.media.audioMuted ? "Ativar microfone" : "Silenciar microfone"}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={onToggleCamera}
                disabled={busy}
                aria-label={
                  state.media.hasVideoTrack
                    ? state.media.videoMuted
                      ? "Retomar câmera"
                      : "Desligar câmera"
                    : "Ligar câmera"
                }
              >
                {state.media.hasVideoTrack
                  ? state.media.videoMuted
                    ? "Retomar câmera"
                    : "Desligar câmera"
                  : "Ligar câmera"}
              </Button>
              {isHost && eligibleCollaborators.length > 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  aria-expanded={inviteOpen}
                  onClick={() => setInviteOpen((open) => !open)}
                >
                  <Icon name="person_add" className="h-3.5 w-3.5" aria-hidden /> Convidar para a chamada
                </Button>
              )}
              {isHost ? (
                confirmEnd ? null : (
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => setConfirmEnd(true)}
                    disabled={busy}
                  >
                    Encerrar chamada
                  </Button>
                )
              ) : (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={onLeaveCall}
                  disabled={busy}
                  loading={state.busy === "leave"}
                >
                  Sair da chamada
                </Button>
              )}
            </div>
          </div>

          <div className="mt-2">{participantsList}</div>

          {isHost && inviteOpen && (
            <div className="mt-2 flex flex-wrap items-end gap-2 rounded-lg border border-border bg-surface px-2.5 py-2">
              <label className="flex min-w-[190px] flex-1 flex-col gap-1 text-[11px] text-muted">
                Apoio ativo para convidar
                <select
                  aria-label="Colaborador ativo para convidar para a chamada"
                  value={selectedInviteUserId}
                  onChange={(event) => setInviteUserId(event.target.value)}
                  disabled={busy}
                  className="rounded-lg border border-border bg-surface px-2 py-1 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                >
                  {eligibleCollaborators.map((participant) => (
                    <option key={participant.id} value={participant.userId}>
                      {chatParticipantName(participant)}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                size="sm"
                onClick={() => {
                  if (!selectedInviteUserId) return;
                  onInviteGuest(selectedInviteUserId);
                  setInviteOpen(false);
                  setInviteUserId("");
                }}
                disabled={busy || !selectedInviteUserId}
                loading={state.busy === "invite"}
              >
                Enviar convite
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setInviteOpen(false)} disabled={busy}>
                Cancelar
              </Button>
            </div>
          )}

          {isHost && eligibleCollaborators.length === 0 && visibleCallParticipants.length > 0 && (
            <p className="mt-1.5 text-[11px] text-muted">Nenhum apoio ativo disponível para convidar.</p>
          )}

          {isHost && confirmEnd && (
            <div
              role="group"
              aria-label="Confirmar encerramento da chamada"
              className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger/30 bg-danger/5 px-2.5 py-2"
            >
              <p className="text-[11px] text-foreground">Encerrar a chamada para todos os participantes?</p>
              <span className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    setConfirmEnd(false);
                    onEndCall();
                  }}
                  disabled={busy}
                  loading={state.busy === "end"}
                >
                  Encerrar para todos
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmEnd(false)} disabled={busy}>
                  Voltar
                </Button>
              </span>
            </div>
          )}
        </div>
      );
    } else {
      const joinAllowed = canManage && (state.canJoin || isOwner || Boolean(currentInvite));
      const hostName = currentInvite ? inviteHostName(currentInvite) : null;
      activeCall = joinAllowed ? (
        <div className="rounded-xl border border-primary/35 bg-primary/5 px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p role="status" className="text-xs font-semibold text-foreground">
                {currentInvite
                  ? hostName
                    ? `${hostName} convidou você para a chamada`
                    : "Você foi convidado para a chamada"
                  : isOwner
                    ? "A chamada foi aceita"
                    : "Chamada de suporte ativa"}
              </p>
              <p className="text-[11px] text-muted">
                {state.busy === "join" || state.connection === "joining"
                  ? "Conectando sua entrada na chamada…"
                  : currentInvite
                    ? "Entre para falar com o suporte. Seu microfone só será usado ao entrar."
                    : "Entre para participar da chamada de voz com o suporte."}
              </p>
              {state.transport !== "connected" && state.transport !== "disconnected" && (
                <p className="mt-0.5 text-[11px] text-warning">Preparando a sinalização da chamada…</p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {joinAllowed && (
                <Button
                  size="sm"
                  onClick={() => onJoinCall(call.id)}
                  disabled={busy}
                  loading={state.busy === "join"}
                >
                  Entrar na chamada
                </Button>
              )}
              {currentInvite && onDeclineInvite && (
                <Button size="sm" variant="ghost" onClick={() => onDeclineInvite(call.id)} disabled={busy}>
                  Recusar
                </Button>
              )}
              {isOwner && canManage && (
                <Button size="sm" variant="danger" onClick={onEndCall} disabled={busy} loading={state.busy === "end"}>
                  Encerrar chamada
                </Button>
              )}
            </div>
          </div>
          <div className="mt-2">{participantsList}</div>
        </div>
      ) : null;
    }
  }

  const hasContent =
    Boolean(errorBanner) ||
    otherInvites.length > 0 ||
    Boolean(idleStart) ||
    Boolean(ringing) ||
    Boolean(activeCall);
  if (!hasContent) return null;

  return (
    <section aria-label="Chamada de suporte" className="space-y-2">
      {errorBanner}
      <SupportCallPendingInvitesList
        invites={otherInvites}
        onJoinCall={onJoinCall}
        onDeclineInvite={onDeclineInvite}
        busy={busy}
      />
      {idleStart}
      {ringing}
      {activeCall}
    </section>
  );
}

export interface SupportCallControlsProps {
  session: SupportCallSession | null;
  state: SupportCallSessionState | null;
  pendingInvites?: readonly SupportCallDto[];
  chatParticipants?: readonly SupportChatParticipant[];
  currentUserId: string | null;
  conversationActive: boolean;
  isOwner: boolean;
  canManage: boolean;
}

/**
 * Container: liga o snapshot do SupportCallSession (via useSupportCall no hook
 * dono) às ações do controlador. Erros rejeitados também viram alerta local,
 * porque um clique pode falhar antes de o snapshot ser atualizado.
 */
export function SupportCallControls({
  session,
  state,
  pendingInvites = [],
  chatParticipants = [],
  currentUserId,
  conversationActive,
  isOwner,
  canManage,
}: SupportCallControlsProps) {
  const [actionError, setActionError] = useState<SupportCallViewError | null>(null);
  const callId = state?.call?.id;

  useEffect(() => {
    setActionError(null);
  }, [callId]);

  if (!session || !state) return null;

  const execute = (action: () => void | Promise<unknown>) => {
    setActionError(null);
    try {
      const result = action();
      if (result && typeof (result as Promise<unknown>).then === "function") {
        void (result as Promise<unknown>).catch((error: unknown) => {
          setActionError(viewErrorFromUnknown(error));
        });
      }
    } catch (error) {
      setActionError(viewErrorFromUnknown(error));
    }
  };

  return (
    <SupportCallControlsView
      state={state}
      pendingInvites={pendingInvites}
      chatParticipants={chatParticipants}
      currentUserId={currentUserId}
      conversationActive={conversationActive}
      isOwner={isOwner}
      canManage={canManage}
      error={actionError ?? state.error}
      onDismissError={() => {
        setActionError(null);
        session.clearError();
      }}
      onStartCall={() => execute(() => session.startCall())}
      onJoinCall={(id) => execute(() => session.joinCall(id))}
      onLeaveCall={() => execute(() => session.leaveCall())}
      onEndCall={() => execute(() => session.endCall())}
      onInviteGuest={(userId) => execute(() => session.inviteGuest(userId))}
      onToggleMicrophone={() => {
        execute(() => session.setAudioMuted(!state.media.audioMuted));
      }}
      onToggleCamera={() => {
        if (!state.media.hasVideoTrack) {
          if (state.media.videoMuted) session.setVideoMuted(false);
          execute(() => session.enableCamera());
        } else if (state.media.videoMuted) {
          execute(() => session.setVideoMuted(false));
        } else {
          execute(() => session.disableCamera());
        }
      }}
    />
  );
}
