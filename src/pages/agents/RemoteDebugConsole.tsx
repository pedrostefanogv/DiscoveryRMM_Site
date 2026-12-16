import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSearchParams } from "react-router-dom";
import {
  agentsApi,
  clientsApi,
  sitesApi,
  type RemoteDebugLogEvent,
  type RemoteDebugLogLevel,
} from "@/api";
import { getNatsService, resetNatsService, type DashboardEvent, type NatsCredentialsResponse } from "@/api/nats";
import {
  buildViewerControlEnvelope,
  decodeControlEnvelope,
} from "@/api/sessionLiveness";
import { useSessionLiveness } from "@/hooks/useSessionLiveness";
import { realtimeConfig, resolveNatsWsUrl } from "@/config/realtime";
import { useAuth } from "@/auth/AuthContext";
import { Badge, Button, ErrorDisplay, Icon } from "@/components/ui";
import { ThemeToggle } from "@/components/auth/ThemeToggle";
import { RemoteDebugLogRow, type FormattedDebugLogEvent } from "./RemoteDebugLogRow";

const MAX_LOG_LINES = 2000;
const WAITING_HINT_MS = 12_000;

const LEVELS: RemoteDebugLogLevel[] = ["trace", "debug", "info", "warn", "error"];

const LEVEL_LABELS: Record<RemoteDebugLogLevel, string> = {
  trace: "TRACE",
  debug: "DEBUG",
  info: "INFO",
  warn: "WARN",
  error: "ERROR",
};

// ── Identidade do alvo (cliente › site › agente) ──────────────────────────
//
// O console é aberto como popup com apenas ids na query string. Resolvemos os
// nomes no cliente (a partir do subject NATS + API) para o operador saber, sem
// ambiguidade, QUAL agente está sendo depurado — antes só aparecia
// "019faa6f", que não identifica nada.
interface DebugTarget {
  clientId: string | null;
  siteId: string | null;
  clientName: string | null;
  siteName: string | null;
  agentName: string | null;
}

function shortId(id: string | null | undefined): string {
  const value = (id ?? "").trim();
  if (!value) return "—";
  return value.length > 8 ? value.slice(0, 8) : value;
}

/**
 * Extrai clientId/siteId do subject canônico do remote debug:
 * `tenant.<clientId>.site.<siteId>.agent.<agentId>.remote-debug.log`
 * Permite mostrar a hierarquia imediatamente, antes da API responder.
 */
function parseSubjectIds(subject: string): { clientId?: string; siteId?: string; agentId?: string } {
  const parts = subject.split(".").filter(Boolean);
  const after = (key: string) => {
    const index = parts.indexOf(key);
    return index >= 0 ? parts[index + 1] : undefined;
  };
  return {
    clientId: parts[0] === "tenant" ? parts[1] : undefined,
    siteId: after("site"),
    agentId: after("agent"),
  };
}

/**
 * Deriva o subject único de controle a partir do subject de log quando a query
 * string não traz `controlSubject` (ex.: popup aberta por uma versão anterior).
 */
function deriveControlSubject(logSubject: string): string {
  const value = (logSubject ?? "").trim();
  if (value.endsWith(".remote-debug.log")) {
    return value.slice(0, -".log".length) + ".control";
  }
  return "";
}

