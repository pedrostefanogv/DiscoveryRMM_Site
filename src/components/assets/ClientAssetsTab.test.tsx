import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ClientAssetsTab } from "./ClientAssetsTab";

const syncManagedMock = vi.fn().mockResolvedValue({
  createdAgents: 1,
  createdNetworkDevices: 1,
  createdAssets: [
    {
      id: "new-1",
      clientId: "c1",
      assetTag: "EST-0001",
      qrToken: "tok_new_1",
      name: "DESKTOP-FIN01",
      category: "Workstation",
      status: "Active",
      autoTicketOnExpiry: false,
      origin: "agent",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ],
});

vi.mock("@/auth/authorization", () => ({
  useAuthorization: () => ({ hasAnyPermission: () => true }),
}));

vi.mock("@/hooks/useClients", () => ({
  useClients: () => ({ data: [{ id: "c1", name: "Acme" }] }),
}));

vi.mock("@/hooks/useSites", () => ({
  useSites: () => ({ data: [] }),
}));

vi.mock("@/hooks/useAgents", () => ({
  useAgentsByClient: () => ({ data: [] }),
}));

vi.mock("@/hooks/useAssets", () => ({
  useAssets: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }),
  useAssetSummary: () => ({
    data: { totalAssets: 0, expired: 0, expiringIn7Days: 0, expiringIn30Days: 0, expiringIn60Days: 0 },
  }),
  useAssetCategories: () => ({ data: [], isLoading: false }),
  useCreateAssetCategory: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateAssetCategory: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteAssetCategory: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useAssetUntaggedSummary: () => ({
    data: { untaggedAgents: 2, untaggedNetworkDevices: 1 },
  }),
  useCreateAsset: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateAsset: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteAsset: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRotateAssetQrToken: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSyncManagedAssets: () => ({ mutateAsync: syncManagedMock, isPending: false }),
}));

describe("ClientAssetsTab untagged sync", () => {
  it("shows untagged banner, runs sync-managed, and auto-opens QrLabelPrintModal with createdAssets", async () => {
    render(<ClientAssetsTab clientId="c1" />);

    expect(screen.getByText("Ativos gerenciados sem etiqueta QR")).toBeTruthy();
    expect(screen.getByText(/2 agente\(s\) e 1 equipamento\(s\)/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Gerar etiquetas agora/i }));

    await waitFor(() => {
      expect(syncManagedMock).toHaveBeenCalledWith({
        clientId: "c1",
        includeAgents: true,
        includeNetworkDevices: true,
      });
      expect(screen.getByText("Imprimir Etiquetas QR (1)")).toBeTruthy();
      expect(screen.getByTestId("qr-label-EST-0001")).toBeTruthy();
    });
  });
});
