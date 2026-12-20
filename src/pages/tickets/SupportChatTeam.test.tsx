import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { SupportChatParticipant } from "@/api/support-chat";
import { SupportChatTeam, SupportPendingInvites } from "./SupportChatTeam";

function participant(overrides: Partial<SupportChatParticipant> = {}): SupportChatParticipant {
  return {
    id: "participant-1",
    sessionId: "session-1",
    ticketId: "ticket-1",
    agentId: "agent-1",
    userId: "user-1",
    displayName: "Pessoa Interna",
    role: "Collaborator",
    status: "Active",
    invitedByUserId: "owner-1",
    invitedByName: "Ana Responsável",
    createdAt: "2026-12-19T12:00:00Z",
    acceptedAt: "2026-12-19T12:01:00Z",
    expiresAt: null,
    ...overrides,
  };
}

const TEAM = [
  participant({
    id: "owner-1",
    userId: "owner-1",
    displayName: "Ana Responsável",
    role: "Owner",
    status: "Active",
  }),
  participant({ id: "carlos-1", userId: "carlos-1", displayName: "Carlos Apoio" }),
  participant({
    id: "bia-1",
    userId: "bia-1",
    displayName: "Bia Especialista",
    status: "Invited",
    acceptedAt: null,
    expiresAt: "2026-12-19T12:30:00Z",
  }),
  participant({
    id: "dora-1",
    userId: "dora-1",
    displayName: "Dora Antiga",
    status: "Removed",
    acceptedAt: null,
  }),
];

describe("SupportChatTeam", () => {
  it("lista participantes com papel e estado, incluindo quem está na conversa", () => {
    render(
      <SupportChatTeam
        participants={TEAM}
        currentUserId="owner-1"
        canManageParticipants={false}
      />,
    );

    const list = screen.getByRole("list", { name: "Participantes internos" });
    expect(list.textContent).toContain("Ana Responsável (você)");
    expect(list.textContent).toContain("Responsável");
    expect(list.textContent).toContain("Ativo");
    expect(list.textContent).toContain("Carlos Apoio");
    expect(list.textContent).toContain("Apoio");
    expect(list.textContent).toContain("Bia Especialista");
    expect(list.textContent).toContain("Convite pendente");
    expect(list.textContent).toContain("Dora Antiga");
    expect(list.textContent).toContain("Removido");
    expect(screen.getByText(/2 ativo\(s\)/)).toBeTruthy();
    expect(screen.getByText(/1 convite\(s\) pendente\(s\)/)).toBeTruthy();
  });

  it("explica que mensagens de apoio são visíveis e que o convite não dá tela remota", () => {
    render(
      <SupportChatTeam participants={TEAM} currentUserId="owner-1" canManageParticipants={false} />,
    );
    const section = screen.getByRole("region", { name: "Equipe do atendimento" });
    expect(section.textContent).toContain("Mensagens de colaboradores são visíveis à pessoa atendida");
    expect(section.textContent).toContain("não dá acesso à tela remota");
  });

  it("só oferece convidar quando o usuário pode gerenciar participantes", () => {
    const { rerender } = render(
      <SupportChatTeam participants={TEAM} currentUserId="carlos-1" canManageParticipants={false} />,
    );
    expect(screen.queryByRole("button", { name: "Convidar apoio" })).toBeNull();

    const onInvite = vi.fn();
    rerender(
      <SupportChatTeam
        participants={TEAM}
        currentUserId="owner-1"
        canManageParticipants
        onInvite={onInvite}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Convidar apoio" }));
    expect(onInvite).toHaveBeenCalledTimes(1);
  });

  it("remove apenas colaborador ativo/convidado e nunca o Owner", () => {
    const onRemove = vi.fn();
    render(
      <SupportChatTeam
        participants={TEAM}
        currentUserId="owner-1"
        canManageParticipants
        onRemove={onRemove}
      />,
    );

    expect(screen.queryByRole("button", { name: /Ana Responsável/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Dora Antiga/ })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Remover acesso de Carlos Apoio" }));
    expect(onRemove).toHaveBeenLastCalledWith(expect.objectContaining({ id: "carlos-1" }));

    fireEvent.click(screen.getByRole("button", { name: "Cancelar convite de Bia Especialista" }));
    expect(onRemove).toHaveBeenLastCalledWith(expect.objectContaining({ id: "bia-1" }));
  });

  it("não mostra controles de remoção a quem não é Owner/permissão", () => {
    render(
      <SupportChatTeam
        participants={TEAM}
        currentUserId="carlos-1"
        canManageParticipants={false}
        onRemove={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: /remover|cancelar convite/i })).toBeNull();
  });

  it("tolera lista vazia, carregamento e erro sem esconder o convite do Owner", () => {
    const onInvite = vi.fn();
    const { rerender } = render(
      <SupportChatTeam participants={[]} currentUserId="owner-1" canManageParticipants loading onInvite={onInvite} />,
    );
    expect(screen.getByText("Carregando equipe…")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Convidar apoio" })).toBeTruthy();

    rerender(
      <SupportChatTeam participants={[]} currentUserId="owner-1" canManageParticipants error onInvite={onInvite} />,
    );
    expect(screen.getByText("Não foi possível carregar a equipe agora.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Convidar apoio" })).toBeTruthy();
  });
});

describe("SupportPendingInvites", () => {
  it("mostra o convite com avisos claros e ações de aceitar/recusar", () => {
    const onAccept = vi.fn();
    const onDecline = vi.fn();
    const invite = participant({ id: "convite-1", status: "Invited", invitedByName: "Ana Responsável" });
    render(<SupportPendingInvites invites={[invite]} onAccept={onAccept} onDecline={onDecline} />);

    const section = screen.getByRole("region", { name: "Convites pendentes de apoio" });
    expect(section.textContent).toContain("Ana Responsável convidou você para acompanhar esta conversa como apoio.");
    expect(section.textContent).toContain("verá o histórico e os anexos");
    expect(section.textContent).toContain("visíveis à pessoa atendida");
    expect(section.textContent).toContain("não dá acesso à tela remota");

    fireEvent.click(screen.getByRole("button", { name: "Aceitar convite" }));
    expect(onAccept).toHaveBeenCalledWith(invite);
    fireEvent.click(screen.getByRole("button", { name: "Recusar" }));
    expect(onDecline).toHaveBeenCalledWith(invite);
  });

  it("desabilita os botões do convite que está sendo respondido", () => {
    const invite = participant({ id: "convite-1" });
    const { rerender } = render(
      <SupportPendingInvites
        invites={[invite]}
        responseInFlight={{ participantId: "convite-1", accept: true }}
        onAccept={vi.fn()}
        onDecline={vi.fn()}
      />,
    );
    const accepting = screen.getByRole("button", { name: "Aceitando…" });
    expect((accepting as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Recusar" }) as HTMLButtonElement).disabled).toBe(true);

    rerender(
      <SupportPendingInvites
        invites={[invite]}
        responseInFlight={{ participantId: "convite-1", accept: false }}
        onAccept={vi.fn()}
        onDecline={vi.fn()}
      />,
    );
    expect((screen.getByRole("button", { name: "Recusando…" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Aceitar convite" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("não renderiza nada sem convites", () => {
    const { container } = render(
      <SupportPendingInvites invites={[]} onAccept={vi.fn()} onDecline={vi.fn()} />,
    );
    expect(container.firstChild).toBeNull();
  });
});
