import { useNavigate, useSearchParams } from 'react-router-dom';
import { Icon, Button, Card, type MaterialSymbolName } from '@/components/ui';
import { ThemeToggle } from '@/components/auth/ThemeToggle';
import { useTheme } from '@/theme/ThemeContext';

import { toast } from 'react-hot-toast';
import { useEffect, useRef, useState, useCallback } from 'react';
import {
  remoteSessionsApi,
  type BandwidthMode,
  type BandwidthPreset,
  type BandwidthPolicy,
  type ChangeBandwidthRequest,
  type ChangeQualityRequest,
  type RemoteSessionResponse,
  type StartRemoteSessionRequest,
  type TerminalRunAs,
} from '@/api/remote-sessions';
import { useRemoteSessionLiveness } from '@/hooks/useRemoteSessionLiveness';
import { agentsApi } from '@/api/agents';
import { sitesApi } from '@/api/sites';
import { clientsApi } from '@/api/clients';
import { configureApiClient } from '@/api/client';
import RemoteScreenViewer, {
  type MonitorInfo,
  type RemoteScreenViewerHandle,
} from '@/modules/remote-screen/RemoteScreenViewer';
// Menu de teclas especiais COMPARTILHADO com o viewer RDP.
import SpecialKeysMenu from '@/components/SpecialKeysMenu';
import type { RemoteRdpHandle } from '@/modules/remote-rdp/RemoteRdp';
import type { IronRdpStatus } from '@/modules/remote-rdp/ironRdpClient';
import {
  inputLockButtonLabel,
  inputLockButtonTitle,
  type InputLockChangedState,
} from '@/modules/remote-screen/inputLock';
import { fullscreenApi } from '@/utils/fullscreen';
import RemoteTerminal, { getLastFittedTermDims, type RemoteTerminalHandle } from '@/modules/remote-terminal/RemoteTerminal';
import RemoteFiles from '@/modules/remote-files/RemoteFiles';
import RemoteProxy from '@/modules/remote-proxy/RemoteProxy';
import {
  browsableDestinations,
  type BrowsableDestination,
} from '@/modules/remote-proxy/proxyDestinations';
import { getSiteEffectiveConfig } from '@/services/configurationApi';
import RemoteRdp from '@/modules/remote-rdp/RemoteRdp';
import { RemoteProcesses } from '@/modules/remote-processes/RemoteProcesses';
import RegistryPanel from '@/modules/remote-registry/RegistryPanel';
import { RemoteServices } from '@/modules/remote-processes/RemoteServices';
import { RecordingControls } from '@/modules/remote-recording/RecordingControls';
// O componente mora em TransportBadge.tsx (e a lógica em transportIndicator.ts)
// para não colidir com o nome do módulo de lógica num filesystem
// case-insensitive — o TS recusa dois arquivos que só diferem por caixa.
import { TransportBadge } from '@/modules/remote-shared/TransportBadge';
import {
  resolveWebRtcKinds,
  type TransportInfo,
} from '@/modules/remote-shared/transportIndicator';
import {
  onCrossTabMessage,
  postCrossTabMessage,
  startActivityPing,
  type CrossTabMessage,
} from '@/auth/crossTabSync';
import { loadAuthSession } from '@/auth/storage';
import { realtimeConfig, resolveNatsWsUrl } from '@/config/realtime';
import RemoteConsentNotice from '@/modules/remote-screen/RemoteConsentNotice';
import { agentSupportChatPopupUrl, openAgentSupportChatWindow } from './agentSupportChatLauncher';
import { RemoteSupportCallHud } from './RemoteSupportCallHud';
import {
  agentSupportsRemoteScreen,
  formatDisplayServerLabel,
  isLinuxAgent,
} from '@/utils/agentPlatform';

type Tab = 'screen' | 'terminal' | 'files' | 'proxy' | 'rdp' | 'processes' | 'services' | 'registry';
const TAB_ICONS: Record<Tab, MaterialSymbolName> = {
  screen: 'desktop_windows',
  terminal: 'terminal',
  files: 'folder',
  rdp: 'important_devices',
  processes: 'monitoring',
  services: 'settings',
  registry: 'key',
  proxy: 'link',
};
type QualityMode = 'auto' | 'hd' | 'manual';

// Modo HD: fidelidade máxima de imagem. O perfil "ultra" do backend é
// (30 FPS, JPEG/WebP 90) e os overrides explícitos abaixo garantem o mesmo
// resultado no codec WebP, sem a escada adaptativa rebaixar a qualidade.
const HD_IMAGE_QUALITY = 90;
const HD_MAX_FPS = 30;

/**
 * Presets de banda usados quando a política do servidor não carrega. Espelha
 * os defaults de RemoteAccessBandwidthOptions (API). "unlimited" = sem teto e
 * é o PRESET PADRÃO do modo Manual.
 */
const BANDWIDTH_PRESETS_FALLBACK: BandwidthPreset[] = [
  { id: 'low', label: 'Baixa (1 Mbps)', kbps: 1000 },
  { id: 'medium', label: 'Média (4 Mbps)', kbps: 4000 },
  { id: 'high', label: 'Alta (8 Mbps)', kbps: 8000 },
  { id: 'max', label: 'Máxima (20 Mbps)', kbps: 20000 },
  { id: 'unlimited', label: 'Sem limite', kbps: 0 },
];

/** Teto máximo opcional dentro do modo Auto (não desativa a adaptação 10–90%). */
const AUTO_BANDWIDTH_CAP_OPTIONS = [
  { kbps: 0, label: 'Sem limite' },
  { kbps: 4000, label: 'Até 4 Mbps' },
  { kbps: 2000, label: 'Até 2 Mbps' },
  { kbps: 1000, label: 'Até 1 Mbps' },
];

// Sessão ativa de uma aba específica. Cada aba inicia sua própria sessão
// sob demanda (botão "Conectar") — nada é iniciado automaticamente ao abrir.
interface TabSession {
  sessionId: string;
  natsSubject: string;
  natsUrl?: string;
  jwt?: string;
  /**
   * Semente nkey das credenciais escopadas. Usada DE VERDADE apenas pelo canal
   * de liveness (useRemoteSessionLiveness → createNatsService). O viewer do
   * terminal NÃO a consome (useTerminalStream autentica só com JWT) e por isso
   * não recebe mais esta prop.
   */
  nkeySeed?: string;
  expiresAtUtc: string;
  kind: string;
  qualityProfile: string;
  codec: string;
  // Cadência de liveness configurada no servidor (RemoteAccess:Liveness).
  liveness?: {
    pingIntervalSeconds: number;
    missedPingsBeforeClose: number;
    initialGraceSeconds: number;
  };
  webrtc?: RemoteSessionResponse['webrtc'];
}

// Detecta o erro específico do backend quando já existe uma sessão ativa no agent
// ("Agent already has N active session(s) (max M). Use force=true to override.").
// Usado para acionar o fluxo de sobreposição (force=true) apenas nesse caso.
export function isSessionConflictError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  // Aceita "has" e "have" ("Agent already has/have N active session(s)").
  //
  // ATENÇÃO ao kind no meio: o backend inclui o TIPO da sessão na mensagem
  // ("Agent already has 1 active Rdp session(s)"), então exigir "active session"
  // colado NUNCA casava — o aviso de conflito não aparecia e o operador só via
  // o toast de erro, sem a opção de forçar. Aceitamos uma palavra opcional
  // entre "active" e "session" (Rdp, Screen, Terminal...).
  return /already\s+(has|have)/i.test(msg)
    && /active\s+(?:\w+\s+)?session/i.test(msg);
}

const LIVENESS_LABELS: Record<string, string> = {
  idle: 'Conectando',
  alive: 'Vivo',
  'peer-lost': 'Sem resposta',
  expired: 'Encerrado',
};

