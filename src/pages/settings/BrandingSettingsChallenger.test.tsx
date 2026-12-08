import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import BrandingSettings from "./BrandingSettings";
import { ThemeProvider } from "@/theme/ThemeContext";

const { mutateAsyncMock, toastSuccessMock, toastErrorMock, serverState } = vi.hoisted(() => ({
  mutateAsyncMock: vi.fn(),
  toastSuccessMock: vi.fn(),
  toastErrorMock: vi.fn(),
  serverState: {
    brandingSettingsJson: JSON.stringify({
      applicationName: "Custom Corp",
      logoUrl: "https://cdn.custom.test/legacy.png",
      logoLightUrl: "/api/v1/public/branding/assets/logo-light?v=10",
      logoDarkUrl: "/api/v1/public/branding/assets/logo-dark?v=20",
      faviconUrl: "/api/v1/public/branding/assets/favicon?v=30",
      primaryColor: "#2563eb",
      secondaryColor: "#0891b2",
      sidebarColor: "#091526",
      headerColor: "#0f213a",
      companyName: "Custom Corp Ltda",
      companyWebsite: "https://custom.test",
      supportEmail: "suporte@custom.test",
      loginSubtitle: "Bem-vindo",
      loginFooterText: "Rodapé",
      showLoginFeatureCards: false,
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
      applicationName: "Custom Corp",
      primaryColor: "#2563eb",
      secondaryColor: "#0891b2",
    }),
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

describe("BrandingSettings Challenger Regression", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("Restaurar padrão resets all 15 fields, marks form dirty, allows discard or save, and updates disabled states", async () => {
    mutateAsyncMock.mockResolvedValueOnce({});
    renderPage();

    const saveBtn = () => screen.getByRole("button", { name: /Salvar/i }) as HTMLButtonElement;
    const discardBtn = () =>
      screen.getByRole("button", { name: /Descartar alterações/i }) as HTMLButtonElement;
    const resetBtn = () =>
      screen.getByRole("button", { name: /Restaurar padrão/i }) as HTMLButtonElement;

    expect(screen.getByText("Sem alterações pendentes")).toBeTruthy();
    expect(saveBtn().disabled).toBe(true);
    expect(discardBtn().disabled).toBe(true);
    expect(resetBtn().disabled).toBe(false);

    // Click "Restaurar padrão"
    fireEvent.click(resetBtn());

    expect(screen.getByText("Alterações não salvas")).toBeTruthy();
    expect(saveBtn().disabled).toBe(false);
    expect(discardBtn().disabled).toBe(false);
    expect(resetBtn().disabled).toBe(true);

    expect((screen.getByLabelText("Nome da aplicação") as HTMLInputElement).value).toBe("Discovery");
    expect((screen.getByLabelText("Cor primária (hex)") as HTMLInputElement).value).toBe("#6366f1");
    expect((screen.getByLabelText("Cor de destaque (hex)") as HTMLInputElement).value).toBe("#ec4899");
    expect((screen.getByLabelText("Cor da Sidebar (modo escuro) (hex)") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Cor do Header (modo escuro) (hex)") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Empresa") as HTMLInputElement).value).toBe("");
    expect(
      screen
        .getByRole("switch", { name: "Exibir cards informativos na tela de login" })
        .getAttribute("aria-checked"),
    ).toBe("true");

    // Discard reverts back to persisted custom branding and clears dirty state
    fireEvent.click(discardBtn());
    expect(screen.getByText("Sem alterações pendentes")).toBeTruthy();
    expect((screen.getByLabelText("Nome da aplicação") as HTMLInputElement).value).toBe("Custom Corp");
    expect(resetBtn().disabled).toBe(false);
    expect(saveBtn().disabled).toBe(true);

    // Reset again and save defaults
    fireEvent.click(resetBtn());
    fireEvent.click(saveBtn());

    await waitFor(() => {
      expect(mutateAsyncMock).toHaveBeenCalledTimes(1);
    });

    const saved = JSON.parse(
      (mutateAsyncMock.mock.calls[0][0] as { brandingSettingsJson: string }).brandingSettingsJson,
    );
    expect(saved).toEqual({
      applicationName: "Discovery",
      logoUrl: null,
      logoLightUrl: null,
      logoDarkUrl: null,
      faviconUrl: null,
      primaryColor: "#6366f1",
      secondaryColor: "#ec4899",
      sidebarColor: null,
      headerColor: null,
      companyName: null,
      companyWebsite: null,
      supportEmail: null,
      loginSubtitle: null,
      loginFooterText: null,
      showLoginFeatureCards: true,
    });
    expect(screen.getByText("Sem alterações pendentes")).toBeTruthy();
    expect(saveBtn().disabled).toBe(true);
    expect(discardBtn().disabled).toBe(true);
    expect(resetBtn().disabled).toBe(true);
  });
});
