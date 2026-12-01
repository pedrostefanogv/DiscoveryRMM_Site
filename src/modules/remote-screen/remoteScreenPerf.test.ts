import { describe, expect, it } from 'vitest';
import {
  computeFrameLatencyMs,
  isNewerSeq,
  parseWebRtcFragHeader,
} from './RemoteScreenViewer';

describe('RemoteScreenViewer helpers', () => {
  it('computes 32-bit wrap-around frame latency without 1.76e12ms bug', () => {
    const nowMs = 1796166358123;
    const ts32 = (nowMs - 42) >>> 0;
    expect(computeFrameLatencyMs(ts32, nowMs)).toBe(42);

    // Wrap-around across 2^32 boundary
    const wrapNow = 0x100000010;
    const wrapTs32 = 0xfffffff0;
    expect(computeFrameLatencyMs(wrapTs32, wrapNow)).toBe(32);

    // Out-of-range clock skew clamps to 0
    expect(computeFrameLatencyMs((nowMs - 120_000) >>> 0, nowMs)).toBe(0);
  });

  it('orders monotonic uint32 sequences with wrap-around', () => {
    expect(isNewerSeq(1, 0)).toBe(true);
    expect(isNewerSeq(5, 4)).toBe(true);
    expect(isNewerSeq(4, 5)).toBe(false);
    expect(isNewerSeq(5, 5)).toBe(false);
    expect(isNewerSeq(1, 0xfffffffe)).toBe(true);
  });

  it('parses WebRTC FRAG 20-byte header and ignores normal 12B frames', () => {
    const buf = new ArrayBuffer(24);
    const view = new DataView(buf);
    view.setUint32(0, 0x46524147, false); // "FRAG"
    view.setUint32(4, 77, false);
    view.setUint32(8, 300000, false);
    view.setUint32(12, 245760, false);
    view.setUint16(16, 1, false);
    view.setUint16(18, 2, false);

    const parsed = parseWebRtcFragHeader(buf);
    expect(parsed).toEqual({
      frameSeq: 77,
      totalLen: 300000,
      offset: 245760,
      fragIdx: 1,
      fragCnt: 2,
      payloadOffset: 20,
    });

    const normal = new ArrayBuffer(12);
    new DataView(normal).setUint32(0, 1, false);
    expect(parseWebRtcFragHeader(normal)).toBeNull();
  });
});
