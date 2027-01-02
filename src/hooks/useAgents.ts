import { useMemo, useRef } from "react";
import {
  useQuery,
  useMutation,
  useQueryClient,
  useInfiniteQuery,
  useQueries,
  keepPreviousData,
} from "@tanstack/react-query";
import { ApiError, agentsApi } from "@/api";
import { useClients } from "./useClients";
import { useAllSites } from "./useSites";
import { LISTENING_PORTS_BACKEND_LIMIT, OPEN_SOCKETS_BACKEND_LIMIT } from "@/api/backendLimits";
import type {
  Agent,
  AgentSoftwareInventoryPage,
  AgentSoftwareOrder,
  UpdateAgentRequest,
  SendCommandRequest,
  CreateTokenRequest,
  RestartRequest,
  ShutdownRequest,
  PowerActionRequest,
  WakeOnLanRequest,
  StartupItemActionRequest,
  ScheduledTaskActionRequest,
} from "@/api";

const KEYS = {
  all: ["agents"] as const,
  byClient: (clientId: string) => [...KEYS.all, "byClient", clientId] as const,
  bySite: (siteId: string) => [...KEYS.all, "bySite", siteId] as const,
  detail: (id: string) => [...KEYS.all, "detail", id] as const,
  deleted: (params: { clientId?: string; search?: string; page: number; pageSize: number }) =>
    [...KEYS.all, "deleted", params] as const,
  hardware: (id: string) => [...KEYS.all, "hardware", id] as const,
  software: (
    id: string,
    params: {
      cursor?: string;
      limit: number;
      search: string;
      order: AgentSoftwareOrder;
    },
  ) => [...KEYS.all, "software", id, params] as const,
  softwarePage: (
    id: string,
    params: {
      page: number;
      pageSize: number;
      search: string;
      order: AgentSoftwareOrder;
      onlyUpdates: boolean;
    },
  ) => [...KEYS.all, "softwarePage", id, params] as const,
  softwareSnapshot: (id: string) =>
    [...KEYS.all, "softwareSnapshot", id] as const,
  // Sem includeNetwork, devolve só o prefixo — usado para invalidar todas as
  // variantes do cache (invalidateQueries casa por prefixo).
  hardwareComponents: (id: string, includeNetwork?: boolean) =>
    [...KEYS.all, "hardwareComponents", id, ...(includeNetwork === undefined ? [] : [includeNetwork])] as const,
  listeningPortsPage: (
    id: string,
    params: { cursor?: string; limit: number; search: string },
  ) => [...KEYS.all, "listeningPortsPage", id, params] as const,
  openSocketsPage: (
    id: string,
    params: { cursor?: string; limit: number; search: string; state: string },
  ) => [...KEYS.all, "openSocketsPage", id, params] as const,
  commands: (id: string) => [...KEYS.all, "commands", id] as const,
  tokens: (id: string) => [...KEYS.all, "tokens", id] as const,
};

/**
 * Guard contra loop infinito de paginação por cursor: recusa um nextCursor
 * igual ao cursor de entrada. Se o backend repetir o cursor (ex.: decode
 * falhando e ignorando o cursor), a infinite query buscaria a mesma página
 * para sempre — este guard encerra a iteração. Regression: detalhe do agente.
 */
export function agentSoftwareNextCursorGuard(
  lastPage: Pick<AgentSoftwareInventoryPage, "nextCursor" | "cursor">,
): string | undefined {
  const { nextCursor, cursor } = lastPage;
  return nextCursor && nextCursor !== cursor ? nextCursor : undefined;
}

const DELETE_AGENT_DEPENDENCY_ERROR_TOKENS = [
  "foreign key",
  "constraint",
  "reference constraint",
  "deletebehavior.restrict",
  "delete behavior restrict",
  "violates",
  "23503",
];

function isLikelyDeleteDependencyError(message: string): boolean {
  const normalized = message.toLowerCase();
  return DELETE_AGENT_DEPENDENCY_ERROR_TOKENS.some((token) =>
    normalized.includes(token),
  );
}

function isGenericInternalError(message: string): boolean {
  const normalized = message.trim().toLowerCase();
  return (
    normalized === "erro interno do servidor" ||
    normalized === "internal server error" ||
    normalized.includes("an error occurred while processing your request")
  );
}

