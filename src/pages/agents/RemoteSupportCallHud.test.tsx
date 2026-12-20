import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupportCallDto, SupportCallParticipantDto } from "@/api/support-calls";
import type { SupportCallRemoteStream } from "@/hooks/useSupportCallController";
import type {
  SupportCallHandoffAvailableMessage,
  SupportCallMeshPeerSnapshot,
  SupportCallMeshState,
  SupportCallSessionState,
} from "@/modules/support-call";

const hookMocks = vi.hoisted(() => ({
  controller: vi.fn(),
  offers: vi.fn(),
}));

vi.mock("@/hooks/useSupportCallController", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/useSupportCallController")>();
  return { ...actual, useSupportCallController: (...args: unknown[]) => hookMocks.controller(...args) };
});

vi.mock("@/hooks/useSupportCallHandoff", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/useSupportCallHandoff")>();
  return { ...actual, useSupportCallHandoffOffers: (...args: unknown[]) => hookMocks.offers(...args) };
});

import { RemoteSupportCallHud } from "./RemoteSupportCallHud";

const AGENT_ID = "agent-1";
const SESSION_ID = "session-1";
const CALL_ID = "call-1";
const SELF_ID = "self-p";
const ENDUSER_ID = "enduser-p";
const CARLOS_ID = "carlos-p";
const BIA_ID = "bia-p";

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

class FakeStream extends EventTarget {
  private readonly tracks: FakeTrack[] = [];

  addTrack(track: FakeTrack): void {
    this.tracks.push(track);
    this.dispatchEvent(new Event("addtrack"));
  }

  getTracks(): MediaStreamTrack[] {
    return this.tracks as unknown as MediaStreamTrack[];
  }

  getAudioTracks(): MediaStreamTrack[] {
    return this.tracks.filter((track) => track.kind === "audio") as unknown as MediaStreamTrack[];
  }

  getVideoTracks(): MediaStreamTrack[] {
    return this.tracks.filter((track) => track.kind === "video") as unknown as MediaStreamTrack[];
  }
}

function participant(
  id: string,
  role: SupportCallParticipantDto["role"],
  displayName: string,
): SupportCallParticipantDto {
  return { id, role, displayName, status: "Active", userId: null };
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

function makeState(): SupportCallSessionState {
  const call: SupportCallDto = {
    id: CALL_ID,
    chatSessionId: SESSION_ID,
    ticketId: "ticket-1",
    agentId: AGENT_ID,
    status: "Active",
    version: 1,
    initiatedByUserId: "owner-user",
    createdAt: "2026-12-19T22:00:00Z",
    ringExpiresAt: "2026-12-19T22:01:00Z",
    participants: [
      participant(SELF_ID, "Host", "Ana Responsável"),
      participant(ENDUSER_ID, "EndUser", "Pessoa atendida"),
      participant(CARLOS_ID, "Guest", "Carlos Apoio"),
      participant(BIA_ID, "Guest", "Bia Sem Câmera"),
    ],
  };
  const mesh: SupportCallMeshState = {
    selfId: SELF_ID,
    phase: "connected",
    peers: [peer(ENDUSER_ID), peer(CARLOS_ID), peer(BIA_ID)],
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
  };
}

function entry(peerId: string, stream: FakeStream, revision = 1): SupportCallRemoteStream {
  return { peerId, stream: stream as unknown as MediaStream, revision };
}

function makeOffer(overrides: Partial<SupportCallHandoffAvailableMessage> = {}): SupportCallHandoffAvailableMessage {
  return {
    v: 1,
    type: "available",
    from: "window-chat",
    agentId: AGENT_ID,
    sessionId: SESSION_ID,
    callId: CALL_ID,
    participantId: "chat-host-participant",
    role: "Host",
    displayName: "Ana Responsável",
    sentAt: 1000,
    ...overrides,
  };
}

function makeSession() {
  return {
    joinCall: vi.fn().mockResolvedValue(undefined),
    leaveCall: vi.fn().mockResolvedValue(undefined),
    endCall: vi.fn().mockResolvedValue(undefined),
    setAudioMuted: vi.fn(),
    setVideoMuted: vi.fn(),
    enableCamera: vi.fn().mockResolvedValue(undefined),
    disableCamera: vi.fn().mockResolvedValue(undefined),
    clearError: vi.fn(),
  };
}

function emptyOffers() {
  return {
    offers: [] as readonly SupportCallHandoffAvailableMessage[],
    claimingKey: null as string | null,
    error: null as string | null,
    clearError: vi.fn(),
    claim: vi.fn().mockResolvedValue(null),
  };
}

type FakeSession = ReturnType<typeof makeSession>;
let controllerValue: {
  session: FakeSession | null;
  state: SupportCallSessionState | null;
  remoteStreams: readonly SupportCallRemoteStream[];
};
let offersValue: ReturnType<typeof emptyOffers>;

function Harness() {
  const boundsRef = useRef<HTMLDivElement | null>(null);
  return (
    <div data-testid="remote-root" ref={boundsRef} className="relative h-dvh">
      <RemoteSupportCallHud agentId={AGENT_ID} boundsRef={boundsRef} />
    </div>
  );
}

function rect(width: number, height: number): DOMRect {
  return { x: 0, y: 0, left: 0, top: 0, right: width, bottom: height, width, height, toJSON: () => ({}) } as DOMRect;
}

beforeEach(() => {
  localStorage.clear();
  hookMocks.controller.mockReset();
  hookMocks.offers.mockReset();
  controllerValue = { session: null, state: null, remoteStreams: [] };
  offersValue = emptyOffers();
  hookMocks.controller.mockImplementation(() => controllerValue);
  hookMocks.offers.mockImplementation(() => offersValue);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.dataset.testid === "remote-root") return rect(1000, 700);
    if (this.dataset.testid === "support-call-hud") return rect(320, 260);
    return rect(0, 0);
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  localStorage.clear();
});

