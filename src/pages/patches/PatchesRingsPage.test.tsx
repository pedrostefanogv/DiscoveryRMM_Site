import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import PatchesRingsPage from "./PatchesRingsPage";

vi.mock("@/auth/authorization", () => ({
  useAuthorization: () => ({
    hasAnyPermission: () => true,
  }),
}));

vi.mock("@/hooks/useClients", () => ({
  useClients: () => ({ data: [], isLoading: false }),
}));

vi.mock("@/hooks/useSites", () => ({
  useSites: () => ({ data: [], isLoading: false }),
}));

vi.mock("@/hooks/useAgentLabels", () => ({
  useAgentLabels: () => ({ data: [{ id: "lbl-1", name: "Piloto-TI" }], isLoading: false }),
}));

const mockAccessibleAgents = [
  {
    id: "11111111-1111-1111-1111-111111111111",
    hostname: "SRV-APP-01",
    displayName: "Servidor Aplicação",
    isOnline: true,
    operatingSystem: "Windows Server 2022",
    clientId: "cli-1",
    clientName: "Acme Corp",
    siteId: "site-1",
    siteName: "Matriz",
    patchRingId: "r0",
    patchRingName: "Piloto TI",
  },
  {
    id: "22222222-2222-2222-2222-222222222222",
    hostname: "NOTE-JOAO",
    displayName: "NOTE-JOAO",
    isOnline: false,
    operatingSystem: "Windows 11 Pro",
    clientId: "cli-1",
    clientName: "Acme Corp",
    siteId: "site-1",
    siteName: "Matriz",
    patchRingId: null,
    patchRingName: null,
  },
];

vi.mock("@/hooks/useAgents", () => ({
  useAccessibleAgents: () => ({
    agents: mockAccessibleAgents,
    isLoading: false,
    isError: false,
  }),
}));

const mockRings = [
  {
    id: "r0",
    scopeType: "Global",
    name: "Piloto TI",
    ringOrder: 0,
    isDefault: false,
    deferralDays: 0,
    soakHours: 48,
    maxFailureRatePercent: 5,
    postRebootOfflineMinutes: 30,
    autoPauseOnBreach: true,
    requireManualPromotion: false,
    autoAssignLabelId: "lbl-1",
    autoAssignLabelName: "Piloto-TI",
    isActive: true,
    agentCount: 3,
  },
  {
    id: "r1",
    scopeType: "Global",
    name: "Servidores",
    ringOrder: 1,
    isDefault: false,
    deferralDays: 10,
    soakHours: 72,
    maxFailureRatePercent: 2,
    postRebootOfflineMinutes: 15,
    autoPauseOnBreach: true,
    requireManualPromotion: true,
    isActive: true,
    agentCount: 12,
  },
];

const mockRollouts = [
  {
    id: "ro-1",
    scopeType: "Global",
    groupKey: "KB5039211",
    title: "Security Update KB5039211",
    source: "os",
    currentRingId: "r0",
    currentRingName: "Piloto TI",
    currentRingOrder: 0,
    status: "Soaking",
    soakEndsAt: new Date(Date.now() + 24 * 3_600_000).toISOString(),
    eligibleAgents: 3,
    succeededAgents: 3,
    failedAgents: 0,
    offlinePostRebootAgents: 0,
    updatedAt: new Date().toISOString(),
  },
];

const mockPins = [
  {
    id: "pin-1",
    scopeType: "Global",
    packageId: "Adobe.Acrobat.Reader.64-bit",
    pinnedVersion: "24.001.20643",
    reason: "Sistema fiscal",
    createdAt: new Date().toISOString(),
  },
];

const mockUpdateRingMutate = vi.fn().mockResolvedValue({});

vi.mock("@/hooks/usePatches", () => ({
  usePatchInventory: () => ({
    data: {
      items: [
        { groupKey: "winget:Google.Chrome", updateType: "winget" },
        { groupKey: "winget:7zip.7zip", updateType: "third_party" },
      ],
    },
    isLoading: false,
  }),
}));

