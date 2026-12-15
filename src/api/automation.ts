import { api } from "./client";
import type {
  AppApprovalScopeType,
  AutomationExecutionSourceType,
  AutomationExecutionStatus,
  AutomationExecutionDto,
  AutomationScopeDispatchResult,
  AutomationScopeTarget,
  AutomationScriptType,
  AutomationTaskActionType,
  AutomationExecutionReport,
  AutomationForceSyncRequest,
  AutomationRunNowScriptResponse,
  AutomationRunNowTaskResponse,
  AutomationScriptAudit,
  AutomationScriptConsume,
  AutomationScriptDetail,
  AutomationTaskAudit,
  AutomationTaskDetail,
  AutomationTaskExecution,
  AutomationTaskTargetPreviewPage,
  AgentAutomationPolicyPreview,
  AvailableScriptCustomField,
  CreateAutomationScriptRequest,
  CreateAutomationTaskRequest,
  CursorPageDto,
  AutomationScriptSummary,
  AutomationTaskSummary,
  ScriptExecutionHistoryItem,
  TestAutomationScriptDispatch,
  TestAutomationScriptRequest,
  TestAutomationScriptResult,
  UpdateAutomationScriptRequest,
  UpdateAutomationTaskRequest,
} from "./types";

const SCRIPTS_BASE = "/api/v1/automation/scripts";
const OPERATIONS_BASE = "/api/v1/automation/operations";
const TASKS_BASE = "/api/v1/automation/tasks";
const AGENTS_BASE = "/api/v1/agents";

function correlationInit(correlationId?: string): RequestInit | undefined {
  if (!correlationId) return undefined;
  return {
    headers: {
      "X-Correlation-Id": correlationId,
    },
  };
}

export interface ListAutomationScriptsParams {
  clientId?: string;
  activeOnly?: boolean;
  search?: string;
  scriptType?: AutomationScriptType | string | number;
  cursor?: string;
  limit?: number;
}

/**
 * Filtros do histórico de execuções. Os filtros de status/origem/alvo são
 * aplicados no backend; a busca textual continua no cliente.
 */
export interface ExecutionHistoryParams {
  limit?: number;
  status?: AutomationExecutionStatus | string | number;
  sourceType?: AutomationExecutionSourceType | string | number;
  taskId?: string;
  scriptId?: string;
  /** Correlation do lote: mostra só as execuções de uma operação em massa. */
  correlationId?: string;
}

export interface ListAutomationTasksParams {
  search?: string;
  clientId?: string;
  siteId?: string;
  agentId?: string;
  scopeType?: AppApprovalScopeType;
  scopeTypes?: Array<AppApprovalScopeType | string>;
  actionTypes?: Array<AutomationTaskActionType | string>;
  labels?: string[];
  scopeId?: string;
  /** Trigger da tarefa: Immediate | Recurring | OnUserLogin | OnAgentCheckIn (OR). */
  triggers?: string[];
  /** Status: true = somente ativas, false = somente inativas. */
  isActive?: boolean;
  activeOnly?: boolean;
  deletedOnly?: boolean;
  includeDeleted?: boolean;
  includeInherited?: boolean;
  cursor?: string;
  limit?: number;
}

/**
 * Base do escopo em massa. O escopo vai na ROTA (não em query) para que o
 * backend valide a permissão no nível certo (cliente ou site).
 */
function scopeBase(scope: AutomationScopeTarget): string {
  return scope.siteId
    ? `${OPERATIONS_BASE}/clients/${scope.clientId}/sites/${scope.siteId}`
    : `${OPERATIONS_BASE}/clients/${scope.clientId}`;
}

