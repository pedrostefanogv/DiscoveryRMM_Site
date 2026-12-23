import { useId } from 'react';
import type { InputHTMLAttributes, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export function Input({ label, error, hint, className = '', id, ...props }: InputProps) {
  const generatedId = useId();
  // Id único por instância: derivar do rótulo criava ids duplicados quando dois
  // formulários com o mesmo rótulo ficavam montados ao mesmo tempo (ex.: aba +
  // modal), e o `<label>` de um focava o campo do outro.
  const inputId = id ?? generatedId;
  const helpId = `${inputId}-help`;
  return (
    <div className="space-y-1">
      {label && (
        <label htmlFor={inputId} className="block text-sm font-medium text-muted-foreground">
          {label}
        </label>
      )}
      <input
        id={inputId}
        aria-invalid={Boolean(error)}
        aria-describedby={error || hint ? helpId : undefined}
        className={`w-full rounded-xl border border-border bg-surface-light px-3 py-2 min-h-11 text-sm text-foreground placeholder-muted outline-none transition-colors focus-visible:border-primary/60 focus-visible:ring-2 focus-visible:ring-primary/30 sm:min-h-0 ${
          error ? 'border-danger/50' : ''
        } ${className}`}
        {...props}
      />
      {error && <p id={helpId} className="text-xs text-danger">{error}</p>}
      {hint && !error && <p id={helpId} className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  /** Rótulo do <optgroup>; opções do mesmo grupo são reunidas juntas. */
  group?: string;
}

type SelectOptionChunk = { group?: string; options: SelectOption[] };

/**
 * Agrupa opções por `group` preservando a ordem de primeira aparição do grupo.
 * Opções sem grupo ficam soltas; opções do mesmo grupo ficam contíguas (mesmo
 * que estivessem espalhadas na lista original).
 */
export function groupSelectOptions(options: SelectOption[]): SelectOptionChunk[] {
  const chunks: SelectOptionChunk[] = [];
  const indexByGroup = new Map<string, number>();
  for (const option of options) {
    const group = option.group?.trim();
    if (!group) {
      chunks.push({ options: [option] });
      continue;
    }
    const existing = indexByGroup.get(group);
    if (existing === undefined) {
      indexByGroup.set(group, chunks.length);
      chunks.push({ group, options: [option] });
    } else {
      chunks[existing].options.push(option);
    }
  }
  return chunks;
}

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  options: SelectOption[];
  hint?: string;
  error?: string;
  /**
   * Quando false, o select se dimensiona pelo texto da maior opção (em vez de
   * ocupar 100% do contêiner). Útil em barras de filtro, onde o texto não pode
   * ser cortado.
   */
  fullWidth?: boolean;
}

export function Select({ label, options, className = '', id, hint, error, fullWidth = true, ...props }: SelectProps) {
  const generatedId = useId();
  // Ver comentário em Input: id único por instância, nunca derivado do rótulo.
  const selectId = id ?? generatedId;
  const helpId = `${selectId}-help`;
  return (
    <div className={fullWidth ? 'space-y-1' : 'w-auto shrink-0 space-y-1'}>
      {label && (
        <label htmlFor={selectId} className="block text-sm font-medium text-muted-foreground">
          {label}
        </label>
      )}
      <select
        id={selectId}
        aria-invalid={Boolean(error)}
        aria-describedby={error || hint ? helpId : undefined}
        className={`${fullWidth ? 'w-full' : 'w-auto'} rounded-xl border border-input-border bg-input px-3 py-2 min-h-11 text-sm text-foreground outline-none transition-colors sm:min-h-0 focus-visible:border-primary/60 focus-visible:ring-2 focus-visible:ring-primary/30 ${
          error ? 'border-danger/50' : ''
        } ${className}`}
        {...props}
      >
        {groupSelectOptions(options).map((chunk) => {
          const optionElements = chunk.options.map((opt) => (
            <option
              key={opt.value}
              value={opt.value}
              disabled={opt.disabled}
              className="bg-white text-slate-900 dark:bg-surface dark:text-foreground"
            >
              {opt.label}
            </option>
          ));
          return chunk.group ? (
            <optgroup key={`group:${chunk.group}`} label={chunk.group}>
              {optionElements}
            </optgroup>
          ) : (
            optionElements
          );
        })}
      </select>
      {error && <p id={helpId} className="text-xs text-danger">{error}</p>}
      {hint && !error && <p id={helpId} className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export function TextArea({ label, error, hint, className = '', id, ...props }: TextAreaProps) {
  const generatedId = useId();
  // Ver comentário em Input: id único por instância, nunca derivado do rótulo.
  const textId = id ?? generatedId;
  const helpId = `${textId}-help`;
  return (
    <div className="space-y-1">
      {label && (
        <label htmlFor={textId} className="block text-sm font-medium text-muted-foreground">
          {label}
        </label>
      )}
      <textarea
        id={textId}
        aria-invalid={Boolean(error)}
        aria-describedby={error || hint ? helpId : undefined}
        className={`w-full rounded-xl border border-border bg-surface-light px-3 py-2 text-sm text-foreground placeholder-muted outline-none transition-colors focus-visible:border-primary/60 focus-visible:ring-2 focus-visible:ring-primary/30 ${
          error ? 'border-danger/50' : ''
        } ${className}`}
        rows={3}
        {...props}
      />
      {error && <p id={helpId} className="text-xs text-danger">{error}</p>}
      {hint && !error && <p id={helpId} className="text-xs text-muted">{hint}</p>}
    </div>
  );
}
