import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { SiteNetworkTab } from "./SiteNetworkTab";

vi.mock("@/auth/authorization", () => ({
  useAuthorization: () => ({ hasAnyPermission: () => true }),
}));

vi.mock("@/hooks/useAgents", () => ({
  useAgentsBySite: () => ({ data: [{ id: "ag-1", hostname: "SRV-PROBE-01" }] }),
}));

vi.mock("@/hooks/useConfigurationApi", () => ({
  useClientEffectiveConfig: () => ({
    data: {
      assetAutoTagNetworkDevices: true,
      assetOnSourceDeletePolicy: "Ask",
    },
  }),
}));

const approveMock = vi.fn().mockResolvedValue({});

vi.mock("@/hooks/useNetwork", () => ({
  useSiteProbeConfig: () => ({
    data: {
      siteId: "site-1",
      primaryAgentId: "ag-1",
      primaryAgentHostname: "SRV-PROBE-01",
      primaryAgentOnline: true,
      backupAgentHostname: "SRV-PROBE-02",
      backupAgentOnline: false,
      allowedSubnetsJson: '["192.168.1.0/24"]',
      allowCgnatOverride: false,
      defaultPollIntervalSeconds: 300,
    },
  }),
  useNetworkCandidates: () => ({
    data: [
      {
        id: "cand-1",
        siteId: "site-1",
        ipAddress: "192.168.1.50",
        hostname: "HP-LaserJet-Financeiro",
        vendor: "HP",
        detectedCategory: "Printer",
        snmpReachable: true,
        status: "Pending",
        firstSeenAt: new Date().toISOString(),
        lastSeenAt: new Date().toISOString(),
      },
    ],
  }),
  useNetworkDevices: () => ({
    data: [
      {
        id: "dev-printer",
        clientId: "c1",
        siteId: "site-1",
        name: "Impressora RH",
        ipAddress: "192.168.1.20",
        category: "Printer",
        profileKey: "printer_rfc3805",
        pollIntervalSeconds: 300,
        icmpEnabled: true,
        isEnabled: true,
        status: "Warning",
        lastLatencyMs: 4,
        consecutiveFailures: 0,
        autoTicketEnabled: true,
        summary: {
          tonerCyan: 80,
          tonerMagenta: 60,
          tonerYellow: 40,
          tonerBlack: 12,
        },
      },
      {
        id: "dev-ups",
        clientId: "c1",
        siteId: "site-1",
        name: "Nobreak Rack A",
        ipAddress: "192.168.1.30",
        category: "Ups",
        profileKey: "ups_rfc1628",
        pollIntervalSeconds: 60,
        icmpEnabled: true,
        isEnabled: true,
        status: "Online",
        lastLatencyMs: 2,
        consecutiveFailures: 0,
        autoTicketEnabled: true,
        summary: {
          batteryPercent: 95,
          upsStatus: "Online",
          runtimeMinutes: 42,
        },
      },
    ],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useNetworkCredentials: () => ({ data: [] }),
  useUpdateSiteProbeConfig: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useTriggerNetworkDiscovery: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateNetworkCredential: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteNetworkCredential: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useApproveNetworkCandidate: () => ({ mutateAsync: approveMock, isPending: false }),
  useIgnoreNetworkCandidate: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateNetworkDevice: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteNetworkDevice: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useNetworkDeviceInterfaces: () => ({ data: [] }),
  useNetworkDeviceMetrics: () => ({ data: [], isLoading: false }),
  useNetworkDeviceEvents: () => ({ data: [] }),
  useToggleInterfaceMonitor: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

describe("SiteNetworkTab", () => {
  it("renders probe header, pending candidate approval, printer CMYK bars, and UPS BatteryGauge", () => {
    render(
      <MemoryRouter>
        <SiteNetworkTab clientId="c1" siteId="site-1" />
      </MemoryRouter>,
    );

    expect(screen.getByText("SRV-PROBE-01")).toBeTruthy();
    expect(screen.getByText("SRV-PROBE-02")).toBeTruthy();
    expect(screen.getByText(/Descobertos \(1 pendentes\)/i)).toBeTruthy();
    expect(screen.getByTestId("printer-cmyk-dev-printer")).toBeTruthy();
    expect(screen.getByTestId("ups-gauge-dev-ups")).toBeTruthy();
    expect(screen.getByText("42 min autonomia")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Aprovar e Monitorar" }));
    expect(approveMock).toHaveBeenCalledWith({
      id: "cand-1",
      body: { createCmdbAsset: true },
    });
  });
});
