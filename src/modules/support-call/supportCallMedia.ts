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

/** Câmera ocupada/em uso: a mensagem crua do Chromium ('Failed to allocate
 * videosource') não deve chegar ao usuário. */
const VIDEO_BUSY_MESSAGE =
  "Não foi possível acessar a câmera. Ela pode estar em uso por outro aplicativo — feche-o e tente novamente.";
const MIC_BUSY_MESSAGE =
  "Não foi possível acessar o microfone. Ele pode estar em uso por outro aplicativo — feche-o e tente novamente.";

/** Intervalos entre as tentativas (a primeira tentativa é imediata). */
const VIDEO_RETRY_DELAYS_MS = [250, 700] as const;
const SIMPLE_VIDEO_CONSTRAINTS: MediaStreamConstraints = { audio: false, video: true };

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "";
}

function errorDetail(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "";
}

function isTransientMediaError(error: unknown): boolean {
  if (error instanceof SupportCallMediaError) return false;
  const name = errorName(error);
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") return true;
  return /failed to allocate videosource|could not start video source|starting videoinput failed|device (?:is )?in use|in use by another/i.test(
    errorDetail(error),
  );
}

function mediaError(error: unknown, kind: "audio" | "video"): SupportCallMediaError {
  if (error instanceof SupportCallMediaError) return error;
  const name = errorName(error);
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") {
    return new SupportCallMediaError(
      "media_denied",
      "O navegador não permitiu usar este dispositivo de áudio/vídeo.",
    );
  }
  if (isTransientMediaError(error)) {
    return new SupportCallMediaError("media_failed", kind === "video" ? VIDEO_BUSY_MESSAGE : MIC_BUSY_MESSAGE);
  }
  const message = errorDetail(error) || "Falha ao acessar o dispositivo.";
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
  const name = errorName(error);
  return name === "OverconstrainedError" || name === "NotFoundError" || name === "ConstraintNotSatisfiedError";
}

function applyContentHint(track: MediaStreamTrack, kind: "audio" | "video"): void {
  try {
    track.contentHint = kind === "audio" ? "speech" : "motion";
  } catch {
    // Melhor esforço: nem todo navegador ou ambiente de teste suporta contentHint.
  }
}

function waitForRetry(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Vídeo: retry transitório com backoff curto (NotReadableError/TrackStartError/
 * AbortError/'Failed to allocate videosource') e, se persistir, uma tentativa
 * simples {video:true}. Erros de constraint ainda removem o deviceId antes.
 */
async function acquireVideoStream(
  mediaDevices: MediaDevices,
  deviceId: string | null | undefined,
  constraints: MediaStreamConstraints,
  baseConstraints: MediaTrackConstraints,
): Promise<MediaStream> {
  let nextConstraints = constraints;
  let retries = 0;
  let triedSimple = false;

  for (;;) {
    try {
      return await mediaDevices.getUserMedia(nextConstraints);
    } catch (error) {
      if (deviceId && nextConstraints === constraints && isDeviceConstraintError(error)) {
        nextConstraints = { audio: false, video: baseConstraints };
        continue;
      }
      if (isDeviceConstraintError(error) && !triedSimple) {
        triedSimple = true;
        nextConstraints = SIMPLE_VIDEO_CONSTRAINTS;
        continue;
      }
      if (isTransientMediaError(error)) {
        if (retries < VIDEO_RETRY_DELAYS_MS.length) {
          const delay = VIDEO_RETRY_DELAYS_MS[retries];
          retries += 1;
          await waitForRetry(delay);
          continue;
        }
        if (!triedSimple) {
          triedSimple = true;
          nextConstraints = SIMPLE_VIDEO_CONSTRAINTS;
          continue;
        }
      }
      throw error;
    }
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
    if (kind === "video") {
      stream = await acquireVideoStream(mediaDevices, deviceId, constraints, baseConstraints);
    } else {
      try {
        stream = await mediaDevices.getUserMedia(constraints);
      } catch (error) {
        if (deviceId && isDeviceConstraintError(error)) {
          stream = await mediaDevices.getUserMedia({ audio: baseConstraints, video: false });
        } else {
          throw error;
        }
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
    throw mediaError(error, kind);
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
