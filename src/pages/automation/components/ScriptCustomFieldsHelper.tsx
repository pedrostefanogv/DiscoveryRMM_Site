import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Icon, Input, Loading, Pagination } from '@/components/ui';
import {
  getCustomFieldDataTypeLabel,
  getCustomFieldRuntimeAccessModeLabel,
  getCustomFieldScopeLabel,
  type AvailableScriptCustomField,
  type CustomFieldDefinition,
} from '@/api';
import { useAuthorization } from '@/auth/authorization';
import { useAvailableScriptCustomFields } from '@/hooks/useAutomation';
import { extractCustomFieldKeysFromScript } from '../automationScriptUtils';
import { QuickCreateCustomFieldModal, type QuickInsertMode } from './QuickCreateCustomFieldModal';

export interface ScriptCustomFieldsHelperProps {
  scriptId?: string;
  scriptName?: string;
  scriptContent?: string;
  onInsertRead: (field: AvailableScriptCustomField) => void;
  onInsertWrite: (field: AvailableScriptCustomField) => void;
}

export function ScriptCustomFieldsHelper({
  scriptId,
  scriptName,
  scriptContent,
  onInsertRead,
  onInsertWrite,
}: ScriptCustomFieldsHelperProps) {
  const { canCreateSettings } = useAuthorization();
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [capabilityFilter, setCapabilityFilter] = useState<'all' | 'read' | 'write'>('all');
  const [boundOnly, setBoundOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [pageCursors, setPageCursors] = useState<Array<string | undefined>>([undefined]);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);

  useEffect(() => {
    const trimmed = search.trim();
    if (trimmed === debouncedSearch) return;
    const timer = setTimeout(() => {
      setDebouncedSearch(trimmed);
      setPage(1);
      setPageCursors([undefined]);
    }, 300);
    return () => clearTimeout(timer);
  }, [search, debouncedSearch]);

  const cursor = pageCursors[page - 1];
  const query = useAvailableScriptCustomFields({
    scriptId,
    cursor,
    limit: 10,
    search: debouncedSearch || undefined,
    capability: capabilityFilter === 'all' ? undefined : capabilityFilter,
    boundOnly: boundOnly || undefined,
  });

  const codeKeys = useMemo(
    () => extractCustomFieldKeysFromScript(scriptContent),
    [scriptContent],
  );
  const readKeySet = useMemo(() => new Set(codeKeys.readKeys), [codeKeys.readKeys]);
  const writeKeySet = useMemo(() => new Set(codeKeys.writeKeys), [codeKeys.writeKeys]);

  const resetPagination = () => {
    setPage(1);
    setPageCursors([undefined]);
  };

  const items = query.data?.items ?? [];
  const canPrev = page > 1 && !query.isFetching;
  const canNext = Boolean(query.data?.hasMore && query.data?.nextCursor) && !query.isFetching;

  const goToNextPage = () => {
    if (!query.data?.nextCursor) return;
    setPageCursors((prev) => {
      const next = [...prev];
      next[page] = query.data!.nextCursor!;
      return next;
    });
    setPage((p) => p + 1);
  };

  const goToPrevPage = () => {
    setPage((p) => Math.max(1, p - 1));
  };

  const handleQuickCreated = (created: CustomFieldDefinition, insertMode: QuickInsertMode) => {
    void query.refetch();
    if (insertMode === 'none') return;
    const asAvailable: AvailableScriptCustomField = {
      id: created.id,
      name: created.name,
      label: created.label,
      description: created.description ?? null,
      scopeType: created.scopeType,
      dataType: created.dataType,
      isSecret: created.isSecret,
      allowRuntimeRead: created.allowRuntimeRead,
      allowAgentWrite: created.allowAgentWrite,
      runtimeAccessMode: created.runtimeAccessMode,
      isBoundToScript: Boolean(
        scriptId && created.accessBindings?.some((b) => b.scriptId === scriptId),
      ),
      boundCanRead: created.allowRuntimeRead,
      boundCanWrite: created.allowAgentWrite,
    };
    if (insertMode === 'write') {
      onInsertWrite(asAvailable);
    } else if (insertMode === 'read') {
      onInsertRead(asAvailable);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="flex-1 text-xs text-muted">
          Insira snippets para ler (<span className="font-mono">MDZ_CUSTOM_FIELDS</span>) ou gravar (
          <span className="font-mono">MDZ_COLLECT</span>) campos do sistema. Vínculos restritos são gerenciados em{' '}
          <Link to="/settings/custom-fields" className="text-primary underline-offset-2 hover:underline">
            Configurações → Campos customizados
          </Link>
          .
        </p>
        {canCreateSettings && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => setQuickCreateOpen(true)}
          >
            <Icon name="add" className="h-3.5 w-3.5" /> Novo campo
          </Button>
        )}
      </div>

      {(codeKeys.readKeys.length > 0 || codeKeys.writeKeys.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-xs">
          <span className="font-medium text-foreground">Detectados no código:</span>
          {codeKeys.writeKeys.map((k) => (
            <Badge key={`w-${k}`} color="accent">
              grava: {k}
            </Badge>
          ))}
          {codeKeys.readKeys.map((k) => (
            <Badge key={`r-${k}`} color="slate">
              lê: {k}
            </Badge>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <div className="w-full min-w-0 sm:min-w-[200px] sm:flex-1">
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
              onClick={() => {
                setCapabilityFilter(key);
                resetPagination();
              }}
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
        {scriptId && (
          <button
            type="button"
            aria-pressed={boundOnly}
            onClick={() => {
              setBoundOnly((prev) => !prev);
              resetPagination();
            }}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              boundOnly
                ? 'border-primary/60 bg-primary/15 text-primary-100'
                : 'border-border bg-surface text-muted hover:text-foreground'
            }`}
          >
            Somente vinculados
          </button>
        )}
      </div>

      {query.isLoading ? (
        <Loading message="Carregando campos customizados..." />
      ) : query.isError ? (
        <p className="text-xs text-muted">
          Não foi possível carregar os campos customizados cadastrados.
        </p>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface-light/40 p-5 text-center text-xs text-muted">
          <p>Nenhum campo encontrado para o filtro atual.</p>
          {canCreateSettings && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="mt-3"
              onClick={() => setQuickCreateOpen(true)}
            >
              <Icon name="add" className="h-3.5 w-3.5" /> Cadastrar campo agora
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {items.map((field) => {
            const canRead = field.allowRuntimeRead && !field.isSecret;
            const canWrite = field.allowAgentWrite;
            const modeLabel = getCustomFieldRuntimeAccessModeLabel(field.runtimeAccessMode as never);
            const isRestricted =
              String(field.runtimeAccessMode).toLowerCase().includes('restricted') ||
              field.runtimeAccessMode === 2;
            const lowerName = field.name.toLowerCase();
            const usedInWrite = writeKeySet.has(lowerName);
            const usedInRead = readKeySet.has(lowerName);
            const writeMismatch = usedInWrite && !canWrite;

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
                      <Badge color="success">
                        Vinculado
                        {field.boundCanRead || field.boundCanWrite
                          ? ` (${[field.boundCanRead && 'ler', field.boundCanWrite && 'gravar']
                              .filter(Boolean)
                              .join('/')})`
                          : ''}
                      </Badge>
                    ) : isRestricted ? (
                      <Badge color="slate">{modeLabel}</Badge>
                    ) : null}
                    {(usedInWrite || usedInRead) && (
                      <Badge color={writeMismatch ? 'danger' : 'accent'}>
                        {writeMismatch ? 'Bloqueado p/ gravação' : 'No código'}
                      </Badge>
                    )}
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

          {(canPrev || canNext) && (
            <Pagination
              className="pt-2"
              page={page}
              totalPages={1}
              onPageChange={() => {}}
              itemLabel={`${items.length} campo(s)`}
              cursor={{
                hasPrev: canPrev,
                hasNext: canNext,
                onPrev: goToPrevPage,
                onNext: goToNextPage,
                loading: query.isFetching,
              }}
            />
          )}
        </div>
      )}

      <QuickCreateCustomFieldModal
        open={quickCreateOpen}
        onClose={() => setQuickCreateOpen(false)}
        scriptId={scriptId}
        scriptName={scriptName}
        onCreated={handleQuickCreated}
      />
    </div>
  );
}
