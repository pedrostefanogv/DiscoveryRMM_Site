import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Icon, Input, Loading } from '@/components/ui';
import {
  getCustomFieldDataTypeLabel,
  getCustomFieldRuntimeAccessModeLabel,
  getCustomFieldScopeLabel,
  type AvailableScriptCustomField,
} from '@/api';
import { useAvailableScriptCustomFields } from '@/hooks/useAutomation';

export interface ScriptCustomFieldsHelperProps {
  scriptId?: string;
  onInsertRead: (field: AvailableScriptCustomField) => void;
  onInsertWrite: (field: AvailableScriptCustomField) => void;
}

export function ScriptCustomFieldsHelper({
  scriptId,
  onInsertRead,
  onInsertWrite,
}: ScriptCustomFieldsHelperProps) {
  const query = useAvailableScriptCustomFields(scriptId);
  const [search, setSearch] = useState('');
  const [capabilityFilter, setCapabilityFilter] = useState<'all' | 'read' | 'write'>('all');

  const filtered = useMemo(() => {
    const items = query.data ?? [];
    const term = search.trim().toLowerCase();
    return items.filter((item) => {
      if (capabilityFilter === 'read' && (!item.allowRuntimeRead || item.isSecret)) return false;
      if (capabilityFilter === 'write' && !item.allowAgentWrite) return false;
      if (!term) return true;
      return (
        item.name.toLowerCase().includes(term) ||
        item.label.toLowerCase().includes(term) ||
        (item.description ?? '').toLowerCase().includes(term)
      );
    });
  }, [query.data, search, capabilityFilter]);

  if (query.isLoading) {
    return <Loading message="Carregando campos customizados..." />;
  }

  if (query.isError) {
    return (
      <p className="text-xs text-muted">
        Não foi possível carregar os campos customizados cadastrados.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">
          Insira snippets para ler (<span className="font-mono">MDZ_CUSTOM_FIELDS</span>) ou gravar (
          <span className="font-mono">MDZ_COLLECT</span>) campos do sistema. Vínculos restritos são gerenciados em{' '}
          <Link to="/settings/custom-fields" className="text-primary underline-offset-2 hover:underline">
            Configurações → Campos customizados
          </Link>
          .
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[200px] flex-1">
          <Input
            label="Buscar campo"
            placeholder="Nome, chave ou descrição..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex rounded-lg border border-border bg-surface p-0.5 text-xs">
          {([
            ['all', 'Todos'],
            ['read', 'Leitura'],
            ['write', 'Gravação'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setCapabilityFilter(key)}
              className={`rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                capabilityFilter === key
                  ? 'bg-primary text-white'
                  : 'text-muted hover:text-foreground'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface-light/40 p-5 text-center text-xs text-muted">
          Nenhum campo encontrado para o filtro atual.
        </div>
      ) : (
        <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
          {filtered.map((field) => {
            const canRead = field.allowRuntimeRead && !field.isSecret;
            const canWrite = field.allowAgentWrite;
            const modeLabel = getCustomFieldRuntimeAccessModeLabel(field.runtimeAccessMode as never);
            const isRestricted = String(field.runtimeAccessMode).toLowerCase().includes('restricted') || field.runtimeAccessMode === 2;

            return (
              <div
                key={field.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-light/60 p-2.5"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-medium text-foreground">{field.label}</span>
                    <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] text-muted">
                      {field.name}
                    </span>
                    <Badge color="slate">{getCustomFieldScopeLabel(field.scopeType as never)}</Badge>
                    <Badge color="primary">{getCustomFieldDataTypeLabel(field.dataType as never)}</Badge>
                    {field.isSecret && <Badge color="warning">Segredo</Badge>}
                    {field.isBoundToScript ? (
                      <Badge color="success">Vinculado</Badge>
                    ) : isRestricted ? (
                      <Badge color="slate">{modeLabel}</Badge>
                    ) : null}
                  </div>
                  {field.description && (
                    <p className="truncate text-xs text-muted">{field.description}</p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={!canRead}
                    title={
                      field.isSecret
                        ? 'Campos secretos não são enviados ao agente'
                        : !field.allowRuntimeRead
                          ? 'Leitura em runtime desabilitada neste campo'
                          : 'Inserir snippet de leitura no editor'
                    }
                    onClick={() => onInsertRead(field)}
                  >
                    <Icon name="download" className="h-3.5 w-3.5" /> Ler
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={!canWrite}
                    title={
                      !field.allowAgentWrite
                        ? 'Gravação pelo agente desabilitada neste campo'
                        : 'Inserir snippet MDZ_COLLECT no editor'
                    }
                    onClick={() => onInsertWrite(field)}
                  >
                    <Icon name="upload" className="h-3.5 w-3.5" /> Gravar
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
