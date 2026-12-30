import { useMemo, useState } from "react";
import type {
  ExplorerColumnMeta,
  ExplorerFilter,
} from "@/api/reportExplorers";
import { useClients } from "@/hooks/useClients";
import { useAllSites, useSites } from "@/hooks/useSites";
import { useAgentsByClient, useAgentsBySite } from "@/hooks/useAgents";
import { Button, Icon } from "@/components/ui";

export interface ExplorerFilterBarProps {
  clientId?: string | null;
  siteId?: string | null;
  filters: ExplorerFilter[];
  crossFilters: ExplorerFilter[];
  availableColumns: ExplorerColumnMeta[];
  onScopeChange: (scope: { clientId: string | null; siteId: string | null }) => void;
  onFiltersChange: (filters: ExplorerFilter[]) => void;
  onRemoveCrossFilter: (field: string) => void;
  onClearAll: () => void;
}

const OPERATORS: Array<{ value: ExplorerFilter["operator"]; label: string }> = [
  { value: "eq", label: "=" },
  { value: "neq", label: "≠" },
  { value: "contains", label: "contém" },
  { value: "gt", label: ">" },
  { value: "gte", label: "≥" },
  { value: "lt", label: "<" },
  { value: "lte", label: "≤" },
];

export function ExplorerFilterBar({
  clientId,
  siteId,
  filters,
  crossFilters,
  availableColumns,
  onScopeChange,
  onFiltersChange,
  onRemoveCrossFilter,
  onClearAll,
}: ExplorerFilterBarProps) {
  const [addingFilter, setAddingFilter] = useState(false);
  const [newField, setNewField] = useState("");
  const [newOp, setNewOp] = useState<ExplorerFilter["operator"]>("contains");
  const [newValue, setNewValue] = useState("");

  const { data: clients = [] } = useClients(false);
  const { data: clientSites = [] } = useSites(clientId ?? undefined, false);
  const { data: allSites = [] } = useAllSites(false);

  const sites = useMemo(
    () => (clientId ? clientSites : allSites),
    [clientId, clientSites, allSites],
  );

  const { data: agentsBySite = [] } = useAgentsBySite(siteId ?? "");
  const { data: agentsByClient = [] } = useAgentsByClient(!siteId && clientId ? clientId : "");

  const agents = useMemo(() => {
    const raw = siteId ? agentsBySite : clientId ? agentsByClient : [];
    return Array.isArray(raw) ? raw : [];
  }, [siteId, clientId, agentsBySite, agentsByClient]);

  const currentAgentId = useMemo(() => {
    const match = filters.find((f) => f.field.toLowerCase() === "agentid");
    return match ? String(match.value) : "";
  }, [filters]);

  const handleAgentChange = (agentId: string) => {
    const withoutAgent = filters.filter((f) => f.field.toLowerCase() !== "agentid");
    if (!agentId) {
      onFiltersChange(withoutAgent);
    } else {
      onFiltersChange([...withoutAgent, { field: "agentId", operator: "eq", value: agentId }]);
    }
  };

  const handleAddDynamicFilter = (e: React.FormEvent) => {
    e.preventDefault();
    const field = newField.trim();
    const val = newValue.trim();
    if (!field || !val) return;

    const parsedVal: string | number | boolean =
      val.toLowerCase() === "true"
        ? true
        : val.toLowerCase() === "false"
          ? false
          : !Number.isNaN(Number(val)) && val !== ""
            ? Number(val)
            : val;

    const withoutSame = filters.filter((f) => f.field !== field);
    onFiltersChange([...withoutSame, { field, operator: newOp, value: parsedVal }]);
    setNewField("");
    setNewValue("");
    setAddingFilter(false);
  };

  const hasAnyFilter = Boolean(clientId || siteId || filters.length > 0 || crossFilters.length > 0);
  const customFilters = filters.filter((f) => f.field.toLowerCase() !== "agentid");

  return (
    <section
      aria-label="Filtros globais da consulta"
      className="flex flex-col gap-2 rounded-2xl border border-border bg-surface px-3.5 py-2.5 shadow-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
          <Icon name="filter_alt" className="h-3.5 w-3.5 text-primary" />
          Filtros
        </span>

        {/* Cliente */}
        <select
          aria-label="Filtrar por cliente"
          value={clientId ?? ""}
          onChange={(e) => {
            const nextClient = e.target.value || null;
            onScopeChange({ clientId: nextClient, siteId: null });
            if (currentAgentId) handleAgentChange("");
          }}
          className="h-8 max-w-[200px] rounded-lg border border-border bg-surface-light px-2 text-xs text-foreground focus:border-primary focus:outline-none"
        >
          <option value="">Todos os clientes</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        {/* Site */}
        <select
          aria-label="Filtrar por site"
          value={siteId ?? ""}
          onChange={(e) => {
            const nextSite = e.target.value || null;
            onScopeChange({ clientId: clientId ?? null, siteId: nextSite });
            if (currentAgentId) handleAgentChange("");
          }}
          className="h-8 max-w-[200px] rounded-lg border border-border bg-surface-light px-2 text-xs text-foreground focus:border-primary focus:outline-none"
        >
          <option value="">Todos os sites</option>
          {sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>

        {/* Agente (disponível quando cliente ou site selecionado) */}
        <select
          aria-label="Filtrar por agente"
          value={currentAgentId}
          disabled={!clientId && !siteId && agents.length === 0}
          onChange={(e) => handleAgentChange(e.target.value)}
          title={!clientId && !siteId ? "Selecione um cliente ou site para listar agentes" : undefined}
          className="h-8 max-w-[210px] rounded-lg border border-border bg-surface-light px-2 text-xs text-foreground focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
        >
          <option value="">
            {clientId || siteId ? "Todos os agentes" : "Agente (selecione cliente/site)"}
          </option>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.displayName || a.hostname}
            </option>
          ))}
        </select>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setAddingFilter((prev) => !prev)}
          className="h-8 gap-1 px-2.5 text-xs"
        >
          <Icon name="add" className="h-3.5 w-3.5" />
          Filtro
        </Button>

        {hasAnyFilter && (
          <button
            type="button"
            onClick={onClearAll}
            className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-muted hover:bg-surface-light hover:text-foreground"
          >
            <Icon name="close" className="h-3.5 w-3.5" />
            Limpar filtros
          </button>
        )}
      </div>

      {/* Form de filtro dinâmico */}
      {addingFilter && (
        <form
          onSubmit={handleAddDynamicFilter}
          className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/25 bg-primary/5 p-2"
        >
          {availableColumns.length > 0 ? (
            <select
              aria-label="Campo do filtro"
              value={newField}
              onChange={(e) => setNewField(e.target.value)}
              className="h-8 rounded-lg border border-border bg-surface px-2 text-xs text-foreground focus:border-primary focus:outline-none"
            >
              <option value="">Escolha o campo...</option>
              {availableColumns.map((col) => (
                <option key={col.key} value={col.key}>
                  {col.label} ({col.key})
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              aria-label="Campo do filtro"
              value={newField}
              onChange={(e) => setNewField(e.target.value)}
              placeholder="Campo (ex.: osName, status)"
              className="h-8 w-44 rounded-lg border border-border bg-surface px-2 text-xs text-foreground focus:border-primary focus:outline-none"
            />
          )}

          <select
            aria-label="Operador do filtro"
            value={newOp}
            onChange={(e) => setNewOp(e.target.value as ExplorerFilter["operator"])}
            className="h-8 rounded-lg border border-border bg-surface px-2 text-xs text-foreground focus:border-primary focus:outline-none"
          >
            {OPERATORS.map((op) => (
              <option key={op.value} value={op.value}>
                {op.label}
              </option>
            ))}
          </select>

          <input
            type="text"
            aria-label="Valor do filtro"
            value={newValue}
            onChange={(e) => setNewValue(e.target.value)}
            placeholder="Valor (ex.: Linux, Offline, true)"
            className="h-8 min-w-[160px] flex-1 rounded-lg border border-border bg-surface px-2 text-xs text-foreground focus:border-primary focus:outline-none"
          />

          <Button type="submit" size="sm" className="h-8 px-3 text-xs" disabled={!newField.trim() || !newValue.trim()}>
            Aplicar
          </Button>
          <Button type="button" variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={() => setAddingFilter(false)}>
            Cancelar
          </Button>
        </form>
      )}

      {/* Chips de filtros ativos (globais + cross-filters) */}
      {(customFilters.length > 0 || crossFilters.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {customFilters.map((f) => (
            <span
              key={`gf-${f.field}`}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-light px-2.5 py-0.5 text-[11px] font-medium text-foreground"
            >
              <span className="text-muted">{f.field}</span>
              <span className="text-primary">{f.operator}</span>
              <span>{String(f.value)}</span>
              <button
                type="button"
                aria-label={`Remover filtro ${f.field}`}
                onClick={() => onFiltersChange(filters.filter((x) => x.field !== f.field))}
                className="ml-0.5 rounded-full p-0.5 text-muted hover:text-foreground"
              >
                <Icon name="close" className="h-3 w-3" />
              </button>
            </span>
          ))}
          {crossFilters.map((cf) => (
            <span
              key={`cf-${cf.field}`}
              className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-primary"
            >
              <Icon name="filter_alt" className="h-3 w-3" />
              <span>
                {cf.field} = {String(cf.value)}
              </span>
              <button
                type="button"
                aria-label={`Remover filtro cruzado ${cf.field}`}
                onClick={() => onRemoveCrossFilter(cf.field)}
                className="ml-0.5 rounded-full p-0.5 hover:bg-primary/20"
              >
                <Icon name="close" className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