export function getDeleteAgentErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 400) {
      return "ID de agente inválido. Use um GUID válido em /api/v1/agents/{id}.";
    }

    if (error.status === 401) {
      return "Não autenticado para excluir agente. Valide sessão/JWT, MFA concluído ou API key (X-Api-Key + X-Api-Secret).";
    }

    if (error.status === 404) {
      return "Endpoint de exclusão não encontrado. Use DELETE /api/v1/agents/{id}.";
    }

    if (error.status === 500) {
      if (
        isLikelyDeleteDependencyError(error.message) ||
        isGenericInternalError(error.message)
      ) {
        return "Não foi possível mover o agente para a lixeira. Tente novamente em instantes.";
      }
    }

    return error.message;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "Falha ao excluir o agente.";
}

/** Mensagem para falha na exclusão definitiva (purge) do agente. */
export function getPurgeAgentErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 404) {
      return "Agente não encontrado. Ele pode já ter sido excluído definitivamente.";
    }

    // 409 = agente com chamados vinculados; a UI usa a mensagem do backend
    // para abrir a confirmação reforçada (force).
    if (error.status === 409) {
      return error.message;
    }

    if (error.status === 500) {
      return "Não foi possível excluir o agente definitivamente porque ainda existem registros vinculados no banco. Nenhuma alteração foi aplicada.";
    }

    return error.message;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "Falha ao excluir o agente definitivamente.";
}

export function useAgentsByClient(clientId: string) {
  return useQuery({
    queryKey: KEYS.byClient(clientId),
    queryFn: ({ signal }) => agentsApi.listByClient(clientId, { signal }),
    enabled: !!clientId,
    refetchInterval: 300_000,
    refetchIntervalInBackground: false,
  });
}

export function useAgentsBySite(siteId: string) {
  return useQuery({
    queryKey: KEYS.bySite(siteId),
    queryFn: ({ signal }) => agentsApi.listBySite(siteId, { signal }),
    enabled: !!siteId,
    refetchInterval: 300_000,
    refetchIntervalInBackground: false,
  });
}

/** Agente já resolvido com o cliente/site a que pertence (contexto de exibição). */
export interface AccessibleAgent extends Agent {
  clientId: string;
  clientName: string;
  siteName: string;
}

/**
 * Carrega TODOS os agentes que o usuário tem acesso, para seleção em listas
 * (ex.: preview da política de consentimento remoto).
 *
 * O recorte de tenant NÃO é feito aqui: ele vem do backend. `/clients` e
 * `/sites` já devolvem apenas os clientes/sites permitidos pelo perfil, e
 * `/agents/by-client|by-site` respondem 403 para escopo fora do permitido.
 *
 * A união de clientes + sites cobre também o perfil com acesso apenas a sites
 * específicos (sem acesso ao cliente inteiro): esses não aparecem em
 * `/clients`, então os agentes deles vêm por `by-site`. Sites de clientes já
 * cobertos não são consultados de novo (evita chamadas duplicadas no perfil
 * global).
 *
 * As chaves de cache são as mesmas de `useAgentsByClient`/`useAgentsBySite`
 * (e da tela de agentes), então quem já visitou a listagem reaproveita o cache.
 */
