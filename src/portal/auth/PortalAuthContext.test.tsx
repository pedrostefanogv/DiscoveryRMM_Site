import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface BroadcastRecord {
  name: string;
  listeners: Set<(event: MessageEvent) => void>;
  posted: unknown[];
}

const channelRegistry = vi.hoisted(() => {
  const records: BroadcastRecord[] = [];

  class MockBroadcastChannel {
    public readonly name: string;
    public closed = false;
    private readonly record: BroadcastRecord;

    constructor(name: string) {
      this.name = name;
      this.record = {
        name,
        listeners: new Set(),
        posted: [],
      };
      records.push(this.record);
    }

    addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
      if (type !== "message") return;
      if (typeof listener === "function") {
        this.record.listeners.add(listener as (event: MessageEvent) => void);
      }
    }

    removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
      if (type !== "message") return;
      if (typeof listener === "function") {
        this.record.listeners.delete(listener as (event: MessageEvent) => void);
      }
    }

    postMessage(data: unknown) {
      this.record.posted.push(data);
    }

    close() {
      this.closed = true;
    }
  }

  vi.stubGlobal("BroadcastChannel", MockBroadcastChannel);

  return {
    records,
    dispatch(data: unknown, origin: string) {
      const msgEvent = new MessageEvent("message", { data, origin });
      for (const rec of records) {
        if (rec.name !== "discovery:portal:auth:v1") continue;
        for (const fn of rec.listeners) {
          fn(msgEvent);
        }
      }
    },
    clearPosted() {
      for (const rec of records) {
        rec.posted.length = 0;
      }
    },
  };
});

import { configureApiClient, getApiAccessToken } from "@/api/client";
import {
  getPortalAccessToken,
  portalApi,
  resetPortalApiClient,
} from "@/portal/api/portalClient";
import { PortalAuthProvider, usePortalAuth } from "./PortalAuthContext";
import { PORTAL_STORAGE_KEY } from "./portalStorage";
import PortalAuthCallbackPage from "@/portal/pages/PortalAuthCallbackPage";

const TECH_STORAGE_KEY = "discovery.auth.session.v1";
const originalFetch = globalThis.fetch;

function resetTechApiClient() {
  configureApiClient({
    getAccessToken: () => null,
    refreshAccessToken: async () => null,
    onAuthFailure: () => {},
  });
}

function createQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

function makePortalAuthPayload(overrides?: Partial<{
  accessToken: string;
  refreshToken: string;
  email: string;
  fullName: string;
}>) {
  return {
    accessToken: overrides?.accessToken ?? "portal-access-token-1",
    refreshToken: overrides?.refreshToken ?? "portal-refresh-token-1",
    expiresInSeconds: 900,
    clientUser: {
      id: "cu-1",
      clientId: "client-1",
      email: overrides?.email ?? "maria@acme.com",
      fullName: overrides?.fullName ?? "Maria Silva",
      portalRole: "member",
      authMethod: "oidc",
    },
  };
}

function AuthStateProbe({ onReady }: { onReady?: (ctx: ReturnType<typeof usePortalAuth>) => void }) {
  const ctx = usePortalAuth();
  onReady?.(ctx);
  return (
    <div>
      <span data-testid="portal-auth-status">
        {ctx.isAuthenticated ? "authenticated" : "anonymous"}
      </span>
      <span data-testid="portal-user-email">{ctx.clientUser?.email ?? ""}</span>
      <span data-testid="portal-bootstrapping">{String(ctx.isBootstrapping)}</span>
    </div>
  );
}

