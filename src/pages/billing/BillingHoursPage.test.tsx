import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import BillingHoursPage from "./BillingHoursPage";

vi.mock("@/auth/authorization", () => ({
  useAuthorization: () => ({ hasAnyPermission: () => true }),
}));

vi.mock("@/hooks/useClients", () => ({
  useClients: () => ({
    data: [{ id: "c1", name: "Acme Corp" }],
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useBilling", () => ({
  useClientContracts: () => ({
    data: [
      {
        id: "ctr-1",
        clientId: "c1",
        name: "Contrato Pro 10h",
        currency: "BRL",
        billingCycleDay: 1,
        includedMinutesPerMonth: 600,
        monthlyRetainerAmount: 2500,
        overageHourlyRate: 180,
        afterHoursMultiplier: 1.5,
        emergencyMultiplier: 2,
        separateEmergencyBilling: false,
        rolloverEnabled: true,
        rolloverMaxMinutes: 300,
        rolloverExpiryMonths: 3,
        isActive: true,
      },
    ],
    isLoading: false,
    isError: false,
  }),
  useClientHourPacks: () => ({ data: [], isLoading: false }),
  useHourBankLedger: () => ({ data: [], isLoading: false }),
  useWorklogClosings: () => ({ data: [], isLoading: false }),
  useClosingPreview: () => ({
    data: {
      clientId: "c1",
      contractId: "ctr-1",
      periodYear: 2026,
      periodMonth: 12,
      periodStartUtc: "2026-12-01T00:00:00Z",
      periodEndUtc: "2026-12-31T23:59:59Z",
      status: "Draft",
      totalWorkedMinutes: 720,
      billableMinutes: 720,
      nonBillableMinutes: 0,
      weightedBillableMinutes: 720,
      bankConsumedMinutes: 0,
      includedConsumedMinutes: 600,
      packConsumedMinutes: 0,
      overageMinutes: 120,
      rolloverCreditedMinutes: 0,
      retainerAmount: 2500,
      overageAmount: 360,
      totalInvoiceAmount: 2860,
      currency: "BRL",
      items: [],
    },
    isLoading: false,
  }),
  useCreateClientContract: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateClientContract: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateClientHourPack: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useReviewWorklog: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useLockClosing: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useReopenClosing: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

describe("BillingHoursPage", () => {
  it("renders closing preview and lock confirmation after selecting a client", () => {
    render(<BillingHoursPage />);

    expect(screen.getByText("Contratos & Horas (Mini-PSA)")).toBeTruthy();
    expect(screen.getByText("Selecione um cliente")).toBeTruthy();

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "c1" } });

    expect(screen.getByText("Consumo da Franquia (FIFO)")).toBeTruthy();
    expect(screen.getByText("2h00")).toBeTruthy(); // overage

    fireEvent.click(screen.getByRole("button", { name: /Fechar e Travar Competência/i }));
    expect(screen.getByText(/snapshot SHA-256 imutável/i)).toBeTruthy();
  });
});
