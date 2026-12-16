import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button, Icon } from '@/components/ui';

export interface MobileFilterDrawerProps {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  activeCount?: number;
  title?: string;
  onClear?: () => void;
  children: ReactNode;
  triggerClassName?: string;
}

/**
 * Gatilho + Bottom Sheet de filtros para telas pequenas (< 640px).
 * Evita que barras com múltiplos selects e inputs empurrem a lista principal
 * para fora da primeira dobra no celular.
 */
export function MobileFilterDrawer({
  open,
  onOpen,
  onClose,
  activeCount = 0,
  title = 'Filtros',
  onClear,
  children,
  triggerClassName = '',
}: MobileFilterDrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    panelRef.current?.focus();

    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  return (
    <>
      <button
        type="button"
        onClick={onOpen}
        aria-expanded={open}
        aria-label={activeCount > 0 ? `${title} (${activeCount} ativo${activeCount > 1 ? 's' : ''})` : title}
        className={`relative inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium transition-colors sm:hidden ${
          activeCount > 0
            ? 'border-primary/50 bg-primary/10 text-primary'
            : 'border-border bg-surface-light text-foreground hover:bg-surface-hover'
        } ${triggerClassName}`}
      >
        <Icon name="filter_alt" className="h-4 w-4 shrink-0" />
        <span>{title}</span>
        {activeCount > 0 && (
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold text-white">
            {activeCount}
          </span>
        )}
      </button>

      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-[120] flex items-end justify-center bg-overlay backdrop-blur-sm sm:hidden"
            onClick={(event) => {
              if (event.target === event.currentTarget) onClose();
            }}
          >
            <div
              ref={panelRef}
              role="dialog"
              aria-modal="true"
              aria-label={title}
              tabIndex={-1}
              className="animate-modal-in flex max-h-[85dvh] w-full flex-col rounded-t-2xl border-t border-border bg-surface shadow-2xl outline-none"
            >
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-3">
                <div className="flex items-center gap-2">
                  <Icon name="filter_alt" className="h-4 w-4 text-primary" />
                  <h2 className="text-base font-semibold text-foreground">{title}</h2>
                  {activeCount > 0 && (
                    <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary/15 px-1.5 text-xs font-semibold text-primary">
                      {activeCount}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Fechar filtros"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-surface-light hover:text-foreground"
                >
                  <Icon name="close" className="h-5 w-5" />
                </button>
              </div>

              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4">
                {children}
              </div>

              <div className="flex shrink-0 items-center gap-2 border-t border-border px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                {onClear && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="flex-1"
                    onClick={() => {
                      onClear();
                      onClose();
                    }}
                  >
                    Limpar
                  </Button>
                )}
                <Button type="button" className="flex-1" onClick={onClose}>
                  Aplicar
                </Button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
