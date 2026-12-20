import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { SupportChatParticipant } from "@/api/support-chat";
import type { SupportChatClient } from "./supportChatClient";

const api = vi.hoisted(() => ({
  listParticipants: vi.fn(),
  inviteParticipant: vi.fn(),
  removeParticipant: vi.fn(),
  listPendingInvites: vi.fn(),
  acceptInvite: vi.fn(),
  declineInvite: vi.fn(),
  listCollaboratorCandidates: vi.fn(),
}));

vi.mock("@/api/support-chat", () => ({ supportChatApi: api }));

import {
  SUPPORT_CHAT_CANDIDATES_LIMIT,
  SUPPORT_CHAT_COLLABORATOR_CANDIDATES_QUERY_KEY,
  SUPPORT_CHAT_PARTICIPANTS_QUERY_KEY,
  isSupportChatOwner,
  supportChatInviteMatchesContext,
  useInviteSupportChatParticipant,
  useRemoveSupportChatParticipant,
  useRespondSupportChatInvite,
  useSupportChatParticipants,
  useSupportChatPendingInvites,
  useSupportChatCollaboratorCandidates,
} from "./useSupportChatParticipants";

function participant(overrides: Partial<SupportChatParticipant> = {}): SupportChatParticipant {
  return {
    id: "participant-1",
    sessionId: "session-1",
    ticketId: "ticket-1",
    agentId: "agent-1",
    userId: "user-1",
    displayName: "Pessoa Interna",
    role: "Collaborator",
    status: "Invited",
    invitedByUserId: "owner-1",
    invitedByName: "Ana Responsável",
    createdAt: "2026-12-19T12:00:00Z",
    acceptedAt: null,
    expiresAt: "2026-12-19T12:30:00Z",
    ...overrides,
  };
}

function clientForContext(context: { ticketId: string | null; agentId: string | null }) {
  return { context } as SupportChatClient;
}

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  }
  return { queryClient, Wrapper };
}

beforeEach(() => {
  vi.clearAllMocks();
  api.listParticipants.mockResolvedValue([]);
  api.listPendingInvites.mockResolvedValue([]);
  api.listCollaboratorCandidates.mockResolvedValue([]);
});

describe("supportChatInviteMatchesContext", () => {
  it("casa convite de chamado pelo ticketId, mesmo sem conhecer a sessão", () => {
    const invite = participant({ ticketId: "ticket-1", agentId: "agent-1" });
    expect(supportChatInviteMatchesContext(invite, { ticketId: "ticket-1", agentId: null })).toBe(true);
    expect(supportChatInviteMatchesContext(invite, { ticketId: "ticket-2", agentId: null })).toBe(false);
    expect(supportChatInviteMatchesContext(invite, { ticketId: null, agentId: "agent-1" })).toBe(false);
  });

  it("casa convite avulso por agentId, mas não o confunde com um vinculado a chamado", () => {
    const adhoc = participant({ ticketId: null, agentId: "agent-1" });
    expect(supportChatInviteMatchesContext(adhoc, { ticketId: null, agentId: "agent-1" })).toBe(true);
    expect(supportChatInviteMatchesContext(adhoc, { ticketId: null, agentId: "agent-2" })).toBe(false);
    expect(supportChatInviteMatchesContext(adhoc, { ticketId: "ticket-1", agentId: "agent-1" })).toBe(false);
  });

  it("trata ticketId ausente (omitido pelo WhenWritingNull) como convite avulso", () => {
    const omitted: SupportChatParticipant = {
      id: "convite-sem-ticket",
      sessionId: "session-1",
      agentId: "agent-1",
      userId: "user-1",
      role: "Collaborator",
      status: "Invited",
      createdAt: "2026-12-19T12:00:00Z",
    };
    expect(supportChatInviteMatchesContext(omitted, { ticketId: null, agentId: "agent-1" })).toBe(true);
  });

  it("falha fechado quando não há contexto de conversa", () => {
    expect(
      supportChatInviteMatchesContext(participant({ ticketId: null, agentId: null }), {
        ticketId: null,
        agentId: null,
      }),
    ).toBe(false);
  });
});

describe("isSupportChatOwner", () => {
  it("reconhece apenas membership ativa de Owner", () => {
    const owner = participant({ role: "Owner", status: "Active", userId: "owner-1" });
    expect(isSupportChatOwner([owner], "owner-1", "owner-1")).toBe(true);
    expect(isSupportChatOwner([{ ...owner, role: "Collaborator" }], "owner-1", "owner-1")).toBe(false);
    expect(isSupportChatOwner([{ ...owner, status: "Removed" }], "owner-1", "owner-1")).toBe(false);
  });

  it("cai no startedByUserId somente quando a lista ainda não tem a membership", () => {
    expect(isSupportChatOwner([], "owner-1", "owner-1")).toBe(true);
    expect(isSupportChatOwner([], "owner-1", "outro")).toBe(false);
    expect(isSupportChatOwner([], null, "owner-1")).toBe(false);
  });
});

