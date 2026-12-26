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

  it('calcula frameAgeMs por delta de jitterBufferDelay/EmittedCount na janela própria (isolado de hudTick)', () => {
    const s1 = buildWebRtcCongestionSample(
      { packetsReceived: 500, packetsLost: 0, framesDecoded: 100, framesDropped: 0, jitterBufferDelay: 1.0, jitterBufferEmittedCount: 100, jitterBufferDelayMs: 10 },
      null,
    );
    expect(s1.sample).toBeNull();

    // Pico: +1.0s em +10 quadros = 100ms (média acumulada seria apenas ~18ms)
    const s2 = buildWebRtcCongestionSample(
      { packetsReceived: 550, packetsLost: 0, framesDecoded: 110, framesDropped: 0, jitterBufferDelay: 2.0, jitterBufferEmittedCount: 110, jitterBufferDelayMs: 18 },
      s1.baseline,
    );
    expect(s2.sample?.frameAgeMs).toBe(100);

    // Recuperação: +0.05s em +10 quadros = 5ms
    const s3 = buildWebRtcCongestionSample(
      { packetsReceived: 600, packetsLost: 0, framesDecoded: 120, framesDropped: 0, jitterBufferDelay: 2.05, jitterBufferEmittedCount: 120, jitterBufferDelayMs: 17 },
      s2.baseline,
    );
    expect(s3.sample?.frameAgeMs).toBe(5);
  });
});

describe('buildAgentQualityBadge', () => {
  it('exibe exclusivamente o percentual de qualidade mesmo em vídeo H.264 HW/SW (sem codec, modo ou kbps)', () => {
    const badgeHw = buildAgentQualityBadge({ videoCodec: 'h264', videoHW: true, videoBitrateTargetKbps: 622, imageQuality: 10 });
    expect(badgeHw).toBe('Qual. 10%');
    expect(badgeHw).not.toContain('H264');
    expect(badgeHw).not.toContain('kbps');
    expect(badgeHw).not.toContain('Auto');

    const badgeSw = buildAgentQualityBadge({ videoCodec: 'h264', videoHW: false, videoBitrateTargetKbps: 2370, imageQuality: 60 });
    expect(badgeSw).toBe('Qual. 60%');
  });

  it('mantém o percentual no fallback JPEG/WebP e sanitiza limites', () => {
    expect(buildAgentQualityBadge({ imageQuality: 90 })).toBe('Qual. 90%');
    expect(buildAgentQualityBadge({ imageQuality: 120 })).toBe('Qual. 100%');
    expect(buildAgentQualityBadge({ imageQuality: -5 })).toBe('Qual. 0%');
    expect(buildAgentQualityBadge({ imageQuality: Number.NaN })).toBe('Qual. 0%');
  });

  it('mantém o percentual quando o vídeo foi suspenso e o fallback está ativo', () => {
    const badge = buildAgentQualityBadge({
      videoCodec: 'h264', videoHW: true, videoBitrateTargetKbps: 9331, imageQuality: 90,
      videoDisabled: true, videoStreamPath: 'frames-suspended',
    });
    expect(badge).toBe('Qual. 90%');
  });
});
