import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import { Badge, ErrorDisplay, Icon, Input, Loading, Select } from "@/components/ui";
import { formatDateTime } from "@/utils/format";
import { prettyJson, scriptChangeTypeLabel } from "./automationScriptUtils";
import {
  analyzeAuditEntry,
  buildContextHunks,
  formatAuditActor,
  formatAuditReason,
} from "./auditDiffUtils";

export interface AutomationAuditEntry {
  id: string;
  changeType: unknown;
  reason: string | null;
  oldValueJson: string | null;
  newValueJson: string | null;
  changedBy: string | null;
  changedByName?: string | null;
  changedByLogin?: string | null;
  changedByEmail?: string | null;
  ipAddress: string | null;
  correlationId: string | null;
  changedAt: string;
}

interface AutomationAuditListProps {
  entries: AutomationAuditEntry[] | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  entityBadge?: string;
  emptyMessage?: string;
  errorMessage?: string;
  showFilters?: boolean;
}

type EventFilter = "all" | "updates" | "lifecycle" | "status" | "consumed";
type DetailTab = "code" | "fields" | "raw";

function changeTypeBadgeColor(
  value: unknown,
): "success" | "danger" | "warning" | "accent" | "slate" {
  switch (String(value)) {
    case "Created":
    case "Activated":
      return "success";
    case "Updated":
      return "accent";
    case "Deactivated":
      return "warning";
    case "Deleted":
      return "danger";
    case "Consumed":
    default:
      return "slate";
  }
}

function matchesEventFilter(changeType: unknown, filter: EventFilter): boolean {
  if (filter === "all") return true;
  const type = String(changeType);
  if (filter === "updates") return type === "Updated";
  if (filter === "lifecycle") return type === "Created" || type === "Deleted";
  if (filter === "status") return type === "Activated" || type === "Deactivated";
  if (filter === "consumed") return type === "Consumed";
  return true;
}

