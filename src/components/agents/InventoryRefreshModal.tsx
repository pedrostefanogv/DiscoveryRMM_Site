import { useState } from 'react';
import { Icon } from '@/components/ui';

export interface InventoryRefreshModalProps {
  /**
   * Só os campos de identificação são usados na confirmação. Deliberadamente
   * NÃO é `AgentCardAgent`: o detalhe do agente trabalha com `Agent` puro, e
   * exigir o tipo da listagem forçaria um cast desnecessário no chamador.
   */
  agent: { displayName?: string | null; hostname: string };
  /** true = o agente está possivelmente online (sessão/entrega imediata). */
  online: boolean;
  onClose: () => void;
  /**
   * Dispara a recoleta. `includeWindowsUpdates: false` faz uma recoleta rápida,
   * sem o scan do Windows Update Agent.
   */
  onConfirm: (options: { includeWindowsUpdates: boolean }) => Promise<void>;
  isLoading?: boolean;
}

/** As coletas que a recoleta completa sempre executa. */
const BASE_COLLECTIONS: readonly string[] = [
  'Hardware (CPU, memória, discos, BIOS)',
  'Software instalado',
  'Impressoras',
  'Portas em escuta',
  'Conexões abertas',
  'Itens de inicialização',
  'Tarefas agendadas',
];

/**
 * Confirmação da recoleta COMPLETA de inventário.
 *
 * Existe sobretudo por causa da varredura de Windows Update: ela é a coleta
 * mais pesada do conjunto (pode levar minutos na máquina do cliente) e por isso
 * ganha um opt-out explícito. As demais coletas não são opcionais — "recoletar
 * inventário" significa coletar tudo.
 */
export default function InventoryRefreshModal({
  agent,
  online,
  onClose,
  onConfirm,
  isLoading = false,
}: InventoryRefreshModalProps) {
  const [includeWindowsUpdates, setIncludeWindowsUpdates] = useState(true);

  const displayName = agent.displayName ?? agent.hostname;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-10 w-full max-w-md rounded-xl border border-border bg-surface p-6 shadow-2xl">
        {/* Header */}
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
            <Icon name="history" className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-lg font-semibold text-foreground">Recoletar inventário</h3>
            <p className="truncate text-sm text-muted">{displayName}</p>
          </div>
        </div>

        {/* Status do agente */}
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-border bg-surface-light p-3">
          {online ? (
            <Icon name="wifi" className="h-4 w-4 text-success" />
          ) : (
            <Icon name="wifi_off" className="h-4 w-4 text-muted" />
          )}
          <span className="text-sm text-muted-foreground">
            O agente está{' '}
            <strong className={online ? 'text-success' : 'text-warning'}>
              {online ? 'Online' : 'Offline'}
            </strong>
          </span>
        </div>

        {!online && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3">
            <Icon name="schedule" className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <p className="text-xs text-muted-foreground">
              O agente está offline. O pedido <strong>entra na fila</strong> e é executado
              automaticamente quando ele voltar a se comunicar com o servidor.
            </p>
          </div>
        )}

        {/* Coletas */}
        <div className="mb-4">
          <p className="mb-2 text-sm font-medium text-muted-foreground">
            Serão coletados e enviados ao servidor:
          </p>
          <ul className="space-y-1.5 rounded-lg border border-border bg-surface-light p-3">
            {BASE_COLLECTIONS.map((label) => (
              <li key={label} className="flex items-center gap-2 text-xs text-muted-foreground">
                <Icon name="check" className="h-3.5 w-3.5 shrink-0 text-success" />
                {label}
              </li>
            ))}
            {/* O Windows Update entra ou não conforme o checkbox abaixo: mostrá-lo
                fixo na lista contradiria o opt-out. */}
            <li className="flex items-center gap-2 text-xs text-muted-foreground">
              {includeWindowsUpdates ? (
                <Icon name="check" className="h-3.5 w-3.5 shrink-0 text-success" />
              ) : (
                <Icon name="close" className="h-3.5 w-3.5 shrink-0 text-muted" />
              )}
              <span className={includeWindowsUpdates ? undefined : 'line-through'}>
                Windows Update
              </span>
            </li>
          </ul>
        </div>

        {/* Opt-out do Windows Update */}
        <label className="mb-4 flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-surface-light p-3">
          <input
            type="checkbox"
            checked={includeWindowsUpdates}
            onChange={(event) => setIncludeWindowsUpdates(event.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 rounded border-border accent-primary"
          />
          <span className="text-xs text-muted-foreground">
            <span className="block text-sm text-foreground">
              Incluir varredura de Windows Update
            </span>
            É a coleta mais demorada: um scan completo na máquina pode levar
            <strong> vários minutos</strong>. Desmarque para uma recoleta rápida.
            <span className="mt-1 block text-[11px] text-muted">
              Em máquinas sem o Windows Update Agent disponível a varredura é ignorada
              e o restante do inventário continua normalmente.
            </span>
          </span>
        </label>

        {/* Ações */}
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => { void onConfirm({ includeWindowsUpdates }); }}
            disabled={isLoading}
            className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isLoading && <Icon name="progress_activity" className="h-4 w-4 animate-spin" />}
            {isLoading ? 'Solicitando...' : 'Recoletar'}
          </button>
        </div>
      </div>
    </div>
  );
}
