import { describe, expect, it, vi, beforeEach } from "vitest";
import { billingApi } from "./billing";

const apiGetMock = vi.fn();
const apiFetchResponseMock = vi.fn();

vi.mock("./client", () => ({
  api: {
    get: (...args: unknown[]) => apiGetMock(...args),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    del: vi.fn(),
  },
  apiFetchResponse: (...args: unknown[]) => apiFetchResponseMock(...args),
  ApiError: class ApiError extends Error {
    constructor(public status: number, message: string) {
      super(message);
    }
  },
  parseErrorMessage: async () => "erro",
}));

describe("billingApi contracts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("unwraps { contractId, availableMinutes, entries } from listLedger", async () => {
    apiGetMock.mockResolvedValue({
      contractId: "ctr-1",
      availableMinutes: 180,
      entries: [
        {
          id: "led-1",
          contractId: "ctr-1",
          entryType: "CreditRollover",
          minutesDelta: 180,
          remainingMinutes: 180,
          createdAt: "2026-12-01T00:00:00Z",
        },
      ],
    });

    const result = await billingApi.listLedger("ctr-1");
    expect(result.availableMinutes).toBe(180);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].id).toBe("led-1");
  });

  it("downloads export via authenticated apiFetchResponse as Blob", async () => {
    const fakeBlob = new Blob(["csv-content"], { type: "text/csv" });
    apiFetchResponseMock.mockResolvedValue({
      ok: true,
      blob: async () => fakeBlob,
      headers: new Headers({
        "content-disposition": 'attachment; filename="fechamento-2026-12.csv"',
      }),
    });

    const result = await billingApi.downloadExport("cls-123", "csv");
    expect(apiFetchResponseMock).toHaveBeenCalledWith(
      "/api/v1/billing/closings/cls-123/export?format=csv",
      { method: "GET", timeoutMs: 0 },
    );
    expect(result.fileName).toBe("fechamento-2026-12.csv");
    expect(result.blob).toBe(fakeBlob);
  });
});
