import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupportCallDto, SupportCallParticipantDto } from "@/api/support-calls";
import type { SupportCallRemoteStream } from "@/hooks/useSupportCallController";
import type { SupportCallMeshPeerSnapshot, SupportCallMeshState, SupportCallSessionState } from "@/modules/support-call";
import { SupportCallRemoteMedia } from "./SupportCallRemoteMedia";

const SESSION_ID = "session-1";
const SELF_ID = "self-p";
const PEER_A = "peer-a";
const PEER_B = "peer-b";

class FakeTrack extends EventTarget {
  muted = false;
  readyState: MediaStreamTrackState = "live";

  constructor(
    readonly kind: "audio" | "video",
    readonly id: string,
  ) {
    super();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.dispatchEvent(new Event(muted ? "mute" : "unmute"));
  }
}

class FakeMediaStream extends EventTarget {
  private readonly audio: FakeTrack[] = [];
  private readonly video: FakeTrack[] = [];

  addAudio(track: FakeTrack): void {
    this.audio.push(track);
    this.dispatchEvent(new Event("addtrack"));
  }

  addVideo(track: FakeTrack): void {
    this.video.push(track);
    this.dispatchEvent(new Event("addtrack"));
  }

  getTracks(): MediaStreamTrack[] {
    return [...this.audio, ...this.video] as unknown as MediaStreamTrack[];
  }

  getAudioTracks(): MediaStreamTrack[] {
    return this.audio as unknown as MediaStreamTrack[];
  }

  getVideoTracks(): MediaStreamTrack[] {
    return this.video as unknown as MediaStreamTrack[];
  }
}

function makeStream(options: { audio?: boolean; video?: boolean } = {}): {
  stream: FakeMediaStream;
  audioTrack?: FakeTrack;
  videoTrack?: FakeTrack;
} {
  const stream = new FakeMediaStream();
  let audioTrack: FakeTrack | undefined;
  let videoTrack: FakeTrack | undefined;
  if (options.audio) {
    audioTrack = new FakeTrack("audio", "audio-track");
    stream.addAudio(audioTrack);
  }
  if (options.video) {
    videoTrack = new FakeTrack("video", "video-track");
    stream.addVideo(videoTrack);
  }
  return { stream, audioTrack, videoTrack };
}

function participant(
  id: string,
  name: string,
  role: SupportCallParticipantDto["role"] = "Guest",
): SupportCallParticipantDto {
  return { id, displayName: name, role, status: "Active", userId: null };
}

function peer(peerId: string, connectionState: RTCPeerConnectionState = "connected"): SupportCallMeshPeerSnapshot {
  return {
    peerId,
    role: "offerer",
    generation: 1,
    connectionState,
    iceConnectionState: connectionState === "connected" ? "connected" : "disconnected",
    hasRemoteAudio: true,
    hasRemoteVideo: true,
  };
}

function makeState(overrides: Partial<SupportCallSessionState> = {}): SupportCallSessionState {
  const call: SupportCallDto = {
    id: "call-1",
    chatSessionId: SESSION_ID,
    ticketId: "ticket-1",
    agentId: "agent-1",
    status: "Active",
    version: 3,
    initiatedByUserId: "owner-user",
    createdAt: "2026-12-19T22:00:00Z",
    ringExpiresAt: "2026-12-19T22:01:00Z",
    participants: [
      participant(SELF_ID, "Ana Responsável", "Host"),
      participant(PEER_A, "Carlos Apoio"),
      participant(PEER_B, "Bia Apoio"),
      participant("end-p", "Pessoa atendida", "EndUser"),
    ],
  };
  const mesh: SupportCallMeshState = {
    selfId: SELF_ID,
    phase: "connected",
    peers: [peer(PEER_A)],
    localAudioMuted: false,
    localVideoMuted: false,
    hasLocalAudioTrack: true,
    hasLocalVideoTrack: false,
  };
  return {
    sessionId: SESSION_ID,
    phase: "active",
    connection: "connected",
    transport: "connected",
    call,
    me: call.participants[0],
    local: {
      participantId: SELF_ID,
      role: "Host",
      generation: 1,
      leaseExpiresAt: "2026-12-19T22:05:00Z",
    },
    mesh,
    media: {
      audioMuted: false,
      videoMuted: false,
      hasAudioTrack: true,
      hasVideoTrack: false,
      audioDeviceId: null,
      videoDeviceId: null,
    },
    canJoin: false,
    busy: null,
    error: null,
    ...overrides,
  };
}

