import type { ReactNode } from 'react';

export type FormActionDockStatus = 'clean' | 'dirty' | 'saving';

const STATUS_MESSAGES: Record<FormActionDockStatus, string> = {
  clean: 'Sem alterações pendentes',
  dirty: 'Alterações não salvas',
  saving: 'Salvando alterações…',
};

export interface FormActionDockProps {
  /** Nome acessível da região que contém as ações do formulário. */
  label: string;
  status: FormActionDockStatus;
  children: ReactNode;
}

/**
 * Barra de ações compartilhada pelos formulários de edição (scripts e templates).
 *
 * O offset e o visual vêm das classes abaixo; o respiro correspondente no
 * formulário e o desconto do padding do <main> vêm das regras globais de
 * `[data-form-action-dock]`. Assim os dois formulários recebem o mesmo espaço
 * sem duplicar margens negativas. O status ao vivo evita que o salvamento
 * pareça inerte.
 */
export function FormActionDock({ label, status, children }: FormActionDockProps) {
  return (
    <div
      role="region"
      aria-label={label}
      data-form-action-dock
      className="sticky bottom-[var(--form-action-dock-bottom)] z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface/95 px-4 py-3 shadow-lg backdrop-blur"
    >
      <div
        role="status"
        aria-live="polite"
        className={`text-xs ${status === 'dirty' ? 'text-warning' : 'text-muted'}`}
      >
        {STATUS_MESSAGES[status]}
      </div>
      <div className="flex items-center gap-3">{children}</div>
    </div>
  );
}
