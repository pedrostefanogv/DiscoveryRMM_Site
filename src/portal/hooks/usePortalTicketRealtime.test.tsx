import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  createNatsServiceMock,
  mockService,
  issueNatsCredentialsMock,
} = vi.hoisted(() => {
  const listeners = new Set<(event: Record<string, unknown>) => void>();
  const stateListeners = new Set<(state: string) => void>();
  let credentialsProvider: (() => Promise<unknown>) | undefined;

  const service = {
    onConnectionStateChange: vi.fn((cb: (state: string) => void) => {
      stateListeners.add(cb);
      cb("disconnected");
      return () => {
        stateListeners.delete(cb);
      };
    }),
    connect: vi.fn(async () => {
      if (credentialsProvider) {
        await credentialsProvider();
      }
      stateListeners.forEach((cb) => cb("connected"));
      return true;
    }),
    canSubscribeToSubject: vi.fn(() => true),
    subscribe: vi.fn(async (_subject: string, cb: (event: Record<string, unknown>) => void) => {
      listeners.add(cb);
      return true;
    }),
    unsubscribe: vi.fn((_subject: string, cb: (event: Record<string, unknown>) => void) => {
      listeners.delete(cb);
    }),
    dispose: vi.fn(async () => {}),
    emit(event: Record<string, unknown>) {
      listeners.forEach((cb) => cb(event));
    },
    reset() {
      listeners.clear();
      stateListeners.clear();
      credentialsProvider = undefined;
    },
  };

  const createMock = vi.fn((config: { credentialsProvider?: () => Promise<unknown> }) => {
    credentialsProvider = config.credentialsProvider;
    return service;
  });

  return {
    createNatsServiceMock: createMock,
    mockService: service,
    issueNatsCredentialsMock: vi.fn(),
  };
});

vi.mock("@/api/nats", () => ({
  createNatsService: createNatsServiceMock,
}));

vi.mock("@/portal/api/portalTickets", () => ({
  portalTicketsApi: {
    issueNatsCredentials: issueNatsCredentialsMock,
  },
}));

import { usePortalTicketRealtime } from "./usePortalTicketRealtime";

describe("usePortalTicketRealtime", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockService.reset();
    issueNatsCredentialsMock.mockResolvedValue({
      jwt: "portal-nats-jwt",
      nkeySeed: "SU...",
      publicKey: "UB...",
      expiresAtUtc: new Date(Date.now() + 60 * 60_000).toISOString(),
      publishSubjects: [],
      subscribeSubjects: ["tenant.client-1.portal.user.cu-1.>"],
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("consome issueNatsCredentials, assina tenant.{clientId}.portal.user.{clientUserId}.> e invalida queries do chamado", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result, unmount } = renderHook(
      () =>
        usePortalTicketRealtime(
          "ticket-1",
          {
            id: "cu-1",
            clientId: "client-1",
            email: "ana@acme.com",
            fullName: "Ana",
            portalRole: "member",
            authMethod: "oidc",
          },
          "session-1",
          true,
        ),
      { wrapper },
    );

    await waitFor(() => {
      expect(result.current.natsConnected).toBe(true);
    });

    expect(issueNatsCredentialsMock).toHaveBeenCalledTimes(1);
    expect(mockService.subscribe).toHaveBeenCalledWith(
      "tenant.client-1.portal.user.cu-1.>",
      expect.any(Function),
      { connectIfNeeded: false },
    );

    act(() => {
      mockService.emit({ eventType: "TicketChatActivity", data: { ticketId: "ticket-1" } });
    });

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["portal", "ticket", "ticket-1"] });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["portal", "ticket-comments", "ticket-1"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["portal", "ticket-chat-messages", "session-1"],
    });

    unmount();
    expect(mockService.unsubscribe).toHaveBeenCalledWith(
      "tenant.client-1.portal.user.cu-1.>",
      expect.any(Function),
    );
    expect(mockService.dispose).toHaveBeenCalledTimes(1);
  });

  it("não conecta ao NATS quando authMethod é ad_agent_asserted", () => {
    const queryClient = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(
      () =>
        usePortalTicketRealtime(
          "ticket-1",
          {
            id: "cu-1",
            clientId: "client-1",
            email: "ana@acme.com",
            fullName: "Ana",
            portalRole: "member",
            authMethod: "ad_agent_asserted",
          },
          null,
          true,
        ),
      { wrapper },
    );

    expect(result.current.natsConnected).toBe(false);
    expect(createNatsServiceMock).not.toHaveBeenCalled();
    expect(issueNatsCredentialsMock).not.toHaveBeenCalled();
  });
});
