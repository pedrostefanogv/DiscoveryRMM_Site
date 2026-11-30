import { agentsApi } from '@/api';

/**
 * Flags da recoleta COMPLETA de inventário ("Recoletar inventário").
 *
 * FONTE ÚNICA: antes destas flags estavam duplicadas como literal dentro de
 * AgentBulkActionsBar. Manter uma só definição evita que um ponto da UI peça
 * "tudo" e receba menos.
 *
 * ATENÇÃO — por que TODAS as flags são explícitas:
 * o agente Go (Discovery/src/app/systeminfo_handler.go, handleRefreshOnDemand)
 * trata um payload SEM nenhuma flag true como default "Ports + Connections"
 * apenas. Ou seja, flag omitida NÃO significa "coletar tudo": significa coleta
 * PARCIAL SILENCIOSA. Omitir uma flag degrada a coleta sem nenhum erro.
 */
export interface InventoryRefreshFlags {
  listeningPorts: boolean;
  openConnections: boolean;
  software: boolean;
  printers: boolean;
  hardware: boolean;
  startupItems: boolean;
  scheduledTasks: boolean;
  /**
   * Dispara um scan do Windows Update Agent (WUA) no endpoint.
   * É a coleta mais PESADA do conjunto: pode levar minutos na máquina do
   * cliente. Fica atrás de uma opção própria (ver FullInventoryRefreshOptions).
   */
  windowsUpdates: boolean;
}

export interface FullInventoryRefreshOptions {
  /**
   * Inclui a varredura de Windows Update na recoleta.
   *
   * Padrão: `true` — "recoletar inventário" significa coletar TODOS os dados.
   * Desmarque quando o operador quiser uma recoleta rápida sem o custo do WUA.
   *
   * Observação: mesmo com `true`, o agente pode responder
   * "windowsUpdates=unsupported" quando o WUA não está disponível na máquina —
   * nesse caso o comando ainda termina com sucesso e a varredura não acontece.
   */
  includeWindowsUpdates?: boolean;
}

/**
 * Monta as flags da recoleta completa.
 *
 * Todas as Sete coletas base são sempre `true`. A varredura de Windows Update
 * é a única opcional (padrão ligada).
 */
export function buildFullInventoryFlags(
  options: FullInventoryRefreshOptions = {},
): InventoryRefreshFlags {
  const { includeWindowsUpdates = true } = options;

  return {
    listeningPorts: true,
    openConnections: true,
    software: true,
    printers: true,
    hardware: true,
    startupItems: true,
    scheduledTasks: true,
    windowsUpdates: includeWindowsUpdates,
  };
}

/**
 * Dispara a recoleta completa de inventário de UM agente.
 *
 * A coleta é ASSÍNCRONA: o comando é persistido pelo dispatcher e executado pelo
 * agente; o resultado chega depois, pelo upload do próprio agente. O retorno
 * confirma o DESPACHO, não a conclusão.
 *
 * Use `response.queued` para decidir a mensagem ao operador: `true` significa
 * que o agente estava offline e o comando só será entregue na reentrega.
 */
export function requestFullInventory(
  agentId: string,
  options: FullInventoryRefreshOptions = {},
) {
  return agentsApi.refreshData(agentId, buildFullInventoryFlags(options));
}
