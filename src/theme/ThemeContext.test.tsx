import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  BRANDING_STORAGE_KEY,
  THEME_MODE_STORAGE_KEY,
  ThemeProvider,
  readStoredBranding,
  resolveBrandingLogo,
  useTheme,
} from "./ThemeContext";

type MatchMediaListener = (e: MediaQueryListEvent) => void;

function createMockMatchMedia(initialMatches: boolean) {
  let matches = initialMatches;
  const listeners = new Set<MatchMediaListener>();

  const mql = {
    get matches() {
      return matches;
    },
    media: "(prefers-color-scheme: dark)",
    onchange: null,
    addEventListener: vi.fn((event: string, cb: MatchMediaListener) => {
      if (event === "change") listeners.add(cb);
    }),
    removeEventListener: vi.fn((event: string, cb: MatchMediaListener) => {
      if (event === "change") listeners.delete(cb);
    }),
    addListener: vi.fn((cb: MatchMediaListener) => {
      listeners.add(cb);
    }),
    removeListener: vi.fn((cb: MatchMediaListener) => {
      listeners.delete(cb);
    }),
    dispatchEvent: vi.fn(),
  };

  const matchMedia = vi.fn(() => mql as unknown as MediaQueryList);

  const emitChange = (nextMatches: boolean) => {
    matches = nextMatches;
    const event = {
      matches: nextMatches,
      media: "(prefers-color-scheme: dark)",
    } as MediaQueryListEvent;
    for (const listener of listeners) {
      listener(event);
    }
  };

  return { matchMedia, emitChange };
}

function ThemeConsumer() {
  const { mode, toggleMode, setMode } = useTheme();
  return (
    <div>
      <span data-testid="mode">{mode}</span>
      <button type="button" onClick={toggleMode}>
        toggle
      </button>
      <button type="button" onClick={() => setMode("light")}>
        set-light
      </button>
      <button type="button" onClick={() => setMode("dark")}>
        set-dark
      </button>
    </div>
  );
}

