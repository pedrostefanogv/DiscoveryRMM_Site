import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import {
  BRANDING_STORAGE_KEY,
  ThemeProvider,
  defaultBranding,
  readStoredBranding,
  resolveBrandingLogo,
  useTheme,
} from "./ThemeContext";
import { AuthLayout } from "@/components/auth/AuthLayout";
import { PublicPortalLayout } from "@/pages/public/PublicPortalLayout";

vi.mock("@/components/ui/ParticlesBackground", () => ({
  ParticlesBackground: () => <div data-testid="particles-stub" />,
}));

describe("BrandingChallengerRegression (Web Panel)", () => {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = window.localStorage;
  const originalMatchMedia = window.matchMedia;
  const originalTitle = document.title;

  beforeEach(() => {
    // O jsdom 31 passou a implementar matchMedia (prefers-color-scheme: light por padrão).
    // Fixa a preferência inicial em escuro para manter o cenário de regressão determinístico.
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) =>
        ({
          matches: query === "(prefers-color-scheme: dark)",
          media: query,
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        }) as MediaQueryList,
    });
    localStorage.clear();
    document.documentElement.classList.remove("dark");
    document.documentElement.style.cssText = "";
    document.head
      .querySelectorAll('link[rel="icon"], meta[name="theme-color"]')
      .forEach((el) => el.remove());
  });

  afterEach(() => {
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: originalFetch,
    });
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      writable: true,
      value: originalLocalStorage,
    });
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: originalMatchMedia,
    });
    document.title = originalTitle;
    localStorage.clear();
    document.documentElement.classList.remove("dark");
    document.documentElement.style.cssText = "";
    document.head
      .querySelectorAll('link[rel="icon"], meta[name="theme-color"]')
      .forEach((el) => el.remove());
  });

  it("resists corrupt or non-object localStorage JSON and falls back to defaultBranding", () => {
    for (const badValue of ["{not-valid-json", "null", "[]", "42", '"hello"', "true"]) {
      localStorage.setItem(BRANDING_STORAGE_KEY, badValue);
      expect(readStoredBranding()).toEqual(defaultBranding);
    }
  });

  it("migrates legacy { appName, accentColor } including #RGB hex normalization", () => {
    localStorage.setItem(
      BRANDING_STORAGE_KEY,
      JSON.stringify({
        appName: "  Legacy Ops  ",
        accentColor: "#f0A",
        primaryColor: "#12C",
        sidebarColor: "#012",
        headerColor: "#abc",
      }),
    );

    const migrated = readStoredBranding();
    expect(migrated.applicationName).toBe("Legacy Ops");
    expect(migrated.secondaryColor).toBe("#ff00aa");
    expect(migrated.primaryColor).toBe("#1122cc");
    expect(migrated.sidebarColor).toBe("#001122");
    expect(migrated.headerColor).toBe("#aabbcc");
  });

  it("swaps logoDarkUrl <-> logoLightUrl and clears/restores dark-only --color-sidebar / --color-header across dark <-> light switches", async () => {
    const meta = document.createElement("meta");
    meta.setAttribute("name", "theme-color");
    meta.setAttribute("content", "#0b1220");
    document.head.appendChild(meta);

    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          applicationName: "Challenger RMM",
          primaryColor: "#abc",
          secondaryColor: "#F0A",
          sidebarColor: "#123",
          headerColor: "#456",
          logoLightUrl: "https://cdn.example.com/light.png",
          logoDarkUrl: "https://cdn.example.com/dark.png",
        }),
      }),
    });

    function Probe() {
      const { branding, mode, setMode } = useTheme();
      return (
        <div>
          <span data-testid="mode">{mode}</span>
          <span data-testid="primary">{branding.primaryColor}</span>
          <span data-testid="secondary">{branding.secondaryColor}</span>
          <span data-testid="logo">{resolveBrandingLogo(branding, mode) ?? ""}</span>
          <button type="button" onClick={() => setMode("light")}>
            to-light
          </button>
          <button type="button" onClick={() => setMode("dark")}>
            to-dark
          </button>
        </div>
      );
    }

    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("logo").textContent).toBe("https://cdn.example.com/dark.png");
    });

    expect(screen.getByTestId("primary").textContent).toBe("#aabbcc");
    expect(screen.getByTestId("secondary").textContent).toBe("#ff00aa");
    expect(document.documentElement.style.getPropertyValue("--color-sidebar")).toBe("#112233");
    expect(document.documentElement.style.getPropertyValue("--color-header")).toBe("#445566");
    expect(meta.getAttribute("content")).toBe("#445566");

    // Switch dark -> light: swaps to logoLightUrl and clears dark-only sidebar/header vars
    fireEvent.click(screen.getByText("to-light"));
    expect(screen.getByTestId("logo").textContent).toBe("https://cdn.example.com/light.png");
    expect(document.documentElement.style.getPropertyValue("--color-sidebar")).toBe("");
    expect(document.documentElement.style.getPropertyValue("--color-header")).toBe("");
    expect(meta.getAttribute("content")).toBe("#f8fafc");

    // Switch light -> dark: restores logoDarkUrl and dark-only sidebar/header vars
    fireEvent.click(screen.getByText("to-dark"));
    expect(screen.getByTestId("logo").textContent).toBe("https://cdn.example.com/dark.png");
    expect(document.documentElement.style.getPropertyValue("--color-sidebar")).toBe("#112233");
    expect(document.documentElement.style.getPropertyValue("--color-header")).toBe("#445566");
    expect(meta.getAttribute("content")).toBe("#445566");
  });

  it("AuthLayout honors showLoginFeatureCards: false, loginSubtitle, loginFooterText, and onError logo fallback", async () => {
    localStorage.setItem(
      BRANDING_STORAGE_KEY,
      JSON.stringify({
        applicationName: "Acme Auth",
        companyName: "Acme Corp",
        logoDarkUrl: "https://broken.example.com/dark.png",
        logoLightUrl: "https://cdn.example.com/light.png",
        primaryColor: "#2563eb",
        secondaryColor: "#0891b2",
        loginSubtitle: "Acesso corporativo dedicado",
        loginFooterText: "Suporte 24/7 — Acme",
        showLoginFeatureCards: false,
      }),
    );

    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: vi.fn().mockRejectedValue(new Error("offline")),
    });

    render(
      <ThemeProvider>
        <MemoryRouter initialEntries={["/login"]}>
          <Routes>
            <Route element={<AuthLayout />}>
              <Route path="/login" element={<div data-testid="login-outlet">form</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ThemeProvider>,
    );

    expect(screen.getByText("Acme Auth")).toBeTruthy();
    expect(screen.getByText("Acme Corp")).toBeTruthy();
    expect(screen.getByText("Acesso corporativo dedicado")).toBeTruthy();
    expect(screen.getByText("Suporte 24/7 — Acme")).toBeTruthy();
    expect(screen.queryByText(/Monitoramento de agentes/i)).toBeNull();
    expect(screen.queryByText(/Tickets, alertas e SLA/i)).toBeNull();

    const logoImg = screen.getByRole("img", { name: "Acme Auth" }) as HTMLImageElement;
    expect(logoImg.getAttribute("src")).toBe("https://broken.example.com/dark.png");

    // Simulate broken image -> falls back to /icon.ico
    fireEvent.error(logoImg);
    expect(logoImg.getAttribute("src")).toBe("/icon.ico");

    // Switching theme to light updates selectedLogo and resets logoError
    fireEvent.click(screen.getByRole("button", { name: /Mudar para tema claro/i }));
    expect(logoImg.getAttribute("src")).toBe("https://cdn.example.com/light.png");
  });

  it("PublicPortalLayout falls back to useTheme().branding when optional props are omitted", () => {
    localStorage.setItem(
      BRANDING_STORAGE_KEY,
      JSON.stringify({
        applicationName: "Portal Global",
        logoLightUrl: "https://cdn.example.com/portal-light.png",
        logoDarkUrl: "https://cdn.example.com/portal-dark.png",
        primaryColor: "#059669",
      }),
    );

    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: vi.fn().mockRejectedValue(new Error("offline")),
    });

    render(
      <ThemeProvider>
        <PublicPortalLayout subtitle="Link Compartilhado">
          <div>Conteúdo</div>
        </PublicPortalLayout>
      </ThemeProvider>,
    );

    expect(screen.getByText("Portal Global")).toBeTruthy();
    expect(screen.getByText(/Portal seguro de transferência de arquivos • Portal Global/)).toBeTruthy();
    expect(document.documentElement.style.getPropertyValue("--color-primary")).toBe("#059669");

    const img = screen.getByRole("img", { name: "Portal Global" }) as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("https://cdn.example.com/portal-dark.png");

    // Toggle to light -> switches to branding.logoLightUrl
    fireEvent.click(screen.getByRole("button", { name: "Alternar tema" }));
    expect((screen.getByRole("img", { name: "Portal Global" }) as HTMLImageElement).getAttribute("src")).toBe(
      "https://cdn.example.com/portal-light.png",
    );

    // onError hides broken image and renders fallback icon container
    fireEvent.error(screen.getByRole("img", { name: "Portal Global" }));
    expect(screen.queryByRole("img", { name: "Portal Global" })).toBeNull();
  });
});
