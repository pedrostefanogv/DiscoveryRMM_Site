import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Badge, Button, EmptyState, Icon, Input, PageHeader, type MaterialSymbolName } from "@/components/ui";
import { getReportDatasetLabel } from "./reportConstants";
import type { ReportLayoutSummaryDefinition } from "@/api/types";

interface StarterTemplate {
  id: string;
  name: string;
  description: string;
  icon: MaterialSymbolName;
  category: string;
  datasets: string[];
  defaultFormat: "xlsx" | "csv" | "markdown" | "pdf";
  orientation: "portrait" | "landscape";
  groupBy?: string;
  summaries?: ReportLayoutSummaryDefinition[];
}

/**
 * Modelos iniciais (starters) mantidos 100% em memoria.
 * Nenhum registro e inserido no banco ate o usuario abrir e salvar no editor.
 */
const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    id: "qbr-executive",
    name: "Resumo Executivo QBR",
    description:
      "Visão consolidada para reuniões trimestrais com inventário de agentes, hardware, chamados e conformidade de patches.",
    icon: "speed",
    category: "Executivo",
    datasets: ["agents", "patchCompliance", "tickets"],
    defaultFormat: "pdf",
    orientation: "landscape",
    summaries: [{ label: "Total de agentes", aggregate: "count" }],
  },
  {
    id: "patches-reboot",
    name: "Patches & Reinício",
    description:
      "Conformidade de atualizações por agente com pendentes acionáveis, críticas, recusadas e sinalização de reinício pendente.",
    icon: "bolt",
    category: "Patches",
    datasets: ["patchCompliance", "windowsUpdates"],
    defaultFormat: "pdf",
    orientation: "landscape",
    summaries: [
      { label: "Total de dispositivos", aggregate: "count" },
      { label: "Pendentes", aggregate: "sum", field: "pendingCount" },
      { label: "Críticas", aggregate: "sum", field: "criticalCount" },
    ],
  },
  {
    id: "sla-csat",
    name: "SLA / CSAT",
    description:
      "Acompanhamento de cumprimento de SLA, tempo de primeira resposta, pausas e avaliação de satisfação dos chamados.",
    icon: "verified",
    category: "Suporte",
    datasets: ["tickets", "ticketCsat"],
    defaultFormat: "pdf",
    orientation: "landscape",
    summaries: [
      { label: "Total de chamados", aggregate: "count" },
      { label: "Nota média (CSAT)", aggregate: "avg", field: "rating" },
    ],
  },
  {
    id: "billable-hours",
    name: "Horas Faturáveis",
    description:
      "Apontamentos de tempo (worklogs) por cliente e técnico separando minutos faturáveis e não faturáveis.",
    icon: "schedule",
    category: "Financeiro",
    datasets: ["ticketWorklogs", "tickets"],
    defaultFormat: "xlsx",
    orientation: "landscape",
    summaries: [{ label: "Total de apontamentos", aggregate: "count" }],
  },
  {
    id: "ai-cost",
    name: "Custo de IA",
    description:
      "Consumo de tokens e estimativa de custo de recursos de IA agrupados por cliente, recurso ou modelo.",
    icon: "smart_toy",
    category: "Custos",
    datasets: ["aiCostUsage"],
    defaultFormat: "xlsx",
    orientation: "landscape",
    summaries: [{ label: "Registros de uso", aggregate: "count" }],
  },
  {
    id: "hardware-batteries",
    name: "Hardware & Baterias",
    description:
      "Inventário de hardware combinado com saúde, ciclos e capacidade das baterias dos notebooks da frota.",
    icon: "memory",
    category: "Inventário",
    datasets: ["agentHardware", "agentBatteries"],
    defaultFormat: "xlsx",
    orientation: "landscape",
    summaries: [{ label: "Total de equipamentos", aggregate: "count" }],
  },
  {
    id: "remote-sessions",
    name: "Acessos Remotos",
    description:
      "Auditoria de sessões de acesso remoto com operador, dispositivo, início, duração e vínculo com chamado.",
    icon: "desktop_windows",
    category: "Segurança",
    datasets: ["remoteSessions"],
    defaultFormat: "pdf",
    orientation: "landscape",
    summaries: [{ label: "Total de sessões", aggregate: "count" }],
  },
  {
    id: "sensors-overview",
    name: "Sensores",
    description:
      "Estado atual, severidade, métricas primárias e falhas consecutivas dos sensores monitorados em toda a frota.",
    icon: "sensors",
    category: "Monitoramento",
    datasets: ["agentSensors", "sensorRollups"],
    defaultFormat: "pdf",
    orientation: "landscape",
    summaries: [{ label: "Total de sensores", aggregate: "count" }],
  },
];

