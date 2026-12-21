import { useEffect, useRef, type ReactNode, type RefObject } from 'react';

// ─────────────────────────────────────────────────────────────────────────────
// Popover acessível ancorado a um botão do cabeçalho do chat.
//
// Em telas largas é um painel flutuante abaixo do gatilho; em telas estreitas
// vira bottom-sheet com fundo. Fecha por Escape, clique fora ou pelo próprio
// conteúdo, devolve o foco ao gatilho no Escape e mantém Tab dentro do painel.
// Sem portal: fica no DOM do cabeçalho, mas com position:fixed no mobile.
// ─────────────────────────────────────────────────────────────────────────────

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface SupportHeaderPopoverProps {
  id: string;
  open: boolean;
  onClose: () => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
  ariaLabel: string;
  align?: 'left' | 'right';
  children: ReactNode;
}

export function SupportHeaderPopover({
  id,
  open,
  onClose,
  triggerRef,
  ariaLabel,
  align = 'right',
  children,
}: SupportHeaderPopoverProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      onCloseRef.current();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        triggerRef.current?.focus();
        return;
      }
      if (event.key !== 'Tab') return;
      const currentPanel = panelRef.current;
      if (!currentPanel) return;
      const focusables = Array.from(
        currentPanel.querySelectorAll<HTMLElement>(FOCUSABLE),
      );
      if (focusables.length === 0) {
        event.preventDefault();
        currentPanel.focus({ preventScroll: true });
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === currentPanel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);

    const firstFocusable =
      panelRef.current?.querySelector<HTMLElement>(FOCUSABLE) ?? panelRef.current;
    firstFocusable?.focus({ preventScroll: true });

    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, triggerRef]);

  if (!open) return null;

  return (
    <>
      <div
        aria-hidden="true"
        data-testid="support-header-popover-backdrop"
        className="fixed inset-0 z-40 bg-overlay/30 sm:hidden"
      />
      <div
        ref={panelRef}
        id={id}
        role="dialog"
        aria-label={ariaLabel}
        tabIndex={-1}
        className={`fixed inset-x-0 bottom-0 z-50 max-h-[80dvh] overflow-y-auto rounded-t-2xl border-t border-border bg-surface shadow-2xl outline-none sm:absolute sm:inset-auto ${align === 'left' ? 'sm:left-0' : 'sm:right-0'} sm:top-full sm:z-40 sm:mt-1.5 sm:max-h-[70vh] sm:w-96 sm:rounded-xl sm:border sm:border-border sm:shadow-2xl`}
      >
        {children}
      </div>
    </>
  );
}