export function useAccessibleAgents(options?: { enabled?: boolean }) {
  const enabled = options?.enabled ?? true;

  const clientsQuery = useClients();
  const sitesQuery = useAllSites();

  const clients = useMemo(() => clientsQuery.data ?? [], [clientsQuery.data]);
  const sites = useMemo(() => sitesQuery.data ?? [], [sitesQuery.data]);

  const clientIds = useMemo(() => clients.map((client) => client.id), [clients]);
  const accessibleClientIds = useMemo(
    () => new Set(clientIds),
    [clientIds],
  );

  // Só decide "sites não cobertos por clientes" DEPOIS que /clients respondeu.
  // Enquanto /clients e /sites carregam em paralelo, a lista de clientes ainda
  // está vazia: sem esta trava TODO site acessível seria tratado como
  // "descoberto" e dispararia uma consulta by-site por site (rajada de
  // requisições no perfil global, que já cobre tudo via by-client).
  const clientsLoaded =
    !clientsQuery.isLoading && clientsQuery.data !== undefined;

  const uncoveredSiteIds = useMemo(
    () =>
      clientsLoaded
        ? sites
            .filter((site) => !accessibleClientIds.has(site.clientId))
            .map((site) => site.id)
        : [],
    [clientsLoaded, sites, accessibleClientIds],
  );

  const clientAgentQueries = useQueries({
    queries: clientIds.map((clientId) => ({
      queryKey: KEYS.byClient(clientId),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        agentsApi.listByClient(clientId, { signal }),
      enabled,
      refetchInterval: 300_000,
      refetchIntervalInBackground: false,
    })),
  });

  const siteAgentQueries = useQueries({
    queries: uncoveredSiteIds.map((siteId) => ({
      queryKey: KEYS.bySite(siteId),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        agentsApi.listBySite(siteId, { signal }),
      enabled,
      refetchInterval: 300_000,
      refetchIntervalInBackground: false,
    })),
  });

  // O resultado de useQueries é um array NOVO a cada render. Se ele entrasse
  // nas deps do useMemo abaixo, a mesclagem + ordenação rodaria a cada tecla
  // digitada na busca (o seletor vive no mesmo componente). Guardamos o array
  // numa ref e usamos `dataUpdatedAt` como assinatura: só remonta quando os
  // dados realmente mudam (mesmo padrão do AgentList).
  const clientAgentQueriesRef = useRef(clientAgentQueries);
  clientAgentQueriesRef.current = clientAgentQueries;
  const siteAgentQueriesRef = useRef(siteAgentQueries);
  siteAgentQueriesRef.current = siteAgentQueries;

  const agentDataSignature = [
    ...clientAgentQueries.map((query) => query.dataUpdatedAt),
    ...siteAgentQueries.map((query) => query.dataUpdatedAt),
  ].join("|");

  const agents = useMemo<AccessibleAgent[]>(() => {
    const result: AccessibleAgent[] = [];
    const seen = new Set<string>();

    const push = (
      agent: Agent,
      context: { clientId: string; clientName: string; siteName: string },
    ) => {
      if (seen.has(agent.id)) return;
      seen.add(agent.id);
      result.push({
        ...agent,
        clientId: context.clientId,
        clientName: context.clientName,
        siteName: context.siteName,
      });
    };

    const clientById = new Map(clients.map((client) => [client.id, client]));
    clientAgentQueriesRef.current.forEach((query, index) => {
      const clientId = clientIds[index];
      if (!clientId) return;
      const clientName = clientById.get(clientId)?.name ?? clientId;
      for (const agent of query.data ?? []) {
        push(agent, { clientId, clientName, siteName: "" });
      }
    });

    const siteById = new Map(sites.map((site) => [site.id, site]));
    siteAgentQueriesRef.current.forEach((query, index) => {
      const siteId = uncoveredSiteIds[index];
      if (!siteId) return;
      const site = siteById.get(siteId);
      for (const agent of query.data ?? []) {
        push(agent, {
          clientId: site?.clientId ?? agent.clientId ?? "",
          clientName: site?.clientName ?? agent.clientId ?? "",
          siteName: site?.name ?? agent.siteId,
        });
      }
    });

    // Nomes de site para os agentes carregados por cliente.
    const siteNameById = new Map(sites.map((site) => [site.id, site.name]));
    return result
      .map((agent) => ({
        ...agent,
        siteName: siteNameById.get(agent.siteId) ?? agent.siteName,
      }))
      .sort((a, b) => {
        if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
        return a.hostname.localeCompare(b.hostname);
      });
    // A assinatura não aparece no corpo (os dados vêm das refs), por isso o
    // eslint a considera "desnecessária" — mas é o gatilho correto de recálculo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    agentDataSignature,
    clients,
    sites,
    clientIds,
    uncoveredSiteIds,
  ]);

  // Todas as consultas de agentes falharam (ex.: perfil sem permissão de
  // Agentes): trata como erro em vez de mentir "nenhum agente no escopo".
  const agentQueries = [...clientAgentQueries, ...siteAgentQueries];
  const allAgentQueriesFailed =
    agentQueries.length > 0 && agentQueries.every((query) => query.isError);

  // /sites é complementar (cobre escopo só-por-site). A falha dele só é fatal
  // quando não há nenhuma lista de clientes para mostrar agentes — senão a tela
  // ficaria inutilizável por um erro de um endpoint acessório.
  const sitesFailureIsFatal = sitesQuery.isError && clients.length === 0;

  return {
    agents,
    isLoading:
      enabled &&
      (clientsQuery.isLoading ||
        sitesQuery.isLoading ||
        clientAgentQueries.some((query) => query.isLoading) ||
        siteAgentQueries.some((query) => query.isLoading)),
    isError:
      clientsQuery.isError || sitesFailureIsFatal || allAgentQueriesFailed,
  };
}

