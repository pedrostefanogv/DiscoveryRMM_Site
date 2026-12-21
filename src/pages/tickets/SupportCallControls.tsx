import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { SupportChatParticipant } from "@/api/support-chat";
import type { SupportCallDto, SupportCallParticipantDto } from "@/api/support-calls";
import { Button, Icon } from "@/components/ui";
import {
  listSupportCallMediaDevices,
  type SupportCallMediaDevice,
  type SupportCallSessionState,
} from "@/modules/support-call";
import { SupportHeaderPopover } from "./SupportHeaderPopover";
import { describeSupportCallIndicator } from "./SupportCallIndicator";

// ─────────────────────────────────────────────────────────────────────────────
// Controles de chamada no layout compacto do chat.
//
// - Ligar: botão discreto no cabeçalho (SupportCallHeaderAction), só com
//   capabilities.callAvailable + papel/permissão.
// - Chamada ativa: UMA faixa de 48px (mudo, câmera, detalhes). Participantes,
//   convite de apoio e confirmação de encerrar ficam no popover de detalhes.
// - Sem card idle e sem painel de vídeo: os vídeos são overlay à parte.
//
// A API é a autoridade. Esconder um botão é só apresentação.
// ─────────────────────────────────────────────────────────────────────────────

export interface SupportCallViewError {
  code?: string;
  message: string;
  /** Falha veio de uma tentativa de ligar a câmera: oferecer retry pela UI. */
  retryCamera?: boolean;
}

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

const HUMAN_ERROR: Record<string, string> = {
  webrtc_disabled: "O WebRTC está desligado neste escopo. O chat de texto continua funcionando.",
  calls_disabled: "As chamadas estão desativadas neste escopo. O chat de texto continua funcionando.",
  emergency_disabled: "As chamadas foram suspensas temporariamente.",
  call_ended: "Esta chamada já foi encerrada.",
  call_not_active: "Esta chamada não está mais ativa.",
  call_not_found: "Esta chamada não está mais disponível.",
  call_concurrency: "Outra chamada acabou de ser aberta nesta conversa.",
  not_owner: "Somente o responsável pela conversa pode fazer isso.",
  not_host: "Somente o anfitrião da chamada pode fazer isso.",
  not_participant: "Você não participa mais desta chamada.",
  lease_expired: "Sua entrada na chamada expirou. Entre novamente.",
  stale_generation: "A chamada foi atualizada em outra janela. Tente novamente.",
  target_required: "Escolha um colaborador ativo para convidar.",
  nats_url_missing: "A sinalização da chamada não está configurada neste servidor.",
  media_failed:
    "Não foi possível acessar a câmera ou o microfone. O dispositivo pode estar em uso por outro aplicativo — feche-o e tente novamente.",
  media_denied:
    "O navegador não permitiu acessar a câmera ou o microfone. Verifique a permissão do site e tente novamente.",
  media_unavailable: "Este navegador não oferece captura de câmera/microfone.",
  media_track_missing: "O dispositivo não entregou uma câmera/microfone utilizável. Tente novamente.",
};

const BAR_CLASS =
  "flex min-h-12 min-w-0 items-center gap-2 rounded-xl border px-2 py-1";
const ICON_BUTTON_CLASS =
  "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:cursor-not-allowed disabled:opacity-40";
const HANGUP_BUTTON_CLASS =
  "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-danger/30 bg-danger/15 text-danger transition-colors hover:bg-danger/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/60 disabled:cursor-not-allowed disabled:opacity-40";

function formatCallDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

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

/**
 * Texto principal e código técnico separados: o usuário lê primeiro a frase
 * humana; o código só aparece num <details> opcional (nunca como mensagem).
 */
// eslint-disable-next-line react-refresh/only-export-components
export function supportCallErrorPresentation(error: SupportCallViewError): {
  message: string;
  detailCode: string | null;
} {
  const code = error.code?.trim() || null;
  const raw = error.message?.trim() || "";
  const mapped = code ? HUMAN_ERROR[code] : undefined;
  const rawIsCode = Boolean(code && raw.toLowerCase() === code.toLowerCase());
  return {
    message: mapped ?? (raw && !rawIsCode ? raw : "Não foi possível concluir a ação da chamada."),
    detailCode: code,
  };
}

