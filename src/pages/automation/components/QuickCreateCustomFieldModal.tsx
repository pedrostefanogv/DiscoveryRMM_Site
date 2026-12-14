import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  Button,
  Icon,
  Input,
  Modal,
  Select,
  TextArea,
} from '@/components/ui';
import {
  CustomFieldDataType,
  CustomFieldRuntimeAccessMode,
  CustomFieldScopeType,
  getCustomFieldDataTypeLabel,
  getCustomFieldScopeLabel,
  type CustomFieldDefinition,
} from '@/api';
import { useCreateCustomFieldDefinition } from '@/hooks/useCustomFields';
import { useAutoKey } from '@/hooks/useAutoKey';
import { fieldKeyError } from '@/utils/fieldKey';

export type QuickInsertMode = 'none' | 'read' | 'write';

export interface QuickCreateCustomFieldModalProps {
  open: boolean;
  onClose: () => void;
  scriptId?: string;
  scriptName?: string;
  onCreated: (created: CustomFieldDefinition, insertMode: QuickInsertMode) => void;
}

const SCRIPT_SCOPE_OPTIONS = [
  CustomFieldScopeType.Agent,
  CustomFieldScopeType.Client,
  CustomFieldScopeType.Site,
].map((value) => ({
  value: String(value),
  label: getCustomFieldScopeLabel(value),
}));

const DATA_TYPE_OPTIONS = Object.values(CustomFieldDataType)
  .filter((value): value is CustomFieldDataType => typeof value === 'number')
  .map((value) => ({
    value: String(value),
    label: getCustomFieldDataTypeLabel(value),
  }));