const CATEGORIES = ["Todos", ...Array.from(new Set(STARTER_TEMPLATES.map((t) => t.category)))];

export function ReportTemplateCatalog() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const clientId = searchParams.get("clientId") || undefined;
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("Todos");

  const filteredStarters = useMemo(() => {
    const query = search.trim().toLowerCase();
    return STARTER_TEMPLATES.filter((starter) => {
      if (selectedCategory !== "Todos" && starter.category !== selectedCategory) {
        return false;
      }
      if (!query) return true;
      const datasetLabels = starter.datasets.map((ds) => getReportDatasetLabel(ds)).join(" ");
      return [starter.name, starter.description, starter.category, datasetLabels]
        .join(" ")
        .toLowerCase()
        .includes(query);
    });
  }, [search, selectedCategory]);

  const buildNewPath = () =>
    `/reports/templates/new${clientId ? `?clientId=${encodeURIComponent(clientId)}` : ""}`;

  const handleUseStarter = (starter: StarterTemplate) => {
    navigate(buildNewPath(), {
      state: {
        starter: {
          name: starter.name,
          description: starter.description,
          datasets: starter.datasets,
          defaultFormat: starter.defaultFormat,
          orientation: starter.orientation,
          groupBy: starter.groupBy,
          summaries: starter.summaries,
        },
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader
          title="Modelos Iniciais"
          description="Parta de uma estrutura pronta em memória. Nada é salvo no banco até você confirmar no editor."
        />
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() =>
              navigate(`/reports/templates${clientId ? `?clientId=${encodeURIComponent(clientId)}` : ""}`)
            }
            variant="secondary"
          >
            <Icon name="arrow_back" className="h-4 w-4" />
            Voltar para Templates
          </Button>
          <Button onClick={() => navigate(buildNewPath())} variant="primary">
            <Icon name="add" className="h-4 w-4" />
            Criar do Zero
          </Button>
        </div>
      </div>

      <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-xs text-foreground">
        <div className="flex items-start gap-2">
          <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <p>
            Os modelos abaixo são rascunhos locais em memória (zero seed no banco). Clique em
            qualquer modelo para abrir o editor unificado já preenchido com fontes, formato e KPIs sugeridos.
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex-1 min-w-[220px]">
          <Input
            aria-label="Buscar modelos iniciais"
            placeholder="Buscar por nome, descrição, categoria ou dataset..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          {CATEGORIES.map((category) => (
            <button
              key={category}
              type="button"
              onClick={() => setSelectedCategory(category)}
              className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                selectedCategory === category
                  ? "bg-primary text-white"
                  : "border border-border bg-surface-light text-muted hover:text-foreground"
              }`}
            >
              {category}
            </button>
          ))}
        </div>
      </div>

      {filteredStarters.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface-light p-6">
          <EmptyState
            title="Nenhum modelo inicial encontrado"
            description="Tente limpar a busca ou escolher outra categoria."
            action={{
              label: "Limpar filtros",
              onClick: () => {
                setSearch("");
                setSelectedCategory("Todos");
              },
            }}
          />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filteredStarters.map((starter) => (
            <button
              key={starter.id}
              type="button"
              onClick={() => handleUseStarter(starter)}
              className="group flex flex-col rounded-xl border border-border bg-surface-light p-4 text-left transition-all hover:border-primary/40 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
            >
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-white">
                <Icon name={starter.icon} className="h-5 w-5" />
              </div>
              <div className="text-sm font-semibold text-foreground">{starter.name}</div>
              <div className="mt-1 flex-1 text-xs leading-relaxed text-muted">
                {starter.description}
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {starter.datasets.map((ds) => (
                  <span
                    key={ds}
                    className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary"
                  >
                    {getReportDatasetLabel(ds)}
                  </span>
                ))}
              </div>
              <div className="mt-3 flex items-center justify-between gap-2 pt-2 border-t border-border/60">
                <Badge color="slate">{starter.category}</Badge>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary">
                  Usar modelo
                  <Icon name="arrow_forward" className="h-3.5 w-3.5" />
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default ReportTemplateCatalog;
