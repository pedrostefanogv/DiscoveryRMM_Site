import { StrictMode } from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PortalAuthProvider } from "@/portal/auth/PortalAuthContext";
import { PORTAL_STORAGE_KEY } from "@/portal/auth/portalStorage";
import { getPortalAccessToken, resetPortalApiClient } from "@/portal/api/portalClient";
import PortalAuthCallbackPage from "./PortalAuthCallbackPage";

const originalFetch = globalThis.fetch;

function createQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

function makePortalAuthPayload(accessToken = "portal-access-fresh", refreshToken = "portal-refresh-fresh") {
  return {
    accessToken,
    refreshToken,
    expiresInSeconds: 900,
    clientUser: {
      id: "cu-1",
      clientId: "client-1",
      email: "ana@acme.com",
      fullName: "Ana Paula",
      portalRole: "member",
      authMethod: "oidc",
    },
  };
}

describe("PortalAuthCallbackPage — regressões de StrictMode e corrida de bootstrap", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    resetPortalApiClient();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
    window.history.replaceState(null, "", "/");
    resetPortalApiClient();
  });

  it("sob React StrictMode conclui a troca do código uma única vez e navega para /portal/tickets", async () => {
    window.history.replaceState(null, "", "/portal/auth/callback#code=strictmode-code-123");

    let exchangeCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/portal-auth/exchange")) {
          exchangeCalls += 1;
          return new Response(JSON.stringify(makePortalAuthPayload()), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(null, { status: 404 });
      }),
    );

    render(
      <StrictMode>
        <QueryClientProvider client={createQueryClient()}>
          <PortalAuthProvider>
            <MemoryRouter initialEntries={["/portal/auth/callback"]}>
              <Routes>
                <Route path="/portal/auth/callback" element={<PortalAuthCallbackPage />} />
                <Route
                  path="/portal/tickets"
                  element={<div data-testid="portal-tickets-dest">Meus Chamados</div>}
                />
              </Routes>
            </MemoryRouter>
          </PortalAuthProvider>
        </QueryClientProvider>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("portal-tickets-dest")).toBeTruthy();
    });

    expect(exchangeCalls).toBe(1);
    expect(window.location.hash).toBe("");
    expect(getPortalAccessToken()).toBe("portal-access-fresh");
  });

  it("refresh 401 obsoleto do bootstrap não apaga a sessão recém-trocada em /portal/auth/callback", async () => {
    window.sessionStorage.setItem(
      PORTAL_STORAGE_KEY,
      JSON.stringify({
        stage: "authenticated",
        accessToken: null,
        refreshToken: "stale-refresh-token",
        expiresAt: null,
        clientUser: null,
      }),
    );
    window.history.replaceState(null, "", "/portal/auth/callback#code=fresh-sso-code");

    let resolveStaleRefresh!: (res: Response) => void;
    const staleRefreshPromise = new Promise<Response>((resolve) => {
      resolveStaleRefresh = resolve;
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/portal-auth/refresh")) {
          return staleRefreshPromise;
        }
        if (url.endsWith("/api/v1/portal-auth/exchange")) {
          return new Response(JSON.stringify(makePortalAuthPayload()), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(null, { status: 404 });
      }),
    );

    render(
      <QueryClientProvider client={createQueryClient()}>
        <PortalAuthProvider>
          <MemoryRouter initialEntries={["/portal/auth/callback"]}>
            <Routes>
              <Route path="/portal/auth/callback" element={<PortalAuthCallbackPage />} />
              <Route
                path="/portal/tickets"
                element={<div data-testid="portal-tickets-dest">Meus Chamados</div>}
              />
            </Routes>
          </MemoryRouter>
        </PortalAuthProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("portal-tickets-dest")).toBeTruthy();
      expect(getPortalAccessToken()).toBe("portal-access-fresh");
    });

    // Agora o /refresh atrasado da sessão obsoleta retorna 401
    await act(async () => {
      resolveStaleRefresh(
        new Response(JSON.stringify({ message: "refresh_revoked" }), { status: 401 }),
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(getPortalAccessToken()).toBe("portal-access-fresh");
    const stored = JSON.parse(window.sessionStorage.getItem(PORTAL_STORAGE_KEY) || "{}");
    expect(stored.refreshToken).toBe("portal-refresh-fresh");
  });
});
