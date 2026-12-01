import { Input, Select } from '@/components/ui';
import type { ScriptParameterDefinition } from '@/api';

export interface ScriptParameterInputsProps {
  definitions: ScriptParameterDefinition[];
  values: Record<string, string>;
  onChange: (name: string, value: string) => void;
}

export function buildDefaultParamValues(
  definitions: ScriptParameterDefinition[],
  current?: Record<string, string>,
): Record<string, string> {
  const next: Record<string, string> = {};
  for (const def of definitions) {
    if (current && current[def.name] !== undefined) {
      next[def.name] = current[def.name];
    } else {
      next[def.name] = def.defaultValue ?? '';
    }
  }
  return next;
}

export function toParameterPayload(
  definitions: ScriptParameterDefinition[],
  values: Record<string, string>,
): { payload: Record<string, unknown>; missingRequired: string[] } {
  const payload: Record<string, unknown> = {};
  const missingRequired: string[] = [];

  for (const def of definitions) {
    const raw = (values[def.name] ?? def.defaultValue ?? '').trim();
    if (!raw) {
      if (def.required) missingRequired.push(def.label || def.name);
      continue;
    }

    if (def.type === 'number') {
      const n = Number(raw);
      payload[def.name] = Number.isNaN(n) ? raw : n;
    } else if (def.type === 'boolean') {
      payload[def.name] = raw === 'true';
    } else {
      payload[def.name] = raw;
    }
  }

  return { payload, missingRequired };
}

export function ScriptParameterInputs({
  definitions,
  values,
  onChange,
}: ScriptParameterInputsProps) {
  if (definitions.length === 0) return null;

  return (
    <div className="space-y-2.5">
      {definitions.map((def) => {
        const val = values[def.name] ?? def.defaultValue ?? '';
        const label = `${def.label || def.name}${def.required ? ' *' : ''}`;

        if (def.type === 'boolean') {
          return (
            <Select
              key={def.name}
              label={label}
              value={val}
              options={[
                { value: '', label: '(não informado)' },
                { value: 'true', label: 'true (Verdadeiro)' },
                { value: 'false', label: 'false (Falso)' },
              ]}
              hint={def.description ?? undefined}
              onChange={(e) => onChange(def.name, e.target.value)}
            />
          );
        }

        if (def.type === 'select') {
          return (
            <Select
              key={def.name}
              label={label}
              value={val}
              options={[
                { value: '', label: 'Selecione...' },
                ...(def.options ?? []).map((opt) => ({ value: opt, label: opt })),
              ]}
              hint={def.description ?? undefined}
              onChange={(e) => onChange(def.name, e.target.value)}
            />
          );
        }

        return (
          <Input
            key={def.name}
            label={label}
            type={def.type === 'secret' ? 'password' : def.type === 'number' ? 'number' : 'text'}
            value={val}
            placeholder={def.defaultValue ? `Padrão: ${def.type === 'secret' ? '••••••' : def.defaultValue}` : undefined}
            hint={def.description ?? undefined}
            onChange={(e) => onChange(def.name, e.target.value)}
          />
        );
      })}
    </div>
  );
}