vi.mock("@/hooks/usePatchRings", () => ({
  usePatchRings: () => ({ data: mockRings, isLoading: false, isError: false, refetch: vi.fn() }),
  usePatchRingRollouts: () => ({ data: mockRollouts, isLoading: false }),
  usePatchPackagePins: () => ({ data: mockPins, isLoading: false }),
  usePatchRingRolloutAudits: () => ({ data: [], isLoading: false }),
  useCreatePatchRing: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdatePatchRing: () => ({ mutateAsync: mockUpdateRingMutate, isPending: false }),
  useDeletePatchRing: () => ({ mutateAsync: vi.fn(), isPending: false }),
  usePromotePatchRollout: () => ({ mutateAsync: vi.fn(), isPending: false }),
  usePausePatchRollout: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useResumePatchRollout: () => ({ mutateAsync: vi.fn(), isPending: false }),
  usePatchKillSwitch: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreatePatchPackagePin: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeletePatchPackagePin: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useAssignAgentsToRing: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

describe("PatchesRingsPage", () => {
  it("renders horizontal ring pipeline and active rollout", () => {
    render(
      <MemoryRouter>
        <PatchesRingsPage />
      </MemoryRouter>,
    );

    expect(screen.getByText("Anéis de Patch (Windows + Winget)")).toBeTruthy();
    expect(screen.getAllByText("Piloto TI").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Servidores")).toBeTruthy();
    expect(screen.getByText("Security Update KB5039211")).toBeTruthy();
    expect(screen.getByText("Windows Update")).toBeTruthy();
  });

  it("switches to Winget pins tab and shows frozen package", () => {
    render(
      <MemoryRouter>
        <PatchesRingsPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("tab", { name: /Apps Congelados/i }));
    expect(screen.getByText("Adobe.Acrobat.Reader.64-bit")).toBeTruthy();
    expect(screen.getByText("24.001.20643")).toBeTruthy();
  });

  it("opens action modal when clicking Kill-Switch", () => {
    render(
      <MemoryRouter>
        <PatchesRingsPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Kill-Switch" }));
    expect(screen.getByText("Kill-Switch Global")).toBeTruthy();
    expect(screen.getByText(/Motivo \(obrigatório para auditoria\)/i)).toBeTruthy();
  });

  it("toggles quick help panel hidden by default", () => {
    render(
      <MemoryRouter>
        <PatchesRingsPage />
      </MemoryRouter>,
    );

    expect(screen.queryByText(/Guia rápido — Atualizações em Anéis/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Como funciona/i }));
    expect(screen.getByText(/Guia rápido — Atualizações em Anéis/i)).toBeTruthy();
  });

  it("opens searchable agent picker in Assign Agents modal and filters by hostname", () => {
    render(
      <MemoryRouter>
        <PatchesRingsPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Atribuir Agentes/i }));
    expect(screen.getByText("Servidor Aplicação")).toBeTruthy();
    expect(screen.getByText("NOTE-JOAO")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Buscar agentes"), { target: { value: "NOTE" } });
    expect(screen.queryByText("Servidor Aplicação")).toBeNull();
    expect(screen.getByText("NOTE-JOAO")).toBeTruthy();

    fireEvent.click(screen.getByRole("checkbox", { name: /NOTE-JOAO/i }));
    expect(screen.getByText("1 agente(s) selecionado(s)")).toBeTruthy();
  });

  it("shows contextual field help only after clicking the help icon", () => {
    render(
      <MemoryRouter>
        <PatchesRingsPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Novo Anel/i }));
    expect(screen.queryByText(/Período mínimo de observação após instalar/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Ajuda sobre Soak time/i }));
    expect(screen.getByText(/Período mínimo de observação após instalar/i)).toBeTruthy();
  });

  it("opens Assign Agents modal filtered to 'Neste anel' when clicking 'N agentes'", () => {
    render(
      <MemoryRouter>
        <PatchesRingsPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "3 agentes" }));
    expect(screen.getByText("Atribuir Agentes ao Anel")).toBeTruthy();
    const onlyInRingCheckbox = screen.getByLabelText("Neste anel") as HTMLInputElement;
    expect(onlyInRingCheckbox.checked).toBe(true);
  });

  it("shows Winget package suggestions inside Pin modal and fills input", () => {
    render(
      <MemoryRouter>
        <PatchesRingsPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Congelar App Winget/i }));
    expect(screen.getByText("Google.Chrome")).toBeTruthy();
    expect(screen.getByText("7zip.7zip")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Google.Chrome" }));
    expect((screen.getByLabelText("ID do Pacote Winget") as HTMLInputElement).value).toBe(
      "Google.Chrome",
    );
  });

  it("1-click activate inactive rings sends full ring payload without resetting fields", async () => {
    mockUpdateRingMutate.mockClear();
    const prevActive = mockRings[1].isActive;
    mockRings[1].isActive = false;
    try {
      render(
        <MemoryRouter>
          <PatchesRingsPage />
        </MemoryRouter>,
      );

      fireEvent.click(screen.getByRole("button", { name: /Ativar pipeline padrão/i }));
      await vi.waitFor(() => {
        expect(mockUpdateRingMutate).toHaveBeenCalledWith({
          id: "r1",
          body: expect.objectContaining({
            name: "Servidores",
            ringOrder: 1,
            deferralDays: 10,
            soakHours: 72,
            maxFailureRatePercent: 2,
            postRebootOfflineMinutes: 15,
            requireManualPromotion: true,
            isActive: true,
          }),
        });
      });
    } finally {
      mockRings[1].isActive = prevActive;
    }
  });
});
