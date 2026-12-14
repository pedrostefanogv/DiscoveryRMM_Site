import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/ui';
import {
  bytesFromBase64,
  useProxyStream,
  type ProxyHttpResponse,
} from './useProxyStream';
import {
  detectExternalDependencies,
  injectBaseTag,
  resolveBaseUrl,
} from './proxyRender';
import type { BrowsableDestination } from './proxyDestinations';
import { API_BASE_URL } from '../../api/client';
import { remoteSessionsApi } from '../../api/remote-sessions';
import {
  buildDrouterFileContent,
  buildDrouterFileName,
  buildRouterUri,
  resolveApiBaseUrl,
} from './routerLaunch';

interface RemoteProxyProps {
  sessionId: string;
  agentId: string;
  natsSubject?: string;
  /** URL WebSocket do NATS escopado da sessão (vem do start da sessão). */
  natsUrl?: string;
  jwt?: string;
  nkeySeed?: string;
  getFreshCredentials?: () => Promise<string>;
  /**
   * Destinos aprovados para o escopo deste agente, derivados da allowlist
   * cadastrada. Substituem os antigos atalhos chumbados no código, que
   * apareciam para todo cliente (inclusive sem esses equipamentos) e cujo
   * clique era bloqueado pela própria allowlist.
   */
  destinations?: BrowsableDestination[];
}

type Mode = 'http' | 'router';

interface LogEntry {
  at: number;
  kind: 'info' | 'warn' | 'error';
  text: string;
}

const MAX_LOG_ENTRIES = 40;

const STATUS_LABEL: Record<string, string> = {
  connecting: 'Conectando ao agent…',
  connected: 'Conectado ao agent',
  error: 'Falha na conexão',
};

/**
 * Proxy LAN do acesso remoto (F22/R2). TODO o tráfego passa pelo agent via
 * NATS (.proxy.req/.proxy.resp para HTTP e .tunnel.in/.tunnel.out para TCP/SSH):
 * a página nunca carrega a URL externa direto num iframe — a allowlist/SSRF
 * do agent é a barreira e o resultado chega como conteúdo para o srcdoc.
 */
