/**
 * Decodificador WebCodecs para frames de vídeo HW (H.264 / AV1) recebidos via NATS
 * ou DataChannel usando o envelope binário "HVID" após o FrameHeader (12 bytes).
 *
 * Envelope após FrameHeader(12B):
 *   [4B Magic "HVID" = 0x48564944]
 *   [1B codecId: 1 = h264, 2 = av1]
 *   [1B flags: bit0 = isKeyframe, bit1 = isHardware]
 *   [2B reserved]
 *   [N bytes: Annex-B NALUs (H.264) ou OBU (AV1)]
 */

export const HVID_MAGIC = 0x48564944; // "HVID"
export const HVID_HEADER_LEN = 8;

export const HVID_CODEC_H264 = 1;
export const HVID_CODEC_AV1 = 2;

export type HvidCodecName = "h264" | "av1";

export interface HvidPacket {
  codecId: number;
  codec: HvidCodecName;
  isKeyframe: boolean;
  isHardware: boolean;
  payload: Uint8Array;
}

/**
 * Faz o parse de um payload após o FrameHeader de 12 bytes.
 * Retorna `null` se não for um pacote "HVID" (ex.: JPEG/WebP/tiles legado).
 */
export function parseHvidPayload(bytes: Uint8Array): HvidPacket | null {
  if (bytes.byteLength < HVID_HEADER_LEN) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, false) !== HVID_MAGIC) return null;

  const codecId = bytes[4];
  let codec: HvidCodecName;
  if (codecId === HVID_CODEC_H264) {
    codec = "h264";
  } else if (codecId === HVID_CODEC_AV1) {
    codec = "av1";
  } else {
    return null;
  }

  const flags = bytes[5];
  const isKeyframe = (flags & 0x01) !== 0;
  const isHardware = (flags & 0x02) !== 0;
  const payload = bytes.subarray(HVID_HEADER_LEN);

  return {
    codecId,
    codec,
    isKeyframe,
    isHardware,
    payload,
  };
}

function webCodecsCodecString(codec: HvidCodecName): string {
  // Constrained Baseline Level 3.1/4.2 Annex-B (sem description = Annex-B inline)
  if (codec === "h264") return "avc1.42E01F";
  return "av01.0.04M.08";
}

/**
 * Sonda quais codecs WebCodecs têm suporte (preferindo aceleração por hardware)
 * no navegador atual. Retorna lista ordenada por preferência (ex.: ["av1", "h264"]).
 */
export async function probeWebCodecsSupport(): Promise<HvidCodecName[]> {
  if (typeof VideoDecoder === "undefined" || typeof VideoDecoder.isConfigSupported !== "function") {
    return [];
  }

  const supported: HvidCodecName[] = [];
  const candidates: HvidCodecName[] = ["av1", "h264"];

  for (const codec of candidates) {
    try {
      const res = await VideoDecoder.isConfigSupported({
        codec: webCodecsCodecString(codec),
        hardwareAcceleration: "prefer-hardware",
        optimizeForLatency: true,
      });
      if (res.supported) {
        supported.push(codec);
      }
    } catch {
      // Codec ou opção não suportada neste browser.
    }
  }

  return supported;
}

export interface WebCodecsScreenDecoderOptions {
  onFrame: (frame: VideoFrame) => void;
  onKeyframeNeeded: () => void;
  onError?: (err: unknown) => void;
}

/**
 * Gerencia uma instância de `VideoDecoder` de baixa latência para NATS "HVID".
 * Detecta lacunas de `seq` e aguarda o próximo keyframe IDR antes de decodificar
 * deltas, evitando artefatos visuais ou falhas no decodificador da GPU.
 */
export class WebCodecsScreenDecoder {
  private readonly options: WebCodecsScreenDecoderOptions;
  private decoder: VideoDecoder | null = null;
  private activeCodec: HvidCodecName | null = null;
  private lastSeq = 0;
  private waitingForKeyframe = true;
  private timestampUs = 0;
  private closed = false;

  constructor(options: WebCodecsScreenDecoderOptions) {
    this.options = options;
  }

  private ensureDecoder(codec: HvidCodecName): boolean {
    if (this.closed || typeof VideoDecoder === "undefined") return false;
    if (this.decoder && this.activeCodec === codec && this.decoder.state === "configured") {
      return true;
    }

    this.closeDecoderOnly();

    try {
      const decoder = new VideoDecoder({
        output: (frame: VideoFrame) => {
          if (this.closed) {
            frame.close();
            return;
          }
          try {
            this.options.onFrame(frame);
          } catch {
            frame.close();
          }
        },
        error: (err: unknown) => {
          this.waitingForKeyframe = true;
          this.options.onError?.(err);
          this.options.onKeyframeNeeded();
        },
      });

      decoder.configure({
        codec: webCodecsCodecString(codec),
        hardwareAcceleration: "prefer-hardware",
        optimizeForLatency: true,
      });

      this.decoder = decoder;
      this.activeCodec = codec;
      this.waitingForKeyframe = true;
      return true;
    } catch (err) {
      this.options.onError?.(err);
      return false;
    }
  }

  decode(seq: number, packet: HvidPacket): boolean {
    if (this.closed || packet.payload.byteLength === 0) return false;

    if (!this.ensureDecoder(packet.codec) || !this.decoder) {
      return false;
    }

    if (this.lastSeq !== 0 && ((seq - this.lastSeq) | 0) > 1 && !packet.isKeyframe) {
      this.waitingForKeyframe = true;
      this.options.onKeyframeNeeded();
    }
    this.lastSeq = seq;

    if (this.waitingForKeyframe) {
      if (!packet.isKeyframe) {
        return false;
      }
      this.waitingForKeyframe = false;
    }

    try {
      // Timestamp monotônico em microssegundos (33ms step se não informado).
      this.timestampUs += 16_667;
      const chunk = new EncodedVideoChunk({
        type: packet.isKeyframe ? "key" : "delta",
        timestamp: this.timestampUs,
        data: packet.payload,
      });
      this.decoder.decode(chunk);
      return true;
    } catch (err) {
      this.waitingForKeyframe = true;
      this.options.onError?.(err);
      this.options.onKeyframeNeeded();
      return false;
    }
  }

  reset(): void {
    this.lastSeq = 0;
    this.waitingForKeyframe = true;
    this.closeDecoderOnly();
  }

  close(): void {
    this.closed = true;
    this.closeDecoderOnly();
  }

  private closeDecoderOnly(): void {
    if (this.decoder) {
      try {
        if (this.decoder.state !== "closed") {
          this.decoder.close();
        }
      } catch {
        // best-effort
      }
      this.decoder = null;
      this.activeCodec = null;
    }
  }
}
