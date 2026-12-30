import { Button } from "@/components/ui";
import { LiveMarkdownPreview } from "./components/LiveMarkdownPreview";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

interface Props {
  wizard: ReturnType<typeof import("./hooks/useWizardState").useWizardState>;
  onBack: () => void;
  onNext: () => void;
}

export function StepLayout({ wizard, onBack, onNext }: Props) {
  const { state } = wizard;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const normalizeSubTableField = (field: string, alias: string) =>
    field.startsWith(`${alias}.`) ? field.slice(alias.length + 1) : field;

  const availableSubTableDatasets = state.selectedDatasets.filter(
    (dataset) =>
      !dataset.isPrimary &&
      !state.subTables.some((subTable) => subTable.sourceAlias === dataset.alias),
  );

  const getAvailableFieldsForSubTable = (subTable: typeof state.subTables[number]) => {
    const usedFields = new Set(
      subTable.columns.map((column) =>
        normalizeSubTableField(column.field, subTable.sourceAlias),
      ),
    );

    return wizard.allFields.filter(
      (field) => field.alias === subTable.sourceAlias && !usedFields.has(field.name),
    );
  };

  const addFieldToSubTable = (
    subTableId: string,
    sourceAlias: string,
    selectedField: string,
  ) => {
    const fieldName = normalizeSubTableField(selectedField, sourceAlias);

    const updated = state.subTables.map((subTable) => {
      if (subTable.id !== subTableId) return subTable;

      const alreadyExists = subTable.columns.some(
        (column) =>
          normalizeSubTableField(column.field, subTable.sourceAlias) === fieldName,
      );

      if (alreadyExists) return subTable;

      return {
        ...subTable,
        columns: [
          ...subTable.columns,
          {
            field: fieldName,
            header: fieldName,
            format: "text" as const,
            align: "left" as const,
            sourceAlias,
          },
        ],
      };
    });

    wizard.setField("subTables", updated as any);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-foreground">
          Organize os dados
        </h2>
        <p className="text-sm text-muted">
          Defina agrupamentos, colunas principais e sub-tabelas.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
        {/* Left: Editor */}
        <div className="min-w-0 space-y-6">
          {/* Grouping */}
          <div className="rounded-xl border border-border bg-surface-light p-4">
            <h3 className="mb-3 text-sm font-semibold text-foreground">
              Agrupamento
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">
                  Agrupar por
                </label>
                <select
                  value={state.groupBy}
                  onChange={(e) => wizard.setField("groupBy", e.target.value)}
                  className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground"
                >
                  <option value="" className="bg-surface">
                    Sem agrupamento
                  </option>
                  {wizard.allFields.map((f) => (
                    <option
                      key={f.reference}
                      value={f.reference}
                      className="bg-surface"
                    >
                      {f.reference} ({f.datasetName})
                    </option>
                  ))}
                </select>
              </div>
              {state.groupBy && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">
                    Campo exibido no título
                  </label>
                  <select
                    aria-label="Campo exibido no título do grupo"
                    value={
                      wizard.allFields.find((f) =>
                        state.groupTitleTemplate.includes(`{{${f.reference}}}`),
                      )?.reference ?? ""
                    }
                    onChange={(e) => {
                      const selectedField = e.target.value;
                      if (!selectedField) {
                        wizard.setField("groupTitleTemplate", "{{value}} ({{count}})");
                      } else {
                        wizard.setField(
                          "groupTitleTemplate",
                          `{{${selectedField}}} ({{count}})`,
                        );
                      }
                    }}
                    className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground"
                  >
                    <option value="" className="bg-surface">
                      Valor do agrupamento (&#123;&#123;value&#125;&#125;)
                    </option>
                    {wizard.allFields.map((f) => (
                      <option
                        key={f.reference}
                        value={f.reference}
                        className="bg-surface"
                      >
                        {f.reference} ({f.datasetName})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            {state.groupBy && (
              <div className="mt-3 space-y-2">
                <div>
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-medium text-muted">
                      Modelo do título do grupo (opcional)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          wizard.setField(
                            "groupTitleTemplate",
                            state.groupTitleTemplate
                              ? `${state.groupTitleTemplate} {{value}}`
                              : "{{value}}",
                          )
                        }
                        className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground hover:text-foreground"
                        title="Inserir valor da chave de agrupamento"
                      >
                        + &#123;&#123;value&#125;&#125;
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          wizard.setField(
                            "groupTitleTemplate",
                            state.groupTitleTemplate
                              ? `${state.groupTitleTemplate} ({{count}})`
                              : "{{value}} ({{count}})",
                          )
                        }
                        className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground hover:text-foreground"
                        title="Inserir quantidade de registros do grupo"
                      >
                        + &#123;&#123;count&#125;&#125;
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    placeholder="Ex: {{value}} ({{count}})"
                    value={state.groupTitleTemplate}
                    onChange={(e) =>
                      wizard.setField("groupTitleTemplate", e.target.value)
                    }
                    className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground placeholder-muted"
                  />
                  <p className="mt-1 text-[11px] text-muted">
                    Você pode agrupar por um ID único (ex.: <code className="font-mono">agentId</code>) e exibir outro campo no título (ex.: <code className="font-mono">&#123;&#123;hw.agentHostname&#125;&#125;</code>).
                  </p>
                </div>
                <label className="flex items-center gap-2 text-sm text-muted">
                  <input
                    type="checkbox"
                    checked={state.hideGroupColumn}
                    onChange={(e) =>
                      wizard.setField("hideGroupColumn", e.target.checked)
                    }
                  />
                  Ocultar coluna de agrupamento
                </label>
              </div>
            )}
          </div>

          {/* Main columns */}
          <div className="rounded-xl border border-border bg-surface-light p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">
                📋 Tabela Principal
              </h3>
              <select
                aria-label="Adicionar coluna à tabela principal"
                onChange={(e) => {
                  if (e.target.value) wizard.addColumn(e.target.value);
                  e.target.value = "";
                }}
                className="rounded-lg border border-border bg-surface-light px-2 py-1 text-xs text-foreground"
                defaultValue=""
              >
                <option value="" className="bg-surface">
                  + Adicionar coluna
                </option>
                {wizard.allFields.map((f) => (
                  <option
                    key={f.reference}
                    value={f.reference}
                    className="bg-surface"
                  >
                    {f.reference}
                  </option>
                ))}
              </select>
            </div>
            {state.columns.length === 0 ? (
              <p className="text-xs text-muted">
                Nenhuma coluna. Adicione campos acima.
              </p>
            ) : (
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={(event: DragEndEvent) => {
                  const { active, over } = event;
                  if (over && active.id !== over.id) {
                    const oldIndex = state.columns.findIndex((_, i) => `col-${i}` === active.id);
                    const newIndex = state.columns.findIndex((_, i) => `col-${i}` === over.id);
                    if (oldIndex !== -1 && newIndex !== -1) {
                      const reordered = [...state.columns];
                      const [moved] = reordered.splice(oldIndex, 1);
                      reordered.splice(newIndex, 0, moved);
                      wizard.setColumns(reordered);
                    }
                  }
                }}
              >
                <div className="overflow-x-auto">
                  <table className="min-w-full text-xs text-muted-foreground">
                    <thead>
                      <tr className="border-b border-border text-muted">
                        <th className="w-6 px-1 py-1" />
                        <th className="px-2 py-1 text-left">Campo</th>
                        <th className="px-2 py-1 text-left">Label</th>
                        <th className="px-2 py-1 text-left">Formato</th>
                        <th className="px-2 py-1 text-left">Alinhamento</th>
                        <th />
                      </tr>
                    </thead>
                    <SortableContext
                      items={state.columns.map((_, i) => `col-${i}`)}
                      strategy={verticalListSortingStrategy}
                    >
                      <tbody>
                        {state.columns.map((col, i) => (
                          <SortableRow key={`${col.field}-${i}`} id={`col-${i}`} fieldName={col.field}>
                            <td className="px-2 py-1">
                              <span className="rounded bg-surface-light px-1.5 py-0.5 text-[11px] text-muted-foreground">
                                {col.field}
                              </span>
                            </td>
                            <td className="px-2 py-1">
                              <input
                                aria-label={`Label da coluna ${col.field}`}
                                value={col.header}
                                onChange={(e) =>
                                  wizard.updateColumn(i, { header: e.target.value })
                                }
                                className="w-28 rounded border border-border bg-surface-light px-1.5 py-0.5 text-foreground"
                              />
                            </td>
                            <td className="px-2 py-1">
                              <select
                                aria-label={`Formato da coluna ${col.field}`}
                                value={col.format}
                                onChange={(e) =>
                                  wizard.updateColumn(i, { format: e.target.value as any })
                                }
                                className="rounded border border-border bg-surface-light px-1.5 py-0.5 text-foreground"
                              >
                                <option value="text" className="bg-surface">texto</option>
                                <option value="number" className="bg-surface">número</option>
                                <option value="date" className="bg-surface">data</option>
                                <option value="datetime" className="bg-surface">data/hora</option>
                              </select>
                            </td>
                            <td className="px-2 py-1">
                              <select
                                aria-label={`Alinhamento da coluna ${col.field}`}
                                value={col.align}
                                onChange={(e) =>
                                  wizard.updateColumn(i, { align: e.target.value as any })
                                }
                                className="rounded border border-border bg-surface-light px-1.5 py-0.5 text-foreground"
                              >
                                <option value="left" className="bg-surface">←</option>
                                <option value="center" className="bg-surface">↔</option>
                                <option value="right" className="bg-surface">→</option>
                              </select>
                            </td>
                            <td className="px-2 py-1">
                              <button
                                type="button"
                                onClick={() => wizard.removeColumn(i)}
                                className="text-danger hover:text-danger"
                                title="Remover"
                                aria-label={`Remover coluna ${col.field}`}
                              >
                                ✕
                              </button>
                            </td>
                          </SortableRow>
                        ))}
                      </tbody>
                    </SortableContext>
                  </table>
                </div>
              </DndContext>
            )}
          </div>

          {/* KPIs / Resumos (summaries) */}
          <div className="rounded-xl border border-border bg-surface-light p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  KPIs / Resumos
                </h3>
                <p className="text-[11px] text-muted">
                  Totais e métricas exibidas no resumo executivo do relatório.
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  const next = [
                    ...state.summaries,
                    {
                      label: `Resumo ${state.summaries.length + 1}`,
                      aggregate: "count" as const,
                      field: "",
                    },
                  ];
                  wizard.setField("summaries", next);
                }}
              >
                + Adicionar KPI
              </Button>
            </div>
            {state.summaries.length === 0 ? (
              <p className="text-xs text-muted">
                Nenhum KPI configurado. Adicione métricas como contagem, soma ou média.
              </p>
            ) : (
              <div className="space-y-2">
                {state.summaries.map((summary, idx) => {
                  const agg = summary.aggregate ?? "count";
                  const needsField = agg !== "count";
                  return (
                    <div
                      key={idx}
                      className="grid gap-2 rounded-lg border border-border bg-surface/60 p-2.5 sm:grid-cols-[minmax(0,1fr)_120px_minmax(0,1fr)_auto] sm:items-center"
                    >
                      <input
                        aria-label={`Rótulo do KPI ${idx + 1}`}
                        type="text"
                        placeholder="Ex: Total de equipamentos"
                        value={summary.label}
                        onChange={(e) => {
                          const next = state.summaries.map((s, i) =>
                            i === idx ? { ...s, label: e.target.value } : s,
                          );
                          wizard.setField("summaries", next);
                        }}
                        className="rounded border border-border bg-surface-light px-2 py-1 text-xs text-foreground placeholder-muted"
                      />
                      <select
                        aria-label={`Agregação do KPI ${idx + 1}`}
                        value={agg}
                        onChange={(e) => {
                          const nextAgg = e.target.value as "count" | "sum" | "avg" | "min" | "max";
                          const next = state.summaries.map((s, i) =>
                            i === idx
                              ? {
                                  ...s,
                                  aggregate: nextAgg,
                                  field: nextAgg === "count" ? "" : s.field ?? "",
                                }
                              : s,
                          );
                          wizard.setField("summaries", next);
                        }}
                        className="rounded border border-border bg-surface-light px-2 py-1 text-xs text-foreground"
                      >
                        <option value="count" className="bg-surface">Contagem (count)</option>
                        <option value="sum" className="bg-surface">Soma (sum)</option>
                        <option value="avg" className="bg-surface">Média (avg)</option>
                        <option value="min" className="bg-surface">Mínimo (min)</option>
                        <option value="max" className="bg-surface">Máximo (max)</option>
                      </select>
                      <select
                        aria-label={`Campo do KPI ${idx + 1}`}
                        disabled={!needsField}
                        value={summary.field ?? ""}
                        onChange={(e) => {
                          const next = state.summaries.map((s, i) =>
                            i === idx ? { ...s, field: e.target.value } : s,
                          );
                          wizard.setField("summaries", next);
                        }}
                        className="rounded border border-border bg-surface-light px-2 py-1 text-xs text-foreground disabled:opacity-50"
                      >
                        <option value="" className="bg-surface">
                          {needsField ? "Selecione um campo..." : "Todos os registros"}
                        </option>
                        {wizard.allFields.map((f) => (
                          <option key={f.reference} value={f.reference} className="bg-surface">
                            {f.reference}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          wizard.setField(
                            "summaries",
                            state.summaries.filter((_, i) => i !== idx),
                          );
                        }}
                        className="justify-self-end px-2 py-1 text-xs text-danger hover:opacity-80"
                        aria-label={`Remover KPI ${idx + 1}`}
                        title="Remover KPI"
                      >
                        ✕
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Sub-tables */}
          <div className="rounded-xl border border-border bg-surface-light p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">
                📑 Sub-tabelas
              </h3>
              <Button
                onClick={() => {
                  const ds = availableSubTableDatasets[0];
                  if (ds) {
                    wizard.addSubTable(
                      ds.alias,
                      ds.catalogItem.name ?? ds.alias,
                    );
                  }
                }}
                disabled={availableSubTableDatasets.length === 0}
                variant="secondary"
                className="text-xs"
              >
                + Adicionar
              </Button>
            </div>
            {state.subTables.length === 0 ? (
              <p className="text-xs text-muted">
                {state.selectedDatasets.length < 2
                  ? "Adicione mais datasets no passo anterior para criar sub-tabelas."
                  : "Clique em '+ Adicionar' para criar a sub-tabela do dataset secundário."}
              </p>
            ) : (
              <div className="space-y-4">
                {state.subTables.map((st) => {
                  const availableFields = getAvailableFieldsForSubTable(st);

                  return (
                    <div
                      key={st.id}
                      className="rounded-lg border border-border bg-black/10 p-3"
                    >
                      <div className="mb-2 flex items-center justify-between">
                        <input
                          value={st.title}
                          onChange={(e) => {
                            const updated = state.subTables.map((s) =>
                              s.id === st.id
                                ? { ...s, title: e.target.value }
                                : s,
                            );
                            wizard.setField("subTables", updated as any);
                          }}
                          className="rounded border border-border bg-surface-light px-2 py-1 text-sm font-medium text-foreground"
                        />
                        <button
                          onClick={() => wizard.removeSubTable(st.id)}
                          className="text-xs text-danger hover:text-danger"
                        >
                          Remover
                        </button>
                      </div>

                      <div className="mb-2">
                        <select
                          onChange={(e) => {
                            if (e.target.value) {
                              addFieldToSubTable(st.id, st.sourceAlias, e.target.value);
                            }
                            e.target.value = "";
                          }}
                          className="w-full rounded border border-border bg-surface-light px-2 py-1 text-xs text-foreground disabled:opacity-60"
                          defaultValue=""
                          disabled={availableFields.length === 0}
                        >
                          <option value="" className="bg-surface">
                            {availableFields.length === 0
                              ? "Todos os campos adicionados"
                              : "+ Adicionar campo"}
                          </option>
                          {availableFields.map((field) => (
                            <option
                              key={field.reference}
                              value={field.name}
                              className="bg-surface"
                            >
                              {field.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      {st.columns.length === 0 ? (
                        <p className="text-xs text-muted">
                          Nenhuma coluna nesta sub-tabela.
                        </p>
                      ) : (
                        <div className="overflow-x-auto">
                        <table className="min-w-full text-xs text-muted-foreground">
                          <thead>
                            <tr className="border-b border-border text-muted">
                              <th className="px-1 py-1 text-left">Campo</th>
                              <th className="px-1 py-1 text-left">Label</th>
                              <th />
                            </tr>
                          </thead>
                          <tbody>
                            {st.columns.map((col, ci) => (
                              <tr key={ci} className="border-b border-border">
                                <td className="px-1 py-1">
                                  <span className="text-[11px] text-muted">
                                    {normalizeSubTableField(col.field, st.sourceAlias)}
                                  </span>
                                </td>
                                <td className="px-1 py-1">
                                  <input
                                    value={col.header}
                                    onChange={(e) => {
                                      const updated = state.subTables.map((s) =>
                                        s.id === st.id
                                          ? {
                                              ...s,
                                              columns: s.columns.map((c, j) =>
                                                j === ci
                                                  ? {
                                                      ...c,
                                                      header: e.target.value,
                                                    }
                                                  : c,
                                              ),
                                            }
                                          : s,
                                      );
                                      wizard.setField("subTables", updated as any);
                                    }}
                                    className="w-24 rounded border border-border bg-surface-light px-1.5 py-0.5 text-foreground"
                                  />
                                </td>
                                <td className="px-1 py-1">
                                  <button
                                    onClick={() => {
                                      const updated = state.subTables.map((s) =>
                                        s.id === st.id
                                          ? {
                                              ...s,
                                              columns: s.columns.filter(
                                                (_, j) => j !== ci,
                                              ),
                                            }
                                          : s,
                                      );
                                      wizard.setField("subTables", updated as any);
                                    }}
                                    className="text-danger hover:text-danger"
                                  >
                                    ✕
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Live Preview */}
        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
          <h3 className="mb-3 text-sm font-semibold text-emerald-700 dark:text-emerald-200">
            👁 Preview ao vivo
          </h3>
          <LiveMarkdownPreview wizard={wizard} />
        </div>
      </div>

      {/* Actions */}
      <div className="flex justify-between">
        <Button onClick={onBack} variant="secondary">
          ← Voltar
        </Button>
        <Button onClick={onNext} variant="primary">
          Próximo: Metadados →
        </Button>
      </div>
    </div>
  );
}

/** Draggable table row wrapper for @dnd-kit (drag handle isolated to button) */
function SortableRow({ id, fieldName, children }: { id: string; fieldName: string; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };
  return (
    <tr ref={setNodeRef} style={style} className="border-b border-border">
      <td className="px-1 py-1 text-center">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Reordenar coluna ${fieldName}`}
          className="cursor-grab active:cursor-grabbing text-muted hover:text-foreground px-1"
        >
          ⠿
        </button>
      </td>
      {children}
    </tr>
  );
}
