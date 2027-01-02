import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  billingApi,
  type CreateClientHourPackRequest,
  type ReviewWorklogRequest,
  type UpsertClientContractRequest,
} from "@/api/billing";

const KEYS = {
  all: ["billing"] as const,
  contracts: (clientId?: string) => [...KEYS.all, "contracts", clientId ?? null] as const,
  packs: (clientId?: string, contractId?: string) =>
    [...KEYS.all, "packs", clientId ?? null, contractId ?? null] as const,
  ledger: (contractId: string) => [...KEYS.all, "ledger", contractId] as const,
  closings: (clientId?: string, contractId?: string, year?: number, month?: number) =>
    [...KEYS.all, "closings", clientId ?? null, contractId ?? null, year ?? null, month ?? null] as const,
  preview: (contractId: string, year: number, month: number) =>
    [...KEYS.all, "preview", contractId, year, month] as const,
};

export function useClientContracts(clientId?: string) {
  return useQuery({
    queryKey: KEYS.contracts(clientId),
    queryFn: () => billingApi.listContracts(clientId),
  });
}

export function useCreateClientContract() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpsertClientContractRequest) => billingApi.createContract(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function useUpdateClientContract() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<UpsertClientContractRequest> }) =>
      billingApi.updateContract(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function useClientHourPacks(clientId?: string, contractId?: string) {
  return useQuery({
    queryKey: KEYS.packs(clientId, contractId),
    queryFn: () => billingApi.listHourPacks(clientId, contractId),
  });
}

export function useCreateClientHourPack() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateClientHourPackRequest) => billingApi.createHourPack(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function useHourBankLedger(contractId?: string) {
  return useQuery({
    queryKey: KEYS.ledger(contractId ?? ""),
    queryFn: () => billingApi.listLedger(contractId!),
    enabled: Boolean(contractId),
  });
}

export function useWorklogClosings(params?: {
  clientId?: string;
  contractId?: string;
  year?: number;
  month?: number;
}) {
  return useQuery({
    queryKey: KEYS.closings(params?.clientId, params?.contractId, params?.year, params?.month),
    queryFn: () => billingApi.listClosings(params),
  });
}

export function useClosingPreview(contractId?: string, year?: number, month?: number) {
  return useQuery({
    queryKey: KEYS.preview(contractId ?? "", year ?? 0, month ?? 0),
    queryFn: () => billingApi.previewClosing(contractId!, year!, month!),
    enabled: Boolean(contractId) && Boolean(year) && Boolean(month),
  });
}

export function useReviewWorklog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ worklogId, body }: { worklogId: string; body: ReviewWorklogRequest }) =>
      billingApi.reviewWorklog(worklogId, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function useLockClosing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: { contractId: string; year: number; month: number }) =>
      billingApi.createAndLockClosing(params.contractId, params.year, params.month),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function useReopenClosing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ closingId, reason }: { closingId: string; reason: string }) =>
      billingApi.reopenClosing(closingId, reason),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}
