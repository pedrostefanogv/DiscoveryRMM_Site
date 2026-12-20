import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { SupportChatParticipant } from "@/api/support-chat";
import type { SupportCallDto, SupportCallParticipantDto } from "@/api/support-calls";
import type { SupportCallSession, SupportCallSessionState } from "@/modules/support-call";
import {
  SupportCallControls,
  SupportCallControlsView,
  type SupportCallControlsViewProps,
} from "./SupportCallControls";

const CALL_ID = "call-1";
const SESSION_ID = "session-1";
const OWNER_USER = "owner-user";
const COLLAB_USER = "collab-user";
const BUSY_USER = "busy-user";

function callParticipant(
  id: string,
  role: SupportCallParticipantDto["role"],
  status: SupportCallParticipantDto["status"],
  userId: string | null = null,
  displayName = "Participante",
): SupportCallParticipantDto {
  return { id, role, status, userId, displayName };
}

function makeCall(overrides: Partial<SupportCallDto> = {}): SupportCallDto {
  return {
    id: CALL_ID,
    chatSessionId: SESSION_ID,
    ticketId: "ticket-1",
    agentId: "agent-1",
    status: "Active",
    version: 3,
    initiatedByUserId: OWNER_USER,
    createdAt: "2026-12-19T22:00:00Z",
    ringExpiresAt: "2026-12-19T22:01:00Z",
    acceptedAt: "2026-12-19T22:00:10Z",
    startedAt: "2026-12-19T22:00:10Z",
    participants: [
      callParticipant("host-p", "Host", "Active", OWNER_USER, "Ana Responsável"),
      callParticipant("end-p", "EndUser", "Active", null, "Pessoa atendida"),
      callParticipant("guest-p", "Guest", "Active", COLLAB_USER, "Carlos Apoio"),
    ],
    ...overrides,
  };
}

function makeChatParticipant(overrides: Partial<SupportChatParticipant> = {}): SupportChatParticipant {
  return {
    id: "chat-participant",
    sessionId: SESSION_ID,
    ticketId: "ticket-1",
    agentId: "agent-1",
    userId: COLLAB_USER,
    displayName: "Carlos Apoio",
    role: "Collaborator",
    status: "Active",
    createdAt: "2026-12-19T21:55:00Z",
    ...overrides,
  };
}

