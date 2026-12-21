// @vitest-environment-options { "url": "https://suporte.acme.com.br/" }
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PortalHostGate } from "@/router";
import { portalAuthApi } from "@/portal/api/portalAuth";
import { PortalApiError } from "@/portal/api/portalClient";

describe("PortalHostGate — cache de host e timeout", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.sessionStorage.clear();
  });

  it("não persiste 'console' em sessionStorage em falha transitória (503/rede) e passa timeout curto", async () => {
    const discoverSpy = vi
      .spyOn(portalAuthApi, "discover")
      .mockRejectedValueOnce(new PortalApiError(503, "Serviço indisponível"))
      .mockResolvedValueOnce({
        clientId: "client-1",
        slug: "acme",
        clientName: "Acme Corp",
        portalEnabled: true,
        providers: [],
      });

    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route
            path="/"
            element={
              <PortalHostGate>
                <div data-testid="console-home">Console Home</div>
              </PortalHostGate>
            }
          />
          <Route path="/portal/login" element={<div data-testid="portal-login">Portal Login</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("console-home")).toBeTruthy();
    });

    expect(discoverSpy).toHaveBeenCalledWith({}, { timeoutMs: 4_000 });
    expect(window.sessionStorage.getItem("discovery.portal.host:suporte.acme.com.br")).toBeNull();

    // Na tentativa seguinte em /, volta a sondar /discover e redireciona ao portal
    cleanup();
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route
            path="/"
            element={
              <PortalHostGate>
                <div data-testid="console-home">Console Home</div>
              </PortalHostGate>
            }
          />
          <Route path="/portal/login" element={<div data-testid="portal-login">Portal Login</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("portal-login")).toBeTruthy();
    });
    expect(discoverSpy).toHaveBeenCalledTimes(2);
  });

  it("persiste 'console' em sessionStorage quando /discover responde 404 determinístico", async () => {
    vi.spyOn(portalAuthApi, "discover").mockRejectedValueOnce(
      new PortalApiError(404, "Not Found"),
    );

    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route
            path="/"
            element={
              <PortalHostGate>
                <div data-testid="console-home">Console Home</div>
              </PortalHostGate>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("console-home")).toBeTruthy();
    });

    expect(window.sessionStorage.getItem("discovery.portal.host:suporte.acme.com.br")).toBe(
      "console",
    );
  });
});
