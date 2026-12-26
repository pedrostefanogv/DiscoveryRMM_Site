import { describe, expect, it } from 'vitest';
import {
  RTP_STALL_KEYFRAME_MS,
  RTP_STALL_SUSPEND_MS,
  RtpStallWatchdog,
  buildAgentFpsTitle,
  buildAgentRtpTitle,
  buildPipelineLabel,
  buildPipelineTitle,
  computeDisplayDimensions,
  formatAgentFps,
  hasVideoProof,
  isCanvasLayerVisible,
  isVideoLayerVisible,
  resolveActiveFps,
  resolveVideoFpsDelta,
  resolveVideoPath,
  shouldSendVideoReady,
} from './videoPath';

describe('RtpStallWatchdog', () => {
  it('pede keyframe em 2 s e video-suspend em 4 s quando pacotes chegam sem decodificar (ΔpacketsReceived > 0 && ΔframesDecoded === 0)', () => {
    const watchdog = new RtpStallWatchdog();
    // t=0: baseline
    expect(watchdog.sample(120, 0, { packetsReceivedDelta: 10 })).toBe('none');
    // 1 s: pacotes chegando mas framesDecoded parado (120 == 120)
    expect(watchdog.sample(120, 1000, { packetsReceivedDelta: 15 })).toBe('none');
    // 2 s de stall real → keyframe.
    expect(watchdog.sample(120, RTP_STALL_KEYFRAME_MS, { packetsReceivedDelta: 15 })).toBe('keyframe');
    // NÃO repete keyframe no segundo seguinte.
    expect(watchdog.sample(120, 3000, { packetsReceivedDelta: 15 })).toBe('none');
    // 4 s de stall real → video-suspend.
    expect(watchdog.sample(120, RTP_STALL_SUSPEND_MS, { packetsReceivedDelta: 15 })).toBe('suspend');
    expect(watchdog.suspended).toBe(true);
    // Depois de suspender, o watchdog não emite mais ações em loop.
    expect(watchdog.sample(120, 5000, { packetsReceivedDelta: 15 })).toBe('none');
    expect(watchdog.sample(120, 60_000, { packetsReceivedDelta: 15 })).toBe('none');
  });

  it('NÃO dispara keyframe nem video-suspend durante 10 s de tela estática legítima (framesDecoded > 0 && ΔpacketsReceived === 0)', () => {
    const watchdog = new RtpStallWatchdog();
    expect(watchdog.sample(120, 0, { packetsReceivedDelta: 10 })).toBe('none');
    for (let t = 1000; t <= 10_000; t += 1000) {
      expect(watchdog.sample(120, t, { packetsReceivedDelta: 0 })).toBe('none');
    }
    expect(watchdog.suspended).toBe(false);
  });

  it('dispara stall quando framesDecoded === 0 mas o agente já enviou rtpSamples > 0', () => {
    const watchdog = new RtpStallWatchdog();
    expect(watchdog.sample(0, 0, { packetsReceivedDelta: 0, agentRtpSamples: 10 })).toBe('none');
    expect(watchdog.sample(0, 1000, { packetsReceivedDelta: 0, agentRtpSamples: 20 })).toBe('none');
    expect(watchdog.sample(0, RTP_STALL_KEYFRAME_MS, { packetsReceivedDelta: 0, agentRtpSamples: 30 })).toBe('keyframe');
    expect(watchdog.sample(0, RTP_STALL_SUSPEND_MS, { packetsReceivedDelta: 0, agentRtpSamples: 50 })).toBe('suspend');
    expect(watchdog.suspended).toBe(true);
  });

  it('limpa o estado quando os frames voltam a crescer (e pode armar de novo)', () => {
    const watchdog = new RtpStallWatchdog();
    watchdog.sample(10, 0, { packetsReceivedDelta: 5 });
    expect(watchdog.sample(10, 2000, { packetsReceivedDelta: 5 })).toBe('keyframe');
    expect(watchdog.sample(10, 4000, { packetsReceivedDelta: 5 })).toBe('suspend');
    // Recuperação: frames voltaram a crescer.
    expect(watchdog.sample(40, 5000, { packetsReceivedDelta: 20 })).toBe('none');
    expect(watchdog.suspended).toBe(false);
    // Novo episódio de stall volta a pedir keyframe 2 s depois do crescimento.
    expect(watchdog.sample(40, 6000, { packetsReceivedDelta: 10 })).toBe('none');
    expect(watchdog.sample(40, 7000, { packetsReceivedDelta: 10 })).toBe('keyframe');
  });

  it('não trata ausência de estatística (null) como stall', () => {
    const watchdog = new RtpStallWatchdog();
    expect(watchdog.sample(5, 0, { packetsReceivedDelta: 10 })).toBe('none');
    expect(watchdog.sample(null, 1000, { packetsReceivedDelta: 10 })).toBe('none');
    expect(watchdog.sample(null, 10_000, { packetsReceivedDelta: 10 })).toBe('none');
    expect(watchdog.suspended).toBe(false);
  });

  it('rebaseia quando o contador regride (peer/decoder recriado)', () => {
    const watchdog = new RtpStallWatchdog();
    watchdog.sample(1000, 0, { packetsReceivedDelta: 10 });
    // Regressão do acumulado: novo baseline, sem keyframe imediato.
    expect(watchdog.sample(0, 1000, { packetsReceivedDelta: 10 })).toBe('none');
    expect(watchdog.sample(0, 2000, { packetsReceivedDelta: 10 })).toBe('none');
    expect(watchdog.sample(0, 3000, { packetsReceivedDelta: 10 })).toBe('keyframe');
  });
});

