import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Icon } from "./Icon";

export interface HelpHintProps {
  title?: string;
  children: ReactNode;
  className?: string;
  align?: "left" | "right";
  label?: string;
}

/**
 * Ícone discreto de ajuda contextual (oculto por padrão).
 * Abre/fecha ao clicar, fecha com Escape ou clique fora.
 */
export function HelpHint({
  title,
  children,
  className = "",
  align = "left",
  label = "Mostrar ajuda",
}: HelpHintProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLSpanElement>(null);
  const contentId = useId();

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <span ref={containerRef} className={`relative inline-flex items-center align-middle ${className}`}>
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? contentId : undefined}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className={`inline-flex h-5 w-5 items-center justify-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40 ${
          open
            ? "bg-primary/15 text-primary"
            : "text-muted hover:bg-surface-light hover:text-foreground"
        }`}
      >
        <Icon name="help" className="h-3.5 w-3.5" />
      </button>

      {open && (
        <div
          id={contentId}
          role="region"
          aria-label={title ?? "Ajuda"}
          className={`absolute top-full z-50 mt-1.5 w-72 max-w-[min(18rem,calc(100vw-2rem))] rounded-xl border border-border bg-surface p-3 text-left text-xs leading-relaxed text-foreground shadow-xl ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {title && <div className="mb-1 font-semibold text-foreground">{title}</div>}
          <div className="space-y-1 text-muted">{children}</div>
        </div>
      )}
    </span>
  );
}

interface FieldLabelWithHelpProps {
  label: string;
  helpTitle?: string;
  help: ReactNode;
  align?: "left" | "right";
}

/** Rótulo de campo com ícone de ajuda clicável (oculto por padrão). */
export function FieldLabelWithHelp({
  label,
  helpTitle,
  help,
  align = "left",
}: FieldLabelWithHelpProps) {
  return (
    <span className="mb-1 inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
      <span>{label}</span>
      <HelpHint title={helpTitle ?? label} align={align} label={`Ajuda sobre ${label}`}>
        {help}
      </HelpHint>
    </span>
  );
}
