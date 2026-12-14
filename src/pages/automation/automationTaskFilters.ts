import { AppApprovalScopeType } from "@/api/types";

/**
 * Opções de filtro da listagem de tarefas em /automation/tasks.
 *
 * Os `value` são exatamente o que o backend espera em `actionTypes` e `triggers`
 * (nomes dos enums e das flags), para o filtro ser aplicado no servidor junto da
 * paginação por cursor — filtrar só a página carregada daria contagens erradas.
 */

export const TASK_ACTION_FILTERS = [
  { value: "InstallPackage", label: "Instalar pacote" },
  { value: "UpdatePackage", label: "Atualizar pacote" },
  { value: "RemovePackage", label: "Remover pacote" },
  { value: "UpdateOrInstallPackage", label: "Atualizar/Instalar pacote" },
  { value: "RunScript", label: "Executar script" },
  { value: "CustomCommand", label: "Comando personalizado" },
] as const;

export const TASK_TRIGGER_FILTERS = [
  { value: "Immediate", label: "Imediato" },
  { value: "Recurring", label: "Recorrente" },
  { value: "OnUserLogin", label: "Login do usuário" },
  { value: "OnAgentCheckIn", label: "Check-in do agent" },
] as const;

export const TASK_STATUS_FILTERS = [
  { value: "", label: "Todos" },
  { value: "active", label: "Ativas" },
  { value: "inactive", label: "Inativas" },
] as const;

export type TaskActionFilterValue = (typeof TASK_ACTION_FILTERS)[number]["value"];
export type TaskTriggerFilterValue = (typeof TASK_TRIGGER_FILTERS)[number]["value"];
export type TaskStatusFilterValue = (typeof TASK_STATUS_FILTERS)[number]["value"];

/** Adiciona/remove um valor da seleção múltipla (chips). */
export function toggleFilterValue<T extends string>(selected: readonly T[], value: T): T[] {
  return selected.includes(value)
    ? selected.filter((item) => item !== value)
    : [...selected, value];
}

/** Parâmetros de escopo enviados à listagem de tarefas. */
export interface TaskScopeFilter {
  scopeType?: AppApprovalScopeType;
  scopeId?: string;
  clientId?: string;
  siteId?: string;
  agentId?: string;
  includeInherited?: boolean;
}

/**
 * Traduz o "Escopo" + o bloco único Cliente/Site/Agent nos parâmetros da API.
 *
 * Quando `includeInherited` é true e há um alvo selecionado (Cliente, Site ou
 * Agent), o backend resolve a hierarquia completa (Global → Client → Site → Agent)
 * até o nível do alvo selecionado.
 */
export function buildTaskScopeFilter(
  scopeType: string,
  clientId: string,
  siteId: string,
  agentId: string,
  includeInherited = false,
): TaskScopeFilter {
  const type = scopeType ? (Number(scopeType) as AppApprovalScopeType) : undefined;

  if (type === AppApprovalScopeType.Global) return { scopeType: type };

  if (type === AppApprovalScopeType.Client) {
    return {
      scopeType: type,
      clientId: clientId || undefined,
      scopeId: clientId || undefined,
      ...(clientId && includeInherited ? { includeInherited: true } : {}),
    };
  }

  if (type === AppApprovalScopeType.Site) {
    return {
      scopeType: type,
      clientId: clientId || undefined,
      siteId: siteId || undefined,
      scopeId: siteId || undefined,
      ...(siteId && includeInherited ? { includeInherited: true } : {}),
    };
  }

  if (type === AppApprovalScopeType.Agent) {
    return {
      scopeType: type,
      clientId: clientId || undefined,
      siteId: siteId || undefined,
      agentId: agentId || undefined,
      scopeId: agentId || undefined,
      ...(agentId && includeInherited ? { includeInherited: true } : {}),
    };
  }

  const hasAnyTarget = Boolean(agentId || siteId || clientId);
  return {
    clientId: clientId || undefined,
    siteId: siteId || undefined,
    agentId: agentId || undefined,
    ...(hasAnyTarget && includeInherited ? { includeInherited: true } : {}),
  };
}

/**
 * Indica se uma tarefa exibida está sendo herdada de um nível mais amplo
 * em relação ao alvo selecionado nos filtros (ex.: Global/Client ao filtrar por Site).
 */
export function isTaskInheritedForTarget(
  taskScopeType: AppApprovalScopeType,
  scopeTypeFilter: string,
  clientId: string,
  siteId: string,
  agentId: string,
  includeInherited: boolean,
): boolean {
  if (!includeInherited || scopeTypeFilter === String(AppApprovalScopeType.Global)) {
    return false;
  }

  const targetLevel = agentId
    ? AppApprovalScopeType.Agent
    : siteId
      ? AppApprovalScopeType.Site
      : clientId
        ? AppApprovalScopeType.Client
        : null;

  if (targetLevel === null) return false;
  return taskScopeType < targetLevel;
}

/** Traduz o status escolhido na UI para o parâmetro `isActive` do backend. */
export function statusFilterToIsActive(status: TaskStatusFilterValue): boolean | undefined {
  if (status === "active") return true;
  if (status === "inactive") return false;
  return undefined;
}
