import { describe, expect, it } from "vitest";

// Guarda estrutural do RBAC dedicado do chat no console (task-32).
const SOURCES = import.meta.glob(
  [
    "./*.tsx",
    "../agents/AgentSupportChatWindow.tsx",
    "../../router.tsx",
    "../../components/layout/MobileBottomNav.tsx",
  ],
  { query: "?raw", import: "default", eager: true },
) as Record<string, string>;

function source(name: string): string {
  const entry = Object.entries(SOURCES).find(([path]) => path.endsWith(name));
  if (!entry) throw new Error("fonte não encontrada: " + name);
  return entry[1];
}

function before(sourceText: string, marker: string, window = 500): string {
  const index = sourceText.indexOf(marker);
  if (index < 0) throw new Error("marcador não encontrado: " + marker);
  return sourceText.slice(Math.max(0, index - window), index);
}

describe("RBAC dedicado do chat no console — SupportChat.View/Edit", () => {
  it("gerenciamento do chat deixa de usar Tickets.Edit e passa a exigir SupportChat.Edit", () => {
    for (const file of [
      "AgentSupportChatWindow.tsx",
      "TicketChatWindow.tsx",
      "TicketDetail.tsx",
    ]) {
      const text = source(file);
      expect(text).toContain("['supportchat.edit', 'supportchat.*', 'admin.*']");
      expect(text).not.toContain("tickets.chat");
    }
    expect(source("MobileBottomNav.tsx")).toContain(
      "const CHAT_PERMISSIONS = ['supportchat.view', 'supportchat.edit', 'supportchat.*', 'admin.*'];",
    );
  });

  it("as janelas dedicadas de chat exigem SupportChat.View/Edit na rota, não Tickets/Agents", () => {
    const router = source("router.tsx");
    for (const target of ["<TicketChatWindow />", "<AgentSupportChatWindow />"]) {
      const gate = before(router, target, 600);
      expect(gate).toContain("supportchat.view");
      expect(gate).toContain("supportchat.edit");
      expect(gate).toContain("supportchat.*");
      expect(gate).not.toContain("tickets.view");
      expect(gate).not.toContain("tickets.*");
      expect(gate).not.toContain("agents.*");
    }
  });
});
