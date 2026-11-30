import type { ReactNode } from 'react';
import { Icon, type MaterialSymbolName } from '@/components/ui';

/**
 * Descrição declarativa de uma ação do submenu "Avançado" do agente.
 *
 * É a FONTE ÚNICA do submenu: os três pontos de UI (menu de contexto da lista
 * /agents, menu de contexto compartilhado do card/detalhe e menu "Ações" do
 * detalhe) iteram esta lista. Adicionar uma ação AQUI já a expõe em todos eles.
 *
 * Estas ações saíram do nível de topo dos menus (e os dois reinícios saíram do
 * submenu "Energia") para encurtar o menu principal: são operações de
 * diagnóstico/reparo usadas com menos frequência que acesso remoto/chat.
 */
export interface AdvancedAction {
  /** Identificador estável do item de menu. */
  kind: string;
  /** Rótulo do item de menu. */
  label: string;
  /** Glifo Material Symbols usado no item. */
  icon: MaterialSymbolName;
  /** Observação curta (tooltip) do item. */
  hint?: string;
  /** Traço separador antes do item (isola grupos dentro do Avançado). */
  separatorBefore?: boolean;
  /** Item em vermelho (ação destrutiva). */
  danger?: boolean;
}

/**
 * Ações do submenu "Avançado", na ordem de exibição.
 *
 * A ordem vai do menos para o mais destrutivo — inventário e debug primeiro,
 * depois os dois reinícios (que fecham aplicativos à força) e, por último,
 * isolado por um separador, o Recovery (que apaga a configuração local).
 */
export const ADVANCED_ACTIONS: AdvancedAction[] = [
  {
    kind: 'inventory',
    label: 'Recoletar inventário',
    icon: 'history',
    hint: 'recoleta completa de hardware, software, impressoras, portas e tarefas agendadas',
  },
  {
    kind: 'debug',
    label: 'Ver debug',
    icon: 'bug_report',
    hint: 'console de debug remoto (sessão ao vivo)',
  },
  {
    kind: 'restart-firmware',
    label: 'Reiniciar na BIOS/UEFI',
    icon: 'memory',
    hint: 'reinicia direto no setup do firmware — somente UEFI; pode pedir a chave do BitLocker',
    separatorBefore: true,
  },
  {
    kind: 'restart-advanced',
    label: 'Reiniciar nas Opções Avançadas',
    icon: 'build',
    hint: 'reinicia no menu de Opções Avançadas de inicialização (WinRE) — modo de segurança e reparo; funciona também em BIOS legado',
  },
  {
    kind: 'recovery',
    label: 'Recovery',
    icon: 'restore',
    danger: true,
    separatorBefore: true,
    hint: 'apaga a configuração local do agente e reinicia o serviço',
  },
];

/** Ícone de uma ação com o tamanho padrão dos itens de menu. */
export function advancedActionIcon(action: AdvancedAction, className = 'h-4 w-4'): ReactNode {
  return <Icon name={action.icon} className={className} />;
}

/** Busca uma ação pelo `kind`. Lança se a ação não existir (erro de programação). */
export function getAdvancedAction(kind: string): AdvancedAction {
  const action = ADVANCED_ACTIONS.find((candidate) => candidate.kind === kind);
  if (!action) throw new Error(`ação avançada desconhecida: ${kind}`);
  return action;
}

/** Glifo do gatilho do submenu "Avançado" (mesmo nos três menus). */
export const ADVANCED_MENU_ICON: MaterialSymbolName = 'tune';
