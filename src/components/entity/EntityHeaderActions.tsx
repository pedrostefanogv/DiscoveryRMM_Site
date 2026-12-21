import { useCallback, useEffect, useRef, useState } from 'react';
import type { DashboardWindow } from '@/api/dashboard';
import { Badge, Button, Icon, type MaterialSymbolName } from '@/components/ui';
import { WindowSelector } from './WindowSelector';

export interface EntityHeaderActionItem {
  id: string;
  label: string;
  icon: MaterialSymbolName;
  onClick: () => void;
  disabled?: boolean;
  /** Tooltip no desktop e subtítulo explicativo no menu mobile quando desabilitado. */
  title?: string;
  variant?: 'default' | 'danger';
  /** No desktop, exibe apenas o ícone (com aria-label = label). */
  iconOnlyDesktop?: boolean;
}

interface EntityHeaderActionsProps {
  isActive: boolean;
  range: DashboardWindow;
  onRangeChange: (value: DashboardWindow) => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  /** Título exibido no cabeçalho da folha de ações no mobile. */
  menuTitle: string;
  actions: EntityHeaderActionItem[];
}

/**
 * Barra de controles de cabeçalho para páginas de detalhe (ClientDetail / SiteDetail).
 * - Desktop (sm+): mantém todos os controles e ações inline.
 * - Mobile (< sm): organiza em 2 linhas compactas (Status + Janela; Atualizar + Menu "Ações").
 */
export function EntityHeaderActions({
  isActive,
  range,
  onRangeChange,
  onRefresh,
  isRefreshing,
  menuTitle,
  actions,
}: EntityHeaderActionsProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  const dismissMenu = useCallback((restoreFocus = true) => {
    setMenuOpen(false);
    if (restoreFocus) {
      requestAnimationFrame(() => {
        triggerRef.current?.focus();
      });
    }
  }, []);

  useEffect(() => {
    if (!menuOpen) return;

    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        dismissMenu(true);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [menuOpen, dismissMenu]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(min-width: 640px)');
    const handleChange = (event: MediaQueryListEvent) => {
      if (event.matches) setMenuOpen(false);
    };
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  const regularActions = actions.filter((action) => action.variant !== 'danger');
  const dangerActions = actions.filter((action) => action.variant === 'danger');

  return (
    <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
      {/* Linha 1 no mobile: status + seletor de janela */}
      <div className="flex w-full items-center justify-between gap-2 sm:contents">
        <Badge color={isActive ? 'success' : 'slate'} className="shrink-0">
          {isActive ? 'Ativo' : 'Inativo'}
        </Badge>
        <div className="shrink-0">
          <WindowSelector value={range} onChange={onRangeChange} />
        </div>
      </div>

      {/* Linha 2 no mobile: ação principal (Atualizar) + menu de ações secundárias */}
      <div className="flex w-full items-center gap-2 sm:contents">
        <Button
          size="sm"
          variant="secondary"
          onClick={onRefresh}
          disabled={isRefreshing}
          className="flex-1 justify-center whitespace-nowrap sm:flex-none"
        >
          <Icon name="refresh" className={`h-4 w-4 shrink-0 ${isRefreshing ? 'animate-spin' : ''}`} /> Atualizar
        </Button>

        {actions.length > 0 && (
          <button
            ref={triggerRef}
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label="Mais ações"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-border bg-surface-light px-3.5 py-1.5 text-xs font-semibold text-foreground transition-all duration-200 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:hidden"
          >
            <Icon name="more_vert" className="h-4 w-4 shrink-0" /> Ações
          </button>
        )}

        {/* Ações secundárias inline no desktop — wrapper evita conflito hidden vs inline-flex do Button */}
        <div className="hidden sm:contents">
          {actions.map((action) => {
            const isDanger = action.variant === 'danger';
            return (
              <Button
                key={action.id}
                size="sm"
                variant={isDanger ? 'danger' : 'ghost'}
                onClick={action.onClick}
                disabled={action.disabled}
                title={action.title}
                aria-label={action.iconOnlyDesktop ? action.label : undefined}
              >
                <Icon name={action.icon} className="h-4 w-4 shrink-0" />
                {!action.iconOnlyDesktop && action.label}
              </Button>
            );
          })}
        </div>
      </div>

      {/* Folha de ações no mobile */}
      {menuOpen && (
        <>
          <div
            aria-hidden="true"
            onClick={() => dismissMenu(true)}
            className="fixed inset-0 z-40 bg-overlay backdrop-blur-sm sm:hidden"
          />
          <div
            role="menu"
            aria-label={menuTitle}
            className="fixed inset-x-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-50 max-h-[75dvh] overflow-y-auto rounded-2xl border border-border bg-surface p-1.5 shadow-2xl sm:hidden"
          >
            <div className="flex items-center justify-between border-b border-border px-3 py-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                {menuTitle}
              </span>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={() => dismissMenu(true)}
                aria-label="Fechar ações"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-light hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <Icon name="close" className="h-4 w-4" />
              </button>
            </div>

            <div className="py-1">
              {regularActions.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  role="menuitem"
                  disabled={action.disabled}
                  onClick={() => {
                    if (action.disabled) return;
                    dismissMenu(false);
                    action.onClick();
                  }}
                  className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-foreground transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:cursor-not-allowed disabled:opacity-55"
                >
                  <Icon name={action.icon} className="h-5 w-5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{action.label}</span>
                    {action.disabled && action.title && (
                      <span className="block text-xs text-muted">{action.title}</span>
                    )}
                  </span>
                </button>
              ))}
            </div>

            {dangerActions.length > 0 && (
              <div className="border-t border-border pt-1">
                {dangerActions.map((action) => (
                  <button
                    key={action.id}
                    type="button"
                    role="menuitem"
                    disabled={action.disabled}
                    onClick={() => {
                      if (action.disabled) return;
                      dismissMenu(false);
                      action.onClick();
                    }}
                    className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-red-700 transition-colors hover:bg-danger/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/60 disabled:cursor-not-allowed disabled:opacity-55 dark:text-red-300"
                  >
                    <Icon name={action.icon} className="h-5 w-5 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block">{action.label}</span>
                      {action.disabled && action.title && (
                        <span className="block text-xs font-normal text-muted">{action.title}</span>
                      )}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