export function useAgent(id: string | undefined) {
  return useQuery({
    queryKey: KEYS.detail(id ?? ""),
    queryFn: ({ signal }) => agentsApi.get(id!, { signal }),
    enabled: !!id,
    refetchInterval: 300_000,
    refetchIntervalInBackground: false,
  });
}

export function useAgentHardware(id: string) {
  return useQuery({
    queryKey: KEYS.hardware(id),
    queryFn: ({ signal }) => agentsApi.getHardware(id, { signal }),
    enabled: !!id,
    refetchInterval: 300_000,
    refetchIntervalInBackground: false,
    staleTime: 60_000,
  });
}

export function useAgentSoftware(
  id: string,
  params?: {
    limit?: number;
    search?: string;
    order?: AgentSoftwareOrder;
  },
) {
  const safeLimit = Math.min(500, Math.max(1, params?.limit ?? 50));
  const safeSearch = params?.search?.trim() ?? "";
  const safeOrder: AgentSoftwareOrder =
    params?.order === "asc" ? "asc" : "desc";

  return useInfiniteQuery({
    queryKey: KEYS.software(id, {
      cursor: undefined,
      limit: safeLimit,
      search: safeSearch,
      order: safeOrder,
    }),
    queryFn: ({ pageParam }) =>
      agentsApi.getSoftware(id, {
        cursor: typeof pageParam === "string" ? pageParam : undefined,
        limit: safeLimit,
        search: safeSearch,
        order: safeOrder,
      }),
    initialPageParam: undefined as string | undefined,
    // Guard + maxPages: encerra a iteração se o backend repetir o cursor
    // (defesa em profundidade contra regressão do loop infinito).
    getNextPageParam: agentSoftwareNextCursorGuard,
    maxPages: 20,
    enabled: !!id,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
}

/**
 * Paginação server-side por offset (GET /agents/{id}/software/page) —
 * busca apenas a página visível com total filtrado. Preferir este hook ao
 * fetch-all por cursor no detalhe do agente.
 */
export function useAgentSoftwarePage(
  id: string,
  params?: {
    page?: number;
    pageSize?: number;
    search?: string;
    order?: AgentSoftwareOrder;
    /** Quando true, filtra no servidor apenas apps com atualização pendente. */
    onlyUpdates?: boolean;
  },
) {
  const safePage = Math.max(1, params?.page ?? 1);
  const safePageSize = Math.min(2000, Math.max(1, params?.pageSize ?? 50));
  const safeSearch = params?.search?.trim() ?? "";
  const safeOrder: AgentSoftwareOrder =
    params?.order === "asc" ? "asc" : "desc";
  const safeOnlyUpdates = params?.onlyUpdates ?? false;

  return useQuery({
    queryKey: KEYS.softwarePage(id, {
      page: safePage,
      pageSize: safePageSize,
      search: safeSearch,
      order: safeOrder,
      onlyUpdates: safeOnlyUpdates,
    }),
    queryFn: ({ signal }) =>
      agentsApi.getSoftwarePage(
        id,
        {
          page: safePage,
          pageSize: safePageSize,
          search: safeSearch,
          order: safeOrder,
          onlyUpdates: safeOnlyUpdates,
        },
        { signal },
      ),
    enabled: !!id,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
}

export function useAgentSoftwareSnapshot(id: string) {
  return useQuery({
    queryKey: KEYS.softwareSnapshot(id),
    queryFn: () => agentsApi.getSoftwareSnapshot(id),
    enabled: !!id,
  });
}

export function useAgentHardwareComponents(
  id: string,
  options?: { enabled?: boolean; includeNetwork?: boolean },
) {
  return useQuery({
    queryKey: KEYS.hardwareComponents(id, options?.includeNetwork ?? true),
    queryFn: () => agentsApi.getHardwareComponents(id, { includeNetwork: options?.includeNetwork }),
    // Payload pesado (impressoras/discos/startup/tarefas) — carregar sob
    // demanda quando a aba correspondente estiver ativa. Portas e conexões
    // têm endpoints próprios paginados por cursor (abaixo) e não passam por aqui.
    enabled: !!id && (options?.enabled ?? true),
    staleTime: 30_000,
  });
}

/**
 * Paginação por cursor (ponteiro) das portas em escuta do agente.
 * O chamador gerencia o cursor (pilha de navegação) e o limite; o backend
 * devolve a página, o total filtrado e o próximo ponteiro.
 */
export function useAgentListeningPortsPage(
  id: string,
  params?: { cursor?: string; limit?: number; search?: string },
  options?: { enabled?: boolean },
) {
  const safeLimit = Math.min(LISTENING_PORTS_BACKEND_LIMIT, Math.max(1, params?.limit ?? 50));
  const safeSearch = params?.search?.trim() ?? "";

  return useQuery({
    queryKey: KEYS.listeningPortsPage(id, {
      cursor: params?.cursor,
      limit: safeLimit,
      search: safeSearch,
    }),
    queryFn: ({ signal }) =>
      agentsApi.getListeningPortsPage(
        id,
        { cursor: params?.cursor, limit: safeLimit, search: safeSearch },
        { signal },
      ),
    enabled: !!id && (options?.enabled ?? true),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
}

/**
 * Paginação por cursor (ponteiro) das conexões abertas do agente, incluindo o
 * estado TCP de cada conexão. O chamador gerencia o cursor e o limite.
 */
export function useAgentOpenSocketsPage(
  id: string,
  params?: { cursor?: string; limit?: number; search?: string; state?: string },
  options?: { enabled?: boolean },
) {
  const safeLimit = Math.min(OPEN_SOCKETS_BACKEND_LIMIT, Math.max(1, params?.limit ?? 50));
  const safeSearch = params?.search?.trim() ?? "";
  const safeState = params?.state?.trim() ?? "";

  return useQuery({
    queryKey: KEYS.openSocketsPage(id, {
      cursor: params?.cursor,
      limit: safeLimit,
      search: safeSearch,
      state: safeState,
    }),
    queryFn: ({ signal }) =>
      agentsApi.getOpenSocketsPage(
        id,
        { cursor: params?.cursor, limit: safeLimit, search: safeSearch, state: safeState },
        { signal },
      ),
    enabled: !!id && (options?.enabled ?? true),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
}

export function useAgentCommands(id: string, limit = 50) {
  return useQuery({
    queryKey: KEYS.commands(id),
    queryFn: () => agentsApi.listCommands(id, limit),
    enabled: !!id,
  });
}

/**
 * Habilita/desabilita um item de inicialização do Windows no agent.
 * Invalida os componentes de hardware (startupItems) e o histórico de
 * comandos após o dispatch — o resultado final chega pela re-coleta que o
 * agent faz automaticamente após executar a ação.
 */
export function useAgentStartupItemAction(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: StartupItemActionRequest) =>
      agentsApi.startupItemAction(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEYS.hardwareComponents(id) });
      qc.invalidateQueries({ queryKey: KEYS.commands(id) });
    },
  });
}

/**
 * Executa uma ação sobre uma tarefa agendada (habilitar, desabilitar,
 * executar agora, excluir ou editar gatilho/ação) e invalida os caches
 * relacionados (tarefas agendadas + comandos).
 */
export function useAgentScheduledTaskAction(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: ScheduledTaskActionRequest) =>
      agentsApi.scheduledTaskAction(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEYS.hardwareComponents(id) });
      qc.invalidateQueries({ queryKey: KEYS.commands(id) });
    },
  });
}

