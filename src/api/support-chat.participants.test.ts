import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  del: vi.fn(),
}));
vi.mock("./client", () => ({ api }));

import { supportChatApi } from "./support-chat";

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue([]);
  api.post.mockResolvedValue({});
  api.del.mockResolvedValue({});
});

describe("supportChatApi — contrato de participantes internos", () => {
  it("lista e convida na rota da sessão, com o userId no corpo", async () => {
    await supportChatApi.listParticipants("sessao-1");
    expect(api.get).toHaveBeenCalledWith("/api/v1/support-chat/sessions/sessao-1/participants");

    await supportChatApi.inviteParticipant("sessao-1", "user-2");
    expect(api.post).toHaveBeenCalledWith(
      "/api/v1/support-chat/sessions/sessao-1/participants",
      { userId: "user-2" },
    );
  });

  it("consulta candidatos a apoio no endpoint dedicado com query/limite", async () => {
    await supportChatApi.listCollaboratorCandidates("sessao-1");
    expect(api.get).toHaveBeenCalledWith(
      "/api/v1/support-chat/sessions/sessao-1/collaborator-candidates?limit=50",
    );

    await supportChatApi.listCollaboratorCandidates("sessao-1", "  Ana Silva  ");
    expect(api.get).toHaveBeenLastCalledWith(
      "/api/v1/support-chat/sessions/sessao-1/collaborator-candidates?query=Ana+Silva&limit=50",
    );

    await supportChatApi.listCollaboratorCandidates("sessao-1", "ana@exemplo.test", 12);
    expect(api.get).toHaveBeenLastCalledWith(
      "/api/v1/support-chat/sessions/sessao-1/collaborator-candidates?query=ana%40exemplo.test&limit=12",
    );
  });

  it("remove pelo userId na rota da sessão", async () => {
    await supportChatApi.removeParticipant("sessao-1", "user-2");
    expect(api.del).toHaveBeenCalledWith(
      "/api/v1/support-chat/sessions/sessao-1/participants/user-2",
    );
  });

  it("busca os convites pendentes do próprio usuário", async () => {
    await supportChatApi.listPendingInvites();
    expect(api.get).toHaveBeenCalledWith("/api/v1/support-chat/invites/pending");
  });

  it("aceita e recusa pelo participantId do convite", async () => {
    await supportChatApi.acceptInvite("convite-1");
    expect(api.post).toHaveBeenCalledWith("/api/v1/support-chat/invites/convite-1/accept");

    await supportChatApi.declineInvite("convite-1");
    expect(api.post).toHaveBeenCalledWith("/api/v1/support-chat/invites/convite-1/decline");
  });
});
