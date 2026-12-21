import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupportCallDto, SupportCallParticipantDto } from "@/api/support-calls";
import type { SupportCallRemoteStream } from "@/hooks/useSupportCallController";
import type { SupportCallMeshPeerSnapshot, SupportCallMeshState, SupportCallSessionState } from "@/modules/support-call";
import { SupportCallRemoteMedia, SupportCallVideoOverlay } from "./SupportCallRemoteMedia";

const SESSION_ID = "session-1";
const SELF_ID = "self-p";
const PEER_A = "peer-a";
const PEER_B = "peer-b";

class FakeTrack extends EventTarget {
  muted = false;
  readyState: MediaStreamTrackState = "live";
  constructor(readonly kind: "audio" | "video", readonly id: string) {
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

function peer(
  peerId: string,
  connectionState: RTCPeerConnectionState = "connected",
): SupportCallMeshPeerSnapshot {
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

function twoPeersState(): SupportCallSessionState {
  const state = makeState();
  return makeState({ mesh: { ...state.mesh!, peers: [peer(PEER_A), peer(PEER_B)] } });
}

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("SupportCallRemoteMedia — somente áudio oculto", () => {
  it("cria um sink de áudio por par remoto e não renderiza vídeo, tile nem placeholder", () => {
    const first = makeStream({ audio: true, video: true });
    const second = makeStream({ audio: true });
    const { container } = render(
      <SupportCallRemoteMedia
        state={twoPeersState()}
        streams={[entry(PEER_A, first.stream), entry(PEER_B, second.stream)]}
      />,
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
    expect(container.querySelectorAll("video")).toHaveLength(0);
    expect(screen.queryByRole("region", { name: "Vídeo da chamada" })).toBeNull();
    expect(screen.queryByText("Câmera desligada")).toBeNull();
    expect(screen.queryByText(/Reconectando vídeo/)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("autoplay bloqueado mostra alerta e o botão chama play no gesto, limpando o aviso", async () => {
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

    rerender(<SupportCallRemoteMedia state={makeState({ local: null, mesh: null })} streams={[]} />);
    expect(container.firstChild).toBeNull();
    unmount();
  });
});

describe("SupportCallVideoOverlay — vídeo apenas com track viva", () => {
  it("não renderiza nada com áudio sozinho e só revela o botão quando chega vídeo vivo", async () => {
    const first = makeStream({ audio: true });
    const second = makeStream({ audio: true });
    const { container } = render(
      <SupportCallVideoOverlay
        state={twoPeersState()}
        streams={[entry(PEER_A, first.stream), entry(PEER_B, second.stream)]}
      />,
    );
    expect(container.firstChild).toBeNull();
    expect(screen.queryByRole("button", { name: /Abrir vídeo da chamada/ })).toBeNull();
    expect(screen.queryByText("Câmera desligada")).toBeNull();

    const track = new FakeTrack("video", "video-a");
    act(() => first.stream.addVideo(track));
    const toggle = await screen.findByTestId("support-call-video-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.textContent).toContain("Vídeo");
    expect(toggle.textContent).toContain("1");
    expect(screen.getByRole("region", { name: "Vídeo da chamada" })).toBeTruthy();

    // Track adicionada via addtrack também escuta mute/unmute/ended.
    // Auto-abre na primeira câmera remota; ao mutar, esconde tudo e ao desmutar reabre sem roubar foco.
    expect(screen.getByRole("region", { name: "Vídeo da chamada" })).toBeTruthy();
    act(() => track.setMuted(true));
    await waitFor(() => expect(screen.queryByTestId("support-call-video-toggle")).toBeNull());
    act(() => track.setMuted(false));
    const toggleAfterUnmute = await screen.findByTestId("support-call-video-toggle");

    const overlay = screen.getByRole("region", { name: "Vídeo da chamada" });
    expect(toggleAfterUnmute.getAttribute("aria-expanded")).toBe("true");
    const videos = overlay.querySelectorAll("video");
    expect(videos).toHaveLength(1);
    expect(videos[0].muted).toBe(true);
    expect(videos[0].srcObject).toBe(first.stream);
    expect(within(overlay).getByText("Carlos Apoio")).toBeTruthy();
    expect(within(overlay).queryByText("Bia Apoio")).toBeNull();
    expect(within(overlay).queryByText("Câmera desligada")).toBeNull();
  });

  it("mantém o gatilho montado, foca o painel ao abrir manualmente e devolve o foco ao recolher", () => {
    const media = makeStream({ audio: true, video: true });
    render(<SupportCallVideoOverlay state={makeState()} streams={[entry(PEER_A, media.stream)]} />);
    const trigger = screen.getByTestId("support-call-video-toggle");
    // Auto-open na 1ª câmera remota não rouba o foco.
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).not.toBe(screen.getByRole("region", { name: "Vídeo da chamada" }));

    // Recolher manualmente fecha e devolve o foco ao gatilho.
    fireEvent.click(trigger);
    expect(screen.queryByRole("region", { name: "Vídeo da chamada" })).toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);

    // Abrir manualmente foca o painel.
    fireEvent.click(trigger);
    const overlay = screen.getByRole("region", { name: "Vídeo da chamada" });
    expect(trigger.isConnected).toBe(true);
    expect(screen.getByTestId("support-call-video-toggle")).toBe(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(overlay);

    // O próprio gatilho recolhe e recebe o foco de volta.
    fireEvent.click(trigger);
    expect(screen.queryByRole("region", { name: "Vídeo da chamada" })).toBeNull();
    expect(screen.getByTestId("support-call-video-toggle")).toBe(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
  });

  it("Escape fecha o painel e devolve o foco ao gatilho", () => {
    const media = makeStream({ audio: true, video: true });
    render(<SupportCallVideoOverlay state={makeState()} streams={[entry(PEER_A, media.stream)]} />);
    const trigger = screen.getByTestId("support-call-video-toggle");
    // Recolhe do auto-open e abre manualmente para verificar foco + Escape.
    fireEvent.click(trigger);
    fireEvent.click(trigger);
    expect(screen.getByRole("region", { name: "Vídeo da chamada" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "Vídeo da chamada" }));

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Vídeo da chamada" })).toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
  });

  it("mudo/ended esconde o overlay e o botão; desmutar restaura o que estava aberto", async () => {
    const media = makeStream({ audio: true, video: true });
    render(<SupportCallVideoOverlay state={makeState()} streams={[entry(PEER_A, media.stream)]} />);
    const overlay = screen.getByRole("region", { name: "Vídeo da chamada" });
    const video = overlay.querySelector("video")!;

    act(() => media.videoTrack!.setMuted(true));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Vídeo da chamada" })).toBeNull());
    expect(screen.queryByTestId("support-call-video-toggle")).toBeNull();
    expect(screen.queryByText("Câmera desligada")).toBeNull();
    expect(video.srcObject).toBeNull();

    act(() => media.videoTrack!.setMuted(false));
    await waitFor(() => expect(screen.getByRole("region", { name: "Vídeo da chamada" })).toBeTruthy());
    expect(screen.getByRole("region", { name: "Vídeo da chamada" }).querySelector("video")?.srcObject)
      .toBe(media.stream);
  });

  it("some quando a track acaba e quando o peer desconecta; não deixa placeholder", async () => {
    const media = makeStream({ audio: true, video: true });
    const { rerender, container } = render(
      <SupportCallVideoOverlay state={makeState()} streams={[entry(PEER_A, media.stream)]} />,
    );
    expect(screen.getByRole("region", { name: "Vídeo da chamada" })).toBeTruthy();

    const disconnected = makeState();
    disconnected.mesh = { ...disconnected.mesh!, peers: [peer(PEER_A, "disconnected")] };
    rerender(<SupportCallVideoOverlay state={disconnected} streams={[entry(PEER_A, media.stream)]} />);
    await waitFor(() => expect(screen.queryByRole("region", { name: "Vídeo da chamada" })).toBeNull());
    expect(screen.queryByTestId("support-call-video-toggle")).toBeNull();
    expect(screen.queryByText(/Reconectando vídeo/)).toBeNull();

    rerender(<SupportCallVideoOverlay state={makeState()} streams={[entry(PEER_A, media.stream)]} />);
    await waitFor(() => expect(screen.getByRole("region", { name: "Vídeo da chamada" })).toBeTruthy());

    act(() => {
      media.videoTrack!.readyState = "ended";
      media.videoTrack!.dispatchEvent(new Event("ended"));
    });
    await waitFor(() => expect(container.firstChild).toBeNull());
    expect(screen.queryByText("Câmera desligada")).toBeNull();
  });

  it("recolher o overlay limpa o srcObject e devolve o botão; desmontar também limpa", async () => {
    const media = makeStream({ audio: true, video: true });
    const { unmount } = render(
      <SupportCallVideoOverlay state={makeState()} streams={[entry(PEER_A, media.stream)]} />,
    );
    const overlay = screen.getByRole("region", { name: "Vídeo da chamada" });
    const video = overlay.querySelector("video")!;
    const trigger = screen.getByTestId("support-call-video-toggle");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(within(overlay).getByRole("button", { name: "Fechar painel de vídeo" }));
    expect(screen.queryByRole("region", { name: "Vídeo da chamada" })).toBeNull();
    expect(screen.getByTestId("support-call-video-toggle")).toBe(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
    expect(video.srcObject).toBeNull();

    fireEvent.click(screen.getByTestId("support-call-video-toggle"));
    const reopened = screen.getByRole("region", { name: "Vídeo da chamada" });
    const secondVideo = reopened.querySelector("video")!;
    expect(secondVideo.srcObject).toBe(media.stream);
    unmount();
    expect(secondVideo.srcObject).toBeNull();
  });

  it("usa sr-only nos sinks de áudio e tenta play novamente em AbortError", async () => {
    const media = makeStream({ audio: true });
    const playSpy = vi.mocked(HTMLMediaElement.prototype.play);
    playSpy
      .mockRejectedValueOnce(new DOMException("Interrompido", "AbortError"))
      .mockResolvedValueOnce(undefined);

    const { container } = render(
      <SupportCallRemoteMedia state={makeState()} streams={[entry(PEER_A, media.stream)]} />,
    );
    const audio = container.querySelector("audio")!;
    expect(audio.className).toContain("sr-only");
    expect(audio.className).not.toContain("hidden");

    await waitFor(() => expect(playSpy.mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("renderiza layout PiP com self-preview espelhado ('Você') e alterna expansão do overlay de vídeo", () => {
    const localMedia = makeStream({ video: true });
    const remoteMedia = makeStream({ audio: true, video: true });
    const state = makeState({
      media: {
        audioMuted: false,
        videoMuted: false,
        hasAudioTrack: true,
        hasVideoTrack: true,
        audioDeviceId: null,
        videoDeviceId: null,
      },
      localVideoStream: localMedia.stream as unknown as MediaStream,
    });
    const { rerender } = render(
      <SupportCallVideoOverlay state={state} streams={[entry(PEER_A, remoteMedia.stream)]} />,
    );

    const toggle = screen.getByTestId("support-call-video-toggle");
    expect(toggle.textContent).toContain("2");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");

    const overlay = screen.getByTestId("support-call-video-overlay");
    expect(overlay.dataset.expanded).toBe("false");
    expect(within(overlay).getByTestId("support-call-video-pip")).toBeTruthy();
    expect(within(overlay).getByText("Você")).toBeTruthy();
    const selfVideo = within(overlay).getByLabelText("Vídeo de Você");
    expect(selfVideo.className).toContain("scale-x-[-1]");

    fireEvent.click(screen.getByTestId("support-call-video-expand"));
    expect(overlay.dataset.expanded).toBe("true");

    // Recolher manualmente não reabre automaticamente ao re-renderizar com câmera remota ativa.
    fireEvent.click(toggle);
    expect(screen.queryByTestId("support-call-video-overlay")).toBeNull();
    expect(toggle.className).toContain("bg-primary/15");
    rerender(<SupportCallVideoOverlay state={{ ...state }} streams={[entry(PEER_A, remoteMedia.stream)]} />);
    expect(screen.queryByTestId("support-call-video-overlay")).toBeNull();
    expect(overlay.dataset.expanded).toBe("true");
    expect(overlay.className).toContain("w-[min(36rem,calc(100%-1rem))]");
  });


  it("ao remover o preview local (câmera desligada), desmonta o tile e limpa srcObject", () => {
    const local = makeStream({ video: true });
    const state = makeState({
      media: { ...makeState().media, hasVideoTrack: true, videoMuted: false },
      localVideoStream: local.stream as unknown as MediaStream,
    });
    const { rerender } = render(<SupportCallVideoOverlay state={state} streams={[]} />);
    fireEvent.click(screen.getByTestId("support-call-video-toggle"));
    const selfVideo = screen.getByLabelText("Vídeo de Você") as HTMLVideoElement;
    expect(selfVideo.srcObject).toBe(local.stream);

    rerender(
      <SupportCallVideoOverlay
        state={{
          ...state,
          media: { ...state.media, hasVideoTrack: false },
          localVideoStream: null,
        }}
        streams={[]}
      />,
    );
    expect(screen.queryByLabelText("Vídeo de Você")).toBeNull();
    expect(selfVideo.srcObject).toBeNull();
  });
});
