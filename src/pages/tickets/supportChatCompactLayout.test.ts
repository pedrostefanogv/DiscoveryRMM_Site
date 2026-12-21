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

  it("mantém status, equipe, WebRTC e ações no header ativo e move CTAs para o cartão inativo", () => {
    const panel = source("SupportChatPanel.tsx");
    expect(panel).not.toContain("Iniciado por");
    expect(panel).not.toContain('data-testid="support-chat-status-line"');
    expect(panel).not.toContain('data-testid="support-chat-actions-line"');
    const primaryStart = panel.indexOf('data-testid="support-chat-primary-actions"');
    const secondaryStart = panel.indexOf('data-testid="support-chat-secondary-actions"');
    const callStart = panel.indexOf("{callController.state && (");
    const composerStart = panel.indexOf("ref={composerBoxRef}");
    expect(primaryStart).toBeGreaterThan(0);
    expect(secondaryStart).toBeGreaterThan(primaryStart);
    expect(callStart).toBeGreaterThan(secondaryStart);
    const primary = panel.slice(primaryStart, secondaryStart);
    const secondary = panel.slice(secondaryStart, callStart);
    const composer = panel.slice(composerStart);
    expect(primary).toContain("messageCount");
    expect(primary).toContain("<SupportChatTeamMenu");
    expect(primary).not.toContain("Reenviar convite");
    expect(primary).not.toContain("Iniciar nova conversa");
    expect(primary).not.toContain("SupportCallHeaderAction");
    expect(primary).not.toContain("Encerrar");
    expect(secondary).toContain("<SupportCallIndicator state={callController.state} />");
    expect(secondary).toContain("Encerrar");
    expect(secondary).toContain("{actionsMenu}");
    expect(secondary.indexOf("Encerrar")).toBeLessThan(secondary.indexOf("{actionsMenu}"));

    const menuStart = panel.indexOf("const actionsMenu = (");
    const menuEnd = panel.indexOf("  return (", menuStart);
    expect(menuStart).toBeGreaterThan(0);
    expect(menuEnd).toBeGreaterThan(menuStart);
    const menu = panel.slice(menuStart, menuEnd);
    expect(menu).toContain('aria-label="Mais ações do chat"');
    expect(menu).toContain("Transferir atendimento");
    expect(menu).toContain("Exportar transcrição (.md)");
    expect(menu).toContain("Exportar transcrição (.txt)");
    expect(menu).toContain("Silenciar som de notificação");

    const inactiveStart = panel.indexOf("<SupportChatInactiveState");
    expect(inactiveStart).toBeGreaterThan(0);
    expect(inactiveStart).toBeLessThan(callStart);
    const inactive = panel.slice(inactiveStart, callStart);
    expect(inactive).toContain("statusLabel=");
    expect(inactive).toContain("messageCount={sessionForUi?.messageCount ?? 0}");
    expect(inactive).toContain("reason={inactiveReason}");
    expect(inactive).not.toContain("hint={");
    expect(inactive).not.toContain("RequesterIdentityBadge");
    expect(inactive).toContain("teamMenu={");
    expect(inactive).not.toContain("flex-1");
    expect(inactive).toContain('className="shrink-0 whitespace-nowrap"');
    expect(inactive).toContain("Reenviar convite");
    expect(inactive).toContain("Iniciar nova conversa");
    expect(inactive).toContain("menu={actionsMenu}");

    expect(composer).toContain("<SupportCallHeaderAction");
    expect(composer).toContain("compact");
    expect(composer.indexOf("<SupportCallHeaderAction")).toBeLessThan(composer.indexOf('aria-label="Enviar mensagem"'));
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

  it("o erro de câmera no console oferece Tentar novamente e não mostra o texto cru", () => {
    const panel = source("SupportChatPanel.tsx");
    const controls = source("SupportCallControls.tsx");
    expect(panel).toContain("runCallAction((session) => session.enableCamera(), true)");
    expect(panel).toContain("toSupportCallViewError(error, retryCamera)");
    expect(controls).toContain("error.retryCamera");
    expect(controls).toContain('aria-label="Tentar ligar a câmera novamente"');
    expect(controls).toContain("media_failed:");
    expect(controls).toContain("em uso por outro aplicativo");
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
