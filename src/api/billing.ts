import { api, apiFetchResponse, ApiError, parseErrorMessage } from "./client";

const BASE = "/api/v1/billing";

export type WorklogRateType = "Normal" | "AfterHours" | "Emergency";
export type ClosingStatus = "Draft" | "Closed" | "Reopened";

export interface ClientContract {
  id: string;
  clientId: string;
  clientName?: string | null;
  name: string;
  currency: "BRL" | "USD";
  billingCycleDay: number;
  includedMinutesPerMonth: number;
  monthlyRetainerAmount: number;
  overageHourlyRate: number;
  afterHoursMultiplier: number;
  emergencyMultiplier: number;
  separateEmergencyBilling: boolean;
  emergencyHourlyRate?: number | null;
  rolloverEnabled: boolean;
  rolloverMaxMinutes: number;
  rolloverExpiryMonths: number;
  isActive: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface UpsertClientContractRequest {
  clientId: string;
  name: string;
  currency: "BRL" | "USD";
  billingCycleDay: number;
  includedMinutesPerMonth: number;
  monthlyRetainerAmount: number;
  overageHourlyRate: number;
  afterHoursMultiplier: number;
  emergencyMultiplier: number;
  separateEmergencyBilling: boolean;
  emergencyHourlyRate?: number | null;
  rolloverEnabled: boolean;
  rolloverMaxMinutes: number;
  rolloverExpiryMonths: number;
  isActive: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
}

export interface ClientHourPack {
  id: string;
  clientId: string;
  contractId?: string | null;
  name: string;
  purchasedMinutes: number;
  remainingMinutes: number;
  unitPriceAmount: number;
  purchasedAt: string;
  expiresAt?: string | null;
  notes?: string | null;
  createdBy?: string | null;
}

export interface CreateClientHourPackRequest {
  clientId: string;
  contractId?: string | null;
  name: string;
  purchasedMinutes: number;
  unitPriceAmount: number;
  expiresAt?: string | null;
  notes?: string | null;
}

export interface HourBankLedgerEntry {
  id: string;
  contractId: string;
  closingId?: string | null;
  entryType: "CreditRollover" | "DebitConsumption" | "Expiration" | "ManualAdjustment";
  minutesDelta: number;
  remainingMinutes: number;
  expiresAt?: string | null;
  reason?: string | null;
  createdAt: string;
}

export interface WorklogClosingItem {
  worklogId: string;
  ticketId: string;
  ticketNumber?: string | null;
  ticketTitle?: string | null;
  technicianName?: string | null;
  workDate: string;
  minutes: number;
  rateType: WorklogRateType;
  multiplier: number;
  weightedMinutes: number;
  isBillable: boolean;
  description?: string | null;
  reviewStatus?: "Pending" | "Approved" | "Excluded";
}

export interface WorklogClosing {
  id?: string | null;
  clientId: string;
  clientName?: string | null;
  contractId: string;
  contractName?: string | null;
  periodYear: number;
  periodMonth: number;
  periodStartUtc: string;
  periodEndUtc: string;
  status: ClosingStatus;
  totalWorkedMinutes: number;
  billableMinutes: number;
  nonBillableMinutes: number;
  weightedBillableMinutes: number;
  bankConsumedMinutes: number;
  includedConsumedMinutes: number;
  packConsumedMinutes: number;
  overageMinutes: number;
  rolloverCreditedMinutes: number;
  retainerAmount: number;
  overageAmount: number;
  totalInvoiceAmount: number;
  currency: "BRL" | "USD";
  snapshotSha256?: string | null;
  lockedAt?: string | null;
  lockedByUserId?: string | null;
  items?: WorklogClosingItem[];
}

export interface ReviewWorklogRequest {
  isBillable?: boolean;
  minutes?: number;
  rateType?: WorklogRateType;
  reviewStatus?: "Pending" | "Approved" | "Excluded";
}

export interface HourBankLedgerResponse {
  contractId: string;
  availableMinutes: number;
  entries: HourBankLedgerEntry[];
}

export const billingApi = {
  listContracts: (clientId?: string) =>
    api.get<ClientContract[]>(`${BASE}/contracts`, { clientId }),

  createContract: (body: UpsertClientContractRequest) =>
    api.post<ClientContract>(`${BASE}/contracts`, body),

  updateContract: (id: string, body: Partial<UpsertClientContractRequest>) =>
    api.put<ClientContract>(`${BASE}/contracts/${encodeURIComponent(id)}`, body),

  listHourPacks: (clientId?: string, contractId?: string) =>
    api.get<ClientHourPack[]>(`${BASE}/packs`, { clientId, contractId }),

  createHourPack: (body: CreateClientHourPackRequest) =>
    api.post<ClientHourPack>(`${BASE}/packs`, body),

  listLedger: async (contractId: string): Promise<HourBankLedgerResponse> => {
    const res = await api.get<HourBankLedgerResponse | HourBankLedgerEntry[]>(
      `${BASE}/contracts/${encodeURIComponent(contractId)}/ledger`,
    );
    if (Array.isArray(res)) {
      return { contractId, availableMinutes: 0, entries: res };
    }
    return {
      contractId: res?.contractId ?? contractId,
      availableMinutes: res?.availableMinutes ?? 0,
      entries: Array.isArray(res?.entries) ? res.entries : [],
    };
  },

  listClosings: (params?: { clientId?: string; contractId?: string; year?: number; month?: number }) =>
    api.get<WorklogClosing[]>(`${BASE}/closings`, {
      clientId: params?.clientId,
      contractId: params?.contractId,
      year: params?.year,
      month: params?.month,
    }),

  previewClosing: (contractId: string, year: number, month: number) =>
    api.post<WorklogClosing>(`${BASE}/closings/preview`, { contractId, year, month }),

  reviewWorklog: (worklogId: string, body: ReviewWorklogRequest) =>
    api.patch<void>(`${BASE}/worklogs/${encodeURIComponent(worklogId)}/review`, body),

  createAndLockClosing: (contractId: string, year: number, month: number) =>
    api.post<WorklogClosing>(`${BASE}/closings/lock`, { contractId, year, month }),

  reopenClosing: (closingId: string, reason: string) =>
    api.post<WorklogClosing>(`${BASE}/closings/${encodeURIComponent(closingId)}/reopen`, { reason }),

  downloadExport: async (closingId: string, format: "pdf" | "csv"): Promise<{ blob: Blob; fileName: string }> => {
    const url = `${BASE}/closings/${encodeURIComponent(closingId)}/export?format=${format}`;
    const response = await apiFetchResponse(url, { method: "GET", timeoutMs: 0 });
    if (!response.ok) {
      const message = await parseErrorMessage(response);
      throw new ApiError(response.status, message);
    }
    const blob = await response.blob();
    const disposition = response.headers.get("content-disposition") ?? "";
    const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
    const quotedMatch = disposition.match(/filename="([^"]+)"/i);
    let fileName = `fechamento-${closingId.slice(0, 8)}.${format}`;
    if (utf8Match?.[1]) {
      try {
        fileName = decodeURIComponent(utf8Match[1]);
      } catch {
        fileName = utf8Match[1];
      }
    } else if (quotedMatch?.[1]) {
      fileName = quotedMatch[1];
    }
    return { blob, fileName };
  },
};
