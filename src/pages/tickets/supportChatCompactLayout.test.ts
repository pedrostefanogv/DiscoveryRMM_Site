import { describe, expect, it } from "vitest";

// Guarda estrutural do layout compacto aprovado nas tasks 20 e 22. Os testes de
// componente cobrem estados e interação; estes prendem a organização do JSX
// (status/badge WebRTC, grupos de ações, sem cards permanentes no fluxo).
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

describe("chat de suporte — layout compacto de chamada e equipe", () => {
  it("põe indicador, Ligar e Equipe no cabeçalho e remove os cards do fluxo", () => {
    const panel = source("SupportChatPanel.tsx");
    expect(panel).toContain("flex min-h-0 flex-1 flex-col gap-2");
    expect(panel).toContain("<SupportCallIndicator state={callController.state} />");
    expect(panel).toContain("<SupportCallHeaderAction");
    expect(panel).toContain("<SupportChatTeamMenu");
    expect(panel).toContain("<SupportCallControlsView");
    expect(panel).not.toMatch(/<SupportChatTeam\s/);
    expect(panel).not.toMatch(/<SupportCallControls\s/);
  });

  it("task-22: status/mensagens à esquerda e badge WebRTC textual à direita", () => {
    const panel = source("SupportChatPanel.tsx");
    expect(panel).not.toContain("Iniciado por");
    const statusStart = panel.indexOf('data-testid="support-chat-status-line"');
    const actionsStart = panel.indexOf('data-testid="support-chat-actions-line"');
    expect(statusStart).toBeGreaterThan(0);
    expect(actionsStart).toBeGreaterThan(statusStart);
    const statusLine = panel.slice(statusStart, actionsStart);
    expect(statusLine).toContain('data-testid="support-chat-status-left"');
    expect(statusLine).toContain("messageCount");
    expect(statusLine).toContain('data-testid="support-chat-status-right"');
    expect(statusLine).toContain("<SupportCallIndicator state={callController.state} />");
    expect(statusLine.indexOf("<SupportCallIndicator state={callController.state} />")).toBeGreaterThan(
      statusLine.indexOf('data-testid="support-chat-status-right"'),
    );
    expect(statusLine).not.toContain("SupportCallHeaderAction");
    expect(statusLine).not.toContain("SupportChatTeamMenu");
  });

  it("task-22: Ligar/Equipe e primárias à esquerda; Encerrar antes do menu à direita", () => {
    const panel = source("SupportChatPanel.tsx");
    const primaryStart = panel.indexOf('data-testid="support-chat-primary-actions"');
    const secondaryStart = panel.indexOf('data-testid="support-chat-secondary-actions"');
    const callStart = panel.indexOf("{callController.state && (");
    expect(primaryStart).toBeGreaterThan(0);
    expect(secondaryStart).toBeGreaterThan(primaryStart);
    expect(callStart).toBeGreaterThan(secondaryStart);
    const primary = panel.slice(primaryStart, secondaryStart);
    const secondary = panel.slice(secondaryStart, callStart);
    expect(primary).toContain("<SupportCallHeaderAction");
    expect(primary).toContain("<SupportChatTeamMenu");
    expect(primary).toContain("Reenviar convite");
    expect(primary).toContain("Iniciar nova conversa");
    expect(primary).not.toContain("Encerrar");
    expect(secondary).toContain("Encerrar");
    expect(secondary).toContain("Mais ações do chat");
    expect(secondary.indexOf("Encerrar")).toBeLessThan(secondary.indexOf("Mais ações do chat"));
  });

  it("task-22: indicador não esconde o texto em viewport estreita (<sm)", () => {
    const indicator = source("SupportCallIndicator.tsx");
    expect(indicator).toContain('<span aria-hidden="true" className="whitespace-nowrap">');
    expect(indicator).not.toContain("hidden truncate sm:inline");
    expect(indicator).toContain("label: 'WebRTC conectado'");
    expect(indicator).toContain("label: 'WebRTC conectando…'");
    expect(indicator).toContain("label: 'WebRTC reconectando…'");
    expect(indicator).toContain("label: 'WebRTC falhou'");
  });

  it("mantém a conversa como flex-1 e deixa o vídeo como overlay dentro dela", () => {
    const panel = source("SupportChatPanel.tsx");
    expect(panel).toContain("relative flex min-h-0 flex-1 flex-col rounded-xl border border-border");
    expect(panel).toContain("<SupportCallRemoteMedia");
    expect(panel).toContain("<SupportCallVideoOverlay");
    expect(panel).not.toContain("showVideoPanel");
    const overlayIndex = panel.indexOf("<SupportCallVideoOverlay");
    expect(overlayIndex).toBeGreaterThan(panel.indexOf("relative flex min-h-0 flex-1 flex-col rounded-xl border border-border"));
    expect(overlayIndex).toBeLessThan(panel.indexOf("<ImageLightbox"));
  });

  it("vídeo só aparece com track viva e não tem placeholder em card", () => {
    const media = source("SupportCallRemoteMedia.tsx");
    expect(media).toContain("if (feeds.length === 0) return null;");
    expect(media).toContain("absolute right-2 top-2 z-20");
    expect(media).not.toContain("Câmera desligada");
    expect(media).not.toContain("Reconectando vídeo");
  });

  it("os controles usam o gate do servidor e a faixa tem 48px", () => {
    const controls = source("SupportCallControls.tsx");
    expect(controls).toContain("state.capabilities?.callAvailable === true");
    expect(controls).toContain("const capabilityAvailable = state.capabilities?.callAvailable === true;");
    expect(controls).toContain("const BAR_CLASS =");
    expect(controls).toContain("min-h-12");
    expect(controls).toContain("supportCallErrorPresentation");
  });
});
