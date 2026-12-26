import { describe, expect, it, vi } from "vitest";
import {
  HVID_CODEC_AV1,
  HVID_CODEC_H264,
  HVID_MAGIC,
  WebCodecsScreenDecoder,
  extractH264CodecFromAnnexB,
  parseHvidPayload,
  webCodecsCodecString,
} from "./webcodecsDecoder";

function buildHvidBytes(codecId: number, flags: number, payload: number[]): Uint8Array {
  const buf = new Uint8Array(8 + payload.length);
  const view = new DataView(buf.buffer);
  view.setUint32(0, HVID_MAGIC, false);
  buf[4] = codecId;
  buf[5] = flags;
  buf.set(payload, 8);
  return buf;
}

describe("parseHvidPayload", () => {
  it("retorna null para payloads legados (JPEG/WebP)", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
    expect(parseHvidPayload(jpeg)).toBeNull();
  });

  it("faz parse correto de pacote H.264 keyframe HW", () => {
    const pkt = parseHvidPayload(buildHvidBytes(HVID_CODEC_H264, 0x03, [0x00, 0x00, 0x00, 0x01, 0x65]));
    expect(pkt).not.toBeNull();
    expect(pkt?.codec).toBe("h264");
    expect(pkt?.isKeyframe).toBe(true);
    expect(pkt?.isHardware).toBe(true);
    expect(Array.from(pkt!.payload)).toEqual([0x00, 0x00, 0x00, 0x01, 0x65]);
  });

  it("faz parse correto de pacote AV1 delta CPU", () => {
    const pkt = parseHvidPayload(buildHvidBytes(HVID_CODEC_AV1, 0x00, [0x12, 0x34]));
    expect(pkt).not.toBeNull();
    expect(pkt?.codec).toBe("av1");
    expect(pkt?.isKeyframe).toBe(false);
    expect(pkt?.isHardware).toBe(false);
  });
});

describe("WebCodecsScreenDecoder", () => {
  it("descarta deltas antes do primeiro keyframe e pede keyframe em gap de seq", () => {
    const decodedChunks: unknown[] = [];
    const onKeyframeNeeded = vi.fn();

    class MockVideoDecoder {
      state = "configured";
      configure = vi.fn();
      decode = vi.fn((chunk: unknown) => decodedChunks.push(chunk));
      close = vi.fn(() => {
        this.state = "closed";
      });
    }
    class MockEncodedVideoChunk {
      constructor(public init: Record<string, unknown>) {}
    }

    vi.stubGlobal("VideoDecoder", MockVideoDecoder);
    vi.stubGlobal("EncodedVideoChunk", MockEncodedVideoChunk);

    try {
      const dec = new WebCodecsScreenDecoder({
        onFrame: () => {},
        onKeyframeNeeded,
      });

      const delta = parseHvidPayload(buildHvidBytes(HVID_CODEC_H264, 0x02, [1, 2]))!;
      const key = parseHvidPayload(buildHvidBytes(HVID_CODEC_H264, 0x03, [3, 4]))!;

      // Delta antes de qualquer keyframe é descartado
      expect(dec.decode(1, delta)).toBe(false);
      expect(decodedChunks).toHaveLength(0);

      // Keyframe destrava
      expect(dec.decode(2, key)).toBe(true);
      expect(decodedChunks).toHaveLength(1);

      // Gap de sequência (2 -> 5) solicita keyframe e descarta delta
      expect(dec.decode(5, delta)).toBe(false);
      expect(onKeyframeNeeded).toHaveBeenCalledTimes(1);

      dec.close();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("usa Level 4.2 por padrão e extrai profile/level da NAL SPS em Annex-B (>= 1080p)", () => {
    expect(webCodecsCodecString("h264")).toBe("avc1.42E02A");
    // SPS Main Profile (0x4D), constraints 0x00, Level 4.1 (0x29) -> elevado para 0x2A
    const spsMain = new Uint8Array([0x00, 0x00, 0x00, 0x01, 0x67, 0x4d, 0x00, 0x29, 0xaa]);
    expect(extractH264CodecFromAnnexB(spsMain)).toBe("avc1.4D002A");
    expect(webCodecsCodecString("h264", spsMain)).toBe("avc1.4D002A");

    // SPS High Profile (0x64), constraints 0x00, Level 5.1 (0x33) -> preservado
    const spsHigh = new Uint8Array([0x00, 0x00, 0x01, 0x67, 0x64, 0x00, 0x33, 0xaa]);
    expect(extractH264CodecFromAnnexB(spsHigh)).toBe("avc1.640033");
  });
});
