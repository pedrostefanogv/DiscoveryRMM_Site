import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import AssetScanPage from "./AssetScanPage";

const mockAuth = { isAuthenticated: false };

vi.mock("@/auth/AuthContext", () => ({
  useAuth: () => mockAuth,
}));

const mockUseAssetByQrToken = vi.fn();
const mockUsePublicAssetQr = vi.fn();

vi.mock("@/hooks/useAssets", () => ({
  useAssetByQrToken: (...args: unknown[]) => mockUseAssetByQrToken(...args),
  usePublicAssetQr: (...args: unknown[]) => mockUsePublicAssetQr(...args),
  useCreatePublicAssetTicket: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

describe("AssetScanPage /a/:token", () => {
  it("redirects unauthenticated login_required to /auth/login with state.from", () => {
    mockAuth.isAuthenticated = false;
    mockUseAssetByQrToken.mockReturnValue({ data: undefined, isLoading: false, isError: false });
    mockUsePublicAssetQr.mockReturnValue({
      data: { mode: "login_required" },
      isLoading: false,
      isError: false,
    });

    render(
      <MemoryRouter initialEntries={["/a/tok123"]}>
        <Routes>
          <Route path="/a/:token" element={<AssetScanPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const loginLink = screen.getByRole("link", { name: "Fazer Login" });
    expect(loginLink.getAttribute("href")).toBe("/auth/login");
  });

  it("shows explicit error for authenticated 404/403 instead of login prompt", () => {
    mockAuth.isAuthenticated = true;
    mockUseAssetByQrToken.mockReturnValue({ data: undefined, isLoading: false, isError: true });
    mockUsePublicAssetQr.mockReturnValue({ data: undefined, isLoading: false, isError: false });

    render(
      <MemoryRouter initialEntries={["/a/missing"]}>
        <Routes>
          <Route path="/a/:token" element={<AssetScanPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText("Ativo não encontrado ou sem permissão")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Fazer Login" })).toBeNull();
  });

  it("renders full asset details for authenticated user", () => {
    mockAuth.isAuthenticated = true;
    mockUseAssetByQrToken.mockReturnValue({
      data: {
        id: "a1",
        clientId: "c1",
        assetTag: "MON-007",
        name: "Monitor LG UltraWide",
        category: "Monitor",
        status: "Active",
      },
      isLoading: false,
      isError: false,
    });
    mockUsePublicAssetQr.mockReturnValue({ data: undefined, isLoading: false, isError: false });

    render(
      <MemoryRouter initialEntries={["/a/tok7"]}>
        <Routes>
          <Route path="/a/:token" element={<AssetScanPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText("Monitor LG UltraWide")).toBeTruthy();
    expect(screen.getByText("Ver no Cliente")).toBeTruthy();
  });
});