describe('resolveVideoPath (prioridade com histerese)', () => {
  it('não derruba o vídeo quando um frame de canvas é pintado', () => {
    // O caso do bug: patch de tile chega por NATS durante o caminho de vídeo.
    // decodedFramesGrew=false porque NENHUM frame novo do RTP chegou nesta
    // janela — e mesmo assim o caminho ativo continua 'video'.
    const decision = resolveVideoPath({
      current: 'video',
      hasTrack: true,
      totalDecodedFrames: 900,
      decodedFramesGrew: false,
      stallSuspended: false,
    });
    expect(decision.path).toBe('video');
  });

  it('só entra em vídeo com track E quadro decodificado', () => {
    expect(resolveVideoPath({
      current: 'canvas',
      hasTrack: true,
      totalDecodedFrames: 0,
      decodedFramesGrew: false,
      stallSuspended: false,
    }).path).toBe('canvas');

    expect(resolveVideoPath({
      current: 'canvas',
      hasTrack: true,
      totalDecodedFrames: 1,
      decodedFramesGrew: true,
      stallSuspended: false,
    }).path).toBe('video');

    // Sem track não existe caminho de vídeo, mesmo com o contador antigo > 0.
    expect(resolveVideoPath({
      current: 'video',
      hasTrack: false,
      totalDecodedFrames: 500,
      decodedFramesGrew: false,
      stallSuspended: false,
    }).path).toBe('canvas');
  });

  it('vai para suspended em stall e volta a video quando os frames crescem', () => {
    expect(resolveVideoPath({
      current: 'video',
      hasTrack: true,
      totalDecodedFrames: 500,
      decodedFramesGrew: false,
      stallSuspended: true,
    }).path).toBe('suspended');

    expect(resolveVideoPath({
      current: 'suspended',
      hasTrack: true,
      totalDecodedFrames: 501,
      decodedFramesGrew: true,
      stallSuspended: false,
    }).path).toBe('video');

    // Suspenso sem quadro novo segue suspenso (não volta a 'video' no escuro).
    expect(resolveVideoPath({
      current: 'suspended',
      hasTrack: true,
      totalDecodedFrames: 500,
      decodedFramesGrew: false,
      stallSuspended: false,
    }).path).toBe('suspended');
  });

  it('respeita o pedido explícito do usuário de retomar o vídeo', () => {
    expect(resolveVideoPath({
      current: 'suspended',
      hasTrack: true,
      totalDecodedFrames: 300,
      decodedFramesGrew: false,
      stallSuspended: false,
      userWantsVideo: true,
    }).path).toBe('video');

    // Sem quadro decodificado ainda: fica no canvas até o 1º quadro.
    expect(resolveVideoPath({
      current: 'suspended',
      hasTrack: true,
      totalDecodedFrames: 0,
      decodedFramesGrew: false,
      stallSuspended: false,
      userWantsVideo: true,
    }).path).toBe('canvas');
  });

  it('exibe <video> diretamente no caminho RTP ativo e <canvas> no fallback/suspended', () => {
    expect(isVideoLayerVisible('video', true)).toBe(true);
    expect(isVideoLayerVisible('canvas', true)).toBe(false);
    expect(isVideoLayerVisible('suspended', true)).toBe(false);
    expect(isVideoLayerVisible('video', false)).toBe(false);

    expect(isCanvasLayerVisible('video')).toBe(false);
    expect(isCanvasLayerVisible('canvas')).toBe(true);
    expect(isCanvasLayerVisible('suspended')).toBe(true);
  });
});

