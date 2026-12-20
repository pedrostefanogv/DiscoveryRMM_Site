import { describe, expect, it } from "vitest";

const SOURCES = import.meta.glob("./*.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

function source(name: string): string {
  const entry = Object.entries(SOURCES).find(([path]) => path.endsWith(name));
  if (!entry) throw new Error("fonte não encontrada: " + name);
  return entry[1];
}

describe("chat de suporte — integração de participantes internos", () => {
  it("o painel compartilhado cobre os dois contextos e usa o mesmo contrato", () => {
    const panel = source("SupportChatPanel.tsx");
    expect(panel).toContain("useSupportChatParticipants(sessionId");
    expect(panel).toContain("useSupportChatPendingInvites(client, canManage)");
    expect(panel).toContain("<SupportChatTeamMenu");
    expect(panel).not.toMatch(/<SupportChatTeam\s/);
    expect(panel).toContain("<SupportPendingInvites");
    expect(panel).toContain("participants={participants}");
    expect(panel).toContain("<SupportChatInviteModal");
    expect(panel).toContain("sessionId={sessionId}");
    expect(panel).toContain("currentUserId={currentUserId}");
    expect(panel).toContain("useInviteSupportChatParticipant(sessionId)");
    expect(panel).toContain("useRemoveSupportChatParticipant(sessionId)");
    expect(panel).toContain("useRespondSupportChatInvite()");
  });

  it("ações de gestão da conversa exigem o Owner ativo, além da permissão", () => {
    const panel = source("SupportChatPanel.tsx");
    expect(panel).toContain("isSupportChatOwner(participants, currentUserId, sessionForUi.startedByUserId)");
    expect(panel).toContain("sessionForUi?.status === \"Pending\" && canManage && isOwner &&");
    expect(panel).toContain("sessionForUi?.status === \"Active\" && canManage && isOwner &&");
    expect(panel).toContain("canManageParticipants={canManageParticipants}");
  });

  it("a transferência usa a equipe da sessão (colaborador ativo) em vez do IAM inteiro", () => {
    const modals = source("SupportChatModals.tsx");
    const panel = source("SupportChatPanel.tsx");
    expect(panel).toContain("participants={participants}");
    expect(modals).toContain("participant.role === \"Collaborator\" && participant.status === \"Active\"");
    expect(modals).not.toContain("iamApi");
  });

  it("o convite usa o endpoint dedicado de candidatos, sem iamApi/Users.View", () => {
    const invite = source("SupportChatInviteModal.tsx");
    expect(invite).not.toContain("iamApi");
    expect(invite).not.toContain("@/api/iam");
    expect(invite).toContain("useSupportChatCollaboratorCandidates");
    expect(invite).toContain("useDebouncedValue");
    expect(invite).toContain("Buscando candidatos…");
    expect(invite).toContain("role=\"alert\"");
    expect(invite).toContain("support-chat-invite-results-status");
  });

  it("os avisos de visibilidade e de escopo aparecem antes de convidar/aceitar", () => {
    const invite = source("SupportChatInviteModal.tsx");
    const team = source("SupportChatTeam.tsx");
    expect(invite).toContain("visíveis à pessoa atendida");
    expect(invite).toContain("não dá acesso à tela remota");
    expect(team).toContain("visíveis à pessoa atendida");
    expect(team).toContain("não dá acesso à tela remota");
    const menu = source("SupportChatTeamMenu.tsx");
    expect(menu).toContain("<SupportHeaderPopover");
    expect(menu).toContain("<SupportChatTeam");
    expect(menu).toContain("onInvite");
  });
});