function AuditSnapshotDiff({ entry }: { entry: AutomationAuditEntry }) {
  const analysis = useMemo(
    () => analyzeAuditEntry(entry.oldValueJson, entry.newValueJson),
    [entry.oldValueJson, entry.newValueJson],
  );

  const hasCodeSection = Boolean(analysis.codeDiff || analysis.legacyCodeChanged);
  const hasFieldsSection = analysis.metadataChanges.length > 0;

  const defaultTab: DetailTab = hasCodeSection
    ? "code"
    : hasFieldsSection
      ? "fields"
      : "raw";

  const [expanded, setExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<DetailTab>(defaultTab);
  const [showFullCode, setShowFullCode] = useState(false);

  const copyCode = async () => {
    const codeToCopy = analysis.newContent ?? analysis.oldContent;
    if (!codeToCopy) return;
    try {
      await navigator.clipboard.writeText(codeToCopy);
      toast.success("Código copiado");
    } catch {
      toast.error("Não foi possível copiar");
    }
  };

  const renderedDiffItems = useMemo(() => {
    if (!analysis.codeDiff) return [];
    return showFullCode
      ? analysis.codeDiff.lines.map((line) => ({ kind: "line" as const, line }))
      : buildContextHunks(analysis.codeDiff.lines, 3);
  }, [analysis.codeDiff, showFullCode]);

  const hasSnapshots = Boolean(entry.oldValueJson || entry.newValueJson);

  return (
    <>
      {analysis.summaryChips.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {analysis.summaryChips.map((chip) => (
            <span
              key={chip}
              className="inline-flex items-center rounded-md border border-border bg-background/60 px-2 py-0.5 text-[11px] font-medium text-foreground"
            >
              {chip}
            </span>
          ))}
        </div>
      )}

      {hasSnapshots && (
        <div className="mt-2.5 rounded-lg border border-border bg-background/40">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium text-muted transition-colors hover:text-foreground"
            aria-expanded={expanded}
          >
            <span className="inline-flex items-center gap-1.5">
              <Icon
                name={expanded ? "expand_less" : "expand_more"}
                className="h-4 w-4"
              />
              Detalhes da alteração (antes / depois)
            </span>
            <span className="text-[11px] text-muted">
              {expanded ? "Ocultar" : "Expandir"}
            </span>
          </button>

          {expanded && (
            <div className="border-t border-border p-3">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1">
                  {hasCodeSection && (
                    <button
                      type="button"
                      onClick={() => setActiveTab("code")}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                        activeTab === "code"
                          ? "bg-primary/15 text-primary"
                          : "text-muted hover:bg-surface-hover hover:text-foreground"
                      }`}
                    >
                      Diff do código
                    </button>
                  )}
                  {hasFieldsSection && (
                    <button
                      type="button"
                      onClick={() => setActiveTab("fields")}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                        activeTab === "fields"
                          ? "bg-primary/15 text-primary"
                          : "text-muted hover:bg-surface-hover hover:text-foreground"
                      }`}
                    >
                      Campos alterados ({analysis.metadataChanges.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTab("raw")}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      activeTab === "raw"
                        ? "bg-primary/15 text-primary"
                        : "text-muted hover:bg-surface-hover hover:text-foreground"
                    }`}
                  >
                    JSON bruto
                  </button>
                </div>

                {activeTab === "code" && analysis.codeDiff && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono text-success">
                      +{analysis.codeDiff.added}
                    </span>
                    <span className="font-mono text-danger">
                      -{analysis.codeDiff.removed}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowFullCode((prev) => !prev)}
                      className="rounded border border-border bg-surface px-2 py-0.5 text-[11px] text-muted hover:text-foreground"
                    >
                      {showFullCode ? "Apenas alterações" : "Código completo"}
                    </button>
                    {(analysis.newContent || analysis.oldContent) && (
                      <button
                        type="button"
                        onClick={() => void copyCode()}
                        className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-0.5 text-[11px] text-muted hover:text-foreground"
                      >
                        <Icon name="content_copy" className="h-3 w-3" /> Copiar código
                      </button>
                    )}
                  </div>
                )}
              </div>

              {activeTab === "code" && analysis.codeDiff && (
                <div className="max-h-96 overflow-auto rounded border border-border bg-surface/70 font-mono text-xs">
                  {renderedDiffItems.map((item, idx) => {
                    if (item.kind === "collapsed") {
                      return (
                        <div
                          key={`col-${idx}`}
                          className="border-y border-border/60 bg-surface-light/40 px-3 py-1 text-center text-[11px] text-muted"
                        >
                          ... {item.count} linha(s) inalterada(s) ...
                        </div>
                      );
                    }
                    const { line } = item;
                    const rowClass =
                      line.type === "added"
                        ? "bg-success/10 text-success"
                        : line.type === "removed"
                          ? "bg-danger/10 text-danger"
                          : "text-foreground/85";
                    const marker =
                      line.type === "added" ? "+" : line.type === "removed" ? "-" : " ";

                    return (
                      <div
                        key={`ln-${idx}`}
                        className={`grid grid-cols-[44px_44px_16px_minmax(0,1fr)] items-start px-2 py-0.5 leading-5 ${rowClass}`}
                      >
                        <span className="select-none pr-2 text-right text-[11px] text-muted">
                          {line.oldLine ?? ""}
                        </span>
                        <span className="select-none pr-2 text-right text-[11px] text-muted">
                          {line.newLine ?? ""}
                        </span>
                        <span className="select-none font-bold">{marker}</span>
                        <span className="whitespace-pre-wrap break-all">
                          {line.text || " "}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {activeTab === "code" && !analysis.codeDiff && analysis.legacyCodeChanged && (
                <div className="space-y-2 rounded border border-border bg-surface/60 p-3 text-xs text-muted">
                  <p className="text-foreground">
                    O conteúdo do script foi alterado neste evento, mas registros anteriores a esta
                    melhoria armazenavam apenas o hash SHA-256 (sem o código-fonte no snapshot).
                  </p>
                  <div className="grid gap-2 font-mono text-[11px] sm:grid-cols-2">
                    <div className="rounded border border-border bg-background/50 p-2">
                      <span className="block text-muted">SHA-256 antes</span>
                      <span className="break-all text-foreground">{analysis.oldHash || "-"}</span>
                    </div>
                    <div className="rounded border border-border bg-background/50 p-2">
                      <span className="block text-muted">SHA-256 depois</span>
                      <span className="break-all text-foreground">{analysis.newHash || "-"}</span>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "fields" && hasFieldsSection && (
                <div className="overflow-x-auto rounded border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-surface-light/70 text-[11px] text-muted">
                      <tr>
                        <th className="px-3 py-2 font-medium">Campo</th>
                        <th className="px-3 py-2 font-medium">Antes</th>
                        <th className="px-3 py-2 font-medium">Depois</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {analysis.metadataChanges.map((change) => (
                        <tr key={change.field} className="align-top">
                          <td className="whitespace-nowrap px-3 py-2 font-medium text-foreground">
                            {change.label}
                          </td>
                          <td className="break-words bg-danger/5 px-3 py-2 text-muted-foreground">
                            {change.before}
                          </td>
                          <td className="break-words bg-success/5 px-3 py-2 text-foreground">
                            {change.after}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {activeTab === "raw" && (
                <div className="grid gap-2 md:grid-cols-2">
                  <div>
                    <p className="mb-1 text-[11px] font-medium text-muted">Antes</p>
                    <pre className="max-h-64 overflow-auto rounded border border-border bg-surface/60 p-2 text-xs text-foreground">
                      {prettyJson(entry.oldValueJson) || "null"}
                    </pre>
                  </div>
                  <div>
                    <p className="mb-1 text-[11px] font-medium text-muted">Depois</p>
                    <pre className="max-h-64 overflow-auto rounded border border-border bg-surface/60 p-2 text-xs text-foreground">
                      {prettyJson(entry.newValueJson) || "null"}
                    </pre>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}

export function AutomationAuditList({
  entries,
  isLoading,
  isError,
  onRetry,
  entityBadge,
  emptyMessage = "Nenhum evento de auditoria encontrado.",
  errorMessage = "Não foi possível carregar a trilha de auditoria.",
  showFilters = true,
}: AutomationAuditListProps) {
  const [eventFilter, setEventFilter] = useState<EventFilter>("all");
  const [search, setSearch] = useState("");

  const copyCorrelation = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success("Correlation ID copiado");
    } catch {
      toast.error("Não foi possível copiar");
    }
  };

  const filteredEntries = useMemo(() => {
    if (!entries?.length) return [];
    const needle = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (!matchesEventFilter(entry.changeType, eventFilter)) return false;
      if (!needle) return true;
      const haystack = [
        entry.changedByName,
        entry.changedByLogin,
        entry.changedByEmail,
        entry.changedBy,
        entry.reason,
        entry.correlationId,
        entry.ipAddress,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [entries, eventFilter, search]);

  if (isLoading) {
    return <Loading message="Carregando auditoria..." />;
  }

  if (isError) {
    return <ErrorDisplay message={errorMessage} onRetry={onRetry} />;
  }

  if (!entries?.length) {
    return <p className="text-sm text-muted">{emptyMessage}</p>;
  }

  return (
    <div className="space-y-4">
      {showFilters && (
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
          <Input
            label="Buscar na auditoria"
            placeholder="Nome, login, e-mail, motivo ou correlation ID..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select
            label="Tipo de evento"
            value={eventFilter}
            options={[
              { value: "all", label: "Todos os eventos" },
              { value: "updates", label: "Alterações" },
              { value: "lifecycle", label: "Criação / Exclusão" },
              { value: "status", label: "Ativação / Desativação" },
              { value: "consumed", label: "Consumos" },
            ]}
            onChange={(e) => setEventFilter(e.target.value as EventFilter)}
          />
        </div>
      )}

      {filteredEntries.length === 0 ? (
        <p className="text-sm text-muted">
          Nenhum evento corresponde aos filtros aplicados.
        </p>
      ) : (
        <div className="space-y-3">
          {filteredEntries.map((entry) => {
            const actor = formatAuditActor(entry);
            const reasonText = formatAuditReason(entry.reason);

            return (
              <div
                key={entry.id}
                className="rounded-lg border border-border bg-surface-light p-3.5"
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge color={changeTypeBadgeColor(entry.changeType)}>
                      {scriptChangeTypeLabel(entry.changeType)}
                    </Badge>
                    {entityBadge && <Badge color="slate">{entityBadge}</Badge>}
                  </div>
                  <p className="text-xs text-muted">{formatDateTime(entry.changedAt)}</p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-sm">
                  <Icon name="person" className="h-4 w-4 text-muted" />
                  <span className="font-medium text-foreground">{actor.primary}</span>
                  {actor.secondary && (
                    <span className="text-xs text-muted">({actor.secondary})</span>
                  )}
                </div>

                {reasonText && (
                  <p className="mt-1 text-sm text-foreground/90">
                    <span className="text-muted">Motivo:</span> {reasonText}
                  </p>
                )}

                <AuditSnapshotDiff entry={entry} />

                <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-border/60 pt-2 text-[11px] text-muted">
                  <span>IP: {entry.ipAddress || "-"}</span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    Correlation:{" "}
                    <span className="font-mono">{entry.correlationId || "-"}</span>
                    {entry.correlationId && (
                      <button
                        type="button"
                        onClick={() => void copyCorrelation(entry.correlationId!)}
                        className="rounded p-0.5 text-muted transition-colors hover:text-foreground"
                        aria-label="Copiar correlation id"
                        title="Copiar correlation id"
                      >
                        <Icon name="content_copy" className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
