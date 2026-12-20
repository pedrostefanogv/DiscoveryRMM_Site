import type { SupportCallCapabilitiesDto } from '@/api/support-calls';
import type { SupportCallSessionState } from '@/modules/support-call';

export type SupportCallIndicatorTone = 'success' | 'warning' | 'danger' | 'muted' | 'primary';

export interface SupportCallIndicatorInfo {
  key: string;
  label: string;
  description: string;
  tone: SupportCallIndicatorTone;
}

function sourceLabel(source: string | null | undefined): string {
  switch ((source ?? '').trim().toLowerCase()) {
    case 'global':
      return 'Servidor';
    case 'client':
      return 'Cliente';
    case 'site':
      return 'Site';
    case 'block':
      return 'Bloqueio';
    default: {
      const trimmed = (source ?? '').trim();
      return trimmed || 'Global';
    }
  }
}

/**
 * Traduz o snapshot/`capabilities` para o selo compacto do cabeçalho.
 *
 * REGRA: só existe 'WebRTC conectado' quando há chamada ativa, há entrada local,
 * a malha está com phase 'connected' e ao menos um peer conectado, e a
 * sinalização está conectada. Fora de chamada o rótulo descreve o gate
 * (pronto/desligado/desativado), nunca um estado de conexão.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function describeSupportCallIndicator(
  state: SupportCallSessionState | null | undefined,
  capabilities?: SupportCallCapabilitiesDto | null,
): SupportCallIndicatorInfo | null {
  if (state?.phase === 'ringing') {
    return {
      key: 'calling',
      label: 'Chamando…',
      description: 'Aguardando a pessoa atendida aceitar. A chamada só conecta depois do aceite.',
      tone: 'warning',
    };
  }

  if (state?.phase === 'active') {
    if (!state.local) {
      return {
        key: 'active-not-joined',
        label: 'Chamada ativa',
        description: 'Há uma chamada ativa nesta conversa, mas você ainda não entrou.',
        tone: 'primary',
      };
    }
    if (state.connection === 'failed' || state.transport === 'auth_error') {
      return {
        key: 'failed',
        label: 'WebRTC falhou',
        description: 'O WebRTC não conseguiu conectar a chamada. O chat de texto continua disponível.',
        tone: 'danger',
      };
    }
    if (
      state.connection === 'joining' ||
      state.transport === 'connecting' ||
      state.busy === 'join'
    ) {
      return {
        key: 'joining',
        label: 'WebRTC conectando…',
        description: 'Conectando sua entrada na chamada…',
        tone: 'warning',
      };
    }
    if (state.connection === 'degraded' || state.transport === 'reconnecting') {
      return {
        key: 'reconnecting',
        label: 'WebRTC reconectando…',
        description: 'A conexão da chamada está instável e sendo restabelecida.',
        tone: 'warning',
      };
    }
    if (state.connection === 'connected' && state.transport === 'connected') {
      // `connection` também era 'connected' com a malha ainda idle (zero peers),
      // logo após o join e antes do primeiro ready. Só entregue 'conectado'
      // quando a malha real estiver conectada a pelo menos um peer.
      const meshConnected =
        state.mesh?.phase === 'connected' &&
        state.mesh.peers.some((peer) => peer.connectionState === 'connected');
      if (!meshConnected) {
        return {
          key: 'joining',
          label: 'WebRTC conectando…',
          description: 'Aguardando a conexão WebRTC com os participantes da chamada…',
          tone: 'warning',
        };
      }
      return {
        key: 'connected',
        label: 'WebRTC conectado',
        description: 'Chamada de voz conectada via WebRTC.',
        tone: 'success',
      };
    }
    return {
      key: 'reconnecting',
      label: 'Reconectando…',
      description: 'Reconectando a chamada…',
      tone: 'warning',
    };
  }

  const gate = capabilities ?? state?.capabilities ?? null;
  if (!gate) {
    if (state?.error) {
      return {
        key: 'capabilities-unavailable',
        label: 'WebRTC indisponível',
        description:
          'Não foi possível verificar a disponibilidade das chamadas agora. O chat de texto continua funcionando.',
        tone: 'warning',
      };
    }
    return null;
  }

  const callsOrigin = sourceLabel(gate.callsSource);
  const webrtcOrigin = sourceLabel(gate.webRtcSource);
  const origins = `Política de chamadas: ${callsOrigin}. WebRTC: ${webrtcOrigin}.`;

  if (gate.callAvailable) {
    return {
      key: 'ready',
      label: 'WebRTC pronto',
      description: `Chamadas de voz e vídeo disponíveis neste escopo. ${origins}`,
      tone: 'success',
    };
  }

  const reason = gate.callUnavailableReason;
  if (gate.emergencyDisabled || reason === 'emergency_disabled') {
    return {
      key: 'emergency-disabled',
      label: 'Chamadas suspensas',
      description: 'As chamadas de suporte foram suspensas por um bloqueio emergencial. O chat de texto continua funcionando.',
      tone: 'warning',
    };
  }
  if (!gate.callsEnabled || reason === 'calls_disabled') {
    return {
      key: 'calls-disabled',
      label: 'Chamadas desativadas',
      description: `As chamadas de suporte estão desativadas neste escopo (origem: ${callsOrigin}). O chat de texto continua funcionando.`,
      tone: 'muted',
    };
  }
  if (!gate.webRtcEnabled || reason === 'webrtc_disabled') {
    return {
      key: 'webrtc-disabled',
      label: 'WebRTC desligado',
      description: `O WebRTC está desligado neste escopo (origem: ${webrtcOrigin}). As chamadas não podem ser iniciadas nem recebidas. O chat de texto continua funcionando.`,
      tone: 'muted',
    };
  }
  return {
    key: 'unavailable',
    label: 'Chamadas indisponíveis',
    description: 'As chamadas de suporte estão indisponíveis neste escopo. O chat de texto continua funcionando.',
    tone: 'muted',
  };
}

const TONE_CLASS: Record<SupportCallIndicatorTone, string> = {
  success: 'border-success/30 bg-success/10 text-success',
  warning: 'border-warning/40 bg-warning/10 text-warning',
  danger: 'border-danger/40 bg-danger/10 text-danger',
  muted: 'border-border bg-surface-light text-muted',
  primary: 'border-primary/30 bg-primary/10 text-primary',
};

const DOT_CLASS: Record<SupportCallIndicatorTone, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  muted: 'bg-muted',
  primary: 'bg-primary',
};

/** Selo compacto do cabeçalho; não cria linha própria. */
export function SupportCallIndicator({
  state,
  capabilities,
}: {
  state: SupportCallSessionState | null | undefined;
  /** Opcional: normalmente já vem em state.capabilities. */
  capabilities?: SupportCallCapabilitiesDto | null;
}) {
  const info = describeSupportCallIndicator(state, capabilities);
  if (!info) return null;

  return (
    <span
      role="status"
      aria-live="polite"
      aria-atomic="true"
      aria-label={`${info.label}. ${info.description}`}
      title={`${info.label} — ${info.description}`}
      data-testid="support-call-indicator"
      data-call-indicator={info.key}
      data-tone={info.tone}
      className={`inline-flex h-6 max-w-full shrink-0 items-center gap-1.5 rounded-full border px-2 text-[10px] font-medium ${TONE_CLASS[info.tone]}`}
    >
      <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT_CLASS[info.tone]}`} />
      <span aria-hidden="true" className="whitespace-nowrap">
        {info.label}
      </span>
    </span>
  );
}
