import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Icon, Input, Select } from '@/components/ui';
import type { ScriptParameterDefinition, ScriptParameterType } from '@/api';

function SelectOptionsInput({
  options,
  onChange,
}: {
  options: string[];
  onChange: (next: string[]) => void;
}) {
  const [text, setText] = useState(() => options.join(', '));

  useEffect(() => {
    const parsed = text
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parsed.join('|') !== options.join('|')) {
      setText(options.join(', '));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options]);

  return (
    <Input
      label="Opções (separadas por vírgula) *"
      value={text}
      placeholder="ex.: rapido, completo, somente_log"
      error={options.length === 0 ? 'Informe ao menos uma opção.' : undefined}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        onChange(
          raw
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        );
      }}
    />
  );
}

const PARAM_NAME_REGEX = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

const PARAM_TYPE_OPTIONS: Array<{ value: ScriptParameterType; label: string }> = [
  { value: 'string', label: 'Texto' },
  { value: 'number', label: 'Número' },
  { value: 'boolean', label: 'Booleano (true/false)' },
  { value: 'select', label: 'Lista de opções' },
  { value: 'secret', label: 'Segredo (mascarado)' },
];

export interface ScriptParametersEditorProps {
  parameters: ScriptParameterDefinition[];
  onChange: (next: ScriptParameterDefinition[]) => void;
  onInsertSnippet?: (param: ScriptParameterDefinition) => void;
  readOnly?: boolean;
}

function toSafeIdentifier(raw: string): string {
  const normalized = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!normalized) return '';
  return /^[0-9]/.test(normalized) ? `p_${normalized}` : normalized.slice(0, 64);
}

