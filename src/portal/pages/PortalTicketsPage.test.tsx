import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/theme/ThemeContext", () => ({
  useTheme: () => ({
    mode: "dark",
    toggleMode: vi.fn(),
    branding: {
      applicationName: "Discovery Portal",
      logoUrl: null,
      logoLightUrl: null,
      logoDarkUrl: null,
    },
  }),
}));

import { PortalAuthProvider } from "@/portal/auth/PortalAuthContext";
import { PublicOnlyPortalAuth, RequirePortalAuth } from "@/portal/auth/PortalAuthGuards";
import { PORTAL_STORAGE_KEY } from "@/portal/auth/portalStorage";
import { resetPortalApiClient } from "@/portal/api/portalClient";
import { PortalLayout } from "@/portal/layout/PortalLayout";
import PortalLoginPage from "./PortalLoginPage";
import PortalTicketsPage from "./PortalTicketsPage";

function createQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

function seedAuthenticatedPortalSession() {
  window.sessionStorage.setItem(
    PORTAL_STORAGE_KEY,
    JSON.stringify({
      stage: "authenticated",
      accessToken: "portal-jwt-valid",
      refreshToken: "portal-refresh-valid",
      expiresAt: Date.now() + 900_000,
      clientUser: {
        id: "cu-1",
        clientId: "client-1",
        email: "maria@acme.com",
        fullName: "Maria Silva",
        portalRole: "member",
        authMethod: "oidc",
      },
    }),
  );
}

function renderPortalRouter(initialEntry: string) {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <PortalAuthProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/portal">
              <Route element={<PublicOnlyPortalAuth />}>
                <Route path="login" element={<PortalLoginPage />} />
                <Route path=":slug/login" element={<PortalLoginPage />} />
              </Route>
              <Route element={<RequirePortalAuth />}>
                <Route element={<PortalLayout />}>
                  <Route path="tickets" element={<PortalTicketsPage />} />
                  <Route path="tickets/new" element={<div>Novo Chamado</div>} />
                  <Route path="approvals" element={<div>Aprovações</div>} />
                </Route>
              </Route>
            </Route>
            <Route path="/auth/login" element={<div>Console Login</div>} />
          </Routes>
        </MemoryRouter>
      </PortalAuthProvider>
    </QueryClientProvider>,
  );
}

