import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { ClientNetworkTab } from "./ClientNetworkTab";

vi.mock("@/auth/authorization", () => ({
  useAuthorization: () => ({ hasAnyPermission: () => true }),
}));

vi.mock("@/hooks/useSites", () => ({
  useSites: () => ({
    data: [
      { id: "s1", name: "Matriz" },
      { id: "s2", name: "Filial Sul" },
    ],
  }),
}));

vi.mock("@/hooks/useNetwork", () => ({
  useNetworkDevices: () => ({
    data: [
      {
        id: "dev-1",
        clientId: "c1",
        siteId: "s1",
        siteName: "Matriz",
        name: "Switch Core",
        ipAddress: "192.168.1.2",
        category: "Switch",
        profileKey: "switch_ifmib",
        pollIntervalSeconds: 300,
        icmpEnabled: true,
        isEnabled: true,
        status: "Online",
        consecutiveFailures: 0,
        autoTicketEnabled: true,
      },
      {
        id: "dev-2",
        clientId: "c1",
        siteId: "s2",
        siteName: "Filial Sul",
        name: "Firewall Filial",
        ipAddress: "10.0.2.1",
        category: "Firewall",
        profileKey: "fortigate",
        pollIntervalSeconds: 60,
        icmpEnabled: true,
        isEnabled: true,
        status: "Warning",
        consecutiveFailures: 0,
        autoTicketEnabled: true,
      },
    ],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useCreateNetworkDevice: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useNetworkDeviceInterfaces: () => ({ data: [] }),
  useNetworkDeviceMetrics: () => ({ data: [], isLoading: false }),
  useNetworkDeviceEvents: () => ({ data: [] }),
  useToggleInterfaceMonitor: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

describe("ClientNetworkTab", () => {
  it("groups devices by site and opens create modal with site selector", () => {
    render(
      <MemoryRouter>
        <ClientNetworkTab clientId="c1" />
      </MemoryRouter>,
    );

    expect(screen.getByText("Matriz")).toBeTruthy();
    expect(screen.getByText("Filial Sul")).toBeTruthy();
    expect(screen.getByText("Switch Core")).toBeTruthy();
    expect(screen.getByText("Firewall Filial")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Cadastrar Equipamento/i }));
    expect(screen.getByText("Site")).toBeTruthy();
  });
});
