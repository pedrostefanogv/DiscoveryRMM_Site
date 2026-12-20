import { describe, expect, it } from "vitest";

// Guarda estrutural do layout compacto aprovado na task-20. Os testes de
// componente cobrem estados e interação; estes prendem a organização do JSX
// (indicador/Equipe/Ligar no cabeçalho, sem cards permanentes no fluxo).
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
    expect(panel.indexOf("<SupportCallIndicator state={callController.state} />")).toBeLessThan(
      panel.indexOf("<SupportChatTeamMenu"),
    );
    expect(panel.indexOf("<SupportCallHeaderAction")).toBeLessThan(panel.indexOf("<SupportChatTeamMenu"));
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
