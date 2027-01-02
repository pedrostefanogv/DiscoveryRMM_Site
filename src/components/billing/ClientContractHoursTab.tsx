import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorDisplay,
  HelpHint,
  Icon,
  Input,
  Loading,
  MetricBar,
  Modal,
  Select,
  StatCard,
  type Column,
} from "@/components/ui";
import { useAuthorization } from "@/auth/authorization";
import { billingApi } from "@/api/billing";
import type {
  ClientContract,
  ClientHourPack,
  HourBankLedgerEntry,
  UpsertClientContractRequest,
  WorklogClosing,
  WorklogClosingItem,
  WorklogRateType,
} from "@/api/billing";
import {
  useClientContracts,
  useClientHourPacks,
  useClosingPreview,
  useCreateClientContract,
  useCreateClientHourPack,
  useHourBankLedger,
  useLockClosing,
  useReopenClosing,
  useReviewWorklog,
  useUpdateClientContract,
  useWorklogClosings,
} from "@/hooks/useBilling";
import { ensureArray } from "@/utils/ensureArray";
import { formatDate } from "@/utils/format";

function formatHours(minutes: number): string {
  const h = Math.floor(Math.abs(minutes) / 60);
  const m = Math.abs(minutes) % 60;
  const sign = minutes < 0 ? "-" : "";
  return `${sign}${h}h${String(m).padStart(2, "0")}`;
}

function formatMoney(amount: number, currency: "BRL" | "USD" = "BRL"): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency,
  }).format(amount || 0);
}

const RATE_TYPE_LABELS: Record<WorklogRateType, string> = {
  Normal: "Normal (1.0x)",
  AfterHours: "Fora do horário",
  Emergency: "Plantão / Emergência",
};

interface ClientContractHoursTabProps {
  clientId: string;
}

