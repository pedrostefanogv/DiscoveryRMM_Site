import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import {
  useReportTemplates,
  useDeleteReportTemplate,
  useReportFavorites,
  useCreateReportTemplate,
} from "@/hooks";
import { Icon,
  Button,
  Card,
  DataTable,
  Badge,
  ErrorDisplay,
  Input,
  Loading,
  Modal,
PageHeader,
} from "@/components/ui";
import { ReportTemplateHistoryPanel } from "@/components/reports/ReportTemplateHistoryPanel";
import { SavedExplorersTable } from "./explorer/SavedExplorersTable";
import type { ReportTemplate } from "@/api/types";
import type { Column } from "@/components/ui";
import toast from "react-hot-toast";
import { buildRunReportPath } from "./builtInTemplates";
import {
  ReportDatasetType,
  ReportFormat,
  type CreateReportTemplateRequest,
  type ReportDatasetTypeValue,
  type ReportFormatValue,
} from "@/api/types";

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
  [ReportDatasetType.AgentAlerts]: "Alertas de Agentes",
  [ReportDatasetType.P2pTelemetry]: "Telemetria P2P",
  [ReportDatasetType.AgentDisks]: "Discos de Agentes",
  [ReportDatasetType.NetworkAdapters]: "Adaptadores de Rede",
  [ReportDatasetType.ListeningPorts]: "Portas em Escuta",
  [ReportDatasetType.Printers]: "Impressoras",
  [ReportDatasetType.SoftwareCatalog]: "Catálogo de Software",
  [ReportDatasetType.AutomationScripts]: "Scripts de Automação",
  [ReportDatasetType.AppPackages]: "Pacotes de Aplicativos",
  [ReportDatasetType.TicketActivity]: "Atividade de Chamados",
  [ReportDatasetType.TicketEscalations]: "Regras de Escalonamento",
  [ReportDatasetType.CustomFields]: "Campos Personalizados",
  [ReportDatasetType.KnowledgeBase]: "Base de Conhecimento",
  [ReportDatasetType.TicketAnswers]: "Respostas do Questionário",
  [ReportDatasetType.WindowsUpdates]: "Atualizações do Windows",
  [ReportDatasetType.PatchCompliance]: "Conformidade de Patches",
  [ReportDatasetType.PatchApprovals]: "Aprovações de Patches",
  [ReportDatasetType.PatchApprovalAudit]: "Auditoria de Aprovações de Patches",
  [ReportDatasetType.Agents]: "Agentes (inventário e estado)",
};