describe("PortalAuthContext — isolamento, BroadcastChannel e callback", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    window.history.replaceState(null, "", "/");
    resetTechApiClient();
    resetPortalApiClient();
    channelRegistry.clearPosted();
  });

  afterEach(() => {
    resetTechApiClient();
    resetPortalApiClient();
    globalThis.fetch = originalFetch;
  });

  it("isola storage discovery.portal.auth.* e não altera token/config do técnico em src/api/client.ts", async () => {
    const techAuthFailure = vi.fn();
    configureApiClient({
      getAccessToken: () => "tech-jwt-secret",
      refreshAccessToken: async () => "tech-jwt-refreshed",
      onAuthFailure: techAuthFailure,
    });
    window.sessionStorage.setItem(
      TECH_STORAGE_KEY,
      JSON.stringify({ stage: "authenticated", accessToken: "tech-jwt-secret" }),
    );

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/v1/portal-auth/exchange")) {
        return new Response(JSON.stringify(makePortalAuthPayload()), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/v1/portal/tickets")) {
        const authHeader = new Headers(init?.headers).get("Authorization");
        expect(authHeader).toBe("Bearer portal-access-token-1");
        return new Response(JSON.stringify({ items: [], hasMore: false }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/v1/portal-auth/logout")) {
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    let authCtx!: ReturnType<typeof usePortalAuth>;
    render(
      <QueryClientProvider client={createQueryClient()}>
        <PortalAuthProvider>
          <AuthStateProbe onReady={(ctx) => { authCtx = ctx; }} />
        </PortalAuthProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("portal-bootstrapping").textContent).toBe("false");
    });

    await act(async () => {
      await authCtx.completeExchange("code-iso-1");
    });

    expect(screen.getByTestId("portal-auth-status").textContent).toBe("authenticated");
    expect(getPortalAccessToken()).toBe("portal-access-token-1");
    expect(getApiAccessToken()).toBe("tech-jwt-secret");

    const portalStored = window.sessionStorage.getItem(PORTAL_STORAGE_KEY);
    expect(portalStored).toContain("portal-access-token-1");
    expect(window.sessionStorage.getItem(TECH_STORAGE_KEY)).toBe(
      JSON.stringify({ stage: "authenticated", accessToken: "tech-jwt-secret" }),
    );
    expect(window.localStorage.getItem(PORTAL_STORAGE_KEY)).toBeNull();

    await portalApi.get("/api/v1/portal/tickets");

    await act(async () => {
      await authCtx.logout();
    });

    expect(screen.getByTestId("portal-auth-status").textContent).toBe("anonymous");
    expect(window.sessionStorage.getItem(PORTAL_STORAGE_KEY)).toBeNull();
    expect(getApiAccessToken()).toBe("tech-jwt-secret");
    expect(window.sessionStorage.getItem(TECH_STORAGE_KEY)).toContain("tech-jwt-secret");
    expect(techAuthFailure).not.toHaveBeenCalled();
  });

  it("sincroniza via BroadcastChannel('discovery:portal:auth:v1') e ignora mensagens de event.origin divergente", async () => {
    render(
      <QueryClientProvider client={createQueryClient()}>
        <PortalAuthProvider>
          <AuthStateProbe />
        </PortalAuthProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("portal-bootstrapping").textContent).toBe("false");
    });

    expect(
      channelRegistry.records.some((r) => r.name === "discovery:portal:auth:v1"),
    ).toBe(true);

    // Origem maliciosa deve ser ignorada
    act(() => {
      channelRegistry.dispatch(
        {
          type: "TOKEN_REFRESHED",
          accessToken: "evil-token",
          refreshToken: "evil-refresh",
          expiresAt: Date.now() + 60_000,
          clientUser: makePortalAuthPayload({ email: "evil@attacker.com" }).clientUser,
          from: "evil-tab",
        },
        "https://attacker.invalid",
      );
    });

    expect(screen.getByTestId("portal-auth-status").textContent).toBe("anonymous");
    expect(getPortalAccessToken()).toBeNull();

    // Origem válida atualiza sessão
    act(() => {
      channelRegistry.dispatch(
        {
          type: "TOKEN_REFRESHED",
          accessToken: "tab2-portal-token",
          refreshToken: "tab2-portal-refresh",
          expiresAt: Date.now() + 60_000,
          clientUser: makePortalAuthPayload({ email: "alice@acme.com" }).clientUser,
          from: "other-valid-tab",
        },
        window.location.origin,
      );
    });

    expect(screen.getByTestId("portal-auth-status").textContent).toBe("authenticated");
    expect(screen.getByTestId("portal-user-email").textContent).toBe("alice@acme.com");
    expect(getPortalAccessToken()).toBe("tab2-portal-token");

    // LOGOUT de origem divergente deve ser ignorado
    act(() => {
      channelRegistry.dispatch(
        { type: "LOGOUT", from: "evil-tab" },
        "https://attacker.invalid",
      );
    });
    expect(screen.getByTestId("portal-auth-status").textContent).toBe("authenticated");

    // LOGOUT da mesma origem encerra a sessão
    act(() => {
      channelRegistry.dispatch(
        { type: "LOGOUT", from: "other-valid-tab" },
        window.location.origin,
      );
    });
    expect(screen.getByTestId("portal-auth-status").textContent).toBe("anonymous");
    expect(screen.getByTestId("portal-user-email").textContent).toBe("");
  });

  it("PortalAuthCallbackPage lê #code=..., troca via /api/v1/portal-auth/exchange, limpa hash com replaceState e navega para /portal/tickets", async () => {
    window.history.replaceState(null, "", "/portal/auth/callback#code=one-time-code-789");
    const replaceStateSpy = vi.spyOn(window.history, "replaceState");

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/v1/portal-auth/exchange")) {
        expect(init?.method).toBe("POST");
        expect(JSON.parse(String(init?.body))).toEqual({ code: "one-time-code-789" });
        return new Response(JSON.stringify(makePortalAuthPayload()), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <QueryClientProvider client={createQueryClient()}>
        <PortalAuthProvider>
          <MemoryRouter initialEntries={["/portal/auth/callback"]}>
            <Routes>
              <Route path="/portal/auth/callback" element={<PortalAuthCallbackPage />} />
              <Route
                path="/portal/tickets"
                element={<div data-testid="portal-tickets-dest">Meus Chamados Destino</div>}
              />
              <Route path="/portal/login" element={<div>Portal Login</div>} />
            </Routes>
          </MemoryRouter>
        </PortalAuthProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("portal-tickets-dest")).toBeTruthy();
    });

    expect(replaceStateSpy).toHaveBeenCalled();
    expect(window.location.hash).toBe("");
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/v1/portal-auth/exchange"),
      expect.objectContaining({ method: "POST" }),
    );
    expect(getPortalAccessToken()).toBe("portal-access-token-1");
  });

  it("PortalAuthCallbackPage exibe erro quando #code está ausente", async () => {
    window.history.replaceState(null, "", "/portal/auth/callback");

    render(
      <QueryClientProvider client={createQueryClient()}>
        <PortalAuthProvider>
          <MemoryRouter initialEntries={["/portal/auth/callback"]}>
            <Routes>
              <Route path="/portal/auth/callback" element={<PortalAuthCallbackPage />} />
              <Route path="/portal/login" element={<div>Portal Login</div>} />
            </Routes>
          </MemoryRouter>
        </PortalAuthProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Falha no login SSO")).toBeTruthy();
    });
    expect(
      screen.getByText("Código de autenticação ausente no retorno do provedor."),
    ).toBeTruthy();
  });

  it("deduplica chamadas concorrentes de refreshSession e sincroniza refs imediatamente no completeExchange", async () => {
    window.sessionStorage.setItem(
      PORTAL_STORAGE_KEY,
      JSON.stringify({
        stage: "authenticated",
        accessToken: "initial-access",
        refreshToken: "initial-refresh",
        expiresAt: Date.now() + 60_000,
        clientUser: makePortalAuthPayload().clientUser,
      }),
    );

    let refreshCalls = 0;
    let resolveRefresh!: (res: Response) => void;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/v1/portal-auth/refresh")) {
        refreshCalls += 1;
        if (refreshCalls === 1) {
          return new Response(
            JSON.stringify(makePortalAuthPayload({ accessToken: "boot-access", refreshToken: "boot-refresh" })),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Promise<Response>((resolve) => {
          resolveRefresh = resolve;
        });
      }
      if (url.endsWith("/api/v1/portal-auth/exchange")) {
        return new Response(
          JSON.stringify(makePortalAuthPayload({ accessToken: "sync-access", refreshToken: "sync-refresh" })),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    let authCtx!: ReturnType<typeof usePortalAuth>;
    render(
      <QueryClientProvider client={createQueryClient()}>
        <PortalAuthProvider>
          <AuthStateProbe onReady={(ctx) => { authCtx = ctx; }} />
        </PortalAuthProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("portal-bootstrapping").textContent).toBe("false");
    });
    expect(refreshCalls).toBe(1);

    // Duas chamadas concorrentes de refreshSession devem disparar apenas 1 POST /refresh
    let p1!: Promise<string | null>;
    let p2!: Promise<string | null>;
    await act(async () => {
      p1 = authCtx.refreshSession();
      p2 = authCtx.refreshSession();
      await Promise.resolve();
    });
    expect(refreshCalls).toBe(2);

    await act(async () => {
      resolveRefresh(
        new Response(
          JSON.stringify(makePortalAuthPayload({ accessToken: "dedup-access", refreshToken: "dedup-refresh" })),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      const [t1, t2] = await Promise.all([p1, p2]);
      expect(t1).toBe("dedup-access");
      expect(t2).toBe("dedup-access");
    });

    // completeExchange deve atualizar getPortalAccessToken() sincronamente antes do próximo render/useEffect
    await act(async () => {
      await authCtx.completeExchange("code-sync-ref");
      expect(getPortalAccessToken()).toBe("sync-access");
    });
  });
});
