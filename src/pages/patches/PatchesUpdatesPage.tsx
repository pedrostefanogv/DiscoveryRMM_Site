import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { Badge, Button, Icon, PageHeader, type MaterialSymbolName } from "@/components/ui";
import PatchesInventory from "./PatchesInventory";
import PatchesPending from "./PatchesPending";

export type PatchesUpdatesTab = "inventory" | "pending";
export type PatchSourceQuickFilter = "all" | "os" | "winget";

interface PatchesUpdatesPageProps {
  initialTab?: PatchesUpdatesTab;
}

const TABS: { id: PatchesUpdatesTab; label: string; icon: MaterialSymbolName }[] = [
  { id: "inventory", label: "Por atualização (Inventário)", icon: "inventory" },
  { id: "pending", label: "Por agente (Pendências)", icon: "desktop_windows" },
];

const SOURCE_FILTERS: { id: PatchSourceQuickFilter; label: string }[] = [
  { id: "all", label: "Todos" },
  { id: "os", label: "SO" },
  { id: "winget", label: "Winget" },
];

export default function PatchesUpdatesPage({
  initialTab = "inventory",
}: PatchesUpdatesPageProps) {
  const [activeTab, setActiveTab] = useState<PatchesUpdatesTab>(initialTab);
  const [sourceFilter, setSourceFilter] = useState<PatchSourceQuickFilter>("all");
  const tabRefs = useRef<Record<PatchesUpdatesTab, HTMLButtonElement | null>>({
    inventory: null,
    pending: null,
  });

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const selectTab = (tab: PatchesUpdatesTab) => {
    setActiveTab(tab);
    tabRefs.current[tab]?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const target = TABS[nextIndex];
    selectTab(target.id);
    tabRefs.current[target.id]?.focus();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Atualizações e Pendências"
        description="Acompanhe atualizações por KB/pacote ou pendências por agente em um único painel."
      >
        <div
          role="group"
          aria-label="Filtrar origem da atualização"
          className="flex items-center gap-1 rounded-xl border border-border bg-surface p-1"
        >
          {SOURCE_FILTERS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setSourceFilter(opt.id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                sourceFilter === opt.id
                  ? "bg-primary text-white"
                  : "text-muted hover:text-foreground"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <Link to="/patches/rings">
          <Button variant="secondary" size="sm">
            <Icon name="account_tree" className="h-4 w-4" />
            Anéis de Patch
          </Button>
        </Link>
      </PageHeader>

      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <span>Origens:</span>
        <Badge color="primary">Windows Update</Badge>
        <Badge color="accent">Winget</Badge>
        {sourceFilter !== "all" && (
          <span className="text-foreground">
            · Filtro rápido: <strong>{sourceFilter === "os" ? "SO" : "Winget"}</strong>
          </span>
        )}
      </div>

      <div
        role="tablist"
        aria-label="Visões de atualizações e pendências"
        className="flex flex-nowrap items-center gap-1 overflow-x-auto border-b border-border"
      >
        {TABS.map((tab, index) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el;
              }}
              id={`patches-updates-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => selectTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={`relative flex-none inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
                isSelected
                  ? "text-foreground after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-primary"
                  : "text-muted hover:text-foreground"
              }`}
            >
              <Icon name={tab.icon} className="h-4 w-4" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        aria-labelledby={`patches-updates-tab-${activeTab}`}
        tabIndex={0}
      >
        {activeTab === "inventory" && <PatchesInventory embedded sourceFilter={sourceFilter} />}
        {activeTab === "pending" && <PatchesPending embedded sourceFilter={sourceFilter} />}
      </div>
    </div>
  );
}
