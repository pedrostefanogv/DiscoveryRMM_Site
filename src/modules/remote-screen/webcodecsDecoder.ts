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

function hex2(n: number): string {
  return (n & 0xff).toString(16).toUpperCase().padStart(2, "0");
}

/**
 * Extrai o codec string `avc1.PPCCLL` a partir de uma NAL SPS (type 7) em um
 * bitstream Annex-B H.264, elevando o level mínimo para 4.2 (0x2A) para garantir
 * decodificação limpa de 1400×1050 / 1080p / 1440p / 4K.
 */
export function extractH264CodecFromAnnexB(payload: Uint8Array): string | null {
  const len = payload.byteLength;
  for (let i = 0; i < len - 6; i++) {
    let startCodeLen = 0;
    if (payload[i] === 0 && payload[i + 1] === 0) {
      if (payload[i + 2] === 1) {
        startCodeLen = 3;
      } else if (payload[i + 2] === 0 && payload[i + 3] === 1) {
        startCodeLen = 4;
      }
    }
    if (startCodeLen === 0) continue;
    const nalStart = i + startCodeLen;
    if (nalStart + 3 >= len) break;
    const nalType = payload[nalStart] & 0x1f;
    if (nalType === 7) {
      const profileIdc = payload[nalStart + 1];
      const constraintFlags = payload[nalStart + 2];
      const levelIdc = Math.max(payload[nalStart + 3], 0x2a); // >= Level 4.2
      return `avc1.${hex2(profileIdc)}${hex2(constraintFlags)}${hex2(levelIdc)}`;
    }
    i = nalStart;
  }
  return null;
}

export function webCodecsCodecString(codec: HvidCodecName, payload?: Uint8Array): string {
  if (codec === "h264") {
    const fromSps = payload ? extractH264CodecFromAnnexB(payload) : null;
    // Level 4.2 default (suporta 1400×1050 / 1080p@60 / 1440p / 4K).
    return fromSps ?? "avc1.42E02A";
  }
  return "av01.0.08M.08";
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
  const candidates: Array<{ codec: HvidCodecName; strings: string[] }> = [
    { codec: "av1", strings: ["av01.0.08M.08", "av01.0.04M.08"] },
    { codec: "h264", strings: ["avc1.42E02A", "avc1.4D002A", "avc1.64002A"] },
  ];

  for (const { codec, strings } of candidates) {
    for (const codecStr of strings) {
      try {
        const res = await VideoDecoder.isConfigSupported({
          codec: codecStr,
          hardwareAcceleration: "prefer-hardware",
          optimizeForLatency: true,
        });
        if (res.supported) {
          supported.push(codec);
          break;
        }
      } catch {
        // Codec ou opção não suportada neste browser.
      }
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
  private activeCodecString: string | null = null;
  private lastSeq = 0;
  private waitingForKeyframe = true;
  private timestampUs = 0;
  private closed = false;

  constructor(options: WebCodecsScreenDecoderOptions) {
    this.options = options;
  }

  /** Último timestamp (em µs) enviado ao VideoDecoder em `decode()`. */
  get lastTimestampUs(): number {
    return this.timestampUs;
  }

  private ensureDecoder(codec: HvidCodecName, payload?: Uint8Array): boolean {
    if (this.closed || typeof VideoDecoder === "undefined") return false;
    const codecStr = webCodecsCodecString(codec, payload);
    if (
      this.decoder &&
      this.activeCodec === codec &&
      (this.activeCodecString === codecStr || (!payload || !extractH264CodecFromAnnexB(payload))) &&
      this.decoder.state === "configured"
    ) {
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
        codec: codecStr,
        hardwareAcceleration: "prefer-hardware",
        optimizeForLatency: true,
      });

      this.decoder = decoder;
      this.activeCodec = codec;
      this.activeCodecString = codecStr;
      this.waitingForKeyframe = true;
      return true;
    } catch (err) {
      this.options.onError?.(err);
      return false;
    }
  }

  decode(seq: number, packet: HvidPacket): boolean {
    if (this.closed || packet.payload.byteLength === 0) return false;

    if (!this.ensureDecoder(packet.codec, packet.isKeyframe ? packet.payload : undefined) || !this.decoder) {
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
      this.activeCodecString = null;
    }
  }
}
