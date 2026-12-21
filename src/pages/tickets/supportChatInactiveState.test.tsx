import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { TicketChatSession } from "@/api/ticket-chat";
import { SupportChatInactiveState } from "./SupportChatInactiveState";
import {
  statusMessage,
  supportChatEndedHint,
  supportChatInactiveReason,
  supportChatMessageCountLabel,
} from "./supportChatStatus";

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

  it("o texto de apoio do Ended não repete 'Conversa encerrada.'", () => {
    expect(
      supportChatEndedHint(
        "Conversa encerrada. A janela continua aberta para leitura — o histórico fica no chamado.",
      ),
    ).toBe("A janela continua aberta para leitura — o histórico fica no chamado.");
    expect(supportChatEndedHint("A janela continua aberta.")).toBe("A janela continua aberta.");
    expect(supportChatEndedHint(null)).toBeNull();
  });
});

describe("SupportChatInactiveState", () => {
  it("agrupa status, contagem e metadados no cartão e integra motivo, hint e ações", () => {
    render(
      <SupportChatInactiveState
        statusLabel="Encerrado"
        messageCount={1}
        reason="Por inatividade."
        hint="A janela continua aberta para leitura."
        meta={<span>Identidade do solicitante</span>}
        actions={<button type="button">Iniciar nova conversa</button>}
        menu={<button type="button" aria-label="Mais ações do chat">⋯</button>}
      />,
    );

    const card = screen.getByTestId("support-chat-inactive-state");
    expect(card.tagName).toBe("SECTION");
    expect(card.getAttribute("aria-label")).toBe("Estado da conversa");
    expect(screen.getByRole("region", { name: "Estado da conversa" })).toBe(card);
    expect(card.className).toContain(
      "rounded-xl border border-border bg-surface-light/40 p-3 sm:p-4",
    );
    expect(within(card).getByText("Encerrado")).toBeTruthy();
    expect(within(card).getByTestId("support-chat-message-count").textContent).toBe("1 mensagem");
    expect(within(card).getByText("Identidade do solicitante")).toBeTruthy();
    expect(within(card).getByText("Por inatividade.")).toBeTruthy();
    expect(within(card).getByText("A janela continua aberta para leitura.")).toBeTruthy();

    const actions = within(card).getByTestId("support-chat-inactive-actions");
    expect(within(card).getByRole("group", { name: "Ações do estado da conversa" })).toBe(actions);
    expect(within(actions).getByRole("button", { name: "Iniciar nova conversa" })).toBeTruthy();
    expect(within(actions).getByRole("button", { name: "Mais ações do chat" })).toBeTruthy();
  });

  it("omite contagem zerada e aceita o estado sem sessão com o motivo de bloqueio", () => {
    const { rerender } = render(
      <SupportChatInactiveState
        statusLabel="Sem conversa"
        messageCount={0}
        reason="O chamado não está vinculado a uma máquina."
      />,
    );
    expect(screen.queryByTestId("support-chat-message-count")).toBeNull();
    expect(screen.getByText("O chamado não está vinculado a uma máquina.")).toBeTruthy();
    expect(screen.queryByTestId("support-chat-inactive-actions")).toBeNull();

    rerender(<SupportChatInactiveState statusLabel="Recusado" messageCount={2} reason="O usuário recusou o chat." />);
    expect(screen.getByTestId("support-chat-message-count").textContent).toBe("2 mensagens");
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
    expect(panel).toContain("hint={inactiveHint}");
    expect(panel).toContain("supportChatInactiveReason(sessionForUi)");
    expect(panel).toContain("supportChatEndedHint(client.endedNotice)");
    expect(panel).toContain('disabledReason ?? "Nenhuma conversa ativa no momento."');
    expect(panel).toContain("supportChatMessageCountLabel(sessionForUi.messageCount)");
    expect(panel).not.toContain("mensagem(ns)");
    expect(source("TicketChatHistory.tsx")).toContain("supportChatMessageCountLabel(session.messageCount)");
    expect(source("TicketChatHistory.tsx")).not.toContain("mensagem(ns)");
    expect(panel).not.toContain("{notice &&");
    expect(panel).toContain('sessionForUi?.status === "Pending" && canManage && isOwner && (');
    expect(panel).toContain("Reenviar convite");
    expect(panel).toContain("Iniciar nova conversa");
    expect(panel).toContain("menu={actionsMenu}");
    expect(panel).toContain("<SupportChatTeamMenu");
    expect(panel).toContain('aria-label="Mais ações do chat"');
    expect(panel).toContain("Exportar transcrição (.md)");
  });

  it("o cartão tem a mesma borda/raio das mensagens e separa razão das ações", () => {
    const state = source("SupportChatInactiveState.tsx");
    expect(state).toContain("rounded-xl border border-border bg-surface-light/40 p-3 sm:p-4");
    expect(state).toContain('data-testid="support-chat-inactive-state"');
    expect(state).toContain('aria-label="Estado da conversa"');
    expect(state).toContain("flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5");
    expect(state).toContain("border-t border-border/60 pt-3");
    expect(state).toContain("basis-52");
    expect(state).toContain("ml-auto flex min-w-0 shrink-0 flex-wrap items-center justify-end gap-2");
    expect(state).toContain("data-testid=\"support-chat-inactive-actions\"");
  });
});