const FORMAT_LABELS: Record<ReportFormat, string> = {
  [ReportFormat.Xlsx]: "Excel",
  [ReportFormat.Csv]: "CSV",
  [ReportFormat.Markdown]: "Markdown",
  [ReportFormat.PdfV2]: "PDF (Servidor)",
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
      agentsensors: "Sensores (estado e métricas)",
      "agent-sensors": "Sensores (estado e métricas)",
      knowledgebase: "Base de Conhecimento",
      "knowledge-base": "Base de Conhecimento",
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

type TemplateContextMenuState = {
  template: ReportTemplate;
  x: number;
  y: number;
};

export default function ReportTemplateList() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: "exportable" | "bi" =
    searchParams.get("tab") === "bi" ? "bi" : "exportable";
  const setActiveTab = (tab: "exportable" | "bi") => {
    const next = new URLSearchParams(searchParams);
    if (tab === "exportable") next.delete("tab");
    else next.set("tab", "bi");
    setSearchParams(next, { replace: true });
  };
  const clientIdParam = searchParams.get("clientId");
  const clientId =
    clientIdParam && clientIdParam !== "undefined" && clientIdParam !== "null"
      ? clientIdParam
      : undefined;
  const navigate = useNavigate();
  const pageRef = useRef<HTMLDivElement | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [showInactive, setShowInactive] = useState(false);
  const [showOnlyFavorites, setShowOnlyFavorites] = useState(false);
  const [search, setSearch] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [historyName, setHistoryName] = useState<string>("");
  const [templateContextMenu, setTemplateContextMenu] =
    useState<TemplateContextMenuState | null>(null);

  const buildTemplatePath = (basePath: string): string => {
    if (!clientId) return basePath;
    const params = new URLSearchParams();
    params.set("clientId", clientId);
    return `${basePath}?${params.toString()}`;
  };

  // Contrato: isActive ausente = todos os templates; isActive=true = somente ativos.
  // "Mostrar inativos" desligado envia isActive=true; ligado omite o filtro (todos).
  const templates = useReportTemplates({
    isActive: showInactive ? undefined : true,
  });
  const deleteMutation = useDeleteReportTemplate();
  const createMutation = useCreateReportTemplate();
  const { isFavorite, toggleFavorite } = useReportFavorites();

  const handleDelete = () => {
    if (!deleteId) return;

    deleteMutation.mutate(deleteId, {
      onSuccess: () => {
        toast.success("Template excluído com sucesso");
        setDeleteId(null);
      },
      onError: () => {
        toast.error("Erro ao excluir template");
      },
    });
  };

  const exportTemplates = (source: ReportTemplate[], fileName: string) => {
    if (source.length === 0) return;

    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      clientId: clientId ?? null,
      total: source.length,
      templates: source.map((t) => ({
        name: t.name,
        description: t.description,
        datasetType: t.datasetType,
        defaultFormat: t.defaultFormat,
        layoutJson: t.layoutJson,
        filtersJson: t.filtersJson,
        isActive: t.isActive,
      })),
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 10_000);
  };

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleImportTemplates = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as {
        templates?: Array<{
          name: string;
          description: string | null;
          datasetType: ReportDatasetTypeValue;
          defaultFormat: ReportFormatValue;
          layoutJson: string;
          filtersJson: string | null;
          isActive?: boolean;
        }>;
      };

      if (!parsed.templates || !Array.isArray(parsed.templates)) {
        toast.error("Arquivo inválido. Estrutura de templates não encontrada.");
        return;
      }

      if (parsed.templates.length === 0) {
        toast.error("Arquivo sem templates para importar.");
        return;
      }

      const jobs = parsed.templates.map((item) => {
        const payload: CreateReportTemplateRequest = {
          name: item.name,
          description: item.description ?? null,
          datasetType: item.datasetType,
          defaultFormat: item.defaultFormat,
          layoutJson: item.layoutJson ?? "{}",
          filtersJson: item.filtersJson ?? null,
        };

        return createMutation.mutateAsync(payload);
      });

      const results = await Promise.allSettled(jobs);
      const successCount = results.filter((r) => r.status === "fulfilled").length;
      const failedCount = results.length - successCount;

      if (failedCount > 0) {
        toast.error(
          `Importação parcial: ${successCount} sucesso, ${failedCount} falha(s).`,
        );
      } else {
        toast.success(`Importação concluída: ${successCount} template(s).`);
      }

      templates.refetch();
    } catch {
      toast.error("Não foi possível importar o arquivo de templates.");
    } finally {
      event.target.value = "";
    }
  };

  const openTemplateContextMenu = (
    event: React.MouseEvent<HTMLTableRowElement>,
    template: ReportTemplate,
  ) => {
    event.preventDefault();
    event.stopPropagation();

    if (!pageRef.current) return;

    const rect = pageRef.current.getBoundingClientRect();
    const menuWidth = 248;
    const menuHeight = 204;
    const rawX = event.clientX - rect.left;
    const rawY = event.clientY - rect.top;

    const x = Math.max(8, Math.min(rawX, rect.width - menuWidth - 8));
    const y = Math.max(8, Math.min(rawY, rect.height - menuHeight - 8));

    setTemplateContextMenu({ template, x, y });
  };

  const closeTemplateContextMenu = () => {
    setTemplateContextMenu(null);
  };

  const handleContextMenuEdit = () => {
    if (!templateContextMenu || templateContextMenu.template.isBuiltIn) return;
    navigate(
      buildTemplatePath(`/reports/templates/${templateContextMenu.template.id}/edit/wizard`),
    );
    closeTemplateContextMenu();
  };

  const handleContextMenuDuplicate = () => {
    if (!templateContextMenu) return;
    const t = templateContextMenu.template;
    closeTemplateContextMenu();
    createMutation.mutate(
      {
        name: `${t.name} (Cópia)`,
        description: t.description ?? undefined,
        datasetType: t.datasetType as any,
        defaultFormat: t.defaultFormat as any,
        layoutJson: t.layoutJson,
        filtersJson: t.filtersJson ?? undefined,
        isActive: true,
        clientId: t.clientId ?? clientId,
      } as any,
      {
        onSuccess: (created: ReportTemplate) => {
          toast.success(`Template duplicado: "${created.name}"`);
        },
      },
    );
  };

  const handleContextMenuSchedule = () => {
    if (!templateContextMenu) return;
    navigate(buildTemplatePath(`/reports/schedules?templateId=${templateContextMenu.template.id}`));
    closeTemplateContextMenu();
  };

  const handleContextMenuHistory = () => {
    if (!templateContextMenu) return;
    setHistoryId(templateContextMenu.template.id);
    setHistoryName(templateContextMenu.template.name);
    closeTemplateContextMenu();
  };

  const handleContextMenuDelete = () => {
    if (!templateContextMenu) return;
    setDeleteId(templateContextMenu.template.id);
    closeTemplateContextMenu();
  };

  const handleContextMenuExport = () => {
    if (!templateContextMenu) return;

    const template = templateContextMenu.template;
    const safeName = template.name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "template";

    exportTemplates(
      [template],
      `report-template-${safeName}-${new Date().toISOString().slice(0, 10)}.json`,
    );

    toast.success(`Template \"${template.name}\" exportado com sucesso`);
    closeTemplateContextMenu();
  };

  useEffect(() => {
    if (!templateContextMenu) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (
        contextMenuRef.current &&
        event.target instanceof Node &&
        !contextMenuRef.current.contains(event.target)
      ) {
        closeTemplateContextMenu();
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeTemplateContextMenu();
      }
    };

    const handleViewportChange = () => {
      closeTemplateContextMenu();
    };

    window.addEventListener("mousedown", handleClickOutside, true);
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);
    window.addEventListener("keydown", handleEscape);

    return () => {
      window.removeEventListener("mousedown", handleClickOutside, true);
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [templateContextMenu]);

  const columns: Column<ReportTemplate>[] = [
    {
      key: "favorite",
      header: "",
      render: (t) => (
        <button
          onClick={(e) => {
            e.stopPropagation();
            toggleFavorite(t.id, t.name);
          }}
          className="text-muted transition-colors hover:text-yellow-600 dark:hover:text-warning"
          aria-label={isFavorite(t.id) ? "Remover dos favoritos" : "Adicionar aos favoritos"}
        >
          <Icon name="star"
            className={`h-5 w-5 ${
              isFavorite(t.id) ? "fill-yellow-500 text-yellow-500 dark:fill-yellow-400 dark:text-yellow-400" : ""
            }`}
          />
        </button>
      ),
    },
    {
      key: "name",
      header: "Nome",
      render: (t) => (
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/20">
            <Icon name="description" className="h-4 w-4 shrink-0 text-primary" />
          </div>
          <div>
            <p className="font-medium text-foreground">{t.name}</p>
            <p className="text-xs text-muted">
              {t.description || "Sem descrição"}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "datasetType",
      header: "Tipo de Dados",
      render: (t) => (
        <span className="text-muted-foreground">
          {getDatasetLabel(t.datasetType)}
        </span>
      ),
    },
    {
      key: "defaultFormat",
      header: "Formato Padrão",
      render: (t) => (
        <Badge color="slate">
          {getFormatLabel(t.defaultFormat)}
        </Badge>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (t) => (
        <Badge color={t.isActive ? "success" : "slate"}>
          {t.isActive ? "Ativo" : "Inativo"}
        </Badge>
      ),
    },
    {
      key: "actions",
      header: "",
      render: (t) => (
        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              navigate(buildRunReportPath(t.id, clientId))
            }
            title="Gerar relatório"
            aria-label={`Gerar relatório ${t.name}`}
          >
            <Icon name="play_arrow" className="h-4 w-4" />
            <span className="hidden xl:inline">Gerar</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Mais ações para ${t.name}`}
            aria-haspopup="menu"
            title="Mais ações"
            onClick={(e) => {
              e.stopPropagation();
              const pageElement = pageRef.current;
              const btnRect = e.currentTarget.getBoundingClientRect();
              if (!pageElement) {
                setTemplateContextMenu({ template: t, x: btnRect.left - 180, y: btnRect.bottom + 4 });
                return;
              }
              const pageRect = pageElement.getBoundingClientRect();
              const x = Math.max(8, Math.min(btnRect.right - pageRect.left - 240, pageRect.width - 256));
              const y = Math.max(8, btnRect.bottom - pageRect.top + 4);
              setTemplateContextMenu({ template: t, x, y });
            }}
          >
            <Icon name="more_vert" className="h-4 w-4" />
          </Button>
        </div>
      ),
    },
  ];

  const favoritesFilteredTemplates = showOnlyFavorites
    ? templates.data?.filter((t) => isFavorite(t.id)) || []
    : templates.data || [];

  const query = search.trim().toLowerCase();
  const filteredTemplates =
    query.length === 0
      ? favoritesFilteredTemplates
      : favoritesFilteredTemplates.filter((template) => {
          const searchable = [
            template.name,
            template.description ?? "",
            getDatasetLabel(template.datasetType),
            getFormatLabel(template.defaultFormat),
          ]
            .join(" ")
            .toLowerCase();
          return searchable.includes(query);
        });

  const activeCount = templates.data?.filter((t) => t.isActive).length ?? 0;
  const inactiveCount = (templates.data?.length ?? 0) - activeCount;

  return (
    <div ref={pageRef} className="relative space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader
          title="Templates & Consultas"
          description="Central única de relatórios: gere/agende documentos formais (PDF/Excel/CSV) ou reabra consultas BI ao vivo."
        />
        <div className="flex flex-wrap items-center gap-3 justify-end">
          <Button
            variant="secondary"
            onClick={() =>
              navigate(buildTemplatePath("/reports/templates/catalog"))
            }
          >
            <Icon name="auto_awesome" className="h-4 w-4" /> Modelos Iniciais
          </Button>
          <Button
            variant="secondary"
            onClick={() => navigate("/reports/explorer")}
          >
            <Icon name="insert_chart" className="h-4 w-4" /> Consulta Interativa
          </Button>
          <Button
            onClick={() =>
              navigate(buildTemplatePath("/reports/templates/new"))
            }
          >
            <Icon name="add" className="h-4 w-4" /> Novo Template
          </Button>
          <Button variant="secondary" onClick={handleImportClick}>
            <Icon name="upload" className="h-4 w-4" /> Importar
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            className="hidden"
            aria-label="Selecionar arquivo de templates para importação"
            title="Selecionar arquivo de templates para importação"
            onChange={handleImportTemplates}
          />
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Categorias de relatórios"
        className="inline-flex rounded-xl border border-border bg-surface-light p-1 text-xs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "exportable"}
          onClick={() => setActiveTab("exportable")}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-medium transition-colors ${
            activeTab === "exportable"
              ? "bg-surface text-foreground shadow-sm"
              : "text-muted hover:text-foreground"
          }`}
        >
          <Icon name="article" className="h-4 w-4" />
          Modelos Exportáveis (PDF / Excel / CSV)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "bi"}
          onClick={() => setActiveTab("bi")}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-medium transition-colors ${
            activeTab === "bi"
              ? "bg-surface text-primary shadow-sm"
              : "text-muted hover:text-foreground"
          }`}
        >
          <Icon name="insert_chart" className="h-4 w-4" />
          Consultas BI Salvas
        </button>
      </div>

      {activeTab === "bi" ? (
        <SavedExplorersTable kind="report" />
      ) : templates.isLoading ? (
        <Loading />
      ) : templates.isError ? (
        <ErrorDisplay
          message="Não foi possível carregar os templates de relatório. Tente novamente."
          onRetry={() => templates.refetch()}
        />
      ) : (
        <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-3">
          <p className="text-xs uppercase tracking-wide text-muted">Templates Visíveis</p>
          <p className="mt-1 text-xl font-semibold text-foreground">{filteredTemplates.length}</p>
        </Card>
        <Card className="p-3">
          <p className="text-xs uppercase tracking-wide text-muted">Ativos</p>
          <p className="mt-1 text-xl font-semibold text-emerald-700 dark:text-emerald-300">{activeCount}</p>
        </Card>
        <Card className="p-3">
          <p className="text-xs uppercase tracking-wide text-muted">Inativos</p>
          <p className="mt-1 text-xl font-semibold text-amber-700 dark:text-amber-300">
            {showInactive ? inactiveCount : "—"}
          </p>
          {!showInactive && (
            <p className="mt-0.5 text-[10px] text-muted">
              Ative &ldquo;Mostrar inativos&rdquo; para contabilizar
            </p>
          )}
        </Card>
        <Card className="p-3">
          <p className="text-xs uppercase tracking-wide text-muted">Favoritos</p>
          <p className="mt-1 text-xl font-semibold text-sky-700 dark:text-sky-300">
            {templates.data?.filter((t) => isFavorite(t.id)).length ?? 0}
          </p>
        </Card>
      </div>

      <Card>
        <div className="grid gap-3 lg:grid-cols-[minmax(260px,1fr)_auto] lg:items-end">
          <Input
            label="Buscar templates"
            placeholder="Nome, descrição, dataset ou formato"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-muted">
            <input
              type="checkbox"
              checked={showOnlyFavorites}
              onChange={(e) => setShowOnlyFavorites(e.target.checked)}
              className="rounded border-border bg-surface-light"
            />
            Apenas favoritos
          </label>
          <label className="flex items-center gap-2 text-sm text-muted">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="rounded border-border bg-surface-light"
            />
            Mostrar inativos
          </label>
          </div>
        </div>
      </Card>

      {filteredTemplates.length === 0 ? (
        <Card>
          <div className="space-y-3 py-6 text-center">
            <p className="text-base font-semibold text-foreground">Nenhum template encontrado</p>
            <p className="text-sm text-muted">
              Ajuste os filtros ou crie um novo template para começar a geração de relatórios.
            </p>
            <div className="flex justify-center">
              <Button onClick={() => navigate(buildTemplatePath("/reports/templates/new"))}>
                <Icon name="add" className="h-4 w-4" /> Criar Template
              </Button>
            </div>
          </div>
        </Card>
      ) : (
        <Card padding={false}>
          <DataTable
            columns={columns}
            data={filteredTemplates}
            keyExtractor={(t) => t.id}
            onRowContextMenu={openTemplateContextMenu}
          />
        </Card>
      )}

      {templateContextMenu && (
        <div
          ref={contextMenuRef}
          className="absolute z-[80] w-64 overflow-hidden rounded-xl border border-border bg-surface/95 p-1 shadow-2xl backdrop-blur"
          style={{ top: templateContextMenu.y, left: templateContextMenu.x }}
          role="menu"
          aria-label={`Ações do template ${templateContextMenu.template.name}`}
        >
          <button
            type="button"
            disabled={templateContextMenu.template.isBuiltIn}
            className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45"
            onClick={handleContextMenuEdit}
            role="menuitem"
          >
            <span>{templateContextMenu.template.isBuiltIn ? "Embutido (somente leitura)" : "Editar template"}</span>
            <Icon name="edit" className="h-4 w-4 text-muted" />
          </button>
          <button
            type="button"
            className="mt-1 flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover"
            onClick={handleContextMenuDuplicate}
            role="menuitem"
          >
            <span>Duplicar / Personalizar</span>
            <Icon name="content_copy" className="h-4 w-4 text-muted" />
          </button>
          <button
            type="button"
            className="mt-1 flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover"
            onClick={handleContextMenuSchedule}
            role="menuitem"
          >
            <span>Agendar geração</span>
            <Icon name="schedule" className="h-4 w-4 text-muted" />
          </button>
          <button
            type="button"
            className="mt-1 flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover"
            onClick={handleContextMenuExport}
            role="menuitem"
          >
            <span>Exportar template</span>
            <Icon name="download" className="h-4 w-4 text-muted" />
          </button>
          <button
            type="button"
            className="mt-1 flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover"
            onClick={handleContextMenuHistory}
            role="menuitem"
          >
            <span>Ver histórico de alterações</span>
            <Icon name="history" className="h-4 w-4 text-muted" />
          </button>
          <button
            type="button"
            disabled={templateContextMenu.template.isBuiltIn}
            className="mt-1 flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-danger transition-colors hover:bg-red-500/15 disabled:cursor-not-allowed disabled:opacity-45"
            onClick={handleContextMenuDelete}
            role="menuitem"
          >
            <span>Excluir template</span>
            <Icon name="delete" className="h-4 w-4 text-danger" />
          </button>
        </div>
      )}

      <Modal
        open={!!deleteId}
        onClose={() => setDeleteId(null)}
        title="Excluir Template"
      >
        <div className="space-y-4">
          <p className="text-muted-foreground">
            Tem certeza que deseja excluir este template? Esta ação não pode ser
            desfeita.
          </p>
          <div className="flex justify-end gap-3">
            <Button variant="ghost" onClick={() => setDeleteId(null)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              onClick={handleDelete}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? "Excluindo..." : "Excluir"}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!historyId}
        onClose={() => {
          setHistoryId(null);
          setHistoryName("");
        }}
        title={`Histórico de Alterações${historyName ? ` - ${historyName}` : ""}`}
      >
        {historyId && <ReportTemplateHistoryPanel templateId={historyId} limit={25} />}
      </Modal>
        </>
      )}
    </div>
  );
}
