import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon } from "./Icon";

export interface SearchableSelectOption {
  value: string;
  label: string;
  sublabel?: string;
  badge?: string;
  badgeTone?: "success" | "muted" | "warning" | "primary";
  disabled?: boolean;
}

export interface SearchableSelectProps {
  label?: string;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  value: string;
  options: SearchableSelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  clearable?: boolean;
  className?: string;
}

const BADGE_CLASSES: Record<NonNullable<SearchableSelectOption["badgeTone"]>, string> = {
  success: "bg-success/15 text-success",
  warning: "bg-warning/15 text-warning",
  primary: "bg-primary/15 text-primary",
  muted: "bg-surface-light text-muted",
};

/**
 * Dropdown pesquisável por rótulo/subrótulo com navegação por teclado e limpeza rápida.
 */
export function SearchableSelect({
  label,
  placeholder = "Selecione...",
  searchPlaceholder = "Buscar...",
  emptyText = "Nenhum item encontrado.",
  value,
  options,
  onChange,
  disabled = false,
  clearable = true,
  className = "",
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const labelId = useId();

  const selected = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.sublabel?.toLowerCase().includes(q) ?? false) ||
        (opt.badge?.toLowerCase().includes(q) ?? false),
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
    } else {
      setQuery("");
    }
  }, [open]);

  return (
    <div ref={containerRef} className={`relative space-y-1 ${className}`}>
      {label && (
        <label id={labelId} className="block text-sm font-medium text-muted-foreground">
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        <button
          type="button"
          disabled={disabled}
          aria-labelledby={label ? labelId : undefined}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={open ? listId : undefined}
          onClick={() => setOpen((prev) => !prev)}
          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-border bg-surface-light px-3 py-2 text-left text-sm text-foreground transition-colors hover:border-primary/40 focus-visible:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0"
        >
          <span className="min-w-0 flex-1 truncate">
            {selected ? (
              <span className="inline-flex items-center gap-2">
                <span className="truncate font-medium">{selected.label}</span>
                {selected.badge && (
                  <span
                    className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                      BADGE_CLASSES[selected.badgeTone ?? "muted"]
                    }`}
                  >
                    {selected.badge}
                  </span>
                )}
              </span>
            ) : (
              <span className="text-muted">{placeholder}</span>
            )}
          </span>
          <Icon name={open ? "expand_less" : "expand_more"} className="h-4 w-4 shrink-0 text-muted" />
        </button>

        {clearable && value && !disabled && (
          <button
            type="button"
            aria-label={`Limpar ${label ?? "seleção"}`}
            onClick={(e) => {
              e.stopPropagation();
              onChange("");
            }}
            className="absolute right-8 inline-flex h-6 w-6 items-center justify-center rounded-md text-muted hover:bg-surface-hover hover:text-foreground"
          >
            <Icon name="close" className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div
          id={listId}
          role="listbox"
          aria-label={label ?? "Opções"}
          className="absolute z-50 mt-1 w-full rounded-xl border border-border bg-surface p-1.5 shadow-xl"
        >
          <div className="relative mb-1.5">
            <Icon
              name="search"
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted"
            />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full rounded-lg border border-border bg-surface-light py-1.5 pl-8 pr-2.5 text-xs text-foreground placeholder-muted outline-none focus:border-primary/60"
            />
          </div>

          <div className="max-h-56 overflow-y-auto space-y-0.5">
            {filtered.length === 0 ? (
              <div className="px-2.5 py-3 text-center text-xs text-muted">{emptyText}</div>
            ) : (
              filtered.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                      isSelected
                        ? "bg-primary/15 text-primary"
                        : "text-foreground hover:bg-surface-light"
                    } disabled:cursor-not-allowed disabled:opacity-50`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{opt.label}</div>
                      {opt.sublabel && (
                        <div className="truncate text-[11px] text-muted">{opt.sublabel}</div>
                      )}
                    </div>
                    {opt.badge && (
                      <span
                        className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                          BADGE_CLASSES[opt.badgeTone ?? "muted"]
                        }`}
                      >
                        {opt.badge}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