export function ClientContractHoursTab({ clientId }: ClientContractHoursTabProps) {
  const nowDate = new Date();
  const [periodYear, setPeriodYear] = useState(nowDate.getFullYear());
  const [periodMonth, setPeriodMonth] = useState(nowDate.getMonth() + 1);
  const [subTab, setSubTab] = useState<"closing" | "contracts" | "packs" | "ledger">("closing");

  const [contractModalOpen, setContractModalOpen] = useState(false);
  const [editingContract, setEditingContract] = useState<ClientContract | null>(null);
  const [contractForm, setContractForm] = useState<UpsertClientContractRequest>({
    clientId,
    name: "Contrato Mensal MSP",
    currency: "BRL",
    billingCycleDay: 1,
    includedMinutesPerMonth: 600,
    monthlyRetainerAmount: 2500,
    overageHourlyRate: 180,
    afterHoursMultiplier: 1.5,
    emergencyMultiplier: 2.0,
    separateEmergencyBilling: false,
    emergencyHourlyRate: null,
    rolloverEnabled: true,
    rolloverMaxMinutes: 300,
    rolloverExpiryMonths: 3,
    isActive: true,
  });

  const [packModalOpen, setPackModalOpen] = useState(false);
  const [packName, setPackName] = useState("");
  const [packHours, setPackHours] = useState("4");
  const [packPrice, setPackPrice] = useState("680");
  const [packExpires, setPackExpires] = useState("");

  const [lockConfirmOpen, setLockConfirmOpen] = useState(false);
  const [reopenModalOpen, setReopenModalOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState("");
  const [downloadingFormat, setDownloadingFormat] = useState<"pdf" | "csv" | null>(null);

  const { hasAnyPermission } = useAuthorization();
  const canEdit = hasAnyPermission(["Billing.Edit", "billing.*", "admin.*"]);
  const canDelete = hasAnyPermission(["Billing.Delete", "billing.*", "admin.*"]);

  const contractsQuery = useClientContracts(clientId);
  const contracts = useMemo(() => ensureArray<ClientContract>(contractsQuery.data), [contractsQuery.data]);
  const activeContract = contracts.find((c) => c.isActive) ?? contracts[0];

  const packsQuery = useClientHourPacks(clientId, activeContract?.id);
  const ledgerQuery = useHourBankLedger(activeContract?.id);
  const closingsQuery = useWorklogClosings({
    clientId,
    contractId: activeContract?.id,
    year: periodYear,
    month: periodMonth,
  });
  const previewQuery = useClosingPreview(activeContract?.id, periodYear, periodMonth);

  const createContract = useCreateClientContract();
  const updateContract = useUpdateClientContract();
  const createPack = useCreateClientHourPack();
  const reviewWorklog = useReviewWorklog();
  const lockClosing = useLockClosing();
  const reopenClosing = useReopenClosing();

  const closedForPeriod = useMemo(
    () =>
      ensureArray<WorklogClosing>(closingsQuery.data).find(
        (c) => c.periodYear === periodYear && c.periodMonth === periodMonth && c.status === "Closed",
      ),
    [closingsQuery.data, periodYear, periodMonth],
  );

  const closing = closedForPeriod ?? previewQuery.data;
  const isLocked = closing?.status === "Closed";
  const packs = useMemo(() => ensureArray<ClientHourPack>(packsQuery.data), [packsQuery.data]);
  const ledgerData = ledgerQuery.data;
  const ledger = useMemo<HourBankLedgerEntry[]>(() => {
    if (!ledgerData) return [];
    if (Array.isArray(ledgerData)) return ledgerData;
    return Array.isArray(ledgerData.entries) ? ledgerData.entries : [];
  }, [ledgerData]);
  const availableBankMinutes =
    ledgerData && !Array.isArray(ledgerData) ? ledgerData.availableMinutes : undefined;

  const includedPct = useMemo(() => {
    if (!closing || !activeContract || activeContract.includedMinutesPerMonth <= 0) return 0;
    return Math.min(
      100,
      Math.round((closing.includedConsumedMinutes / activeContract.includedMinutesPerMonth) * 100),
    );
  }, [closing, activeContract]);

  const openCreateContract = () => {
    setEditingContract(null);
    setContractForm({
      clientId,
      name: "Contrato Mensal MSP",
      currency: "BRL",
      billingCycleDay: 1,
      includedMinutesPerMonth: 600,
      monthlyRetainerAmount: 2500,
      overageHourlyRate: 180,
      afterHoursMultiplier: 1.5,
      emergencyMultiplier: 2.0,
      separateEmergencyBilling: false,
      emergencyHourlyRate: null,
      rolloverEnabled: true,
      rolloverMaxMinutes: 300,
      rolloverExpiryMonths: 3,
      isActive: true,
    });
    setContractModalOpen(true);
  };

  const openEditContract = (c: ClientContract) => {
    setEditingContract(c);
    setContractForm({
      clientId: c.clientId,
      name: c.name,
      currency: c.currency,
      billingCycleDay: c.billingCycleDay,
      includedMinutesPerMonth: c.includedMinutesPerMonth,
      monthlyRetainerAmount: c.monthlyRetainerAmount,
      overageHourlyRate: c.overageHourlyRate,
      afterHoursMultiplier: c.afterHoursMultiplier,
      emergencyMultiplier: c.emergencyMultiplier,
      separateEmergencyBilling: c.separateEmergencyBilling,
      emergencyHourlyRate: c.emergencyHourlyRate ?? null,
      rolloverEnabled: c.rolloverEnabled,
      rolloverMaxMinutes: c.rolloverMaxMinutes,
      rolloverExpiryMonths: c.rolloverExpiryMonths,
      isActive: c.isActive,
    });
    setContractModalOpen(true);
  };

  const handleSaveContract = async () => {
    if (!contractForm.name.trim()) {
      toast.error("Informe o nome do contrato.");
      return;
    }
    try {
      if (editingContract) {
        await updateContract.mutateAsync({ id: editingContract.id, body: contractForm });
        toast.success("Contrato atualizado.");
      } else {
        await createContract.mutateAsync(contractForm);
        toast.success("Contrato criado.");
      }
      setContractModalOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar contrato.");
    }
  };

  const handleCreatePack = async () => {
    if (!packName.trim()) {
      toast.error("Informe o nome do pacote.");
      return;
    }
    try {
      await createPack.mutateAsync({
        clientId,
        contractId: activeContract?.id ?? null,
        name: packName.trim(),
        purchasedMinutes: Math.max(1, Math.round(Number(packHours) * 60)),
        unitPriceAmount: Number(packPrice) || 0,
        expiresAt: packExpires || null,
      });
      toast.success("Pacote pré-pago adicionado.");
      setPackModalOpen(false);
      setPackName("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao adicionar pacote.");
    }
  };

  const handleReviewItem = async (
    item: WorklogClosingItem,
    patch: { isBillable?: boolean; rateType?: WorklogRateType; minutes?: number },
  ) => {
    try {
      await reviewWorklog.mutateAsync({ worklogId: item.worklogId, body: patch });
      toast.success("Lançamento atualizado.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar lançamento.");
    }
  };

  const handleConfirmLock = async () => {
    if (!activeContract) return;
    try {
      await lockClosing.mutateAsync({
        contractId: activeContract.id,
        year: periodYear,
        month: periodMonth,
      });
      toast.success("Competência fechada e travada (SHA-256)!");
      setLockConfirmOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao travar competência.");
    }
  };

  const handleConfirmReopen = async () => {
    if (!closing?.id || !reopenReason.trim()) {
      toast.error("Informe o motivo para reabrir a competência.");
      return;
    }
    try {
      await reopenClosing.mutateAsync({
        closingId: closing.id,
        reason: reopenReason.trim(),
      });
      toast.success("Competência reaberta com sucesso.");
      setReopenModalOpen(false);
      setReopenReason("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao reabrir competência.");
    }
  };

  const handleDownloadExport = async (format: "pdf" | "csv") => {
    if (!isLocked || !closing?.id) return;
    setDownloadingFormat(format);
    try {
      const { blob, fileName } = await billingApi.downloadExport(closing.id, format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Erro ao exportar ${format.toUpperCase()}.`);
    } finally {
      setDownloadingFormat(null);
    }
  };

  const itemColumns: Column<WorklogClosingItem>[] = [
    {
      key: "ticket",
      header: "Chamado / Técnico",
      render: (item) => (
        <div>
          <div className="text-sm font-medium text-foreground">
            {item.ticketNumber ? `#${item.ticketNumber} · ` : ""}
            {item.ticketTitle || "Sem título"}
          </div>
          <div className="text-xs text-muted">
            {item.technicianName || "—"} · {formatDate(item.workDate)}
          </div>
        </div>
      ),
    },
    {
      key: "minutes",
      header: "Tempo",
      render: (item) =>
        canEdit && !isLocked ? (
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              min={1}
              aria-label={`Minutos ${item.ticketNumber ?? item.worklogId}`}
              defaultValue={item.minutes}
              onBlur={(e) => {
                const nextMinutes = Math.max(1, Number(e.target.value) || item.minutes);
                if (nextMinutes !== item.minutes) {
                  void handleReviewItem(item, { minutes: nextMinutes });
                }
              }}
              className="w-16 rounded-lg border border-border bg-surface-light px-2 py-1 text-xs tabular-nums text-foreground"
            />
            <span className="font-mono text-[11px] text-muted">
              min → <strong>{formatHours(item.weightedMinutes)}</strong>
            </span>
          </div>
        ) : (
          <span className="font-mono text-xs tabular-nums text-foreground">
            {formatHours(item.minutes)} → <strong>{formatHours(item.weightedMinutes)}</strong>
          </span>
        ),
    },
    {
      key: "rateType",
      header: "Tipo de Hora",
      render: (item) =>
        canEdit && !isLocked ? (
          <Select
            value={item.rateType}
            onChange={(e) =>
              handleReviewItem(item, { rateType: e.target.value as WorklogRateType })
            }
            options={[
              { value: "Normal", label: "Normal (1.0x)" },
              { value: "AfterHours", label: "Fora do horário" },
              { value: "Emergency", label: "Plantão" },
            ]}
          />
        ) : (
          <Badge color={item.rateType === "Emergency" ? "danger" : item.rateType === "AfterHours" ? "warning" : "slate"}>
            {RATE_TYPE_LABELS[item.rateType]}
          </Badge>
        ),
    },
    {
      key: "billable",
      header: "Faturável",
      render: (item) =>
        canEdit && !isLocked ? (
          <input
            type="checkbox"
            aria-label={`Faturável ${item.ticketNumber ?? item.worklogId}`}
            checked={item.isBillable}
            onChange={(e) => handleReviewItem(item, { isBillable: e.target.checked })}
          />
        ) : (
          <Badge color={item.isBillable ? "success" : "slate"}>
            {item.isBillable ? "Sim" : "Não"}
          </Badge>
        ),
    },
  ];

  if (contractsQuery.isLoading) return <Loading />;
  if (contractsQuery.isError) {
    return (
      <ErrorDisplay
        message="Erro ao carregar contratos."
        onRetry={() => contractsQuery.refetch()}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-border bg-surface p-1">
          {(
            [
              { id: "closing", label: "Fechamento Mensal" },
              { id: "contracts", label: `Contratos (${contracts.length})` },
              { id: "packs", label: `Pacotes Avulsos (${packs.length})` },
              { id: "ledger", label: "Banco de Horas" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                subTab === t.id ? "bg-primary text-white" : "text-muted hover:text-foreground"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {canEdit && (
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => setPackModalOpen(true)}>
              + Pacote Avulso
            </Button>
            <Button size="sm" variant="primary" onClick={openCreateContract}>
              + Novo Contrato
            </Button>
          </div>
        )}
      </div>

      {!activeContract ? (
        <Card>
          <EmptyState
            icon="attach_money"
            title="Nenhum contrato cadastrado"
            description="Configure a franquia mensal, rollover, pacotes pré-pagos e multiplicador de plantão."
            action={canEdit ? { label: "Criar Contrato", onClick: openCreateContract } : undefined}
          />
        </Card>
      ) : subTab === "closing" ? (
        <div className="space-y-4">
          <Card>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex items-end gap-2">
                <div className="w-28">
                  <Select
                    label="Mês"
                    value={String(periodMonth)}
                    onChange={(e) => setPeriodMonth(Number(e.target.value))}
                    options={Array.from({ length: 12 }, (_, i) => ({
                      value: String(i + 1),
                      label: String(i + 1).padStart(2, "0"),
                    }))}
                  />
                </div>
                <div className="w-28">
                  <Input
                    label="Ano"
                    type="number"
                    value={String(periodYear)}
                    onChange={(e) => setPeriodYear(Number(e.target.value) || nowDate.getFullYear())}
                  />
                </div>
                {closing && (
                  <Badge color={isLocked ? "success" : "warning"}>
                    {isLocked ? "Competência Travada (Imutável)" : "Prévia (Rascunho)"}
                  </Badge>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isLocked && closing?.id && (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={downloadingFormat === "pdf"}
                      onClick={() => void handleDownloadExport("pdf")}
                    >
                      <Icon name="download" className="h-4 w-4" />
                      PDF
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={downloadingFormat === "csv"}
                      onClick={() => void handleDownloadExport("csv")}
                    >
                      <Icon name="download" className="h-4 w-4" />
                      CSV
                    </Button>
                    {canDelete && (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => {
                          setReopenReason("");
                          setReopenModalOpen(true);
                        }}
                      >
                        Reabrir Competência
                      </Button>
                    )}
                  </>
                )}
                {canEdit && !isLocked && closing && (
                  <Button size="sm" variant="primary" onClick={() => setLockConfirmOpen(true)}>
                    <Icon name="lock" className="h-4 w-4" />
                    Fechar e Travar Competência
                  </Button>
                )}
              </div>
            </div>
          </Card>

          {previewQuery.isLoading ? (
            <Loading />
          ) : closing ? (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatCard
                  label="Faturável (ponderado)"
                  value={formatHours(closing.weightedBillableMinutes)}
                  icon="schedule"
                />
                <StatCard
                  label="Banco / Pacotes"
                  value={`${formatHours(closing.bankConsumedMinutes)} / ${formatHours(closing.packConsumedMinutes)}`}
                  icon="layers"
                />
                <StatCard
                  label="Excedente"
                  value={formatHours(closing.overageMinutes)}
                  icon="warning"
                  tone={closing.overageMinutes > 0 ? "warning" : "success"}
                />
                <StatCard
                  label="Total Estimado"
                  value={formatMoney(closing.totalInvoiceAmount, closing.currency)}
                  icon="attach_money"
                  tone="primary"
                />
              </div>

              <Card>
                <CardHeader
                  title="Consumo da Franquia (FIFO)"
                  subtitle="Ordem: Banco de Horas → Franquia Mensal → Pacotes Avulsos → Excedente/Plantão."
                  action={
                    <HelpHint title="Ordem determinística & Imutabilidade" align="right">
                      <p><strong>FIFO:</strong> consome primeiro o saldo de rollover mais próximo do vencimento, depois a franquia mensal, pacotes avulsos e por fim excedente.</p>
                      <p><strong>SHA-256:</strong> ao travar a competência, um hash imutável é gravado e os worklogs ficam bloqueados contra edição/exclusão (409).</p>
                    </HelpHint>
                  }
                />
                <MetricBar
                  label={`Franquia consumida (${formatHours(closing.includedConsumedMinutes)} / ${formatHours(activeContract.includedMinutesPerMonth)})`}
                  value={includedPct}
                  color={closing.overageMinutes > 0 ? "danger" : includedPct >= 85 ? "warning" : "success"}
                />
                {closing.snapshotSha256 && (
                  <p className="mt-3 font-mono text-[11px] text-muted break-all">
                    SHA-256 Snapshot: {closing.snapshotSha256}
                  </p>
                )}
              </Card>

              <Card>
                <CardHeader
                  title="Lançamentos da Competência (Worklogs)"
                  subtitle={
                    isLocked
                      ? "Competência travada — lançamentos protegidos contra alteração (409 Conflict)."
                      : "Revise faturamento e classificação de hora antes de travar."
                  }
                />
                <DataTable
                  data={ensureArray<WorklogClosingItem>(closing.items)}
                  columns={itemColumns}
                  keyExtractor={(i) => i.worklogId}
                />
              </Card>
            </>
          ) : (
            <Card>
              <EmptyState icon="schedule" title="Sem lançamentos para a competência" />
            </Card>
          )}
        </div>
      ) : subTab === "contracts" ? (
        <div className="space-y-3">
          {contracts.map((c) => (
            <Card key={c.id}>
              <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-foreground">{c.name}</span>
                    <Badge color={c.isActive ? "success" : "slate"}>
                      {c.isActive ? "Ativo" : "Inativo"}
                    </Badge>
                  </div>
                  <div className="text-xs text-muted">
                    Franquia: {formatHours(c.includedMinutesPerMonth)}/mês · Mensalidade:{" "}
                    {formatMoney(c.monthlyRetainerAmount, c.currency)} · Excedente:{" "}
                    {formatMoney(c.overageHourlyRate, c.currency)}/h · Plantão:{" "}
                    {c.emergencyMultiplier}x
                    {c.rolloverEnabled
                      ? ` · Rollover até ${formatHours(c.rolloverMaxMinutes)} (${c.rolloverExpiryMonths}m)`
                      : ""}
                  </div>
                </div>
                {canEdit && (
                  <Button size="sm" variant="secondary" onClick={() => openEditContract(c)}>
                    Editar
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      ) : subTab === "packs" ? (
        <Card>
          <CardHeader title="Pacotes Avulsos Pré-Pagos" />
          {packs.length === 0 ? (
            <EmptyState icon="layers" title="Nenhum pacote avulso cadastrado" />
          ) : (
            <DataTable
              data={packs}
              keyExtractor={(p) => p.id}
              columns={[
                { key: "name", header: "Pacote", render: (p) => p.name },
                {
                  key: "balance",
                  header: "Saldo / Total",
                  render: (p) => `${formatHours(p.remainingMinutes)} / ${formatHours(p.purchasedMinutes)}`,
                },
                {
                  key: "price",
                  header: "Valor",
                  render: (p) => formatMoney(p.unitPriceAmount, activeContract.currency),
                },
                {
                  key: "expires",
                  header: "Validade",
                  render: (p) => (p.expiresAt ? formatDate(p.expiresAt) : "Sem validade"),
                },
              ]}
            />
          )}
        </Card>
      ) : (
        <Card>
          <CardHeader
            title="Extrato do Banco de Horas (Rollover)"
            subtitle={
              availableBankMinutes != null
                ? `Saldo disponível válido: ${formatHours(availableBankMinutes)}`
                : undefined
            }
          />
          {ledger.length === 0 ? (
            <EmptyState icon="history" title="Sem movimentações no banco de horas" />
          ) : (
            <DataTable
              data={ledger}
              keyExtractor={(l) => l.id}
              columns={[
                { key: "type", header: "Evento", render: (l) => <Badge color="primary">{l.entryType}</Badge> },
                {
                  key: "delta",
                  header: "Delta",
                  render: (l) => (
                    <span className={l.minutesDelta >= 0 ? "text-success" : "text-danger"}>
                      {formatHours(l.minutesDelta)}
                    </span>
                  ),
                },
                { key: "reason", header: "Motivo", render: (l) => l.reason || "—" },
                { key: "createdAt", header: "Data", render: (l) => formatDate(l.createdAt) },
              ]}
            />
          )}
        </Card>
      )}

      <Modal
        open={contractModalOpen}
        onClose={() => setContractModalOpen(false)}
        title={editingContract ? `Editar Contrato: ${editingContract.name}` : "Novo Contrato"}
        maxWidth="max-w-2xl"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setContractModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" onClick={handleSaveContract}>
              Salvar Contrato
            </Button>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Input
            label="Nome do Contrato"
            value={contractForm.name}
            onChange={(e) => setContractForm((p) => ({ ...p, name: e.target.value }))}
          />
          <Select
            label="Moeda"
            value={contractForm.currency}
            onChange={(e) =>
              setContractForm((p) => ({ ...p, currency: e.target.value as "BRL" | "USD" }))
            }
            options={[
              { value: "BRL", label: "BRL (R$)" },
              { value: "USD", label: "USD ($)" },
            ]}
          />
          <div className="space-y-1">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-medium text-muted-foreground">Franquia mensal (horas)</span>
              <HelpHint title="Retainer / Franquia">
                <p>Horas incluídas na mensalidade fixa antes de consumir pacotes avulsos ou gerar excedente.</p>
              </HelpHint>
            </div>
            <Input
              type="number"
              value={String(Math.round(contractForm.includedMinutesPerMonth / 60))}
              onChange={(e) =>
                setContractForm((p) => ({
                  ...p,
                  includedMinutesPerMonth: (Number(e.target.value) || 0) * 60,
                }))
              }
            />
          </div>
          <Input
            label="Mensalidade (Retainer)"
            type="number"
            value={String(contractForm.monthlyRetainerAmount)}
            onChange={(e) =>
              setContractForm((p) => ({
                ...p,
                monthlyRetainerAmount: Number(e.target.value) || 0,
              }))
            }
          />
          <Input
            label="Valor hora excedente"
            type="number"
            value={String(contractForm.overageHourlyRate)}
            onChange={(e) =>
              setContractForm((p) => ({
                ...p,
                overageHourlyRate: Number(e.target.value) || 0,
              }))
            }
          />
          <div className="space-y-1">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-medium text-muted-foreground">Multiplicador plantão</span>
              <HelpHint title="Plantão / Emergência" align="right">
                <p>Fator aplicado aos minutos classificados como <strong>Emergency</strong> (ex.: 2.0x = cada 1h consome 2h ponderadas).</p>
              </HelpHint>
            </div>
            <Input
              type="number"
              step="0.1"
              value={String(contractForm.emergencyMultiplier)}
              onChange={(e) =>
                setContractForm((p) => ({
                  ...p,
                  emergencyMultiplier: Number(e.target.value) || 2,
                }))
              }
            />
          </div>
          <label className="col-span-full flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={contractForm.rolloverEnabled}
              onChange={(e) =>
                setContractForm((p) => ({ ...p, rolloverEnabled: e.target.checked }))
              }
            />
            <span>Habilitar banco de horas (rollover de saldo não usado)</span>
            <HelpHint title="Rollover (Banco de Horas)">
              <p>Transfere horas não utilizadas da franquia para o próximo mês, respeitando o teto acumulado e a validade em meses.</p>
            </HelpHint>
          </label>
          {contractForm.rolloverEnabled && (
            <>
              <Input
                label="Teto rollover (horas)"
                type="number"
                value={String(Math.round(contractForm.rolloverMaxMinutes / 60))}
                onChange={(e) =>
                  setContractForm((p) => ({
                    ...p,
                    rolloverMaxMinutes: (Number(e.target.value) || 0) * 60,
                  }))
                }
              />
              <Input
                label="Validade rollover (meses)"
                type="number"
                value={String(contractForm.rolloverExpiryMonths)}
                onChange={(e) =>
                  setContractForm((p) => ({
                    ...p,
                    rolloverExpiryMonths: Number(e.target.value) || 3,
                  }))
                }
              />
            </>
          )}
        </div>
      </Modal>

      <Modal
        open={packModalOpen}
        onClose={() => setPackModalOpen(false)}
        title="Novo Pacote Avulso Pré-Pago"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPackModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" onClick={handleCreatePack}>
              Adicionar Pacote
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Input
            label="Nome do Pacote"
            value={packName}
            onChange={(e) => setPackName(e.target.value)}
            placeholder="Ex.: Pacote 4h Projeto Firewall"
          />
          <Input
            label="Horas incluídas"
            type="number"
            value={packHours}
            onChange={(e) => setPackHours(e.target.value)}
          />
          <Input
            label="Valor do pacote"
            type="number"
            value={packPrice}
            onChange={(e) => setPackPrice(e.target.value)}
          />
          <Input
            label="Validade (opcional)"
            type="date"
            value={packExpires}
            onChange={(e) => setPackExpires(e.target.value)}
          />
        </div>
      </Modal>

      <ConfirmDialog
        open={lockConfirmOpen}
        onClose={() => setLockConfirmOpen(false)}
        onConfirm={handleConfirmLock}
        title="Fechar e Travar Competência"
        message={`Após travar ${String(periodMonth).padStart(2, "0")}/${periodYear}, nenhum lançamento de horas poderá ser editado ou excluído e um snapshot SHA-256 imutável será gravado. Deseja continuar?`}
        confirmLabel="Confirmar Travamento"
      />

      <Modal
        open={reopenModalOpen}
        onClose={() => setReopenModalOpen(false)}
        title="Reabrir Competência Travada"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setReopenModalOpen(false)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              loading={reopenClosing.isPending}
              onClick={() => void handleConfirmReopen()}
            >
              Confirmar Reabertura
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-muted">
            A reabertura estornará deduções de banco de horas, créditos de rollover e pacotes
            associados a esta competência.
          </p>
          <Input
            label="Motivo obrigatório para auditoria"
            value={reopenReason}
            onChange={(e) => setReopenReason(e.target.value)}
            placeholder="Descreva a justificativa..."
          />
        </div>
      </Modal>
    </div>
  );
}
