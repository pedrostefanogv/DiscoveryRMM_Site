import { afterEach, describe, expect, it, vi } from "vitest";
import { browserSupportCallMedia } from "./supportCallMedia";

interface FakeTrack {
  id: string;
  kind: "audio" | "video";
  contentHint?: string;
  stop: ReturnType<typeof vi.fn>;
}

function makeFakeStream(kind: "audio" | "video"): { stream: MediaStream; track: FakeTrack } {
  const track: FakeTrack = {
    id: `${kind}-track-1`,
    kind,
    contentHint: "",
    stop: vi.fn(),
  };
  const stream = {
    getTracks: () => [track],
    getAudioTracks: () => (kind === "audio" ? [track] : []),
    getVideoTracks: () => (kind === "video" ? [track] : []),
  } as unknown as MediaStream;
  return { stream, track };
}

describe("supportCallMedia — constraints e contentHint", () => {
  const originalMediaDevices = navigator.mediaDevices;

  afterEach(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: originalMediaDevices,
      configurable: true,
      writable: true,
    });
    vi.restoreAllMocks();
  });

  it("adquire áudio com constraints de voz e define contentHint='speech'", async () => {
    const { stream, track } = makeFakeStream("audio");
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia },
      configurable: true,
    });

    const acquired = await browserSupportCallMedia.acquireAudio("mic-1");
    expect(acquired).toBe(track);
    expect(track.contentHint).toBe("speech");
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
        deviceId: { ideal: "mic-1" },
      },
      video: false,
    });
  });

  it("adquire vídeo com constraints de chamada e define contentHint='motion'", async () => {
    const { stream, track } = makeFakeStream("video");
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia },
      configurable: true,
    });

    const acquired = await browserSupportCallMedia.acquireVideo();
    expect(acquired).toBe(track);
    expect(track.contentHint).toBe("motion");
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: false,
      video: {
        width: { ideal: 640, max: 1280 },
        height: { ideal: 360, max: 720 },
        frameRate: { ideal: 20, max: 24 },
      },
    });
  });

  it("faz fallback sem deviceId quando ocorre OverconstrainedError", async () => {
    const { stream, track } = makeFakeStream("audio");
    const overconstrained = Object.assign(new Error("Dispositivo removido"), {
      name: "OverconstrainedError",
    });
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(overconstrained)
      .mockResolvedValueOnce(stream);
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia },
      configurable: true,
    });

    const acquired = await browserSupportCallMedia.acquireAudio("headset-gone");
    expect(acquired).toBe(track);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(getUserMedia.mock.calls[1]?.[0]).toEqual({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
      video: false,
    });
  });
});