function MicrophoneGlyph({ muted }: { muted: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" aria-hidden="true">
      <rect x="6" y="1.8" width="4" height="7" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M3.8 7.4a4.2 4.2 0 0 0 8.4 0M8 11.6V14M5.5 14h5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      {muted && <path d="M2 2l12 12" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />}
    </svg>
  );
}

function CameraGlyph({ off }: { off: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" aria-hidden="true">
      <rect x="1.8" y="4.2" width="8.2" height="7.6" rx="1.6" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 7.2l4-2.2v6l-4-2.2z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      {off && <path d="M2 2l12 12" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />}
    </svg>
  );
}

function HangupGlyph() {
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" aria-hidden="true">
      <path
        d="M2.2 10.2c1.6-1.4 3.6-2.1 5.8-2.1s4.2.7 5.8 2.1c.3.3.3.8 0 1.1l-1.1 1.1c-.3.3-.8.3-1.1 0l-1.3-1.1c-.2-.2-.4-.3-.7-.3H6.4c-.3 0-.5.1-.7.3l-1.3 1.1c-.3.3-.8.3-1.1 0l-1.1-1.1c-.3-.3-.3-.8 0-1.1z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export interface SupportCallHeaderActionProps {
  state: SupportCallSessionState | null;
  conversationActive: boolean;
  isOwner: boolean;
  canManage: boolean;
  onStartCall: () => void;
  /** Variante só-ícone para a barra do compositor (ao lado de Enviar). */
  compact?: boolean;
}

/** Botão Ligar. Some quando o gate efetivo ou o papel não permite. */
export function SupportCallHeaderAction({
  state,
  conversationActive,
  isOwner,
  canManage,
  onStartCall,
  compact = false,
}: SupportCallHeaderActionProps) {
  const canOfferStart =
    state !== null &&
    conversationActive &&
    isOwner &&
    canManage &&
    state.capabilities?.callAvailable === true &&
    (state.phase === "idle" || state.phase === "ended");
  if (!canOfferStart || !state) return null;

  if (compact) {
    return (
      <button
        type="button"
        onClick={onStartCall}
        disabled={state.busy !== null}
        aria-label="Ligar para a pessoa atendida"
        aria-busy={state.busy === "start" || undefined}
        title="Iniciar chamada de voz/vídeo. O microfone só será pedido ao ligar."
        data-testid="support-call-start-compact"
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-success/40 bg-success/10 text-success transition-all hover:bg-success/20 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/50 disabled:cursor-not-allowed disabled:opacity-45"
      >
        <Icon name={state.busy === "start" ? "progress_activity" : "videocam"} className={"h-4 w-4" + (state.busy === "start" ? " animate-spin" : "")} aria-hidden />
      </button>
    );
  }

  return (
    <Button
      size="sm"
      onClick={onStartCall}
      disabled={state.busy !== null}
      loading={state.busy === "start"}
      aria-label="Ligar para a pessoa atendida"
      title="Ligar para a pessoa atendida. O microfone só será pedido ao ligar."
      className="!min-h-0 !min-w-0 rounded-lg px-2.5 py-1 text-xs"
    >
      <Icon name="videocam" className="h-3.5 w-3.5" aria-hidden /> Ligar
    </Button>
  );
}

/** Faixa compacta de convites de OUTRAS chamadas da mesma sessão. */
export function SupportCallPendingInvitesList({
  invites,
  available,
  onJoinCall,
  onDeclineInvite,
  busy = false,
}: {
  invites: readonly SupportCallDto[];
  available: boolean;
  onJoinCall: (callId: string) => void;
  onDeclineInvite?: (callId: string) => void;
  busy?: boolean;
}) {
  if (!available || invites.length === 0) return null;
  return (
    <section aria-label="Convites pendentes de chamada" className="flex flex-col gap-1.5">
      {invites.map((invite) => {
        const host = inviteHostName(invite);
        return (
          <div
            key={invite.id}
            data-testid="support-call-invite-bar"
            className={`${BAR_CLASS} border-primary/35 bg-primary/5`}
          >
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
              <Icon name="videocam" className="h-4 w-4" aria-hidden />
            </span>
            <p className="min-w-0 flex-1 truncate text-xs text-foreground" title={host ? `${host} convidou você` : "Você foi convidado"}>
              <span className="font-medium">Convite de chamada</span>
              <span className="text-muted"> · {host ? `${host} convidou você` : "você foi convidado"}</span>
            </p>
            <Button
              size="sm"
              onClick={() => onJoinCall(invite.id)}
              disabled={busy}
              aria-label="Entrar na chamada"
              className="!min-h-10 !min-w-0 px-3 py-1 text-xs"
            >
              Entrar
            </Button>
            {onDeclineInvite && (
              <button
                type="button"
                onClick={() => onDeclineInvite(invite.id)}
                disabled={busy}
                className="h-10 shrink-0 rounded-lg px-2 text-[11px] text-muted underline-offset-2 hover:text-foreground hover:underline disabled:opacity-40"
              >
                Recusar
              </button>
            )}
          </div>
        );
      })}
    </section>
  );
}