describe('computeDisplayDimensions (HiDPI)', () => {
  it('compensa devicePixelRatio no modo 100% para mapeamento 1:1 nítido', () => {
    expect(computeDisplayDimensions(1920, 1080, 1280, 720, '100%', 2)).toEqual({ width: 960, height: 540 });
    expect(computeDisplayDimensions(1400, 1050, 1280, 720, '100%', 1.25)).toEqual({ width: 1120, height: 840 });
  });

  it('nunca ultrapassa o container no modo fit', () => {
    const dims = computeDisplayDimensions(1400, 1050, 1001, 750, 'fit', 1.5);
    expect(dims).not.toBeNull();
    expect(dims!.width).toBeLessThanOrEqual(1001);
    expect(dims!.height).toBeLessThanOrEqual(750);
  });
});

describe('resolveActiveFps com stall confirmado e tela estática (Idle)', () => {
  it('retorna source=idle em tela estática legítima em vez de segurar FPS ou acusar stall', () => {
    expect(resolveActiveFps({
      path: 'video', rtpDelta: 0, canvasDelta: 0, totalDecodedFrames: 500, lastFps: 30, isStaticIdle: true,
    })).toEqual({ fps: 0, source: 'idle' });
  });

  it('não segura o último FPS quando o watchdog confirmou a parada do RTP', () => {
    // Sem stall e não-idle: segura o último valor (evita piscar 0 em intervalos curtos).
    expect(resolveActiveFps({
      path: 'video', rtpDelta: 0, canvasDelta: 0, totalDecodedFrames: 500, lastFps: 30,
    })).toEqual({ fps: 30, source: 'held' });
    // Stall confirmado: mostra a verdade (0) em vez de um FPS que não chega.
    expect(resolveActiveFps({
      path: 'video', rtpDelta: 0, canvasDelta: 0, totalDecodedFrames: 500, lastFps: 30, rtpStalled: true,
    })).toEqual({ fps: 0, source: 'rtp' });
  });
});

