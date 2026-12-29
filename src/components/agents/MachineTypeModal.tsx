import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Button, Modal, Select } from '@/components/ui';
import { useSetAgentMachineType } from '@/hooks/useAgents';

export interface MachineTypeModalAgent {
  id: string;
  hostname: string;
  displayName?: string | null;
  machineTypeOverride?: string | null;
}

interface MachineTypeModalProps {
  agent: MachineTypeModalAgent | null;
  onClose: () => void;
}

/**
 * Modal compartilhado para definir/limpar o override manual do tipo de máquina
 * de um agente (usado por AgentList, AgentContextMenu e AgentDetail).
 */
export function MachineTypeModal({ agent, onClose }: MachineTypeModalProps) {
  const setAgentMachineType = useSetAgentMachineType();
  const [value, setValue] = useState('');

  useEffect(() => {
    setValue(agent?.machineTypeOverride ?? '');
  }, [agent?.id, agent?.machineTypeOverride]);

  return (
    <Modal
      open={agent !== null}
      onClose={() => { if (!setAgentMachineType.isPending) onClose(); }}
      title="Definir tipo de máquina"
    >
      {agent && (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            Agente: <strong className="text-foreground">{agent.displayName ?? agent.hostname}</strong>
          </p>
          <Select
            label="Tipo de máquina"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            options={[
              { value: '', label: 'Automático (detecção do agente)' },
              { value: 'server', label: 'Servidor' },
              { value: 'desktop', label: 'Desktop / Workstation' },
              { value: 'notebook', label: 'Notebook' },
              { value: 'tablet', label: 'Tablet' },
            ]}
          />
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              disabled={setAgentMachineType.isPending}
              onClick={onClose}
            >
              Cancelar
            </Button>
            <Button
              loading={setAgentMachineType.isPending}
              onClick={() => {
                const payload = value === '' ? null : value;
                setAgentMachineType.mutate(
                  { id: agent.id, machineType: payload },
                  {
                    onSuccess: () => {
                      toast.success(
                        payload
                          ? 'Tipo de máquina atualizado.'
                          : 'Tipo de máquina voltou para Automático.',
                      );
                      onClose();
                    },
                    onError: (err) =>
                      toast.error(
                        err instanceof Error ? err.message : 'Erro ao atualizar tipo de máquina.',
                      ),
                  },
                );
              }}
            >
              Salvar
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