export function useAgentTokens(id: string) {
  return useQuery({
    queryKey: KEYS.tokens(id),
    queryFn: () => agentsApi.listTokens(id),
    enabled: !!id,
  });
}

export function useUpdateAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateAgentRequest }) =>
      agentsApi.update(id, data),
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: KEYS.detail(vars.id) });
      qc.invalidateQueries({ queryKey: KEYS.all });
    },
  });
}

export function useDeleteAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      input: string | { id: string; linkedAssetAction?: "Retire" | "KeepActive" | "DeleteAsset" },
    ) =>
      typeof input === "string"
        ? agentsApi.delete(input)
        : agentsApi.delete(input.id, input.linkedAssetAction),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEYS.all });
      qc.invalidateQueries({ queryKey: ["assets"] });
    },
  });
}

/** Lixeira de agentes (soft-deleted). Habilitar só quando a visão está aberta. */
export function useDeletedAgents(
  params?: { clientId?: string; search?: string; page?: number; pageSize?: number },
  options?: { enabled?: boolean },
) {
  const page = Math.max(1, params?.page ?? 1);
  const pageSize = Math.min(200, Math.max(1, params?.pageSize ?? 200));
  const clientId = params?.clientId || undefined;
  const search = params?.search?.trim() || undefined;

  return useQuery({
    queryKey: KEYS.deleted({ clientId, search, page, pageSize }),
    queryFn: ({ signal }) =>
      agentsApi.listDeleted({ clientId, search, page, pageSize }, { signal }),
    enabled: options?.enabled ?? true,
    staleTime: 30_000,
  });
}

