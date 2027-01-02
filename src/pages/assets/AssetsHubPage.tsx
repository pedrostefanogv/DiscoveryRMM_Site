import { useState } from "react";
import { Link } from "react-router-dom";
import { Button, Icon, PageHeader, Select } from "@/components/ui";
import { useClients } from "@/hooks/useClients";
import { ensureArray } from "@/utils/ensureArray";
import { ClientAssetsTab } from "@/components/assets/ClientAssetsTab";

export default function AssetsHubPage() {
  const [clientId, setClientId] = useState("");
  const clients = useClients();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ativos (CMDB)"
        description="Visão centralizada de ativos não-gerenciados, licenças, domínios, certificados SSL e etiquetas QR."
      >
        <div className="w-56">
          <Select
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            options={[
              { value: "", label: "Todos os clientes" },
              ...ensureArray<{ id: string; name: string }>(clients.data).map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
        </div>
        <Link to="/assets/scan">
          <Button variant="secondary">
            <Icon name="qr_code_scanner" className="h-4 w-4" />
            Ler QR Code
          </Button>
        </Link>
      </PageHeader>

      <ClientAssetsTab clientId={clientId || undefined} />
    </div>
  );
}