describe("RemoteSupportCallHud — oferta e claim", () => {
  it("oferece Mostrar nesta janela ao receber anúncio do mesmo agent; o clique pede a posse e só então faz joinCall", async () => {
    const session = makeSession();
    controllerValue = { session, state: null, remoteStreams: [] };
    const offer = makeOffer();
    const claim = vi.fn().mockResolvedValue({
      from: "window-chat",
      requestId: "request-1",
      agentId: AGENT_ID,
      sessionId: SESSION_ID,
      callId: CALL_ID,
    });
    offersValue = { ...emptyOffers(), offers: [offer], claim };

    render(<Harness />);
    expect(hookMocks.offers).toHaveBeenCalledWith({ agentId: AGENT_ID });
    expect(hookMocks.controller).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: SESSION_ID, enabled: true }),
    );
    const show = screen.getByRole("button", { name: "Mostrar nesta janela" });
    expect(session.joinCall).not.toHaveBeenCalled();

    fireEvent.click(show);
    await waitFor(() => expect(session.joinCall).toHaveBeenCalledWith(CALL_ID));
    expect(claim).toHaveBeenCalledWith(offer);
  });

  it("Agora não dispensa a oferta localmente sem pedir a chamada", () => {
    controllerValue = { session: makeSession(), state: null, remoteStreams: [] };
    offersValue = { ...emptyOffers(), offers: [makeOffer()] };
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Agora não" }));
    expect(screen.queryByRole("button", { name: "Mostrar nesta janela" })).toBeNull();
    expect(offersValue.claim).not.toHaveBeenCalled();
  });
});

describe("RemoteSupportCallHud — HUD, vídeo e controles", () => {
  function activeMedia() {
    const endStream = new FakeStream();
    const endVideo = new FakeTrack("video", "end-video");
    endStream.addTrack(new FakeTrack("audio", "end-audio"));
    endStream.addTrack(endVideo);
    const carlosStream = new FakeStream();
    carlosStream.addTrack(new FakeTrack("audio", "carlos-audio"));
    carlosStream.addTrack(new FakeTrack("video", "carlos-video"));
    const biaStream = new FakeStream();
    biaStream.addTrack(new FakeTrack("audio", "bia-audio"));
    return {
      endVideo,
      streams: [entry(ENDUSER_ID, endStream), entry(CARLOS_ID, carlosStream), entry(BIA_ID, biaStream)],
    };
  }

  it("monta o HUD dentro da raiz (sem portal), vídeo principal/EndUser e mini-grade só com câmera viva; controles chamam a sessão", () => {
    const media = activeMedia();
    const session = makeSession();
    controllerValue = { session, state: makeState(), remoteStreams: media.streams };
    render(<Harness />);

    const root = screen.getByTestId("remote-root");
    const hud = screen.getByTestId("support-call-hud");
    expect(root.contains(hud)).toBe(true);
    expect(screen.getByLabelText("Vídeo de Pessoa atendida")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Convidados (1)" })).toBeTruthy();
    expect(screen.queryByText("Vídeo da chamada")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Convidados (1)" }));
    expect(screen.getByLabelText("Vídeo de Carlos Apoio")).toBeTruthy();
    expect(screen.queryByLabelText("Vídeo de Bia Sem Câmera")).toBeNull();
    expect(Array.from(root.querySelectorAll("video")).every((video) => video.muted)).toBe(true);
    expect(root.querySelectorAll("audio")).toHaveLength(3);
    expect(Array.from(root.querySelectorAll("audio")).every((audio) => !audio.muted)).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Silenciar microfone" }));
    expect(session.setAudioMuted).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByRole("button", { name: "Ligar câmera" }));
    expect(session.enableCamera).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Encerrar chamada" }));
    expect(session.endCall).toHaveBeenCalledTimes(1);
    expect(session.leaveCall).not.toHaveBeenCalled();
  });

  it("esconde o vídeo e mostra placeholder quando a câmera muteia ou o peer desconecta", async () => {
    const media = activeMedia();
    const session = makeSession();
    const connected = makeState();
    controllerValue = { session, state: connected, remoteStreams: media.streams };
    const { rerender } = render(<Harness />);
    expect(screen.getByLabelText("Vídeo de Pessoa atendida")).toBeTruthy();

    act(() => media.endVideo.setMuted(true));
    await waitFor(() => expect(screen.queryByLabelText("Vídeo de Pessoa atendida")).toBeNull());
    expect(screen.getByText("Vídeo indisponível")).toBeTruthy();

    act(() => media.endVideo.setMuted(false));
    await waitFor(() => expect(screen.getByLabelText("Vídeo de Pessoa atendida")).toBeTruthy());

    const disconnectedState = makeState();
    disconnectedState.mesh = {
      ...disconnectedState.mesh!,
      peers: disconnectedState.mesh!.peers.map((current) =>
        current.peerId === ENDUSER_ID ? peer(ENDUSER_ID, "disconnected") : current,
      ),
    };
    controllerValue = { session, state: disconnectedState, remoteStreams: media.streams };
    rerender(<Harness />);
    await waitFor(() => expect(screen.queryByLabelText("Vídeo de Pessoa atendida")).toBeNull());
    expect(screen.getByText("Reconectando vídeo…")).toBeTruthy();
    expect(screen.queryByLabelText("Vídeo de Carlos Apoio")).toBeNull();

    controllerValue = { session, state: connected, remoteStreams: media.streams };
    rerender(<Harness />);
    await waitFor(() => expect(screen.getByLabelText("Vídeo de Pessoa atendida")).toBeTruthy());
  });
});