describe('resolveActiveFps (HUD do caminho ativo)', () => {
  it('usa o Δ de totalVideoFrames no caminho de vídeo', () => {
    expect(resolveActiveFps({
      path: 'video', rtpDelta: 30, canvasDelta: 0, totalDecodedFrames: 930, lastFps: 0,
    })).toEqual({ fps: 30, source: 'rtp' });
  });

  it('usa o contador de canvas/HVID nos caminhos de canvas e suspended', () => {
    expect(resolveActiveFps({
      path: 'canvas', rtpDelta: 0, canvasDelta: 12, totalDecodedFrames: 0, lastFps: 0,
    })).toEqual({ fps: 12, source: 'canvas' });

    expect(resolveActiveFps({
      path: 'suspended', rtpDelta: 0, canvasDelta: 7, totalDecodedFrames: 500, lastFps: 30,
    })).toEqual({ fps: 7, source: 'canvas' });
  });

  it('nunca imprime 0 FPS quando há frames decodificados', () => {
    // Janela sem Δ (amostra perdida/atrasada) mas com histórico decodificado:
    // mantém o último valor não-zero em vez de piscar 0.
    expect(resolveActiveFps({
      path: 'video', rtpDelta: 0, canvasDelta: 0, totalDecodedFrames: 900, lastFps: 30,
    })).toEqual({ fps: 30, source: 'held' });

    // Nenhum frame decodificado ainda: 0 é honesto.
    expect(resolveActiveFps({
      path: 'video', rtpDelta: 0, canvasDelta: 0, totalDecodedFrames: 0, lastFps: 0,
    })).toEqual({ fps: 0, source: 'rtp' });

    // Canvas ativo parado, mas o RTP está decodificando: mostra o Δ do RTP.
    expect(resolveActiveFps({
      path: 'canvas', rtpDelta: 24, canvasDelta: 0, totalDecodedFrames: 924, lastFps: 0,
    })).toEqual({ fps: 24, source: 'rtp' });
  });
});

describe('shouldSendVideoReady (prova positiva para o agente)', () => {
  it('envia uma única vez quando há quadro decodificado/apresentado', () => {
    expect(shouldSendVideoReady({ alreadySent: false, totalDecodedFrames: 1 })).toBe(true);
    expect(shouldSendVideoReady({ alreadySent: false, totalDecodedFrames: 0, statsFramesDecoded: 5 })).toBe(true);
    // Uma vez por track: repetir viraria spam no .control.
    expect(shouldSendVideoReady({ alreadySent: true, totalDecodedFrames: 900 })).toBe(false);
  });

  it('não envia sem prova (track presente mas nenhum quadro)', () => {
    expect(shouldSendVideoReady({ alreadySent: false, totalDecodedFrames: 0 })).toBe(false);
    expect(shouldSendVideoReady({ alreadySent: false, totalDecodedFrames: 0, statsFramesDecoded: 0 })).toBe(false);
    expect(shouldSendVideoReady({ alreadySent: false, totalDecodedFrames: 0, statsFramesDecoded: null })).toBe(false);
    expect(hasVideoProof({ alreadySent: false, totalDecodedFrames: 0, statsFramesDecoded: null })).toBe(false);
    expect(hasVideoProof({ alreadySent: false, totalDecodedFrames: 0, statsFramesDecoded: 3 })).toBe(true);
  });
});

describe('métricas do agente no HUD', () => {
  it('mostra ilimitado quando effectiveFps/profileFps é 0', () => {
    expect(formatAgentFps(0)).toBe('ilimitado');
    expect(formatAgentFps(undefined)).toBe('ilimitado');
    expect(formatAgentFps(null)).toBe('ilimitado');
    expect(formatAgentFps(30)).toBe('30');

    const title = buildAgentFpsTitle({ effectiveFps: 0, profileFps: 30, totalFrames: 120 });
    expect(title).toContain('agent ilimitado/30 FPS');
    expect(title).toContain('frames #120');
  });

  it('trata os campos novos de RTP como opcionais (agente antigo)', () => {
    expect(buildAgentRtpTitle({})).toBeNull();
    expect(buildAgentRtpTitle({ rtpBound: true, rtpPackets: 900, videoFallbackReason: 'sem IDR' }))
      .toBe('RTP ligado · amostras 900 · fallback: sem IDR');
    expect(buildAgentRtpTitle({ videoDisabled: true, videoProof: 'video_ready' }))
      .toBe('vídeo desabilitado · prova: video_ready');
  });

  it('prefere rtpSamples (nome novo) e cai em rtpPackets (agente antigo)', () => {
    expect(buildAgentRtpTitle({ rtpSamples: 42, rtpPackets: 900 })).toBe('amostras 42');
    expect(buildAgentRtpTitle({ rtpPackets: 900 })).toBe('amostras 900');
  });
});

