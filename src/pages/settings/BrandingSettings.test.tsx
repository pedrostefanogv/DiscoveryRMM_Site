import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import BrandingSettings from "./BrandingSettings";
import { ThemeProvider } from "@/theme/ThemeContext";

const {
  mutateAsyncMock,
  uploadAssetMock,
  deleteAssetMock,
  toastSuccessMock,
  toastErrorMock,
  serverState,
} = vi.hoisted(() => ({
  mutateAsyncMock: vi.fn(),
  uploadAssetMock: vi.fn(),
  deleteAssetMock: vi.fn(),
  toastSuccessMock: vi.fn(),
  toastErrorMock: vi.fn(),
  serverState: {
    brandingSettingsJson: JSON.stringify({
      applicationName: "Acme RMM",
      logoUrl: null,
      logoLightUrl: "/api/v1/public/branding/assets/logo-light?v=1",
      logoDarkUrl: "/api/v1/public/branding/assets/logo-dark?v=2",
      faviconUrl: "/api/v1/public/branding/assets/favicon?v=3",
      primaryColor: "#2563eb",
      secondaryColor: "#0891b2",
      sidebarColor: "#091526",
      headerColor: "#0f213a",
      companyName: "Acme Corp",
      companyWebsite: "https://acme.example.com",
      supportEmail: "suporte@acme.example.com",
      loginSubtitle: "Bem-vindo ao portal Acme",
      loginFooterText: "Suporte 24x7",
      showLoginFeatureCards: true,
    }),
  },
}));

vi.mock("react-hot-toast", () => ({
  default: {
    success: toastSuccessMock,
    error: toastErrorMock,
  },
}));

vi.mock("@/hooks/useConfigurationApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/useConfigurationApi")>();
  return {
    ...actual,
    useServerConfig: () => ({
      data: {
        id: "srv-1",
        brandingSettingsJson: serverState.brandingSettingsJson,
      },
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    }),
    usePatchServerConfig: () => ({
      mutateAsync: mutateAsyncMock,
      isPending: false,
    }),
  };
});