export interface SupportCallControlsViewProps {
  state: SupportCallSessionState;
  pendingInvites: readonly SupportCallDto[];
  chatParticipants: readonly SupportChatParticipant[];
  currentUserId: string | null;
  isOwner: boolean;
  canManage: boolean;
  error: SupportCallViewError | null;
  onDismissError: () => void;
  onJoinCall: (callId: string) => void;
  onLeaveCall: () => void;
  onEndCall: () => void;
  onInviteGuest: (userId: string) => void;
  onToggleMicrophone: () => void;
  onToggleCamera: () => void;
  onReconnect?: () => void;
  onSelectAudioDevice?: (deviceId: string | null) => void;
  onSelectVideoDevice?: (deviceId: string | null) => void;
  /** Só será ligado quando o backend passar a oferecer recusa pelo console. */
  onDeclineInvite?: (callId: string) => void;
}

export function SupportCallControlsView({
  state,
  pendingInvites,
  chatParticipants,
  currentUserId,
  isOwner,
  canManage,
  error,
  onDismissError,
  onJoinCall,
  onLeaveCall,
  onEndCall,
  onInviteGuest,
  onToggleMicrophone,
  onToggleCamera,
  onReconnect,
  onSelectAudioDevice,
  onSelectVideoDevice,
  onDeclineInvite,
}: SupportCallControlsViewProps) {
  const call = state.call;
  const local = state.local;
  const busy = state.busy !== null || state.connection === "joining";
  const capabilityAvailable = state.capabilities?.callAvailable === true;
  const isHost = local?.role === "Host";
  const currentInvite = call ? pendingInvites.find((invite) => invite.id === call.id) : undefined;
  const otherInvites = pendingInvites.filter((invite) => invite.id !== call?.id);
  const availableForJoin = capabilityAvailable && canManage;
  const joinAllowed =
    availableForJoin && (state.canJoin || isOwner || Boolean(currentInvite));
  const canSeeActiveWithoutLocal =
    canManage && (state.canJoin || isOwner || Boolean(currentInvite));
  const canEnd = canManage && (local ? isHost : isOwner);

  // O gatilho de detalhes vive em três faixas diferentes (ringing, chamada
  // ativa com local e chamada ativa aguardando entrada). Se a fase ou a
  // condição que o hospeda mudar, o popover não pode continuar aberto.
  const detailsHostKind = !call
    ? "none"
    : state.phase === "ringing"
      ? "ringing"
      : state.phase === "active"
        ? local
          ? "joined"
          : canSeeActiveWithoutLocal
            ? "waiting"
            : "none"
        : "none";
  const detailsHostKey = [
    state.phase,
    detailsHostKind,
    call?.id ?? "",
    local?.participantId ?? "",
    local?.role ?? "",
  ].join("|");

  const [detailsOpenForKey, setDetailsOpenForKey] = useState<string | null>(null);
  const [inviteUserId, setInviteUserId] = useState("");
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [mediaDevices, setMediaDevices] = useState<SupportCallMediaDevice[]>([]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const detailsOpen = detailsOpenForKey === detailsHostKey;
  const detailsTriggerRef = useRef<HTMLButtonElement | null>(null);
  const detailsPanelId = `support-call-details-${useId().replace(/:/g, "")}`;

  useEffect(() => {
    setDetailsOpenForKey(null);
    setInviteUserId("");
    setConfirmEnd(false);
  }, [detailsHostKey]);

  const callStartIso = call?.startedAt ?? call?.acceptedAt ?? call?.createdAt ?? null;
  const isJoinedActive = state.phase === "active" && local !== null;
  useEffect(() => {
    if (!isJoinedActive) {
      setElapsedSeconds(0);
      return;
    }
    const parsed = callStartIso ? Date.parse(callStartIso) : Number.NaN;
    const baseMs = Number.isFinite(parsed) ? parsed : Date.now();
    const sync = () => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - baseMs) / 1000)));
    };
    sync();
    const timer = window.setInterval(sync, 1000);
    return () => window.clearInterval(timer);
  }, [isJoinedActive, callStartIso, call?.id]);

  const canSelectDevices = Boolean(local && (onSelectAudioDevice || onSelectVideoDevice));
  useEffect(() => {
    if (!detailsOpen || !canSelectDevices) return;
    let cancelled = false;
    void listSupportCallMediaDevices()
      .then((devices) => {
        if (!cancelled) setMediaDevices(devices);
      })
      .catch(() => {
        if (!cancelled) setMediaDevices([]);
      });
    return () => {
      cancelled = true;
    };
  }, [detailsOpen, canSelectDevices]);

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

  const errorPresentation = error ? supportCallErrorPresentation(error) : null;
  const errorLine = error && errorPresentation ? (
    <div
      role="alert"
      className="flex min-h-8 items-center gap-2 rounded-lg border border-danger/35 bg-danger/5 px-2 py-1 text-[11px] text-danger"
    >
      <Icon name="warning" className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1 break-words font-medium" title={errorPresentation.message}>
        {errorPresentation.message}
      </p>
      {error.retryCamera && (
        <Button
          size="sm"
          variant="secondary"
          onClick={onToggleCamera}
          disabled={busy}
          aria-label="Tentar ligar a câmera novamente"
          className="!min-h-6 !min-w-0 shrink-0 px-2 py-0.5 text-[11px]"
        >
          Tentar novamente
        </Button>
      )}
      {errorPresentation.detailCode && (
        <details className="shrink-0 text-[10px]">
          <summary className="cursor-pointer rounded px-1 text-muted underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/50">
            Detalhes
          </summary>
          <span className="ml-1 font-mono text-muted">Código: {errorPresentation.detailCode}</span>
        </details>
      )}
      <button
        type="button"
        onClick={onDismissError}
        aria-label="Fechar aviso de erro da chamada"
        title="Fechar aviso"
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-danger transition-colors hover:bg-danger/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/50"
      >
        <Icon name="close" className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  ) : null;

  const participantsList = visibleCallParticipants.length > 0 && (
    <ul aria-label="Participantes da chamada" className="flex flex-wrap items-center gap-1 text-[11px] text-muted">
      {visibleCallParticipants.map((participant) => {
        const self = participant.id === local?.participantId || participant.id === state.me?.id;
        return (
          <li
            key={participant.id}
            className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-light px-2 py-0.5"
          >
            <span className="font-medium text-foreground">
              {participantName(participant)}
              {self ? " (você)" : ""}
            </span>
            <span>
              · {PARTICIPANT_ROLE_LABEL[participant.role] ?? participant.role} ·{" "}
              {PARTICIPANT_STATUS_LABEL[participant.status] ?? participant.status}
            </span>
          </li>
        );
      })}
    </ul>
  );

  const closeDetailsAndFocus = () => {
    setDetailsOpenForKey(null);
    window.requestAnimationFrame(() => detailsTriggerRef.current?.focus());
  };

  const invitePanel = isHost && state.phase === "active" && local ? (
    <div className="rounded-lg border border-border bg-surface-light/60 p-2.5">
      <p className="text-[11px] font-medium text-foreground">Convidar apoio para a chamada</p>
      {state.capabilities == null ? (
        <p className="mt-1 text-[11px] text-muted">
          Não foi possível verificar a disponibilidade dos convites agora.
        </p>
      ) : !capabilityAvailable ? (
        <p className="mt-1 text-[11px] text-muted">Novos convites estão indisponíveis pela política atual.</p>
      ) : eligibleCollaborators.length === 0 ? (
        <p className="mt-1 text-[11px] text-muted">Nenhum apoio ativo disponível para convidar.</p>
      ) : (
        <div className="mt-1.5 flex flex-wrap items-end gap-1.5">
          <label className="flex min-w-[170px] flex-1 flex-col gap-1 text-[11px] text-muted">
            Apoio ativo para convidar
            <select
              aria-label="Colaborador ativo para convidar para a chamada"
              value={selectedInviteUserId}
              onChange={(event) => setInviteUserId(event.target.value)}
              disabled={busy}
              className="h-8 rounded-lg border border-border bg-surface px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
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
              setInviteUserId("");
              closeDetailsAndFocus();
            }}
            disabled={busy || !selectedInviteUserId}
            loading={state.busy === "invite"}
            className="!min-h-8 !min-w-0 px-2.5 py-1 text-xs"
          >
            Enviar convite
          </Button>
        </div>
      )}
    </div>
  ) : null;

  const audioDevices = useMemo(
    () => mediaDevices.filter((device) => device.kind === "audioinput"),
    [mediaDevices],
  );
  const videoDevices = useMemo(
    () => mediaDevices.filter((device) => device.kind === "videoinput"),
    [mediaDevices],
  );

  const devicesPanel =
    canSelectDevices && (audioDevices.length > 0 || videoDevices.length > 0) ? (
      <div className="space-y-2 rounded-lg border border-border bg-surface-light/60 p-2.5">
        <p className="text-[11px] font-medium text-foreground">Dispositivos</p>
        {onSelectAudioDevice && audioDevices.length > 0 && (
          <label className="flex flex-col gap-1 text-[11px] text-muted">
            Microfone
            <select
              aria-label="Selecionar microfone"
              value={state.media.audioDeviceId ?? ""}
              onChange={(event) => onSelectAudioDevice(event.target.value || null)}
              disabled={busy}
              className="h-8 rounded-lg border border-border bg-surface px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            >
              <option value="">Padrão do sistema</option>
              {audioDevices.map((device, index) => (
                <option key={device.deviceId || `mic-${index}`} value={device.deviceId}>
                  {device.label || `Microfone ${index + 1}`}
                </option>
              ))}
            </select>
          </label>
        )}
        {onSelectVideoDevice && videoDevices.length > 0 && (
          <label className="flex flex-col gap-1 text-[11px] text-muted">
            Câmera
            <select
              aria-label="Selecionar câmera"
              value={state.media.videoDeviceId ?? ""}
              onChange={(event) => onSelectVideoDevice(event.target.value || null)}
              disabled={busy}
              className="h-8 rounded-lg border border-border bg-surface px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            >
              <option value="">Padrão do sistema</option>
              {videoDevices.map((device, index) => (
                <option key={device.deviceId || `cam-${index}`} value={device.deviceId}>
                  {device.label || `Câmera ${index + 1}`}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    ) : null;

  const activeActions = state.phase === "active" ? (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {canEnd && !confirmEnd && (
          <Button
            size="sm"
            variant="danger"
            onClick={() => setConfirmEnd(true)}
            disabled={busy}
            className="!min-h-8 !min-w-0 px-2.5 py-1 text-xs"
          >
            Encerrar chamada
          </Button>
        )}
        {local && (
          <Button
            size="sm"
            variant={isHost ? "ghost" : "danger"}
            onClick={() => {
              setDetailsOpenForKey(null);
              onLeaveCall();
            }}
            disabled={busy}
            loading={state.busy === "leave"}
            className="!min-h-8 !min-w-0 px-2.5 py-1 text-xs"
          >
            Sair da chamada
          </Button>
        )}
      </div>
      {canEnd && confirmEnd && (
        <div
          role="group"
          aria-label="Confirmar encerramento da chamada"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger/30 bg-danger/5 px-2.5 py-2"
        >
          <p className="text-[11px] text-foreground">Encerrar a chamada para todos os participantes?</p>
          <span className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                setConfirmEnd(false);
                setDetailsOpenForKey(null);
                onEndCall();
              }}
              disabled={busy}
              loading={state.busy === "end"}
              className="!min-h-8 !min-w-0 px-2.5 py-1 text-xs"
            >
              Encerrar para todos
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setConfirmEnd(false)}
              disabled={busy}
              className="!min-h-8 !min-w-0 px-2.5 py-1 text-xs"
            >
              Voltar
            </Button>
          </span>
        </div>
      )}
      {!local && currentInvite && onDeclineInvite && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onDeclineInvite(call?.id ?? currentInvite.id)}
          disabled={busy}
          className="!min-h-8 !min-w-0 px-2.5 py-1 text-xs"
        >
          Recusar convite
        </Button>
      )}
    </div>
  ) : null;

  const ringingActions = state.phase === "ringing" && isOwner && canManage ? (
    <Button
      size="sm"
      variant="danger"
      onClick={onEndCall}
      disabled={busy}
      loading={state.busy === "end"}
      className="!min-h-8 !min-w-0 px-2.5 py-1 text-xs"
    >
      Cancelar chamada
    </Button>
  ) : null;

  const detailsContent = (
    <div className="space-y-3 bg-surface p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-foreground">Detalhes da chamada</p>
          <p className="mt-0.5 text-[11px] text-muted">
            {state.phase === "ringing"
              ? "Aguardando a pessoa atendida aceitar."
              : local
                ? isHost
                  ? "Você é o anfitrião desta chamada."
                  : "Você está participando como apoio."
                : "Entre para participar desta chamada."}
          </p>
        </div>
        <button
          type="button"
          onClick={closeDetailsAndFocus}
          aria-label="Fechar detalhes da chamada"
          title="Fechar detalhes"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          <Icon name="close" className="h-4 w-4" aria-hidden />
        </button>
      </div>
      {participantsList || <p className="text-[11px] text-muted">Nenhum participante ativo na chamada.</p>}
      {state.phase === "active" ? devicesPanel : null}
      {state.phase === "active" ? invitePanel : null}
      {state.phase === "active" ? activeActions : ringingActions}
    </div>
  );

  const detailsTrigger = (
    <div className="relative flex shrink-0 items-center">
      <button
        ref={detailsTriggerRef}
        type="button"
        data-testid="support-call-details-button"
        aria-haspopup="dialog"
        aria-expanded={detailsOpen}
        aria-controls={detailsPanelId}
        aria-label="Detalhes da chamada"
        title="Detalhes da chamada"
        onClick={() =>
          setDetailsOpenForKey((current) => (current === detailsHostKey ? null : detailsHostKey))
        }
        className={ICON_BUTTON_CLASS}
      >
        <Icon name={detailsOpen ? "expand_less" : "expand_more"} className="h-4 w-4" aria-hidden />
      </button>
      <SupportHeaderPopover
        id={detailsPanelId}
        open={detailsOpen}
        onClose={() => setDetailsOpenForKey(null)}
        triggerRef={detailsTriggerRef}
        ariaLabel="Detalhes da chamada"
      >
        {detailsContent}
      </SupportHeaderPopover>
    </div>
  );

  const ringingBar =
    state.phase === "ringing" ? (
      <div data-testid="support-call-bar" className={`${BAR_CLASS} border-primary/35 bg-primary/5`}>
        <span className="inline-flex h-8 w-8 shrink-0 animate-pulse items-center justify-center rounded-full bg-primary/15 text-primary">
          <Icon name="videocam" className="h-4 w-4" aria-hidden />
        </span>
        <p className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
          Chamando a pessoa atendida…
        </p>
        <div className="flex shrink-0 items-center gap-1">
          {isOwner && canManage && (
            <button
              type="button"
              data-testid="support-call-cancel"
              onClick={onEndCall}
              disabled={busy}
              aria-label="Cancelar chamada"
              title="Cancelar chamada"
              className={HANGUP_BUTTON_CLASS}
            >
              <HangupGlyph />
            </button>
          )}
          {detailsTrigger}
        </div>
      </div>
    ) : null;

  let activeBar = null as React.ReactNode;
  if (state.phase === "active" && call) {
    const indicator = describeSupportCallIndicator(state);
    if (local) {
      const audioLabel = state.media.audioMuted ? "Ativar microfone" : "Silenciar microfone";
      const cameraOn = state.media.hasVideoTrack && !state.media.videoMuted;
      const cameraLabel = state.media.hasVideoTrack
        ? state.media.videoMuted
          ? "Retomar câmera"
          : "Desligar câmera"
        : "Ligar câmera";
      const needsReconnect =
        (state.connection === "failed" || state.connection === "degraded") && Boolean(onReconnect);
      activeBar = (
        <div data-testid="support-call-bar" className={`${BAR_CLASS} border-border bg-surface-light/50`}>
          <Icon name="videocam" className="h-4 w-4 shrink-0 text-primary" aria-hidden />
          <p className="min-w-0 flex-1 truncate text-xs font-medium text-foreground" title={indicator?.description}>
            Chamada · {indicator?.label ?? "Ativa"}
          </p>
          <span
            aria-live="off"
            data-testid="support-call-duration"
            className="shrink-0 font-mono text-[11px] tabular-nums text-muted"
          >
            {formatCallDuration(elapsedSeconds)}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            {needsReconnect && onReconnect && (
              <Button
                size="sm"
                variant="secondary"
                data-testid="support-call-reconnect"
                onClick={onReconnect}
                disabled={busy}
                className="!min-h-8 !min-w-0 px-2.5 py-1 text-xs"
              >
                Reconectar
              </Button>
            )}
            <button
              type="button"
              data-testid="support-call-mute"
              onClick={onToggleMicrophone}
              disabled={busy || !state.media.hasAudioTrack}
              aria-pressed={state.media.audioMuted}
              aria-label={audioLabel}
              title={!state.media.hasAudioTrack ? "Microfone indisponível" : audioLabel}
              className={
                state.media.audioMuted
                  ? `${ICON_BUTTON_CLASS} border border-danger/30 bg-danger/15 !text-danger hover:bg-danger/25`
                  : ICON_BUTTON_CLASS
              }
            >
              <MicrophoneGlyph muted={state.media.audioMuted} />
            </button>
            <button
              type="button"
              data-testid="support-call-camera"
              onClick={onToggleCamera}
              disabled={busy}
              aria-pressed={cameraOn}
              aria-label={cameraLabel}
              title={cameraLabel}
              className={
                cameraOn
                  ? `${ICON_BUTTON_CLASS} border border-primary/30 bg-primary/15 !text-primary hover:bg-primary/25`
                  : ICON_BUTTON_CLASS
              }
            >
              <CameraGlyph off={!cameraOn} />
            </button>
            <button
              type="button"
              data-testid="support-call-hangup"
              onClick={() => {
                if (isHost) {
                  setConfirmEnd(true);
                  setDetailsOpenForKey(detailsHostKey);
                } else {
                  onLeaveCall();
                }
              }}
              disabled={busy}
              aria-label={isHost ? "Encerrar ou sair da chamada" : "Sair da chamada"}
              title={isHost ? "Encerrar ou sair da chamada" : "Sair da chamada"}
              className={HANGUP_BUTTON_CLASS}
            >
              <HangupGlyph />
            </button>
            {detailsTrigger}
          </div>
        </div>
      );
    } else if (canSeeActiveWithoutLocal) {
      const hostName = currentInvite ? inviteHostName(currentInvite) : null;
      // O Agent pode iniciar a chamada: o Owner/Host nasce como Invited. Não
      // diga 'chamada aceita' nesse caso; ela ainda precisa ser atendida.
      const invitedHost =
        state.me?.role === "Host" && state.me.status === "Invited";
      const activeLabel = hostName
        ? `${hostName} convidou você`
        : invitedHost
          ? "Chamada recebida do usuário — entre para atender"
          : isOwner
            ? "Chamada aceita — entre para participar"
            : "Chamada ativa";
      activeBar = (
        <div data-testid="support-call-bar" className={`${BAR_CLASS} border-primary/35 bg-primary/5`}>
          <Icon name="videocam" className="h-4 w-4 shrink-0 text-primary" aria-hidden />
          <p className="min-w-0 flex-1 truncate text-xs font-medium text-foreground" title={activeLabel}>
            {activeLabel}
          </p>
          <div className="flex shrink-0 items-center gap-1">
            {joinAllowed && (
              <Button
                size="sm"
                onClick={() => onJoinCall(call.id)}
                disabled={busy}
                loading={state.busy === "join"}
                aria-label="Entrar na chamada"
                className="!min-h-10 !min-w-0 px-3 py-1 text-xs"
              >
                Entrar
              </Button>
            )}
            {detailsTrigger}
          </div>
        </div>
      );
    }
  }

  const hasContent = Boolean(errorLine) || Boolean(ringingBar) || Boolean(activeBar) || otherInvites.length > 0;
  if (!hasContent) return null;

  return (
    <section aria-label="Chamada de suporte" className="flex flex-col gap-1.5">
      {errorLine}
      {ringingBar}
      {activeBar}
      <SupportCallPendingInvitesList
        invites={otherInvites}
        available={availableForJoin}
        onJoinCall={onJoinCall}
        onDeclineInvite={onDeclineInvite}
        busy={busy}
      />
    </section>
  );
}