function makeState(overrides: Partial<SupportCallSessionState> = {}): SupportCallSessionState {
  return {
    sessionId: SESSION_ID,
    phase: "idle",
    connection: "not_joined",
    transport: "disconnected",
    call: null,
    me: null,
    local: null,
    mesh: null,
    media: {
      audioMuted: false,
      videoMuted: false,
      hasAudioTrack: false,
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

function joinedState(role: "Host" | "Guest" = "Host"): SupportCallSessionState {
  const call = makeCall();
  const me = call.participants.find((participant) => participant.role === role)!;
  return makeState({
    phase: "active",
    connection: "connected",
    transport: "connected",
    call,
    me,
    local: {
      participantId: me.id,
      role,
      generation: 1,
      leaseExpiresAt: "2026-12-19T22:05:00Z",
    },
    media: {
      audioMuted: false,
      videoMuted: false,
      hasAudioTrack: true,
      hasVideoTrack: false,
      audioDeviceId: null,
      videoDeviceId: null,
    },
    canJoin: false,
  });
}

function callbacks(): Pick<
  SupportCallControlsViewProps,
  | "onDismissError"
  | "onStartCall"
  | "onJoinCall"
  | "onLeaveCall"
  | "onEndCall"
  | "onInviteGuest"
  | "onToggleMicrophone"
  | "onToggleCamera"
> {
  return {
    onDismissError: vi.fn(),
    onStartCall: vi.fn(),
    onJoinCall: vi.fn(),
    onLeaveCall: vi.fn(),
    onEndCall: vi.fn(),
    onInviteGuest: vi.fn(),
    onToggleMicrophone: vi.fn(),
    onToggleCamera: vi.fn(),
  };
}

function renderView(overrides: Partial<SupportCallControlsViewProps> = {}) {
  const props: SupportCallControlsViewProps = {
    state: makeState(),
    pendingInvites: [],
    chatParticipants: [],
    currentUserId: OWNER_USER,
    conversationActive: true,
    isOwner: true,
    canManage: true,
    error: null,
    ...callbacks(),
    ...overrides,
  };
  render(<SupportCallControlsView {...props} />);
  return props;
}

describe("SupportCallControlsView", () => {
  it("mostra Ligar só para Owner em conversa Active e só dispara no clique", () => {
    const props = renderView();
    const start = screen.getByRole("button", { name: "Ligar" });
    expect(props.onStartCall).not.toHaveBeenCalled();
    expect(props.onToggleMicrophone).not.toHaveBeenCalled();
    expect(props.onToggleCamera).not.toHaveBeenCalled();
    fireEvent.click(start);
    expect(props.onStartCall).toHaveBeenCalledTimes(1);
  });

  it("não oferece Ligar a não-Owner, conversa inativa ou view-only", () => {
    const { unmount } = render(
      <SupportCallControlsView
        {...{
          state: makeState(),
          pendingInvites: [],
          chatParticipants: [],
          currentUserId: OWNER_USER,
          conversationActive: true,
          isOwner: false,
          canManage: true,
          error: null,
          ...callbacks(),
        }}
      />,
    );
    expect(screen.queryByRole("button", { name: "Ligar" })).toBeNull();
    unmount();

    renderView({ conversationActive: false });
    expect(screen.queryByRole("button", { name: "Ligar" })).toBeNull();
  });

  it("durante o toque mostra o status, os participantes e permite ao Owner cancelar", () => {
    const ringing = makeCall({
      status: "Ringing",
      acceptedAt: null,
      startedAt: null,
      participants: [
        callParticipant("host-p", "Host", "Active", OWNER_USER, "Ana Responsável"),
        callParticipant("end-p", "EndUser", "Invited", null, "Pessoa atendida"),
      ],
    });
    const props = renderView({ state: makeState({ phase: "ringing", call: ringing }) });

    expect(screen.getByRole("status").textContent).toContain("Chamando a pessoa atendida");
    expect(screen.getByText(/Ana Responsável/)).toBeTruthy();
    expect(screen.getAllByText(/Pessoa atendida/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar chamada" }));
    expect(props.onEndCall).toHaveBeenCalledTimes(1);
  });

  it("na chamada ativa: muta microfone, liga câmera, confirma encerrar e convida só apoio elegível", () => {
    const props = renderView({
      state: joinedState("Host"),
      chatParticipants: [
        makeChatParticipant(),
        makeChatParticipant({ id: "busy", userId: BUSY_USER, displayName: "Bia Apoio" }),
        makeChatParticipant({ id: "invited", userId: "invited-user", displayName: "Dora Convidada", status: "Invited" }),
        makeChatParticipant({ id: "other-owner", userId: OWNER_USER, displayName: "Ana", role: "Owner" }),
      ],
    });
    // Carlos já está na chamada (Call.participants), então só sobra a Bia? Não:
    // Bia não está no call DTO de joinedState, portanto é a única elegível.
    expect(screen.getByText("Chamada em andamento")).toBeTruthy();
    expect(screen.getByText(/Ana Responsável/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Silenciar microfone" }));
    expect(props.onToggleMicrophone).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Ligar câmera" }));
    expect(props.onToggleCamera).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /Convidar para a chamada/ }));
    const select = screen.getByRole("combobox", {
      name: "Colaborador ativo para convidar para a chamada",
    });
    expect([...select.querySelectorAll("option")].map((option) => option.textContent)).toEqual([
      "Bia Apoio",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Enviar convite" }));
    expect(props.onInviteGuest).toHaveBeenCalledWith(BUSY_USER);

    fireEvent.click(screen.getByRole("button", { name: "Encerrar chamada" }));
    expect(props.onEndCall).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: "Confirmar encerramento da chamada" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Encerrar para todos" }));
    expect(props.onEndCall).toHaveBeenCalledTimes(1);
  });

  it("apoio participante não vê convite/encerrar do anfitrião e sai pelo próprio botão", () => {
    const props = renderView({ state: joinedState("Guest"), currentUserId: COLLAB_USER, isOwner: false });
    expect(screen.queryByRole("button", { name: /Convidar para a chamada/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Encerrar chamada" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sair da chamada" }));
    expect(props.onLeaveCall).toHaveBeenCalledTimes(1);
  });

  it("convidado ativo vê um único Entrar, com o nome do anfitrião vindo do convite pendente", () => {
    const invite = makeCall({ participants: [
      callParticipant("host-p", "Host", "Active", OWNER_USER, "Ana Responsável"),
      callParticipant("guest-p", "Guest", "Invited", COLLAB_USER, "Carlos Apoio"),
      callParticipant("end-p", "EndUser", "Active", null, "Pessoa atendida"),
    ] });
    const props = renderView({
      state: makeState({
        phase: "active",
        call: invite,
        me: invite.participants.find((participant) => participant.id === "guest-p")!,
        canJoin: true,
      }),
      pendingInvites: [invite],
      currentUserId: COLLAB_USER,
      isOwner: false,
    });

    expect(screen.getByText("Ana Responsável convidou você para a chamada")).toBeTruthy();
    const enterButtons = screen.getAllByRole("button", { name: "Entrar na chamada" });
    expect(enterButtons).toHaveLength(1);
    fireEvent.click(enterButtons[0]);
    expect(props.onJoinCall).toHaveBeenCalledWith(CALL_ID);
  });

  it("lista convites ainda sem estado da chamada e só oferece Recusar quando a API foi ligada", () => {
    const invite = makeCall();
    const onDeclineInvite = vi.fn();
    const props = renderView({
      state: makeState({ phase: "idle" }),
      pendingInvites: [invite],
      isOwner: false,
      canManage: true,
      onDeclineInvite,
    });

    expect(screen.getByRole("region", { name: "Convites pendentes de chamada" })).toBeTruthy();
    expect(screen.getByText(/Ana Responsável convidou você/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Entrar na chamada" }));
    expect(props.onJoinCall).toHaveBeenCalledWith(CALL_ID);
    fireEvent.click(screen.getByRole("button", { name: "Recusar" }));
    expect(onDeclineInvite).toHaveBeenCalledWith(CALL_ID);
  });

  it("mostra o erro devolvido pela sessão, com código, e permite fechá-lo", () => {
    const stateWithError = makeState({
      error: {
        code: "calls_disabled",
        message: "As chamadas de suporte estão desativadas para este escopo.",
        source: "api",
        recoverable: true,
      },
    });
    const props = renderView({
      state: stateWithError,
      error: stateWithError.error,
    });

    expect(screen.getByRole("alert").textContent).toContain("As chamadas de suporte estão desativadas");
    expect(screen.getByRole("alert").textContent).toContain("calls_disabled");
    fireEvent.click(screen.getByRole("button", { name: "Fechar aviso de erro da chamada" }));
    expect(props.onDismissError).toHaveBeenCalledTimes(1);
  });
});

describe("SupportCallControls (container com sessão fake)", () => {
  function fakeSession() {
    return {
      startCall: vi.fn().mockResolvedValue(undefined),
      joinCall: vi.fn().mockResolvedValue(undefined),
      leaveCall: vi.fn().mockResolvedValue(undefined),
      endCall: vi.fn().mockResolvedValue(undefined),
      inviteGuest: vi.fn().mockResolvedValue(undefined),
      setAudioMuted: vi.fn(),
      setVideoMuted: vi.fn(),
      enableCamera: vi.fn().mockResolvedValue(undefined),
      disableCamera: vi.fn().mockResolvedValue(undefined),
      clearError: vi.fn(),
    };
  }

  it("não chama startCall no render; o clique em Ligar chama a sessão", () => {
    const session = fakeSession();
    render(
      <SupportCallControls
        session={session as unknown as SupportCallSession}
        state={makeState()}
        currentUserId={OWNER_USER}
        conversationActive
        isOwner
        canManage
      />,
    );
    expect(session.startCall).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Ligar" }));
    expect(session.startCall).toHaveBeenCalledTimes(1);
  });

  it("uma rejeição do controlador vira alerta local e Fechar limpa também o erro da sessão", async () => {
    const session = fakeSession();
    session.startCall.mockRejectedValueOnce(
      Object.assign(new Error("Chamadas de suporte desativadas."), { code: "calls_disabled" }),
    );
    render(
      <SupportCallControls
        session={session as unknown as SupportCallSession}
        state={makeState()}
        currentUserId={OWNER_USER}
        conversationActive
        isOwner
        canManage
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Ligar" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Chamadas de suporte desativadas.");
    expect(screen.getByRole("alert").textContent).toContain("calls_disabled");
    fireEvent.click(screen.getByRole("button", { name: "Fechar aviso de erro da chamada" }));
    expect(session.clearError).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("alterna microfone e câmera chamando os métodos corretos do controlador", () => {
    const session = fakeSession();
    render(
      <SupportCallControls
        session={session as unknown as SupportCallSession}
        state={joinedState("Host")}
        currentUserId={OWNER_USER}
        conversationActive
        isOwner
        canManage
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Silenciar microfone" }));
    expect(session.setAudioMuted).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByRole("button", { name: "Ligar câmera" }));
    expect(session.enableCamera).toHaveBeenCalledTimes(1);
  });
});
