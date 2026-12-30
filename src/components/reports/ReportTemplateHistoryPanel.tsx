import { formatDateTime } from '@/utils/format';

import { Icon, Card, Badge, Loading } from "@/components/ui";
import { useReportTemplateHistory } from "@/hooks";
import { ReportFormat, ReportDatasetType, type ReportDatasetTypeValue, type ReportFormatValue } from "@/api/types";

const EVENT_LABELS = {
  Created: "Criado",
  Updated: "Atualizado",
  Deleted: "Excluído",
} as const;

const EVENT_COLORS = {
  Created: "success" as const,
  Updated: "primary" as const,
  Deleted: "danger" as const,
};

const FORMAT_LABELS: Record<ReportFormat, string> = {
  [ReportFormat.Xlsx]: "Excel",
  [ReportFormat.Csv]: "CSV",
  [ReportFormat.Markdown]: "Markdown",
  [ReportFormat.PdfV2]: "PDF (Servidor)",
};

const DATASET_LABELS: Record<ReportDatasetType, string> = {
  [ReportDatasetType.SoftwareInventory]: "Inventário de Software",
  [ReportDatasetType.Logs]: "Logs",
  [ReportDatasetType.ConfigurationAudit]: "Auditoria de Configuração",
  [ReportDatasetType.Tickets]: "Tickets",
  [ReportDatasetType.AgentHardware]: "Hardware de Agentes",
  [ReportDatasetType.AgentInventoryComposite]: "Inventário Composto",
  [ReportDatasetType.AgentLabels]: "Labels de Agentes",
  [ReportDatasetType.AutomaticLabelRules]: "Regras de Labels",
  [ReportDatasetType.AutomationExecutions]: "Execuções de Automação",
  [ReportDatasetType.AgentMonitoringEvents]: "Eventos de Monitoramento",
  [ReportDatasetType.AgentSensors]: "Sensores (estado e métricas)",
  [ReportDatasetType.AgentAlerts]: "Alertas Nativos ao Usuário",
  [ReportDatasetType.P2pTelemetry]: "Telemetria P2P",
  [ReportDatasetType.AgentDisks]: "Discos de Agentes",
  [ReportDatasetType.NetworkAdapters]: "Adaptadores de Rede",
  [ReportDatasetType.ListeningPorts]: "Portas em Escuta",
  [ReportDatasetType.Printers]: "Impressoras",
  [ReportDatasetType.SoftwareCatalog]: "Catálogo de Software (Global)",
  [ReportDatasetType.AutomationScripts]: "Scripts de Automação",
  [ReportDatasetType.AppPackages]: "Pacotes de Aplicativos (Global)",
  [ReportDatasetType.TicketActivity]: "Atividade de Chamados",
  [ReportDatasetType.TicketEscalations]: "Regras de Escalonamento",
  [ReportDatasetType.CustomFields]: "Campos Personalizados",
  [ReportDatasetType.KnowledgeBase]: "Base de Conhecimento",
  [ReportDatasetType.TicketAnswers]: "Respostas do Questionário",
  [ReportDatasetType.WindowsUpdates]: "Atualizações do SO",
  [ReportDatasetType.PatchCompliance]: "Conformidade de Patches",
  [ReportDatasetType.PatchApprovals]: "Aprovações de Patches",
  [ReportDatasetType.PatchApprovalAudit]: "Auditoria de Aprovações de Patches",
  [ReportDatasetType.Agents]: "Agentes (inventário e estado)",
};

