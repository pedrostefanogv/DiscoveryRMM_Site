import { StrictMode, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { supportCallsApi, type SupportCallDto } from "@/api/support-calls";
import type {
  SupportCallSession,
  SupportCallSessionOptions,
  SupportCallSessionState,
} from "@/modules/support-call";
import {
  supportCallInvitesForSession,
  useSupportCallController,
  useSupportCallPendingInvites,
} from "./useSupportCallController";
import { requestSupportCallRefresh } from "@/modules/support-call/supportCallRefresh";

function state(sessionId = "session-1"): SupportCallSessionState {
  return {
    sessionId,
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
  };
}

function fakeSession(sessionId: string) {
  let snapshot = state(sessionId);
  const listeners = new Set<() => void>();
  return {
    getSnapshot: vi.fn(() => snapshot),
    subscribe: vi.fn((listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }),
    startPolling: vi.fn(),
    stopPolling: vi.fn(),
    dispose: vi.fn(async () => undefined),
    refresh: vi.fn(async () => snapshot),
    refreshAfterCurrent: vi.fn(async () => snapshot),
    replaceSnapshot(next: SupportCallSessionState) {
      snapshot = next;
      for (const listener of listeners) listener();
    },
  };
}

function joinedState(sessionId = "session-1"): SupportCallSessionState {
  return {
    ...state(sessionId),
    phase: "active",
    connection: "connected",
    transport: "connected",
    local: {
      participantId: "self-p",
      role: "Host",
      generation: 1,
      leaseExpiresAt: "2026-12-19T22:05:00Z",
    },
    mesh: {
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
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useSupportCallController", () => {
  it("cria a sessão após o commit, liga o polling e a encerra no unmount", async () => {
    const sessions: ReturnType<typeof fakeSession>[] = [];
    const createSession = vi.fn((options: SupportCallSessionOptions) => {
      const created = fakeSession(options.sessionId);
      sessions.push(created);
      return created as unknown as SupportCallSession;
    });
    const wrapper = ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>;

    const { result, unmount } = renderHook(
      () =>
        useSupportCallController({
          sessionId: "session-1",
          currentUserId: "user-1",
          enabled: true,
          createSession: createSession as never,
        }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.session).not.toBeNull());
    expect(result.current.state).toMatchObject({ sessionId: "session-1", phase: "idle" });
    expect(createSession).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: "session-1",
        currentUserId: "user-1",
        onRemoteStream: expect.any(Function),
      }),
    );

    expect(sessions.length).toBeGreaterThanOrEqual(1);
    const active = sessions.find((session) => (session as unknown as SupportCallSession) === result.current.session)!;
    // Se o runtime fizer a dupla montagem do StrictMode, só a sessão ativa sobra.
    expect(
      sessions
        .filter((session) => session !== active)
        .every((session) => session.dispose.mock.calls.length > 0),
    ).toBe(true);
    expect(active.dispose).not.toHaveBeenCalled();
    expect(active.startPolling).toHaveBeenCalled();

    unmount();
    await waitFor(() => expect(active.dispose).toHaveBeenCalledTimes(1));
    expect(active.stopPolling).toHaveBeenCalled();
  });

  it("consome onRemoteStream por peerId, incrementa a revisão quando outra track chega e limpa ao sair", async () => {
    const sessions: ReturnType<typeof fakeSession>[] = [];
    const optionsList: SupportCallSessionOptions[] = [];
    const createSession = vi.fn((options: SupportCallSessionOptions) => {
      optionsList.push(options);
      const created = fakeSession(options.sessionId);
      sessions.push(created);
      return created as unknown as SupportCallSession;
    });

    const { result, unmount } = renderHook(() =>
      useSupportCallController({
        sessionId: "session-1",
        currentUserId: "user-1",
        enabled: true,
        createSession: createSession as never,
      }),
    );
    await waitFor(() => expect(result.current.session).not.toBeNull());
    const active = sessions.find((session) => (session as unknown as SupportCallSession) === result.current.session)!;
    const options = optionsList[sessions.indexOf(active)];
    expect(typeof options.onRemoteStream).toBe("function");

    // Sem join local não há superfície de mídia.
    act(() => active.replaceSnapshot(joinedState()));
    await waitFor(() => expect(result.current.state?.local?.participantId).toBe("self-p"));
    const stream = { getAudioTracks: () => [], getVideoTracks: () => [] } as unknown as MediaStream;
    act(() => options.onRemoteStream?.("peer-1", stream));
    await waitFor(() => expect(result.current.remoteStreams).toHaveLength(1));
    expect(result.current.remoteStreams[0]).toMatchObject({ peerId: "peer-1", stream, revision: 1 });

    // A mesma stream recebe nova track: revision nova força a UI a reavaliar.
    act(() => options.onRemoteStream?.("peer-1", stream));
    await waitFor(() => expect(result.current.remoteStreams[0].revision).toBeGreaterThan(1));

    // Par removido da malha perde o sink, sem esperar a chamada terminar.
    const withoutPeer = joinedState();
    act(() =>
      active.replaceSnapshot({
        ...withoutPeer,
        mesh: withoutPeer.mesh ? { ...withoutPeer.mesh, peers: [] } : null,
      }),
    );
    await waitFor(() => expect(result.current.remoteStreams).toHaveLength(0));

    act(() => active.replaceSnapshot(joinedState()));
    act(() => options.onRemoteStream?.("peer-1", stream));
    await waitFor(() => expect(result.current.remoteStreams).toHaveLength(1));

    // Sair/voltar para idle limpa o áudio remoto inteiro.
    act(() => active.replaceSnapshot(state("session-1")));
    await waitFor(() => expect(result.current.remoteStreams).toEqual([]));
    unmount();
  });

  it("não cria sessão enquanto o painel não está ativo ou o usuário não pode editar", async () => {
    const createSession = vi.fn();
    const { result, rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) =>
        useSupportCallController({
          sessionId: "session-1",
          currentUserId: "user-1",
          enabled,
          createSession: createSession as never,
        }),
      { initialProps: { enabled: false } },
    );
    expect(createSession).not.toHaveBeenCalled();
    expect(result.current.session).toBeNull();
    rerender({ enabled: false });
    expect(createSession).not.toHaveBeenCalled();
  });

  it("recebe o aviso e força refreshAfterCurrent só da sessão correspondente", async () => {
    vi.stubGlobal("BroadcastChannel", undefined);
    try {
      const sessions: ReturnType<typeof fakeSession>[] = [];
      const createSession = vi.fn((options: { sessionId: string }) => {
        const created = fakeSession(options.sessionId);
        sessions.push(created);
        return created as unknown as SupportCallSession;
      });
      const { result, unmount } = renderHook(() =>
        useSupportCallController({
          sessionId: "session-1",
          currentUserId: "user-1",
          enabled: true,
          createSession: createSession as never,
        }),
      );
      await waitFor(() => expect(result.current.session).not.toBeNull());
      const active = sessions.find((session) => (session as unknown as SupportCallSession) === result.current.session)!;
      expect(active.refreshAfterCurrent).toBeDefined();

      requestSupportCallRefresh({ sessionId: "outra-sessao", callId: "call-x" });
      expect(active.refreshAfterCurrent).not.toHaveBeenCalled();

      requestSupportCallRefresh({ sessionId: "session-1", callId: "call-1", reason: "support_call_requested" });
      await waitFor(() => expect(active.refreshAfterCurrent).toHaveBeenCalledTimes(1));
      expect(active.refreshAfterCurrent).toHaveBeenCalledWith();
      // O aviso não usa o refresh coalescido: precisa de leitura nova depois do in-flight.
      expect(active.refresh).not.toHaveBeenCalled();

      unmount();
      requestSupportCallRefresh({ sessionId: "session-1", callId: "call-2" });
      await Promise.resolve();
      expect(active.refreshAfterCurrent).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("em troca de conversa encerra a sessão antiga e entrega a nova", async () => {
    const sessions: ReturnType<typeof fakeSession>[] = [];
    const createSession = vi.fn((options: { sessionId: string }) => {
      const created = fakeSession(options.sessionId);
      sessions.push(created);
      return created as unknown as SupportCallSession;
    });
    const { result, rerender } = renderHook(
      ({ sessionId }: { sessionId: string }) =>
        useSupportCallController({
          sessionId,
          currentUserId: "user-1",
          enabled: true,
          createSession: createSession as never,
        }),
      { initialProps: { sessionId: "session-1" } },
    );
    await waitFor(() => expect(result.current.state?.sessionId).toBe("session-1"));
    const first = sessions.find((session) => (session as unknown as SupportCallSession) === result.current.session)!;

    rerender({ sessionId: "session-2" });
    await waitFor(() => expect(result.current.state?.sessionId).toBe("session-2"));
    expect(first.dispose).toHaveBeenCalledTimes(1);
    const second = sessions.find((session) => (session as unknown as SupportCallSession) === result.current.session)!;
    expect(second).not.toBe(first);
    expect(second.dispose).not.toHaveBeenCalled();
  });
});

function invite(sessionId = "session-1"): SupportCallDto {
  return {
    id: "call-1",
    chatSessionId: sessionId,
    agentId: "agent-1",
    status: "Active",
    version: 1,
    initiatedByUserId: "host-user",
    createdAt: "2026-12-19T22:00:00Z",
    ringExpiresAt: "2026-12-19T22:01:00Z",
    participants: [],
  };
}

describe("useSupportCallPendingInvites", () => {
  it("busca os convites do usuário e o filtro só entrega os da sessão do painel", async () => {
    const pending = vi
      .spyOn(supportCallsApi, "pendingInvites")
      .mockResolvedValue([invite("session-1"), invite("session-2")]);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useSupportCallPendingInvites(true), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(pending).toHaveBeenCalledTimes(1);
    expect(supportCallInvitesForSession(result.current.data, "session-1").map((item) => item.chatSessionId)).toEqual([
      "session-1",
    ]);
    expect(supportCallInvitesForSession(result.current.data, "session-9")).toEqual([]);
    expect(supportCallInvitesForSession(undefined, "session-1")).toEqual([]);

    queryClient.clear();
  });

  it("não consulta quando o usuário não pode editar a conversa", () => {
    const pending = vi.spyOn(supportCallsApi, "pendingInvites").mockResolvedValue([]);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useSupportCallPendingInvites(false), { wrapper });
    expect(result.current.fetchStatus).toBe("idle");
    expect(pending).not.toHaveBeenCalled();
    queryClient.clear();
  });
});
