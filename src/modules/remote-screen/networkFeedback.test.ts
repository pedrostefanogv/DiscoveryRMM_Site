import { describe, expect, it } from 'vitest';
import { buildWebRtcCongestionSample } from './networkFeedback';
import { buildAgentQualityBadge } from './videoPath';

describe('buildWebRtcCongestionSample', () => {
  it('não afirma perda zero na primeira amostra e usa deltas da janela', () => {
    const first = buildWebRtcCongestionSample({ packetsReceived: 1000, packetsLost: 10, framesDecoded: 60, framesDropped: 1, jitterMs: 12, jitterBufferDelayMs: 80, roundTripMs: 70 }, null);
    expect(first.sample).toBeNull();
    expect(first.baseline).not.toBeNull();
    const next = buildWebRtcCongestionSample({ packetsReceived: 2000, packetsLost: 20, framesDecoded: 120, framesDropped: 3, jitterMs: 18, jitterBufferDelayMs: 95, roundTripMs: 90 }, first.baseline);
    expect(next.sample?.lossPct).toBeCloseTo((10 / 1010) * 100, 5);
    expect(next.sample?.samples).toBe(1010);
    expect(next.sample?.jitterMs).toBe(18);
    expect(next.sample?.frameAgeMs).toBe(95);
    expect(next.sample?.rttMs).toBe(90);
  });

  it('trata contador reiniciado e não inventa evidência sem avanço', () => {
    const baseline = { packetsReceived: 100, packetsLost: 2, framesDecoded: 10, framesDropped: 0 };
    const reset = buildWebRtcCongestionSample({ packetsReceived: 10, packetsLost: 1, framesDecoded: 1, framesDropped: 0 }, baseline);
    expect(reset.sample?.samples).toBe(11);
    const idle = buildWebRtcCongestionSample({ packetsReceived: 10, packetsLost: 1, framesDecoded: 1, framesDropped: 0 }, reset.baseline);
    expect(idle.sample).toBeNull();
    expect(buildWebRtcCongestionSample(null, baseline).sample).toBeNull();
  });

  it('usa descarte de quadros quando os contadores de pacotes faltam', () => {
    const baseline = { packetsReceived: 0, packetsLost: 0, framesDecoded: 100, framesDropped: 1 };
    const r = buildWebRtcCongestionSample({ framesDecoded: 120, framesDropped: 3 }, baseline);
    expect(r.sample?.samples).toBe(22);
    expect(r.sample?.lossPct).toBeCloseTo((2 / 22) * 100, 5);
  });
});

describe('buildAgentQualityBadge', () => {
  it('mostra bitrate no H.264 e não chama 10% de qualidade efetiva do vídeo', () => {
    const badge = buildAgentQualityBadge({ videoCodec: 'h264', videoHW: true, videoBitrateTargetKbps: 622, imageQuality: 10 });
    expect(badge).toBe('H264 HW · 622 kbps');
    expect(badge).not.toContain('10%');
  });

  it('mantém o percentual somente no fallback JPEG/WebP', () => {
    expect(buildAgentQualityBadge({ imageQuality: 90 })).toBe('Qual. 90%');
  });

  it('não mostra bitrate H.264 quando o vídeo foi suspenso e o fallback está ativo', () => {
    const badge = buildAgentQualityBadge({
      videoCodec: 'h264', videoHW: true, videoBitrateTargetKbps: 9331, imageQuality: 90,
      videoDisabled: true, videoStreamPath: 'frames-suspended',
    });
    expect(badge).toBe('Qual. 90%');
  });
});