describe('resolveVideoFpsDelta (regressão do 0 FPS em modo vídeo)', () => {
  it('com rVFC usa Math.max(windowFrames, ΔtotalVideoFrames, ΔframesDecoded)', () => {
    const resetByTimeupdate = { usesRvfc: true, windowFrames: 30, totalDecodedFrames: 5000, lastTotalFrames: 5000 };
    expect(resolveVideoFpsDelta(resetByTimeupdate)).toEqual({ delta: 30, nextLastTotalFrames: 5000 });
    expect(resolveVideoFpsDelta({ ...resetByTimeupdate, windowFrames: 0 }).delta).toBe(0);
    // Mesmo se rVFC for estrangulado (windowFrames=0), usa ΔtotalVideoFrames ou ΔframesDecoded.
    expect(resolveVideoFpsDelta({
      usesRvfc: true,
      windowFrames: 0,
      totalDecodedFrames: 5024,
      lastTotalFrames: 5000,
      statsFramesDecodedDelta: 18,
    })).toEqual({ delta: 24, nextLastTotalFrames: 5024 });
    expect(resolveVideoFpsDelta({
      usesRvfc: true,
      windowFrames: 0,
      totalDecodedFrames: 5000,
      lastTotalFrames: 5000,
      statsFramesDecodedDelta: 22,
    })).toEqual({ delta: 22, nextLastTotalFrames: 5000 });
  });

  it('sem rVFC (Safari) cai no Δ acumulado / stats e guarda a nova base', () => {
    expect(resolveVideoFpsDelta({ usesRvfc: false, windowFrames: 30, totalDecodedFrames: 120, lastTotalFrames: 90 }))
      .toEqual({ delta: 30, nextLastTotalFrames: 120 });
    expect(resolveVideoFpsDelta({ usesRvfc: false, windowFrames: 0, totalDecodedFrames: 50, lastTotalFrames: 80 }).delta).toBe(0);
  });
});

describe('buildPipelineLabel (o que está na tela)', () => {
  it('distingue codec nativo por hardware de software', () => {
    expect(buildPipelineLabel({ videoCodec: 'h264', videoHW: true, rtpBound: true }))
      .toBe('Vídeo H264 · HW');
    expect(buildPipelineLabel({ videoCodec: 'h264', videoHW: false, rtpBound: true }))
      .toBe('Vídeo H264 · SW');
  });

  it('mostra o pipeline de frames com o tipo de captura quando o vídeo está suspenso', () => {
    expect(buildPipelineLabel({ videoDisabled: true, capturer: 'dxgi', capturerHW: true }))
      .toBe('Frames · DXGI HW (vídeo suspenso)');
    expect(buildPipelineLabel({ videoStreamPath: 'frames-suspended', capturer: 'gdi', capturerHW: false }))
      .toBe('Frames · GDI (vídeo suspenso)');
  });

  it('sem track RTP mostra frames (captura) ou o codec sem track; e null sem dados', () => {
    expect(buildPipelineLabel({ capturer: 'dxgi', capturerHW: true, tileMode: true }))
      .toBe('Frames · DXGI HW · tiles');
    expect(buildPipelineLabel({ videoCodec: 'av1', videoHW: true }))
      .toBe('Vídeo AV1 · HW (sem track)');
    expect(buildPipelineLabel({})).toBeNull();
  });
});

describe('buildPipelineTitle (detalhes)', () => {
  it('detalha encoder, caminho, captura e motivo do fallback', () => {
    const t = buildPipelineTitle({
      videoCodec: 'h264', videoHW: false, videoBackend: 'openh264', rtpBound: true,
      videoStreamPath: 'webrtc-rtp', capturer: 'dxgi', capturerHW: true, tileMode: false,
    });
    expect(t).toBe('codec H264 (software) · encoder openh264 · track RTP ligado · caminho webrtc-rtp · captura DXGI (dirty rects por hardware) · tile-mode desligado');
    expect(buildPipelineTitle({ videoDisabled: true, videoFallbackReason: 'watchdog: sem prova' }))
      .toBe('vídeo suspenso pelo watchdog/viewer · motivo: watchdog: sem prova');
    expect(buildPipelineTitle({})).toBeNull();
  });
});