export default function RemoteProxy({
  sessionId: _sessionId,
  agentId: _agentId,
  natsSubject = '',
  natsUrl = '',
  jwt = '',
  nkeySeed = '',
  getFreshCredentials,
  destinations = [],
}: RemoteProxyProps) {
  const [url, setUrl] = useState('');
  const [mode, setMode] = useState<Mode>('http');
  const [pageHtml, setPageHtml] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [pageStatus, setPageStatus] = useState<'idle' | 'loading' | 'loaded' | 'error'>('idle');
  const [log, setLog] = useState<LogEntry[]>([]);
  const [showLog, setShowLog] = useState(false);
  const [showNotice, setShowNotice] = useState(true);
  const [routerBusy, setRouterBusy] = useState(false);

  const pushLog = useCallback((kind: LogEntry['kind'], text: string) => {
    setLog((prev) => {
      const next = [...prev, { at: Date.now(), kind, text }];
      return next.length > MAX_LOG_ENTRIES ? next.slice(next.length - MAX_LOG_ENTRIES) : next;
    });
  }, []);

  const stream = useProxyStream({
    natsSubject,
    natsUrl,
    jwt,
    nkeySeed,
    getFreshCredentials,
  });

  // Aviso de conexão no log (uma linha por transição relevante).
  const statusRef = useRef(stream.status);
  useEffect(() => {
    if (statusRef.current !== stream.status) {
      statusRef.current = stream.status;
      pushLog(stream.status === 'connected' ? 'info' : 'warn', STATUS_LABEL[stream.status] ?? stream.status);
    }
    if (stream.error) pushLog('error', stream.error);
  }, [stream.status, stream.error, pushLog]);

  // Túnel: registra fechos nos logs.
  useEffect(() => stream.onTunnelClose((streamId, reason) => {
    pushLog('warn', `Túnel #${streamId} encerrado: ${reason}`);
  }), [stream, pushLog]);

  useEffect(() => stream.onTunnelControl((msg) => {
    if (msg.op === 'opened') {
      pushLog('info', `Túnel #${msg.streamId ?? '?'} aberto (${msg.targetHost ?? ''}:${msg.targetPort ?? ''})`);
    } else if (msg.op === 'error') {
      pushLog('error', `Túnel #${msg.streamId ?? '?'}: ${msg.error ?? 'erro no agent'}`);
    }
  }), [stream, pushLog]);

  const navigate = useCallback(async (targetUrl: string) => {
    const trimmed = targetUrl.trim();
    if (!trimmed) return; // URL vazia/só espaços: não publica nada
    setPageStatus('loading');
    setPageError(null);
    try {
      const resp: ProxyHttpResponse = await stream.httpRequest({ url: trimmed, method: 'GET' });
      if (!resp.success) {
        setPageStatus('error');
        const msg = resp.error
          ? `Erro ${resp.statusCode ?? ''}: ${resp.error}`
          : `Erro ${resp.statusCode ?? 'desconhecido'} no proxy LAN`;
        setPageError(msg);
        pushLog('error', `${trimmed} → ${msg}`);
        return;
      }
      const bytes = bytesFromBase64(resp.bodyBase64);
      const rawHtml = new TextDecoder('utf-8', { fatal: false }).decode(bytes);

      // Injeta <base href> com a URL EFETIVA da resposta. Sem isto o srcdoc não
      // tem origem e todo recurso relativo (CSS, imagens) é resolvido contra
      // about:srcdoc e falha — a página aparece sem estilo, "quebrada".
      // finalUrl cobre o caso de redirect (ex.: "/" -> "/portal/").
      const baseUrl = resolveBaseUrl(trimmed, resp.finalUrl);
      const html = injectBaseTag(rawHtml, baseUrl);

      setPageHtml(html);
      setPageStatus('loaded');
      pushLog('info', `${trimmed} → HTTP ${resp.statusCode ?? 200} (${bytes.length} bytes)`);
      if (baseUrl) pushLog('info', `Base de resolução: ${baseUrl}`);

      // Avisa (não bloqueia) quando a página depende de recursos que o proxy
      // HTTP não transporta: eles exigem acesso DIRETO do navegador à internet,
      // o que contraria o modelo do proxy e falha em rede isolada.
      const deps = detectExternalDependencies(rawHtml);
      if (deps.hasExternalAssets) {
        pushLog(
          'warn',
          'A página referencia CSS/JS externos: o proxy transporta o documento, não os sub-recursos. Para navegar o site completo, use o modo Túnel TCP/SSH.',
        );
      }
      if (deps.hasCspMeta) {
        pushLog(
          'warn',
          'A página declara Content-Security-Policy: parte do conteúdo pode ser bloqueada pelo navegador dentro do frame.',
        );
      }

      if (resp.truncated) pushLog('warn', `Resposta de ${trimmed} foi truncada pelo agent.`);
    } catch (err) {
      setPageStatus('error');
      const msg = err instanceof Error ? err.message : String(err);
      setPageError(`Erro: ${msg}`);
      pushLog('error', `${trimmed} → ${msg}`);
    }
  }, [stream, pushLog]);

  const handleSubmit = useCallback((e: React.FormEvent) => {
    e.preventDefault();
    void navigate(url);
  }, [url, navigate]);

  const hasSession = !!natsSubject && !!natsUrl;

  const launchDesktopRouter = useCallback(async (modeLaunch: 'uri' | 'file') => {
    if (!_agentId || !_sessionId) {
      pushLog('warn', 'Sessão ou agente indisponível para iniciar o Discovery Router.');
      return;
    }
    setRouterBusy(true);
    try {
      const boot = await remoteSessionsApi.issueRouterBootstrap(_agentId, _sessionId);
      const apiBase = resolveApiBaseUrl(API_BASE_URL);

      if (modeLaunch === 'uri') {
        const uri = buildRouterUri(apiBase, boot.ticket, boot.agentHostname);
        pushLog('info', `Abrindo Discovery Router para ${boot.agentHostname}...`);
        window.location.assign(uri);
      } else {
        const content = buildDrouterFileContent(apiBase, boot.ticket, boot.agentHostname);
        const filename = buildDrouterFileName(boot.agentHostname);
        const blob = new Blob([content], { type: 'application/json' });
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(blobUrl);
        pushLog('info', `Arquivo ${filename} gerado (será apagado automaticamente ao abrir no Router).`);
      }
    } catch (err) {
      pushLog('error', `Falha ao iniciar Discovery Router: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRouterBusy(false);
    }
  }, [_agentId, _sessionId, pushLog]);

  return (
    <div className="flex flex-col h-full bg-background text-foreground">
      {/* Barra principal: toggle segmentado HTTP/Túnel + entrada + Router + Status/Log */}
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-surface border-b border-border">
        <div
          className="inline-flex rounded-md border border-border bg-background p-0.5 shrink-0"
          role="group"
          aria-label="Modo de proxy"
        >
          <button
            type="button"
            className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              mode === 'http'
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
            onClick={() => setMode('http')}
          >
            Navegação HTTP
          </button>
          <button
            type="button"
            className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              mode === 'router'
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
            onClick={() => setMode('router')}
          >
            Discovery Router
          </button>
        </div>

        {mode === 'http' ? (
          <form onSubmit={handleSubmit} className="flex flex-1 min-w-[240px] items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <input
                type="text"
                className="w-full bg-background border border-border rounded-md px-3 py-1.5 text-sm text-foreground font-mono outline-none focus:border-primary/60"
                placeholder="http://<ip-do-equipamento>/ (ex.: http://192.168.10.250:8006/)"
                value={url}
                onChange={e => setUrl(e.target.value)}
                aria-label="URL de destino na rede local"
              />
            </div>
            <button
              type="submit"
              className="px-3.5 py-1.5 bg-primary text-primary-foreground text-xs font-medium rounded-md hover:bg-primary/90 transition-colors shrink-0"
            >
              Navegar
            </button>
            {destinations.length > 0 && (
              <div
                className="flex shrink-0 items-center gap-1 overflow-x-auto max-w-[260px]"
                role="group"
                aria-label="Destinos aprovados para este escopo"
              >
                {destinations.map(d => (
                  <button
                    key={d.url}
                    type="button"
                    className="whitespace-nowrap rounded border border-border/70 bg-background px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground"
                    title={`${d.label} — ${d.url}`}
                    onClick={() => { setUrl(d.url); void navigate(d.url); }}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            )}
          </form>
        ) : (
          <div className="flex flex-1 items-center text-xs text-muted-foreground">
            Tunelamento TCP/SSH/RDP, Proxy SOCKS5/HTTP e WebRTC P2P no aplicativo desktop.
          </div>
        )}

        {/* Grupo acoplado do Discovery Router */}
        <div className="inline-flex items-center rounded-md border border-primary/30 bg-primary/10 shrink-0 overflow-hidden">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/20 disabled:opacity-50 whitespace-nowrap"
            disabled={!hasSession || routerBusy}
            onClick={() => void launchDesktopRouter('uri')}
            title="Abre o aplicativo Discovery Router instalado na máquina via discovery-router://"
          >
            <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
              <polyline points="15 3 21 3 21 9" />
              <line x1="10" y1="14" x2="21" y2="3" />
            </svg>
            <span>{routerBusy ? 'Abrindo…' : 'Abrir no Router'}</span>
          </button>
          <span className="h-4 w-px bg-primary/25" aria-hidden />
          <button
            type="button"
            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs text-primary/90 transition-colors hover:bg-primary/20 disabled:opacity-50 whitespace-nowrap"
            disabled={!hasSession || routerBusy}
            onClick={() => void launchDesktopRouter('file')}
            title="Baixa um arquivo .drouter de uso único (apagado automaticamente ao abrir)"
          >
            <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            <span>.drouter</span>
          </button>
        </div>

        {/* Indicador de status compacto + Log */}
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs whitespace-nowrap ${
              stream.status === 'connected'
                ? 'bg-success/15 text-success'
                : stream.status === 'error'
                  ? 'bg-danger/15 text-danger'
                  : 'bg-warning/15 text-warning'
            }`}
            title={stream.error ?? STATUS_LABEL[stream.status] ?? stream.status}
          >
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-current" aria-hidden />
            {stream.status === 'connected' ? 'Ativo' : (STATUS_LABEL[stream.status] ?? stream.status)}
          </span>
          <button
            type="button"
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors ${
              showLog
                ? 'border-primary/40 bg-primary/10 text-primary'
                : 'border-border text-muted-foreground hover:bg-surface-hover hover:text-foreground'
            }`}
            onClick={() => setShowLog((v) => !v)}
            title="Mostrar/ocultar o log de status do proxy"
          >
            <span>Log</span>
            {log.length > 0 && (
              <span className="rounded-full bg-surface-hover px-1.5 text-[10px] font-mono">
                {log.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Aviso compacto e dispensável de allowlist/SSRF */}
      {showNotice && (
        <div className="flex items-center justify-between gap-2 px-3 py-1 bg-warning/15 text-warning text-xs border-b border-warning/20">
          <span>
            Allowlist/SSRF aplicada no agent. O modo HTTP carrega um documento por vez; para sites completos (CSS/JS), RDP ou SSH use o <strong>Discovery Router</strong>.
          </span>
          <button
            type="button"
            className="rounded px-1.5 py-0.5 text-warning/80 hover:bg-warning/20 hover:text-warning shrink-0"
            onClick={() => setShowNotice(false)}
            aria-label="Fechar aviso"
          >
            ×
          </button>
        </div>
      )}

      {!hasSession && (
        <div className="px-3 py-1 bg-surface text-muted-foreground text-xs">
          Sessão do proxy não iniciada — clique em Conectar para abrir a sessão no agent.
        </div>
      )}

      {/* Log de status */}
      {showLog && (
        <div className="max-h-40 overflow-auto border-b border-border bg-surface px-3 py-2 font-mono text-[11px] leading-4">
          {log.length === 0 && <div className="text-muted">Sem eventos ainda.</div>}
          {log.map((entry, i) => (
            <div
              key={`${entry.at}-${i}`}
              className={entry.kind === 'error' ? 'text-danger' : entry.kind === 'warn' ? 'text-warning' : 'text-foreground'}
            >
              {new Date(entry.at).toLocaleTimeString()} — {entry.text}
            </div>
          ))}
        </div>
      )}

      {/* Conteúdo: navegação HTTP via srcdoc (nunca URL externa direta) ou painel do túnel */}
      {mode === 'http' ? (
        <div className="flex-1 relative">
          {pageStatus === 'loading' && (
            <div className="px-3 py-1 bg-warning/30 text-warning text-xs">Carregando via agent…</div>
          )}
          {pageError && (
            <div className="px-3 py-1 bg-danger/30 text-danger text-xs" role="alert">
              ⛔ {pageError}
            </div>
          )}
          {pageStatus === 'loaded' && pageHtml !== null ? (
            <iframe
              className="w-full h-full border-0 bg-white"
              sandbox="allow-forms allow-scripts"
              srcDoc={pageHtml}
              title="Conteúdo navegado via Proxy LAN do agent"
            />
          ) : (
            pageStatus !== 'loading' && !pageError && (
              <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-muted">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-surface-light ring-1 ring-border">
                  <Icon name="link" className="h-8 w-8 text-muted" aria-hidden />
                </div>

                {destinations.length > 0 ? (
                  <>
                    <p className="text-sm">
                      Destinos aprovados para este escopo ({destinations.length}):
                    </p>
                    <div className="flex max-w-3xl flex-wrap justify-center gap-2">
                      {destinations.map(d => (
                        <button
                          key={d.url}
                          type="button"
                          className="rounded-lg border border-border bg-surface px-3 py-2 text-left text-xs transition-colors hover:bg-surface-hover hover:text-foreground"
                          title={`Abrir ${d.url}`}
                          onClick={() => { setUrl(d.url); void navigate(d.url); }}
                        >
                          <span className="block font-medium text-foreground">{d.label}</span>
                          <span className="block font-mono text-[11px] text-muted-foreground">
                            {d.url}
                          </span>
                          {d.fromCidr && (
                            <span className="block text-[10px] text-warning">
                              endereço sugerido (rede {d.host.split('.').slice(0, 3).join('.')}.x)
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                    <p className="max-w-lg text-center text-xs text-muted-foreground">
                      Vêm da allowlist cadastrada em Configurações → Destinos do Proxy. Se o
                      endereço sugerido não for o equipamento, digite a URL correta na barra acima.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-sm font-medium text-foreground mb-1">Nenhum destino cadastrado para este escopo</p>
                    <p className="max-w-md text-center text-xs text-muted-foreground">
                      O tráfego HTTP/HTTPS sai do agent pela allowlist configurada no servidor e
                      volta por este console via NATS. Para liberar destinos, use Configurações → Destinos do Proxy.
                    </p>
                    <div className="mt-2 rounded-lg border border-border bg-surface p-4 max-w-md w-full text-center">
                      <p className="text-xs font-medium text-foreground mb-1">
                        Acesso local completo com Discovery Router
                      </p>
                      <p className="text-[11px] text-muted-foreground mb-3">
                        Exponha portas da LAN remota em <span className="font-mono">127.0.0.1</span> ou navegue via Proxy SOCKS5/HTTP com WebRTC P2P.
                      </p>
                      <div className="flex items-center justify-center gap-2">
                        <button
                          type="button"
                          className="px-3 py-1.5 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 disabled:opacity-50"
                          disabled={!hasSession || routerBusy}
                          onClick={() => void launchDesktopRouter('uri')}
                        >
                          {routerBusy ? 'Abrindo…' : 'Abrir no Router'}
                        </button>
                        <button
                          type="button"
                          className="px-3 py-1.5 rounded-md border border-border bg-background text-xs text-foreground hover:bg-surface-hover disabled:opacity-50"
                          disabled={!hasSession || routerBusy}
                          onClick={() => void launchDesktopRouter('file')}
                        >
                          Baixar .drouter
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )
          )}
        </div>
      ) : (
        <div className="flex-1 overflow-auto p-6 flex items-center justify-center">
          <div className="max-w-lg w-full rounded-xl border border-border bg-surface p-6 text-center space-y-4">
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-foreground">Discovery RMM Router</h3>
              <p className="text-xs text-muted-foreground">
                Conecte o aplicativo desktop diretamente a esta sessão para acessar serviços da rede local do agent como se estivessem em <span className="font-mono">127.0.0.1</span>.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-left text-xs">
              <div className="rounded-lg border border-border/70 bg-background p-3">
                <div className="font-medium text-foreground mb-0.5">Port Forwarding</div>
                <div className="text-muted-foreground text-[11px]">Mapeie portas HTTP, HTTPS, RDP e SSH em localhost.</div>
              </div>
              <div className="rounded-lg border border-border/70 bg-background p-3">
                <div className="font-medium text-foreground mb-0.5">Proxy SOCKS5 / HTTP</div>
                <div className="text-muted-foreground text-[11px]">Navegue sites internos completos com CSS, JS e WebSockets.</div>
              </div>
              <div className="rounded-lg border border-border/70 bg-background p-3">
                <div className="font-medium text-foreground mb-0.5">WebRTC P2P / NATS</div>
                <div className="text-muted-foreground text-[11px]">Respeita a política de destinos de Acesso Remoto e cai ao fechar.</div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 disabled:opacity-50"
                disabled={!hasSession || routerBusy}
                onClick={() => void launchDesktopRouter('uri')}
              >
                {routerBusy ? 'Abrindo…' : 'Abrir no Discovery Router'}
              </button>
              <button
                type="button"
                className="px-4 py-2 rounded-md border border-border bg-background text-xs text-foreground hover:bg-surface-hover disabled:opacity-50"
                disabled={!hasSession || routerBusy}
                onClick={() => void launchDesktopRouter('file')}
              >
                Baixar arquivo .drouter
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
