import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupportChatParticipant } from "@/api/support-chat";
import { SupportChatTeamMenu } from "./SupportChatTeamMenu";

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
  participant({ id: "owner-1", userId: "owner-1", displayName: "Ana Responsável", role: "Owner", status: "Active" }),
  participant({ id: "carlos-1", userId: "carlos-1", displayName: "Carlos Apoio" }),
  participant({ id: "bia-1", userId: "bia-1", displayName: "Bia Especialista", status: "Invited", acceptedAt: null }),
  participant({ id: "dora-1", userId: "dora-1", displayName: "Dora Antiga", status: "Removed", acceptedAt: null }),
];

function renderMenu(overrides: Partial<Parameters<typeof SupportChatTeamMenu>[0]> = {}) {
  const props = {
    sessionId: "session-1",
    participants: TEAM,
    currentUserId: "owner-1",
    canManageParticipants: true,
    onInvite: vi.fn(),
    onRemove: vi.fn(),
    ...overrides,
  };
  render(<SupportChatTeamMenu {...props} />);
  return { ...props, button: screen.getByTestId("support-chat-team-button") };
}

afterEach(cleanup);

describe("SupportChatTeamMenu — Equipe no cabeçalho em popover", () => {
  it("abre pelo botão compacto e carrega a mesma equipe dentro do diálogo", () => {
    const { button } = renderMenu();
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(button.textContent).toContain("3");
    expect(screen.queryByRole("dialog", { name: "Equipe do atendimento" })).toBeNull();

    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    const dialog = screen.getByRole("dialog", { name: "Equipe do atendimento" });
    expect(within(dialog).getByRole("list", { name: "Participantes internos" }).textContent).toContain("Carlos Apoio");
    expect(within(dialog).getByRole("button", { name: "Convidar apoio" })).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Convidar apoio" }));

    fireEvent.click(screen.getByRole("button", { name: "Equipe do atendimento" }));
    expect(screen.queryByRole("dialog", { name: "Equipe do atendimento" })).toBeNull();
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("Convidar apoio fecha o popover antes de abrir o modal de convite", () => {
    const { onInvite } = renderMenu();
    fireEvent.click(screen.getByTestId("support-chat-team-button"));
    fireEvent.click(screen.getByRole("button", { name: "Convidar apoio" }));
    expect(onInvite).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog", { name: "Equipe do atendimento" })).toBeNull();
  });

  it("fecha o popover e delega a remoção antes do ConfirmDialog abrir", () => {
    const onRemove = vi.fn();
    renderMenu({ onRemove });
    fireEvent.click(screen.getByTestId("support-chat-team-button"));
    fireEvent.click(screen.getByRole("button", { name: "Remover acesso de Carlos Apoio" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
    const removed = (onRemove.mock.calls[0] as [SupportChatParticipant] | undefined)?.[0];
    expect(removed).toMatchObject({ id: "carlos-1", status: "Active" });
    // O ConfirmDialog do pai assume o foco/Escape a partir daqui; o popover já saiu.
    expect(screen.queryByRole("dialog", { name: "Equipe do atendimento" })).toBeNull();
    expect(screen.getByTestId("support-chat-team-button").getAttribute("aria-expanded")).toBe("false");
  });

  it("Escape fecha e devolve o foco ao botão Equipe", () => {
    const { button } = renderMenu();
    fireEvent.click(button);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Equipe do atendimento" })).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("o botão de fechar do painel também devolve o foco ao gatilho", async () => {
    const { button } = renderMenu();
    fireEvent.click(button);
    fireEvent.click(screen.getByRole("button", { name: "Fechar equipe do atendimento" }));
    expect(screen.queryByRole("dialog", { name: "Equipe do atendimento" })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it("sem permissão de gerenciar, não oferece convite nem remoção", () => {
    renderMenu({ canManageParticipants: false });
    fireEvent.click(screen.getByTestId("support-chat-team-button"));
    const dialog = screen.getByRole("dialog", { name: "Equipe do atendimento" });
    expect(within(dialog).queryByRole("button", { name: "Convidar apoio" })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: /Remover acesso/ })).toBeNull();
    expect(within(dialog).getByRole("list", { name: "Participantes internos" })).toBeTruthy();
  });

  it("alinha o popover à esquerda em telas >= sm para não cortar na borda", () => {
    renderMenu();
    fireEvent.click(screen.getByTestId("support-chat-team-button"));
    const dialog = screen.getByRole("dialog", { name: "Equipe do atendimento" });
    expect(dialog.className).toContain("sm:left-0");
    expect(dialog.className).not.toContain("sm:right-0");
  });
});