function entry(peerId: string, stream: FakeMediaStream, revision = 1): SupportCallRemoteStream {
  return { peerId, stream: stream as unknown as MediaStream, revision };
}

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("SupportCallRemoteMedia", () => {
  it("cria exatamente um sink de áudio por par remoto e um vídeo mudo pela mesma stream", () => {
    const first = makeStream({ audio: true, video: true });
    const second = makeStream({ audio: true });
    const state = makeState({ mesh: { ...makeState().mesh!, peers: [peer(PEER_A), peer(PEER_B)] } });
    const { container } = render(
      <SupportCallRemoteMedia state={state} streams={[entry(PEER_A, first.stream), entry(PEER_B, second.stream)]} />,
    );

    const audios = Array.from(container.querySelectorAll("audio"));
    expect(audios).toHaveLength(2);
    expect(audios.map((audio) => audio.dataset.supportCallAudio).sort()).toEqual([PEER_A, PEER_B]);
    for (const audio of audios) {
      expect(audio.muted).toBe(false);
      expect(audio.autoplay).toBe(true);
      expect(audio.controls).toBe(false);
    }
    expect(audios.find((audio) => audio.dataset.supportCallAudio === PEER_A)?.srcObject).toBe(first.stream);
    expect(audios.find((audio) => audio.dataset.supportCallAudio === PEER_B)?.srcObject).toBe(second.stream);

    const videos = Array.from(container.querySelectorAll("video"));
    expect(videos).toHaveLength(1);
    expect(videos[0].muted).toBe(true);
    expect(videos[0].srcObject).toBe(first.stream);
    expect(videos[0].hasAttribute("controls")).toBe(false);
    expect(screen.getByRole("group", { name: "Vídeo de Carlos Apoio" })).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Vídeo de Bia Apoio" })).getByText("Câmera desligada")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a nova track de vídeo no mesmo stream reavalia o tile; mutar a câmera troca por placeholder e desliga o srcObject", async () => {
    const media = makeStream({ audio: true });
    const { container, rerender } = render(
      <SupportCallRemoteMedia state={makeState()} streams={[entry(PEER_A, media.stream, 1)]} />,
    );
    expect(container.querySelector("video")).toBeNull();
    expect(screen.getByText("Câmera desligada")).toBeTruthy();

    media.videoTrack = new FakeTrack("video", "video-track");
    act(() => media.stream.addVideo(media.videoTrack!));
    rerender(<SupportCallRemoteMedia state={makeState()} streams={[entry(PEER_A, media.stream, 2)]} />);

    const displayed = container.querySelector("video");
    expect(displayed).not.toBeNull();
    expect(displayed?.muted).toBe(true);
    expect(displayed?.srcObject).toBe(media.stream);
    expect(screen.queryByText("Câmera desligada")).toBeNull();
    expect(container.querySelectorAll("audio")).toHaveLength(1);

    // replaceTrack(null) no par remoto deixa a receiver track muda (ou ended).
    act(() => media.videoTrack!.setMuted(true));
    await waitFor(() => expect(container.querySelector("video")).toBeNull());
    expect(screen.getByText("Câmera desligada")).toBeTruthy();
    expect(displayed?.srcObject).toBeNull();

    act(() => media.videoTrack!.setMuted(false));
    await waitFor(() => expect(container.querySelector("video")).not.toBeNull());
    expect(container.querySelector("video")?.srcObject).toBe(media.stream);
  });

  it("usa placeholder de reconexão quando o peer cai, sem som duplicado no vídeo", async () => {
    const media = makeStream({ audio: true, video: true });
    const { container, rerender } = render(
      <SupportCallRemoteMedia state={makeState()} streams={[entry(PEER_A, media.stream)]} />,
    );
    expect(container.querySelector("video")).not.toBeNull();

    const disconnected = makeState();
    disconnected.mesh = { ...disconnected.mesh!, peers: [peer(PEER_A, "disconnected")] };
    rerender(<SupportCallRemoteMedia state={disconnected} streams={[entry(PEER_A, media.stream)]} />);
    await waitFor(() => expect(container.querySelector("video")).toBeNull());
    expect(screen.getByText("Reconectando vídeo…")).toBeTruthy();
    expect(container.querySelectorAll("audio")).toHaveLength(1);

    const reconnected = makeState();
    reconnected.mesh = { ...reconnected.mesh!, peers: [peer(PEER_A, "connected")] };
    rerender(<SupportCallRemoteMedia state={reconnected} streams={[entry(PEER_A, media.stream)]} />);
    await waitFor(() => expect(container.querySelector("video")).not.toBeNull());
    expect(screen.queryByText("Reconectando vídeo…")).toBeNull();
  });

  it("autoplay bloqueado mostra alerta e o botão chama play diretamente no gesto, limpando o aviso ao funcionar", async () => {
    const media = makeStream({ audio: true });
    const playSpy = vi.mocked(HTMLMediaElement.prototype.play);
    playSpy.mockRejectedValue(new DOMException("Autoplay bloqueado", "NotAllowedError"));

    render(<SupportCallRemoteMedia state={makeState()} streams={[entry(PEER_A, media.stream)]} />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("O navegador bloqueou o áudio automático da chamada.");
    const activate = screen.getByRole("button", { name: "Ativar som da chamada" });
    const callsBefore = playSpy.mock.calls.length;

    playSpy.mockResolvedValue(undefined);
    fireEvent.click(activate);
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(playSpy.mock.calls.length).toBeGreaterThan(callsBefore);
  });

  it("desmontar o stream e sair da chamada removem o sink e limpam o srcObject", async () => {
    const media = makeStream({ audio: true, video: true });
    const { container, rerender, unmount } = render(
      <SupportCallRemoteMedia state={makeState()} streams={[entry(PEER_A, media.stream)]} />,
    );
    const audio = container.querySelector("audio")!;
    expect(audio.srcObject).toBe(media.stream);

    rerender(<SupportCallRemoteMedia state={makeState()} streams={[]} />);
    await waitFor(() => expect(container.querySelector("audio")).toBeNull());
    expect(audio.srcObject).toBeNull();
    expect(container.querySelector("video")).toBeNull();
    expect(screen.getByText("Câmera desligada")).toBeTruthy();

    rerender(<SupportCallRemoteMedia state={makeState({ local: null, mesh: null })} streams={[]} />);
    expect(container.firstChild).toBeNull();
    unmount();
  });
});