describe("ThemeContext", () => {
  const originalMatchMedia = window.matchMedia;
  const originalLocalStorage = window.localStorage;
  const originalFetch = globalThis.fetch;
  const originalTitle = document.title;

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove("dark");
    document.documentElement.style.cssText = "";
    document.head.querySelectorAll('link[rel="icon"], meta[name="theme-color"]').forEach((el) => el.remove());
  });

  afterEach(() => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: originalMatchMedia,
    });
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      writable: true,
      value: originalLocalStorage,
    });
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: originalFetch,
    });
    document.title = originalTitle;
    localStorage.clear();
    document.documentElement.classList.remove("dark");
    document.documentElement.style.cssText = "";
    document.head.querySelectorAll('link[rel="icon"], meta[name="theme-color"]').forEach((el) => el.remove());
  });

  it("(a) respects OS light preference without writing localStorage on mount", () => {
    const { matchMedia } = createMockMatchMedia(false);
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: matchMedia,
    });

    render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("mode").textContent).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(localStorage.getItem(THEME_MODE_STORAGE_KEY)).toBeNull();
  });

  it("(b) respects OS dark preference without writing localStorage on mount", () => {
    const { matchMedia } = createMockMatchMedia(true);
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: matchMedia,
    });

    render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("mode").textContent).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem(THEME_MODE_STORAGE_KEY)).toBeNull();
  });

  it("(c) tracks OS matchMedia change events dynamically when no preference is stored", () => {
    const { matchMedia, emitChange } = createMockMatchMedia(false);
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: matchMedia,
    });

    render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("mode").textContent).toBe("light");

    act(() => {
      emitChange(true);
    });
    expect(screen.getByTestId("mode").textContent).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem(THEME_MODE_STORAGE_KEY)).toBeNull();

    act(() => {
      emitChange(false);
    });
    expect(screen.getByTestId("mode").textContent).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(localStorage.getItem(THEME_MODE_STORAGE_KEY)).toBeNull();
  });

  it("(d) persists explicit setMode/toggleMode and stops OS changes from overriding", () => {
    const { matchMedia, emitChange } = createMockMatchMedia(true);
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: matchMedia,
    });

    const { unmount } = render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("mode").textContent).toBe("dark");

    fireEvent.click(screen.getByText("set-light"));
    expect(screen.getByTestId("mode").textContent).toBe("light");
    expect(localStorage.getItem(THEME_MODE_STORAGE_KEY)).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    // OS switches to dark, but explicit stored preference must win
    act(() => {
      emitChange(true);
    });
    expect(screen.getByTestId("mode").textContent).toBe("light");

    fireEvent.click(screen.getByText("toggle"));
    expect(screen.getByTestId("mode").textContent).toBe("dark");
    expect(localStorage.getItem(THEME_MODE_STORAGE_KEY)).toBe("dark");

    // Remount preserves stored dark even if OS flips to light
    unmount();
    const { matchMedia: lightMatchMedia } = createMockMatchMedia(false);
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: lightMatchMedia,
    });

    render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("mode").textContent).toBe("dark");
  });

  it("(e) ignores invalid localStorage values and keeps tracking OS changes", () => {
    localStorage.setItem(THEME_MODE_STORAGE_KEY, "system");
    const { matchMedia, emitChange } = createMockMatchMedia(false);
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: matchMedia,
    });

    render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("mode").textContent).toBe("light");

    act(() => {
      emitChange(true);
    });
    expect(screen.getByTestId("mode").textContent).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("(f) falls back cleanly to dark when matchMedia is missing or localStorage throws", () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: undefined,
    });
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      writable: true,
      value: {
        getItem: () => {
          throw new Error("SecurityError");
        },
        setItem: () => {
          throw new Error("SecurityError");
        },
        removeItem: () => {},
        clear: () => {},
        key: () => null,
        length: 0,
      },
    });

    render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("mode").textContent).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    // Calling toggleMode / setMode must not throw when localStorage.setItem throws
    expect(() => {
      fireEvent.click(screen.getByText("toggle"));
    }).not.toThrow();
    expect(screen.getByTestId("mode").textContent).toBe("light");
  });

  it("(g) supports legacy MediaQueryList with only addListener/removeListener", () => {
    let matches = false;
    const listeners = new Set<MatchMediaListener>();
    const addListener = vi.fn((cb: MatchMediaListener) => {
      listeners.add(cb);
    });
    const removeListener = vi.fn((cb: MatchMediaListener) => {
      listeners.delete(cb);
    });

    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: vi.fn(
        () =>
          ({
            get matches() {
              return matches;
            },
            media: "(prefers-color-scheme: dark)",
            addListener,
            removeListener,
          }) as unknown as MediaQueryList,
      ),
    });

    const { unmount } = render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("mode").textContent).toBe("light");
    expect(addListener).toHaveBeenCalledTimes(1);

    act(() => {
      matches = true;
      for (const listener of listeners) {
        listener({
          matches: true,
          media: "(prefers-color-scheme: dark)",
        } as MediaQueryListEvent);
      }
    });

    expect(screen.getByTestId("mode").textContent).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    unmount();
    expect(removeListener).toHaveBeenCalledTimes(1);
  });

  it("(h) handles minimal MediaQueryList stubs lacking both addEventListener and addListener", () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: vi.fn(
        () =>
          ({
            matches: true,
            media: "(prefers-color-scheme: dark)",
          }) as unknown as MediaQueryList,
      ),
    });

    let unmount!: () => void;
    expect(() => {
      ({ unmount } = render(
        <ThemeProvider>
          <ThemeConsumer />
        </ThemeProvider>,
      ));
    }).not.toThrow();

    expect(screen.getByTestId("mode").textContent).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(() => unmount()).not.toThrow();
  });

  it("(i) migrates legacy appName/accentColor keys from localStorage", () => {
    localStorage.setItem(
      BRANDING_STORAGE_KEY,
      JSON.stringify({
        appName: "Legacy RMM",
        accentColor: "#14b8a6",
        primaryColor: "#abc",
        logoUrl: "https://cdn.example.com/logo.png",
      }),
    );

    const migrated = readStoredBranding();
    expect(migrated.applicationName).toBe("Legacy RMM");
    expect(migrated.secondaryColor).toBe("#14b8a6");
    expect(migrated.primaryColor).toBe("#aabbcc");
    expect(migrated.logoUrl).toBe("https://cdn.example.com/logo.png");
  });

  it("(j) fetches public branding on boot and updates document title, favicon, theme-color and CSS vars", async () => {
    const icon = document.createElement("link");
    icon.setAttribute("rel", "icon");
    icon.setAttribute("href", "/icon.ico");
    document.head.appendChild(icon);

    const meta = document.createElement("meta");
    meta.setAttribute("name", "theme-color");
    meta.setAttribute("content", "#0b1220");
    document.head.appendChild(meta);

    const { matchMedia } = createMockMatchMedia(true);
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: matchMedia,
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        applicationName: "Acme RMM",
        primaryColor: "#2563eb",
        secondaryColor: "#0891b2",
        sidebarColor: "#091526",
        headerColor: "#0f213a",
        faviconUrl: "/api/v1/public/branding/assets/favicon?v=1234",
        logoLightUrl: "/api/v1/public/branding/assets/logo-light?v=1",
        logoDarkUrl: "/api/v1/public/branding/assets/logo-dark?v=2",
        showLoginFeatureCards: false,
      }),
    });
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: fetchMock,
    });

    function BrandingProbe() {
      const { branding, mode, setMode } = useTheme();
      return (
        <div>
          <span data-testid="app-name">{branding.applicationName}</span>
          <span data-testid="logo">{resolveBrandingLogo(branding, mode) ?? ""}</span>
          <span data-testid="cards">{String(branding.showLoginFeatureCards)}</span>
          <button type="button" onClick={() => setMode("light")}>
            go-light
          </button>
        </div>
      );
    }

    render(
      <ThemeProvider>
        <BrandingProbe />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("app-name").textContent).toBe("Acme RMM");
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/public/branding",
      expect.objectContaining({ headers: expect.objectContaining({ Accept: "application/json" }) }),
    );
    expect(document.title).toBe("Acme RMM");
    expect(icon.getAttribute("href")).toBe("/api/v1/public/branding/assets/favicon?v=1234");
    expect(meta.getAttribute("content")).toBe("#0f213a");
    expect(document.documentElement.style.getPropertyValue("--color-primary")).toBe("#2563eb");
    expect(document.documentElement.style.getPropertyValue("--color-accent")).toBe("#0891b2");
    expect(document.documentElement.style.getPropertyValue("--color-sidebar")).toBe("#091526");
    expect(document.documentElement.style.getPropertyValue("--color-header")).toBe("#0f213a");
    expect(screen.getByTestId("logo").textContent).toBe("/api/v1/public/branding/assets/logo-dark?v=2");
    expect(screen.getByTestId("cards").textContent).toBe("false");

    // Switching to light mode removes dark sidebar/header overrides, selects light logo & light theme-color
    fireEvent.click(screen.getByText("go-light"));
    expect(screen.getByTestId("logo").textContent).toBe("/api/v1/public/branding/assets/logo-light?v=1");
    expect(document.documentElement.style.getPropertyValue("--color-sidebar")).toBe("");
    expect(document.documentElement.style.getPropertyValue("--color-header")).toBe("");
    expect(meta.getAttribute("content")).toBe("#f8fafc");
  });

  it("(k) ignores invalid hex colors and safely survives missing or failing fetch", async () => {
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: vi.fn().mockRejectedValue(new Error("Network error")),
    });

    function InvalidColorProbe() {
      const { branding, updateBranding } = useTheme();
      return (
        <div>
          <span data-testid="primary">{branding.primaryColor}</span>
          <button
            type="button"
            onClick={() => updateBranding({ primaryColor: "red;background:url(x)" })}
          >
            inject-invalid
          </button>
        </div>
      );
    }

    render(
      <ThemeProvider>
        <InvalidColorProbe />
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByText("inject-invalid"));
    expect(screen.getByTestId("primary").textContent).toBe("#6366f1");
    expect(document.documentElement.style.getPropertyValue("--color-primary")).not.toContain("url(");
  });

  it("(l) sanitizes unsafe javascript:/data: URLs from storage, boot fetch, and updateBranding", async () => {
    const icon = document.createElement("link");
    icon.setAttribute("rel", "icon");
    icon.setAttribute("href", "/icon.ico");
    document.head.appendChild(icon);

    localStorage.setItem(
      BRANDING_STORAGE_KEY,
      JSON.stringify({
        applicationName: "Safe RMM",
        logoUrl: "javascript:alert(1)",
        logoLightUrl: "data:image/svg+xml,<svg onload=alert(1)>",
        logoDarkUrl: "//evil.example/dark.png",
        faviconUrl: "vbscript:msgbox(1)",
        companyWebsite: "javascript:void(0)",
      }),
    );

    const stored = readStoredBranding();
    expect(stored.logoUrl).toBeNull();
    expect(stored.logoLightUrl).toBeNull();
    expect(stored.logoDarkUrl).toBeNull();
    expect(stored.faviconUrl).toBeNull();
    expect(stored.companyWebsite).toBeNull();

    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          applicationName: "Safe RMM",
          logoLightUrl: "data:image/svg+xml;base64,PHN2Zz4=",
          logoDarkUrl: "/api/v1/public/branding/assets/logo-dark?v=abc123",
          faviconUrl: "javascript:alert(2)",
          companyWebsite: "https://safe.example.com",
        }),
      }),
    });

    function SanitizeProbe() {
      const { branding, updateBranding } = useTheme();
      return (
        <div>
          <span data-testid="logo-light">{branding.logoLightUrl ?? "none"}</span>
          <span data-testid="logo-dark">{branding.logoDarkUrl ?? "none"}</span>
          <span data-testid="favicon">{branding.faviconUrl ?? "none"}</span>
          <span data-testid="website">{branding.companyWebsite ?? "none"}</span>
          <button
            type="button"
            onClick={() =>
              updateBranding({
                logoLightUrl: "javascript:alert(3)",
                faviconUrl: "data:text/html,<script>",
              })
            }
          >
            inject-urls
          </button>
        </div>
      );
    }

    render(
      <ThemeProvider>
        <SanitizeProbe />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("logo-dark").textContent).toBe(
        "/api/v1/public/branding/assets/logo-dark?v=abc123",
      );
    });

    expect(screen.getByTestId("logo-light").textContent).toBe("none");
    expect(screen.getByTestId("favicon").textContent).toBe("none");
    expect(screen.getByTestId("website").textContent).toBe("https://safe.example.com");
    expect(icon.getAttribute("href")).toBe("/icon.ico");

    fireEvent.click(screen.getByText("inject-urls"));
    expect(screen.getByTestId("logo-light").textContent).toBe("none");
    expect(screen.getByTestId("favicon").textContent).toBe("none");
    expect(icon.getAttribute("href")).toBe("/icon.ico");

    const persisted = JSON.parse(localStorage.getItem(BRANDING_STORAGE_KEY) || "{}");
    expect(persisted.logoLightUrl).toBeNull();
    expect(persisted.faviconUrl).toBeNull();
  });

  it("(m) updates manifest link dynamically and syncs across tabs via storage event", () => {
    render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    expect(manifestLink).not.toBeNull();
    expect(manifestLink?.getAttribute("href")).toBe("/api/v1/public/branding/manifest.webmanifest");

    fireEvent(
      window,
      new StorageEvent("storage", {
        key: BRANDING_STORAGE_KEY,
        newValue: JSON.stringify({
          applicationName: "CrossTab Brand",
          primaryColor: "#10b981",
        }),
      }),
    );

    expect(document.title).toBe("CrossTab Brand");
  });
});