function getDatasetLabel(datasetType: ReportDatasetTypeValue): string {
  if (typeof datasetType === "string") {
    const normalized = datasetType.trim();
    const lower = normalized.toLowerCase();
    const stringLabels: Record<string, string> = {
      softwareinventory: "Inventário de Software",
      "software-inventory": "Inventário de Software",
      logs: "Logs",
      configurationaudit: "Auditoria de Configuração",
      "configuration-audit": "Auditoria de Configuração",
      tickets: "Tickets",
      agenthardware: "Hardware de Agentes",
      "agent-hardware": "Hardware de Agentes",
      agentlabels: "Labels de Agentes",
      "agent-labels": "Labels de Agentes",
      automaticlabelrules: "Regras de Labels",
      "automatic-label-rules": "Regras de Labels",
      automationexecutions: "Execuções de Automação",
      "automation-executions": "Execuções de Automação",
      agentinventorycomposite: "Inventário Composto",
      "agent-inventory-composite": "Inventário Composto",
      agentmonitoringevents: "Eventos de Monitoramento",
      "agent-monitoring-events": "Eventos de Monitoramento",
      agentsensors: "Sensores (estado e métricas)",
      "agent-sensors": "Sensores (estado e métricas)",
      agentalerts: "Alertas de Agentes",
      "agent-alerts": "Alertas de Agentes",
      p2ptelemetry: "Telemetria P2P",
      "p2p-telemetry": "Telemetria P2P",
      agentdisks: "Discos de Agentes",
      "agent-disks": "Discos de Agentes",
      networkadapters: "Adaptadores de Rede",
      "network-adapters": "Adaptadores de Rede",
      listeningports: "Portas em Escuta",
      "listening-ports": "Portas em Escuta",
      printers: "Impressoras",
      softwarecatalog: "Catálogo de Software",
      "software-catalog": "Catálogo de Software",
      automationscripts: "Scripts de Automação",
      "automation-scripts": "Scripts de Automação",
      apppackages: "Pacotes de Aplicativos",
      "app-packages": "Pacotes de Aplicativos",
      ticketactivity: "Atividade de Chamados",
      "ticket-activity": "Atividade de Chamados",
      ticketescalations: "Regras de Escalonamento",
      "ticket-escalations": "Regras de Escalonamento",
      customfields: "Campos Personalizados",
      "custom-fields": "Campos Personalizados",
      knowledgebase: "Base de Conhecimento",
      "knowledge-base": "Base de Conhecimento",
      windowsupdates: "Atualizações do Windows",
      "windows-updates": "Atualizações do Windows",
      patchcompliance: "Conformidade de Patches",
      "patch-compliance": "Conformidade de Patches",
      patchapprovals: "Aprovações de Patches",
      "patch-approvals": "Aprovações de Patches",
      patchapprovalaudit: "Auditoria de Aprovações de Patches",
      "patch-approval-audit": "Auditoria de Aprovações de Patches",
      agents: "Agentes (inventário e estado)",
    };
    return stringLabels[lower] ?? normalized;
  }

  return DATASET_LABELS[datasetType] ?? String(datasetType);
}

function getFormatLabel(format: ReportFormatValue): string {
  if (typeof format === "string") {
    const lower = format.toLowerCase();
    if (lower === "csv") return "CSV";
    if (lower === "markdown" || lower === "md") return "Markdown";
    if (lower === "xlsx") return "Excel";
    return format;
  }

  return FORMAT_LABELS[format] ?? String(format);
}

interface ReportTemplateHistoryPanelProps {
  templateId: string;
  limit?: number;
}

export function ReportTemplateHistoryPanel({ templateId, limit = 50 }: ReportTemplateHistoryPanelProps) {
  const { data: history, isLoading, isError, error } = useReportTemplateHistory(templateId, limit);

  if (isLoading) {
    return (
      <Card>
        <Loading />
      </Card>
    );
  }

  if (isError) {
    return (
      <Card>
        <p className="text-sm text-danger">
          Erro ao carregar histórico: {error instanceof Error ? error.message : "Erro desconhecido"}
        </p>
      </Card>
    );
  }

  return (
    <Card>
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Icon name="history" className="h-4 w-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold text-foreground">
            Histórico de Versões
          </h3>
        </div>
        {history && (
          <span className="text-xs text-muted">
            {history.length} {history.length === 1 ? "versão" : "versões"}
          </span>
        )}
      </div>

      <div className="max-h-96 space-y-3 overflow-auto pr-1">
        {!history || history.length === 0 ? (
          <p className="text-sm text-muted">Sem histórico disponível.</p>
        ) : (
          history.map((entry) => (
            <div
              key={entry.id}
              className="rounded-lg border border-border bg-surface-light p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <Badge color={EVENT_COLORS[entry.eventType]}>
                      {EVENT_LABELS[entry.eventType]}
                    </Badge>
                    <span className="text-xs text-muted">
                      v{entry.version}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-foreground mb-1">
                    {entry.name}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <span>
                      {getDatasetLabel(entry.datasetType)}
                    </span>
                    <span>•</span>
                    <span>
                      {getFormatLabel(entry.defaultFormat)}
                    </span>
                    <span>•</span>
                    <span className={entry.isActive ? "text-success" : "text-danger"}>
                      {entry.isActive ? "Ativo" : "Inativo"}
                    </span>
                  </div>
                </div>
              </div>
              <p className="mt-2 text-[11px] text-muted">
                {formatDateTime(entry.createdAt)}
                {entry.createdBy && ` por ${entry.createdBy}`}
              </p>
            </div>
          ))
        )}
      </div>
    </Card>
  );
}
