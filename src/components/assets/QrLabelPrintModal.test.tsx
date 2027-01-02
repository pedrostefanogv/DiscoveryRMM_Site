import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { QrLabelPrintModal } from "./QrLabelPrintModal";
import type { Asset } from "@/api/assets";

const mockAssets: Asset[] = [
  {
    id: "asset-1",
    clientId: "client-1",
    assetTag: "MON-001",
    qrToken: "tok_abc123",
    name: "Monitor Dell P2422H",
    category: "Monitor",
    status: "Active",
    serialNumber: "SN12345",
    autoTicketOnExpiry: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

describe("QrLabelPrintModal", () => {
  it("renders QR labels and toggles A4 / thermal 50x30mm formats", () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
    render(<QrLabelPrintModal open onClose={vi.fn()} assets={mockAssets} />);

    expect(screen.getByText("Imprimir Etiquetas QR (1)")).toBeTruthy();
    expect(screen.getByTestId("qr-label-MON-001")).toBeTruthy();
    expect(screen.getByText("Monitor Dell P2422H")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Térmica/i }));
    expect(screen.getByTestId("qr-label-MON-001").className).toContain("qr-label-thermal");

    fireEvent.click(screen.getByRole("button", { name: /Imprimir/i }));
    expect(printSpy).toHaveBeenCalledTimes(1);
    printSpy.mockRestore();
  });
});