export const automationApi = {
  listScripts: (params: ListAutomationScriptsParams = {}) =>
    api.get<CursorPageDto<AutomationScriptSummary>>(
      SCRIPTS_BASE,
      params as Record<string, unknown>,
    ),

  getScript: (id: string) =>
    api.get<AutomationScriptDetail>(`${SCRIPTS_BASE}/${id}`),

  createScript: (data: CreateAutomationScriptRequest, correlationId?: string) =>
    api.post<AutomationScriptDetail>(
      SCRIPTS_BASE,
      data,
      correlationInit(correlationId),
    ),

  updateScript: (
    id: string,
    data: UpdateAutomationScriptRequest,
    correlationId?: string,
  ) =>
    api.put<AutomationScriptDetail>(
      `${SCRIPTS_BASE}/${id}`,
      data,
      correlationInit(correlationId),
    ),

  deleteScript: (id: string, reason?: string, correlationId?: string) => {
    const query = reason ? `?reason=${encodeURIComponent(reason)}` : "";
    return api.del<void>(
      `${SCRIPTS_BASE}/${id}${query}`,
      correlationInit(correlationId),
    );
  },

  consumeScript: (id: string) =>
    api.get<AutomationScriptConsume>(`${SCRIPTS_BASE}/${id}/consume`),

  getScriptAudit: (id: string, limit = 50) =>
    api.get<AutomationScriptAudit[]>(`${SCRIPTS_BASE}/${id}/audit`, { limit }),

  getAvailableScriptCustomFields: (params?: {
    scriptId?: string;
    cursor?: string;
    limit?: number;
    search?: string;
    capability?: "read" | "write";
    boundOnly?: boolean;
  }) =>
    api.get<CursorPageDto<AvailableScriptCustomField>>(
      `${SCRIPTS_BASE}/available-custom-fields`,
      params as Record<string, unknown> | undefined,
    ),

  getScriptExecutions: (
    id: string,
    params?: {
      cursor?: string;
      limit?: number;
      status?: string;
      search?: string;
    },
  ) =>
    api.get<CursorPageDto<ScriptExecutionHistoryItem>>(
      `${SCRIPTS_BASE}/${id}/executions`,
      params as Record<string, unknown> | undefined,
    ),

  testScript: (data: TestAutomationScriptRequest) =>
    api.post<TestAutomationScriptDispatch>(`${SCRIPTS_BASE}/test`, data),

  getScriptTestResult: (commandId: string, scriptId?: string) =>
    api.get<TestAutomationScriptResult>(
      `${SCRIPTS_BASE}/test/${commandId}`,
      scriptId ? { scriptId } : undefined,
    ),

  listTasks: (params: ListAutomationTasksParams = {}) =>
    api.get<CursorPageDto<AutomationTaskSummary>>(
      TASKS_BASE,
      params as Record<string, unknown>,
    ),

  getTask: (id: string) => api.get<AutomationTaskDetail>(`${TASKS_BASE}/${id}`),

  createTask: (data: CreateAutomationTaskRequest, correlationId?: string) =>
    api.post<AutomationTaskDetail>(
      TASKS_BASE,
      data,
      correlationInit(correlationId),
    ),

  updateTask: (
    id: string,
    data: UpdateAutomationTaskRequest,
    correlationId?: string,
  ) =>
    api.put<AutomationTaskDetail>(
      `${TASKS_BASE}/${id}`,
      data,
      correlationInit(correlationId),
    ),

  deleteTask: (id: string, reason?: string, correlationId?: string) => {
    const query = reason ? `?reason=${encodeURIComponent(reason)}` : "";
    return api.del<void>(
      `${TASKS_BASE}/${id}${query}`,
      correlationInit(correlationId),
    );
  },

  restoreTask: (id: string, reason?: string, correlationId?: string) => {
    const query = reason ? `?reason=${encodeURIComponent(reason)}` : "";
    return api.patch<AutomationTaskDetail>(
      `${TASKS_BASE}/${id}/restore${query}`,
      {},
      correlationInit(correlationId),
    );
  },

  getTaskAudit: (id: string, limit = 50) =>
    api.get<AutomationTaskAudit[]>(`${TASKS_BASE}/${id}/audit`, { limit }),

  getTaskExecutions: (
    id: string,
    params?: {
      cursor?: string;
      limit?: number;
      status?: string;
    },
  ) =>
    api.get<CursorPageDto<AutomationTaskExecution>>(
      `${TASKS_BASE}/${id}/executions`,
      params as Record<string, unknown> | undefined,
    ),

  previewTaskTargets: (id: string, limit = 50, offset = 0) =>
    api.get<AutomationTaskTargetPreviewPage>(`${TASKS_BASE}/${id}/preview-targets`, { limit, offset }),

  runTaskNow: (agentId: string, taskId: string, correlationId?: string) =>
    api.post<AutomationRunNowTaskResponse>(
      `${AGENTS_BASE}/${agentId}/automation/tasks/${taskId}/run-now`,
      undefined,
      correlationInit(correlationId),
    ),

  runTasksBatch: (
    agentId: string,
    request: { taskIds?: string[]; mode?: 'all' | 'failed' },
    correlationId?: string,
  ) =>
    api.post<{ total: number; dispatched: number; failed: number; errors: string[] }>(
      `${AGENTS_BASE}/${agentId}/automation/tasks/run-batch`,
      request,
      correlationInit(correlationId),
    ),

  runScriptNow: (
    agentId: string,
    scriptId: string,
    correlationId?: string,
    parameters?: Record<string, unknown>,
  ) =>
    api.post<AutomationRunNowScriptResponse>(
      `${AGENTS_BASE}/${agentId}/automation/scripts/${scriptId}/run-now`,
      parameters ? { parameters } : undefined,
      correlationInit(correlationId),
    ),

  forceSync: (
    agentId: string,
    request: AutomationForceSyncRequest,
    correlationId?: string,
  ) =>
    api.post<void>(
      `${AGENTS_BASE}/${agentId}/automation/force-sync`,
      request,
      correlationInit(correlationId),
    ),

  runTaskForScope: (
    scope: AutomationScopeTarget,
    taskId: string,
    correlationId?: string,
  ) =>
    api.post<AutomationScopeDispatchResult>(
      `${scopeBase(scope)}/tasks/${taskId}/run-now`,
      undefined,
      correlationInit(correlationId),
    ),

  runScriptForScope: (
    scope: AutomationScopeTarget,
    scriptId: string,
    correlationId?: string,
    parameters?: Record<string, unknown>,
  ) =>
    api.post<AutomationScopeDispatchResult>(
      `${scopeBase(scope)}/scripts/${scriptId}/run-now`,
      parameters ? { parameters } : undefined,
      correlationInit(correlationId),
    ),

  forceSyncForScope: (
    scope: AutomationScopeTarget,
    request: AutomationForceSyncRequest,
    correlationId?: string,
  ) =>
    api.post<AutomationScopeDispatchResult>(
      `${scopeBase(scope)}/force-sync`,
      request,
      correlationInit(correlationId),
    ),

  /**
   * Cancela uma execução pendente: o comando vira terminal (sai da reentrega) e
   * o histórico passa a exibir "Cancelada". Não interrompe execução já em
   * andamento no agent.
   */
  cancelExecution: (agentId: string, executionId: string, correlationId?: string) =>
    api.post<AutomationExecutionDto>(
      `${AGENTS_BASE}/${agentId}/automation/executions/${executionId}/cancel`,
      undefined,
      correlationInit(correlationId),
    ),

  /**
   * Políticas de automação APLICÁVEIS ao agent — o mesmo conjunto do
   * policy-sync, para conferência na aba "Políticas" do detalhe.
   */
  getAgentPolicies: (agentId: string) =>
    api.get<AgentAutomationPolicyPreview>(
      `${AGENTS_BASE}/${agentId}/automation/policies`,
    ),

  getExecutions: (agentId: string, params: ExecutionHistoryParams = {}) =>
    api.get<AutomationExecutionReport[]>(
      `${AGENTS_BASE}/${agentId}/automation/executions`,
      {
        limit: params.limit ?? 50,
        status: params.status,
        sourceType: params.sourceType,
        taskId: params.taskId,
        scriptId: params.scriptId,
        correlationId: params.correlationId,
      },
    ),
};
