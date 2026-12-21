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


  function transientVideoError(message = "Failed to allocate videosource", name = "NotReadableError") {
    const error = new Error(message);
    error.name = name;
    return error;
  }

  it("faz retry transitório de vídeo uma vez após NotReadableError e entrega a track", async () => {
    vi.useFakeTimers();
    const { stream, track } = makeFakeStream("video");
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(transientVideoError())
      .mockResolvedValueOnce(stream);
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });

    const pending = browserSupportCallMedia.acquireVideo("cam-1");
    await vi.advanceTimersByTimeAsync(0);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(249);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    const acquired = await pending;
    expect(acquired).toBe(track);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(getUserMedia.mock.calls[1]?.[0]).toEqual(getUserMedia.mock.calls[0]?.[0]);
  });

  it("após dois retries transitórios de vídeo, tenta o fallback simples {video:true}", async () => {
    vi.useFakeTimers();
    const { stream, track } = makeFakeStream("video");
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(transientVideoError())
      .mockRejectedValueOnce(transientVideoError("Could not start video source"))
      .mockRejectedValueOnce(transientVideoError("Failed to allocate videosource"))
      .mockResolvedValueOnce(stream);
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });

    const pending = browserSupportCallMedia.acquireVideo("cam-1");
    await vi.advanceTimersByTimeAsync(0);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(250);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(699);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    // Terceira tentativa falha e o fallback simples é disparado na mesma volta.
    expect(getUserMedia).toHaveBeenCalledTimes(4);

    await expect(pending).resolves.toBe(track);
    expect(getUserMedia.mock.calls[3]?.[0]).toEqual({ audio: false, video: true });
  });

  it("na falha persistente de vídeo, mostra mensagem humana de câmera em uso", async () => {
    vi.useFakeTimers();
    const getUserMedia = vi.fn().mockRejectedValue(transientVideoError());
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });

    const pending = browserSupportCallMedia.acquireVideo("cam-1");
    const rejection = expect(pending).rejects.toMatchObject({
      name: "SupportCallMediaError",
      code: "media_failed",
      message: expect.stringContaining("em uso por outro aplicativo"),
    });
    await vi.advanceTimersByTimeAsync(950);
    await rejection;
    await expect(pending).rejects.not.toThrow("Failed to allocate videosource");
    expect(getUserMedia).toHaveBeenCalledTimes(4);
  });

  it("não repete vídeo quando a permissão é negada", async () => {
    const denied = Object.assign(new Error("Permission denied"), { name: "NotAllowedError" });
    const getUserMedia = vi.fn().mockRejectedValue(denied);
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });

    await expect(browserSupportCallMedia.acquireVideo()).rejects.toMatchObject({
      code: "media_denied",
    });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });
});
