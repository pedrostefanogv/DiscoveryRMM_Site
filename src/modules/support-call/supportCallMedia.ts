export interface SupportCallMediaAdapter {
  acquireAudio(deviceId?: string | null): Promise<MediaStreamTrack>;
  acquireVideo(deviceId?: string | null): Promise<MediaStreamTrack>;
}

export interface SupportCallMediaDevice {
  deviceId: string;
  label: string;
  kind: "audioinput" | "videoinput";
}

export class SupportCallMediaError extends Error {
  constructor(
    public readonly code: "media_unavailable" | "media_denied" | "media_failed" | "media_track_missing",
    message: string,
  ) {
    super(message);
    this.name = "SupportCallMediaError";
  }
}

function mediaError(error: unknown): SupportCallMediaError {
  if (error instanceof SupportCallMediaError) return error;
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") {
    return new SupportCallMediaError(
      "media_denied",
      "O navegador não permitiu usar este dispositivo de áudio/vídeo.",
    );
  }
  const message = error instanceof Error && error.message ? error.message : "Falha ao acessar o dispositivo.";
  return new SupportCallMediaError("media_failed", message);
}

function stopOtherTracks(stream: MediaStream, selected: MediaStreamTrack): void {
  for (const track of stream.getTracks()) {
    if (track.id !== selected.id) track.stop();
  }
}

const VOICE_AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  channelCount: 1,
};

const CALL_VIDEO_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: 640, max: 1280 },
  height: { ideal: 360, max: 720 },
  frameRate: { ideal: 20, max: 24 },
};

function isDeviceConstraintError(error: unknown): boolean {
  const name = error instanceof Error ? error.name : "";
  return name === "OverconstrainedError" || name === "NotFoundError" || name === "ConstraintNotSatisfiedError";
}

function applyContentHint(track: MediaStreamTrack, kind: "audio" | "video"): void {
  try {
    track.contentHint = kind === "audio" ? "speech" : "motion";
  } catch {
    // Melhor esforço: nem todo navegador ou ambiente de teste suporta contentHint.
  }
}

async function acquire(kind: "audio" | "video", deviceId?: string | null): Promise<MediaStreamTrack> {
  const mediaDevices = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
  if (!mediaDevices || typeof mediaDevices.getUserMedia !== "function") {
    throw new SupportCallMediaError("media_unavailable", "Este navegador não oferece captura de áudio/vídeo.");
  }

  const baseConstraints: MediaTrackConstraints =
    kind === "audio" ? { ...VOICE_AUDIO_CONSTRAINTS } : { ...CALL_VIDEO_CONSTRAINTS };
  const selected: MediaTrackConstraints = deviceId
    ? { ...baseConstraints, deviceId: { ideal: deviceId } }
    : baseConstraints;
  const constraints: MediaStreamConstraints =
    kind === "audio" ? { audio: selected, video: false } : { audio: false, video: selected };

  try {
    let stream: MediaStream;
    try {
      stream = await mediaDevices.getUserMedia(constraints);
    } catch (error) {
      if (deviceId && isDeviceConstraintError(error)) {
        const fallback: MediaStreamConstraints =
          kind === "audio"
            ? { audio: baseConstraints, video: false }
            : { audio: false, video: baseConstraints };
        stream = await mediaDevices.getUserMedia(fallback);
      } else {
        throw error;
      }
    }
    const tracks = kind === "audio" ? stream.getAudioTracks() : stream.getVideoTracks();
    const track = tracks[0];
    if (!track) {
      for (const item of stream.getTracks()) item.stop();
      throw new SupportCallMediaError("media_track_missing", "O dispositivo não entregou nenhuma track utilizável.");
    }
    stopOtherTracks(stream, track);
    applyContentHint(track, kind);
    return track;
  } catch (error) {
    throw mediaError(error);
  }
}

/** O chamador é dono das tracks: a sessão as para ao trocar ou encerrar. */
export const browserSupportCallMedia: SupportCallMediaAdapter = {
  acquireAudio: (deviceId) => acquire("audio", deviceId),
  acquireVideo: (deviceId) => acquire("video", deviceId),
};

/** Lista dispositivos para o seletor; exige permissão prévia para rótulos úteis. */
export async function listSupportCallMediaDevices(): Promise<SupportCallMediaDevice[]> {
  const mediaDevices = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
  if (!mediaDevices || typeof mediaDevices.enumerateDevices !== "function") return [];

  const devices = await mediaDevices.enumerateDevices();
  return devices
    .filter(
      (device): device is MediaDeviceInfo & { kind: "audioinput" | "videoinput" } =>
        device.kind === "audioinput" || device.kind === "videoinput",
    )
    .map((device) => ({ deviceId: device.deviceId, label: device.label, kind: device.kind }));
}
