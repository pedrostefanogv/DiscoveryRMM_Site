import { useCallback } from "react";
import { Icon, type MaterialSymbolName } from "@/components/ui";
import { useNavigate } from "react-router-dom";

import type { UniversalSearchResult } from "@/api";

// ── Icon map ──────────────────────────────────────────

const ENTITY_ICONS: Record<string, MaterialSymbolName> = {
agents: "desktop_windows",
clients: "apartment",
sites: "layers",
tickets: "confirmation_number",
software: "inventory_2",
};

const ENTITY_COLORS: Record<string, string> = {
  agents: "text-cyan-700 dark:text-cyan-400",
  clients: "text-violet-700 dark:text-violet-400",
  sites: "text-amber-700 dark:text-amber-400",
  tickets: "text-rose-700 dark:text-rose-400",
  software: "text-emerald-700 dark:text-emerald-400",
};

function getEntityIcon(entityType: string) {
  return ENTITY_ICONS[entityType] ?? "search";
}

function getEntityColor(entityType: string) {
  return ENTITY_COLORS[entityType] ?? "text-muted";
}

// ── Props ──────────────────────────────────────────────

interface SearchPaletteProps {
  query: string;
  results: UniversalSearchResult | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
}

function normalizeResultUrl(url: string, entityType: string): string {
  const trimmed = url.trim();

  // O backend pode retornar rota legada de software (/software/:id),
  // mas o frontend atual expõe /software/store e /software/inventory.
  if (entityType === "software" && /^\/software\/[^/]+$/i.test(trimmed)) {
    return "/software/store";
  }

  // Normaliza rota legada de agent (/clients/{}/sites/{}/agents/{})
  // para a rota canônica /agents/:id.
  if (entityType === "agent") {
    const match = trimmed.match(/\/agents\/([a-f0-9-]+)$/i);
    if (match) {
      return `/agents/${match[1]}`;
    }
  }

  return trimmed;
}

// ── Component ──────────────────────────────────────────

export function SearchPalette({
  query,
  results,
  loading,
  error,
  onClose,
}: SearchPaletteProps) {
  const navigate = useNavigate();

  const handleItemClick = useCallback(
    (url: string, entityType: string) => {
      navigate(normalizeResultUrl(url, entityType));
      onClose();
    },
    [navigate, onClose],
  );

  const hasResults = results && results.groups.length > 0;

  return (
    <div className="absolute left-0 right-0 top-full z-50 mt-2 w-full">
      <div className="max-h-[70dvh] overflow-y-auto overscroll-contain rounded-xl border border-border bg-surface/95 p-2 shadow-2xl backdrop-blur-xl">
        {/* Loading */}
        {loading && (
          <div className="flex items-center justify-center gap-2 py-6">
            <Icon name="progress_activity" className="h-5 w-5 animate-spin text-primary" />
            <span className="text-sm text-muted">Buscando...</span>
          </div>
        )}

        {/* Error */}
        {error && !loading && (
          <div className="py-6 text-center">
            <p className="text-sm text-danger">{error}</p>
          </div>
        )}

        {/* Empty state — query >= 3 chars, loaded, no results */}
        {!loading && !error && query.trim().length >= 3 && !hasResults && (
          <div className="flex flex-col items-center gap-2 py-6">
            <Icon name="search" className="h-6 w-6 text-muted" strokeWidth={1.5} />
            <p className="text-sm text-muted">
              Nenhum resultado encontrado para &ldquo;{query.trim()}&rdquo;
            </p>
          </div>
        )}

        {/* Results */}
        {hasResults &&
          results.groups.map((group) => {
            
            const color = getEntityColor(group.entityType);

            return (
              <div key={group.entityType} className="mb-2 last:mb-0">
                {/* Group header */}
                <div className="flex items-center gap-2 px-3 py-1.5">
                  <Icon name={getEntityIcon(group.entityType)} className={`h-4 w-4 ${color}`} />
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                    {group.label}
                  </span>
                </div>

                {/* Items */}
                {group.items.map((item) => {
                  // Cliente · site · usuário logado na máquina. O usuário só vem
                  // nos resultados de agente (mesmo valor exibido no card do agent).
                  const metaParts = [
                    item.clientName,
                    item.siteName,
                    item.entityType === "agent" ? item.loggedUser : null,
                  ].filter((part): part is string => Boolean(part));

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleItemClick(item.url, item.entityType)}
                      className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-surface-light"
                    >
                      <div
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-light ${color}`}
                      >
                        <Icon name={getEntityIcon(group.entityType)} className="h-3.5 w-3.5" />
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">
                          {item.title}
                        </p>
                        {item.subtitle && (
                          <p className="truncate text-xs text-muted">
                            {item.subtitle}
                          </p>
                        )}
                        {metaParts.length > 0 && (
                          <p className="truncate text-xs text-muted">
                            {metaParts.join(" · ")}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            );
          })}

        {/* Footer — total de resultados */}
        {hasResults && (
          <div className="border-t border-border px-3 pt-2">
            <p className="text-xs text-muted">
              {results.totalResults}{" "}
              {results.totalResults === 1 ? "resultado" : "resultados"}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
