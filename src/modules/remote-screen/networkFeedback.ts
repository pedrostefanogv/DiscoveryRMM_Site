/** Feedback de congestão baseado em contadores reais do RTP/WebRTC. */
import type { WebRtcVideoStats } from '../remote-shared/webrtcPeer';

export interface WebRtcStatsBaseline {
  packetsReceived: number;
  packetsLost: number;
  framesDecoded: number;
  framesDropped: number;
  jitterBufferDelay?: number;
  jitterBufferEmittedCount?: number;
}

export interface WebRtcCongestionSample {
  lossPct: number;
  jitterMs: number;
  frameAgeMs: number;
  rttMs: number;
  samples: number;
}

function counter(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

function delta(current: number, previous: number): number {
  // Perda/descarte podem ser corrigidos e ficar menores que o baseline.
  // O contador reiniciou: o valor atual é o delta desde o reinício.
  return current >= previous ? current - previous : current;
}

/**
 * Devolve `null` na primeira amostra: falta baseline para afirmar qual foi a
 * perda da janela. Nunca converte 'estatística ausente' em 0% de perda.
 */
export function buildWebRtcCongestionSample(
  stats: WebRtcVideoStats | null,
  previous: WebRtcStatsBaseline | null,
): { sample: WebRtcCongestionSample | null; baseline: WebRtcStatsBaseline | null } {
  if (!stats) return { sample: null, baseline: previous };
  const baseline: WebRtcStatsBaseline = {
    packetsReceived: counter(stats.packetsReceived),
    packetsLost: counter(stats.packetsLost),
    framesDecoded: counter(stats.framesDecoded),
    framesDropped: counter(stats.framesDropped),
    jitterBufferDelay: typeof stats.jitterBufferDelay === 'number' && Number.isFinite(stats.jitterBufferDelay) && stats.jitterBufferDelay >= 0
      ? stats.jitterBufferDelay
      : undefined,
    jitterBufferEmittedCount: typeof stats.jitterBufferEmittedCount === 'number' && Number.isFinite(stats.jitterBufferEmittedCount) && stats.jitterBufferEmittedCount >= 0
      ? stats.jitterBufferEmittedCount
      : undefined,
  };
  if (!previous) return { sample: null, baseline };

  const received = delta(baseline.packetsReceived, previous.packetsReceived);
  const lost = delta(baseline.packetsLost, previous.packetsLost);
  const decoded = delta(baseline.framesDecoded, previous.framesDecoded);
  const dropped = delta(baseline.framesDropped, previous.framesDropped);
  const packetSamples = received + lost;
  const frameSamples = decoded + dropped;
  const samples = packetSamples > 0 ? packetSamples : frameSamples;
  if (samples <= 0) return { sample: null, baseline };

  // Calcula jitterBufferDelayMs por delta da janela do chamador (evita
  // interferência entre hudTick 1Hz e netstatsTimer 2s).
  let frameAgeMs: number;
  if (
    baseline.jitterBufferDelay !== undefined &&
    baseline.jitterBufferEmittedCount !== undefined &&
    previous.jitterBufferDelay !== undefined &&
    previous.jitterBufferEmittedCount !== undefined &&
    baseline.jitterBufferEmittedCount > previous.jitterBufferEmittedCount &&
    baseline.jitterBufferDelay >= previous.jitterBufferDelay
  ) {
    const dDelay = baseline.jitterBufferDelay - previous.jitterBufferDelay;
    const dEmitted = baseline.jitterBufferEmittedCount - previous.jitterBufferEmittedCount;
    frameAgeMs = Math.max(0, Math.round((dDelay / dEmitted) * 1000));
  } else {
    frameAgeMs = typeof stats.jitterBufferDelayMs === 'number' && Number.isFinite(stats.jitterBufferDelayMs)
      ? Math.max(0, stats.jitterBufferDelayMs)
      : 0;
  }

  const lossPct = packetSamples > 0
    ? (lost * 100) / packetSamples
    : frameSamples > 0 ? (dropped * 100) / frameSamples : 0;
  return {
    baseline,
    sample: {
      lossPct: Math.max(0, Math.min(100, lossPct)),
      jitterMs: typeof stats.jitterMs === 'number' && Number.isFinite(stats.jitterMs) ? Math.max(0, stats.jitterMs) : 0,
      frameAgeMs,
      rttMs: typeof stats.roundTripMs === 'number' && Number.isFinite(stats.roundTripMs) ? Math.max(0, stats.roundTripMs) : 0,
      samples,
    },
  };
}