// Reporter de liveness de UMA sessao (uma aba). Mantem uma conexao NATS
// isolada assinada no `.control`, responde aos pings do agente e renova o TTL
// no servidor. Em caso de perda, tenta recriar a sessao (2s/5s/10s) e, se
// falhar, avisa o pai para exibir o placeholder.
function SessionLivenessBadge({
  tab,
  label,
  enabled,
  agentId,
  session,
  attemptsRef,
  onStatusChange,
  onTransport,
  onFatal,
  onRecreate,
}: {
  tab: Tab;
  label: string;
  enabled: boolean;
  agentId: string;
  session: TabSession;
  attemptsRef: { current: Partial<Record<Tab, number>> };
  onStatusChange: (tab: Tab, status: string) => void;
  /** Estado do transporte da sessão (WebRTC vs NATS vs fallback). */
  onTransport: (tab: Tab, info: TransportInfo) => void;
  onFatal: (tab: Tab, reason: string) => void;
  onRecreate: (tab: Tab) => Promise<void>;
}) {
  // Marca se o agente voltou a responder durante o backoff: evita recriar a
  // sessao sem necessidade quando a queda foi passageira.
  const aliveRef = useRef(false);
  // Época de recuperação: incrementada no unmount e quando a sessão é
  // substituída. A tentativa pendente (sleep do backoff) captura a época e
  // aborta se ela mudou — sem isto um timer velho iniciava/sobrescrevia uma
  // sessão que o operador já fechou.
  const recoverEpochRef = useRef(0);
  useEffect(() => {
    recoverEpochRef.current += 1;
    return () => { recoverEpochRef.current += 1; };
  }, [session.sessionId]);
  const attemptRecover = useCallback(
    async (reason: string) => {
      const attempt = attemptsRef.current[tab] ?? 0;
      if (attempt >= 3) {
        onFatal(tab, reason);
        return;
      }
      attemptsRef.current[tab] = attempt + 1;
      const epoch = recoverEpochRef.current;
      const delay = [2000, 5000, 10000][attempt] ?? 10000;
      await new Promise((resolve) => setTimeout(resolve, delay));
      if (epoch !== recoverEpochRef.current || aliveRef.current) return;
      try {
        await onRecreate(tab);
        // onRecreate passa por awaits longos (consentimento, credenciais) antes
        // do start forçado: re-verificar a época evita que uma sessão fechada/
        // substituída DURANTE esse período seja ressuscitada por um recover
        // obsoleto (força=true derruba sessões no servidor).
        if (epoch !== recoverEpochRef.current) return;
      } catch {
        onFatal(tab, 'Falha ao recriar a sessão.');
      }
    },
    [tab, attemptsRef, session.sessionId, onFatal, onRecreate],
  );

  const liveness = useRemoteSessionLiveness({
    enabled,
    agentId,
    sessionId: session.sessionId,
    natsSubject: session.natsSubject,
    natsUrl: session.natsUrl,
    jwt: session.jwt,
    nkeySeed: session.nkeySeed,
    credsExpiresAtUtc: session.expiresAtUtc,
    pingIntervalSeconds: session.liveness?.pingIntervalSeconds,
    missedPingsBeforeClose: session.liveness?.missedPingsBeforeClose,
    initialGraceSeconds: session.liveness?.initialGraceSeconds,
    onStatus: (status) => {
      aliveRef.current = status === 'alive';
      onStatusChange(tab, status);
    },
    onPeerLost: () => { void attemptRecover('sem-resposta'); },
    onExpired: (reason) => { void attemptRecover(reason); },
    onTransport: (info) => onTransport(tab, info),
  });

  const status = liveness.status;
  const tone =
    status === 'alive'
      ? 'bg-success/20 text-success'
      : status === 'peer-lost' || status === 'expired'
        ? 'bg-danger/20 text-danger'
        : 'bg-warning/20 text-warning';

  return (
    <span
      data-testid={`liveness-badge-${tab}`}
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium whitespace-nowrap ${tone}`}
      title={liveness.errorMessage ?? (label ? `${label}: ${LIVENESS_LABELS[status] ?? status}` : (LIVENESS_LABELS[status] ?? status))}
    >
      <span className="inline-block w-1.5 h-1.5 rounded-full bg-current" aria-hidden />
      {label ? `${label}: ` : ''}{LIVENESS_LABELS[status] ?? status}
    </span>
  );
}

export default function RemoteSession() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const agentId = searchParams.get('agentId') ?? '';
  const [agentOperatingSystem, setAgentOperatingSystem] = useState<string | null>(null);
  const agentOsRef = useRef<string | null>(null);
  const [agentPlatform, setAgentPlatform] = useState<string | null>(null);
  const agentPlatformRef = useRef<string | null>(null);
  const [agentMetadataLoaded, setAgentMetadataLoaded] = useState(false);
  const [agentHasGraphicalSession, setAgentHasGraphicalSession] = useState<boolean | null>(null);
  const agentHasGraphicalSessionRef = useRef<boolean | null>(null);
  const [agentDisplayServer, setAgentDisplayServer] = useState<string | null>(null);
  const [agentLoggedUser, setAgentLoggedUser] = useState<string | null>(null);
  const ticketId = searchParams.get('ticketId') || undefined;
  // Kinds para os quais o WebRTC está autorizado na config EFETIVA do site
  // (herdada). Vazio = WebRTC desligado, e toda sessão sobe em NATS.
  const [webRtcKinds, setWebRtcKinds] = useState<string[]>([]);
  const webRtcKindsRef = useRef<string[]>([]);
  const siteConfigReadyRef = useRef<Promise<void> | null>(null);

  // Transporte FORÇADO pela URL (diagnóstico: ?transport=nats ignora a política).
  // Continua existindo porque é útil para isolar um problema de rede sem mexer
  // na configuração do site.
  const requestedTransport = searchParams.get('transport');

  /**
   * Transporte para uma sessão de UM kind específico.
   *
   * O kind é o da ABA que está sendo conectada — não um kind global. Cada aba
   * abre a sua própria sessão (a de tela pede 'screen', a de arquivos pede
   * 'files', ...), então a política do operador é avaliada por aba: ligar WebRTC
   * só para "Tela remota" faz a aba de tela usar P2P e as demais seguirem em NATS,
   * que é exatamente o que a tela de configuração promete.
   *
   * BUG CORRIGIDO (2026-11-21): antes o kind vinha de `?kind=` da URL — que o
   * launcher NUNCA escreve (ele só passa `agentId`). O valor caía no default
   * 'all', e como o default da política é ["screen","rdp"], o console mandava
   * `transport: "nats"` e o WebRTC nunca era solicitado. O indicador mostrava
   * NATS corretamente, mas por um motivo diferente do que o operador esperava.
   */
  const transportForKind = useCallback(
    (kind: string): 'nats' | 'http' | 'webrtc' => {
      if (requestedTransport === 'nats' || requestedTransport === 'http') return requestedTransport;
      if (requestedTransport === 'webrtc') return 'webrtc';
      // Sem override na URL: pede WebRTC quando a política herdável autoriza
      // ESTE kind. O agente revalida e decide de fato.
      const activeKinds = webRtcKindsRef.current.length > 0 ? webRtcKindsRef.current : webRtcKinds;
      return activeKinds.includes(kind) ? 'webrtc' : 'nats';
    },
    [requestedTransport, webRtcKinds],
  );
  const quality = searchParams.get('quality') ?? 'unlimited';
  const codec = searchParams.get('codec') ?? 'webp';
  // O token NÃO vem mais da query string (vazava em histórico/Referer/logs).
  // Esta janela começa sem token e o pede à aba principal pelo canal cross-tab
  // (TOKEN_REQUEST, disparado no efeito de sincronização abaixo). A ref é
  // preenchida quando a resposta chega; o apiClient a lê via getAccessToken.
  //
  // Compatibilidade: ainda aceitamos o parâmetro para uma janela que já estava
  // aberta antes da atualização do bundle — mas ele deixa de ser o caminho
  // normal, e a próxima abertura não o carrega.
  const legacyAccessToken = searchParams.get('accessToken') ?? '';
  // FALLBACK DE STORAGE (correção do 401 de 2026-11-07):
  //
  // Antes esta ref nascia SOMENTE do parâmetro da URL — que o launcher deixou de
  // preencher. Como o override de configureApiClient abaixo substitui o provider
  // global do AuthContext, a janela DESCARTAVA a sessão que já estava hidratada
  // no storage e ficava sem token nenhum até o handshake cross-tab responder.
  //
  // Isso a tornava a única janela dedicada vulnerável: sem sessão hidratada, a
  // PRIMEIRA chamada de API saía sem header Authorization e tomava 401
  // {"message":"Autenticação necessária."} — e o retry usava o mesmo caminho
  // cross-tab que havia falhado.
  //
  // Ler o storage aqui restaura a paridade com as demais janelas no regime
  // "manter conectado" (localStorage compartilhado). O token continua fora da
  // URL no fluxo normal; reaproveitamos apenas a sessão DESTA mesma origem.
  // O handshake cross-tab segue como fonte primária quando não há nada no storage.
  const hydratedAccessToken = legacyAccessToken || (loadAuthSession().accessToken ?? '');
  const accessTokenRef = useRef(hydratedAccessToken);

  useEffect(() => {
    if (legacyAccessToken) {
      accessTokenRef.current = legacyAccessToken;
    }
  }, [legacyAccessToken]);

  // Configura o apiClient com o token JWT da query string, atualizável via BroadcastChannel.
  useEffect(() => {
    configureApiClient({
      getAccessToken: () => accessTokenRef.current,
      refreshAccessToken: async () => {
        // Espera de verdade pelo broadcast da aba principal: a espera fixa de
        // 100 ms devolvia o MESMO token revogado, o retry falhava em 401 e a
        // popup caia em 'Sessao invalida ou revogada' mesmo com aba principal
        // viva (o refresh la leva mais de 100 ms ou responde so via broadcast).
        const before = accessTokenRef.current;
        return await new Promise<string | null>((resolve) => {
          let settled = false;
          const stop = onCrossTabMessage((message: CrossTabMessage) => {
            if (message.type === 'TOKEN_REFRESHED' && message.accessToken && !settled) {
              settled = true;
              stop();
              clearTimeout(timer);
              resolve(message.accessToken);
            }
          });
          const timer = setTimeout(() => {
            if (!settled) {
              settled = true;
              stop();
              // So reusa o token atual se ele mudou desde o pedido; se e o
              // mesmo token que acabou de receber 401, devolve null para o
              // apiClient tratar como falha de auth (sem retry inutil).
              if (accessTokenRef.current && accessTokenRef.current !== before) {
                resolve(accessTokenRef.current);
                return;
              }
              // Antes de desistir do retry, tenta o storage: a sessão pode ter
              // sido hidratada/renovada por esta janela enquanto esperávamos o
              // broadcast. Sem isto, um 401 por token vazio vira falha terminal
              // mesmo havendo credencial válida disponível localmente.
              const fromStorage = loadAuthSession().accessToken ?? '';
              if (fromStorage && fromStorage !== before) {
                accessTokenRef.current = fromStorage;
                resolve(fromStorage);
                return;
              }
              resolve(null);
            }
          }, 3_000);
          postCrossTabMessage({ type: 'TOKEN_REQUEST' });
        });
      },
      onAuthFailure: () => {
        setErrorMsg('Sessão expirada. Feche esta janela e abra o acesso remoto novamente.');
      },
    });
  }, []);

  // ── Aquisição inicial do token (sem token na URL) ──
  //
  // A janela abre SEM token (ver remoteSessionLauncher: o token ia para o
  // histórico/Referer). Ela pede o token à aba principal por TOKEN_REQUEST, mas o
  // pedido é assíncrono: sem esperar a resposta, a PRIMEIRA chamada da API saía
  // com token vazio, tomava 401 e só então o refresh trazia o token — um flicker
  // de erro no melhor caso, e dependência do caminho de retry no pior.
  //
  // tokenReadyRef resolve quando o token chega; a inicialização espera por ela.
  const tokenReadyRef = useRef<{ promise: Promise<string | null>; resolve: (t: string | null) => void } | null>(null);
  if (tokenReadyRef.current === null) {
    let resolveFn: (t: string | null) => void = () => {};
    const promise = new Promise<string | null>((resolve) => {
      resolveFn = resolve;
    });
    tokenReadyRef.current = { promise, resolve: resolveFn };
  }

  // ── Cross-tab sync ──
  useEffect(() => {
    const cleanup = onCrossTabMessage((message: CrossTabMessage) => {
      if (message.type === 'TOKEN_REFRESHED' && message.accessToken) {
        accessTokenRef.current = message.accessToken;
        tokenReadyRef.current?.resolve(message.accessToken);
        return;
      }

      // LOGOUT: antes só TOKEN_REFRESHED era tratado aqui. Uma popup aberta antes
      // do logout seguia usando o token já revogado (até tomar 401), mantendo uma
      // janela com credencial morta e confundindo o operador. Encerra na hora.
      if (message.type === 'LOGOUT') {
        accessTokenRef.current = '';
        setErrorMsg('Sessão encerrada em outra aba. Feche esta janela.');
      }
    });
    const stopPing = startActivityPing(10_000);

    // Compatibilidade: se a janela trouxe token legado na URL, já está pronto.
    if (accessTokenRef.current) {
      tokenReadyRef.current?.resolve(accessTokenRef.current);
    } else {
      // Rede de segurança adicional: o AuthContext desta janela pode hidratar a
      // sessão do storage logo após a montagem (assíncrono). Sem isto, uma janela
      // que ganhasse o token pela hidratação continuaria esperando o cross-tab até
      // o timeout e faria a primeira chamada sem header.
      const hydrated = loadAuthSession().accessToken ?? '';
      if (hydrated) {
        accessTokenRef.current = hydrated;
        tokenReadyRef.current?.resolve(hydrated);
      } else {
        postCrossTabMessage({ type: 'TOKEN_REQUEST' });
      }
    }

    // Não bloqueia para sempre: sem resposta em 5s deixa seguir (o fluxo normal
    // de refresh e a mensagem de sessão expirada cobrem o caso sem aba principal).
    // Última tentativa de hidratação antes de desistir: preferimos um token do
    // storage a seguir sem identidade e colher 401 opaco.
    const readyTimer = setTimeout(() => {
      const late = accessTokenRef.current || (loadAuthSession().accessToken ?? '');
      if (late) accessTokenRef.current = late;
      tokenReadyRef.current?.resolve(late || null);
    }, 5_000);

    return () => {
      cleanup();
      stopPing();
      clearTimeout(readyTimer);
    };
  }, []);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>(() => {
    const raw = searchParams.get('tab');
    const validTabs: Tab[] = ['screen', 'terminal', 'files', 'rdp', 'processes', 'services', 'registry', 'proxy'];
    return raw && validTabs.includes(raw as Tab) ? (raw as Tab) : 'screen';
  });
  const { mode: themeMode, toggleMode: toggleThemeMode } = useTheme();
  const [mobileTabsOpen, setMobileTabsOpen] = useState(false);
  const [mobileKeysOpen, setMobileKeysOpen] = useState(false);
  const [mobileOptionsOpen, setMobileOptionsOpen] = useState(false);
  const [mobileSessionMenuOpen, setMobileSessionMenuOpen] = useState(false);
  const autoConnect = searchParams.get('autoConnect') === '1';
  const autoConnectFiredRef = useRef(false);

  // Sessões por aba — cada aba inicia a própria sessão sob demanda.
  const [sessions, setSessions] = useState<Partial<Record<Tab, TabSession>>>({});
  // Aba que está conectando (feedback no botão).
  const [connectingTab, setConnectingTab] = useState<Tab | null>(null);
  // Chave de reconexão por aba — incrementa para forçar o viewer a reconectar.
  const [reconnectKeys, setReconnectKeys] = useState<Partial<Record<Tab, number>>>({});
  // Identidade do agente (Cliente → Site → Hostname) exibida no header para
  // evitar operar em máquinas indevidas.
  const [agentIdentity, setAgentIdentity] = useState<{ client: string; site: string; hostname: string } | null>(null);
  /**
   * Destinos aprovados para o escopo deste agente, derivados da allowlist
   * resolvida (servidor → cliente → site). Alimentam os atalhos da barra de
   * navegação do proxy, que antes eram chumbados no código.
   */
  const [proxyDestinations, setProxyDestinations] = useState<BrowsableDestination[]>([]);
  // Liveness por aba: falha terminal (placeholder). livenessAttemptsRef limita
  // a auto-recuperacao a 3 tentativas por sessao.
  const [livenessFailure, setLivenessFailure] = useState<Partial<Record<Tab, string>>>({});

  // Estado do TRANSPORTE por aba (WebRTC vs NATS vs fallback), publicado pelo
  // agent no .control. Vive no PAI porque o selo fica no cabeçalho, que é
  // compartilhado por todas as abas — e a pergunta "por onde esta sessão está
  // passando?" vale igualmente para tela, arquivos, terminal e RDP.
  const [transportByTab, setTransportByTab] = useState<Partial<Record<Tab, TransportInfo>>>({});

  const handleTransport = useCallback((tab: Tab, info: TransportInfo) => {
    setTransportByTab((prev) => {
      const current = prev[tab];
      // Evita re-render quando nada mudou: o agent republica o estado a cada
      // queda/recuperação e um objeto novo idêntico forçaria render do
      // cabeçalho inteiro à toa.
      if (
        current &&
        current.state === info.state &&
        current.reason === info.reason &&
        current.hasStun === info.hasStun &&
        current.hasTurn === info.hasTurn &&
        current.relayOnly === info.relayOnly
      ) {
        return prev;
      }
      return { ...prev, [tab]: info };
    });
  }, []);
  // Último status reportado por aba (para o chip compacto refletir o pior caso).
  const [livenessStatuses, setLivenessStatuses] = useState<Partial<Record<Tab, string>>>({});
  const livenessAttemptsRef = useRef<Partial<Record<Tab, number>>>({});

  // Carrega a cadeia de identidade do agente (client → site → hostname).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!agentId) return;
      try {
        // Espera o token chegar da aba principal antes da PRIMEIRA chamada:
        // a janela abre sem token na URL e o pedido cross-tab é assíncrono.
        await tokenReadyRef.current?.promise;
        if (cancelled) return;

        const agent = await agentsApi.get(agentId);
        if (cancelled) return;
        // O backend serializa Guid.Empty como string de zeros — normaliza
        // para '' para tratá-lo como "ausente" (fallback abaixo).
        const rawClientId = agent.clientId ?? '';
        let clientId = !/^0{8}-0{4}-0{4}-0{4}-0{12}$/i.test(rawClientId) ? rawClientId : '';
        let clientName = '';
        let siteName = '';
        try {
          // Similar ao AgentDetail: usa clientId do dto (agora populado pelo
          // backend) quando disponível; senão, descobre via siteId.
          if (!clientId) {
            // Fallback: resolve o site que pertence ao client buscando em todos.
            const clients = await clientsApi.list(false);
            for (const c of clients) {
              const sites = await sitesApi.list(c.id, true);
              const match = sites.find((s) => s.id === agent.siteId);
              if (match) {
                clientId = c.id;
                clientName = c.name;
                siteName = match.name;
                break;
              }
            }
          } else {
            const [site, client] = await Promise.all([
              sitesApi.get(clientId, agent.siteId),
              clientsApi.get(clientId),
            ]);
            siteName = site.name;
            clientName = client.name;
          }
        } catch {
          // Falha parcial ao resolver site/cliente — mostra apenas hostname.
        }
        if (cancelled) return;
        setAgentIdentity({
          client: clientName,
          site: siteName,
          hostname: agent.hostname || agent.displayName || agentId,
        });
      } catch {
        // Sem permissão ou falha de rede — header fica sem identidade.
      }
    })();
    return () => { cancelled = true; };
  }, [agentId]);

  // Destinos aprovados do proxy: derivados da allowlist JÁ RESOLVIDA para o site
  // do agente. Usa a configuração efetiva (não o JSON cru de um escopo) porque é
  // ela que reflete a herança servidor → cliente → site que o agent vai aplicar
  // de fato — mostrar outra coisa aqui sugeriria destinos que seriam bloqueados.
  //
  // Best-effort: sem permissão de configuração ou em falha de rede, a lista fica
  // vazia e o operador digita a URL normalmente.
  useEffect(() => {
    let cancelled = false;
    setAgentMetadataLoaded(false);
    const loadPromise = (async () => {
      if (!agentId) return;
      try {
        await tokenReadyRef.current?.promise;
        if (cancelled) return;

        const agent = await agentsApi.get(agentId);
        if (cancelled) return;
        agentOsRef.current = agent.operatingSystem ?? null;
        setAgentOperatingSystem(agent.operatingSystem ?? null);
        agentPlatformRef.current = agent.platform ?? null;
        setAgentPlatform(agent.platform ?? null);
        agentHasGraphicalSessionRef.current = agent.hasGraphicalSession ?? null;
        setAgentHasGraphicalSession(agent.hasGraphicalSession ?? null);
        setAgentDisplayServer(agent.displayServer ?? null);
        setAgentLoggedUser(agent.loggedUser ?? null);
        setAgentMetadataLoaded(true);
        if (!agent.siteId) return;

        const effective = await getSiteEffectiveConfig(agent.siteId);
        if (cancelled) return;

        setProxyDestinations(
          browsableDestinations(effective.remoteProxy as never),
        );

        // WebRTC: lido da config EFETIVA do site (herdada de servidor → cliente
        // → site). O console pede "webrtc" apenas quando a política está ligada;
        // o agente revalida e, se algo não fechar, a sessão sobe em NATS com o
        // motivo exposto no indicador de transporte.
        //
        // Best-effort: sem permissão de configuração o pedido fica em NATS, que
        // é o caminho que sempre funciona.
        const kinds = resolveWebRtcKinds(effective);
        webRtcKindsRef.current = kinds;
        setWebRtcKinds(kinds);
      } catch {
        if (!cancelled) {
          setProxyDestinations([]);
          webRtcKindsRef.current = [];
          setWebRtcKinds([]);
        }
      }
    })();
    siteConfigReadyRef.current = loadPromise;
    return () => { cancelled = true; };
  }, [agentId]);

  // ── Controles de qualidade em tempo real (apenas aba Tela) ──
  const [liveQuality, setLiveQuality] = useState(quality);
  // Perfil a restaurar quando sair do HD (o HD troca o perfil para "ultra").
  const profileBeforeHdRef = useRef(quality);
  const [liveCodec, setLiveCodec] = useState(codec);
  // null = modo AUTO (a escada do agent define 10-90 de 10 em 10 pela máquina).
  // Só assume valor quando o usuário entra em MANUAL e escolhe uma opção.
  const [liveImageQuality, setLiveImageQuality] = useState<number | null>(null);
  const [liveMaxFps, setLiveMaxFps] = useState(0);
  // Modo de qualidade (na barra superior só com a aba Tela CONECTADA):
  //  - auto   = adaptativo (o agent ajusta a compressão à máquina/rede)
  //  - hd     = prioriza fidelidade da imagem (WebP 90%, 30 FPS, sem adaptação)
  //  - manual = o operador escolhe codec / compressão / FPS
  const [qualityMode, setQualityMode] = useState<QualityMode>('auto');
  const [qualityChanging, setQualityChanging] = useState(false);

  // ── Teto de banda (kbps) ──
  //   - Tela Auto   → banda automática (com teto máximo opcional p/ 4G/VPN);
  //   - Tela HD     → sem teto (a imagem em HD não pode ser estrangulada);
  //   - Tela Manual → preset escolhido nos Ajustes finos (padrão ManualDefaultKbps = 8000).
  const [bandwidthPresetId, setBandwidthPresetId] = useState<string>('high');
  const bandwidthPresetUserChosenRef = useRef(false);
  const [autoBandwidthCapKbps, setAutoBandwidthCapKbps] = useState<number>(0);
  const [bandwidthChanging, setBandwidthChanging] = useState(false);
  // Política configurada no servidor (presets e limites). Ausente = defaults.
  const [bandwidthPolicy, setBandwidthPolicy] = useState<BandwidthPolicy | null>(null);
  const bandwidthStateRef = useRef({
    presetId: bandwidthPresetId,
    autoCapKbps: autoBandwidthCapKbps,
    policy: bandwidthPolicy,
  });
  bandwidthStateRef.current = {
    presetId: bandwidthPresetId,
    autoCapKbps: autoBandwidthCapKbps,
    policy: bandwidthPolicy,
  };
  // Snapshot sempre atualizado do modo/parâmetros de qualidade. Usado por
  // operações assíncronas longas (start da sessão, consentimento, troca de
  // monitor) para NÃO aplicar valores capturados no clique original.
  const qualityStateRef = useRef({
    mode: qualityMode,
    quality: liveQuality,
    codec: liveCodec,
    imageQuality: liveImageQuality,
    maxFps: liveMaxFps,
  });
  qualityStateRef.current = {
    mode: qualityMode,
    quality: liveQuality,
    codec: liveCodec,
    imageQuality: liveImageQuality,
    maxFps: liveMaxFps,
  };
  const [monitorIndex, setMonitorIndex] = useState(0);
  const [monitorChanging, setMonitorChanging] = useState(false);
  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
  // Escala e fullscreen da tela (controlados na barra de rodapé unificada).
  const [screenScale, setScreenScale] = useState<'fit' | '100%'>('fit');
  const [screenFullscreen, setScreenFullscreen] = useState(false);
  // Modo do cursor na tela (padrão: somente o cursor local do navegador).
  const [cursorMode, setCursorMode] = useState<'remote' | 'local' | 'both'>('local');
  const screenContainerRef = useRef<HTMLDivElement | null>(null);
  // Container raiz: alvo do fullscreen "imersivo" (esconde as barras).
  const rootRef = useRef<HTMLDivElement | null>(null);
  // ── Controles de entrada da tela (moram no RODAPÉ, junto das outras opções) ──
  // O envio depende do WebSocket do viewer: o pai usa o handle imperativo e
  // recebe o estado do bloqueio pelo callback do viewer (fonte: agent).
  const screenViewerRef = useRef<RemoteScreenViewerHandle | null>(null);
  const terminalHandleRef = useRef<RemoteTerminalHandle | null>(null);
  // Controles da aba RDP (teclas especiais / tela cheia) vivem no rodapé
  // unificado, como na aba Tela — o viewer só expõe o handle.
  const rdpViewerRef = useRef<RemoteRdpHandle | null>(null);
  const [rdpFullscreen, setRdpFullscreen] = useState(false);
  const [rdpDesktopRes, setRdpDesktopRes] = useState<{ width: number; height: number } | null>(null);
  const [rdpClipboardNote, setRdpClipboardNote] = useState<string | null>(null);
  const [rdpIronStatus, setRdpIronStatus] = useState<IronRdpStatus>('idle');
  /** Controles do rodapé só habilitam com a sessão RDP de fato conectada. */
  const rdpConnected = rdpIronStatus === 'connected';
  const [inputLockState, setInputLockState] = useState<InputLockChangedState | null>(null);
  const [annotating, setAnnotating] = useState(false);

  useEffect(() => {
    setAnnotating(false);
  }, [activeTab]);
  const [lockConfirmOpen, setLockConfirmOpen] = useState(false);
  const lockMenuRef = useRef<HTMLDivElement | null>(null);
  // Popovers compactos da barra superior (sessões e ajustes finos).
  const [livenessPopoverOpen, setLivenessPopoverOpen] = useState(false);
  const livenessPopoverRef = useRef<HTMLDivElement | null>(null);
  const [qualitySettingsOpen, setQualitySettingsOpen] = useState(false);
  const qualitySettingsRef = useRef<HTMLDivElement | null>(null);

  // Menus/popovers: fecham ao clicar fora e ao trocar de aba.
  useEffect(() => {
    if (!lockConfirmOpen && !livenessPopoverOpen && !qualitySettingsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      // O menu de teclas especiais cuida do próprio fechamento (componente
      // SpecialKeysMenu), por isso não aparece aqui.
      if (lockConfirmOpen && !lockMenuRef.current?.contains(target)) {
        setLockConfirmOpen(false);
      }
      if (livenessPopoverOpen && !livenessPopoverRef.current?.contains(target)) {
        setLivenessPopoverOpen(false);
      }
      if (qualitySettingsOpen && !qualitySettingsRef.current?.contains(target)) {
        setQualitySettingsOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [lockConfirmOpen, livenessPopoverOpen, qualitySettingsOpen]);

  useEffect(() => {
    // O menu de teclas fecha pela prop key={activeTab} do SpecialKeysMenu.
    setLockConfirmOpen(false);
    setLivenessPopoverOpen(false);
    setQualitySettingsOpen(false);
    setMobileSessionMenuOpen(false);
  }, [activeTab]);

  // Sem sessões ativas o chip/popover desaparece; fecha o estado para não
  // reabrir sozinho quando uma nova sessão for criada.
  const hasActiveSessions = Object.values(sessions).some(Boolean);
  useEffect(() => {
    if (!hasActiveSessions) setLivenessPopoverOpen(false);
  }, [hasActiveSessions]);
  // Shell ativo do terminal (powershell | cmd | bash | sh). Trocar reinicia a sessão de terminal.
  const [shell, setShell] = useState('powershell');
  const shellRef = useRef(shell);
  useEffect(() => { shellRef.current = shell; }, [shell]);
  // Run-as do terminal: "user" (padrão) | "admin" | "system" | "custom".
  const [terminalRunAs, setTerminalRunAs] = useState<TerminalRunAs>('user');
  const terminalRunAsRef = useRef<TerminalRunAs>('user');
  useEffect(() => { terminalRunAsRef.current = terminalRunAs; }, [terminalRunAs]);
  const [shellSwitching, setShellSwitching] = useState(false);
  // Modal de credenciais para runAs="custom" (estilo RDP — senha nunca persistida).
  const [customUserModalOpen, setCustomUserModalOpen] = useState(false);
  const [customUsername, setCustomUsername] = useState('');
  const [customPassword, setCustomPassword] = useState('');
  const [customElevate, setCustomElevate] = useState(true);
  const [pendingCustomShell, setPendingCustomShell] = useState<string | null>(null);
  // Aviso não-fatal retornado pelo agente (ex.: usuário não é admin -> mantido como user).
  const [runAsWarningMsg, setRunAsWarningMsg] = useState<string | null>(null);
  // Shells disponíveis reportados pelo agent via term.ready (populará o seletor).
  const [availableShells, setAvailableShells] = useState<string[]>([]);
  // Status de conexão do terminal (reportado pelo RemoteTerminal).
  const [terminalStatus, setTerminalStatus] = useState<{
    natsConnected: boolean;
    ready: boolean;
    backend?: string;
    shellKind?: string;
    startupMs?: number;
    runAs?: string;
    elevated?: boolean;
    identity?: string;
    runAsWarning?: string;
  }>({ natsConnected: false, ready: false });

  useEffect(() => {
    if (!terminalStatus.ready) return;
    const eff = terminalStatus.runAs;
    if (eff === 'user' || eff === 'admin' || eff === 'system' || eff === 'custom') {
      if (eff !== terminalRunAsRef.current) {
        setTerminalRunAs(eff);
      }
    }
    if (terminalStatus.runAsWarning) {
      setRunAsWarningMsg(terminalStatus.runAsWarning);
    }
  }, [terminalStatus.ready, terminalStatus.runAs, terminalStatus.runAsWarning]);
  // Sinaliza que o backend rejeitou a criação de sessão por já existir uma
  // ativa no agent (conflito). Mantém visível a ação "Forçar conexão" mesmo
  // sem uma sessão no estado local — caso comum quando outra janela/fluxo
  // deixou uma sessão presa/órfã no agent.
  const [sessionConflict, setSessionConflict] = useState(false);
  // Aba com conflito de sessão pendente de decisão do usuário (forçar ou não).
  // Quando definida, exibe o aviso com botões "Forçar reconexão" / "Cancelar".
  const [forcePromptTab, setForcePromptTab] = useState<Tab | null>(null);
  const [forcePromptConnecting, setForcePromptConnecting] = useState(false);

  // Consentimento do usuário local (somente desktop): o viewer só conecta
  // depois do "granted". O overlay mostra quem pediu, a ação padrão da política
  // e um contador VISUAL até o deadline (sem número de segundos na tela).
  const [consentWait, setConsentWait] = useState<{
    sessionId: string;
    operator?: string | null;
    policySource?: string | null;
    timeoutAction?: string | null;
    deadlineAt: number;
    /** Fim da janela em que o console ainda aguarda a confirmação do agent. */
    graceUntilAt?: number | null;
  } | null>(null);
  const consentCancelledRef = useRef(false);

  const screenSession = sessions.screen;

  // Processos e Serviços compartilham o MESMO subject/sessão (kind 'processes'
  // no backend — não existe RemoteSessionKind.Services). Uma sessão ativa de
  // processos pode ser reutilizada pela aba serviços (e vice-versa), evitando
  // stop+start desnecessário a cada troca de aba.
  const processSession = sessions.processes ?? sessions.services;
  // 'registry' tem sessão PRÓPRIA (kind RemoteSessionKind.Registry): não
  // compartilha canal com processos/serviços, porque o contrato NATS é outro
  // (.registry.* vs .proc.*).
  const registrySession = sessions.registry;

  // Fecha o popover de ajustes quando muda para HD (sem ajustes de banda/FPS).
  useEffect(() => {
    if (qualityMode === 'hd') setQualitySettingsOpen(false);
  }, [qualityMode]);

  const CODECS: { value: NonNullable<ChangeQualityRequest['codec']>; label: string }[] = [
    { value: 'webp', label: 'WebP (fallback)' },
    { value: 'jpeg', label: 'JPEG (fallback)' },
  ];

  // Range aceito pelo agent para override manual (quality.go: imageQualityMin/Max 10-90).
  const IMAGE_QUALITY_PRESETS = [
    { value: 90, label: '90%' },
    { value: 80, label: '80%' },
    { value: 70, label: '70%' },
    { value: 60, label: '60%' },
    { value: 50, label: '50%' },
    { value: 40, label: '40%' },
    { value: 30, label: '30%' },
    { value: 20, label: '20%' },
    { value: 10, label: '10%' },
  ];

  const FPS_PRESETS = [
    { value: 0, label: 'Sem limite' },
    { value: 30, label: '30' },
    { value: 20, label: '20 (Fast)' },
    { value: 12, label: '12 (Médio)' },
    { value: 5, label: '5 (Baixo)' },
    { value: 2, label: '2 (Mínimo)' },
  ];

  // ── Aviso de conflito de sessão ──
  // Quando já existe uma sessão ativa no agent, não encerramos a anterior
  // silenciosamente: exibimos um aviso com a opção de forçar a reconexão
  // (força=true encerra a anterior e cria a nova).
  const openForcePrompt = useCallback((tab: Tab) => {
    setForcePromptTab(tab);
  }, []);

  const closeForcePrompt = useCallback(() => {
    setForcePromptTab(null);
    setForcePromptConnecting(false);
  }, []);

  // Aguarda a decisão do usuário do computador antes de buscar credenciais/
  // montar o viewer. Lança erro quando negado, cancelado ou expirado.
  const waitForConsent = useCallback(async (
    session: {
      sessionId: string;
      consentDeadlineAtUtc?: string | null;
      consentPolicySource?: string | null;
      consentOperator?: string | null;
      consentTimeoutAction?: string | null;
      consentDecisionGraceSeconds?: number | null;
    },
  ) => {
    const deadline = session.consentDeadlineAtUtc
      ? new Date(session.consentDeadlineAtUtc).getTime()
      : Date.now() + 60_000;
    // A API aceita a decisão do agent por alguns segundos depois do deadline
    // (relógio do endpoint, timer do prompt e latência do POST /consent). O
    // console precisa usar a MESMA janela: encerrar antes gerava o falso
    // "tempo expirou" enquanto o agent ainda iniciava a sessão. Fallback 15s
    // cobre uma API antiga que ainda não publica o campo.
    const graceMs = Math.max(
      0,
      (session.consentDecisionGraceSeconds ?? 15) * 1000,
    );
    const graceUntilAt = deadline + graceMs;
    consentCancelledRef.current = false;
    setConsentWait({
      sessionId: session.sessionId,
      operator: session.consentOperator ?? null,
      policySource: session.consentPolicySource ?? null,
      timeoutAction: session.consentTimeoutAction ?? null,
      deadlineAt: deadline,
      graceUntilAt,
    });

    try {
      // Falhas TRANSITÓRIAS de rede na consulta do status não abortam a espera:
      // o consentimento tem janela de dezenas de segundos e uma resposta 5xx/
      // timeout momentânea não é uma decisão. Só status DEFINITIVO (granted/
      // denied/closed/expired — tratados abaixo) ou falhas consecutivas demais
      // encerram o loop.
      let pollFailures = 0;
      for (;;) {
        if (consentCancelledRef.current) {
          throw new Error('Solicitação de autorização cancelada.');
        }

        let status;
        try {
          status = await remoteSessionsApi.getConsentStatus(agentId, session.sessionId);
          pollFailures = 0;
        } catch (err) {
          if (consentCancelledRef.current) throw new Error('Solicitação de autorização cancelada.');
          pollFailures += 1;
          if (pollFailures >= 5) throw err;
          // Backoff: 1s, 2s, 4s, 8s entre tentativas de poll.
          await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * 2 ** (pollFailures - 1), 8000)));
          continue;
        }

        const consent = String(status.consentStatus ?? '').toLowerCase();
        if (consent === 'granted' || consent === 'not_required' || status.status === 'active') {
          return;
        }
        if (
          consent.includes('denied') ||
          status.status === 'denied' ||
          status.status === 'closed' ||
          status.status === 'expired'
        ) {
          const reason = status.reason || status.outcome || consent;
          throw new Error(
            reason.includes('timeout')
              ? 'O tempo para autorização expirou e a conexão foi negada.'
              : 'O usuário não autorizou o acesso remoto.',
          );
        }

        // Depois do deadline continuamos consultando o status autoritativo da
        // API até o fim da janela de decisão tardia. Se o agent confirmar
        // (granted/active) dentro dela, a sessão é adotada normalmente em vez
        // de mostrar erro. Só desistimos quando a própria API também desistiu.
        if (Date.now() > graceUntilAt) {
          // Best-effort: não deixa sessão órfã no server/agent se a decisão
          // não chegou dentro da janela que a API ainda aceitaria.
          try {
            await remoteSessionsApi.stopSession(agentId, session.sessionId);
          } catch { /* best-effort */ }
          throw new Error('O tempo para autorização expirou.');
        }
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
    } finally {
      // Só limpa o overlay se ele ainda for DESTA sessão: um novo pedido pode
      // ter substituído o estado enquanto este loop encerrava.
      setConsentWait((prev) => (prev && prev.sessionId === session.sessionId ? null : prev));
    }
  }, [agentId]);

  const cancelConsentWait = useCallback(async () => {
    consentCancelledRef.current = true;
    const current = consentWait;
    if (current) {
      try { await remoteSessionsApi.stopSession(agentId, current.sessionId); } catch { /* best-effort */ }
    }
  }, [agentId, consentWait]);

  // Aplica o modo HD/Manual a uma sessão de tela recém-criada. Lê o snapshot
  // MAIS RECENTE (qualityStateRef) — assim uma troca de modo durante o
  // consentimento/credenciais não é perdida — e tenta 1 reaplicação, porque o
  // agent pode ainda não ter registrado a sessão quando o comando chega.
  const applyQualityModeToSession = useCallback(async (sessionId: string) => {
    const s = qualityStateRef.current;
    if (s.mode === 'auto') return true;
    const payload: ChangeQualityRequest = s.mode === 'hd'
      ? { quality: 'ultra', codec: 'webp', imageQuality: HD_IMAGE_QUALITY, maxFps: HD_MAX_FPS, auto: false }
      : {
          quality: s.quality as ChangeQualityRequest['quality'],
          codec: s.codec as NonNullable<ChangeQualityRequest['codec']>,
          imageQuality: s.imageQuality ?? undefined,
          maxFps: s.maxFps,
          auto: false,
        };
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await remoteSessionsApi.changeQuality(agentId, sessionId, payload);
        return true;
      } catch {
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
      }
    }
    return false;
  }, [agentId]);

  /**
   * Envia a política de teto de banda com UMA reaplicação (500 ms).
   *
   * Extraído para não duplicar o retry entre o seletor do operador
   * (applyBandwidthMode) e o caminho de connect/reconexão
   * (applyBandwidthToSession). Propaga o erro para o chamador decidir o aviso.
   */
  const sendBandwidthWithRetry = useCallback(async (sessionId: string, payload: ChangeBandwidthRequest) => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await remoteSessionsApi.changeBandwidth(agentId, sessionId, payload);
        return;
      } catch (err) {
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 500));
        } else {
          throw err;
        }
      }
    }
  }, [agentId]);

  /**
   * Aplica a política de TETO DE BANDA (kbps) ao agente.
   * Relança erros para permitir rollback em `handleQualityModeChange`.
   */
  const applyBandwidthMode = useCallback(async (mode: BandwidthMode, presetId?: string, autoCapOverride?: number) => {
    const bw = bandwidthStateRef.current;
    const targetPresetId = presetId ?? bw.presetId;
    const presets = bw.policy?.manualPresets ?? BANDWIDTH_PRESETS_FALLBACK;
    const preset = presets.find((p) => p.id === targetPresetId);
    const ceiling = preset ? preset.kbps : (bw.policy?.manualDefaultKbps ?? 8000);
    const effectiveAutoCap = autoCapOverride ?? bw.autoCapKbps;

    if (presetId) {
      bandwidthPresetUserChosenRef.current = true;
      setBandwidthPresetId(presetId);
    }
    if (autoCapOverride !== undefined) {
      setAutoBandwidthCapKbps(autoCapOverride);
    }

    if (!screenSession) return;

    setBandwidthChanging(true);
    try {
      await sendBandwidthWithRetry(screenSession.sessionId, {
        mode,
        ceilingKbps: mode === 'manual' ? ceiling : undefined,
        autoMaxKbps: mode === 'auto' && effectiveAutoCap > 0 ? effectiveAutoCap : undefined,
      });
    } catch (err) {
      console.error('Falha ao alterar teto de banda:', err);
      toast.error('Não foi possível aplicar o limite de banda.');
      throw err;
    } finally {
      setBandwidthChanging(false);
    }
  }, [screenSession, sendBandwidthWithRetry]);

  /**
   * Modo de banda DERIVADO do modo de tela:
   *   - tela 'auto'   → banda 'auto'   (adaptativa, com teto máximo opcional);
   *   - tela 'hd'     → banda 'hd'     (sem teto);
   *   - tela 'manual' → banda 'manual' (preset dos Ajustes finos).
   */
  const bandwidthModeForQuality = useCallback((mode: QualityMode): BandwidthMode => {
    if (mode === 'hd') return 'hd';
    if (mode === 'manual') return 'manual';
    return 'auto';
  }, []);

  /**
   * Aplica o teto de banda derivado do modo de tela a uma sessão recém-criada.
   * Lê sempre `qualityStateRef.current` e `bandwidthStateRef.current` para não
   * sofrer com closure obsoleta durante `waitForConsent`.
   */
  const applyBandwidthToSession = useCallback(async (sessionId: string) => {
    const qs = qualityStateRef.current;
    const bw = bandwidthStateRef.current;
    const mode = bandwidthModeForQuality(qs.mode);
    const payload: ChangeBandwidthRequest = { mode };
    if (mode === 'manual') {
      const presets = bw.policy?.manualPresets ?? BANDWIDTH_PRESETS_FALLBACK;
      const preset = presets.find((p) => p.id === bw.presetId);
      payload.ceilingKbps = preset ? preset.kbps : (bw.policy?.manualDefaultKbps ?? 8000);
    } else if (mode === 'auto' && bw.autoCapKbps > 0) {
      payload.autoMaxKbps = bw.autoCapKbps;
    }
    try {
      await sendBandwidthWithRetry(sessionId, payload);
      return true;
    } catch {
      return false;
    }
  }, [bandwidthModeForQuality, sendBandwidthWithRetry]);

  // ── Inicia a sessão de uma aba sob demanda ──
  // `force` permite sobrepor uma sessão ativa existente do mesmo agent (o
  // backend encerra a anterior e cria a nova). No fluxo normal (force=false)
  // um conflito NÃO é resolvido automaticamente: o usuário é avisado e decide
  // se quer forçar.
  const startTabSession = useCallback(async (tab: Tab, force = false) => {
    if (!agentId || connectingTab) return;
    setConnectingTab(tab);
    // Nova sessão: descarta o status de liveness anterior da aba para o chip
    // não exibir "vivo" antes do primeiro ping da sessão nova.
    setLivenessStatuses((prev) => {
      if (!(tab in prev)) return prev;
      const next = { ...prev };
      delete next[tab];
      return next;
    });
    setErrorMsg(null);
    setSessionConflict(false);
    setForcePromptTab(null);

    // Processos e Serviços compartilham a MESMA sessão (kind 'processes').
    // Se a aba "irmã" já está conectada, reutiliza a sessão em vez de criar
    // nova (evita stop+start desnecessário). Sem `force`.
    if (!force && (tab === 'processes' || tab === 'services')) {
      const shared = tab === 'processes' ? sessions.services : sessions.processes;
      if (shared) {
        setSessions((prev) => ({ ...prev, [tab]: shared }));
        setConnectingTab(null);
        return;
      }
    }

    const run = async (useForce: boolean) => {
      // 'services' compartilha a mesma sessão/subject de 'processes' (backend
      // RemoteSessionKind.Processes). Sessões de kinds distintos (ex.: Tela +
      // Terminal + Arquivos) coexistem simultaneamente sem derrubar outras abas.
      const kind = tab === 'screen' ? 'screen' : tab === 'services' ? 'processes' : tab; // screen | terminal | files | processes | proxy
      // Aguarda a configuração efetiva do site (com timeout curto) antes de
      // decidir o transporte, evitando corrida no clique imediato em "Conectar".
      if ((!requestedTransport || agentOsRef.current === null) && siteConfigReadyRef.current) {
        await Promise.race([
          siteConfigReadyRef.current,
          new Promise<void>((resolve) => setTimeout(resolve, 2500)),
        ]);
      }
      // Bloqueio defensivo: agentes Linux não suportam RDP nem Registro do Windows.
      if (
        (tab === 'rdp' || tab === 'registry') &&
        isLinuxAgent({
          operatingSystem: agentOsRef.current,
          platform: agentPlatformRef.current,
        })
      ) {
        setConnectingTab(null);
        setActiveTab('terminal');
        toast.error(tab === 'rdp' ? 'RDP não está disponível para agentes Linux.' : 'Registro não está disponível para agentes Linux.');
        return;
      }
      // Sessão de tela nasce já com os parâmetros reais de qualidade e banda
      // (sem corrida entre start auto=true e PUT /quality posterior).
      const qs = qualityStateRef.current;
      const bw = bandwidthStateRef.current;
      const startQuality = tab === 'screen' && qs.mode === 'hd' ? 'ultra' : qs.quality;
      const startCodec = tab === 'screen' && qs.mode === 'hd' ? 'webp' : qs.codec;
      const startBwMode = bandwidthModeForQuality(qs.mode);
      const startPresets = bw.policy?.manualPresets ?? BANDWIDTH_PRESETS_FALLBACK;
      const startPreset = startPresets.find((p) => p.id === bw.presetId);
      const startBwMaxKbps =
        startBwMode === 'manual'
          ? (startPreset ? startPreset.kbps : (bw.policy?.manualDefaultKbps ?? 8000))
          : startBwMode === 'auto' && bw.autoCapKbps > 0
            ? bw.autoCapKbps
            : 0;
      const session = await remoteSessionsApi.startSession(agentId, {
        agentId,
        kind: kind as StartRemoteSessionRequest['kind'],
        // Transporte derivado do KIND DESTA ABA (não de um kind global).
        transport: transportForKind(kind) as StartRemoteSessionRequest['transport'],
        quality: startQuality as StartRemoteSessionRequest['quality'],
        codec: startCodec as StartRemoteSessionRequest['codec'],
        durationMinutes: 30,
        ...(ticketId ? { ticketId } : {}),
        force: useForce,
        ...(tab === 'screen'
          ? {
              monitorIndex,
              auto: qs.mode === 'auto',
              ...(qs.mode === 'hd'
                ? { imageQuality: HD_IMAGE_QUALITY, maxFps: HD_MAX_FPS }
                : qs.mode === 'manual'
                  ? {
                      ...(qs.imageQuality !== null ? { imageQuality: qs.imageQuality } : {}),
                      maxFps: qs.maxFps,
                    }
                  : {}),
              bandwidthMode: startBwMode,
              ...(startBwMode === 'manual' || startBwMaxKbps > 0 ? { bandwidthMaxKbps: startBwMaxKbps } : {}),
            }
          : {}),
        // Terminal nasce do tamanho certo: usa as dims do último fit do
        // terminal (0,0 na primeira abertura → agent usa o default 120×40 e o
        // fit do viewer corrige em seguida via term.in resize).
        ...(tab === 'terminal'
          ? (() => { const d = getLastFittedTermDims(); return d.cols > 0 && d.rows > 0 ? { termCols: d.cols, termRows: d.rows } : {}; })()
          : {}),
        // Shell e run-as do terminal: envia shell explícito (bash no Linux) e
        // omite runAs no Linux (manager_linux sempre executa via root/PTY).
        ...(tab === 'terminal'
          ? (() => {
              const linuxTarget = isLinuxAgent({
                operatingSystem: agentOsRef.current,
                platform: agentPlatformRef.current,
              });
              const currentShell = shellRef.current;
              return {
                shell: linuxTarget
                  ? (currentShell === 'powershell' || currentShell === 'cmd' ? 'bash' : currentShell)
                  : currentShell,
                ...(!linuxTarget
                  ? { runAs: terminalRunAsRef.current === 'custom' ? 'user' : terminalRunAsRef.current }
                  : {}),
              };
            })()
          : {}),
      });

      if (!session.natsSubject) {
        throw new Error('Sessão criada sem subject NATS.');
      }

      // Desktop com autorização obrigatória: espera o usuário local decidir
      // ANTES de pedir credenciais/conectar o viewer.
      if (session.consentRequired && session.consentStatus === 'pending') {
        await waitForConsent(session);
      }

      // Credenciais NATS: preferir as já emitidas no start (2026-10-27) para
      // não pagar um POST extra no caminho crítico. O fallback mantém
      // compatibilidade com API antiga e com sessões que exigem consentimento.
      let jwt: string | undefined;
      let nkeySeed: string | undefined;
      let natsUrl: string | undefined;
      const embeddedCreds = session.viewerCredentials;
      if (embeddedCreds?.jwt) {
        jwt = embeddedCreds.jwt;
        nkeySeed = embeddedCreds.nkeySeed;
        // Ordem: URL da sessão (painel) → URL do build do site (VITE_NATS_URL,
        // a mesma que o chat/dashboard usam) → derivada da própria origem.
        natsUrl = resolveNatsWsUrl(embeddedCreds.natsWssUrl ?? session.natsWssUrl ?? realtimeConfig.natsUrl);
      } else {
        try {
          const creds = await remoteSessionsApi.getSessionCredentials(agentId, session.sessionId);
          jwt = creds.jwt;
          nkeySeed = creds.nkeySeed;
          natsUrl = resolveNatsWsUrl(creds.natsWssUrl ?? realtimeConfig.natsUrl);
        } catch {
          throw new Error('Falha ao obter credenciais de streaming.');
        }
      }

      // Aplica o modo HD/Manual à sessão recém-criada. Sem isso o agent inicia
      // em modo auto (autoStart=true) e a escada adaptativa rebaixaria o HD
      // para a semente de hardware em ~2s. Falha aqui não derruba a conexão,
      // mas avisa o operador para ele não confiar em uma UI "HD" que não vale.
      if (tab === 'screen') {
        const applied = await applyQualityModeToSession(session.sessionId);
        // A banda deriva do modo de tela: aplica o teto derivado à sessão nova
        // (Auto → automático · HD → sem teto · Manual → preset dos Ajustes finos).
        const bandApplied = await applyBandwidthToSession(session.sessionId);
        // Uma única mensagem quando os dois falham: são o mesmo sintoma para o
        // operador e empilhar dois toasts só polui. A sessão está viva — o teto
        // é secundário e NÃO derruba a conexão.
        if (!applied && !bandApplied) {
          toast.error('Sessão iniciada, mas o modo de qualidade e o limite de banda não puderam ser aplicados.');
        } else if (!applied) {
          toast.error('Sessão conectada, mas o modo de qualidade não pôde ser aplicado. Selecione o modo novamente.');
        } else if (!bandApplied) {
          toast.error('Sessão iniciada, mas o limite de banda não pôde ser aplicado. Ajuste nos Ajustes finos (modo Manual).');
        }
      }

      setSessions((prev) => {
        // Processos/Serviços compartilham a sessão: sobrescreve AMBAS as chaves
        // com a nova sessão, mantendo consistência (evita que a aba "irmã"
        // guarde uma sessão antiga/dead com subject diferente).
        if (tab === 'processes' || tab === 'services') {
          const shared: TabSession = {
            sessionId: session.sessionId,
            natsSubject: session.natsSubject,
            natsUrl,
            jwt,
            nkeySeed,
            expiresAtUtc: session.expiresAtUtc,
              liveness: session.liveness,
            kind: session.kind,
            qualityProfile: session.qualityProfile,
            codec: session.codec,
            webrtc: session.webrtc ?? session.webRtc,
          };
          return { ...prev, processes: shared, services: shared };
        }
        return {
          ...prev,
          [tab]: {
            sessionId: session.sessionId,
            natsSubject: session.natsSubject,
            natsUrl,
            jwt,
            nkeySeed,
            expiresAtUtc: session.expiresAtUtc,
              liveness: session.liveness,
            kind: session.kind,
            qualityProfile: session.qualityProfile,
            codec: session.codec,
            webrtc: session.webrtc ?? session.webRtc,
          },
        };
      });
    };

    try {
      await run(force);
    } catch (err) {
      // Conflito de sessão: já existe uma sessão ativa no agent (de outra
      // janela/fluxo). NÃO encerramos a sessão anterior silenciosamente —
      // apenas avisamos e damos ao usuário a opção de forçar a reconexão
      // (força=true encerra a anterior e cria a nova).
      if (!force && isSessionConflictError(err)) {
        setSessionConflict(true);
        openForcePrompt(tab);
        return;
      }
      // Qualquer outro erro de conflito não resolvido também habilita o botão.
      if (isSessionConflictError(err)) setSessionConflict(true);
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao iniciar sessão.');
    } finally {
      setConnectingTab(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId, connectingTab, transportForKind, monitorIndex, sessions, applyQualityModeToSession, applyBandwidthToSession]);

  // Inicia a sessão da aba com força (vinda do aviso de conflito de sessão).
  const confirmForce = useCallback(async (tab: Tab) => {
    if (forcePromptConnecting) return;
    setForcePromptConnecting(true);
    setErrorMsg(null);
    try {
      await startTabSession(tab, true);
      // Sucesso: fecha o aviso e limpa o conflito. (startTabSession já seta
      // setForcePromptTab(null)/setSessionConflict(false) no início.)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao forçar a reconexão.');
    } finally {
      setForcePromptConnecting(false);
    }
  }, [startTabSession, forcePromptConnecting]);

  // ── Reconexão manual de uma aba ──
  // Se a sessão ainda estiver ativa no agent, apenas remonta o viewer (nova key).
  // Se não estiver mais ativa (expirou/caiu), reinicia a sessão sob demanda.
  const handleReconnect = useCallback(async (tab: Tab) => {
    const s = sessions[tab];
    if (!s) return;
    try {
      const active = await remoteSessionsApi.getActiveSessions(agentId);
      const current = active.find((a) => a.sessionId === s.sessionId);
      const stillActive = !!current;
      if (stillActive) {
        // Sessão ainda aguardando autorização: reabre a espera em vez de tentar
        // credenciais (o backend devolveria 409 consent_pending).
        if (current?.status === 'pending_consent') {
          // O objeto local (sessions[tab]) não guarda mais o deadline/política
          // do consentimento; busca no status para o overlay animar o tempo real.
          let consentMeta: {
            sessionId: string;
            consentDeadlineAtUtc?: string | null;
            consentPolicySource?: string | null;
            consentDecisionGraceSeconds?: number | null;
          } = { sessionId: s.sessionId };
          try {
            const consentStatus = await remoteSessionsApi.getConsentStatus(agentId, s.sessionId);
            consentMeta = {
              sessionId: s.sessionId,
              consentDeadlineAtUtc: consentStatus.deadlineUtc ?? null,
              consentPolicySource: consentStatus.policySource ?? null,
              consentDecisionGraceSeconds: consentStatus.decisionGraceSeconds ?? null,
            };
          } catch {
            // Sem status: o overlay cai no fallback (animação indeterminada).
          }
          await waitForConsent(consentMeta);
        }
        // Sessão viva — refetch das credenciais NATS antes de remontar: o JWT
        // do viewer tem TTL próprio; reutilizar um jwt expirado colocava o
        // reconnect em loop de auth (-ERR) até esgotar as tentativas. A API
        // emite TTL = restante da sessão + margem, então uma nova emissão
        // sempre cobre o que falta da sessão.
        try {
          const creds = await remoteSessionsApi.getSessionCredentials(agentId, s.sessionId);
          setSessions((prev) => {
            const cur = prev[tab];
            if (!cur || cur.sessionId !== s.sessionId) return prev;
            return {
              ...prev,
              [tab]: { ...cur, jwt: creds.jwt, nkeySeed: creds.nkeySeed, natsUrl: resolveNatsWsUrl(creds.natsWssUrl ?? cur.natsUrl) },
            };
          });
        } catch { /* melhor esforço: segue com as credenciais atuais */ }
        // Remonta o viewer (nova key) já com o jwt atualizado.
        setReconnectKeys((prev) => ({ ...prev, [tab]: (prev[tab] ?? 0) + 1 }));
      } else {
        // Sessão morta — reinicia sob demanda.
        await startTabSession(tab);
      }
    } catch {
      // Falha ao consultar — tenta remontar mesmo assim.
      setReconnectKeys((prev) => ({ ...prev, [tab]: (prev[tab] ?? 0) + 1 }));
    }
  }, [sessions, agentId, startTabSession, waitForConsent]);

  // ── Encerra a sessão de uma aba ──
  const stopTabSession = useCallback(async (tab: Tab) => {
    const s = sessions[tab];
    if (!s) return;
    try {
      await remoteSessionsApi.stopSession(agentId, s.sessionId);
    } catch {
      // best-effort
    }
    // Processos e Serviços compartilham a mesma sessão: encerrar uma aba do
    // par limpa as duas, evitando que a sessão permaneça "ativa" na irmã.
    if (tab === 'processes' || tab === 'services') {
      setSessions((prev) => ({ ...prev, processes: undefined, services: undefined }));
    } else {
      setSessions((prev) => ({ ...prev, [tab]: undefined }));
    }
    // Reseta o status de conexão do terminal ao encerrar a sessão.
    if (tab === 'terminal') {
      setTerminalStatus({ natsConnected: false, ready: false });
      setRunAsWarningMsg(null);
      if (terminalRunAsRef.current === 'custom') setTerminalRunAs('user');
    }
    // Ao encerrar explicitamente, não há mais sessão presa — limpa o conflito.
    setSessionConflict(false);
  }, [agentId, sessions]);

  // ── Troca de shell do terminal: reinicia a sessão de terminal com o novo shell ──
  // nextRunAs: identidade alvo do console. Quando informado, a sessão é
  // reiniciada MESMO com o mesmo shell (trocar SYSTEM↔Usuário exige um novo
  // console — a identidade é fixada no spawn do shell).
  const handleSwitchShell = useCallback(async (
    newShell: string,
    nextRunAs?: TerminalRunAs,
    customCreds?: { username: string; password: string; elevate: boolean },
  ) => {
    if ((newShell === shell && nextRunAs === undefined) || shellSwitching || !agentId) return;
    setShellSwitching(true);
    setErrorMsg(null);
    setRunAsWarningMsg(null);
    // Snapshot p/ reverter o seletor se a troca falhar (o onChange já setou
    // o estado — em falha o console ativo continua com a identidade antiga).
    const prevRunAs = terminalRunAsRef.current;

    // Encerra a sessão de terminal atual (se houver) — ambos os caminhos (normal
    // e force) dependem de uma shell válida; encerra antes de tentar.
    const current = sessions.terminal;
    if (current) {
      try { await remoteSessionsApi.stopSession(agentId, current.sessionId); } catch { /* best-effort */ }
    }

    const effectiveTargetRunAs = nextRunAs ?? terminalRunAsRef.current;
    const startNew = async (useForce: boolean) => {
      const session = await remoteSessionsApi.startSession(agentId, {
        agentId,
        kind: 'terminal',
        // terminal NÃO está em AllowedKinds, então isto resolve para 'nats' —
        // mas passa pela mesma função para não haver dois caminhos de decisão.
        transport: transportForKind('terminal') as StartRemoteSessionRequest['transport'],
        quality: liveQuality as StartRemoteSessionRequest['quality'],
        codec: liveCodec as StartRemoteSessionRequest['codec'],
        durationMinutes: 30,
        ...(ticketId ? { ticketId } : {}),
        force: useForce,
        shell: newShell,
        // Mesma lógica do startTabSession: console já nasce no tamanho do fit.
        ...(() => { const d = getLastFittedTermDims(); return d.cols > 0 && d.rows > 0 ? { termCols: d.cols, termRows: d.rows } : {}; })(),
        ...(!isLinuxAgent({
          operatingSystem: agentOsRef.current,
          platform: agentPlatformRef.current,
        })
          ? {
              runAs: effectiveTargetRunAs,
              ...(effectiveTargetRunAs === 'custom' && customCreds
                ? {
                    runAsUsername: customCreds.username,
                    runAsPassword: customCreds.password,
                    runAsElevate: customCreds.elevate,
                  }
                : {}),
            }
          : {}),
      });
      if (!session.natsSubject) {
        throw new Error('Sessão criada sem subject NATS.');
      }
      let jwt: string | undefined;
      let nkeySeed: string | undefined;
      let natsUrl: string | undefined;
      if (session.viewerCredentials?.jwt) {
        jwt = session.viewerCredentials.jwt;
        nkeySeed = session.viewerCredentials.nkeySeed;
        natsUrl = resolveNatsWsUrl(session.viewerCredentials.natsWssUrl ?? session.natsWssUrl ?? realtimeConfig.natsUrl);
      } else {
        try {
          const creds = await remoteSessionsApi.getSessionCredentials(agentId, session.sessionId);
          jwt = creds.jwt;
          nkeySeed = creds.nkeySeed;
          // Ordem: URL da sessão (painel) → URL do build do site (VITE_NATS_URL,
          // a mesma que o chat/dashboard usam) → derivada da própria origem.
          natsUrl = resolveNatsWsUrl(creds.natsWssUrl ?? realtimeConfig.natsUrl);
        } catch {
          throw new Error('Falha ao obter credenciais de streaming.');
        }
      }
      setShell(newShell);
      if (nextRunAs) setTerminalRunAs(nextRunAs);
      setSessions((prev) => ({
        ...prev,
        terminal: {
          sessionId: session.sessionId,
          natsSubject: session.natsSubject,
          natsUrl,
          jwt,
          nkeySeed,
          expiresAtUtc: session.expiresAtUtc,
              liveness: session.liveness,
          kind: session.kind,
          qualityProfile: session.qualityProfile,
          codec: session.codec,
          webrtc: session.webrtc ?? session.webRtc,
        },
      }));
    };

    try {
      await startNew(false);
    } catch (err) {
      // Sessão órfã no agent → refaz UMA vez com force=true (encerra e cria nova).
      let failed = true;
      if (isSessionConflictError(err)) {
        try { await startNew(true); failed = false; }
        catch { /* reporta o erro original abaixo */ }
      }
      if (failed) {
        // Reverte o seletor de identidade: a sessão continua (ou voltou a
        // não existir) com o run-as anterior — o estado não pode mentir.
        if (nextRunAs) setTerminalRunAs(prevRunAs);
        setErrorMsg(err instanceof Error ? err.message : 'Falha ao trocar de shell.');
      }
    } finally {
      setShellSwitching(false);
    }
  }, [agentId, shell, shellSwitching, sessions.terminal, transportForKind, liveQuality, liveCodec]);

  // ── Controles de qualidade (screen) ──
  const handleImageQualityChange = useCallback(async (newImageQ: number) => {
    if (qualityChanging) return;
    const prevImageQ = liveImageQuality;
    setLiveImageQuality(newImageQ);
    setQualityMode('manual');
    if (!screenSession) return;
    setQualityChanging(true);
    try {
      await remoteSessionsApi.changeQuality(agentId, screenSession.sessionId, {
        quality: liveQuality as ChangeQualityRequest['quality'],
        imageQuality: newImageQ,
        maxFps: liveMaxFps,
        auto: false,
      });
    } catch (err) {
      setLiveImageQuality(prevImageQ);
      console.error('Falha ao alterar qualidade da imagem:', err);
    } finally {
      setQualityChanging(false);
    }
  }, [qualityChanging, screenSession, agentId, liveQuality, liveImageQuality, liveMaxFps]);

  const handleFpsChange = useCallback(async (newFps: number) => {
    if (qualityChanging) return;
    const prevFps = liveMaxFps;
    setLiveMaxFps(newFps);
    setQualityMode('manual');
    if (!screenSession) return;
    setQualityChanging(true);
    try {
      await remoteSessionsApi.changeQuality(agentId, screenSession.sessionId, {
        quality: liveQuality as ChangeQualityRequest['quality'],
        imageQuality: liveImageQuality ?? undefined,
        maxFps: newFps,
        auto: false,
      });
    } catch (err) {
      setLiveMaxFps(prevFps);
      console.error('Falha ao alterar FPS:', err);
    } finally {
      setQualityChanging(false);
    }
  }, [qualityChanging, screenSession, agentId, liveQuality, liveImageQuality, liveMaxFps]);

  // Fallback de imagem (WebP/JPEG): desacoplado de qualityMode — alterar o
  // codec de fallback NÃO força sair do modo Auto.
  const handleCodecChange = useCallback(async (newCodec: NonNullable<ChangeQualityRequest['codec']>) => {
    if (qualityChanging) return;
    const previousCodec = liveCodec;
    setLiveCodec(newCodec);
    if (!screenSession) return;
    const isAuto = qualityStateRef.current.mode === 'auto';
    setQualityChanging(true);
    try {
      await remoteSessionsApi.changeQuality(agentId, screenSession.sessionId, {
        quality: liveQuality as ChangeQualityRequest['quality'],
        codec: newCodec,
        imageQuality: isAuto ? undefined : (liveImageQuality ?? undefined),
        maxFps: isAuto ? undefined : liveMaxFps,
        auto: isAuto,
      });
    } catch (err) {
      setLiveCodec(previousCodec);
      console.error('Falha ao alterar codec:', err);
    } finally {
      setQualityChanging(false);
    }
  }, [qualityChanging, screenSession, agentId, liveQuality, liveCodec, liveImageQuality, liveMaxFps]);

  // Troca do modo de qualidade pela barra superior (Auto / HD / Manual).
  //  - Auto: religa a adaptação automática do agent (perfil + escada 10-90 pela
  //    potência/carga da máquina e bitrate recebido).
  //  - HD: fixa WebP 90% / 30 FPS (auto=false) para priorizar a imagem.
  //  - Manual: mantém os valores atuais e libera os selects de codec/Q/FPS.
  const handleQualityModeChange = useCallback(async (newMode: QualityMode) => {
    if (qualityChanging || newMode === qualityMode) return;
    const prevMode = qualityMode;
    const prevQuality = liveQuality;
    const prevCodec = liveCodec;
    const prevImageQ = liveImageQuality;
    const prevMaxFps = liveMaxFps;
    // HD troca o perfil do backend para "ultra"; guarda o perfil anterior para
    // restaurá-lo ao voltar para Auto. Manual mantém o perfil corrente.
    if (newMode === 'hd') profileBeforeHdRef.current = liveQuality;
    setQualityMode(newMode);
    if (newMode === 'hd') setQualitySettingsOpen(false);

    // Sem sessão de tela ainda: a escolha é aplicada no próximo "Conectar".
    // Espelha desde já os valores do modo nos selects de ajuste fino, para que
    // um "Manual" posterior continue de onde o HD parou. A banda derivada não
    // precisa de chamada aqui (sem sessão, applyBandwidthMode só registra o
    // preset — e o applyBandwidthToSession cuida do connect).
    if (!screenSession) {
      if (newMode === 'hd') {
        setLiveQuality('ultra');
        setLiveCodec('webp');
        setLiveImageQuality(HD_IMAGE_QUALITY);
        setLiveMaxFps(HD_MAX_FPS);
      } else if (newMode === 'auto') {
        setLiveQuality(profileBeforeHdRef.current);
        setLiveCodec('webp');
        setLiveImageQuality(null);
        setLiveMaxFps(0);
      }
      return;
    }

    setQualityChanging(true);
    try {
      if (newMode === 'auto') {
        const restoredProfile = profileBeforeHdRef.current;
        setLiveQuality(restoredProfile);
        setLiveImageQuality(null);
        setLiveMaxFps(0);
        setLiveCodec('webp');
        await remoteSessionsApi.changeQuality(agentId, screenSession.sessionId, {
          quality: restoredProfile as ChangeQualityRequest['quality'],
          codec: 'webp',
          auto: true,
        });
      } else if (newMode === 'hd') {
        setLiveQuality('ultra');
        setLiveImageQuality(HD_IMAGE_QUALITY);
        setLiveMaxFps(HD_MAX_FPS);
        setLiveCodec('webp');
        await remoteSessionsApi.changeQuality(agentId, screenSession.sessionId, {
          quality: 'ultra',
          codec: 'webp',
          imageQuality: HD_IMAGE_QUALITY,
          maxFps: HD_MAX_FPS,
          auto: false,
        });
      } else {
        // Manual começa dos valores correntes (se veio do HD, continua em
        // WebP 90%/30 FPS até o operador ajustar).
        await remoteSessionsApi.changeQuality(agentId, screenSession.sessionId, {
          quality: liveQuality as ChangeQualityRequest['quality'],
          codec: liveCodec as NonNullable<ChangeQualityRequest['codec']>,
          imageQuality: liveImageQuality ?? undefined,
          maxFps: liveMaxFps,
          auto: false,
        });
      }
      // A banda DERIVA do modo de tela: aplica o teto correspondente SÓ DEPOIS
      // de o modo ter mudado de fato — se o changeQuality falhar e o modo
      // voltar atrás, a banda acompanha (nada aplicado à toa).
      //   Auto → banda automática · HD → sem teto · Manual → preset escolhido
      // nos Ajustes finos (padrão Sem limite).
      await applyBandwidthMode(bandwidthModeForQuality(newMode));
    } catch (err) {
      setQualityMode(prevMode);
      setLiveQuality(prevQuality);
      setLiveCodec(prevCodec);
      setLiveImageQuality(prevImageQ);
      setLiveMaxFps(prevMaxFps);
      console.error('Falha ao alterar modo de qualidade:', err);
    } finally {
      setQualityChanging(false);
    }
  }, [qualityChanging, qualityMode, screenSession, agentId, liveQuality, liveCodec, liveImageQuality, liveMaxFps, applyBandwidthMode, bandwidthModeForQuality]);


  // Carrega a política de banda configurada no servidor (presets/limites).
  // Ausente/erro → a UI usa defaults locais (BANDWIDTH_PRESETS_FALLBACK); não
  // bloqueia a sessão. O MODO de banda não vem mais daqui: ele deriva do modo
  // de tela (bandwidthModeForQuality).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const policy = await remoteSessionsApi.getBandwidthPolicy();
        if (cancelled || !policy) return;
        setBandwidthPolicy(policy);
        // Garante que o preset selecionado existe na política carregada: um id
        // removido pelo admin deixaria o select dos Ajustes finos sem opção
        // visível. Prefere "Sem limite" (padrão do modo Manual); sem ele, o
        // primeiro preset da lista.
        setBandwidthPresetId((prev) => {
          if (bandwidthPresetUserChosenRef.current && policy.manualPresets.some((p) => p.id === prev)) {
            return prev;
          }
          // Inicializa Manual com ManualDefaultKbps (ex.: 8000 kbps).
          const byDefaultKbps = policy.manualPresets.find((p) => p.kbps === policy.manualDefaultKbps);
          if (byDefaultKbps) return byDefaultKbps.id;
          if (policy.manualPresets.some((p) => p.id === prev)) return prev;
          if (policy.manualPresets.some((p) => p.id === 'unlimited')) return 'unlimited';
          return policy.manualPresets[0]?.id ?? prev;
        });
      } catch {
        // Silencioso de propósito: a política é um refinamento, não um pré-requisito.
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Troca de monitor — antes de conectar apenas guarda o índice; conectado,
  // reinicia a sessão de tela aguardando consentimento quando exigido.
  const handleMonitorChange = useCallback(async (newMonitor: number) => {
    if (monitorChanging || !agentId) return;
    setMonitorIndex(newMonitor);
    if (!screenSession) return;
    setMonitorChanging(true);
    setAnnotating(false);

    // Encerra a sessão de tela atual antes de iniciar a nova.
    try { await remoteSessionsApi.stopSession(agentId, screenSession.sessionId); } catch { /* best-effort */ }

    const startNew = async (useForce: boolean) => {
      const qs = qualityStateRef.current;
      const bw = bandwidthStateRef.current;
      const startBwMode = bandwidthModeForQuality(qs.mode);
      const startPresets = bw.policy?.manualPresets ?? BANDWIDTH_PRESETS_FALLBACK;
      const startPreset = startPresets.find((p) => p.id === bw.presetId);
      const startBwMaxKbps =
        startBwMode === 'manual'
          ? (startPreset ? startPreset.kbps : (bw.policy?.manualDefaultKbps ?? 8000))
          : startBwMode === 'auto' && bw.autoCapKbps > 0
            ? bw.autoCapKbps
            : 0;
      const session = await remoteSessionsApi.startSession(agentId, {
        agentId,
        kind: 'screen',
        transport: transportForKind('screen') as StartRemoteSessionRequest['transport'],
        quality: (qs.mode === 'hd' ? 'ultra' : qs.quality) as StartRemoteSessionRequest['quality'],
        codec: (qs.mode === 'hd' ? 'webp' : qs.codec) as StartRemoteSessionRequest['codec'],
        durationMinutes: 30,
        ...(ticketId ? { ticketId } : {}),
        force: useForce,
        monitorIndex: newMonitor,
        auto: qs.mode === 'auto',
        ...(qs.mode === 'hd'
          ? { imageQuality: HD_IMAGE_QUALITY, maxFps: HD_MAX_FPS }
          : qs.mode === 'manual'
            ? {
                ...(qs.imageQuality !== null ? { imageQuality: qs.imageQuality } : {}),
                maxFps: qs.maxFps,
              }
            : {}),
        bandwidthMode: startBwMode,
        ...(startBwMode === 'manual' || startBwMaxKbps > 0 ? { bandwidthMaxKbps: startBwMaxKbps } : {}),
      });
      if (!session.natsSubject) {
        throw new Error('Sessão criada sem subject NATS.');
      }
      if (session.consentRequired && session.consentStatus === 'pending') {
        await waitForConsent(session);
      }
      let jwt: string | undefined;
      let nkeySeed: string | undefined;
      let natsUrl: string | undefined;
      if (session.viewerCredentials?.jwt) {
        jwt = session.viewerCredentials.jwt;
        nkeySeed = session.viewerCredentials.nkeySeed;
        natsUrl = resolveNatsWsUrl(session.viewerCredentials.natsWssUrl ?? session.natsWssUrl ?? realtimeConfig.natsUrl);
      } else {
        try {
          const creds = await remoteSessionsApi.getSessionCredentials(agentId, session.sessionId);
          jwt = creds.jwt;
          nkeySeed = creds.nkeySeed;
          // Ordem: URL da sessão (painel) → URL do build do site (VITE_NATS_URL,
          // a mesma que o chat/dashboard usam) → derivada da própria origem.
          natsUrl = resolveNatsWsUrl(creds.natsWssUrl ?? realtimeConfig.natsUrl);
        } catch { /* sem credenciais */ }
      }
      // Mantém o modo HD/Manual também após reiniciar a captura (troca de
      // monitor): a nova sessão nasce em auto e seria rebaixada sem isto.
      const applied = await applyQualityModeToSession(session.sessionId);
      // E a banda derivada do modo de tela, pelo mesmo motivo (mesma
      // paridade de aviso: sem ela o operador confiaria num teto que não vale).
      const bandApplied = await applyBandwidthToSession(session.sessionId);
      // Como no connect: um único toast quando ambos falham, e nunca derrubar a
      // sessão nova por causa da banda (o teto é secundário).
      if (!applied && !bandApplied) {
        toast.error('Monitor alterado, mas o modo de qualidade e o limite de banda não puderam ser reaplicados.');
      } else if (!applied) {
        toast.error('Monitor alterado, mas o modo de qualidade não pôde ser reaplicado. Selecione o modo novamente.');
      } else if (!bandApplied) {
        toast.error('Monitor alterado, mas o limite de banda não pôde ser reaplicado. Ajuste nos Ajustes Finos (modo Manual).');
      }
      setSessions((prev) => ({
        ...prev,
        screen: {
          sessionId: session.sessionId,
          natsSubject: session.natsSubject,
          natsUrl,
          jwt,
          nkeySeed,
          expiresAtUtc: session.expiresAtUtc,
              liveness: session.liveness,
          kind: session.kind,
          qualityProfile: session.qualityProfile,
          codec: session.codec,
          webrtc: session.webrtc ?? session.webRtc,
        },
      }));
    };

    try {
      await startNew(false);
    } catch (err) {
      // Sessão órfã no agent → refaz UMA vez com force=true (encerra e cria nova).
      if (isSessionConflictError(err)) {
        try {
          await startNew(true);
          setErrorMsg('Sessão anterior encerrada e nova conexão iniciada.');
        } catch { /* reporta o erro original abaixo */ }
      } else {
        console.error('Falha ao trocar de monitor:', err);
        setErrorMsg(err instanceof Error ? err.message : 'Falha ao trocar de monitor.');
      }
    } finally {
      setMonitorChanging(false);
    }
  }, [monitorChanging, agentId, screenSession, transportForKind, bandwidthModeForQuality, waitForConsent, applyQualityModeToSession, applyBandwidthToSession]);

  // Timer de expiração removido — a sessão gerencia a própria expiração e o
  // backend encerra quando necessário (viewer recebe onSessionEnded).

  const handleStop = async () => {
    // Encerra TODAS as sessões ativas (não só a da aba atual), para não
    // deixar sessões órfãs consumindo recursos do agent. Deduplica por
    // sessionId (Processos e Serviços podem apontar para a MESMA sessão).
    const active = (Object.values(sessions).filter(Boolean) as TabSession[]);
    const seen = new Set<string>();
    const unique = active.filter((s) => (seen.has(s.sessionId) ? false : (seen.add(s.sessionId), true)));
    // A sessão ainda em consentimento não está em sessions (o viewer só é
    // montado depois do "granted"): encerra explicitamente para não deixar um
    // prompt pendente no endpoint.
    if (consentWait && !seen.has(consentWait.sessionId)) {
      consentCancelledRef.current = true;
      unique.push({ sessionId: consentWait.sessionId } as TabSession);
    }
    await Promise.allSettled(
      unique.map((s) => remoteSessionsApi.stopSession(agentId, s.sessionId)),
    );
    if (typeof window !== 'undefined' && window.opener) {
      window.close();
      return;
    }
    navigate(agentId ? `/agents/${encodeURIComponent(agentId)}` : '/agents', { replace: true });
  };

  /**
   * Abre a JANELA do chat de suporte com a MESMA máquina desta sessão remota —
   * o atendente conversa com o usuário final sem largar o controle remoto nem
   * voltar à listagem/detalhe do agent.
   *
   * Usa o mesmo launcher do "Abrir chat" da listagem (janela dedicada do chat,
   * que já retoma a conversa existente). O window.open precisa nascer de um
   * gesto do usuário: a chamada é síncrona no clique.
   */
  const handleOpenSupportChat = () => {
    if (!agentId) return;
    if (typeof window !== 'undefined' && !window.opener) {
      navigate(agentSupportChatPopupUrl(agentId, true));
      return;
    }
    try {
      openAgentSupportChatWindow(agentId, true);
    } catch {
      navigate(agentSupportChatPopupUrl(agentId, true));
    }
  };

  // Alterna o fullscreen da tela (barra de rodapé + Ctrl+F no viewer).
  // O estado é sincronizado pelo listener `fullscreenchange` (cobre Esc/API).
  const toggleScreenFullscreen = useCallback(async () => {
    // Fullscreen imersivo: a raiz inteira entra em tela cheia e as barras
    // superior/rodapé são ocultadas, liberando ~94px de altura.
    const target = rootRef.current ?? document.documentElement;
    const ok = fullscreenApi.isFullscreen()
      ? await fullscreenApi.exit()
      : await fullscreenApi.request(target);
    if (!ok) setErrorMsg('Não foi possível alternar o modo tela cheia.');
  }, []);

  // Mantém o estado de fullscreen em sincronia com o estado real do browser
  // (Esc, mudanças externas, etc.).
  useEffect(() => {
    return fullscreenApi.onChange((fs) => setScreenFullscreen(fs));
  }, []);

  useEffect(() => {
    if (!autoConnect || !agentId || autoConnectFiredRef.current) return;
    let cancelled = false;
    void (async () => {
      await tokenReadyRef.current?.promise;
      if (siteConfigReadyRef.current) {
        await siteConfigReadyRef.current;
      }
      if (cancelled || autoConnectFiredRef.current) return;
      const detectedLinux = isLinuxAgent({
        operatingSystem: agentOsRef.current,
        platform: agentPlatformRef.current,
      });
      const detectedSupportsScreen = agentSupportsRemoteScreen({
        operatingSystem: agentOsRef.current,
        platform: agentPlatformRef.current,
        hasGraphicalSession: agentHasGraphicalSessionRef.current,
      });
      const targetTab: Tab =
        (detectedLinux && (activeTab === 'rdp' || activeTab === 'registry')) ||
        (!detectedSupportsScreen && activeTab === 'screen')
          ? 'terminal'
          : activeTab;
      if (targetTab !== activeTab) {
        setActiveTab(targetTab);
      }
      autoConnectFiredRef.current = true;
      await startTabSession(targetTab);
    })();
    return () => {
      cancelled = true;
    };
  }, [autoConnect, agentId, activeTab, startTabSession]);

  useEffect(() => {
    if (!mobileTabsOpen && !mobileKeysOpen && !mobileOptionsOpen && !mobileSessionMenuOpen && !livenessPopoverOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileTabsOpen(false);
        setMobileKeysOpen(false);
        setMobileOptionsOpen(false);
        setMobileSessionMenuOpen(false);
        setLivenessPopoverOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [mobileTabsOpen, mobileKeysOpen, mobileOptionsOpen, mobileSessionMenuOpen, livenessPopoverOpen]);

  // O estado de tela cheia do RDP também precisa de um listener AQUI, no pai.
  // O viewer é DESMONTADO ao trocar de aba; sem isto ninguém mais notificaria e
  // o pai ficaria com o rótulo do botão preso em "Sair" fora da tela cheia.
  useEffect(() => {
    return fullscreenApi.onChange((fs) => setRdpFullscreen(fs));
  }, []);

  const isLinux = isLinuxAgent({
    operatingSystem: agentOperatingSystem,
    platform: agentPlatform,
  });
  const supportsScreen = agentSupportsRemoteScreen({
    operatingSystem: agentOperatingSystem,
    platform: agentPlatform,
    hasGraphicalSession: agentHasGraphicalSession,
  });
  const isHeadlessLinux = isLinux && !agentHasGraphicalSession && !agentLoggedUser?.trim();
  const displayServerLabel = formatDisplayServerLabel(agentDisplayServer);

  // Em agentes Linux, garante que a aba ativa nunca fique presa em 'rdp'/'registry'
  // (nem em 'screen' quando headless) e que o shell padrão não seja 'powershell'.
  useEffect(() => {
    if (!isLinux) return;
    if (activeTab === 'rdp' || activeTab === 'registry' || (!supportsScreen && activeTab === 'screen')) {
      setActiveTab('terminal');
    }
    if (shell === 'powershell' || shell === 'cmd') {
      setShell('bash');
    }
  }, [isLinux, supportsScreen, activeTab, shell]);

  // Oculta abas exclusivas de Windows (RDP, Registro) em Linux e também antes
  // do carregamento dos metadados do agente (evita flash de RDP em máquinas Linux).
  const canShowWindowsOnlyTabs = agentMetadataLoaded && !isLinux;
  const allTabs: { key: Tab; label: string }[] = [
    { key: 'screen', label: 'Tela' },
    { key: 'terminal', label: 'Terminal' },
    { key: 'files', label: 'Arquivos' },
    { key: 'rdp', label: 'RDP' },
    { key: 'processes', label: 'Processos' },
    { key: 'services', label: 'Serviços' },
    { key: 'registry', label: 'Registro' },
    { key: 'proxy', label: 'Proxy' },
  ];
  const tabs = allTabs.filter((t) => {
    if (!canShowWindowsOnlyTabs && (t.key === 'rdp' || t.key === 'registry')) return false;
    if (isLinux && !supportsScreen && t.key === 'screen') return false;
    return true;
  });

  const activeSession = sessions[activeTab];
  const isActiveConnected = !!activeSession;

  // A sessao voltou a responder: limpa a falha (o badge ja mostra o status
  // internamente; aqui so importa destravar o placeholder).
  const handleLivenessStatus = useCallback((tab: Tab, status: string) => {
    setLivenessStatuses((prev) => (prev[tab] === status ? prev : { ...prev, [tab]: status }));
    if (status === 'alive') {
      // So o agente respondendo zera a auto-recuperacao. Renovacao bem-sucedida
      // NAO serve: a API considera a sessao ativa mesmo com o agent offline —
      // zerar ai derrotava o limite de 3 tentativas (loop infinito).
      livenessAttemptsRef.current[tab] = 0;
      setLivenessFailure((prev) => {
        if (!prev[tab]) return prev;
        const next = { ...prev };
        delete next[tab];
        return next;
      });
    }
  }, []);

  const handleLivenessFatal = useCallback((tab: Tab, reason: string) => {
    setLivenessFailure((prev) => ({ ...prev, [tab]: reason }));
  }, []);

  const handleLivenessRecreate = useCallback(async (tab: Tab) => {
    // force=true: a sessao morta continua "active" no servidor (o agent sumiu,
    // nao a API), entao sem forcar o start falha por conflito e a recuperacao
    // nunca criaria uma sessao nova.
    await startTabSession(tab, true);
  }, [startTabSession]);

  // Guard de parâmetro DEPOIS de todos os hooks: um return antecipado aqui em
  // cima mudava a contagem de hooks entre renders (React error #310).
  if (!agentId) {
    return (
      <div className="flex h-dvh items-center justify-center bg-background p-4">
        <Card className="p-6 text-center">
          <p className="text-danger">Parâmetros inválidos. Feche esta janela e tente novamente.</p>
        </Card>
      </div>
    );
  }


  // Badges de liveness: um por sessao REAL. Processos/Servicos compartilham a
  // mesma sessao, entao renderiza so a aba "processes".
  const livenessTabs: { key: Tab; label: string }[] = [
    { key: 'screen', label: 'Tela' },
    { key: 'terminal', label: 'Terminal' },
    { key: 'files', label: 'Arquivos' },
    { key: 'rdp', label: 'RDP' },
    { key: 'processes', label: 'Processos' },
    { key: 'registry', label: 'Registro' },
    { key: 'proxy', label: 'Proxy' },
  ];
  const activeLivenessTabs = livenessTabs.filter(({ key }) => !!sessions[key]);
  // Pior status entre as sessões: falha > desconhecido/conectando/instável > vivo.
  // Status ausente NÃO é sucesso: o canal de liveness pode nem ter conectado.
  const livenessStatusList = activeLivenessTabs.map(({ key }) => livenessStatuses[key]);
  const livenessTone = livenessStatusList.some((s) => s === 'peer-lost' || s === 'expired')
    ? 'bg-danger'
    : livenessStatusList.length > 0 && livenessStatusList.every((s) => s === 'alive')
      ? 'bg-success'
      : 'bg-warning';
  const activeTabLabel = tabs.find((t) => t.key === activeTab)?.label ?? activeTab;
  const mobileStatusDot = !isActiveConnected
    ? 'bg-warning'
    : livenessTone === 'bg-danger'
      ? 'bg-danger'
      : livenessTone === 'bg-warning' && activeLivenessTabs.length > 0
        ? 'bg-warning'
        : 'bg-success';

  return (
    <div ref={rootRef} className="relative flex h-dvh flex-col bg-background text-foreground">
      {consentWait && (
        <RemoteConsentNotice
          operator={consentWait.operator}
          deadlineAt={consentWait.deadlineAt}
          graceUntilAt={consentWait.graceUntilAt}
          timeoutAction={consentWait.timeoutAction}
          policySource={consentWait.policySource}
          onCancel={() => { void cancelConsentWait(); }}
        />
      )}
      {/* Barra superior ÚNICA: identidade do agent + status/liveness +
          navegação e controles da tela. Antes eram duas barras (header e abas),
          que consumiam ~36px de altura útil do viewer. */}
      <div className={`flex flex-nowrap items-center gap-2 px-2 py-1.5 bg-surface border-b border-border text-xs lg:flex-wrap ${screenFullscreen && activeTab === 'screen' && screenSession ? 'hidden' : ''}`}>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {typeof window !== 'undefined' && !window.opener && (
            <button
              type="button"
              onClick={() => navigate(-1)}
              aria-label="Voltar"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-light text-foreground hover:bg-surface-hover lg:hidden"
            >
              <Icon name="arrow_back" className="h-4 w-4" />
            </button>
          )}

          {/* Resumo compacto no mobile (< lg): hostname + aba/status sem poluir o topo */}
          <button
            type="button"
            onClick={() => setMobileSessionMenuOpen(true)}
            aria-label={`Detalhes da sessão em ${agentIdentity?.hostname ?? activeTabLabel}`}
            className="flex min-w-0 flex-1 flex-col items-start justify-center rounded-lg px-1 py-0.5 text-left transition-colors hover:bg-surface-hover lg:hidden"
          >
            <span className="flex w-full min-w-0 items-center gap-1.5">
              <span className="truncate text-sm font-semibold leading-tight text-foreground">
                {agentIdentity?.hostname ?? activeTabLabel}
              </span>
            </span>
            <span className="mt-0.5 flex w-full min-w-0 items-center gap-1.5 text-[11px] leading-tight text-muted">
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${mobileStatusDot}`} aria-hidden />
              <span className="truncate">
                {agentIdentity ? `${activeTabLabel} · ` : ''}
                {isActiveConnected ? 'Conectado' : 'Não conectado'}
              </span>
              {activeLivenessTabs.length > 0 && livenessTone !== 'bg-success' && (
                <Icon name="warning" className="h-3 w-3 shrink-0 text-warning" aria-hidden />
              )}
            </span>
          </button>

          {agentIdentity && (
            <span
              className="hidden min-w-0 items-center gap-1 rounded bg-surface-hover px-2 py-0.5 text-xs font-medium text-foreground/80 truncate max-w-[28vw] lg:inline-flex"
              title={`${agentIdentity.hostname} — ${agentIdentity.site}`}
            >
              <Icon name={isLinux ? 'dns' : 'desktop_windows'} className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
              {/* Em janelas estreitas (~1024px) mostra só o hostname; a cadeia
                  completa Cliente → Site fica visível a partir de xl. */}
              <span className="hidden text-muted xl:inline">{agentIdentity.client || '—'}</span>
              <span className="hidden text-muted-foreground xl:inline">→</span>
              <span className="hidden text-muted xl:inline">{agentIdentity.site || '—'}</span>
              <span className="hidden text-muted-foreground xl:inline">→</span>
              <strong className="text-foreground">{agentIdentity.hostname}</strong>
            </span>
          )}
          {isLinux && agentHasGraphicalSession && displayServerLabel && (
            <span
              className="hidden items-center rounded border border-border bg-surface-hover px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground lg:inline-flex"
              title={`Servidor gráfico: ${agentDisplayServer}`}
            >
              {displayServerLabel}
            </span>
          )}
          <span className={`hidden items-center px-2 py-0.5 rounded text-xs font-medium whitespace-nowrap lg:inline-flex ${isActiveConnected ? 'bg-success/20 text-success' : 'bg-warning/20 text-warning'}`}>
            {isActiveConnected ? 'Conectado' : 'Não conectado'}
          </span>
          {/* Liveness compacto: 1 chip com contador em vez de até 5 badges
              inline (que quebravam a barra para 2 linhas em 1024px). Os
              detalhes continuam disponíveis no popover (desktop) ou bottom
              sheet (mobile). */}
          {activeLivenessTabs.length > 0 && (
            <div ref={livenessPopoverRef} className="relative">
              <button
                type="button"
                className="hidden items-center gap-1 whitespace-nowrap rounded bg-surface-hover px-2 py-0.5 text-muted-foreground hover:text-foreground lg:inline-flex"
                onClick={() => setLivenessPopoverOpen((open) => !open)}
                aria-expanded={livenessPopoverOpen}
                aria-haspopup="dialog"
                title={activeLivenessTabs
                  .map(({ key, label }) => `${label}: ${LIVENESS_LABELS[livenessStatuses[key] ?? 'idle'] ?? 'desconhecido'}`)
                  .join(' · ')}
              >
                <span className={`inline-block w-1.5 h-1.5 rounded-full ${livenessTone}`} aria-hidden />
                Sessões ({activeLivenessTabs.length})
                {livenessTone !== 'bg-success' && <Icon name="warning" className="h-3.5 w-3.5 text-warning" aria-hidden />}
              </button>
              {livenessPopoverOpen && (
                <div
                  aria-hidden="true"
                  onClick={() => setLivenessPopoverOpen(false)}
                  className="fixed inset-0 z-[45] bg-overlay backdrop-blur-sm lg:hidden"
                />
              )}
              {/* O popover fica SEMPRE montado (só oculto quando fechado):
                  cada SessionLivenessBadge mantém a conexão de liveness ativa
                  (ping/renovação). Desmontá-lo ao fechar interromperia o
                  keepalive e a sessão poderia expirar. */}
              <div
                role="dialog"
                aria-label="Status das sessões"
                className={`fixed inset-x-3 bottom-[max(1rem,env(safe-area-inset-bottom))] z-50 flex-col gap-2 rounded-2xl border border-border bg-surface p-4 text-xs shadow-2xl lg:absolute lg:inset-x-auto lg:bottom-auto lg:left-0 lg:top-full lg:mt-1 lg:w-60 lg:gap-1 lg:rounded lg:p-2 lg:shadow-lg ${livenessPopoverOpen ? 'flex' : 'hidden'}`}
              >
                <div className="mb-1 flex items-center justify-between lg:hidden">
                  <span className="text-sm font-semibold text-foreground">Status das sessões</span>
                  <button
                    type="button"
                    onClick={() => setLivenessPopoverOpen(false)}
                    aria-label="Fechar status das sessões"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-surface-light hover:text-foreground"
                  >
                    <Icon name="close" className="h-4 w-4" />
                  </button>
                </div>
                {activeLivenessTabs.map(({ key, label }) => {
                  const session = sessions[key];
                  if (!session) return null;
                  return (
                    <div key={`${key}-${session.sessionId}`} className="flex items-center justify-between gap-2 py-0.5 lg:py-0">
                      <span className="text-muted-foreground">{label}</span>
                      <SessionLivenessBadge
                        tab={key}
                        label=""
                        enabled={!livenessFailure[key]}
                        agentId={agentId}
                        session={session}
                        attemptsRef={livenessAttemptsRef}
                        onStatusChange={handleLivenessStatus}
                        onTransport={handleTransport}
                        onFatal={handleLivenessFatal}
                        onRecreate={handleLivenessRecreate}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Menu compacto da sessão no mobile (< lg) */}
        <button
          type="button"
          onClick={() => setMobileSessionMenuOpen(true)}
          aria-label="Opções da sessão"
          aria-haspopup="dialog"
          aria-expanded={mobileSessionMenuOpen}
          className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-light text-foreground hover:bg-surface-hover lg:hidden"
        >
          <Icon name="more_vert" className="h-4 w-4" />
          {activeLivenessTabs.length > 0 && livenessTone !== 'bg-success' && (
            <span
              aria-hidden="true"
              className={`absolute right-1.5 top-1.5 h-2 w-2 rounded-full ${livenessTone}`}
            />
          )}
        </button>

        <div className="hidden flex-wrap items-center justify-end gap-2 lg:flex">
          {/* Modo de qualidade da tela e monitor: visíveis ANTES e DEPOIS de conectar
              para que HD/Manual/Monitor sejam aplicados já no POST start. */}
          {activeTab === 'screen' && (
            <>
              <div className="flex items-center gap-0.5">
                <Icon name="tune" className="mr-1 h-3.5 w-3.5 text-muted" aria-hidden />
                <select
                  className="bg-surface border border-border rounded px-1 py-0.5 text-xs text-foreground cursor-pointer hover:border-border-strong disabled:opacity-50"
                  value={qualityMode}
                  disabled={qualityChanging || connectingTab === 'screen'}
                  onChange={(e) => { void handleQualityModeChange(e.target.value as QualityMode); }}
                  title="Qualidade da imagem: Auto (adaptativo pela máquina/rede) · HD (prioriza fidelidade) · Manual (ajuste fino)"
                  aria-label="Modo de qualidade da imagem"
                >
                  <option value="auto">Auto</option>
                  <option value="hd">HD</option>
                  <option value="manual">Manual</option>
                </select>
              </div>

              {(qualityMode === 'auto' || qualityMode === 'manual') && (
                <div ref={qualitySettingsRef} className="relative">
                  <button
                    type="button"
                    className="inline-flex items-center justify-center px-2 py-0.5 rounded bg-surface border border-border text-muted-foreground hover:text-foreground"
                    onClick={() => setQualitySettingsOpen((open) => !open)}
                    aria-expanded={qualitySettingsOpen}
                    aria-haspopup="dialog"
                    title={
                      qualityMode === 'auto'
                        ? 'Ajustes do modo Auto (teto máximo de banda opcional e fallback de imagem)'
                        : 'Ajustes finos de imagem (compressão, FPS, banda e fallback)'
                    }
                    aria-label="Ajustes finos de imagem"
                  >
                    <Icon name="settings" className="h-3.5 w-3.5" aria-hidden />
                  </button>
                  {qualitySettingsOpen && (
                    <div
                      role="dialog"
                      aria-label={
                        qualityMode === 'auto'
                          ? 'Ajustes do modo Auto'
                          : 'Ajustes finos de imagem (compressão, FPS, banda e fallback)'
                      }
                      className="absolute right-0 top-full z-50 mt-1 w-64 space-y-2 rounded border border-border bg-surface p-2 text-xs shadow-lg"
                    >
                      {qualityMode === 'auto' && (
                        <label className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 text-muted-foreground">
                            <Icon name="speed" className="h-3.5 w-3.5" aria-hidden /> Teto banda (Auto)
                          </span>
                          <select
                            className="w-28 bg-surface border border-border rounded px-1 py-0.5 text-xs text-foreground cursor-pointer hover:border-border-strong disabled:opacity-50"
                            value={autoBandwidthCapKbps}
                            disabled={bandwidthChanging || connectingTab === 'screen'}
                            onChange={(e) => {
                              const nextCap = Number(e.target.value);
                              void applyBandwidthMode('auto', undefined, nextCap).catch(() => {});
                            }}
                            title="Teto máximo opcional dentro do modo Auto (não desativa a adaptação 10–90%)"
                            aria-label="Teto máximo de banda no modo Auto"
                          >
                            {AUTO_BANDWIDTH_CAP_OPTIONS.map((opt) => (
                              <option key={opt.kbps} value={opt.kbps}>{opt.label}</option>
                            ))}
                          </select>
                        </label>
                      )}

                      {qualityMode === 'manual' && (
                        <>
                          <label className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 text-muted-foreground">
                              <Icon name="image" className="h-3.5 w-3.5" aria-hidden /> Compressão
                            </span>
                            <select
                              className="w-28 bg-surface border border-border rounded px-1 py-0.5 text-xs text-foreground cursor-pointer hover:border-border-strong disabled:opacity-50"
                              value={liveImageQuality ?? ''}
                              disabled={qualityChanging}
                              onChange={(e) => { void handleImageQualityChange(Number(e.target.value)); }}
                              title="Qualidade da imagem (compressão)"
                            >
                              {liveImageQuality === null && (
                                <option value="" disabled>Perfil</option>
                              )}
                              {IMAGE_QUALITY_PRESETS.map((iq) => (
                                <option key={iq.value} value={iq.value}>{iq.label}</option>
                              ))}
                            </select>
                          </label>

                          <label className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 text-muted-foreground">
                              <Icon name="speed" className="h-3.5 w-3.5" aria-hidden /> FPS
                            </span>
                            <select
                              className="w-28 bg-surface border border-border rounded px-1 py-0.5 text-xs text-foreground cursor-pointer hover:border-border-strong disabled:opacity-50"
                              value={liveMaxFps}
                              disabled={qualityChanging}
                              onChange={(e) => { void handleFpsChange(Number(e.target.value)); }}
                              title="Taxa máxima de quadros por segundo"
                            >
                              {FPS_PRESETS.map((f) => (
                                <option key={f.value} value={f.value}>{f.label} FPS</option>
                              ))}
                            </select>
                          </label>

                          <label className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 text-muted-foreground">
                              <Icon name="speed" className="h-3.5 w-3.5" aria-hidden /> Banda
                            </span>
                            <select
                              className="w-28 bg-surface border border-border rounded px-1 py-0.5 text-xs text-foreground cursor-pointer hover:border-border-strong disabled:opacity-50"
                              value={bandwidthPresetId}
                              disabled={bandwidthChanging || connectingTab === 'screen'}
                              onChange={(e) => {
                                void applyBandwidthMode('manual', e.target.value).catch(() => {});
                              }}
                              title="Limite de banda do stream no modo Manual"
                            >
                              {(bandwidthPolicy?.manualPresets ?? BANDWIDTH_PRESETS_FALLBACK).map((preset) => (
                                <option key={preset.id} value={preset.id}>{preset.label}</option>
                              ))}
                            </select>
                          </label>
                        </>
                      )}

                      <div className="border-t border-border/60 pt-2">
                        <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                          Avançado
                        </p>
                        <label className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 text-muted-foreground">
                            <Icon name="movie" className="h-3.5 w-3.5" aria-hidden /> Fallback de imagem
                          </span>
                          <select
                            className="w-28 bg-surface border border-border rounded px-1 py-0.5 text-xs text-foreground cursor-pointer hover:border-border-strong disabled:opacity-50"
                            value={liveCodec}
                            disabled={qualityChanging}
                            onChange={(e) => { void handleCodecChange(e.target.value as NonNullable<ChangeQualityRequest['codec']>); }}
                            title="Codec do fallback quando o vídeo RTP não está ativo (não desativa o modo Auto)"
                            aria-label="Fallback de imagem"
                          >
                            {CODECS.map((c) => (
                              <option key={c.value} value={c.value}>{c.label}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center gap-0.5">
                <Icon name="desktop_windows" className="mr-1 h-3.5 w-3.5 text-muted" aria-hidden />
                <select
                  className="max-w-[11rem] bg-surface border border-border rounded px-1 py-0.5 text-xs text-foreground cursor-pointer hover:border-border-strong disabled:opacity-50"
                  value={monitorIndex}
                  disabled={monitorChanging}
                  onChange={(e) => { void handleMonitorChange(Number(e.target.value)); }}
                  title="Monitor capturado (0 = primário). Quando conectado, trocar reinicia a sessão de tela."
                  aria-label="Monitor capturado"
                >
                  {monitors.length > 0 ? (
                    monitors.map((m) => (
                      <option key={m.index} value={m.index}>
                        {m.isPrimary ? 'Monitor 1 (primário)' : `Monitor ${m.index + 1}`} — {m.width}x{m.height}
                      </option>
                    ))
                  ) : (
                    <option value={0}>Monitor 1 (primário)</option>
                  )}
                </select>
              </div>
            </>
          )}

          {/* Tipo de acesso remoto + indicador de transporte formam UM grupo:
              respondem "o quê" (Tela/Terminal/...) e "por onde" (WebRTC/NATS) da
              MESMA sessão. Ficam travados lado a lado — inclusive quando a barra
              quebra em 2 linhas em janelas estreitas — e os controles só-da-tela
              (qualidade/monitor) não se intrometem entre eles. O ponto no seletor
              indica que a aba já tem sessão ativa. */}
          <div className="hidden items-center gap-2 lg:flex">
            <div className="flex items-center gap-0.5">
              <Icon name={TAB_ICONS[activeTab]} className="mr-1 h-3.5 w-3.5 text-muted" aria-hidden />
              <select
                className="bg-surface border border-border rounded px-1 py-0.5 text-xs text-foreground cursor-pointer hover:border-border-strong"
                value={tabs.some((t) => t.key === activeTab) ? activeTab : (tabs[0]?.key ?? 'screen')}
                onChange={(e) => setActiveTab(e.target.value as Tab)}
                title="Seção do acesso remoto"
                aria-label="Seção do acesso remoto"
              >
                {tabs.map((tab) => {
                  const connected = tab.key === 'processes' || tab.key === 'services'
                    ? !!processSession
                    : !!sessions[tab.key];
                  return (
                    <option key={tab.key} value={tab.key}>
                      {tab.label}{connected ? ' ●' : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            {/* Indicador do transporte: WebRTC (direto) vs NATS (relayado) vs
                fallback. Fica no cabeçalho porque a pergunta "por onde esta
                sessão está passando?" vale para TODAS as abas, não só a de tela. */}
            <TransportBadge info={transportByTab[activeTab] ?? null} />
          </div>

          <span className="mx-0.5 h-4 w-px bg-border" />
          <Button variant="danger" size="sm" onClick={handleStop} title="Encerra todas as sessões ativas e fecha esta janela">Fechar</Button>
          <ThemeToggle />
        </div>
      </div>


      {/* min-h-0: sem ele, o flex-1 não encolhe abaixo do conteúdo (canvas) e o
          viewer calcula o fit com uma altura maior que a viewport — ao reduzir a
          ALTURA da janela a tela remota não redimensionava. */}
      <div className="relative flex-1 min-h-0 overflow-hidden">
        {livenessFailure[activeTab] && (
          <div data-testid="liveness-placeholder" className="absolute inset-0 z-40 flex items-center justify-center bg-background/95 p-6">
            <Card className="max-w-md p-6 text-center">
              <p className="mb-1 text-sm font-semibold">Não foi possível manter a sessão remota</p>
              <p className="mb-4 text-xs text-muted-foreground">
                O agente pode estar offline ou a sessão foi encerrada ({livenessFailure[activeTab]}). Verifique se o computador remoto está ligado e tente reconectar.
              </p>
              <Button
                size="sm"
                onClick={() => {
                  setLivenessFailure((prev) => {
                    const next = { ...prev };
                    delete next[activeTab];
                    return next;
                  });
                  livenessAttemptsRef.current[activeTab] = 0;
                  void startTabSession(activeTab);
                }}
              >
                Reconectar
              </Button>
            </Card>
          </div>
        )}
        {screenSession ? (
          <div
            ref={screenContainerRef}
            className="h-full min-h-0 flex-col"
            style={{ display: activeTab === 'screen' ? 'flex' : 'none' }}
          >
            <div className="flex-1 min-h-0">
              <RemoteScreenViewer
                key={`screen-${screenSession.sessionId}-${reconnectKeys.screen ?? 0}`}
                natsSubject={screenSession.natsSubject}
                sessionId={screenSession.sessionId}
                natsUrl={screenSession.natsUrl}
                jwt={screenSession.jwt}
                nkeySeed={screenSession.nkeySeed}
                quality={liveQuality}
                codec={liveCodec}
                webrtc={screenSession.webrtc}
                onError={(msg) => setErrorMsg(msg)}
                onLatency={() => {}}
                onMonitors={(mons) => setMonitors(mons)}
                onSessionEnded={(reason) => {
                  // Sessão caiu: o agent libera o bloqueio no Stop — o
                  // indicador do rodapé volta a destravado.
                  setInputLockState(null);
                  setAnnotating(false);
                  setErrorMsg(`Sessão encerrada: ${reason}`);
                }}
                onReconnect={() => {
                  void handleReconnect('screen');
                }}
                onInputLockStateChange={setInputLockState}
                annotating={annotating}
                onAnnotatingChange={setAnnotating}
                ref={screenViewerRef}
                scale={screenScale}
                isFullscreen={screenFullscreen}
                onToggleFullscreen={toggleScreenFullscreen}
                cursorMode={cursorMode}
                active={activeTab === 'screen'}
              />
            </div>
          </div>
        ) : activeTab === 'screen' ? (
          <ConnectPlaceholder
            label="Tela"
            icon={TAB_ICONS.screen}
            connecting={connectingTab === 'screen'}
            onConnect={() => startTabSession('screen')}
            conflict={sessionConflict}
            onForce={() => startTabSession('screen', true)}
          />
        ) : null}

        {/* Terminal mantido MONTADO quando a aba não está ativa (apenas oculto):
            a sessão e o buffer do xterm sobrevivem à troca de aba. Antes, cada
            volta remontava o viewer, reconectava e o agente reenviava o anel de
            replay inteiro (até 512 KB) — o terminal "piscava" e perdia o
            scrollback local. */}
        {sessions.terminal && (
          <div
            className="h-full flex-col"
            style={{ display: activeTab === 'terminal' ? 'flex' : 'none' }}
          >
            {runAsWarningMsg && (
              <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-warning/15 border-b border-warning/30 text-warning text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Icon name="warning" className="text-sm shrink-0" />
                  <span className="truncate">{runAsWarningMsg}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setRunAsWarningMsg(null)}
                  className="text-warning/80 hover:text-warning shrink-0 px-1"
                  title="Dispensar aviso"
                >
                  ✕
                </button>
              </div>
            )}
            <div className="flex-1 min-h-0">
              <RemoteTerminal
                  key={`terminal-${sessions.terminal.sessionId}`}
                  handleRef={terminalHandleRef}
                  sessionId={sessions.terminal.sessionId}
                  agentId={agentId}
                  natsSubject={sessions.terminal.natsSubject}
                  natsUrl={sessions.terminal.natsUrl}
                  jwt={sessions.terminal.jwt}
                  webrtc={sessions.terminal.webrtc}
                  onStatus={setTerminalStatus}
                  onShells={(shells) => setAvailableShells(shells)}
                  // Reconexão automática do WebSocket: busca credencial nova
                  // (o JWT do viewer tem TTL próprio) em vez de reusar a antiga.
                  getFreshCredentials={() =>
                    remoteSessionsApi
                      .getSessionCredentials(agentId, sessions.terminal!.sessionId)
                      .then((creds) => creds.jwt)
                  }
                  // Reconexão imperativa: incrementa o token em vez de trocar a
                  // `key` — o viewer NÃO é remontado, então o scrollback do
                  // xterm e o lastSeq (replay incremental) são preservados.
                  reconnectToken={reconnectKeys.terminal ?? 0}
                  // Aba inativa: o viewer refaz o fit/repaint ao voltar.
                  isVisible={activeTab === 'terminal'}
                />
            </div>
          </div>
        )}

        {activeTab === 'terminal' && !sessions.terminal && (
          <ConnectPlaceholder
            label="Terminal"
            icon={TAB_ICONS.terminal}
            connecting={connectingTab === 'terminal'}
            onConnect={() => startTabSession('terminal')}
            conflict={sessionConflict}
            onForce={() => startTabSession('terminal', true)}
          />
        )}

        {activeTab === 'files' && (
          sessions.files ? (
            <div className="h-full flex flex-col min-h-0">
              <div className="flex-1 min-h-0">
                <RemoteFiles
                  key={`files-${sessions.files.sessionId}-${reconnectKeys.files ?? 0}`}
                  sessionId={sessions.files.sessionId}
                  agentId={agentId}
                  natsSubject={sessions.files.natsSubject}
                  natsUrl={sessions.files.natsUrl}
                  jwt={sessions.files.jwt}
                  nkeySeed={sessions.files.nkeySeed}
                  webrtc={sessions.files.webrtc}
                  isLinux={isLinux}
                  // Renovação do JWT NATS escopado em sessões longas (mesmo
                  // padrão do Terminal): o hook refaz o fetch de credenciais.
                  getFreshCredentials={() =>
                    remoteSessionsApi
                      .getSessionCredentials(agentId, sessions.files!.sessionId)
                      .then((creds) => creds.jwt)
                  }
                />
              </div>
            </div>
          ) : (
            <ConnectPlaceholder
              label="Arquivos"
              icon={TAB_ICONS.files}
              connecting={connectingTab === 'files'}
              onConnect={() => startTabSession('files')}
              conflict={sessionConflict}
              onForce={() => startTabSession('files', true)}
            />
          )
        )}

        {activeTab === 'processes' && (
          processSession ? (
            <div className="h-full flex flex-col min-h-0">
              <div className="flex-1 min-h-0">
                <RemoteProcesses
                  key={`processes-${processSession.sessionId}-${reconnectKeys.processes ?? 0}`}
                  sessionId={processSession.sessionId}
                  agentId={agentId}
                  natsSubject={processSession.natsSubject}
                  natsUrl={processSession.natsUrl}
                  jwt={processSession.jwt}
                  webrtc={processSession.webrtc}
                  nkeySeed={processSession.nkeySeed}
                  isLinux={isLinux}
                  getFreshCredentials={() =>
                    remoteSessionsApi
                      .getSessionCredentials(agentId, processSession.sessionId)
                      .then((creds) => creds.jwt)
                  }
                />
              </div>
            </div>
          ) : (
            <ConnectPlaceholder
              label="Processos"
              icon={TAB_ICONS.processes}
              connecting={connectingTab === 'processes'}
              onConnect={() => startTabSession('processes')}
              conflict={sessionConflict}
              onForce={() => startTabSession('processes', true)}
            />
          )
        )}

        {registrySession && canShowWindowsOnlyTabs && (
          <div className={activeTab === 'registry' ? 'h-full flex flex-col min-h-0' : 'hidden'}>
            <div className="flex-1 min-h-0">
              <RegistryPanel
                key={`registry-${registrySession.sessionId}-${reconnectKeys.registry ?? 0}`}
                natsSubject={registrySession.natsSubject}
                natsUrl={registrySession.natsUrl}
                jwt={registrySession.jwt}
                nkeySeed={registrySession.nkeySeed}
                getFreshCredentials={() =>
                  remoteSessionsApi
                    .getSessionCredentials(agentId, registrySession.sessionId)
                    .then((creds) => creds.jwt)
                }
                isVisible={activeTab === 'registry'}
              />
            </div>
          </div>
        )}

        {activeTab === 'registry' && !registrySession && canShowWindowsOnlyTabs && (
          <ConnectPlaceholder
            label="Registro"
            icon={TAB_ICONS.registry}
            connecting={connectingTab === 'registry'}
            onConnect={() => startTabSession('registry')}
            conflict={sessionConflict}
            onForce={() => startTabSession('registry', true)}
          />
        )}

        {!agentMetadataLoaded && (activeTab === 'rdp' || activeTab === 'registry') && (
          <div className="flex h-full items-center justify-center p-6 text-sm text-muted">
            Identificando sistema operacional do agente...
          </div>
        )}

        {activeTab === 'services' && (
          processSession ? (
            <div className="h-full flex flex-col min-h-0">
              <div className="flex-1 min-h-0">
                <RemoteServices
                  key={`services-${processSession.sessionId}-${reconnectKeys.services ?? 0}`}
                  sessionId={processSession.sessionId}
                  agentId={agentId}
                  natsSubject={processSession.natsSubject}
                  natsUrl={processSession.natsUrl}
                  jwt={processSession.jwt}
                  webrtc={processSession.webrtc}
                  nkeySeed={processSession.nkeySeed}
                  isLinux={isLinux}
                  getFreshCredentials={() =>
                    remoteSessionsApi
                      .getSessionCredentials(agentId, processSession.sessionId)
                      .then((creds) => creds.jwt)
                  }
                />
              </div>
            </div>
          ) : (
            <ConnectPlaceholder
              label="Serviços"
              icon={TAB_ICONS.services}
              connecting={connectingTab === 'services'}
              onConnect={() => startTabSession('services')}
              conflict={sessionConflict}
              onForce={() => startTabSession('services', true)}
            />
          )
        )}

        {activeTab === 'proxy' && (
          sessions.proxy ? (
            <div className="h-full flex flex-col min-h-0">
              <div className="flex-1 min-h-0">
                <RemoteProxy
                  sessionId={sessions.proxy.sessionId}
                  agentId={agentId}
                  natsSubject={sessions.proxy.natsSubject}
                  natsUrl={sessions.proxy.natsUrl}
                  jwt={sessions.proxy.jwt}
                  nkeySeed={sessions.proxy.nkeySeed}
                  getFreshCredentials={() =>
                    remoteSessionsApi
                      .getSessionCredentials(agentId, sessions.proxy!.sessionId)
                      .then((creds) => creds.jwt)
                  }
                  destinations={proxyDestinations}
                />
              </div>
            </div>
          ) : (
            <ConnectPlaceholder
              label="Proxy"
              icon={TAB_ICONS.proxy}
              connecting={connectingTab === 'proxy'}
              onConnect={() => startTabSession('proxy')}
              conflict={sessionConflict}
              onForce={() => startTabSession('proxy', true)}
            />
          )
        )}

        {activeTab === 'rdp' && canShowWindowsOnlyTabs && (
          sessions.rdp ? (
            <div className="h-full flex flex-col min-h-0">
              <div className="flex-1 min-h-0">
                <RemoteRdp
                  key={`rdp-${sessions.rdp.sessionId}-${reconnectKeys.rdp ?? 0}`}
                  sessionId={sessions.rdp.sessionId}
                  agentId={agentId}
                  natsSubject={sessions.rdp.natsSubject}
                  natsUrl={sessions.rdp.natsUrl}
                  jwt={sessions.rdp.jwt}
                  nkeySeed={sessions.rdp.nkeySeed}
                  webrtc={sessions.rdp.webrtc}
                  getFreshCredentials={() =>
                    remoteSessionsApi
                      .getSessionCredentials(agentId, sessions.rdp!.sessionId)
                      .then((creds) => creds.jwt)
                  }
                  ref={rdpViewerRef}
                  onFullscreenChange={setRdpFullscreen}
                  onDesktopResize={(w, h) => setRdpDesktopRes({ width: w, height: h })}
                  onClipboardState={setRdpClipboardNote}
                  onIronStatus={setRdpIronStatus}
                />
              </div>
            </div>
          ) : (
            <ConnectPlaceholder
              label="RDP"
              icon={TAB_ICONS.rdp}
              connecting={connectingTab === 'rdp'}
              onConnect={() => startTabSession('rdp')}
              conflict={sessionConflict}
              onForce={() => startTabSession('rdp', true)}
            />
          )
        )}
      </div>

      {/* Barra de rodapé unificada (desktop) — Reconectar/Encerrar da aba ativa + gravação */}
      <div className={`hidden items-center gap-2 px-2 py-1.5 bg-surface border-t border-border text-xs lg:flex ${screenFullscreen && activeTab === 'screen' && screenSession ? '!hidden' : ''}`}>
        {/* Mesmo sem sessão ativa, se houver conflito (sessão presa no agent) o
            botão "Forçar conexão" permanece acessível para sobrepor. */}
        {activeSession && (
          <>
            <button
              className="inline-flex items-center justify-center px-2 py-1 bg-surface-hover hover:bg-border text-foreground rounded"
              onClick={() => handleReconnect(activeTab)}
              title={`Reconectar a sessão de ${activeTab}`}
              aria-label={`Reconectar a sessão de ${activeTab}`}
            >
              <Icon name="refresh" className="h-3.5 w-3.5" aria-hidden />
            </button>
            <button
              className="inline-flex items-center justify-center px-2 py-1 bg-danger/70 hover:bg-danger text-white rounded"
              onClick={() => stopTabSession(activeTab)}
              title={`Encerrar a sessão de ${activeTab}`}
              aria-label={`Encerrar a sessão de ${activeTab}`}
            >
              <Icon name="power_settings_new" className="h-3.5 w-3.5" aria-hidden />
            </button>
            <span className="mx-1 h-4 w-px bg-border" />
          </>
        )}
        {/* Controles da aba RDP — MESMA posição e padrão da aba Tela: teclas
            especiais (componente compartilhado) e tela cheia no rodapé, não em
            uma barra própria do viewer. */}
        {activeTab === 'rdp' && sessions.rdp && (
          <>
            <SpecialKeysMenu
              direction="up"
              disabled={!rdpConnected}
              onSelect={(id) => rdpViewerRef.current?.sendSpecialKey(id)}
            />
            <button
              type="button"
              className="px-2 py-1 bg-surface-hover hover:bg-border text-foreground rounded disabled:opacity-40"
              onClick={() => rdpViewerRef.current?.toggleFullscreen()}
              disabled={!rdpConnected}
              aria-pressed={rdpFullscreen}
              title={rdpFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
            >
              {rdpFullscreen ? '⤢ Sair' : '⛶ Tela cheia'}
            </button>
            <span className="mx-1 h-4 w-px bg-border" />
          </>
        )}

        {/* Controles específicos da aba Terminal: select de shell + status */}
        {activeTab === 'terminal' && sessions.terminal && (
          <>
            <span className="text-muted-foreground">Console</span>
            <select
              value={shell}
              disabled={shellSwitching}
              onChange={(e) => {
                const nextShell = e.target.value;
                if (terminalRunAsRef.current === 'custom') {
                  setPendingCustomShell(nextShell);
                  setCustomUserModalOpen(true);
                  return;
                }
                void handleSwitchShell(nextShell);
              }}
              className="bg-surface border border-border rounded px-1 py-0.5 text-foreground text-xs disabled:opacity-50"
            >
              {/* Shells reportados pelo agent via term.ready; fallback estático */}
              {(availableShells.length > 0 ? availableShells : (isLinux ? ['bash', 'sh'] : ['powershell', 'cmd'])).map((s) => (
                <option key={s} value={s}>
                  {s.startsWith('wsl:') ? s.replace('wsl:', 'WSL: ') : s === 'powershell' ? 'PowerShell' : s === 'cmd' ? 'CMD' : s}
                </option>
              ))}
            </select>
            {!isLinux && (
              <select
                value={terminalRunAs}
                disabled={shellSwitching}
                onChange={(e) => {
                  const next = e.target.value as TerminalRunAs;
                  if (next === 'custom') {
                    setCustomUserModalOpen(true);
                    return;
                  }
                  if (next === terminalRunAsRef.current) return;
                  setTerminalRunAs(next);
                  // Console ativo: reinicia com a nova identidade (mesmo shell).
                  if (sessions.terminal && !shellSwitching) void handleSwitchShell(shell, next);
                }}
                className="bg-surface border border-border rounded px-1 py-0.5 text-foreground text-xs disabled:opacity-50"
                title="Identidade do console: Usuário | Usuário (Admin) | SYSTEM | Outro usuário"
              >
                <option value="user">Usuário</option>
                <option value="admin">Usuário (Admin)</option>
                <option value="system">SYSTEM</option>
                <option value="custom">Outro usuário…</option>
              </select>
            )}
            {!isLinux && terminalRunAs === 'custom' && (
              <button
                type="button"
                disabled={shellSwitching}
                onClick={() => setCustomUserModalOpen(true)}
                className="text-[11px] px-1.5 py-0.5 rounded border border-border bg-surface hover:bg-surface-hover text-foreground disabled:opacity-50"
                title="Trocar credenciais do usuário conectado"
              >
                Trocar usuário
              </button>
            )}
            {terminalStatus.ready && terminalStatus.elevated && (terminalStatus.runAs === 'admin' || terminalStatus.runAs === 'custom') && (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-warning/15 text-warning border border-warning/30 text-[11px] font-medium"
                title={terminalStatus.identity ? `Elevado como ${terminalStatus.identity}` : 'Executando como Administrador'}
              >
                <Icon name="shield" className="text-xs" />
                Admin
              </span>
            )}
            {terminalStatus.ready && terminalStatus.runAs === 'system' && (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-primary/15 text-primary border border-primary/30 text-[11px] font-medium"
                title={terminalStatus.identity || (isLinux ? 'root' : 'NT AUTHORITY\\SYSTEM')}
              >
                {isLinux ? 'root' : 'SYSTEM'}
              </span>
            )}
            {shellSwitching && <span className="text-muted">trocar shell…</span>}
            {(() => {
              // Verde só com o shell PRONTO (term.ready). NATS conectado sem
              // ready = "Preparando console…" (a escada do ConPTY pode levar
              // ~1,5 s em máquinas com AV). Antes o operador via "Conectado"
              // com a tela vazia durante toda a espera.
              const ready = terminalStatus.ready;
              const connecting = terminalStatus.natsConnected && !ready;
              const cls = ready ? 'text-success' : connecting ? 'text-warning' : 'text-danger';
              const dot = ready ? 'bg-success' : connecting ? 'bg-warning' : 'bg-danger';
              const label = ready ? 'Conectado' : connecting ? 'Preparando console…' : 'Desconectado';
              const title = [
                terminalStatus.backend ? `backend=${terminalStatus.backend}` : '',
                terminalStatus.shellKind ? `shell=${terminalStatus.shellKind}` : '',
                typeof terminalStatus.startupMs === 'number' ? `startup=${terminalStatus.startupMs}ms` : '',
              ].filter(Boolean).join(' · ');
              return (
                <span className={`inline-flex items-center gap-1 ${cls}`} title={title || undefined}>
                  <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
                  {label}
                </span>
              );
            })()}
            <span className="mx-1 h-4 w-px bg-border" />
          </>
        )}
        {screenSession && (
          <RecordingControls
            agentId={agentId}
            sessionId={screenSession.sessionId}
            onError={(msg) => setErrorMsg(msg)}
          />
        )}
        {/* Controles de escala/fullscreen da tela (aba Tela) */}
        {activeTab === 'screen' && screenSession && (
          <>
            <span className="mx-1 h-4 w-px bg-border" />
            <label className="inline-flex items-center gap-1 text-muted-foreground">
              <span title="Modo do cursor na tela">🖱</span>
              <select
                value={cursorMode}
                onChange={(e) => setCursorMode(e.target.value as 'remote' | 'local' | 'both')}
                className="bg-surface border border-border rounded px-1 py-0.5 text-foreground text-xs"
                title="Modo do cursor (Local = cursor do navegador; Remoto = cursor da máquina remota)"
              >
                <option value="local">Local</option>
                <option value="remote">Remoto</option>
                <option value="both">Ambos</option>
              </select>
            </label>
            <button
              className="px-2 py-1 bg-surface-hover hover:bg-border text-foreground rounded"
              onClick={() => setScreenScale((s) => (s === 'fit' ? '100%' : 'fit'))}
              title={screenScale === 'fit' ? 'Escala: Fit (clique para 1:1)' : 'Escala: 1:1 (clique para Fit)'}
              aria-label={screenScale === 'fit' ? 'Escala Fit; alternar para 1:1' : 'Escala 1:1; alternar para Fit'}
            >
              {screenScale === 'fit' ? '⊡' : '1:1'}
            </button>
            <button
              className="px-2 py-1 bg-surface-hover hover:bg-border text-foreground rounded"
              onClick={toggleScreenFullscreen}
              title="Tela cheia imersiva (Ctrl+F)"
              aria-label="Alternar tela cheia imersiva"
            >
              {screenFullscreen ? '⤢' : '⛶'}
            </button>

          </>
        )}

        {/* Grupo direito do rodapé: entrada (Teclas / Bloquear) + Chat.
            Antes Teclas/Bloquear ficavam à esquerda, longe do Chat e no meio
            dos controles da tela; agora ficam juntos e ancorados à direita. */}
        <div className="ml-auto flex items-center gap-2">
          {activeTab === 'screen' && screenSession && (
            <>
            <span className="mx-1 h-4 w-px bg-border" />
            {/* Bloqueio da entrada da MÁQUINA REMOTA (KVM lock). O indicador
                reflete o estado autoritativo do agent; destrava sozinho se a
                sessão cair (lease/teardown no agent). */}
            <div ref={lockMenuRef} className="relative">
              <button
                className={`px-2 py-1 rounded ${
                  inputLockState?.locked
                    ? 'bg-danger/80 hover:bg-danger text-white'
                    : 'bg-surface-hover hover:bg-border text-foreground'
                }`}
                onClick={() => {
                  if (inputLockState?.locked) {
                    screenViewerRef.current?.setInputLock(false);
                    setLockConfirmOpen(false);
                    return;
                  }
                  setLockConfirmOpen((open) => !open);
                }}
                aria-expanded={inputLockState?.locked ? undefined : lockConfirmOpen}
                aria-haspopup="dialog"
                aria-label={inputLockButtonLabel(inputLockState)}
                title={inputLockButtonTitle(inputLockState)}
              >
                <Icon
                  name={inputLockState?.locked ? 'lock_open' : 'lock'}
                  className="h-3.5 w-3.5"
                  aria-hidden
                />
              </button>
              {lockConfirmOpen && !inputLockState?.locked && (
                <div
                  role="dialog"
                  aria-label="Confirmar bloqueio de entrada"
                  className="absolute bottom-full right-0 z-30 mb-1 w-64 rounded border border-border bg-surface p-2 text-xs shadow-lg"
                >
                  <p className="mb-1.5 text-foreground">
                    Travar o teclado e o mouse da <strong>máquina remota</strong>?
                  </p>
                  <p className="mb-2 text-muted-foreground">
                    O usuário local não poderá interferir. Você continua
                    controlando; a entrada é liberada sozinha se a sessão cair ou
                    o viewer parar de responder.
                  </p>
                  <div className="flex justify-end gap-1">
                    <button
                      className="px-2 py-1 bg-surface-hover hover:bg-border text-foreground rounded"
                      onClick={() => setLockConfirmOpen(false)}
                    >
                      Cancelar
                    </button>
                    <button
                      className="px-2 py-1 bg-danger/80 hover:bg-danger text-white rounded"
                      onClick={() => {
                        setLockConfirmOpen(false);
                        screenViewerRef.current?.setInputLock(true);
                      }}
                    >
                      Travar entrada
                    </button>
                  </div>
                </div>
              )}
            </div>
            {/* Teclas especiais: combinações que o SO LOCAL interceptaria se
                fossem digitadas (Ctrl+Alt+Del, Win+L, Alt+Tab, tecla Win...).
                Componente COMPARTILHADO com o viewer RDP.
                key={activeTab} fecha o menu ao trocar de aba. */}
            <SpecialKeysMenu
              key={activeTab}
              direction="up"
              onSelect={(id) => screenViewerRef.current?.sendSpecialKey(id)}
            />
            <button
              type="button"
              onClick={() => setAnnotating((v) => !v)}
              aria-pressed={annotating}
              title={
                annotating
                  ? 'Sair do modo de anotação (Esc)'
                  : 'Desenhar anotações e usar lupa na tela do usuário remoto'
              }
              aria-label={annotating ? 'Desenhando' : 'Desenhar'}
              className={`inline-flex items-center px-2 py-1 rounded transition-colors ${
                annotating
                  ? 'bg-primary text-primary-foreground font-medium'
                  : 'bg-surface-hover hover:bg-border text-foreground'
              }`}
            >
              <Icon name="edit" className="h-3.5 w-3.5" aria-hidden />
            </button>
            </>
          )}
          {/* Indicadores da aba RDP: resolução REAL (lida do IronRDP) e estado
              da área de transferência. Ficam à direita, junto do chat. */}
          {activeTab === 'rdp' && sessions.rdp && (
            <>
              <span className="flex-1" />
              {rdpConnected && rdpDesktopRes && (
                <span
                  className="text-muted-foreground font-mono"
                  title="Resolução atual da área de trabalho remota (fonte: cliente RDP)"
                >
                  {rdpDesktopRes.width}×{rdpDesktopRes.height}
                </span>
              )}
              {rdpConnected && (
                rdpClipboardNote
                  ? (
                    // O aviso precisa ser ACIONÁVEL: o prompt de permissão do
                    // navegador só aparece dentro de um gesto do usuário, então
                    // sem este botão não havia como liberar a área de
                    // transferência — só restava ler a mensagem.
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-warning/20 text-warning hover:bg-warning/30 transition-colors"
                      onClick={() => { void rdpViewerRef.current?.grantClipboard(); }}
                      title={rdpClipboardNote}
                    >
                      <Icon name="lock_open" className="h-3.5 w-3.5" aria-hidden />
                      <span>Permitir área de transferência</span>
                    </button>
                  )
                  : <span className="text-muted-foreground" title="Copiar no Windows remoto e colar no seu PC, e vice-versa">Área de transferência sincronizada</span>
              )}
            </>
          )}
          {agentId && !isHeadlessLinux && (
            <button
              type="button"
              className="inline-flex items-center gap-1 px-2 py-1 bg-surface-hover hover:bg-border text-foreground rounded"
              onClick={handleOpenSupportChat}
              title="Abrir o chat de suporte com esta máquina"
              aria-label="Abrir o chat de suporte com esta máquina"
            >
              <Icon name="chat" className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Chat</span>
            </button>
          )}
        </div>
      </div>

      {/* Menu inferior contextual para dispositivos móveis (< lg) */}
      {!(screenFullscreen && activeTab === 'screen' && screenSession) && (
        <nav
          aria-label="Ações da sessão remota"
          className="border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden"
        >
          <div className="flex items-stretch justify-around px-1">
            {activeTab === 'screen' && screenSession ? (
              <>
                <button
                  type="button"
                  onClick={() => setMobileKeysOpen(true)}
                  className="flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium text-foreground hover:text-primary"
                >
                  <Icon name="key" className="h-5 w-5 shrink-0" />
                  <span className="truncate">Teclas</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMobileOptionsOpen(true)}
                  aria-expanded={mobileOptionsOpen}
                  className="flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium text-foreground hover:text-primary"
                >
                  <Icon name="tune" className="h-5 w-5 shrink-0" />
                  <span className="truncate">Opções</span>
                </button>
                {agentId && !isHeadlessLinux && (
                  <button
                    type="button"
                    onClick={handleOpenSupportChat}
                    className="flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium text-foreground hover:text-primary"
                  >
                    <Icon name="chat" className="h-5 w-5 shrink-0" />
                    <span className="truncate">Chat</span>
                  </button>
                )}
              </>
            ) : activeTab === 'rdp' && sessions.rdp ? (
              <>
                <button
                  type="button"
                  onClick={() => setMobileKeysOpen(true)}
                  className="flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium text-foreground hover:text-primary"
                >
                  <Icon name="key" className="h-5 w-5 shrink-0" />
                  <span className="truncate">Teclas</span>
                </button>
                <button
                  type="button"
                  onClick={() => { void rdpViewerRef.current?.grantClipboard(); }}
                  className="flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium text-foreground hover:text-primary"
                >
                  <Icon name="content_paste" className="h-5 w-5 shrink-0" />
                  <span className="truncate">Clipboard</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleReconnect('rdp')}
                  className="flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium text-foreground hover:text-primary"
                >
                  <Icon name="refresh" className="h-5 w-5 shrink-0" />
                  <span className="truncate">Reconectar</span>
                </button>
                {agentId && !isHeadlessLinux && (
                  <button
                    type="button"
                    onClick={handleOpenSupportChat}
                    className="flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium text-foreground hover:text-primary"
                  >
                    <Icon name="chat" className="h-5 w-5 shrink-0" />
                    <span className="truncate">Chat</span>
                  </button>
                )}
              </>
            ) : activeTab === 'terminal' && sessions.terminal ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    terminalHandleRef.current?.sendInput('\x03');
                    terminalHandleRef.current?.focus();
                  }}
                  className="flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium text-foreground hover:text-primary"
                >
                  <Icon name="cancel" className="h-5 w-5 shrink-0" />
                  <span className="truncate">Ctrl+C</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    terminalHandleRef.current?.sendInput('\t');
                    terminalHandleRef.current?.focus();
                  }}
                  className="flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium text-foreground hover:text-primary"
                >
                  <Icon name="arrow_forward" className="h-5 w-5 shrink-0" />
                  <span className="truncate">Tab</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    terminalHandleRef.current?.sendInput('\x1b[A');
                    terminalHandleRef.current?.focus();
                  }}
                  className="flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium text-foreground hover:text-primary"
                >
                  <Icon name="arrow_upward" className="h-5 w-5 shrink-0" />
                  <span className="truncate">Anterior</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    terminalHandleRef.current?.clear();
                    terminalHandleRef.current?.sendInput('\x0c');
                    terminalHandleRef.current?.focus();
                  }}
                  className="flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium text-foreground hover:text-primary"
                >
                  <Icon name="cleaning_services" className="h-5 w-5 shrink-0" />
                  <span className="truncate">Limpar</span>
                </button>
              </>
            ) : (
              <>
                {activeSession ? (
                  <button
                    type="button"
                    onClick={() => handleReconnect(activeTab)}
                    className="flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium text-foreground hover:text-primary"
                  >
                    <Icon name="refresh" className="h-5 w-5 shrink-0" />
                    <span className="truncate">Reconectar</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={connectingTab === activeTab}
                    onClick={() => { void startTabSession(activeTab); }}
                    className="flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium text-primary disabled:opacity-50"
                  >
                    <Icon name="bolt" className="h-5 w-5 shrink-0" />
                    <span className="truncate">Conectar</span>
                  </button>
                )}
                {agentId && !isHeadlessLinux && (
                  <button
                    type="button"
                    onClick={handleOpenSupportChat}
                    className="flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium text-foreground hover:text-primary"
                  >
                    <Icon name="chat" className="h-5 w-5 shrink-0" />
                    <span className="truncate">Chat</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleStop}
                  className="flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium text-danger"
                >
                  <Icon name="power_settings_new" className="h-5 w-5 shrink-0" />
                  <span className="truncate">Fechar</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setMobileTabsOpen(true)}
              aria-expanded={mobileTabsOpen}
              className="relative flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium text-primary"
            >
              <span className="relative inline-flex">
                <Icon name={TAB_ICONS[activeTab]} className="h-5 w-5 shrink-0" />
                {activeLivenessTabs.length > 0 && (
                  <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-success px-1 text-[10px] font-bold leading-none text-white">
                    {activeLivenessTabs.length}
                  </span>
                )}
              </span>
              <span className="truncate">Abas</span>
            </button>
          </div>
        </nav>
      )}

      {/* Bottom Sheet: Opções da sessão remota (mobile) */}
      {mobileSessionMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-overlay backdrop-blur-sm lg:hidden"
          onClick={(event) => {
            if (event.target === event.currentTarget) setMobileSessionMenuOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Opções da sessão"
            className="max-h-[85dvh] w-full overflow-y-auto rounded-t-2xl border-t border-border bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-foreground">Sessão remota</h2>
                {agentIdentity && (
                  <p className="truncate text-xs text-muted">
                    {agentIdentity.client || '—'} → {agentIdentity.site || '—'} →{' '}
                    <span className="font-medium text-foreground">{agentIdentity.hostname}</span>
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setMobileSessionMenuOpen(false)}
                aria-label="Fechar opções da sessão"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface-light hover:text-foreground"
              >
                <Icon name="close" className="h-5 w-5" />
              </button>
            </div>

            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface-light px-3 py-2.5">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  isActiveConnected ? 'bg-success/20 text-success' : 'bg-warning/20 text-warning'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${isActiveConnected ? 'bg-success' : 'bg-warning'}`} aria-hidden />
                {activeTabLabel} · {isActiveConnected ? 'Conectado' : 'Não conectado'}
              </span>
              <TransportBadge info={transportByTab[activeTab] ?? null} />
            </div>

            <div className="space-y-2">
              {activeLivenessTabs.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileSessionMenuOpen(false);
                    setLivenessPopoverOpen(true);
                  }}
                  className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-border bg-surface-light px-3 py-2 text-left text-xs font-medium text-foreground hover:bg-surface-hover"
                >
                  <span className="flex items-center gap-2.5">
                    <span className={`h-2 w-2 rounded-full ${livenessTone}`} aria-hidden />
                    <span>Sessões ativas ({activeLivenessTabs.length})</span>
                  </span>
                  {livenessTone !== 'bg-success' && (
                    <Icon name="warning" className="h-4 w-4 text-warning" aria-hidden />
                  )}
                </button>
              )}

              {activeTab === 'terminal' && sessions.terminal && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileSessionMenuOpen(false);
                    handleReconnect('terminal');
                  }}
                  className="flex min-h-11 w-full items-center gap-2.5 rounded-xl border border-border bg-surface-light px-3 py-2 text-left text-xs font-medium text-foreground hover:bg-surface-hover"
                >
                  <Icon name="refresh" className="h-4 w-4 text-muted-foreground" />
                  <span>Reconectar terminal</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  toggleThemeMode();
                  setMobileSessionMenuOpen(false);
                }}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-border bg-surface-light px-3 py-2 text-left text-xs font-medium text-foreground hover:bg-surface-hover"
              >
                <span className="flex items-center gap-2.5">
                  <Icon name={themeMode === 'dark' ? 'light_mode' : 'dark_mode'} className="h-4 w-4 text-muted-foreground" />
                  <span>{themeMode === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}</span>
                </span>
                <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                  {themeMode === 'dark' ? 'Escuro' : 'Claro'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMobileSessionMenuOpen(false);
                  handleStop();
                }}
                className="flex min-h-11 w-full items-center gap-2.5 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-left text-xs font-medium text-danger hover:bg-danger/20"
              >
                <Icon name="power_settings_new" className="h-4 w-4" />
                <span>Encerrar todas as sessões</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Sheet: Trocar aba da sessão remota */}
      {mobileTabsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-overlay backdrop-blur-sm lg:hidden"
          onClick={(event) => {
            if (event.target === event.currentTarget) setMobileTabsOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setMobileTabsOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Abas do acesso remoto"
            className="w-full rounded-t-2xl border-t border-border bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground">Ferramentas remotas</h2>
              <button
                type="button"
                onClick={() => setMobileTabsOpen(false)}
                aria-label="Fechar abas"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-muted hover:bg-surface-light hover:text-foreground"
              >
                <Icon name="close" className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-2">
              {tabs.map((tab) => {
                const connected =
                  tab.key === 'processes' || tab.key === 'services'
                    ? !!processSession
                    : !!sessions[tab.key];
                const isActive = activeTab === tab.key;
                return (
                  <div
                    key={tab.key}
                    className={`flex items-center gap-2 rounded-xl border p-1.5 transition-colors ${
                      isActive
                        ? 'border-primary bg-primary/15 text-primary'
                        : 'border-border bg-surface-light text-foreground'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab(tab.key);
                        setMobileTabsOpen(false);
                      }}
                      className="flex min-h-10 min-w-0 flex-1 items-center gap-2.5 px-2 text-left text-xs font-medium"
                    >
                      <Icon name={TAB_ICONS[tab.key]} className="h-4 w-4 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{tab.label}</span>
                      {connected && <span className="h-2 w-2 shrink-0 rounded-full bg-success" />}
                    </button>
                    {connected && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            handleReconnect(tab.key);
                            setMobileTabsOpen(false);
                          }}
                          aria-label={`Reconectar ${tab.label}`}
                          title={`Reconectar ${tab.label}`}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface text-foreground hover:bg-surface-hover"
                        >
                          <Icon name="refresh" className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void stopTabSession(tab.key);
                          }}
                          aria-label={`Encerrar ${tab.label}`}
                          title={`Encerrar ${tab.label}`}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-danger/30 bg-danger/10 text-danger hover:bg-danger/20"
                        >
                          <Icon name="power_settings_new" className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Bottom Sheet: Teclas especiais (Tela / RDP) */}
      {mobileKeysOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-overlay backdrop-blur-sm lg:hidden"
          onClick={(event) => {
            if (event.target === event.currentTarget) setMobileKeysOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setMobileKeysOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Teclas especiais"
            className="w-full rounded-t-2xl border-t border-border bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground">Teclas especiais</h2>
              <button
                type="button"
                onClick={() => setMobileKeysOpen(false)}
                aria-label="Fechar teclas especiais"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-muted hover:bg-surface-light hover:text-foreground"
              >
                <Icon name="close" className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'ctrl+alt+del', label: 'Ctrl+Alt+Del' },
                  { id: 'win', label: 'Win (Iniciar)' },
                  { id: 'alt+tab', label: 'Alt+Tab' },
                  { id: 'ctrl+shift+esc', label: 'Ger. Tarefas' },
                  { id: 'win+d', label: 'Win+D' },
                  { id: 'win+l', label: 'Win+L (Bloquear)' },
                  { id: 'alt+f4', label: 'Alt+F4' },
                  { id: 'win+r', label: 'Win+R (Executar)' },
                  { id: 'printscreen', label: 'Print Screen' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (activeTab === 'rdp') rdpViewerRef.current?.sendSpecialKey(item.id);
                    else screenViewerRef.current?.sendSpecialKey(item.id);
                    setMobileKeysOpen(false);
                  }}
                  className="flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-light px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Bottom Sheet: Opções de Tela (Monitor, Qualidade, Escala, Tela cheia, KVM Lock) */}
      {mobileOptionsOpen && activeTab === 'screen' && screenSession && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-overlay backdrop-blur-sm lg:hidden"
          onClick={(event) => {
            if (event.target === event.currentTarget) setMobileOptionsOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Opções da tela remota"
            className="max-h-[85dvh] w-full overflow-y-auto rounded-t-2xl border-t border-border bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground">Opções da tela remota</h2>
              <button
                type="button"
                onClick={() => setMobileOptionsOpen(false)}
                aria-label="Fechar opções"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-muted hover:bg-surface-light hover:text-foreground"
              >
                <Icon name="close" className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <p className="mb-1.5 text-xs font-medium text-muted">Qualidade da imagem</p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'auto', label: 'Auto' },
                      { id: 'hd', label: 'HD' },
                      { id: 'manual', label: 'Manual' },
                    ] as const
                  ).map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      disabled={qualityChanging || connectingTab === 'screen'}
                      onClick={() => {
                        void handleQualityModeChange(q.id);
                      }}
                      className={`min-h-11 rounded-xl border px-3 text-xs font-medium transition-colors disabled:opacity-50 ${
                        qualityMode === q.id
                          ? 'border-primary bg-primary/15 text-primary'
                          : 'border-border bg-surface-light text-foreground hover:bg-surface-hover'
                      }`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>

              {qualityMode === 'manual' && (
                <div className="space-y-2 rounded-xl border border-border bg-surface-light p-3">
                  <p className="text-xs font-medium text-muted">Ajustes finos</p>
                  <label className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-muted-foreground">Fallback de imagem</span>
                    <select
                      className="min-h-9 w-36 rounded-lg border border-border bg-surface px-2 text-xs text-foreground disabled:opacity-50"
                      value={liveCodec}
                      disabled={qualityChanging}
                      onChange={(e) => handleCodecChange(e.target.value as NonNullable<ChangeQualityRequest['codec']>)}
                    >
                      {CODECS.map((c) => (
                        <option key={c.value} value={c.value}>{c.label}</option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-muted-foreground">Compressão</span>
                    <select
                      className="min-h-9 w-36 rounded-lg border border-border bg-surface px-2 text-xs text-foreground disabled:opacity-50"
                      value={liveImageQuality ?? ''}
                      disabled={qualityChanging}
                      onChange={(e) => handleImageQualityChange(Number(e.target.value))}
                    >
                      {liveImageQuality === null && (
                        <option value="" disabled>Perfil</option>
                      )}
                      {IMAGE_QUALITY_PRESETS.map((iq) => (
                        <option key={iq.value} value={iq.value}>{iq.label}</option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-muted-foreground">FPS</span>
                    <select
                      className="min-h-9 w-36 rounded-lg border border-border bg-surface px-2 text-xs text-foreground disabled:opacity-50"
                      value={liveMaxFps}
                      disabled={qualityChanging}
                      onChange={(e) => handleFpsChange(Number(e.target.value))}
                    >
                      {FPS_PRESETS.map((f) => (
                        <option key={f.value} value={f.value}>{f.label} FPS</option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-muted-foreground">Banda</span>
                    <select
                      className="min-h-9 w-36 rounded-lg border border-border bg-surface px-2 text-xs text-foreground disabled:opacity-50"
                      value={bandwidthPresetId}
                      disabled={bandwidthChanging || connectingTab === 'screen'}
                      onChange={(e) => { void applyBandwidthMode('manual', e.target.value).catch(() => {}); }}
                    >
                      {(bandwidthPolicy?.manualPresets ?? BANDWIDTH_PRESETS_FALLBACK).map((preset) => (
                        <option key={preset.id} value={preset.id}>{preset.label}</option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              {monitors.length > 1 && (
                <div>
                  <p className="mb-1.5 text-xs font-medium text-muted">Monitor remoto</p>
                  <div className="grid grid-cols-2 gap-2">
                    {monitors.map((m) => (
                      <button
                        key={m.index}
                        type="button"
                        disabled={monitorChanging}
                        onClick={() => {
                          void handleMonitorChange(m.index);
                          setMobileOptionsOpen(false);
                        }}
                        className={`min-h-11 rounded-xl border px-3 text-xs font-medium transition-colors disabled:opacity-50 ${
                          monitorIndex === m.index
                            ? 'border-primary bg-primary/15 text-primary'
                            : 'border-border bg-surface-light text-foreground hover:bg-surface-hover'
                        }`}
                      >
                        Monitor {m.index + 1} ({m.width}×{m.height})
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setScreenScale((s) => (s === 'fit' ? '100%' : 'fit'));
                    setMobileOptionsOpen(false);
                  }}
                  className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-surface-light px-3 text-xs font-medium text-foreground hover:bg-surface-hover"
                >
                  <Icon name="open_with" className="h-4 w-4" />
                  <span>{screenScale === 'fit' ? 'Escala: Fit' : 'Escala: 1:1'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOptionsOpen(false);
                    void toggleScreenFullscreen();
                  }}
                  className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-surface-light px-3 text-xs font-medium text-foreground hover:bg-surface-hover"
                >
                  <Icon name="open_in_full" className="h-4 w-4" />
                  <span>Tela cheia</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  const nextLocked = !inputLockState?.locked;
                  screenViewerRef.current?.setInputLock(nextLocked);
                  setMobileOptionsOpen(false);
                }}
                className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border px-3 text-xs font-medium transition-colors ${
                  inputLockState?.locked
                    ? 'border-danger/50 bg-danger/15 text-danger'
                    : 'border-border bg-surface-light text-foreground hover:bg-surface-hover'
                }`}
              >
                <Icon name={inputLockState?.locked ? 'lock_open' : 'lock'} className="h-4 w-4" />
                <span>
                  {inputLockState?.locked
                    ? 'Destravar entrada da máquina remota'
                    : 'Travar teclado/mouse da máquina remota'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Aviso de conflito de sessão — já existe conexão ativa no agent */}
      {forcePromptTab && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-background/60 backdrop-blur-[2px]">
          <div className="bg-surface border border-border rounded-lg shadow-lg p-6 max-w-md mx-4 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-warning/15 ring-1 ring-warning/30">
              <Icon name="cable" className="h-6 w-6 text-warning" aria-hidden />
            </div>
            <h2 className="text-base font-semibold text-foreground mb-2">
              Já existe uma conexão aberta
            </h2>
            <p className="text-sm text-muted-foreground mb-5">
              Há uma sessão remota ativa neste agente. Para conectar, é necessário
              encerrar a sessão existente. Deseja <strong className="text-foreground">forçar a reconexão</strong>?
            </p>
            <div className="flex items-center justify-center gap-2">
              <button
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-warning/70 hover:bg-warning text-white text-sm rounded disabled:opacity-50"
                onClick={() => confirmForce(forcePromptTab)}
                disabled={forcePromptConnecting}
              >
                {!forcePromptConnecting && <Icon name="bolt" className="h-4 w-4" aria-hidden />}
                {forcePromptConnecting ? 'Forçando…' : 'Forçar reconexão'}
              </button>
              <button
                className="px-4 py-2 bg-surface-hover hover:bg-border text-foreground text-sm rounded disabled:opacity-50"
                onClick={closeForcePrompt}
                disabled={forcePromptConnecting}
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Saída do fullscreen imersivo: as barras estão ocultas, então este
          botão flutuante garante uma saída visível (Esc também funciona). */}
      {screenFullscreen && activeTab === 'screen' && (
        <div className="absolute top-2 left-2 z-50 flex items-center gap-1.5">
          <button
            type="button"
            className="inline-flex h-11 w-11 items-center justify-center rounded bg-surface/70 text-sm text-foreground opacity-70 shadow ring-1 ring-border backdrop-blur-sm transition-opacity hover:bg-surface hover:opacity-100 lg:h-7 lg:w-7"
            onClick={toggleScreenFullscreen}
            title="Sair da tela cheia (Esc)"
            aria-label="Sair da tela cheia"
          >
            ⤢
          </button>
          {screenSession && (
            <button
              type="button"
              onClick={() => setAnnotating((v) => !v)}
              aria-pressed={annotating}
              title={
                annotating
                  ? 'Sair do modo de anotação (Esc)'
                  : 'Desenhar anotações e usar lupa na tela do usuário remoto'
              }
              aria-label={annotating ? 'Desenhando' : 'Desenhar'}
              className={`inline-flex h-7 w-7 items-center justify-center rounded text-xs shadow ring-1 ring-border backdrop-blur-sm transition-opacity ${
                annotating
                  ? 'bg-primary text-primary-foreground opacity-100 font-medium'
                  : 'bg-surface/70 text-foreground opacity-70 hover:bg-surface hover:opacity-100'
              }`}
            >
              <Icon name="edit" className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
        </div>
      )}

      {/* Error toast — posicionado no topo central para não cobrir Reconectar/Retomar vídeo (bottom-2 right-2) nem o card de métricas (top-2 right-2). */}
      {errorMsg && (
        <div
          role="alert"
          className="absolute top-14 left-1/2 -translate-x-1/2 bg-danger/90 text-white px-4 py-2 rounded text-sm max-w-md shadow-lg z-50 flex items-center gap-2"
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            aria-label="Fechar aviso de erro"
            className="text-white/70 hover:text-white shrink-0"
            onClick={() => setErrorMsg(null)}
          >
            ✕
          </button>
        </div>
      )}
      {/* HUD de chamada de suporte: mesmo rootRef que entra em fullscreen e
          bounds do arraste. Não usa portal (precisa ficar dentro do root). */}
      <RemoteSupportCallHud agentId={agentId} boundsRef={rootRef} />
      {/* Modal de login com usuário específico (runAs=custom) */}
      {customUserModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-xl border border-border bg-surface p-5 shadow-xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-foreground">Executar terminal como outro usuário</h3>
              <button
                type="button"
                onClick={() => {
                  setCustomUserModalOpen(false);
                  setCustomPassword('');
                  setPendingCustomShell(null);
                }}
                className="text-muted hover:text-foreground text-sm px-1"
              >
                ✕
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const user = customUsername.trim();
                const pass = customPassword;
                if (!user || !pass) return;
                const targetShell = pendingCustomShell ?? shell;
                setCustomUserModalOpen(false);
                setCustomPassword('');
                setPendingCustomShell(null);
                setTerminalRunAs('custom');
                if (sessions.terminal && !shellSwitching) {
                  void handleSwitchShell(targetShell, 'custom', {
                    username: user,
                    password: pass,
                    elevate: customElevate,
                  });
                }
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs text-muted-foreground mb-1">
                  Usuário (local ou domínio)
                </label>
                <input
                  type="text"
                  autoFocus
                  required
                  value={customUsername}
                  onChange={(e) => setCustomUsername(e.target.value)}
                  placeholder={isLinux ? 'usuario (ex.: ubuntu, deploy)' : 'usuario, DOMINIO\\usuario ou usuario@dominio'}
                  className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>
              <div>
                <label className="block text-xs text-muted-foreground mb-1">Senha</label>
                <input
                  type="password"
                  required
                  autoComplete="new-password"
                  value={customPassword}
                  onChange={(e) => setCustomPassword(e.target.value)}
                  placeholder="Senha do usuário na máquina remota"
                  className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={customElevate}
                  onChange={(e) => setCustomElevate(e.target.checked)}
                  className="rounded border-border"
                />
                <span>Executar como Administrador (se o usuário for admin)</span>
              </label>
              <p className="text-[11px] text-muted-foreground">
                As credenciais são usadas apenas para autenticar esta sessão no Windows e não são armazenadas nem registradas em log.
              </p>
              <div className="flex items-center justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setCustomUserModalOpen(false);
                    setCustomPassword('');
                    setPendingCustomShell(null);
                  }}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={!customUsername.trim() || !customPassword || shellSwitching}
                >
                  Conectar
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// Placeholder exibido quando a aba ainda não tem sessão iniciada.
function ConnectPlaceholder({
  label,
  icon,
  connecting,
  onConnect,
  conflict = false,
  onForce,
  forcing = false,
}: {
  label: string;
  icon: MaterialSymbolName;
  connecting: boolean;
  onConnect: () => void;
  /** Existe sessão ativa no agent que impede a conexão (mesmo sem sessão local). */
  conflict?: boolean;
  /** Ação "Forçar conexão" — sobrepõe a sessão ativa existente do agent. */
  onForce?: () => void;
  forcing?: boolean;
}) {
  return (
    <div className="flex flex-col items-center justify-center h-full bg-background text-muted-foreground">
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-surface-light ring-1 ring-border">
        <Icon name={icon} className="h-8 w-8 text-muted" aria-hidden />
      </div>
      <p className="text-sm mb-1">Sessão de {label} não iniciada</p>
      <p className="text-xs text-muted mb-5">
        Clique em Conectar para iniciar a sessão sob demanda (não consome recursos do agent até iniciar).
      </p>
      <div className="flex items-center gap-2">
        <button
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary/20 text-primary text-sm rounded hover:bg-primary/30 transition-colors disabled:opacity-50"
          onClick={onConnect}
          disabled={connecting || forcing}
        >
          {!connecting && <Icon name="play_arrow" className="h-4 w-4" aria-hidden />}
          {connecting ? 'Conectando…' : `Conectar ${label}`}
        </button>
        {conflict && onForce && (
          <button
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-warning/70 hover:bg-warning text-white text-sm rounded disabled:opacity-50"
            onClick={onForce}
            disabled={connecting || forcing}
            title="Encerra a sessão remota existente do agente e inicia uma nova conexão. Use se a sessão anterior estiver presa/órfã em outra janela."
          >
            {!forcing && <Icon name="bolt" className="h-4 w-4" aria-hidden />}
            {forcing ? 'Forçando…' : 'Forçar conexão'}
          </button>
        )}
      </div>
    </div>
  );
}