describe("Portal /portal/* — guards, layout, badges e login SSO", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    resetPortalApiClient();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetPortalApiClient();
  });

  it("RequirePortalAuth redireciona usuário não autenticado em /portal/tickets para /portal/login", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 404 })),
    );

    renderPortalRouter("/portal/tickets");

    await waitFor(() => {
      expect(screen.getByText("Portal de Atendimento")).toBeTruthy();
    });
    expect(screen.queryByText("Meus Chamados")).toBeNull();
  });

  it("PortalLayout exibe apenas navegação do portal e zero itens operacionais de técnicos", async () => {
    seedAuthenticatedPortalSession();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/portal-auth/refresh")) {
          return new Response(
            JSON.stringify({
              accessToken: "portal-jwt-refreshed",
              refreshToken: "portal-refresh-2",
              expiresInSeconds: 900,
              clientUser: {
                id: "cu-1",
                clientId: "client-1",
                email: "maria@acme.com",
                fullName: "Maria Silva",
                portalRole: "member",
                authMethod: "oidc",
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/api/v1/portal/tickets/workflow-states")) {
          return new Response(JSON.stringify([]), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url.includes("/api/v1/portal/tickets")) {
          return new Response(JSON.stringify({ items: [], hasMore: false }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(null, { status: 404 });
      }),
    );

    renderPortalRouter("/portal/tickets");

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Meus Chamados" })).toBeTruthy();
    });

    const primaryNav = screen.getByRole("navigation", { name: "Navegação do portal" });
    expect(within(primaryNav).getByText("Meus Chamados")).toBeTruthy();
    expect(within(primaryNav).getByText("Novo Chamado")).toBeTruthy();
    expect(within(primaryNav).getByText("Aprovações")).toBeTruthy();

    for (const forbidden of [
      /Agentes/i,
      /Agents/i,
      /Remote/i,
      /Acesso Remoto/i,
      /Automação/i,
      /Automation/i,
      /Patches/i,
      /Configurações/i,
    ]) {
      expect(screen.queryByRole("link", { name: forbidden })).toBeNull();
    }
  });

  it("PortalTicketsPage renderiza chamados do Portal e do Agent com badges de origem/autenticação", async () => {
    seedAuthenticatedPortalSession();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/portal-auth/refresh")) {
          return new Response(
            JSON.stringify({
              accessToken: "portal-jwt-refreshed",
              refreshToken: "portal-refresh-2",
              expiresInSeconds: 900,
              clientUser: {
                id: "cu-1",
                clientId: "client-1",
                email: "maria@acme.com",
                fullName: "Maria Silva",
                portalRole: "member",
                authMethod: "oidc",
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/api/v1/portal/tickets/workflow-states")) {
          return new Response(
            JSON.stringify([{ id: "ws-open", name: "Em Aberto", color: "#3b82f6" }]),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/api/v1/portal/tickets")) {
          return new Response(
            JSON.stringify({
              items: [
                {
                  id: "11111111-1111-1111-1111-111111111111",
                  clientId: "client-1",
                  siteId: null,
                  agentId: null,
                  departmentId: null,
                  workflowStateId: "ws-open",
                  title: "Acesso VPN corporativa",
                  description: "Aberto no portal via OIDC",
                  priority: "Medium",
                  category: "Rede",
                  createdAt: "2026-12-20T10:00:00Z",
                  updatedAt: "2026-12-20T10:05:00Z",
                  closedAt: null,
                  requesterClientUserId: "cu-1",
                  requesterAuthMethod: "oidc",
                },
                {
                  id: "22222222-2222-2222-2222-222222222222",
                  clientId: "client-1",
                  siteId: "site-1",
                  agentId: "agent-win-01",
                  departmentId: null,
                  workflowStateId: "ws-open",
                  title: "Erro impressora local",
                  description: "Aberto no agent via AD assertion",
                  priority: "High",
                  category: "Hardware",
                  createdAt: "2026-12-20T11:00:00Z",
                  updatedAt: "2026-12-20T11:05:00Z",
                  closedAt: null,
                  requesterClientUserId: "cu-1",
                  requesterAuthMethod: "ad_agent_asserted",
                },
                {
                  id: "33333333-3333-3333-3333-333333333333",
                  clientId: "client-1",
                  siteId: "site-1",
                  agentId: "agent-win-02",
                  departmentId: null,
                  workflowStateId: "ws-open",
                  title: "Solicitação geral portal/máquina",
                  description: "Chamado vinculado ao cliente/máquina",
                  priority: "Low",
                  category: null,
                  createdAt: "2026-12-20T12:00:00Z",
                  updatedAt: "2026-12-20T12:05:00Z",
                  closedAt: null,
                  requesterClientUserId: "cu-1",
                  requesterAuthMethod: null,
                },
              ],
              hasMore: false,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(null, { status: 404 });
      }),
    );

    renderPortalRouter("/portal/tickets");

    await waitFor(() => {
      expect(screen.getByText("Acesso VPN corporativa")).toBeTruthy();
    });
    expect(screen.getByText("Erro impressora local")).toBeTruthy();
    expect(screen.getByText("Solicitação geral portal/máquina")).toBeTruthy();

    const main = screen.getByRole("main");
    expect(within(main).getByText("Verificado via SSO")).toBeTruthy();
    expect(within(main).getByText("Identificado via AD (Agente)")).toBeTruthy();
    expect(within(main).getByText("Portal do Cliente")).toBeTruthy();
    expect(within(main).getAllByText("Via Agente").length).toBe(2);
  });

  it("PortalLoginPage executa Home Realm Discovery (/api/v1/portal-auth/discover) e inicia SSO OIDC redirect e SAML HTTP-POST", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const submitSpy = vi
      .spyOn(HTMLFormElement.prototype, "submit")
      .mockImplementation(() => {});
    const submittedForms: Array<{
      action: string;
      method: string;
      inputs: Record<string, string>;
    }> = [];
    const origAppendChild = document.body.appendChild.bind(document.body);
    vi.spyOn(document.body, "appendChild").mockImplementation((node: Node) => {
      if (node instanceof HTMLFormElement) {
        const inputs: Record<string, string> = {};
        node.querySelectorAll("input").forEach((inp) => {
          inputs[inp.name] = inp.value;
        });
        submittedForms.push({
          action: node.action,
          method: node.method.toUpperCase(),
          inputs,
        });
      }
      return origAppendChild(node);
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/v1/portal-auth/discover")) {
        if (url.includes("email=maria%40acme.com")) {
          return new Response(
            JSON.stringify({
              clientId: "client-1",
              slug: "acme",
              clientName: "Acme Corp",
              portalEnabled: true,
              providers: [
                {
                  id: "prov-oidc",
                  providerType: "oidc",
                  displayName: "Microsoft Entra ID",
                  isDefault: true,
                },
                {
                  id: "prov-saml",
                  providerType: "saml2",
                  displayName: "Okta SAML",
                  isDefault: false,
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(null, { status: 404 });
      }

      if (url.endsWith("/api/v1/portal-auth/sso/start")) {
        const body = JSON.parse(String(init?.body)) as { providerId: string };
        if (body.providerId === "prov-oidc") {
          return new Response(
            JSON.stringify({
              providerType: "oidc",
              authorizeUrl: "https://login.microsoftonline.com/tenant/oauth2/authorize?state=tx1",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (body.providerId === "prov-saml") {
          return new Response(
            JSON.stringify({
              providerType: "saml2",
              binding: "HTTP-POST",
              ssoUrl: "https://idp.okta.com/app/saml/sso",
              samlRequest: "PHNhbWxwOkF1dGhuUmVxdWVzdD4=",
              relayState: "relay-tx-2",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
      }

      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderPortalRouter("/portal/login");

    await waitFor(() => {
      expect(screen.getByLabelText("E-mail corporativo")).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText("E-mail corporativo"), {
      target: { value: "maria@acme.com" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Continuar com e-mail corporativo/i }),
    );

    await waitFor(() => {
      expect(screen.getByText("Acme Corp")).toBeTruthy();
    });

    // OIDC redirect
    const oidcBtn = screen.getByRole("button", { name: /Entrar com Microsoft Entra ID/i });
    fireEvent.click(oidcBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/api/v1/portal-auth/sso/start"),
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            providerId: "prov-oidc",
            returnOrigin: window.location.origin,
            loginHint: "maria@acme.com",
          }),
        }),
      );
    });
    await waitFor(() => {
      expect(oidcBtn.hasAttribute("disabled")).toBe(true);
    });
    expect(screen.queryByRole("alert")).toBeNull();
    consoleErrorSpy.mockRestore();

    // SAML HTTP-POST form submission (re-render login cleanly to clear startingProviderId)
    cleanup();
    submitSpy.mockClear();
    submittedForms.length = 0;

    renderPortalRouter("/portal/login?email=maria@acme.com");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Entrar com Okta SAML/i })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /Entrar com Okta SAML/i }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledTimes(1);
    });
    expect(submittedForms[0]).toEqual({
      action: "https://idp.okta.com/app/saml/sso",
      method: "POST",
      inputs: {
        SAMLRequest: "PHNhbWxwOkF1dGhuUmVxdWVzdD4=",
        RelayState: "relay-tx-2",
      },
    });
  });
});
