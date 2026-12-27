import { Badge, Icon } from "@/components/ui";
import type { ServiceBoardLens, ServiceBoardManagerSummaryDto } from "@/api/serviceBoard";

interface ServiceBoardManagerBarProps {
  summary: ServiceBoardManagerSummaryDto;
  activeDepartmentId: string;
  onSelectDepartment: (departmentId: string) => void;
  onSelectLens: (lens: ServiceBoardLens) => void;
}

export function ServiceBoardManagerBar({
  summary,
  activeDepartmentId,
  onSelectDepartment,
  onSelectLens,
}: ServiceBoardManagerBarProps) {
  const complianceTone =
    summary.slaComplianceRatePct >= 90
      ? "text-success"
      : summary.slaComplianceRatePct >= 75
        ? "text-warning"
        : "text-danger";

  return (
    <div
      data-testid="service-board-manager-bar"
      className="rounded-2xl border border-primary/25 bg-primary/5 p-3.5 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/15 text-primary">
            <Icon name="bar_chart" className="h-4 w-4" />
          </span>
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-foreground">
              Visão Gestão (FinOps &amp; SLA)
            </p>
            <p className="text-[11px] text-muted">
              Clique em um indicador ou departamento para filtrar a fila imediatamente.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="rounded-xl border border-border bg-surface px-3 py-1.5 text-center">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">SLA no prazo</p>
            <p className={`text-sm font-bold tabular-nums ${complianceTone}`}>
              {summary.slaComplianceRatePct.toFixed(1)}%
            </p>
          </div>

          <button
            type="button"
            onClick={() => onSelectLens("without_worklog")}
            className="rounded-xl border border-border bg-surface px-3 py-1.5 text-center transition hover:border-primary/40 hover:bg-surface-light"
          >
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Sem worklog</p>
            <p className="text-sm font-bold tabular-nums text-warning">
              {summary.ticketsWithoutWorklogCount}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onSelectLens("ai_escalated")}
            className="rounded-xl border border-border bg-surface px-3 py-1.5 text-center transition hover:border-accent/40 hover:bg-surface-light"
          >
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">
              IA pendentes / resolv. (30d)
            </p>
            <p className="text-sm font-bold tabular-nums text-accent">
              {summary.aiEscalatedOpenCount}
              <span className="text-xs font-normal text-muted">
                {" "}/ {summary.aiEscalatedResolvedLast30dCount}
              </span>
            </p>
          </button>
        </div>
      </div>

      {summary.departments.length > 0 && (
        <div className="flex flex-wrap gap-2 border-t border-border/60 pt-2.5">
          {summary.departments.map((dept) => {
            const idKey = dept.departmentId ?? "";
            const isActive = Boolean(idKey) && activeDepartmentId === idKey;
            return (
              <button
                key={dept.departmentId ?? "none"}
                type="button"
                disabled={!dept.departmentId}
                onClick={() => {
                  if (!dept.departmentId) return;
                  onSelectDepartment(isActive ? "" : dept.departmentId);
                }}
                className={`inline-flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs transition ${
                  isActive
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border bg-surface text-foreground hover:border-border-strong"
                } ${!dept.departmentId ? "cursor-default opacity-80" : ""}`}
              >
                <Icon
                  name={dept.canExecuteOnMachines ? "terminal" : "account_tree"}
                  className="h-3.5 w-3.5 text-muted"
                />
                <span className="font-semibold">{dept.departmentName}</span>
                <Badge color="slate">{dept.openCount}</Badge>
                {dept.slaBreachedCount > 0 && (
                  <Badge color="danger">{dept.slaBreachedCount} SLA</Badge>
                )}
                {dept.unassignedCount > 0 && (
                  <Badge color="warning">{dept.unassignedCount} s/ dono</Badge>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
