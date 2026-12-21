import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupportChatParticipant } from "@/api/support-chat";
import type {
  SupportCallCapabilitiesDto,
  SupportCallDto,
  SupportCallParticipantDto,
} from "@/api/support-calls";
import type { SupportCallSessionState } from "@/modules/support-call";
import {
  SupportCallControlsView,
  SupportCallHeaderAction,
  supportCallErrorPresentation,
  type SupportCallControlsViewProps,
} from "./SupportCallControls";

const SESSION_ID = "session-1";
const SELF = "self-p";
const GUEST = "guest-p";
const END_USER = "end-p";
const SELF_USER = "user-self";
const GUEST_USER = "user-guest";
const EXTRA_USER = "user-bia";
const OTHER_CALL = "call-other";

function cap(overrides: Partial<SupportCallCapabilitiesDto> = {}): SupportCallCapabilitiesDto {
  return {
    webRtcEnabled: true,
    callsEnabled: true,
    emergencyDisabled: false,
    callAvailable: true,
    callUnavailableReason: "available",
    webRtcSource: "Global",
    callsSource: "Client",
    ...overrides,
  };
}

function callParticipant(
  id: string,
  role: SupportCallParticipantDto["role"],
  displayName: string,
  status: SupportCallParticipantDto["status"] = "Active",
  userId: string | null = null,
): SupportCallParticipantDto {
  return { id, role, displayName, status, userId };
}

function makeCall(overrides: Partial<SupportCallDto> = {}): SupportCallDto {
  return {
    id: "call-1",
    chatSessionId: SESSION_ID,
    ticketId: "ticket-1",
    agentId: "agent-1",
    status: "Active",
    version: 2,
    initiatedByUserId: SELF_USER,
    createdAt: "2026-12-19T22:00:00Z",
    ringExpiresAt: "2026-12-19T22:01:00Z",
    participants: [
      callParticipant(SELF, "Host", "Ana Responsável", "Active", SELF_USER),
      callParticipant(GUEST, "Guest", "Carlos Apoio", "Active", GUEST_USER),
      callParticipant(END_USER, "EndUser", "Pessoa atendida"),
    ],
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
    capabilities: cap(),
    me: null,
    local: null,
    mesh: null,
    media: {
      audioMuted: false,
      videoMuted: false,
      hasAudioTrack: true,
      hasVideoTrack: true,
      audioDeviceId: null,
      videoDeviceId: null,
    },
    canJoin: false,
    busy: null,
    error: null,
    ...overrides,
  };
}

function hostState(overrides: Partial<SupportCallSessionState> = {}): SupportCallSessionState {
  const call = makeCall();
  const host = call.participants[0];
  return makeState({
    phase: "active",
    connection: "connected",
    transport: "connected",
    call,
    me: host,
    local: {
      participantId: SELF,
      role: "Host",
      generation: 1,
      leaseExpiresAt: "2026-12-19T22:00:00Z",
    },
    mesh: {
      selfId: SELF,
      phase: "connected",
      peers: [
        {
          peerId: GUEST,
          role: "offerer",
          generation: 1,
          connectionState: "connected",
          iceConnectionState: "connected",
          hasRemoteAudio: true,
          hasRemoteVideo: false,
        },
      ],
      localAudioMuted: false,
      localVideoMuted: false,
      hasLocalAudioTrack: true,
      hasLocalVideoTrack: true,
    },
    ...overrides,
  });
}

function collaborator(id: string, userId: string, displayName: string): SupportChatParticipant {
  return {
    id,
    sessionId: SESSION_ID,
    userId,
    displayName,
    role: "Collaborator",
    status: "Active",
    createdAt: "2026-12-19T22:00:00Z",
  };
}

const chatParticipants = [
  collaborator("chat-bia", EXTRA_USER, "Bia Apoio"),
  collaborator("chat-guest", GUEST_USER, "Carlos Apoio"),
];

function viewProps(overrides: Partial<SupportCallControlsViewProps> = {}): SupportCallControlsViewProps {
  return {
    state: hostState(),
    pendingInvites: [],
    chatParticipants,
    currentUserId: SELF_USER,
    isOwner: true,
    canManage: true,
    error: null,
    onDismissError: vi.fn(),
    onJoinCall: vi.fn(),
    onLeaveCall: vi.fn(),
    onEndCall: vi.fn(),
    onInviteGuest: vi.fn(),
    onToggleMicrophone: vi.fn(),
    onToggleCamera: vi.fn(),
    ...overrides,
  };
}