function parsePositiveInt(value: string | null): number | undefined {
  if (!value) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function formatTimestamp(ts: string | undefined): string {
  if (!ts) return "--:--:--";
  const value = new Date(ts);
  if (Number.isNaN(value.getTime())) return "--:--:--";
  return value.toLocaleTimeString("pt-BR", {
    hour12: false,
    fractionalSecondDigits: 3,
  });
}

function normalizeLevel(value: string | undefined): RemoteDebugLogLevel {
  const level = (value ?? "info").toLowerCase();
  if (level === "trace" || level === "debug" || level === "info" || level === "warn" || level === "error") {
    return level;
  }
  return "info";
}

function withSystemMessage(message: string): RemoteDebugLogEvent {
  return {
    sessionId: "system",
    agentId: "system",
    level: "info",
    message,
    timestampUtc: new Date().toISOString(),
    transport: "nats",
  };
}

function toFormattedLog(entry: RemoteDebugLogEvent, seq: number): FormattedDebugLogEvent {
  return {
    entry,
    normalizedLevel: normalizeLevel(entry.level),
    formattedTime: formatTimestamp(entry.timestampUtc),
    isSystem: entry.sessionId === "system",
    rowKey: `${entry.sessionId}-${entry.sequence ?? "s"}-${seq}`,
  };
}

function safeStringify(value: unknown): string {
  try {
    const json = JSON.stringify(value);
    return typeof json === "string" ? json : String(value);
  } catch {
    return String(value);
  }
}

function detectLogEvent(data: Record<string, unknown>): RemoteDebugLogEvent | null {
  const rawLevel = data.level;
  const level = typeof rawLevel === "string" ? normalizeLevel(rawLevel) : "info";
  const message =
    typeof data.message === "string"
      ? data.message
      : safeStringify(data);

  return {
    sessionId: typeof data.sessionId === "string" ? data.sessionId : "unknown",
    agentId: typeof data.agentId === "string" ? data.agentId : "unknown",
    level,
    message,
    timestampUtc: typeof data.timestampUtc === "string" ? data.timestampUtc : new Date().toISOString(),
    sequence: typeof data.sequence === "number" ? data.sequence : undefined,
    transport: "nats",
  };
}

function formatLogLine(entry: RemoteDebugLogEvent): string {
  const level = normalizeLevel(entry.level).toUpperCase().padEnd(5);
  return `${entry.timestampUtc}\t${level}\t${entry.message}`;
}

export default function RemoteDebugConsole() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { session } = useAuth();

  const sessionId = searchParams.get("sessionId") ?? "";
  const agentId = searchParams.get("agentId") ?? "";
  const subject = searchParams.get("subject") ?? "";
  const expiresAt = searchParams.get("expiresAt") ?? "";
  // Fallback para o próprio endpoint do site quando o painel não define a URL
  // externa do NATS (campo vazio na configuração do servidor).
  const natsUrl = resolveNatsWsUrl(searchParams.get("natsUrl") ?? realtimeConfig.natsUrl);
  const jwtParam = searchParams.get("jwt");
  const nkeySeedParam = searchParams.get("nkeySeed");
  // Subject único de controle (ping/pong/setLevel). Vem do launcher; se a
  // popup foi aberta sem ele, deriva do subject de log.
  const controlSubject =
    searchParams.get("controlSubject") || deriveControlSubject(subject);
  const pingIntervalSeconds = parsePositiveInt(searchParams.get("pingInterval"));
  const missedPingsBeforeClose = parsePositiveInt(searchParams.get("misses"));
  const initialGraceSeconds = parsePositiveInt(searchParams.get("grace"));
  const keepAliveSeconds = parsePositiveInt(searchParams.get("keepAlive"));
  // Expiração do JWT NATS (≠ da sessão). Sem ela, o NatsService acharia que a
  // credencial está expirando e cairia na rota GLOBAL de credenciais, que não
  // autoriza o subject da sessão (e pode nem existir — 404).
  const credsExpiresAtParam = searchParams.get("credsExpiresAt") ?? "";

  // Auto-conecta: a sessão já foi criada no servidor antes de a popup abrir, e
  // o NATS não faz replay — cada segundo parado em "iniciar debug" era log
  // perdido para sempre.
  const [connectionState, setConnectionState] = useState<"connecting" | "connected" | "reconnecting" | "closed">("closed");
  const [debugState, setDebugState] = useState<"idle" | "running" | "stopped">("running");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [logs, setLogs] = useState<FormattedDebugLogEvent[]>([]);
  const [lastSequence, setLastSequence] = useState<number | null>(null);
  const [isRestarting, setIsRestarting] = useState(false);
  const [isReopening, setIsReopening] = useState(false);
  const [currentLevel, setCurrentLevel] = useState<RemoteDebugLogLevel>("debug");
  // expiresAt deixa de ser só a query string: o keepalive renova e o valor
  // precisa refletir o prazo atual no console.
  const [sessionExpiresAt, setSessionExpiresAt] = useState(expiresAt);
  const [maxExpiresAt, setMaxExpiresAt] = useState<string>("");
  // Expiração (ms) do JWT NATS atual; usada para refresh proativo. 0 = nunca
  // buscou (o keepalive busca na primeira oportunidade).
  const credsExpiresAtRef = useRef<number>(
    Number.isFinite(Date.parse(credsExpiresAtParam))
      ? Date.parse(credsExpiresAtParam)
      : 0,
  );
  const [expired, setExpired] = useState(false);
  // Popover "Detalhes da sessão": seq/subject saem do fluxo principal e só
  // aparecem sob demanda (i, ícone de info).
  const [sessionInfoOpen, setSessionInfoOpen] = useState(false);
  const sessionInfoRef = useRef<HTMLDivElement | null>(null);
  const [subjectCopied, setSubjectCopied] = useState(false);

  const [copyState, setCopyState] = useState<"idle" | "ok" | "error">("idle");
  const [wrapLines, setWrapLines] = useState(true);
  const [levelFilters, setLevelFilters] = useState<Record<RemoteDebugLogLevel, boolean>>({
    trace: true,
    debug: true,
    info: true,
    warn: true,
    error: true,
  });

  const [target, setTarget] = useState<DebugTarget | null>(null);
  const [targetLoading, setTargetLoading] = useState(false);

  const consoleRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [autoScroll, setAutoScroll] = useState(true);
  // Espelho de autoScroll: o handler de scroll lê o valor ATUAL sem depender do
  // closure do render (e sem precisar recriar o listener).
  const autoScrollRef = useRef(autoScroll);
  // Sequência de linhas recebidas. Não usa logs.length porque o console
  // descarta as mais antigas no teto de MAX_LOG_LINES: o comprimento estagna,
  // mas a sequência continua crescendo.
  const logSeqRef = useRef(0);
  // Sequência observada na última vez em que o console estava no fim. A
  // diferença são as linhas que chegaram em modo manual.
  const pinnedSeqRef = useRef(0);
  const [pendingLines, setPendingLines] = useState(0);

  // Batching por requestAnimationFrame para evitar re-renders excessivos em
  // bursts de TRACE/DEBUG.
  const pendingLogsRef = useRef<FormattedDebugLogEvent[]>([]);
  const pendingSeqRef = useRef<number | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const flushLogs = useCallback(() => {
    rafIdRef.current = null;
    const batch = pendingLogsRef.current;
    const maxSeq = pendingSeqRef.current;
    if (batch.length === 0 && maxSeq === null) return;
    pendingLogsRef.current = [];
    pendingSeqRef.current = null;

    if (batch.length > 0) {
      setLogs((previous) => {
        const next = [...previous, ...batch];
        if (next.length <= MAX_LOG_LINES) return next;
        return next.slice(next.length - MAX_LOG_LINES);
      });
    }
    if (maxSeq !== null) {
      setLastSequence((current) =>
        typeof current !== "number" ? maxSeq : Math.max(current, maxSeq),
      );
    }
  }, []);

  const enqueueLog = useCallback(
    (entry: RemoteDebugLogEvent) => {
      logSeqRef.current += 1;
      pendingLogsRef.current.push(toFormattedLog(entry, logSeqRef.current));
      if (typeof entry.sequence === "number") {
        pendingSeqRef.current =
          pendingSeqRef.current === null
            ? entry.sequence
            : Math.max(pendingSeqRef.current, entry.sequence);
      }
      if (rafIdRef.current === null) {
        rafIdRef.current = window.requestAnimationFrame(flushLogs);
      }
    },
    [flushLogs],
  );

  const appendImmediateLog = useCallback((entry: RemoteDebugLogEvent) => {
    logSeqRef.current += 1;
    const formatted = toFormattedLog(entry, logSeqRef.current);
    setLogs((previous) => {
      const next = [...previous, formatted];
      if (next.length <= MAX_LOG_LINES) return next;
      return next.slice(next.length - MAX_LOG_LINES);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  const scrollToBottom = useCallback(() => {
    const element = consoleRef.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
  }, []);

  useEffect(() => {
    autoScrollRef.current = autoScroll;
  }, [autoScroll]);

  // Fecha o popover ao clicar fora ou com Escape.
  useEffect(() => {
    if (!sessionInfoOpen) return;
    const handleClick = (event: MouseEvent) => {
      if (sessionInfoRef.current && event.target instanceof Node && !sessionInfoRef.current.contains(event.target)) {
        setSessionInfoOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSessionInfoOpen(false);
    };
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [sessionInfoOpen]);

  const cleanupRef = useRef<(() => void) | null>(null);
  // Limita a recuperação de auth: sem contador, um auth_error persistente
  // (ex.: auth callout recusando) geraria loop infinito de fetch de credencial
  // + reconexão, martelando a API e o NATS. Reseta quando conecta.
  const authRecoveryAttemptsRef = useRef(0);
  // Marca que o limite foi atingido: a mensagem acionável do limite não pode ser
  // sobrescrita por uma recuperação que ainda estava em voo.
  const authRecoveryExhaustedRef = useRef(false);
  // A sessao deixou de existir no servidor (renew 404 / TTL): a recuperacao de
  // credencial e inutil e a mensagem NAO pode culpar o auth callout.
  const sessionGoneRef = useRef(false);
  // Último refresh de credencial escopada falhou? Se sim, o erro de auth NÃO é
  // do callout: é a sessão/rota de credenciais. Sem isso a mensagem final
  // mandava investigar o auth callout e escondia a causa real.
  const credsRefreshFailedRef = useRef(false);
  const MAX_AUTH_RECOVERY_ATTEMPTS = 2;
  // Instância REAL do NatsService criada pelo connect. Usar a ref (em vez do
  // singleton getNatsService()) evita pingar/publicar num serviço "dummy"
  // criado entre resetNatsService() e a recriação.
  const natsServiceRef = useRef<ReturnType<typeof getNatsService> | null>(null);

  useEffect(() => {
    setSessionExpiresAt(expiresAt);
  }, [expiresAt]);

  // Ids vindos do subject: disponíveis antes de qualquer chamada de API.
  const subjectIds = useMemo(() => parseSubjectIds(subject), [subject]);
  const resolvedAgentId = agentId || subjectIds.agentId || "";
  const clientId = target?.clientId ?? subjectIds.clientId ?? null;
  const siteId = target?.siteId ?? subjectIds.siteId ?? null;

  // Resolve nomes de cliente/site/agente (best-effort: sem permissão ou offline
  // a barra continua mostrando os ids curtos).
  useEffect(() => {
    if (!resolvedAgentId) {
      setTarget(null);
      return;
    }

    let cancelled = false;
    setTargetLoading(true);

    void (async () => {
      try {
        const agent = await agentsApi.get(resolvedAgentId);
        if (cancelled) return;

        const next: DebugTarget = {
          clientId: agent.clientId ?? null,
          siteId: agent.siteId ?? null,
          clientName: null,
          siteName: null,
          agentName: (agent.displayName ?? "").trim() || (agent.hostname ?? "").trim() || null,
        };

        if (agent.clientId) {
          const [client, site] = await Promise.all([
            clientsApi.get(agent.clientId).catch(() => null),
            agent.siteId ? sitesApi.get(agent.clientId, agent.siteId).catch(() => null) : Promise.resolve(null),
          ]);
          if (cancelled) return;
          next.clientName = client?.name?.trim() || null;
          next.siteName = site?.name?.trim() || null;
        }

        setTarget(next);
      } catch {
        // Sem acesso ao agente: mantém apenas os ids derivados do subject.
        if (!cancelled) {
          setTarget({ clientId: null, siteId: null, clientName: null, siteName: null, agentName: null });
        }
      } finally {
        if (!cancelled) setTargetLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [resolvedAgentId]);

  const levelCounts = useMemo(() => {
    const counts: Record<RemoteDebugLogLevel, number> = {
      trace: 0,
      debug: 0,
      info: 0,
      warn: 0,
      error: 0,
    };
    for (const item of logs) {
      counts[item.normalizedLevel] += 1;
    }
    return counts;
  }, [logs]);

  const hasAgentLogs = useMemo(() => logs.some((item) => !item.isSystem), [logs]);

  const displayLogs = useMemo(
    () => logs.filter((item) => levelFilters[item.normalizedLevel]),
    [levelFilters, logs],
  );

  const [messageFilter, setMessageFilter] = useState("");
  const deferredMessageFilter = useDeferredValue(messageFilter);
  const normalizedQuery = useMemo(
    () => deferredMessageFilter.trim().toLowerCase(),
    [deferredMessageFilter],
  );

  const visibleLogs = useMemo(() => {
    if (!normalizedQuery) return displayLogs;
    return displayLogs.filter((item) =>
      item.entry.message.toLowerCase().includes(normalizedQuery),
    );
  }, [displayLogs, normalizedQuery]);

  const allLevelsActive = LEVELS.every((level) => levelFilters[level]);
  const isFiltered = Boolean(normalizedQuery) || !allLevelsActive;

  // Segue o fim a cada linha nova enquanto o modo auto está ligado.
  // useLayoutEffect rola ANTES do paint (a linha nova nunca aparece cortada).
  // A área de logs é o scroller (root com h-screen); com o antigo min-h-screen o
  // documento é que rolava e este assignment era um no-op.
  useLayoutEffect(() => {
    if (!autoScroll) return;
    scrollToBottom();
  }, [visibleLogs, autoScroll, scrollToBottom]);

  // Conta as linhas que chegaram enquanto o operador está em modo manual para
  // oferecer o "ir para o fim" em um clique.
  useEffect(() => {
    if (autoScroll) {
      pinnedSeqRef.current = logSeqRef.current;
      setPendingLines(0);
      return;
    }
    setPendingLines(Math.max(0, logSeqRef.current - pinnedSeqRef.current));
  }, [autoScroll, logs]);

  const resumeAutoScroll = useCallback(() => {
    setAutoScroll(true);
    scrollToBottom();
  }, [scrollToBottom]);

  const toggleAutoScroll = useCallback(() => {
    if (autoScroll) {
      setAutoScroll(false);
      return;
    }
    resumeAutoScroll();
  }, [autoScroll, resumeAutoScroll]);

  const handleClearLogs = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    pendingLogsRef.current = [];
    pendingSeqRef.current = null;
    pinnedSeqRef.current = logSeqRef.current;
    setPendingLines(0);
    setAutoScroll(true);
    setLogs([]);
  }, []);

  const handleClearFilters = useCallback(() => {
    setMessageFilter("");
    setLevelFilters({
      trace: true,
      debug: true,
      info: true,
      warn: true,
      error: true,
    });
  }, []);

  // Atalhos de teclado estilo terminal: Ctrl+F / '/' foca busca; Ctrl+K / Ctrl+L limpa console.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const targetEl = event.target as HTMLElement | null;
      const inEditable =
        targetEl?.tagName === "INPUT" ||
        targetEl?.tagName === "TEXTAREA" ||
        targetEl?.tagName === "SELECT" ||
        targetEl?.isContentEditable;

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (event.key === "/" && !inEditable) {
        event.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if ((event.ctrlKey || event.metaKey) && (event.key.toLowerCase() === "k" || event.key.toLowerCase() === "l")) {
        event.preventDefault();
        handleClearLogs();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [handleClearLogs]);

  const buildCredentials = useCallback((): NatsCredentialsResponse | null => {
    if (!jwtParam || !nkeySeedParam) return null;
    return {
      jwt: jwtParam,
      nkeySeed: nkeySeedParam,
      publicKey: "",
      // A expiração é do JWT, NÃO da sessão: usar a da sessão fazia o serviço
      // reemitir credenciais pela rota global do dashboard.
      expiresAtUtc:
        credsExpiresAtParam ||
        expiresAt ||
        new Date(Date.now() + 60 * 60_000).toISOString(),
      // O canal de controle é assinado pelo viewer (pong/closed/levelChanged)
      // além dos logs. A allow-list local precisa cobrir os dois subjects.
      publishSubjects: [],
      subscribeSubjects: [subject, controlSubject].filter(Boolean),
    };
  }, [jwtParam, nkeySeedParam, credsExpiresAtParam, expiresAt, subject, controlSubject]);

  // Credencial escopada da SESSÃO. É a única fonte válida para o console: a
  // rota global do dashboard não inclui o subject do agente no JWT.
  const fetchScopedCredentials = useCallback(async (): Promise<NatsCredentialsResponse> => {
    const fresh = await agentsApi.getRemoteDebugNatsCredentials(agentId, sessionId);
    return {
      jwt: fresh.jwt,
      nkeySeed: fresh.nkeySeed,
      publicKey: "",
      expiresAtUtc: fresh.expiresAtUtc,
      publishSubjects: [],
      subscribeSubjects: [subject, controlSubject].filter(Boolean),
    };
  }, [agentId, sessionId, subject, controlSubject]);

  // ── Canal de controle: liveness (ping-pong) + renovação contínua ──────────
  //
  // O núcleo useSessionLiveness é agnóstico ao debug: recebe aqui as funções
  // de sinal e keepalive. Ele pinga no subject único, detecta a ausência do
  // agente (grace inicial + 3 misses) e renova o TTL no servidor por HTTP.
  const sendControlPing = useCallback(
    (sequence: number) => {
      if (!sessionId || !controlSubject) return;
      // Só publica no serviço REAL criado pelo connect (nunca no dummy).
      const natsService = natsServiceRef.current;
      if (!natsService) return;
      const envelope = buildViewerControlEnvelope("ping", sessionId, sequence);
      void natsService
        .publish(controlSubject, envelope as unknown as Record<string, unknown>)
        .catch(() => {
          // Falha ao publicar o ping é tolerada: o agente também envia o seu e
          // a ausência real é detectada pela falta de resposta.
        });
    },
    [sessionId, controlSubject],
  );

  const handleKeepAlive = useCallback(async () => {
    // Refresh PROATIVO da credencial NATS escopada: a cada keepalive, se o JWT
    // está a <10min de expirar, reemite para que a próxima (re)conexão já use
    // a credencial nova — sem depender de auth_error e sem tocar na rota global.
    const expiresAtMs = credsExpiresAtRef.current;
    if (!expiresAtMs || expiresAtMs - Date.now() < 10 * 60_000) {
      try {
        const fresh = await fetchScopedCredentials();
        credsExpiresAtRef.current = Date.parse(fresh.expiresAtUtc);
        natsServiceRef.current?.setPreSuppliedCredentials(fresh);
        credsRefreshFailedRef.current = false;
      } catch {
        // Mantém a credencial atual; auth_error cobre uma expiração real.
        credsRefreshFailedRef.current = true;
      }
    }

    const result = await agentsApi.renewRemoteDebugSession(agentId, sessionId);
    return {
      expiresAtUtc: result.expiresAtUtc,
      maxExpiresAtUtc: result.maxExpiresAtUtc,
      sessionActive: result.sessionActive,
      endReason: result.endReason,
    };
  }, [agentId, sessionId, fetchScopedCredentials]);

  const handlePeerLost = useCallback(() => {
    // Para a liveness/keepalive: sem isso o hook continuaria renovando uma
    // sessão que o console já considera morta.
    setDebugState("stopped");
    setConnectionState("closed");
    setErrorMessage(
      "O agente não respondeu ao canal de controle. Sessão encerrada automaticamente — clique em \"Nova sessão\" para reconectar.",
    );
    appendImmediateLog(
      withSystemMessage("SEM AGENTE: sessão encerrada automaticamente pelo ping-pong."),
    );
    void agentsApi.stopRemoteDebugSession(agentId, sessionId).catch(() => {
      // best-effort: a sessão já está inutilizável
    });
  }, [agentId, sessionId, appendImmediateLog]);

  const handleLivenessExpired = useCallback((reason: string) => {
    // Encerra a liveness para não ficar renovando uma sessão já finalizada.
    sessionGoneRef.current = true;
    setDebugState("stopped");
    setExpired(true);
    setConnectionState("closed");
    // Mensagem acionável: sem isso o operador via só "EXPIRADO" e não sabia
    // que precisava reabrir o debug (a sessão some da API em memória a cada
    // restart/redeploy — o renew passa a responder 404).
    setErrorMessage(
      reason === "sessao-nao-encontrada"
        ? "A sessão não existe mais no servidor (a API pode ter sido reiniciada ou a sessão foi limpa). Clique em \"Nova sessão\" para reconectar."
        : `Sessão encerrada pelo servidor (${reason}). Clique em "Nova sessão" para reconectar.`,
    );
    appendImmediateLog(withSystemMessage("Sessão encerrada pelo servidor (" + reason + ")."));
  }, [appendImmediateLog]);

  const liveness = useSessionLiveness({
    enabled: debugState === "running",
    sessionId,
    connectionState,
    pingIntervalSeconds,
    missedPingsBeforeClose,
    initialGraceSeconds,
    keepAliveSeconds,
    sendPing: sendControlPing,
    keepAlive: handleKeepAlive,
    onPeerLost: handlePeerLost,
    onExpired: handleLivenessExpired,
    onKeepAlive: (result) => {
      setSessionExpiresAt(result.expiresAtUtc);
      if (result.maxExpiresAtUtc) setMaxExpiresAt(result.maxExpiresAtUtc);
    },
  });

  // Retorna a função de teardown (ou null quando nem chegou a conectar).
  // Devolver o disposer — em vez de só gravar em cleanupRef ao final — é o que
  // garante que um unmount/troca de sessão DURANTE o connect (antes do
  // subscribe resolver) não deixe assinatura órfã; no StrictMode do dev isso
  // duplicava as linhas no console.
  const connect = useCallback(async (): Promise<(() => void) | null> => {
    if (!sessionId || !agentId) {
      setErrorMessage("Parâmetros inválidos para a sessão de remote debug.");
      setConnectionState("closed");
      return null;
    }

    if (!session.accessToken) {
      setErrorMessage("Sessão autenticada não encontrada para conectar no NATS.");
      setConnectionState("closed");
      return null;
    }

    if (!subject) {
      setErrorMessage("Sessão sem subject NATS para consumir logs de remote debug.");
      setConnectionState("closed");
      return null;
    }

    if (!natsUrl) {
      setErrorMessage("URL NATS não informada para o console de remote debug.");
      setConnectionState("closed");
      return null;
    }

    let disposed = false;
    const disposers: Array<() => void> = [];
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      for (const fn of disposers) {
        try {
          fn();
        } catch {
          // teardown best-effort: nunca deve derrubar a UI
        }
      }
      disposers.length = 0;
      if (natsServiceRef.current === natsService) {
        natsServiceRef.current = null;
      }
    };

    setConnectionState("connecting");
    setErrorMessage(null);

    const creds = buildCredentials();

    resetNatsService();
    const natsService = getNatsService({
      url: natsUrl,
      enabled: true,
      // O console SEMPRE usa credenciais JWT escopadas da sessão
      // (POST .../nats-credentials). O modo global do dashboard autentica com o
      // token da API e IGNORA as credenciais, quebrando a allow-list do
      // subject; e a rota global de credenciais retorna 404/não autoriza o
      // subject da sessão. O provider garante a fonte correta em qualquer
      // reconexão, sem depender do jwt/nkeySeed da query string.
      authMode: "jwt_credentials",
      credentialsProvider: fetchScopedCredentials,
      scopeMode: "preserve",
    });
    natsServiceRef.current = natsService;

    if (creds) {
      natsService.setPreSuppliedCredentials(creds);
    }

    const unsubscribeConnectionState = natsService.onConnectionStateChange((state) => {
      if (disposed) return;
      if (state === "connected") {
        authRecoveryAttemptsRef.current = 0;
        authRecoveryExhaustedRef.current = false;
        setConnectionState("connected");
        setErrorMessage(null);
        return;
      }
      if (state === "reconnecting") {
        setConnectionState("reconnecting");
        return;
      }
      if (state === "connecting") {
        setConnectionState("connecting");
        return;
      }
      if (state === "auth_error") {
        // Sessao que o servidor ja nao conhece: nao ha credencial a renovar.
        // Sem este curto-circuito o operador recebia uma mensagem enganosa
        // mandando investigar o auth callout, quando a causa era a sessao ter
        // desaparecido (API reiniciada/limpa).
        if (sessionGoneRef.current) {
          setConnectionState("closed");
          setErrorMessage(
            "A sessão de debug não existe mais no servidor. Clique em \"Nova sessão\" para reconectar.",
          );
          return;
        }
        // JWT NATS expirado no meio da sessão longa: em vez de auth_error
        // terminal (que travava o console até reconectar à mão), busca
        // credencial fresca (escopada) e reconecta. O stream é retomado pelo
        // restoreSubscriptions do próprio serviço.
        //
        // LIMITE: se o servidor continuar recusando (ex.: auth callout com
        // problema), parar evita loop infinito martelando a API.
        authRecoveryAttemptsRef.current += 1;
        if (authRecoveryAttemptsRef.current > MAX_AUTH_RECOVERY_ATTEMPTS) {
          authRecoveryExhaustedRef.current = true;
          setConnectionState("closed");
          setErrorMessage(
            credsRefreshFailedRef.current || sessionGoneRef.current
              ? "A sessão de debug não está mais disponível no servidor: não foi possível renovar as credenciais da sessão. Clique em \"Nova sessão\" para reconectar."
              : "O servidor NATS recusou as credenciais da sessão após várias tentativas. " +
                  "Confirme nos logs da API \"Rejected pre-issued NATS JWT\" (validade/assinatura) " +
                  "e \"Authorization Violation\" no NATS.",
          );
          return;
        }
        setConnectionState("reconnecting");
        void (async () => {
          try {
            const fresh = await fetchScopedCredentials();
            if (disposed) return;
            credsRefreshFailedRef.current = false;
            natsService.setPreSuppliedCredentials(fresh);
            const reconnected = await natsService.forceReconnect();
            if (disposed) return;
            if (!reconnected && !authRecoveryExhaustedRef.current) {
              const diagnostics = natsService.getConnectionDiagnostics();
              setConnectionState("closed");
              setErrorMessage(
                diagnostics.lastErrorMessage ??
                  "Falha de autenticação no NATS para o console de remote debug.",
              );
            }
          } catch (error) {
            credsRefreshFailedRef.current = true;
            if (!disposed && !authRecoveryExhaustedRef.current) {
              const detail = error instanceof Error ? error.message : String(error);
              setConnectionState("closed");
              setErrorMessage(
                "Não foi possível renovar as credenciais NATS da sessão de debug. " +
                  "A sessão pode ter expirado no servidor. Detalhe: " +
                  detail,
              );
            }
          }
        })();
        return;
      }
      setConnectionState("closed");
    });

    const onRemoteDebugEvent = (message: DashboardEvent | Record<string, unknown>) => {
      if (disposed) return;
      const data = "data" in message && message.data ? message.data : message;
      const log = detectLogEvent(data as Record<string, unknown>);
      if (log) {
        enqueueLog(log);
      }
    };

    disposers.push(unsubscribeConnectionState);

    const connected = await natsService.connect();
    if (disposed) return dispose;

    if (!connected) {
      const diagnostics = natsService.getConnectionDiagnostics();
      setConnectionState("closed");
      setErrorMessage(
        diagnostics.lastErrorMessage ??
          "Falha ao conectar no remote debug via NATS.",
      );
      return dispose;
    }

    const subscribed = await natsService.subscribe(subject, onRemoteDebugEvent, {
      connectIfNeeded: false,
    });
    if (disposed) return dispose;

    if (!subscribed) {
      setConnectionState("closed");
      setErrorMessage(
        "Conexão NATS estabelecida, mas não foi possível assinar o subject do remote debug. " +
        "O servidor NATS pode não autorizar este subject para as credenciais fornecidas.",
      );
      return dispose;
    }

    // Canal de controle (ping/pong/setLevel). Frames de controle NÃO entram
    // na lista de logs: alimentam a liveness e os estados da toolbar.
    const onControlEvent = (message: DashboardEvent | Record<string, unknown>) => {
      if (disposed) return;
      const data = "data" in message && message.data ? message.data : message;
      const envelope = decodeControlEnvelope(data);
      if (!envelope || envelope.sessionId !== sessionId) return;
      if (envelope.from === "viewer") return; // eco no subject único

      liveness.notePeerSignal();

      if (envelope.type === "closed") {
        const reason =
          typeof envelope.payload?.reason === "string"
            ? envelope.payload.reason
            : "encerrada";
        appendImmediateLog(
          withSystemMessage(`Sessão encerrada pelo agente (${reason}).`),
        );
      }
    };

    let controlSubscribed = true;
    if (controlSubject) {
      controlSubscribed = await natsService.subscribe(
        controlSubject,
        onControlEvent,
        { connectIfNeeded: false },
      );
      if (disposed) return dispose;
      if (controlSubscribed) {
        disposers.push(() =>
          natsService.unsubscribe(controlSubject, onControlEvent),
        );
      }
    }

    setErrorMessage(null);
    setConnectionState("connected");
    appendImmediateLog(withSystemMessage(`Escutando subject NATS: ${subject}`));
    if (controlSubject) {
      appendImmediateLog(
        withSystemMessage(
          controlSubscribed
            ? `Canal de controle ativo: ${controlSubject}`
            : `Canal de controle indisponível (${controlSubject}); a sessão não renovará.`,
        ),
      );
    }

    disposers.push(() => natsService.unsubscribe(subject, onRemoteDebugEvent));
    return dispose;
  }, [
    agentId,
    appendImmediateLog,
    buildCredentials,
    controlSubject,
    enqueueLog,
    fetchScopedCredentials,
    liveness,
    natsUrl,
    session.accessToken,
    sessionId,
    subject,
  ]);

  // Conecta sempre que o estado é "running" E reconecta quando a sessão muda
  // (troca de nível ou nova sessão gera novo sessionId/subject).
  useEffect(() => {
    if (debugState !== "running") return;

    let cancelled = false;
    let dispose: (() => void) | null = null;

    void connect().then((cleanup) => {
      if (!cleanup) return;
      // O connect terminou DEPOIS do efeito ser limpo (unmount ou troca de
      // sessão): descarta imediatamente, sem deixar assinatura viva.
      if (cancelled) {
        cleanup();
        return;
      }
      dispose = cleanup;
      cleanupRef.current = cleanup;
    });

    return () => {
      cancelled = true;
      dispose?.();
      dispose = null;
      cleanupRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debugState, sessionId, subject, natsUrl]);

  useEffect(() => {
    if (!sessionExpiresAt) return;
    const expiresAtTs = new Date(sessionExpiresAt).getTime();
    if (Number.isNaN(expiresAtTs)) return;

    const markExpired = () => {
      setExpired(true);
      setDebugState("stopped");
      setConnectionState("closed");
      appendImmediateLog(
        withSystemMessage("Sessão expirada (TTL atingido). O agente já parou de publicar."),
      );
    };

    const remainingMs = expiresAtTs - Date.now();
    if (remainingMs <= 0) {
      markExpired();
      return;
    }

    const timerId = window.setTimeout(markExpired, remainingMs);
    return () => {
      window.clearTimeout(timerId);
    };
  }, [sessionExpiresAt, appendImmediateLog]);

  // Aviso de "conectado mas nada chegou": checa apenas logs reais do agente
  // (ignora mensagens de sistema inseridas pelo próprio console).
  const [waitingLongEnough, setWaitingLongEnough] = useState(false);
  useEffect(() => {
    if (debugState !== "running" || connectionState !== "connected" || hasAgentLogs) {
      setWaitingLongEnough(false);
      return;
    }
    const timerId = window.setTimeout(() => setWaitingLongEnough(true), WAITING_HINT_MS);
    return () => window.clearTimeout(timerId);
  }, [debugState, connectionState, hasAgentLogs]);

  const handleStartDebug = () => {
    setDebugState("running");
  };

  const handleStopDebug = () => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    setConnectionState("closed");
    setDebugState("stopped");
    appendImmediateLog(withSystemMessage("Recebimento pausado localmente pelo usuário."));
  };

  const handleEndSession = () => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    sessionGoneRef.current = true;
    setConnectionState("closed");
    setDebugState("stopped");
    setExpired(true);
    appendImmediateLog(withSystemMessage("Sessão encerrada pelo usuário."));
    if (resolvedAgentId && sessionId) {
      void agentsApi.stopRemoteDebugSession(resolvedAgentId, sessionId).catch(() => {
        // best-effort: o console já marcou a sessão como encerrada
      });
    }
  };

  const handleReopenSession = async () => {
    if (!resolvedAgentId || isReopening) return;
    setIsReopening(true);
    setErrorMessage(null);
    try {
      const nextSession = await agentsApi.startRemoteDebugSession(resolvedAgentId, {
        logLevel: currentLevel,
        preferredTransport: "nats",
        ttlMinutes: 20,
      });

      if (!nextSession.natsTenantSubject) {
        throw new Error("Sessão criada sem subject NATS. Verifique a configuração do backend.");
      }

      sessionGoneRef.current = false;
      authRecoveryAttemptsRef.current = 0;
      authRecoveryExhaustedRef.current = false;
      credsRefreshFailedRef.current = false;
      credsExpiresAtRef.current = 0;

      setExpired(false);
      setMaxExpiresAt("");
      setSessionExpiresAt(nextSession.expiresAtUtc);
      setLastSequence(null);

      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("sessionId", nextSession.sessionId);
          next.set("agentId", nextSession.agentId);
          next.set("subject", nextSession.natsTenantSubject!);
          next.set("expiresAt", nextSession.expiresAtUtc);
          if (nextSession.natsWssUrl) next.set("natsUrl", nextSession.natsWssUrl);
          else next.delete("natsUrl");
          if (nextSession.natsControlSubject) next.set("controlSubject", nextSession.natsControlSubject);
          else next.delete("controlSubject");
          if (typeof nextSession.pingIntervalSeconds === "number") {
            next.set("pingInterval", String(nextSession.pingIntervalSeconds));
          }
          if (typeof nextSession.missedPingsBeforeClose === "number") {
            next.set("misses", String(nextSession.missedPingsBeforeClose));
          }
          if (typeof nextSession.initialGraceSeconds === "number") {
            next.set("grace", String(nextSession.initialGraceSeconds));
          }
          if (typeof nextSession.keepAliveSeconds === "number") {
            next.set("keepAlive", String(nextSession.keepAliveSeconds));
          }
          next.delete("jwt");
          next.delete("nkeySeed");
          next.delete("credsExpiresAt");
          return next;
        },
        { replace: true },
      );

      appendImmediateLog(
        withSystemMessage(`Nova sessão iniciada (${shortId(nextSession.sessionId)}).`),
      );
      setDebugState("running");
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Falha ao criar nova sessão de remote debug.";
      setErrorMessage(msg);
    } finally {
      setIsReopening(false);
    }
  };

  /**
   * Troca o nível de log SEM reiniciar: o servidor atualiza o estado/auditoria
   * e entrega setLevel ao agente pelo canal de controle. A sessão, o subject e
   * as linhas já recebidas permanecem.
   */
  const handleSetLevel = async (level: RemoteDebugLogLevel) => {
    if (isRestarting) return;
    setIsRestarting(true);
    setCurrentLevel(level);

    try {
      const result = await agentsApi.setRemoteDebugLogLevel(agentId, sessionId, level);
      setCurrentLevel(result.logLevel);
      appendImmediateLog(
        withSystemMessage(
          `Nível alterado em tempo real para ${LEVEL_LABELS[result.logLevel]} (sem reiniciar a sessão).`,
        ),
      );
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Falha ao alterar o nível de log.";
      setErrorMessage(msg);
      appendImmediateLog(withSystemMessage(`Erro: ${msg}`));
    } finally {
      setIsRestarting(false);
    }
  };

  const handleCopyLogs = async () => {
    const text = visibleLogs.map((item) => formatLogLine(item.entry)).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopyState("ok");
    } catch {
      setCopyState("error");
    }
    window.setTimeout(() => setCopyState("idle"), 2000);
  };

  const handleCopyLine = useCallback(async (entry: RemoteDebugLogEvent) => {
    try {
      await navigator.clipboard.writeText(formatLogLine(entry));
      setCopyState("ok");
    } catch {
      setCopyState("error");
    }
    window.setTimeout(() => setCopyState("idle"), 1500);
  }, []);

  const handleCopySubject = async () => {
    if (!subject) return;
    try {
      await navigator.clipboard.writeText(subject);
      setSubjectCopied(true);
      window.setTimeout(() => setSubjectCopied(false), 2000);
    } catch {
      // clipboard indisponível
    }
  };

  const handleDownloadLogs = () => {
    const text = visibleLogs.map((item) => formatLogLine(item.entry)).join("\n");
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `remote-debug-${shortId(resolvedAgentId)}-${new Date()
      .toISOString()
      .replace(/[:.]/g, "-")}.log`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const handleScroll = () => {
    const element = consoleRef.current;
    if (!element) return;
    const nearBottom =
      element.scrollTop + element.clientHeight >= element.scrollHeight - 20;
    // Só muda quando cruza o limiar; evita re-render a cada evento de scroll.
    if (nearBottom !== autoScrollRef.current) {
      setAutoScroll(nearBottom);
    }
  };

  const peerLost = liveness.status === "peer-lost";
  const isSessionDead = expired || peerLost;

  const statusLabel =
    expired
      ? "EXPIRADO"
      : peerLost
        ? "SEM AGENTE"
        : debugState === "running" && connectionState === "connected"
          ? liveness.status === "alive"
            ? "CONECTADO"
            : "AGUARDANDO AGENTE"
          : debugState === "running" && connectionState === "reconnecting"
            ? "RECONECTANDO"
            : debugState === "running" && connectionState === "connecting"
              ? "CONECTANDO"
              : debugState === "stopped"
                ? "PAUSADO"
                : "PRONTO";

  const statusColor: "success" | "warning" | "slate" | "danger" = expired || peerLost
    ? "danger"
    : debugState === "running" && connectionState === "connected"
      ? liveness.status === "alive"
        ? "success"
        : "warning"
      : debugState === "running" && (connectionState === "reconnecting" || connectionState === "connecting")
        ? "warning"
        : debugState === "stopped"
          ? "warning"
          : "slate";

  const clientLabel = target?.clientName || (targetLoading && !subjectIds.clientId ? "…" : shortId(clientId));
  const siteLabel = target?.siteName || (targetLoading && !subjectIds.siteId ? "…" : shortId(siteId));
  const agentLabel = target?.agentName || shortId(resolvedAgentId);

  // Título dinâmico da janela para identificar múltiplas popups abertas.
  useEffect(() => {
    if (!resolvedAgentId) return;
    const prefix = isSessionDead || debugState === "stopped" ? `[${statusLabel}] ` : "";
    document.title = `${prefix}Debug · ${agentLabel}`;
  }, [agentLabel, debugState, isSessionDead, resolvedAgentId, statusLabel]);

  if (!sessionId || !agentId) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <ErrorDisplay message="Parâmetros inválidos para a tela de remote debug." />
      </div>
    );
  }

  const totalLines = logs.length;
  const expiresLabel = sessionExpiresAt
    ? new Date(sessionExpiresAt).toLocaleTimeString("pt-BR", { hour12: false })
    : "--:--";

  return (
    <div className="relative flex h-screen supports-[height:100dvh]:h-dvh flex-col overflow-hidden bg-background text-foreground">
      {/* Toolbar em 2 linhas — linha 1: contexto + ação principal;
          linha 2: filtros, busca e ações secundárias. */}
      <header className="border-b border-border bg-surface/80">
        {/* ── Linha 1: identidade da sessão e ação principal ─────────────── */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2">
          <Badge color={statusColor}>{statusLabel}</Badge>

          {/* Identidade do alvo — MESMO formato da tela de acesso remoto:
              🖥 cliente → site → agente (agente em destaque). */}
          <span
            className="inline-flex min-w-0 items-center gap-1 rounded bg-surface-hover px-2 py-0.5 text-xs font-medium text-foreground/80"
            title={`${agentLabel} — ${siteLabel}`}
          >
            <Icon name="desktop_windows" className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
            <span
              className="max-w-[10rem] truncate text-muted"
              title={clientId ? `Cliente: ${target?.clientName ?? ""} (${clientId})` : "Cliente (não identificado)"}
            >
              {clientLabel}
            </span>
            <span className="text-muted-foreground" aria-hidden="true">→</span>
            <span
              className="max-w-[10rem] truncate text-muted"
              title={siteId ? `Site: ${target?.siteName ?? ""} (${siteId})` : "Site (não identificado)"}
            >
              {siteLabel}
            </span>
            <span className="text-muted-foreground" aria-hidden="true">→</span>
            <strong
              className="max-w-[12rem] truncate text-foreground"
              title={`Agente: ${agentLabel} (${resolvedAgentId})`}
            >
              {agentLabel}
            </strong>
          </span>

          <span className="text-[11px] text-muted tabular-nums">
            {isFiltered
              ? `${visibleLogs.length} / ${totalLines} linhas`
              : `${totalLines} ${totalLines === 1 ? "linha" : "linhas"}`}
            <span className="mx-1.5 text-border-strong" aria-hidden="true">·</span>
            <span
              title={
                `Expira em ${sessionExpiresAt || "?"}` +
                (maxExpiresAt ? ` (teto: ${maxExpiresAt})` : "")
              }
            >
              exp {expiresLabel}
            </span>
          </span>

          <div className="ml-auto flex items-center gap-1.5">
            <ThemeToggle />
            {isSessionDead ? (
              <Button
                size="sm"
                variant="primary"
                onClick={() => void handleReopenSession()}
                loading={isReopening}
                title="Cria uma nova sessão de debug remoto para este agente"
              >
                <Icon name="refresh" className="h-3.5 w-3.5" aria-hidden="true" />
                Nova sessão
              </Button>
            ) : debugState === "running" ? (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={handleStopDebug}
                  title="Pausa o recebimento local de logs (a sessão continua ativa no agente)"
                >
                  <Icon name="block" className="h-3.5 w-3.5" aria-hidden="true" />
                  Pausar
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-muted hover:text-danger"
                  onClick={handleEndSession}
                  title="Encerra a sessão de debug remoto no servidor e no agente"
                >
                  <Icon name="power_settings_new" className="h-3.5 w-3.5" aria-hidden="true" />
                  Encerrar
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                variant="primary"
                onClick={handleStartDebug}
                title="Retoma o recebimento de logs do agente"
              >
                <Icon name="play_arrow" className="h-3.5 w-3.5" aria-hidden="true" />
                iniciar debug
              </Button>
            )}
          </div>
        </div>

        {/* ── Linha 2: filtros + busca + ações secundárias ───────────────── */}
        {(debugState === "running" || debugState === "stopped") && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-border/60 px-3 py-1.5">
            {/* Filtro por nível (só exibição) */}
            <div className="flex items-center gap-1" role="group" aria-label="Filtrar por nível de log">
              {LEVELS.map((level) => (
                <button
                  key={level}
                  type="button"
                  aria-pressed={levelFilters[level]}
                  title={`${levelCounts[level]} linha(s) no nível ${LEVEL_LABELS[level]}`}
                  onClick={() =>
                    setLevelFilters((current) => ({
                      ...current,
                      [level]: !current[level],
                    }))
                  }
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider transition-colors ${
                    levelFilters[level]
                      ? "bg-primary/20 text-primary"
                      : "text-muted line-through opacity-60 hover:text-muted-foreground"
                  }`}
                >
                  {level}
                  {levelCounts[level] > 0 && (
                    <span className="ml-1 text-[9px] opacity-70">{levelCounts[level]}</span>
                  )}
                </button>
              ))}
              {/* Um único controle no lugar de "todos"/"nenhum" */}
              <button
                type="button"
                onClick={() => {
                  setLevelFilters({
                    trace: !allLevelsActive,
                    debug: !allLevelsActive,
                    info: !allLevelsActive,
                    warn: !allLevelsActive,
                    error: !allLevelsActive,
                  });
                }}
                aria-label={
                  allLevelsActive
                    ? "Ocultar todos os níveis"
                    : "Mostrar todos os níveis"
                }
                title={
                  allLevelsActive
                    ? "Ocultar todos os níveis"
                    : "Mostrar todos os níveis"
                }
                className="rounded p-1 text-muted transition-colors hover:bg-surface-light hover:text-foreground"
              >
                <Icon
                  name="filter_alt"
                  className={`h-3.5 w-3.5 ${allLevelsActive ? "" : "opacity-50"}`}
                  aria-hidden="true"
                />
              </button>
            </div>

            <span className="h-4 w-px bg-border" aria-hidden="true" />

            {/* Nível da sessão (aplicado em tempo real no agente) */}
            <label className="flex items-center gap-1 text-[11px] text-muted">
              <Icon name="tune" className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only">Nível de log da sessão</span>
              <select
                value={currentLevel}
                onChange={(e) => handleSetLevel(e.target.value as RemoteDebugLogLevel)}
                disabled={isRestarting || isSessionDead}
                title="Altera o nível de log em tempo real, sem reiniciar a sessão"
                className="h-6 rounded border border-border bg-surface-light px-1.5 font-mono text-[10px] uppercase text-foreground outline-none focus:border-primary disabled:opacity-50"
              >
                {LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {LEVEL_LABELS[level]}
                  </option>
                ))}
              </select>
            </label>

            <span className="h-4 w-px bg-border" aria-hidden="true" />

            {/* Busca por texto nas mensagens */}
            <div className="relative min-w-[14rem] flex-1">
              <Icon
                name="search"
                className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                value={messageFilter}
                onChange={(event) => setMessageFilter(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && messageFilter) {
                    event.stopPropagation();
                    setMessageFilter("");
                  }
                }}
                placeholder="Filtrar mensagens… (Ctrl+F ou /)"
                aria-label="Filtrar mensagens do log"
                className="h-7 w-full rounded border border-border bg-background pl-7 pr-7 font-mono text-xs text-foreground outline-none focus:border-primary"
              />
              {messageFilter && (
                <button
                  type="button"
                  onClick={() => setMessageFilter("")}
                  aria-label="Limpar filtro de mensagens"
                  title="Limpar filtro de mensagens"
                  className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-muted transition-colors hover:bg-surface-light hover:text-foreground"
                >
                  <Icon name="close" className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Ações secundárias — ícones com tooltip (menos ruído visual) */}
            <div className="flex items-center gap-0.5">
              <Button
                size="sm"
                variant="ghost"
                onClick={toggleAutoScroll}
                disabled={totalLines === 0}
                aria-pressed={autoScroll}
                className={autoScroll && totalLines > 0 ? "bg-primary/15 text-primary" : undefined}
                aria-label={autoScroll ? "Rolagem automática ativada" : "Rolagem automática desativada"}
                title={
                  autoScroll
                    ? "Rolagem automática ativada — clique para rolar manualmente"
                    : "Rolagem manual — clique para seguir o fim do console"
                }
              >
                <Icon
                  name="arrow_downward"
                  className="h-4 w-4"
                  aria-hidden="true"
                />
              </Button>

              <Button
                size="sm"
                variant="ghost"
                onClick={() => setWrapLines((prev) => !prev)}
                aria-pressed={wrapLines}
                className={wrapLines ? "bg-surface-hover text-foreground" : "text-muted"}
                aria-label={wrapLines ? "Quebra de linha ativada" : "Quebra de linha desativada"}
                title={wrapLines ? "Quebrar linhas longas (ativo)" : "Sem quebra de linha (rolagem horizontal)"}
              >
                <Icon name="article" className="h-4 w-4" aria-hidden="true" />
              </Button>

              <Button
                size="sm"
                variant="ghost"
                onClick={handleCopyLogs}
                disabled={visibleLogs.length === 0}
                aria-label={copyState === "ok" ? "Logs copiados" : "Copiar linhas visíveis"}
                title={
                  copyState === "ok"
                    ? "Copiado!"
                    : copyState === "error"
                      ? "Falha ao copiar"
                      : "Copia as linhas visíveis (respeita os filtros)"
                }
              >
                <Icon
                  name={copyState === "ok" ? "check" : "content_copy"}
                  className="h-4 w-4"
                  aria-hidden="true"
                />
              </Button>

              <Button
                size="sm"
                variant="ghost"
                onClick={handleDownloadLogs}
                disabled={visibleLogs.length === 0}
                aria-label="Baixar log (.log)"
                title="Baixa as linhas visíveis como arquivo .log"
              >
                <Icon name="download" className="h-4 w-4" aria-hidden="true" />
              </Button>

              <Button
                size="sm"
                variant="ghost"
                onClick={handleClearLogs}
                disabled={totalLines === 0}
                aria-label="Limpar console"
                title="Limpa as linhas recebidas (Ctrl+K)"
              >
                <Icon name="delete" className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>

            {/* Detalhes técnicos sob demanda (popover) — seq/subject fora do fluxo */}
            <div className="relative" ref={sessionInfoRef}>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setSessionInfoOpen((open) => !open)}
                aria-expanded={sessionInfoOpen}
                aria-haspopup="dialog"
                aria-label="Detalhes da sessão"
                title="Detalhes da sessão (seq, subject, liveness)"
              >
                <Icon name="info" className="h-4 w-4" aria-hidden="true" />
              </Button>
              {sessionInfoOpen && (
                <div
                  role="dialog"
                  aria-label="Detalhes da sessão"
                  className="absolute top-full right-0 z-30 mt-1 w-96 max-w-[90vw] rounded-xl border border-border bg-surface p-3 text-[11px] shadow-xl"
                >
                  <p className="mb-2 font-medium text-foreground">Detalhes da sessão</p>
                  <dl className="space-y-1 font-mono text-muted">
                    <div className="flex gap-2">
                      <dt className="shrink-0 text-muted-foreground">sessionId:</dt>
                      <dd className="min-w-0 break-all">{sessionId}</dd>
                    </div>
                    <div className="flex gap-2">
                      <dt className="shrink-0 text-muted-foreground">agentId:</dt>
                      <dd className="min-w-0 break-all">{resolvedAgentId}</dd>
                    </div>
                    <div className="flex gap-2">
                      <dt className="shrink-0 text-muted-foreground">seq:</dt>
                      <dd className="min-w-0 break-all tabular-nums">{lastSequence ?? "--"}</dd>
                    </div>
                    <div className="flex gap-2">
                      <dt className="shrink-0 text-muted-foreground">liveness:</dt>
                      <dd className="min-w-0 break-all">{liveness.status}</dd>
                    </div>
                    <div className="flex gap-2">
                      <dt className="shrink-0 text-muted-foreground">subject:</dt>
                      <dd className="min-w-0 break-all">{subject || "—"}</dd>
                    </div>
                    {controlSubject && (
                      <div className="flex gap-2">
                        <dt className="shrink-0 text-muted-foreground">control:</dt>
                        <dd className="min-w-0 break-all">{controlSubject}</dd>
                      </div>
                    )}
                    {maxExpiresAt && (
                      <div className="flex gap-2">
                        <dt className="shrink-0 text-muted-foreground">teto:</dt>
                        <dd className="min-w-0 break-all">
                          {new Date(maxExpiresAt).toLocaleTimeString("pt-BR", { hour12: false })}
                        </dd>
                      </div>
                    )}
                  </dl>
                  <button
                    type="button"
                    onClick={() => void handleCopySubject()}
                    className="mt-2 inline-flex items-center gap-1 text-[10px] text-primary underline-offset-2 hover:underline"
                  >
                    <Icon name={subjectCopied ? "check" : "content_copy"} className="h-3 w-3" aria-hidden="true" />
                    {subjectCopied ? "Copiado!" : "Copiar subject"}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Status da cópia para leitores de tela */}
        <span aria-live="polite" className="sr-only">
          {copyState === "ok" ? "Logs copiados." : copyState === "error" ? "Falha ao copiar logs." : ""}
        </span>
      </header>

      {/* Log area — a área de logs é o scroller da página (root com h-screen).
          O wrapper com min-h-0 garante que ela encolha quando a faixa de erro
          aparece no fim da coluna. */}
      <div className="relative flex-1 min-h-0">
        <div
          ref={consoleRef}
          onScroll={handleScroll}
          data-testid="log-scroll"
          className={`h-full overflow-y-auto px-3 py-2 font-mono text-xs leading-relaxed ${
            wrapLines ? "overflow-x-hidden" : "overflow-x-auto"
          }`}
        >
          {waitingLongEnough && !hasAgentLogs && (
            <p className="mx-auto mb-3 max-w-xl rounded border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
              Conectado, mas nenhum log do agente chegou em {Math.round(WAITING_HINT_MS / 1000)}s. Isso
              normalmente significa que o <strong>agente não aceitou a sessão</strong>:
              confira o <code className="font-mono">agent-service.log</code> do agente
              procurando por <code className="font-mono">[remote-debug]</code> e o
              resultado do comando <code className="font-mono">remotedebug</code>{" "}
              (exitCode=1 indica falha ao iniciar a sessão no agente).
            </p>
          )}

          {visibleLogs.length === 0 && (
            <div className="py-12 text-center text-sm text-muted">
              {totalLines > 0 && isFiltered ? (
                <div className="space-y-3">
                  <p>Nenhuma linha corresponde aos filtros ativos.</p>
                  <Button size="sm" variant="secondary" onClick={handleClearFilters}>
                    Limpar filtros
                  </Button>
                </div>
              ) : (
                <p>
                  {debugState === "idle"
                    ? "Console pronto. Clique em \"iniciar debug\" para começar a receber logs."
                    : debugState === "stopped"
                      ? isSessionDead
                        ? "Sessão encerrada. Clique em \"Nova sessão\" para reconectar."
                        : "Debug pausado. Clique em \"iniciar debug\" para retomar."
                      : connectionState === "connected"
                        ? "Aguardando entradas de log..."
                        : "Nenhuma linha para exibir."}
                </p>
              )}
            </div>
          )}

          {visibleLogs.map((item) => (
            <RemoteDebugLogRow
              key={item.rowKey}
              item={item}
              highlightQuery={normalizedQuery}
              wrapLines={wrapLines}
              onCopyLine={handleCopyLine}
            />
          ))}
        </div>

        {!autoScroll && pendingLines > 0 && (
          <button
            type="button"
            onClick={resumeAutoScroll}
            className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full border border-primary/40 bg-primary/95 px-3 py-1 text-[11px] font-medium text-white shadow-lg transition-colors hover:bg-primary"
          >
            {pendingLines} nova(s) linha(s) · ir para o fim
          </button>
        )}
      </div>

      {/* Erro em faixa (não em overlay): mantém a barra de identidade, os
          filtros e o botão de copiar/baixar utilizáveis durante o diagnóstico. */}
      {errorMessage && (
        <div className="flex items-center gap-2 border-t border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
          <span className="flex-1 whitespace-pre-wrap break-words">{errorMessage}</span>
          {isSessionDead && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => void handleReopenSession()}
              loading={isReopening}
            >
              Nova sessão
            </Button>
          )}
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="shrink-0 rounded px-1.5 py-0.5 text-[10px] underline-offset-2 hover:underline"
          >
            fechar
          </button>
        </div>
      )}
    </div>
  );
}
