import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { TicketChatSession } from "@/api/ticket-chat";
import { SupportChatInactiveState } from "./SupportChatInactiveState";
import {
  statusMessage,
  supportChatInactiveReason,
  supportChatMessageCountLabel,
} from "./supportChatStatus";

const SOURCES = import.meta.glob(["./*.tsx", "./supportChatStatus.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

function source(name: string): string {
  const entry = Object.entries(SOURCES).find(([path]) => path.endsWith(name));
  if (!entry) throw new Error("fonte não encontrada: " + name);
  return entry[1];
}

function session(overrides: Partial<TicketChatSession> = {}): TicketChatSession {
  return {
    id: "session-1",
    ticketId: null,
    agentId: "agent-1",
    status: "Ended",
    startedAt: "2026-12-21T22:00:00Z",
    messageCount: 1,
    ...overrides,
  };
}

describe("estado sem conversa ativa — textos", () => {
  it("conta mensagens com plural correto (sem 'mensagem(ns)')", () => {
    expect(supportChatMessageCountLabel(0)).toBe("0 mensagens");
    expect(supportChatMessageCountLabel(1)).toBe("1 mensagem");
    expect(supportChatMessageCountLabel(2)).toBe("2 mensagens");
    expect(supportChatMessageCountLabel(12)).toBe("12 mensagens");
  });

  it("o motivo do cartão não repete o selo, sem alterar a frase do histórico", () => {
    const inactivity = session({ status: "Ended", endReason: "inactivity" });
    expect(supportChatInactiveReason(inactivity)).toBe("Por inatividade.");
    expect(statusMessage(inactivity)).toBe("Conversa encerrada por inatividade.");

    expect(supportChatInactiveReason(session({ status: "Ended", endReason: "ticket_closed" }))).toBe(
      "O chamado foi fechado.",
    );
    expect(supportChatInactiveReason(session({ status: "Ended", endedBy: "user" }))).toBe("Pelo usuário.");
    expect(supportChatInactiveReason(session({ status: "Ended" }))).toBeNull();
    expect(supportChatInactiveReason(session({ status: "Pending" }))).toContain("aguarda a confirmação");
    expect(supportChatInactiveReason(session({ status: "Expired" }))).toBe(
      "O convite expirou sem resposta na máquina.",
    );
    expect(supportChatInactiveReason(session({ status: "Declined", declinedReason: "busy" }))).toBe(
      "A máquina já está em outro chat de suporte.",
    );
  });
});

describe("SupportChatInactiveState", () => {
  it("mostra uma linha única com selo, contagem, Equipe, CTA e menu; motivo fica em title/sr-only", () => {
    render(
      <SupportChatInactiveState
        statusLabel="Encerrado"
        messageCount={1}
        reason="Por inatividade."
        teamMenu={<button type="button">Equipe</button>}
        actions={<button type="button">Iniciar nova conversa</button>}
        menu={<button type="button" aria-label="Mais ações do chat">⋯</button>}
      />,
    );

    const card = screen.getByTestId("support-chat-inactive-state");
    expect(card.tagName).toBe("SECTION");
    expect(card.getAttribute("aria-label")).toBe("Estado da conversa");
    expect(screen.getByRole("region", { name: "Estado da conversa" })).toBe(card);
    expect(card.className).toContain(
      "rounded-xl border border-border bg-surface-light/40 px-3 py-2",
    );
    expect(card.className).not.toContain("sm:p-4");

    const row = card.firstElementChild as HTMLElement;
    expect(row.tagName).toBe("DIV");
    expect(row.className).toContain("flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5");
    expect(within(row).getByTestId("support-chat-inactive-status").textContent).toBe("Encerrado");
    expect(within(row).getByTestId("support-chat-message-count").textContent).toBe("1 mensagem");
    expect(within(row).getByText("Equipe")).toBeTruthy();

    const actions = within(row).getByTestId("support-chat-inactive-actions");
    expect(within(row).getByRole("group", { name: "Ações do estado da conversa" })).toBe(actions);
    expect(within(actions).getByRole("button", { name: "Iniciar nova conversa" })).toBeTruthy();
    expect(within(actions).getByRole("button", { name: "Mais ações do chat" })).toBeTruthy();

    // O motivo não ocupa linha visual: só title para tooltip e um sr-only.
    expect(card.getAttribute("title")).toBe("Por inatividade.");
    const reason = within(card).getByTestId("support-chat-inactive-reason");
    expect(reason.className).toBe("sr-only");
    expect(reason.textContent).toContain("Por inatividade.");
    expect(card.querySelectorAll("p")).toHaveLength(0);
  });

  it("omite contagem zerada e motivo visual; o motivo fica sr-only/title", () => {
    const { rerender } = render(
      <SupportChatInactiveState
        statusLabel="Sem conversa"
        messageCount={0}
        reason="O chamado não está vinculado a uma máquina."
      />,
    );
    expect(screen.queryByTestId("support-chat-message-count")).toBeNull();
    expect(screen.queryByTestId("support-chat-inactive-actions")).toBeNull();
    expect(screen.getByTestId("support-chat-inactive-reason").className).toBe("sr-only");
    expect(screen.getByTestId("support-chat-inactive-reason").textContent).toContain(
      "O chamado não está vinculado a uma máquina.",
    );
    expect(screen.getByTestId("support-chat-inactive-state").getAttribute("title")).toBe(
      "O chamado não está vinculado a uma máquina.",
    );

    rerender(<SupportChatInactiveState statusLabel="Recusado" messageCount={2} reason="O usuário recusou o chat." />);
    expect(screen.getByTestId("support-chat-message-count").textContent).toBe("2 mensagens");
    expect(screen.getByTestId("support-chat-inactive-reason").textContent).toContain("O usuário recusou o chat.");
  });
});

describe("estado sem conversa ativa — integração estrutural", () => {
  it("o SupportChatPanel usa o cartão nos estados não ativos e mantém as affordances", () => {
    const panel = source("SupportChatPanel.tsx");
    expect(panel).toContain("const isActiveConversation = sessionForUi?.status === \"Active\"");
    expect(panel).toContain("{isActiveConversation ? (");
    expect(panel).toContain("<SupportChatInactiveState");
    expect(panel.indexOf("<SupportChatInactiveState")).toBeGreaterThan(
      panel.indexOf('data-testid="support-chat-header"'),
    );
    expect(panel).toContain(
      'statusLabel={sessionForUi ? STATUS_LABEL[sessionForUi.status] ?? sessionForUi.status : "Sem conversa"}',
    );
    expect(panel).toContain("messageCount={sessionForUi?.messageCount ?? 0}");
    expect(panel).toContain("reason={inactiveReason}");
    expect(panel).toContain("supportChatInactiveReason(sessionForUi)");
    expect(panel).toContain('disabledReason ?? "Nenhuma conversa ativa no momento."');
    expect(panel).toContain("supportChatMessageCountLabel(sessionForUi.messageCount)");
    expect(panel).not.toContain("mensagem(ns)");
    expect(panel).toContain("teamMenu={");

    const inactive = panel.slice(
      panel.indexOf("<SupportChatInactiveState"),
      panel.indexOf("{callController.state && ("),
    );
    expect(inactive).toContain("<SupportChatTeamMenu");
    expect(inactive).not.toContain("RequesterIdentityBadge");
    expect(inactive).not.toContain("hint=");
    expect(inactive).not.toContain("inactiveHint");
    expect(inactive).not.toContain("endedNotice");
    expect(inactive).not.toContain("flex-1");
    expect(inactive).toContain('className="shrink-0 whitespace-nowrap"');

    expect(panel).not.toContain("{notice &&");
    expect(panel).toContain('sessionForUi?.status === "Pending" && canManage && isOwner && (');
    expect(panel).toContain("Reenviar convite");
    expect(panel).toContain("Iniciar nova conversa");
    expect(panel).toContain("menu={actionsMenu}");
    expect(panel).toContain("<SupportChatTeamMenu");
    expect(panel).toContain('aria-label="Mais ações do chat"');
    expect(panel).toContain("Exportar transcrição (.md)");
    expect(panel).not.toContain("supportChatEndedHint");
    expect(source("supportChatStatus.ts")).not.toContain("supportChatEndedHint");
  });

  it("o cartão é uma linha única, sem divisor/segunda linha, e o CTA não encolhe", () => {
    const state = source("SupportChatInactiveState.tsx");
    expect(state).toContain("rounded-xl border border-border bg-surface-light/40 px-3 py-2");
    expect(state).toContain('data-testid="support-chat-inactive-state"');
    expect(state).toContain('aria-label="Estado da conversa"');
    expect(state).toContain("flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5");
    expect(state).toContain("ml-auto flex min-w-0 shrink-0 flex-wrap items-center justify-end gap-2");
    expect(state).toContain("title={reason ?? undefined}");
    expect(state).toContain('className="sr-only"');
    expect(state).toContain('data-testid="support-chat-inactive-reason"');
    expect(state).toContain("teamMenu");
    expect(state).not.toContain("border-t border-border/60 pt-3");
    expect(state).not.toContain("basis-52");
    expect(state).not.toContain("hint");
    expect(state).not.toContain("meta?:");
  });
});