/**
 * Reenvia o comando de desinstalacao remota (decommission) para um agente na
 * lixeira. Uso: o primeiro envio nao chegou (agente offline no delete, NATS
 * indisponível) e o agente continua instalado na máquina.
 */
export function useRequestDecommission() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => agentsApi.requestDecommission(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEYS.all });
    },
  });
}

/** Tira o agente da lixeira (volta à listagem normal). */
export function useRestoreAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => agentsApi.restore(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEYS.all });
    },
  });
}

/**
 * Exclusão definitiva (hard delete). force=true confirma a remoção de agente
 * com chamados vinculados; sem force o backend responde 409.
 */
export function usePurgeAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, force = false }: { id: string; force?: boolean }) =>
      agentsApi.purge(id, force),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEYS.all });
    },
  });
}

export function useSendCommand() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: SendCommandRequest }) =>
      agentsApi.sendCommand(id, data),
    onSuccess: (_d, vars) =>
      qc.invalidateQueries({ queryKey: KEYS.commands(vars.id) }),
  });
}

export function useCreateAgentToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: CreateTokenRequest }) =>
      agentsApi.createToken(id, data),
    onSuccess: (_d, vars) =>
      qc.invalidateQueries({ queryKey: KEYS.tokens(vars.id) }),
  });
}

export function useApproveZeroTouch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (agentId: string) => agentsApi.approveZeroTouch(agentId),
    onSuccess: (_d, agentId) => {
      qc.invalidateQueries({ queryKey: KEYS.detail(agentId) });
      qc.invalidateQueries({ queryKey: KEYS.all });
    },
  });
}

export function useRestartAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data?: RestartRequest }) =>
      agentsApi.restart(id, data),
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: KEYS.commands(vars.id) });
    },
  });
}

export function useShutdownAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data?: ShutdownRequest }) =>
      agentsApi.shutdown(id, data),
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: KEYS.commands(vars.id) });
    },
  });
}

/**
 * Comando genérico de energia. Hoje usado só para "restart-firmware"
 * (reiniciar na BIOS/UEFI) — o agent valida a capacidade e devolve falha se a
 * máquina estiver em BIOS legado.
 */
export function usePowerAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: PowerActionRequest }) =>
      agentsApi.powerAction(id, data),
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: KEYS.commands(vars.id) });
    },
  });
}

/**
 * Recuperação de fábrica do agente: o comando limpa a configuração local do
 * agente (config, banco, logs, caches e identidade mTLS/P2P) e reinicia o
 * serviço — preservando apenas o token da API e o endereço do servidor.
 *
 * Padrão *dispatch*: a variável da mutação é o próprio id (string), então o
 * onSuccess invalida com o id direto — não com `vars.id` como nos hooks cujo
 * payload é um objeto (ex.: usePowerAction).
 */
export function useRecoverAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => agentsApi.recovery(id),
    onSuccess: (_d, id) => {
      qc.invalidateQueries({ queryKey: KEYS.commands(id) });
      qc.invalidateQueries({ queryKey: KEYS.detail(id) });
    },
  });
}

export function useWakeOnLan() {
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data?: WakeOnLanRequest }) =>
      agentsApi.wakeOnLan(id, data),
  });
}

export function useSetAgentMaintenance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, enabled, reason, untilUtc }: { id: string; enabled: boolean; reason?: string | null; untilUtc?: string | null }) =>
      agentsApi.setMaintenance(id, { enabled, reason, untilUtc }),
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: KEYS.all });
      qc.invalidateQueries({ queryKey: KEYS.detail(vars.id) });
      qc.invalidateQueries({ queryKey: ["sites"] });
    },
  });
}

export function useSetBulkAgentsMaintenance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { agentIds: string[]; enabled: boolean; reason?: string | null; untilUtc?: string | null }) =>
      agentsApi.setMaintenanceBulk(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEYS.all });
      qc.invalidateQueries({ queryKey: ["sites"] });
    },
  });
}

export function useSetAgentMachineType() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, machineType }: { id: string; machineType: string | null }) =>
      agentsApi.setMachineType(id, machineType),
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: KEYS.all });
      qc.invalidateQueries({ queryKey: KEYS.detail(vars.id) });
    },
  });
}

export function useSetBulkAgentsMachineType() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ agentIds, machineType }: { agentIds: string[]; machineType: string | null }) =>
      agentsApi.setMachineTypeBulk(agentIds, machineType),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEYS.all });
    },
  });
}