vi.mock("@/services/configurationApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/configurationApi")>();
  return {
    ...actual,
    getPublicBranding: vi.fn().mockResolvedValue({
      applicationName: "Acme RMM",
      primaryColor: "#2563eb",
      secondaryColor: "#0891b2",
    }),
    uploadBrandingAsset: uploadAssetMock,
    deleteBrandingAsset: deleteAssetMock,
  };
});

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <MemoryRouter>
          <BrandingSettings />
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe("BrandingSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("exibe subtítulo de escopo global sem mencionar herança por cliente ou site", () => {
    renderPage();

    const description = screen.getByText(/Identidade visual global aplicada/i);
    expect(description.textContent).not.toMatch(/herdada por clientes|clientes\/sites/i);
    expect(description.textContent).toMatch(/Painel Web/i);
    expect(description.textContent).toMatch(/Agente Desktop/i);
  });

  it("carrega os 15 campos do servidor, permite editar e salvar o contrato completo", async () => {
    mutateAsyncMock.mockResolvedValueOnce({});
    renderPage();

    const appInput = screen.getByLabelText("Nome da aplicação") as HTMLInputElement;
    expect(appInput.value).toBe("Acme RMM");

    const subtitleInput = screen.getByLabelText("Subtítulo / mensagem de boas-vindas") as HTMLInputElement;
    expect(subtitleInput.value).toBe("Bem-vindo ao portal Acme");

    const footerInput = screen.getByLabelText("Texto de rodapé do login") as HTMLInputElement;
    expect(footerInput.value).toBe("Suporte 24x7");

    fireEvent.change(appInput, { target: { value: "Acme Console" } });
    fireEvent.change(footerInput, { target: { value: "Atendimento 0800" } });

    const cardsSwitch = screen.getByRole("switch", {
      name: "Exibir cards informativos na tela de login",
    });
    expect(cardsSwitch.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(cardsSwitch);
    expect(cardsSwitch.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(screen.getByRole("button", { name: /Salvar/i }));

    await waitFor(() => {
      expect(mutateAsyncMock).toHaveBeenCalledTimes(1);
    });

    const patchArg = mutateAsyncMock.mock.calls[0][0] as { brandingSettingsJson: string };
    const saved = JSON.parse(patchArg.brandingSettingsJson);
    expect(saved).toMatchObject({
      applicationName: "Acme Console",
      logoLightUrl: "/api/v1/public/branding/assets/logo-light?v=1",
      logoDarkUrl: "/api/v1/public/branding/assets/logo-dark?v=2",
      faviconUrl: "/api/v1/public/branding/assets/favicon?v=3",
      primaryColor: "#2563eb",
      secondaryColor: "#0891b2",
      sidebarColor: "#091526",
      headerColor: "#0f213a",
      companyName: "Acme Corp",
      companyWebsite: "https://acme.example.com",
      supportEmail: "suporte@acme.example.com",
      loginSubtitle: "Bem-vindo ao portal Acme",
      loginFooterText: "Atendimento 0800",
      showLoginFeatureCards: false,
    });
    expect(toastSuccessMock).toHaveBeenCalledWith("Branding salvo no servidor.");
  });

  it("permite descartar alterações e restaurar para os valores persistidos do servidor", () => {
    renderPage();

    const appInput = screen.getByLabelText("Nome da aplicação") as HTMLInputElement;
    fireEvent.change(appInput, { target: { value: "Alterado Temporário" } });
    expect(screen.getByText("Alterações não salvas")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Descartar alterações/i }));
    expect(appInput.value).toBe("Acme RMM");
    expect(screen.getByText("Sem alterações pendentes")).toBeTruthy();
  });

  it("valida hex inválido, exibe alerta WCAG para contraste baixo e aplica presets", () => {
    renderPage();

    const primaryHexInput = screen.getByLabelText("Cor primária (hex)") as HTMLInputElement;
    fireEvent.change(primaryHexInput, { target: { value: "#zzzzzz" } });
    expect(screen.getByText(/Hex inválido/i)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Salvar/i }) as HTMLButtonElement).disabled).toBe(true);

    // Cor amarela clara tem baixo contraste contra texto branco (< 4.5:1)
    fireEvent.change(primaryHexInput, { target: { value: "#facc15" } });
    expect(screen.getByText(/Alerta de contraste WCAG AA/i)).toBeTruthy();

    // Aplicar preset válido restaura contraste e hex válidos
    fireEvent.click(screen.getByRole("button", { name: /Oceano Corporativo/i }));
    expect(primaryHexInput.value).toBe("#2563eb");
  });

  it("envia e remove ativos visuais por slot e bloqueia SVG no cliente", async () => {
    uploadAssetMock.mockResolvedValueOnce({
      slot: "logo-light",
      url: "/api/v1/public/branding/assets/logo-light?v=new123",
      contentType: "image/png",
      sizeBytes: 120,
      sha256: "new123",
      settings: {
        logoLightUrl: "/api/v1/public/branding/assets/logo-light?v=new123",
      },
    });
    deleteAssetMock.mockResolvedValueOnce({
      slot: "favicon",
      settings: { faviconUrl: null },
    });

    renderPage();

    // SVG deve ser bloqueado por segurança
    const lightInput = screen.getByLabelText("Enviar Logo Tema Claro") as HTMLInputElement;
    const svgFile = new File(["<svg></svg>"], "xss.svg", { type: "image/svg+xml" });
    fireEvent.change(lightInput, { target: { files: [svgFile] } });
    expect(uploadAssetMock).not.toHaveBeenCalled();
    expect(toastErrorMock).toHaveBeenCalledWith(expect.stringMatching(/SVG não é permitido/i));

    // PNG válido envia para o slot correto
    const pngFile = new File([new Uint8Array([137, 80, 78, 71])], "logo.png", { type: "image/png" });
    fireEvent.change(lightInput, { target: { files: [pngFile] } });
    await waitFor(() => {
      expect(uploadAssetMock).toHaveBeenCalledWith("logo-light", pngFile);
    });

    // Remover favicon chama deleteBrandingAsset("favicon")
    const removeButtons = screen.getAllByRole("button", { name: /Remover/i });
    fireEvent.click(removeButtons[2]);
    await waitFor(() => {
      expect(deleteAssetMock).toHaveBeenCalledWith("favicon");
    });
  });

  it("alterna o preview ao vivo entre claro e escuro e reflete cards de login", () => {
    renderPage();

    expect(screen.getByText("Monitoramento em tempo real")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Claro/i }));
    expect(screen.getByText(/\(claro\)/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Escuro/i }));
    expect(screen.getByText(/\(escuro\)/i)).toBeTruthy();
  });

  it("bloqueia URLs inseguras, website inválido e e-mail inválido sem propagar para ThemeContext", () => {
    renderPage();

    const lightUrlInput = screen.getByLabelText("URL externa (Logo Tema Claro)") as HTMLInputElement;
    fireEvent.change(lightUrlInput, { target: { value: "javascript:alert(1)" } });

    const faviconUrlInput = screen.getByLabelText("URL externa (Favicon)") as HTMLInputElement;
    fireEvent.change(faviconUrlInput, { target: { value: "data:image/svg+xml,<svg/>" } });

    const websiteInput = screen.getByLabelText("Site da empresa") as HTMLInputElement;
    fireEvent.change(websiteInput, { target: { value: "ftp://acme.example.com" } });

    const emailInput = screen.getByLabelText("E-mail de suporte") as HTMLInputElement;
    fireEvent.change(emailInput, { target: { value: "email-invalido" } });

    expect(screen.getAllByText(/URL inválida/i).length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText(/endereço de e-mail válido/i)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Salvar/i }) as HTMLButtonElement).disabled).toBe(true);

    const persisted = JSON.parse(localStorage.getItem("discovery-rmm-branding") || "{}");
    expect(persisted.logoLightUrl).toBeNull();
    expect(persisted.faviconUrl).toBeNull();
    expect(persisted.companyWebsite).toBeNull();
    expect(persisted.supportEmail).toBeNull();
  });

  it("preserva URL recém-enviada ao clicar em Descartar alterações imediatamente após upload", async () => {
    const newLogoUrl = "/api/v1/public/branding/assets/logo-light?v=fresh999";
    uploadAssetMock.mockResolvedValueOnce({
      slot: "logo-light",
      url: newLogoUrl,
      contentType: "image/png",
      sizeBytes: 120,
      sha256: "fresh999",
      settings: {
        applicationName: "Acme RMM",
        logoLightUrl: newLogoUrl,
        logoDarkUrl: "/api/v1/public/branding/assets/logo-dark?v=2",
        faviconUrl: "/api/v1/public/branding/assets/favicon?v=3",
        primaryColor: "#2563eb",
        secondaryColor: "#0891b2",
        sidebarColor: "#091526",
        headerColor: "#0f213a",
        companyName: "Acme Corp",
        companyWebsite: "https://acme.example.com",
        supportEmail: "suporte@acme.example.com",
        loginSubtitle: "Bem-vindo ao portal Acme",
        loginFooterText: "Suporte 24x7",
        showLoginFeatureCards: true,
      },
    });

    renderPage();

    const lightInput = screen.getByLabelText("Enviar Logo Tema Claro") as HTMLInputElement;
    const pngFile = new File([new Uint8Array([137, 80, 78, 71])], "logo.png", { type: "image/png" });
    fireEvent.change(lightInput, { target: { files: [pngFile] } });

    await waitFor(() => {
      expect(
        (screen.getByLabelText("URL externa (Logo Tema Claro)") as HTMLInputElement).value,
      ).toBe(newLogoUrl);
    });

    // Edita outro campo e descarta imediatamente sem aguardar refetch assíncrono
    const appInput = screen.getByLabelText("Nome da aplicação") as HTMLInputElement;
    fireEvent.change(appInput, { target: { value: "Rascunho Temporário" } });
    fireEvent.click(screen.getByRole("button", { name: /Descartar alterações/i }));

    expect(appInput.value).toBe("Acme RMM");
    expect(
      (screen.getByLabelText("URL externa (Logo Tema Claro)") as HTMLInputElement).value,
    ).toBe(newLogoUrl);
  });
});
