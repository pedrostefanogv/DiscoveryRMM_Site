import { useMemo, useState } from "react";
import type { DatasetCatalogItem } from "@/api/types";
import type {
  ExplorerDataSource,
  ReportExplorerDto,
} from "@/api/reportExplorers";
import {
  findCommonJoinKeys,
  getDatasetKey,
  getDefaultAlias,
  pickPreferredJoinKey,
} from "@/pages/reports/ReportTemplateWizard/hooks/joinKeys";
import { EXPLORER_RECIPES, type ExplorerRecipe } from "./explorerRecipes";
import { Badge, Button, Icon } from "@/components/ui";

export interface ExplorerSourcesPanelProps {
  catalog: DatasetCatalogItem[];
  dataSources: ExplorerDataSource[];
  savedExplorers: ReportExplorerDto[];
  activeExplorerId?: string | null;
  onAddSource: (source: ExplorerDataSource) => void;
  onRemoveSource: (alias: string) => void;
  onSelectRecipe: (recipe: ExplorerRecipe) => void;
  onSelectSaved: (explorer: ReportExplorerDto) => void;
  onDeleteSaved: (id: string) => void;
  onAddFieldWidget: (field: string, label: string) => void;
}

type SourcesTab = "sources" | "recipes" | "saved";

export function ExplorerSourcesPanel({
  catalog,
  dataSources,
  savedExplorers,
  activeExplorerId,
  onAddSource,
  onRemoveSource,
  onSelectRecipe,
  onSelectSaved,
  onDeleteSaved,
  onAddFieldWidget,
}: ExplorerSourcesPanelProps) {
  const [tab, setTab] = useState<SourcesTab>("sources");
  const [savedKindFilter, setSavedKindFilter] = useState<"all" | "report" | "dashboard">("all");
  const [search, setSearch] = useState("");
  const [fieldSearch, setFieldSearch] = useState("");

  const filteredSavedExplorers = useMemo(() => {
    if (savedKindFilter === "all") return savedExplorers;
    return savedExplorers.filter((e) => (e.kind ?? "report") === savedKindFilter);
  }, [savedExplorers, savedKindFilter]);

  const maxReached = dataSources.length >= 3;

  const catalogByKey = useMemo(() => {
    const map = new Map<string, DatasetCatalogItem>();
    for (const item of catalog) {
      const k = getDatasetKey(item);
      if (k) map.set(k.toLowerCase(), item);
      if (item.datasetType !== undefined) {
        map.set(String(item.datasetType).toLowerCase(), item);
      }
    }
    return map;
  }, [catalog]);

  const primaryCatalogItem = useMemo(() => {
    if (dataSources.length === 0) return null;
    return catalogByKey.get(String(dataSources[0].datasetType).toLowerCase()) ?? null;
  }, [dataSources, catalogByKey]);

  const filteredCatalog = useMemo(() => {
    const term = search.trim().toLowerCase();
    return catalog.filter((item) => {
      if (!term) return true;
      const key = getDatasetKey(item).toLowerCase();
      const name = (item.name ?? "").toLowerCase();
      const desc = (item.description ?? "").toLowerCase();
      return key.includes(term) || name.includes(term) || desc.includes(term);
    });
  }, [catalog, search]);

  const availableFields = useMemo(() => {
    const list: Array<{ field: string; label: string; sourceAlias: string; isJoinKey?: boolean }> = [];
    for (const ds of dataSources) {
      const item = catalogByKey.get(String(ds.datasetType).toLowerCase());
      if (!item) continue;
      if (item.fieldMetadata && item.fieldMetadata.length > 0) {
        for (const fm of item.fieldMetadata) {
          const name = fm.field ?? fm.reference ?? "";
          if (!name) continue;
          list.push({
            field: name,
            label: fm.label ?? name,
            sourceAlias: ds.alias,
            isJoinKey: fm.isJoinKey,
          });
        }
      } else if (item.fields) {
        for (const f of item.fields) {
          list.push({ field: f, label: f, sourceAlias: ds.alias });
        }
      }
    }
    const term = fieldSearch.trim().toLowerCase();
    if (!term) return list;
    return list.filter(
      (f) => f.field.toLowerCase().includes(term) || f.label.toLowerCase().includes(term),
    );
  }, [dataSources, catalogByKey, fieldSearch]);

  const handleAddDataset = (item: DatasetCatalogItem) => {
    if (maxReached) return;
    const key = getDatasetKey(item) || String(item.datasetType ?? "");
    if (!key) return;

    const existingAliases = new Set(dataSources.map((s) => s.alias));
    let alias = getDefaultAlias(item);
    let suffix = 2;
    while (existingAliases.has(alias)) {
      alias = `${getDefaultAlias(item)}${suffix}`;
      suffix += 1;
    }

    if (dataSources.length === 0) {
      onAddSource({ alias, datasetType: key });
      return;
    }

    // Sugestão automática de join reaproveitando joinKeys.ts
    const primaryDs = dataSources[0];
    const commonKeys = findCommonJoinKeys(primaryCatalogItem, item);
    const preferredKey = pickPreferredJoinKey(commonKeys);

    onAddSource({
      alias,
      datasetType: key,
      joinToAlias: primaryDs.alias,
      joinSourceKey: preferredKey,
      joinTargetKey: preferredKey,
      joinType: "left",
    });
  };

  return (
    <div className="flex h-full flex-col gap-3">
      {/* Segmented Tabs */}
      <div className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-surface-light p-1 text-xs">
        <button
          type="button"
          onClick={() => setTab("sources")}
          className={`rounded-lg px-2 py-1.5 font-medium transition-colors ${
            tab === "sources"
              ? "bg-surface text-foreground shadow-sm"
              : "text-muted hover:text-foreground"
          }`}
        >
          Fontes
        </button>
        <button
          type="button"
          onClick={() => setTab("recipes")}
          className={`rounded-lg px-2 py-1.5 font-medium transition-colors ${
            tab === "recipes"
              ? "bg-surface text-foreground shadow-sm"
              : "text-muted hover:text-foreground"
          }`}
        >
          Receitas
        </button>
        <button
          type="button"
          onClick={() => setTab("saved")}
          className={`rounded-lg px-2 py-1.5 font-medium transition-colors ${
            tab === "saved"
              ? "bg-surface text-foreground shadow-sm"
              : "text-muted hover:text-foreground"
          }`}
        >
          Salvos
        </button>
      </div>

      {tab === "sources" && (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5">
          {/* Fontes selecionadas (máx 3) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                Fontes ativas ({dataSources.length}/3)
              </span>
            </div>
            {dataSources.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-3 text-xs text-muted">
                Selecione até 3 datasets abaixo para começar sua consulta BI.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {dataSources.map((ds, idx) => (
                  <li
                    key={ds.alias}
                    className="flex items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 px-2.5 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-foreground">
                        {String(ds.datasetType)}
                        <span className="ml-1.5 font-normal text-muted">({ds.alias})</span>
                      </p>
                      {idx > 0 && (
                        <p className="truncate text-[10px] text-primary">
                          Join: {ds.joinToAlias} via {ds.joinSourceKey || "defina a chave"}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveSource(ds.alias)}
                      aria-label={`Remover fonte ${ds.alias}`}
                      className="rounded-md p-1 text-muted hover:bg-surface hover:text-error"
                    >
                      <Icon name="close" className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Campos pesquisáveis */}
          {dataSources.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                Campos
              </span>
              <input
                type="text"
                value={fieldSearch}
                onChange={(e) => setFieldSearch(e.target.value)}
                placeholder="Filtrar campos..."
                className="w-full rounded-lg border border-border bg-surface-light px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted focus:border-primary focus:outline-none"
              />
              <div className="flex max-h-40 flex-wrap gap-1 overflow-y-auto">
                {availableFields.slice(0, 40).map((f) => (
                  <button
                    key={`${f.sourceAlias}.${f.field}`}
                    type="button"
                    onClick={() => onAddFieldWidget(f.field, f.label)}
                    title={`Clique para criar widget agrupado por ${f.label}`}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-light px-2 py-0.5 text-[11px] text-foreground transition-colors hover:border-primary/40 hover:bg-primary/5"
                  >
                    {f.isJoinKey && <Icon name="key" className="h-3 w-3 text-primary" />}
                    <span className="truncate max-w-[140px]">{f.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Catálogo de Datasets */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              Catálogo ({filteredCatalog.length})
            </span>
            <div className="relative">
              <Icon
                name="search"
                className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar dataset..."
                className="w-full rounded-lg border border-border bg-surface-light py-1.5 pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted focus:border-primary focus:outline-none"
              />
            </div>

            <ul className="space-y-1">
              {filteredCatalog.map((item) => {
                const key = getDatasetKey(item) || String(item.datasetType ?? "");
                const commonKeys = primaryCatalogItem
                  ? findCommonJoinKeys(primaryCatalogItem, item)
                  : [];
                const preferred = pickPreferredJoinKey(commonKeys);

                return (
                  <li key={key}>
                    <button
                      type="button"
                      disabled={maxReached}
                      onClick={() => handleAddDataset(item)}
                      className="flex w-full items-start justify-between gap-2 rounded-xl border border-border/80 bg-surface-light/60 px-2.5 py-2 text-left transition-colors hover:border-primary/40 hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-foreground">
                          {item.name || key}
                        </p>
                        {item.description && (
                          <p className="line-clamp-1 text-[10px] text-muted">{item.description}</p>
                        )}
                        {dataSources.length > 0 && preferred && (
                          <p className="mt-0.5 text-[10px] text-success">
                            Join sugerido: {preferred}
                          </p>
                        )}
                      </div>
                      <Icon name="add" className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}

      {tab === "recipes" && (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-0.5">
          <p className="text-[11px] text-muted">
            8 receitas BI prontas para começar em 1 clique.
          </p>
          {EXPLORER_RECIPES.map((recipe) => (
            <button
              key={recipe.id}
              type="button"
              onClick={() => onSelectRecipe(recipe)}
              data-testid={`recipe-${recipe.id}`}
              className="flex items-start gap-2.5 rounded-xl border border-border bg-surface-light/70 p-2.5 text-left transition-colors hover:border-primary/40 hover:bg-primary/5"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Icon name={recipe.icon} className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <p className="truncate text-xs font-semibold text-foreground">{recipe.title}</p>
                  <Badge color="slate">{recipe.category}</Badge>
                </div>
                <p className="mt-0.5 line-clamp-2 text-[11px] text-muted">{recipe.description}</p>
              </div>
            </button>
          ))}
        </div>
      )}

      {tab === "saved" && (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-0.5">
          <div className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-surface-light p-0.5 text-[10px]">
            {(
              [
                { value: "all", label: "Todos" },
                { value: "report", label: "Relatórios" },
                { value: "dashboard", label: "Painéis TV" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setSavedKindFilter(opt.value)}
                className={`rounded px-1.5 py-1 font-medium transition-colors ${
                  savedKindFilter === opt.value
                    ? "bg-surface text-foreground shadow-sm"
                    : "text-muted hover:text-foreground"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {filteredSavedExplorers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted">
              Nenhum modelo salvo neste filtro.
            </div>
          ) : (
            filteredSavedExplorers.map((exp) => (
              <div
                key={exp.id}
                className={`flex items-start justify-between gap-2 rounded-xl border p-2.5 transition-colors ${
                  activeExplorerId === exp.id
                    ? "border-primary/50 bg-primary/10"
                    : "border-border bg-surface-light/70 hover:border-primary/30"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectSaved(exp)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-xs font-semibold text-foreground">{exp.name}</p>
                    <Badge color={exp.kind === "dashboard" ? "primary" : "slate"}>
                      {exp.kind === "dashboard" ? "TV" : "Rel."}
                    </Badge>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[10px] text-muted">
                    <Icon
                      name={exp.visibility === "team" ? "group" : "lock"}
                      className="h-3 w-3"
                    />
                    <span>{exp.visibility === "team" ? "Equipe" : "Pessoal"}</span>
                    <span>•</span>
                    <span>{exp.widgets.length} widgets</span>
                  </div>
                </button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Excluir ${exp.name}`}
                  onClick={() => onDeleteSaved(exp.id)}
                  className="h-7 w-7 p-0 text-muted hover:text-error"
                >
                  <Icon name="delete" className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
