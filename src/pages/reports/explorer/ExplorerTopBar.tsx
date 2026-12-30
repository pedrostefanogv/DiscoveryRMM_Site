import { useState } from "react";
import type {
  ExplorerDatePreset,
  ExplorerExportFormat,
  ExplorerKind,
  ExplorerVisibility,
} from "@/api/reportExplorers";
import { Button, Icon } from "@/components/ui";

export interface ExplorerTopBarProps {
  name: string;
  onNameChange: (name: string) => void;
  visibility: ExplorerVisibility;
  onVisibilityChange: (visibility: ExplorerVisibility) => void;
  kind?: ExplorerKind;
  onKindChange?: (kind: ExplorerKind) => void;
  onNavigateDisplays?: () => void;
  datePreset: ExplorerDatePreset;
  onDatePresetChange: (preset: ExplorerDatePreset) => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  onExport: (format: ExplorerExportFormat) => void;
  isExporting: boolean;
  onSave: () => void;
  isSaving: boolean;
  onSaveAsTemplate: () => void;
  isSavingTemplate: boolean;
  canSaveAsTemplate: boolean;
  canUndo: boolean;
  onUndo: () => void;
  aiEnabled: boolean;
  onOpenAi: () => void;
  onToggleInspector: () => void;
  aggregationMode?: "sql" | "sample" | "mixed";
  executionMs?: number;
  cacheHit?: boolean;
  mobileSourcesTrigger?: React.ReactNode;
}

const DATE_PRESETS: Array<{ value: ExplorerDatePreset; label: string }> = [
  { value: "7d", label: "7d" },
  { value: "30d", label: "30d" },
  { value: "90d", label: "90d" },
];