export function ScriptParametersEditor({
  parameters,
  onChange,
  onInsertSnippet,
  readOnly = false,
}: ScriptParametersEditorProps) {
  const duplicateNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of parameters) {
      const key = p.name.trim().toLowerCase();
      if (!key) continue;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return new Set(Array.from(counts.entries()).filter(([, c]) => c > 1).map(([k]) => k));
  }, [parameters]);

  const addParameter = () => {
    const nextIndex = parameters.length + 1;
    onChange([
      ...parameters,
      {
        name: `param_${nextIndex}`,
        label: `Parâmetro ${nextIndex}`,
        type: 'string',
        required: false,
        defaultValue: '',
        description: '',
        options: [],
      },
    ]);
  };

  const updateAt = (index: number, patch: Partial<ScriptParameterDefinition>) => {
    onChange(parameters.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const removeAt = (index: number) => {
    onChange(parameters.filter((_, i) => i !== index));
  };

  const moveAt = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= parameters.length) return;
    const next = [...parameters];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onChange(next);
  };

  if (readOnly) {
    if (parameters.length === 0) {
      return (
        <p className="text-sm text-muted">
          Este script não define parâmetros de entrada.
        </p>
      );
    }

    return (
      <div className="space-y-2">
        {parameters.map((param) => (
          <div
            key={param.name}
            className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-border bg-surface-light p-3"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-foreground">{param.label || param.name}</span>
                <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] text-muted">
                  MDZ_PARAM_{param.name.toUpperCase()}
                </span>
                <Badge color="primary">{PARAM_TYPE_OPTIONS.find((o) => o.value === param.type)?.label ?? param.type}</Badge>
                {param.required && <Badge color="warning">Obrigatório</Badge>}
              </div>
              {param.description && <p className="text-xs text-muted">{param.description}</p>}
              {param.defaultValue ? (
                <p className="text-xs text-muted">
                  Padrão:{' '}
                  <span className="font-mono text-foreground">
                    {param.type === 'secret' ? '••••••' : param.defaultValue}
                  </span>
                </p>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">
          Parâmetros são entregues de forma segura em <span className="font-mono">MDZ_PARAMS</span> (JSON) e{' '}
          <span className="font-mono">MDZ_PARAM_&lt;NOME&gt;</span> (sem exposição na linha de comando).
        </p>
        <Button type="button" size="sm" variant="secondary" onClick={addParameter} disabled={parameters.length >= 50}>
          <Icon name="add" className="h-4 w-4" /> Adicionar parâmetro
        </Button>
      </div>

      {parameters.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface-light/40 p-6 text-center">
          <p className="text-sm font-medium text-foreground">Nenhum parâmetro configurado</p>
          <p className="mt-1 text-xs text-muted">
            Adicione parâmetros para permitir que operadores informem valores ao executar ou testar este script.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {parameters.map((param, index) => {
            const trimmedName = param.name.trim();
            const isNameInvalid = !trimmedName || !PARAM_NAME_REGEX.test(trimmedName);
            const isDuplicate = duplicateNames.has(trimmedName.toLowerCase());
            const nameError = isNameInvalid
              ? 'Use letras, números e _, começando por letra ou _.'
              : isDuplicate
                ? 'Nome duplicado.'
                : undefined;

            return (
              <div
                key={`param-${index}`}
                className="space-y-3 rounded-xl border border-border bg-surface-light/60 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-muted">#{index + 1}</span>
                    <span className="rounded bg-surface px-2 py-0.5 font-mono text-[11px] text-primary">
                      {trimmedName ? `MDZ_PARAM_${trimmedName.toUpperCase()}` : 'MDZ_PARAM_...'}
                    </span>
                    {param.required && <Badge color="warning">Obrigatório</Badge>}
                  </div>
                  <div className="flex items-center gap-1">
                    {onInsertSnippet && !isNameInvalid && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => onInsertSnippet(param)}
                        title="Inserir leitura deste parâmetro no cursor do editor"
                      >
                        <Icon name="code" className="h-3.5 w-3.5" /> Inserir no código
                      </Button>
                    )}
                    <button
                      type="button"
                      aria-label={`Mover parâmetro ${param.name || index + 1} para cima`}
                      disabled={index === 0}
                      onClick={() => moveAt(index, -1)}
                      className="rounded p-1 text-muted hover:bg-surface-hover hover:text-foreground disabled:opacity-40"
                    >
                      <Icon name="arrow_upward" className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Mover parâmetro ${param.name || index + 1} para baixo`}
                      disabled={index === parameters.length - 1}
                      onClick={() => moveAt(index, 1)}
                      className="rounded p-1 text-muted hover:bg-surface-hover hover:text-foreground disabled:opacity-40"
                    >
                      <Icon name="arrow_downward" className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remover parâmetro ${param.name || index + 1}`}
                      onClick={() => removeAt(index)}
                      className="rounded p-1 text-danger hover:bg-danger/10"
                    >
                      <Icon name="delete" className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-3">
                  <Input
                    label="Nome da variável *"
                    value={param.name}
                    placeholder="ex.: pasta_destino"
                    error={nameError}
                    onChange={(e) => updateAt(index, { name: e.target.value })}
                    onBlur={() => {
                      if (isNameInvalid && param.name.trim()) {
                        const fixed = toSafeIdentifier(param.name);
                        if (fixed) updateAt(index, { name: fixed });
                      }
                    }}
                  />
                  <Input
                    label="Rótulo na tela"
                    value={param.label}
                    placeholder="ex.: Pasta de destino"
                    onChange={(e) => updateAt(index, { label: e.target.value })}
                  />
                  <Select
                    label="Tipo"
                    options={PARAM_TYPE_OPTIONS}
                    value={param.type}
                    onChange={(e) => updateAt(index, { type: e.target.value as ScriptParameterType })}
                  />
                </div>

                <div className="grid gap-3 md:grid-cols-3">
                  {param.type === 'boolean' ? (
                    <Select
                      label="Valor padrão"
                      options={[
                        { value: '', label: '(sem padrão)' },
                        { value: 'true', label: 'true (Verdadeiro)' },
                        { value: 'false', label: 'false (Falso)' },
                      ]}
                      value={param.defaultValue ?? ''}
                      onChange={(e) => updateAt(index, { defaultValue: e.target.value })}
                    />
                  ) : param.type === 'select' ? (
                    <Select
                      label="Valor padrão"
                      options={[
                        { value: '', label: '(sem padrão)' },
                        ...(param.options ?? []).map((opt) => ({ value: opt, label: opt })),
                      ]}
                      value={param.defaultValue ?? ''}
                      onChange={(e) => updateAt(index, { defaultValue: e.target.value })}
                    />
                  ) : (
                    <Input
                      label="Valor padrão"
                      type={param.type === 'secret' ? 'password' : param.type === 'number' ? 'number' : 'text'}
                      value={param.defaultValue ?? ''}
                      placeholder="Opcional"
                      onChange={(e) => updateAt(index, { defaultValue: e.target.value })}
                    />
                  )}
                  <Input
                    label="Descrição / ajuda"
                    value={param.description ?? ''}
                    placeholder="Dica exibida ao operador"
                    onChange={(e) => updateAt(index, { description: e.target.value })}
                  />
                  <div className="flex items-end pb-2">
                    <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded border-border accent-primary"
                        checked={param.required}
                        onChange={(e) => updateAt(index, { required: e.target.checked })}
                      />
                      Obrigatório na execução
                    </label>
                  </div>
                </div>

                {param.type === 'select' && (
                  <SelectOptionsInput
                    options={param.options ?? []}
                    onChange={(opts) => updateAt(index, { options: opts })}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
