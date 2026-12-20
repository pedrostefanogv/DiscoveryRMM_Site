import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { SupportCallCapabilitiesDto } from "@/api/support-calls";
import type { SupportCallMeshState, SupportCallSessionState } from "@/modules/support-call";
import { SupportCallIndicator, describeSupportCallIndicator } from "./SupportCallIndicator";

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

function makeState(overrides: Partial<SupportCallSessionState> = {}): SupportCallSessionState {
  return {
    sessionId: "session-1",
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

const local = {
  participantId: "self-p",
  role: "Host" as const,
  generation: 1,
  leaseExpiresAt: "2026-12-19T22:00:00Z",
};

function connectedMesh(overrides: Partial<SupportCallMeshState> = {}): SupportCallMeshState {
  return {
    selfId: "self-p",
    phase: "connected",
    peers: [
      {
        peerId: "peer-1",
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
    hasLocalVideoTrack: false,
    ...overrides,
  };
}

function inCall(overrides: Partial<SupportCallSessionState> = {}): SupportCallSessionState {
  return makeState({
    phase: "active",
    connection: "connected",
    transport: "connected",
    local,
    mesh: connectedMesh(),
    canJoin: false,
    capabilities: cap({ callAvailable: false, callUnavailableReason: "calls_disabled", callsEnabled: false }),
    ...overrides,
  });
}

afterEach(cleanup);

describe("SupportCallIndicator (fora da chamada)", () => {
  it("não inventa conectado sem chamada e explica o gate disponível", () => {
    render(<SupportCallIndicator state={makeState()} />);
    const badge = screen.getByTestId("support-call-indicator");
    expect(badge.getAttribute("data-call-indicator")).toBe("ready");
    expect(badge.getAttribute("data-tone")).toBe("success");
    expect(badge.getAttribute("aria-label")).toContain("WebRTC pronto");
    expect(badge.getAttribute("aria-label")).not.toMatch(/WebRTC conectado/i);
    expect(badge.getAttribute("title")).toContain("Cliente");
    expect(screen.getByRole("status", { name: /WebRTC pronto/ })).toBe(badge);
  });

  it.each([
    ["WebRTC desligado", cap({ webRtcEnabled: false, callAvailable: false, callUnavailableReason: "webrtc_disabled", webRtcSource: "Site" }), "webrtc-disabled"],
    ["Chamadas desativadas", cap({ callsEnabled: false, callAvailable: false, callUnavailableReason: "calls_disabled", callsSource: "Global" }), "calls-disabled"],
    ["Chamadas suspensas", cap({ emergencyDisabled: true, callAvailable: false, callUnavailableReason: "emergency_disabled" }), "emergency-disabled"],
  ])("mostra %s quando a política bloqueia", (label, capabilities, key) => {
    render(<SupportCallIndicator state={makeState({ capabilities })} />);
    const badge = screen.getByTestId("support-call-indicator");
    expect(badge.getAttribute("data-call-indicator")).toBe(key);
    expect(badge.getAttribute("aria-label")).toContain(label);
    expect(badge.getAttribute("aria-label")).not.toMatch(/WebRTC conectado/i);
  });

  it("prioriza emergência sobre qualquer outro motivo", () => {
    const info = describeSupportCallIndicator(
      makeState({
        capabilities: cap({
          callsEnabled: false,
          webRtcEnabled: false,
          emergencyDisabled: true,
          callAvailable: false,
          callUnavailableReason: "emergency_disabled",
        }),
      }),
    );
    expect(info?.key).toBe("emergency-disabled");
    expect(info?.label).toBe("Chamadas suspensas");
  });

  it("não renderiza nada quando não há snapshot nem capabilities", () => {
    const { container } = render(<SupportCallIndicator state={null} />);
    expect(container.firstChild).toBeNull();
  });

  it("sem capabilities e sem erro ainda não inventa selo", () => {
    const { container } = render(<SupportCallIndicator state={makeState({ capabilities: null })} />);
    expect(container.firstChild).toBeNull();
  });

  it("não fica WebRTC pronto quando as capabilities viram desconhecidas após falha de refresh", () => {
    render(
      <SupportCallIndicator
        state={makeState({
          capabilities: null,
          error: {
            code: "network_error",
            message: "Falha de rede ao consultar a chamada.",
            source: "api",
            recoverable: true,
          },
        })}
      />,
    );
    const badge = screen.getByTestId("support-call-indicator");
    expect(badge.getAttribute("data-call-indicator")).toBe("capabilities-unavailable");
    expect(badge.getAttribute("aria-label")).toContain("WebRTC indisponível");
    expect(badge.getAttribute("aria-label")).not.toContain("WebRTC pronto");
    expect(badge.getAttribute("aria-label")).not.toMatch(/WebRTC conectado/i);
  });
});

describe("SupportCallIndicator (durante a chamada)", () => {
  it("fica WebRTC conectado somente com entrada local, mesh e sinalização conectados", () => {
    render(<SupportCallIndicator state={inCall()} />);
    const badge = screen.getByTestId("support-call-indicator");
    expect(badge.getAttribute("data-call-indicator")).toBe("connected");
    expect(badge.getAttribute("aria-label")).toContain("WebRTC conectado");
    // O gate desligado não esconde uma chamada já em andamento.
    expect(badge.getAttribute("aria-label")).not.toContain("desativadas");
  });

  it("não diz WebRTC conectado com malha idle e zero peers, mesmo que connection esteja connected", () => {
    // Snapshot real depois do join: transporte conectado, porém a malha ainda
    // está idle à espera do primeiro ready (connection() antigo dizia connected).
    const state = inCall({
      connection: "connected",
      transport: "connected",
      mesh: connectedMesh({ phase: "idle", peers: [] }),
    });
    render(<SupportCallIndicator state={state} />);
    const badge = screen.getByTestId("support-call-indicator");
    expect(badge.getAttribute("data-call-indicator")).toBe("joining");
    expect(badge.getAttribute("aria-label")).toContain("WebRTC conectando…");
    expect(badge.getAttribute("aria-label")).not.toMatch(/WebRTC conectado/i);
    expect(screen.getByText("WebRTC conectando…")).toBeTruthy();
  });

  it("não diz conectado com mesh connected se nenhum peer estiver conectado", () => {
    const mesh = connectedMesh();
    const state = inCall({
      connection: "connected",
      transport: "connected",
      mesh: {
        ...mesh,
        peers: [{ ...mesh.peers[0], connectionState: "connecting", iceConnectionState: "checking" }],
      },
    });
    render(<SupportCallIndicator state={state} />);
    const badge = screen.getByTestId("support-call-indicator");
    expect(badge.getAttribute("data-call-indicator")).toBe("joining");
    expect(badge.getAttribute("aria-label")).toContain("WebRTC conectando…");
    expect(badge.getAttribute("aria-label")).not.toMatch(/WebRTC conectado/i);
  });

  it("nunca diz conectado para quem ainda não entrou", () => {
    render(<SupportCallIndicator state={inCall({ local: null, connection: "not_joined", transport: "disconnected" })} />);
    const badge = screen.getByTestId("support-call-indicator");
    expect(badge.getAttribute("data-call-indicator")).toBe("active-not-joined");
    expect(badge.getAttribute("aria-label")).toContain("Chamada ativa");
    expect(badge.getAttribute("aria-label")).not.toMatch(/WebRTC conectado/i);
  });

  it("mostra Chamando durante o ringing, sem prometer conexão", () => {
    render(<SupportCallIndicator state={inCall({ phase: "ringing", local: null, connection: "not_joined", transport: "disconnected" })} />);
    const badge = screen.getByTestId("support-call-indicator");
    expect(badge.getAttribute("data-call-indicator")).toBe("calling");
    expect(badge.getAttribute("aria-label")).toContain("Chamando");
    expect(badge.getAttribute("aria-label")).not.toMatch(/WebRTC conectado/i);
  });

  it.each([
    ["joining", { connection: "joining" as const, transport: "connected" as const }, "joining", "WebRTC conectando"],
    ["mesh degraded", { connection: "degraded" as const, transport: "connected" as const }, "reconnecting", "WebRTC reconectando"],
    ["transport reconnecting", { connection: "connected" as const, transport: "reconnecting" as const }, "reconnecting", "WebRTC reconectando"],
    ["falha da malha", { connection: "failed" as const, transport: "connected" as const }, "failed", "WebRTC falhou"],
    ["auth_error na sinalização", { connection: "connected" as const, transport: "auth_error" as const }, "failed", "WebRTC falhou"],
  ])("traduz %s", (_label, overrides, key, label) => {
    render(<SupportCallIndicator state={inCall(overrides)} />);
    const badge = screen.getByTestId("support-call-indicator");
    expect(badge.getAttribute("data-call-indicator")).toBe(key);
    expect(badge.getAttribute("aria-label")).toContain(label);
  });

  it("exibe o texto do selo em largura estreita, sem depender do breakpoint sm", () => {
    render(<SupportCallIndicator state={makeState()} />);
    const badge = screen.getByTestId("support-call-indicator");
    const label = within(badge).getByText("WebRTC pronto");
    expect(label.classList.contains("hidden")).toBe(false);
    expect(label.classList.contains("sm:inline")).toBe(false);
    expect(label.classList.contains("truncate")).toBe(false);
    expect(label.textContent).toBe("WebRTC pronto");
  });

  it("usa prefixo WebRTC nos estados de conexão durante a chamada", () => {
    expect(describeSupportCallIndicator(inCall())?.label).toBe("WebRTC conectado");
    expect(
      describeSupportCallIndicator(inCall({ connection: "joining", transport: "connected" }))?.label,
    ).toBe("WebRTC conectando…");
    expect(
      describeSupportCallIndicator(inCall({ connection: "degraded", transport: "connected" }))?.label,
    ).toBe("WebRTC reconectando…");
    expect(describeSupportCallIndicator(inCall({ connection: "failed" }))?.label).toBe("WebRTC falhou");
  });
});