export function QuickCreateCustomFieldModal({
  open,
  onClose,
  scriptId,
  scriptName,
  onCreated,
}: QuickCreateCustomFieldModalProps) {
  const qc = useQueryClient();
  const createDefinition = useCreateCustomFieldDefinition();
  const { keyForTitle, markTouched, setTouched } = useAutoKey(false);

  const [label, setLabel] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [scopeType, setScopeType] = useState(String(CustomFieldScopeType.Agent));
  const [dataType, setDataType] = useState(String(CustomFieldDataType.Text));
  const [optionsText, setOptionsText] = useState('');
  const [allowRuntimeRead, setAllowRuntimeRead] = useState(false);
  const [allowAgentWrite, setAllowAgentWrite] = useState(true);
  const [restrictedToScript, setRestrictedToScript] = useState(false);
  const [allowWebRead, setAllowWebRead] = useState(true);
  const [allowWebEdit, setAllowWebEdit] = useState(false);
  const [insertMode, setInsertMode] = useState<QuickInsertMode>('write');

  useEffect(() => {
    if (!open) return;
    setLabel('');
    setName('');
    setDescription('');
    setScopeType(String(CustomFieldScopeType.Agent));
    setDataType(String(CustomFieldDataType.Text));
    setOptionsText('');
    setAllowRuntimeRead(false);
    setAllowAgentWrite(true);
    setRestrictedToScript(false);
    setAllowWebRead(true);
    setAllowWebEdit(false);
    setInsertMode('write');
    setTouched(false);
  }, [open, setTouched]);

  const numericScope = Number(scopeType) as CustomFieldScopeType;
  const numericDataType = Number(dataType) as CustomFieldDataType;
  const isAgentScope = numericScope === CustomFieldScopeType.Agent;
  const needsOptions =
    numericDataType === CustomFieldDataType.Dropdown ||
    numericDataType === CustomFieldDataType.ListBox;

  const keyError = name.trim() ? fieldKeyError(name, { allowHyphen: true }) : null;

  const handleClose = () => {
    if (createDefinition.isPending) return;
    onClose();
  };

  const handleSubmit = async () => {
    const trimmedLabel = label.trim();
    const trimmedName = name.trim();
    if (!trimmedLabel) {
      toast.error('Informe o título do campo.');
      return;
    }
    const invalidKey = fieldKeyError(trimmedName, { allowHyphen: true });
    if (invalidKey) {
      toast.error(invalidKey);
      return;
    }

    const options = optionsText
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    if (needsOptions && options.length === 0) {
      toast.error('Dropdown e ListBox exigem ao menos uma opção.');
      return;
    }

    const effectiveAgentWrite = isAgentScope ? allowAgentWrite : false;
    const wantsRuntime = allowRuntimeRead || effectiveAgentWrite;
    const useRestricted = Boolean(scriptId) && restrictedToScript && wantsRuntime;

    const runtimeAccessMode = !wantsRuntime
      ? CustomFieldRuntimeAccessMode.Disabled
      : useRestricted
        ? CustomFieldRuntimeAccessMode.RestrictedTaskScript
        : CustomFieldRuntimeAccessMode.Public;

    const accessBindings = useRestricted && scriptId
      ? [
          {
            taskId: null,
            scriptId,
            canRead: allowRuntimeRead,
            canWrite: effectiveAgentWrite,
          },
        ]
      : [];

    try {
      const created = await createDefinition.mutateAsync({
        name: trimmedName,
        label: trimmedLabel,
        description: description.trim() || null,
        scopeType: numericScope,
        dataType: numericDataType,
        options,
        allowRuntimeRead,
        allowAgentWrite: effectiveAgentWrite,
        runtimeAccessMode,
        accessBindings,
        allowWebRead,
        allowWebEdit,
        isPinned: false,
        defaultValueJson: '',
      });
      await qc.invalidateQueries({ queryKey: ['automationScripts'] });
      toast.success(`Campo "${created.label}" (${created.name}) criado!`);
      const effectiveInsert: QuickInsertMode =
        insertMode === 'write' && effectiveAgentWrite
          ? 'write'
          : insertMode === 'read' && allowRuntimeRead
            ? 'read'
            : 'none';
      onCreated(created, effectiveInsert);
      onClose();
    } catch (error) {
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : 'Falha ao criar campo customizado.',
      );
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Novo campo customizado"
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        <p className="text-xs text-muted">
          Crie o campo diretamente aqui sem perder o rascunho do script. A chave é usada em{' '}
          <span className="font-mono">MDZ_COLLECT</span> e{' '}
          <span className="font-mono">MDZ_CUSTOM_FIELDS</span>.
        </p>

        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Título *"
            value={label}
            placeholder="Ex.: TeamViewer ID"
            onChange={(e) => {
              const nextLabel = e.target.value;
              setLabel(nextLabel);
              setName((prev) => keyForTitle(nextLabel, prev));
            }}
          />
          <Input
            label="Chave *"
            value={name}
            placeholder="ex: teamviewer_id"
            error={keyError ?? undefined}
            hint="Imutável após criar ([a-z0-9_-])."
            onChange={(e) => {
              markTouched();
              setName(e.target.value.toLowerCase());
            }}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label="Escopo"
            options={SCRIPT_SCOPE_OPTIONS}
            value={scopeType}
            onChange={(e) => {
              const nextScope = e.target.value;
              setScopeType(nextScope);
              if (Number(nextScope) !== CustomFieldScopeType.Agent) {
                setAllowAgentWrite(false);
                if (insertMode === 'write') setInsertMode(allowRuntimeRead ? 'read' : 'none');
              }
            }}
          />
          <Select
            label="Tipo de dado"
            options={DATA_TYPE_OPTIONS}
            value={dataType}
            onChange={(e) => setDataType(e.target.value)}
          />
        </div>

        {needsOptions && (
          <Input
            label="Opções (separadas por vírgula) *"
            value={optionsText}
            placeholder="Ex.: Ativo, Inativo, Pendente"
            onChange={(e) => setOptionsText(e.target.value)}
          />
        )}

        <TextArea
          label="Descrição (opcional)"
          rows={2}
          value={description}
          placeholder="Explique para que serve este campo."
          onChange={(e) => setDescription(e.target.value)}
        />

        <div className="space-y-2.5 rounded-xl border border-border bg-surface-light/60 p-3 text-xs">
          <p className="font-medium text-foreground">Permissões para scripts e portal</p>

          <label className="flex cursor-pointer items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
              checked={allowAgentWrite}
              disabled={!isAgentScope}
              onChange={(e) => {
                const checked = e.target.checked;
                setAllowAgentWrite(checked);
                if (!checked && insertMode === 'write') {
                  setInsertMode(allowRuntimeRead ? 'read' : 'none');
                }
              }}
            />
            <span className={isAgentScope ? 'text-foreground' : 'text-muted'}>
              Script pode <strong>gravar</strong> via <span className="font-mono">MDZ_COLLECT</span>
              {!isAgentScope && ' (disponível apenas no escopo Agente)'}
            </span>
          </label>

          <label className="flex cursor-pointer items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
              checked={allowRuntimeRead}
              onChange={(e) => {
                const checked = e.target.checked;
                setAllowRuntimeRead(checked);
                if (!checked && insertMode === 'read') {
                  setInsertMode(isAgentScope && allowAgentWrite ? 'write' : 'none');
                }
              }}
            />
            <span className="text-foreground">
              Script pode <strong>ler</strong> via <span className="font-mono">MDZ_CUSTOM_FIELDS</span>
            </span>
          </label>

          {scriptId && (allowRuntimeRead || (isAgentScope && allowAgentWrite)) && (
            <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-border/80 bg-surface p-2">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
                checked={restrictedToScript}
                onChange={(e) => setRestrictedToScript(e.target.checked)}
              />
              <span className="text-foreground">
                Restringir acesso apenas a este script{' '}
                {scriptName ? <strong>({scriptName})</strong> : null}
                <span className="block text-[11px] text-muted">
                  Se desmarcado, ficará Público para qualquer script ou tarefa.
                </span>
              </span>
            </label>
          )}

          <div className="flex flex-wrap gap-4 border-t border-border/60 pt-2">
            <label className="flex cursor-pointer items-center gap-2 text-foreground">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-border accent-primary"
                checked={allowWebRead}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setAllowWebRead(checked);
                  if (!checked) setAllowWebEdit(false);
                }}
              />
              Visível no portal
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-foreground">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-border accent-primary"
                checked={allowWebEdit}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setAllowWebEdit(checked);
                  if (checked) setAllowWebRead(true);
                }}
              />
              Editável no portal
            </label>
          </div>
        </div>

        <Select
          label="Após criar"
          options={[
            ...(isAgentScope && allowAgentWrite
              ? [{ value: 'write', label: 'Inserir snippet de gravação (MDZ_COLLECT) no editor' }]
              : []),
            ...(allowRuntimeRead
              ? [{ value: 'read', label: 'Inserir snippet de leitura (MDZ_CUSTOM_FIELDS) no editor' }]
              : []),
            { value: 'none', label: 'Apenas cadastrar e manter na lista' },
          ]}
          value={insertMode}
          onChange={(e) => setInsertMode(e.target.value as QuickInsertMode)}
        />

        <div className="flex justify-end gap-2 border-t border-border pt-3">
          <Button type="button" variant="ghost" onClick={handleClose}>
            Cancelar
          </Button>
          <Button type="button" loading={createDefinition.isPending} onClick={() => void handleSubmit()}>
            <Icon name="add" className="h-4 w-4" /> Criar campo
          </Button>
        </div>
      </div>
    </Modal>
  );
}
