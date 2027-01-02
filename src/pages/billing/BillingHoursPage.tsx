import { useState } from "react";
import { Card, EmptyState, PageHeader, Select } from "@/components/ui";
import { useClients } from "@/hooks/useClients";
import { ensureArray } from "@/utils/ensureArray";
import { ClientContractHoursTab } from "@/components/billing/ClientContractHoursTab";

export default function BillingHoursPage() {
  const [clientId, setClientId] = useState("");
  const clients = useClients();
  const clientList = ensureArray<{ id: string; name: string }>(clients.data);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Contratos & Horas (Mini-PSA)"
        description="Franquias mensais, banco de horas (rollover), pacotes avulsos e fechamento imutável com PDF/CSV."
      >
        <div className="w-64">
          <Select
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            options={[
              { value: "", label: "Selecione um cliente..." },
              ...clientList.map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
        </div>
      </PageHeader>

      {clientId ? (
        <ClientContractHoursTab clientId={clientId} />
      ) : (
        <Card>
          <EmptyState
            icon="attach_money"
            title="Selecione um cliente"
            description="Escolha um cliente acima para gerenciar contratos, pacotes pré-pagos e fechamento mensal."
          />
        </Card>
      )}
    </div>
  );
}
