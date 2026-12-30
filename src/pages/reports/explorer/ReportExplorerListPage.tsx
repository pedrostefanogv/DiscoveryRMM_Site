import { useNavigate } from "react-router-dom";
import { Button, Icon, PageHeader } from "@/components/ui";
import { SavedExplorersTable } from "./SavedExplorersTable";

export default function ReportExplorerListPage() {
  const navigate = useNavigate();

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <PageHeader
        title="Painéis TV"
        description="Painéis configurados para monitoramento contínuo em Wallboards/TVs. Clique com o botão direito em uma linha (ou em ⋮) para gerenciar."
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => navigate("/reports/displays")}>
            <Icon name="tv" className="h-4 w-4" />
            Telas / Wallboards
          </Button>
          <Button onClick={() => navigate("/reports/explorer")}>
            <Icon name="add" className="h-4 w-4" />
            Novo Painel TV
          </Button>
        </div>
      </PageHeader>

      <SavedExplorersTable kind="dashboard" />
    </div>
  );
}