describe("useSupportChatParticipants", () => {
  it("lista usando o sessionId e devolve os participantes", async () => {
    const { Wrapper } = createWrapper();
    api.listParticipants.mockResolvedValue([participant({ status: "Active" })]);

    const { result } = renderHook(() => useSupportChatParticipants("session-1"), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(api.listParticipants).toHaveBeenCalledWith("session-1");
    expect(result.current.data?.[0]?.status).toBe("Active");
  });

  it("não consulta quando ainda não há sessão", async () => {
    const { Wrapper } = createWrapper();
    const { result } = renderHook(() => useSupportChatParticipants(undefined), { wrapper: Wrapper });
    expect(result.current.fetchStatus).toBe("idle");
    expect(api.listParticipants).not.toHaveBeenCalled();
  });
});

describe("useSupportChatCollaboratorCandidates", () => {
  it("consulta o endpoint dedicado com termo aparado e limite 50", async () => {
    const { Wrapper } = createWrapper();
    const candidates = [
      { id: "ana-1", displayName: "Ana Silva", email: "ana@exemplo.test", username: "ana" },
    ];
    api.listCollaboratorCandidates.mockResolvedValue(candidates);

    const { result } = renderHook(
      () => useSupportChatCollaboratorCandidates("session-1", "  Ana  "),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(api.listCollaboratorCandidates).toHaveBeenCalledWith("session-1", "Ana", 50);
    expect(result.current.data).toEqual(candidates);
  });

  it("lista inicial sem termo e não consulta sem sessão/desabilitado", async () => {
    const { Wrapper } = createWrapper();
    const { result } = renderHook(
      () => useSupportChatCollaboratorCandidates("session-1", "   "),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.listCollaboratorCandidates).toHaveBeenCalledWith("session-1", undefined, 50);

    const { result: noSession } = renderHook(
      () => useSupportChatCollaboratorCandidates(undefined, "ana"),
      { wrapper: Wrapper },
    );
    expect(noSession.current.fetchStatus).toBe("idle");

    const { result: disabled } = renderHook(
      () => useSupportChatCollaboratorCandidates("session-1", "ana", false),
      { wrapper: Wrapper },
    );
    expect(disabled.current.fetchStatus).toBe("idle");
    expect(api.listCollaboratorCandidates).toHaveBeenCalledTimes(1);
    expect(SUPPORT_CHAT_COLLABORATOR_CANDIDATES_QUERY_KEY[0]).toBe("ticketChat");
    expect(SUPPORT_CHAT_CANDIDATES_LIMIT).toBe(50);
  });
});

describe("useSupportChatPendingInvites", () => {
  it("filtra os convites do usuário pelo contexto da janela de chamado", async () => {
    const { Wrapper } = createWrapper();
    const all = [
      participant({ id: "convite-t1", ticketId: "ticket-1" }),
      participant({ id: "convite-t2", ticketId: "ticket-2" }),
      participant({ id: "convite-adhoc", ticketId: null, agentId: "agent-1" }),
    ];
    api.listPendingInvites.mockResolvedValue(all);

    const { result } = renderHook(
      () => useSupportChatPendingInvites(clientForContext({ ticketId: "ticket-1", agentId: null })),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.invites.map((invite) => invite.id)).toEqual(["convite-t1"]);
  });

  it("filtra convite avulso pelo agentId e não exibe o de chamado", async () => {
    const { Wrapper } = createWrapper();
    api.listPendingInvites.mockResolvedValue([
      participant({ id: "convite-t1", ticketId: "ticket-1", agentId: "agent-1" }),
      participant({ id: "convite-a1", ticketId: null, agentId: "agent-1" }),
      participant({ id: "convite-a2", ticketId: null, agentId: "agent-2" }),
    ]);

    const { result } = renderHook(
      () => useSupportChatPendingInvites(clientForContext({ ticketId: null, agentId: "agent-1" })),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.invites.map((invite) => invite.id)).toEqual(["convite-a1"]);
  });
});

describe("mutações de apoio interno", () => {
  it("chama a API certa e invalida as queries do chat", async () => {
    const { queryClient, Wrapper } = createWrapper();
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    api.inviteParticipant.mockResolvedValue(participant());
    api.removeParticipant.mockResolvedValue(participant({ status: "Removed" }));
    api.acceptInvite.mockResolvedValue(participant({ status: "Active" }));
    api.declineInvite.mockResolvedValue(participant({ status: "Declined" }));

    const { result } = renderHook(
      () => ({
        invite: useInviteSupportChatParticipant("session-1"),
        remove: useRemoveSupportChatParticipant("session-1"),
        respond: useRespondSupportChatInvite(),
      }),
      { wrapper: Wrapper },
    );

    await act(async () => {
      await result.current.invite.mutateAsync("user-2");
    });
    expect(api.inviteParticipant).toHaveBeenCalledWith("session-1", "user-2");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["ticketChat"] });

    invalidate.mockClear();
    await act(async () => {
      await result.current.remove.mutateAsync("user-2");
    });
    expect(api.removeParticipant).toHaveBeenCalledWith("session-1", "user-2");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["ticketChat"] });

    invalidate.mockClear();
    await act(async () => {
      await result.current.respond.mutateAsync({ participantId: "convite-1", accept: true });
    });
    expect(api.acceptInvite).toHaveBeenCalledWith("convite-1");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["ticketChat"] });

    invalidate.mockClear();
    await act(async () => {
      await result.current.respond.mutateAsync({ participantId: "convite-2", accept: false });
    });
    expect(api.declineInvite).toHaveBeenCalledWith("convite-2");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["ticketChat"] });
  });

  it("não convida sem sessão e mantém o root de cache documentado", async () => {
    const { Wrapper } = createWrapper();
    const { result } = renderHook(() => useInviteSupportChatParticipant(undefined), {
      wrapper: Wrapper,
    });
    await act(async () => {
      await expect(result.current.mutateAsync("user-2")).rejects.toThrow("Sessão de chat ausente.");
    });
    expect(api.inviteParticipant).not.toHaveBeenCalled();
    expect(SUPPORT_CHAT_PARTICIPANTS_QUERY_KEY[0]).toBe("ticketChat");
  });
});