export function ExplorerTopBar({
  name,
  onNameChange,
  visibility,
  onVisibilityChange,
  kind = "report",
  onKindChange,
  onNavigateDisplays,
  datePreset,
  onDatePresetChange,
  onRefresh,
  isRefreshing,
  onExport,
  isExporting,
  onSave,
  isSaving,
  onSaveAsTemplate,
  isSavingTemplate,
  canSaveAsTemplate,
  canUndo,
  onUndo,
  aiEnabled,
  onOpenAi,
  onToggleInspector,
  aggregationMode = "sql",
  executionMs,
  cacheHit,
  mobileSourcesTrigger,
}: ExplorerTopBarProps) {
  const [exportOpen, setExportOpen] = useState(false);

  return (
    <header className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-border bg-surface px-3.5 py-2.5 shadow-sm">
      {/* Esquerda: nome + visibilidade + pill amostra */}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        {mobileSourcesTrigger}

        <input
          type="text"
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          aria-label="Nome da consulta"
          placeholder="Nova consulta BI"
          className="min-w-[160px] max-w-[260px] rounded-lg border border-transparent bg-transparent px-2 py-1 text-base font-semibold text-foreground transition-colors hover:border-border focus:border-primary focus:bg-surface-light focus:outline-none"
        />

        {/* Toggle Pessoal / Equipe */}
        <div
          role="group"
          aria-label="Visibilidade do modelo"
          className="inline-flex rounded-lg border border-border bg-surface-light p-0.5 text-xs"
        >
          <button
            type="button"
            onClick={() => onVisibilityChange("private")}
            aria-pressed={visibility === "private"}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors ${
              visibility === "private"
                ? "bg-surface text-foreground shadow-sm"
                : "text-muted hover:text-foreground"
            }`}
          >
            <Icon name="lock" className="h-3.5 w-3.5" />
            Pessoal
          </button>
          <button
            type="button"
            onClick={() => onVisibilityChange("team")}
            aria-pressed={visibility === "team"}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors ${
              visibility === "team"
                ? "bg-surface text-foreground shadow-sm"
                : "text-muted hover:text-foreground"
            }`}
          >
            <Icon name="group" className="h-3.5 w-3.5" />
            Equipe
          </button>
        </div>

        {/* Toggle Relatório / Painel TV */}
        {onKindChange && (
          <div
            role="group"
            aria-label="Tipo do modelo"
            className="inline-flex rounded-lg border border-border bg-surface-light p-0.5 text-xs"
          >
            <button
              type="button"
              onClick={() => onKindChange("report")}
              aria-pressed={kind === "report"}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors ${
                kind === "report"
                  ? "bg-surface text-foreground shadow-sm"
                  : "text-muted hover:text-foreground"
              }`}
            >
              <Icon name="article" className="h-3.5 w-3.5" />
              Relatório
            </button>
            <button
              type="button"
              onClick={() => onKindChange("dashboard")}
              aria-pressed={kind === "dashboard"}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors ${
                kind === "dashboard"
                  ? "bg-surface text-primary shadow-sm"
                  : "text-muted hover:text-foreground"
              }`}
            >
              <Icon name="desktop_windows" className="h-3.5 w-3.5" />
              Painel TV
            </button>
          </div>
        )}

        {kind === "dashboard" && onNavigateDisplays && (
          <button
            type="button"
            onClick={onNavigateDisplays}
            className="inline-flex items-center gap-1 rounded-lg border border-primary/30 bg-primary/5 px-2 py-1 text-[11px] font-medium text-primary hover:bg-primary/15"
            title="Abrir gerenciamento de TVs e Wallboards"
          >
            <Icon name="open_in_new" className="h-3 w-3" />
            Telas
          </button>
        )}

        {/* Pill estrito de amostra */}
        <span
          className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-primary"
          title={
            executionMs !== undefined
              ? `Modo: ${aggregationMode} • ${executionMs}ms${cacheHit ? " (cache)" : ""}`
              : undefined
          }
        >
          <Icon name="database" className="h-3.5 w-3.5" />
          Amostra: até 100 linhas • KPIs no banco
        </span>
      </div>

      {/* Direita: janela, ações, IA */}
      <div className="flex flex-wrap items-center gap-1.5">
        {/* Janela de datas */}
        <div
          role="group"
          aria-label="Janela de datas"
          className="inline-flex rounded-lg border border-border bg-surface-light p-0.5 text-xs"
        >
          {DATE_PRESETS.map((p) => (
            <button
              key={p.value}
              type="button"
              onClick={() => onDatePresetChange(p.value)}
              aria-pressed={datePreset === p.value}
              className={`rounded-md px-2 py-1 font-medium transition-colors ${
                datePreset === p.value
                  ? "bg-primary text-white"
                  : "text-muted hover:text-foreground"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Desfazer */}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onUndo}
          disabled={!canUndo}
          title="Desfazer (Ctrl+Z)"
          aria-label="Desfazer"
        >
          <Icon name="undo" className="h-4 w-4" />
        </Button>

        {/* Atualizar */}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onRefresh}
          disabled={isRefreshing}
          title="Atualizar dados"
          aria-label="Atualizar dados"
        >
          <Icon name="refresh" className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} />
        </Button>

        {/* Exportar Dropdown */}
        <div className="relative">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setExportOpen((v) => !v)}
            disabled={isExporting}
            className="gap-1.5"
          >
            <Icon name="download" className="h-4 w-4" />
            <span className="hidden sm:inline">{isExporting ? "Exportando..." : "Exportar"}</span>
          </Button>
          {exportOpen && (
            <div
              role="menu"
              className="absolute right-0 z-40 mt-1.5 w-48 rounded-xl border border-border bg-surface p-1 shadow-xl"
              onMouseLeave={() => setExportOpen(false)}
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setExportOpen(false);
                  onExport("pdf");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground hover:bg-surface-light"
              >
                <Icon name="insert_chart" className="h-4 w-4 text-primary" />
                PDF Visual (Servidor)
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setExportOpen(false);
                  onExport("xlsx");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground hover:bg-surface-light"
              >
                <Icon name="table" className="h-4 w-4 text-success" />
                Planilha XLSX
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setExportOpen(false);
                  onExport("csv");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground hover:bg-surface-light"
              >
                <Icon name="article" className="h-4 w-4 text-muted" />
                Dados CSV
              </button>
            </div>
          )}
        </div>

        {/* Salvar como Template */}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onSaveAsTemplate}
          disabled={!canSaveAsTemplate || isSavingTemplate}
          title="Salvar como Template para agendamento"
          className="gap-1.5"
        >
          <Icon name="schedule" className="h-4 w-4" />
          <span className="hidden xl:inline">Template</span>
        </Button>

        {/* Salvar Modelo */}
        <Button
          type="button"
          size="sm"
          onClick={onSave}
          disabled={isSaving}
          className="gap-1.5"
        >
          <Icon name="save" className="h-4 w-4" />
          <span className="hidden sm:inline">
            {isSaving ? "Salvando..." : kind === "dashboard" ? "Salvar Painel TV" : "Salvar"}
          </span>
        </Button>

        {/* Assistente IA — COMPLETAMENTE OCULTO quando aiEnabled === false */}
        {aiEnabled && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onOpenAi}
            data-testid="topbar-ai-button"
            className="gap-1.5 border-primary/40 bg-primary/10 text-primary hover:bg-primary/20"
          >
            <Icon name="auto_awesome" className="h-4 w-4" />
            <span className="hidden md:inline">Assistente IA</span>
            <kbd className="hidden rounded bg-primary/15 px-1 text-[10px] font-semibold lg:inline">
              Ctrl+K
            </kbd>
          </Button>
        )}

        {/* Toggle Inspetor */}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onToggleInspector}
          title="Abrir/fechar inspetor"
          aria-label="Abrir ou fechar inspetor"
        >
          <Icon name="tune" className="h-4 w-4" />
        </Button>
      </div>
    </header>
  );
}