function openDetails() {
  fireEvent.click(screen.getByTestId("support-call-details-button"));
  return screen.getByRole("dialog", { name: "Detalhes da chamada" });
}

afterEach(cleanup);

describe("SupportCallHeaderAction", () => {
  function headerProps(overrides: Partial<Parameters<typeof SupportCallHeaderAction>[0]> = {}) {
    return {
      state: makeState(),
      conversationActive: true,
      isOwner: true,
      canManage: true,
      onStartCall: vi.fn(),
      ...overrides,
    };
  }

  it("só mostra Ligar com capabilities.callAvailable, Owner e permissão em conversa ativa", () => {
    const { rerender } = render(<SupportCallHeaderAction {...headerProps()} />);
    expect(screen.getByRole("button", { name: "Ligar para a pessoa atendida" })).toBeTruthy();

    rerender(
      <SupportCallHeaderAction
        {...headerProps({ state: makeState({ capabilities: cap({ callsEnabled: false, callAvailable: false, callUnavailableReason: "calls_disabled" }) }) })}
      />,
    );
    expect(screen.queryByRole("button", { name: "Ligar para a pessoa atendida" })).toBeNull();

    rerender(<SupportCallHeaderAction {...headerProps({ isOwner: false })} />);
    expect(screen.queryByRole("button", { name: "Ligar para a pessoa atendida" })).toBeNull();

    rerender(<SupportCallHeaderAction {...headerProps({ canManage: false })} />);
    expect(screen.queryByRole("button", { name: "Ligar para a pessoa atendida" })).toBeNull();

    rerender(<SupportCallHeaderAction {...headerProps({ conversationActive: false })} />);
    expect(screen.queryByRole("button", { name: "Ligar para a pessoa atendida" })).toBeNull();

    rerender(<SupportCallHeaderAction {...headerProps({ state: makeState({ capabilities: null }) })} />);
    expect(screen.queryByRole("button", { name: "Ligar para a pessoa atendida" })).toBeNull();

    rerender(<SupportCallHeaderAction {...headerProps({ state: hostState() })} />);
    expect(screen.queryByRole("button", { name: "Ligar para a pessoa atendida" })).toBeNull();
  });

  it("dispara o início e bloqueia enquanto inicia", () => {
    const onStartCall = vi.fn();
    const { rerender } = render(<SupportCallHeaderAction {...headerProps({ onStartCall })} />);
    fireEvent.click(screen.getByRole("button", { name: "Ligar para a pessoa atendida" }));
    expect(onStartCall).toHaveBeenCalledTimes(1);

    rerender(
      <SupportCallHeaderAction
        {...headerProps({ onStartCall, state: makeState({ busy: "start" }) })}
      />,
    );
    const button = screen.getByRole("button", { name: "Ligar para a pessoa atendida" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it("renderiza variante compact só-ícone para o compositor", () => {
    const onStartCall = vi.fn();
    render(<SupportCallHeaderAction {...headerProps({ onStartCall, compact: true })} />);
    const button = screen.getByTestId("support-call-start-compact");
    expect(button.getAttribute("aria-label")).toBe("Ligar para a pessoa atendida");
    expect(button.textContent?.trim()).toBe("");
    fireEvent.click(button);
    expect(onStartCall).toHaveBeenCalledTimes(1);
  });
});

describe("SupportCallControlsView — faixa compacta", () => {
  it("não renderiza card idle quando não há chamada nem convite", () => {
    const { container } = render(<SupportCallControlsView {...viewProps({ state: makeState() })} />);
    expect(container.firstChild).toBeNull();
    expect(screen.queryByText(/Ligar/)).toBeNull();
  });

  it("mostra UMA faixa de 48px com microfone, câmera e detalhes em popover", () => {
    const props = viewProps();
    render(<SupportCallControlsView {...props} />);
    const bar = screen.getByTestId("support-call-bar");
    expect(bar.className).toContain("min-h-12");
    expect(screen.queryByText(/Chamada em andamento/)).toBeNull();
    fireEvent.click(within(bar).getByRole("button", { name: "Silenciar microfone" }));
    expect(props.onToggleMicrophone).toHaveBeenCalledTimes(1);
    fireEvent.click(within(bar).getByRole("button", { name: "Desligar câmera" }));
    expect(props.onToggleCamera).toHaveBeenCalledTimes(1);
    expect(within(bar).getByTestId("support-call-details-button").getAttribute("aria-expanded")).toBe("false");
  });

  it("faixa não anuncia conectado enquanto a malha está idle e sem peers", () => {
    const state = hostState({
      connection: "connected",
      transport: "connected",
      mesh: {
        selfId: SELF,
        phase: "idle",
        peers: [],
        localAudioMuted: false,
        localVideoMuted: false,
        hasLocalAudioTrack: true,
        hasLocalVideoTrack: true,
      },
    });
    render(<SupportCallControlsView {...viewProps({ state })} />);
    const bar = screen.getByTestId("support-call-bar");
    expect(bar.textContent).toContain("WebRTC conectando…");
    expect(bar.textContent).not.toMatch(/WebRTC conectado/i);
  });

  it("troca o rótulo de mudo/câmera conforme o estado real das tracks", () => {
    const state = hostState({
      media: {
        audioMuted: true,
        videoMuted: true,
        hasAudioTrack: true,
        hasVideoTrack: false,
        audioDeviceId: null,
        videoDeviceId: null,
      },
    });
    const { rerender } = render(<SupportCallControlsView {...viewProps({ state })} />);
    const muteBtn = screen.getByRole("button", { name: "Ativar microfone" });
    const camBtn = screen.getByRole("button", { name: "Ligar câmera" });
    expect(muteBtn.getAttribute("aria-pressed")).toBe("true");
    expect(camBtn.getAttribute("aria-pressed")).toBe("false");

    rerender(<SupportCallControlsView {...viewProps({ state: hostState() })} />);
    expect(screen.getByRole("button", { name: "Silenciar microfone" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("button", { name: "Desligar câmera" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("põe participantes, convite de apoio e confirmação de encerrar no popover", () => {
    const props = viewProps();
    render(<SupportCallControlsView {...props} />);
    const dialog = openDetails();
    expect(within(dialog).getByText(/Ana Responsável/)).toBeTruthy();
    expect(within(dialog).getByText(/Carlos Apoio/)).toBeTruthy();
    expect(within(dialog).getByText("Convidar apoio para a chamada")).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "Encerrar chamada" }));
    expect(props.onEndCall).not.toHaveBeenCalled();
    const confirmation = within(dialog).getByRole("group", { name: "Confirmar encerramento da chamada" });
    expect(within(confirmation).getByRole("button", { name: "Encerrar para todos" })).toBeTruthy();
    fireEvent.click(within(confirmation).getByRole("button", { name: "Voltar" }));
    expect(within(dialog).queryByRole("group", { name: "Confirmar encerramento da chamada" })).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Encerrar chamada" }));
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Encerrar para todos" }),
    );
    expect(props.onEndCall).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog", { name: "Detalhes da chamada" })).toBeNull();
  });

  it("convida o colaborador ativo escolhido e fecha o popover", () => {
    const props = viewProps();
    render(<SupportCallControlsView {...props} />);
    const dialog = openDetails();
    const select = within(dialog).getByRole("combobox", { name: /Colaborador ativo para convidar/ });
    expect((select as HTMLSelectElement).value).toBe(EXTRA_USER);
    fireEvent.click(within(dialog).getByRole("button", { name: "Enviar convite" }));
    expect(props.onInviteGuest).toHaveBeenCalledWith(EXTRA_USER);
    expect(screen.queryByRole("dialog", { name: "Detalhes da chamada" })).toBeNull();
  });

  it("esconde convite de apoio quando a política está indisponível (mesmo em chamada ativa)", () => {
    const state = hostState({
      capabilities: cap({ callsEnabled: false, callAvailable: false, callUnavailableReason: "calls_disabled" }),
    });
    render(<SupportCallControlsView {...viewProps({ state })} />);
    expect(screen.getByTestId("support-call-bar")).toBeTruthy();
    const dialog = openDetails();
    expect(within(dialog).getByText(/Novos convites estão indisponíveis/)).toBeTruthy();
    expect(within(dialog).queryByRole("combobox")).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "Enviar convite" })).toBeNull();
  });

  it("diz que não foi possível verificar os convites quando capabilities está desconhecida", () => {
    const state = hostState({ capabilities: null });
    render(<SupportCallControlsView {...viewProps({ state })} />);
    const dialog = openDetails();
    expect(within(dialog).getByText(/Não foi possível verificar a disponibilidade dos convites agora/)).toBeTruthy();
    expect(within(dialog).queryByText(/Novos convites estão indisponíveis/)).toBeNull();
    expect(within(dialog).queryByRole("combobox")).toBeNull();
  });

  it("para apoio convidado, oferece Sair no popover e não mostra gestão de Host", () => {
    const call = makeCall();
    const guest = call.participants[1];
    const state = hostState({
      me: guest,
      local: {
        participantId: GUEST,
        role: "Guest",
        generation: 1,
        leaseExpiresAt: "2026-12-19T22:00:00Z",
      },
    });
    const props = viewProps({ state });
    render(<SupportCallControlsView {...props} />);
    const dialog = openDetails();
    expect(within(dialog).queryByText(/Convidar apoio/)).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "Encerrar chamada" })).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Sair da chamada" }));
    expect(props.onLeaveCall).toHaveBeenCalledTimes(1);
  });

  it("Escape fecha o popover e devolve foco ao gatilho de detalhes", () => {
    render(<SupportCallControlsView {...viewProps()} />);
    openDetails();
    const trigger = screen.getByTestId("support-call-details-button");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Detalhes da chamada" })).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("oferece Entrar na chamada ativa somente com callAvailable; dono ainda consegue encerrar", () => {
    const call = makeCall();
    const ownerNotJoined = hostState({
      local: null,
      me: call.participants[0],
      connection: "not_joined",
      transport: "disconnected",
      canJoin: true,
      mesh: null,
    });
    const onJoinCall = vi.fn();
    const props = viewProps({ state: ownerNotJoined, onJoinCall });
    const { rerender } = render(<SupportCallControlsView {...props} />);
    const enter = screen.getByRole("button", { name: "Entrar na chamada" });
    fireEvent.click(enter);
    expect(onJoinCall).toHaveBeenCalledWith(call.id);

    const blocked = {
      ...ownerNotJoined,
      capabilities: cap({ callsEnabled: false, callAvailable: false, callUnavailableReason: "calls_disabled" }),
    };
    rerender(<SupportCallControlsView {...props} state={blocked} />);
    expect(screen.queryByRole("button", { name: "Entrar na chamada" })).toBeNull();
    expect(screen.getByTestId("support-call-bar")).toBeTruthy();
    const dialog = openDetails();
    expect(within(dialog).getByRole("button", { name: "Encerrar chamada" })).toBeTruthy();
  });

  it("diz chamada recebida do usuário quando o Host atual está Invited, mantendo Entrar", () => {
    const base = makeCall();
    const invitedCall = makeCall({
      participants: base.participants.map((participant) =>
        participant.id === SELF ? { ...participant, status: "Invited" as const } : participant,
      ),
    });
    const state = hostState({
      call: invitedCall,
      me: invitedCall.participants[0],
      local: null,
      connection: "not_joined",
      transport: "disconnected",
      canJoin: true,
      mesh: null,
    });
    const onJoinCall = vi.fn();
    render(<SupportCallControlsView {...viewProps({ state, onJoinCall })} />);
    const bar = screen.getByTestId("support-call-bar");
    expect(bar.textContent).toContain("Chamada recebida do usuário — entre para atender");
    expect(bar.textContent).not.toContain("Chamada aceita");
    fireEvent.click(within(bar).getByRole("button", { name: "Entrar na chamada" }));
    expect(onJoinCall).toHaveBeenCalledWith(invitedCall.id);
  });

  it("mantém chamada aceita para Host ativo que ainda não entrou", () => {
    const call = makeCall();
    const state = hostState({
      me: call.participants[0],
      local: null,
      connection: "not_joined",
      transport: "disconnected",
      canJoin: true,
      mesh: null,
    });
    render(<SupportCallControlsView {...viewProps({ state })} />);
    const bar = screen.getByTestId("support-call-bar");
    expect(bar.textContent).toContain("Chamada aceita — entre para participar");
    expect(bar.textContent).not.toContain("Chamada recebida do usuário");
  });

  it("mostra Chamando no ringing e só o dono pode cancelar", () => {
    const ringingCall = makeCall({
      status: "Ringing",
      participants: [
        callParticipant(SELF, "Host", "Ana Responsável", "Active", SELF_USER),
        callParticipant(END_USER, "EndUser", "Pessoa atendida", "Invited"),
      ],
    });
    const ringing = makeState({
      phase: "ringing",
      call: ringingCall,
      me: ringingCall.participants[0],
      connection: "not_joined",
    });
    const props = viewProps({ state: ringing, chatParticipants: [] });
    const { rerender } = render(<SupportCallControlsView {...props} />);
    expect(screen.getByText("Chamando a pessoa atendida…")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Entrar na chamada" })).toBeNull();
    let dialog = openDetails();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar chamada" }));
    expect(props.onEndCall).toHaveBeenCalledTimes(1);

    rerender(<SupportCallControlsView {...props} isOwner={false} />);
    dialog = screen.getByRole("dialog", { name: "Detalhes da chamada" });
    expect(within(dialog).queryByRole("button", { name: "Cancelar chamada" })).toBeNull();
  });

  it("fecha os detalhes quando o gatilho muda de ringing para active na mesma chamada", () => {
    const ringingCall = makeCall({
      status: "Ringing",
      participants: [
        callParticipant(SELF, "Host", "Ana Responsável", "Active", SELF_USER),
        callParticipant(END_USER, "EndUser", "Pessoa atendida", "Invited"),
      ],
    });
    const ringing = makeState({
      phase: "ringing",
      call: ringingCall,
      me: ringingCall.participants[0],
      connection: "not_joined",
    });
    const props = viewProps({ state: ringing, chatParticipants: [] });
    const { rerender } = render(<SupportCallControlsView {...props} />);
    expect(openDetails()).toBeTruthy();

    // Mesmo call.id e mesmo local (null): só a fase mudou ringing -> active.
    const activeCall = makeCall({
      id: ringingCall.id,
      participants: [
        callParticipant(SELF, "Host", "Ana Responsável", "Active", SELF_USER),
        callParticipant(END_USER, "EndUser", "Pessoa atendida", "Active"),
      ],
    });
    const active = makeState({
      phase: "active",
      call: activeCall,
      me: activeCall.participants[0],
      connection: "not_joined",
      transport: "disconnected",
      canJoin: true,
    });
    rerender(<SupportCallControlsView {...props} state={active} />);
    expect(screen.queryByRole("dialog", { name: "Detalhes da chamada" })).toBeNull();
    expect(screen.getByTestId("support-call-details-button").getAttribute("aria-expanded")).toBe("false");
  });

  it("zera confirmação de encerrar e seleção de convite quando muda o papel hospedeiro", () => {
    const call = makeCall();
    const host = call.participants[0];
    const guest = call.participants[1];
    const manyParticipants = [...chatParticipants, collaborator("chat-dora", "user-dora", "Dora Apoio")];
    const hostProps = viewProps({ state: hostState({ me: host }), chatParticipants: manyParticipants });
    const guestState = hostState({
      me: guest,
      local: {
        participantId: GUEST,
        role: "Guest",
        generation: 1,
        leaseExpiresAt: "2026-12-19T22:00:00Z",
      },
    });
    const { rerender } = render(<SupportCallControlsView {...hostProps} />);
    let dialog = openDetails();
    const select = within(dialog).getByRole("combobox", { name: /Colaborador ativo para convidar/ }) as HTMLSelectElement;
    expect(select.value).toBe(EXTRA_USER);
    fireEvent.change(select, { target: { value: "user-dora" } });
    expect((within(dialog).getByRole("combobox", { name: /Colaborador ativo para convidar/ }) as HTMLSelectElement).value).toBe("user-dora");
    fireEvent.click(within(dialog).getByRole("button", { name: "Encerrar chamada" }));
    expect(within(dialog).getByRole("group", { name: "Confirmar encerramento da chamada" })).toBeTruthy();

    rerender(<SupportCallControlsView {...hostProps} state={guestState} />);
    expect(screen.queryByRole("dialog", { name: "Detalhes da chamada" })).toBeNull();

    // Volta ao host na mesma chamada: nada do estado anterior pode reaparecer.
    rerender(<SupportCallControlsView {...hostProps} state={hostState({ me: host })} />);
    dialog = openDetails();
    expect(within(dialog).queryByRole("group", { name: "Confirmar encerramento da chamada" })).toBeNull();
    expect(within(dialog).getByRole("button", { name: "Encerrar chamada" })).toBeTruthy();
    const resetSelect = within(dialog).getByRole("combobox", { name: /Colaborador ativo para convidar/ }) as HTMLSelectElement;
    expect(resetSelect.value).toBe(EXTRA_USER);
  });

  it("compacta convites de outra chamada e só oferece Entrar quando disponível", () => {
    const invite = makeCall({
      id: OTHER_CALL,
      participants: [callParticipant("other-host", "Host", "Outro Anfitrião", "Active", "user-other")],
    });
    const onJoinCall = vi.fn();
    const { rerender } = render(
      <SupportCallControlsView
        {...viewProps({ state: makeState(), pendingInvites: [invite], onJoinCall })}
      />,
    );
    const inviteBar = screen.getByTestId("support-call-invite-bar");
    expect(inviteBar.className).toContain("min-h-12");
    fireEvent.click(within(inviteBar).getByRole("button", { name: "Entrar na chamada" }));
    expect(onJoinCall).toHaveBeenCalledWith(OTHER_CALL);

    rerender(
      <SupportCallControlsView
        {...viewProps({
          state: makeState({
            capabilities: cap({ callsEnabled: false, callAvailable: false, callUnavailableReason: "calls_disabled" }),
          }),
          pendingInvites: [invite],
        })}
      />,
    );
    expect(screen.queryByTestId("support-call-invite-bar")).toBeNull();
  });
});

describe("erros de chamada sem código como texto principal", () => {
  it("humaniza o gate e deixa o código opcional em Detalhes", () => {
    const props = viewProps({
      state: makeState(),
      error: { code: "webrtc_disabled", message: "webrtc_disabled" },
    });
    render(<SupportCallControlsView {...props} />);
    const alert = screen.getByRole("alert");
    expect(alert.querySelector("p")?.textContent).toContain("O WebRTC está desligado neste escopo");
    expect(alert.querySelector("p")?.textContent).not.toContain("webrtc_disabled");
    expect(within(alert).getByText("Detalhes").tagName).toBe("SUMMARY");
    expect(within(alert).getByText(/Código: webrtc_disabled/)).toBeTruthy();
    fireEvent.click(within(alert).getByRole("button", { name: "Fechar aviso de erro da chamada" }));
    expect(props.onDismissError).toHaveBeenCalledTimes(1);
  });

  it("mantém mensagem humana quando o código é desconhecido e nunca usa o código como frase", () => {
    expect(supportCallErrorPresentation({ code: "x_custom", message: "Mensagem vinda da API" }).message)
      .toBe("Mensagem vinda da API");
    const fallback = supportCallErrorPresentation({ code: "x_custom", message: "x_custom" });
    expect(fallback.message).not.toBe("x_custom");
    expect(fallback.message.length).toBeGreaterThan(10);
  });
});

describe("erros de mídia da chamada — mensagem humana e retry de câmera", () => {
  it("humaniza media_failed e não expõe a mensagem crua de videosource", () => {
    const presentation = supportCallErrorPresentation({
      code: "media_failed",
      message: "Failed to allocate videosource",
    });
    expect(presentation.message).toContain("em uso por outro aplicativo");
    expect(presentation.message).not.toMatch(/failed to allocate|videosource/i);
    expect(presentation.detailCode).toBe("media_failed");
    expect(supportCallErrorPresentation({ code: "media_denied", message: "NotAllowedError" }).message)
      .toContain("permissão");
  });

  it("oferece Tentar novamente no erro de câmera e reusa onToggleCamera", () => {
    const base = makeState().media;
    const props = viewProps({
      state: hostState({
        media: { ...base, hasVideoTrack: false, videoMuted: false },
      }),
      error: {
        code: "media_failed",
        message: "Failed to allocate videosource",
        retryCamera: true,
      },
    });
    render(<SupportCallControlsView {...props} />);

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("em uso por outro aplicativo");
    expect(alert.textContent).not.toContain("Failed to allocate videosource");
    expect(within(alert).getByText(/Código: media_failed/)).toBeTruthy();
    expect(alert.querySelector("p")?.getAttribute("title")).not.toContain("Failed to allocate");
    fireEvent.click(within(alert).getByRole("button", { name: "Tentar ligar a câmera novamente" }));
    expect(props.onToggleCamera).toHaveBeenCalledTimes(1);
    expect(props.onDismissError).not.toHaveBeenCalled();
  });

  it("não oferece retry de câmera para erro sem contexto de câmera", () => {
    render(
      <SupportCallControlsView
        {...viewProps({
          error: { code: "media_failed", message: "Failed to allocate videosource" },
        })}
      />,
    );
    expect(screen.queryByRole("button", { name: "Tentar ligar a câmera novamente" })).toBeNull();
  });
});

describe("SupportCallControlsView — melhorias de UX e reconexão", () => {
  it("permite ao Host sair da chamada sem encerrar para todos e exibe duração e estados ativos", () => {
    const props = viewProps({
      state: hostState({
        media: {
          audioMuted: true,
          videoMuted: false,
          hasAudioTrack: true,
          hasVideoTrack: true,
          audioDeviceId: null,
          videoDeviceId: null,
        },
      }),
    });
    render(<SupportCallControlsView {...props} />);
    const muteBtn = screen.getByTestId("support-call-mute");
    const camBtn = screen.getByTestId("support-call-camera");
    expect(muteBtn.className).toContain("bg-danger/15");
    expect(camBtn.className).toContain("bg-primary/15");

    const duration = screen.getByTestId("support-call-duration");
    expect(duration.getAttribute("aria-live")).toBe("off");
    expect(duration.textContent).toMatch(/^\d+:\d{2}/);

    const dialog = openDetails();
    expect(within(dialog).getByRole("button", { name: "Encerrar chamada" })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Sair da chamada" }));
    expect(props.onLeaveCall).toHaveBeenCalledTimes(1);
    expect(props.onEndCall).not.toHaveBeenCalled();
  });

  it("mostra botão Reconectar quando a conexão está degraded ou failed", () => {
    const onReconnect = vi.fn();
    const { rerender } = render(
      <SupportCallControlsView
        {...viewProps({ state: hostState({ connection: "degraded" }), onReconnect })}
      />,
    );
    fireEvent.click(screen.getByTestId("support-call-reconnect"));
    expect(onReconnect).toHaveBeenCalledTimes(1);

    rerender(
      <SupportCallControlsView
        {...viewProps({ state: hostState({ connection: "failed" }), onReconnect })}
      />,
    );
    expect(screen.getByTestId("support-call-reconnect")).toBeTruthy();

    rerender(
      <SupportCallControlsView
        {...viewProps({ state: hostState({ connection: "connected" }), onReconnect })}
      />,
    );
    expect(screen.queryByTestId("support-call-reconnect")).toBeNull();
  });

  it("botão direto de desligar na faixa sai imediatamente para Guest e abre confirmação para Host", () => {
    const hostProps = viewProps();
    const { rerender } = render(<SupportCallControlsView {...hostProps} />);
    fireEvent.click(screen.getByTestId("support-call-hangup"));
    const dialog = screen.getByRole("dialog", { name: "Detalhes da chamada" });
    expect(within(dialog).getByRole("group", { name: "Confirmar encerramento da chamada" })).toBeTruthy();
    expect(hostProps.onEndCall).not.toHaveBeenCalled();

    const call = makeCall();
    const guestProps = viewProps({
      state: hostState({
        me: call.participants[1],
        local: {
          participantId: GUEST,
          role: "Guest",
          generation: 1,
          leaseExpiresAt: "2026-12-19T22:00:00Z",
        },
      }),
    });
    rerender(<SupportCallControlsView {...guestProps} />);
    fireEvent.click(screen.getByTestId("support-call-hangup"));
    expect(guestProps.onLeaveCall).toHaveBeenCalledTimes(1);
  });
});
