import { ReportDatasetType, ReportFormat, type ReportDatasetTypeValue, type ReportFormatValue } from "@/api/types";

/**
 * Fonte unica de verdade para rotulos de datasets e formatos de relatorio.
 * Evita mapas duplicados/dessincronizados entre listagem, catalogo, historico,
 * agendamentos e editor unificado.
 */
export const REPORT_DATASET_LABELS: Record<number, string> = {
  [ReportDatasetType.SoftwareInventory]: "Inventário de Software",
  [ReportDatasetType.Logs]: "Logs",
  [ReportDatasetType.ConfigurationAudit]: "Auditoria de Configuração",
  [ReportDatasetType.Tickets]: "Chamados",
  [ReportDatasetType.AgentHardware]: "Hardware dos Agentes",
  [ReportDatasetType.AgentInventoryComposite]: "Inventário Composto",
  [ReportDatasetType.AgentLabels]: "Etiquetas dos Agentes",
  [ReportDatasetType.AutomaticLabelRules]: "Regras de Etiquetas Automáticas",
  [ReportDatasetType.AutomationExecutions]: "Execuções de Automação",
  [ReportDatasetType.AgentMonitoringEvents]: "Eventos de Monitoramento",
  [ReportDatasetType.AgentAlerts]: "Alertas Nativos ao Usuário",
  [ReportDatasetType.P2pTelemetry]: "Telemetria P2P",
  [ReportDatasetType.AgentDisks]: "Discos dos Agentes",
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
  [ReportDatasetType.AgentSensors]: "Sensores (estado e métricas)",
};

export const REPORT_FORMAT_LABELS: Record<number, string> = {
  [ReportFormat.Xlsx]: "Excel (XLSX)",
  [ReportFormat.Csv]: "CSV",
  [ReportFormat.Markdown]: "Markdown",
  [ReportFormat.PdfV2]: "PDF (Servidor)",
};

const EXTENDED_DATASET_KEY_LABELS: Record<string, string> = {
  ticketworklogs: "Horas & Worklogs",
  aicostusage: "Custo de IA",
  technicianmetrics: "Métricas de Técnicos",
  remotesessions: "Sessões Remotas",
  ticketcsat: "CSAT de Chamados",
  agentbatteries: "Baterias dos Agentes",
  sensorrollups: "Consolidado de Sensores",
  sensorevents: "Eventos de Sensores",
  autoticketexecutions: "Chamados Automáticos",
  ticketapprovals: "Aprovações de Chamados",
  patchpolicies: "Políticas de Patches",
};

export function normalizeReportFormat(raw: ReportFormatValue | unknown): number {
  if (typeof raw === "number" && !Number.isNaN(raw)) return raw;
  const s = String(raw ?? "").trim().toLowerCase();
  if (s === "xlsx" || s === "excel" || s === "0") return ReportFormat.Xlsx;
  if (s === "csv" || s === "2") return ReportFormat.Csv;
  if (s === "markdown" || s === "md" || s === "3") return ReportFormat.Markdown;
  if (s === "pdf" || s === "pdfv2" || s === "4") return ReportFormat.PdfV2;
  return ReportFormat.Markdown;
}

export function getReportFormatLabel(raw: ReportFormatValue | unknown): string {
  const numeric = normalizeReportFormat(raw);
  return REPORT_FORMAT_LABELS[numeric] ?? String(raw ?? "");
}

export function getReportDatasetLabel(raw: ReportDatasetTypeValue | unknown): string {
  if (typeof raw === "number") {
    return REPORT_DATASET_LABELS[raw] ?? String(raw);
  }
  const normalized = String(raw ?? "").trim().toLowerCase().replace(/[-_\s]/g, "");
  if (EXTENDED_DATASET_KEY_LABELS[normalized]) {
    return EXTENDED_DATASET_KEY_LABELS[normalized];
  }
  const match = Object.entries(ReportDatasetType).find(
    ([key]) => key.toLowerCase() === normalized,
  );
  if (match && typeof match[1] === "number") {
    return REPORT_DATASET_LABELS[match[1]] ?? String(raw);
  }
  return String(raw ?? "");
}
