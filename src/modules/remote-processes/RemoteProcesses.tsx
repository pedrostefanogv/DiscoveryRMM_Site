import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/ui';
import { useProcessesStream, type ProcessInfo, type SystemInfo } from './useProcessStream';
import type { RemoteSessionResponse } from '@/api/remote-sessions';
import { formatBytes, formatBytesPerSec, formatConnections, formatCpuPercent } from './format';

interface RemoteProcessesProps {
    sessionId: string;
    agentId: string;
    natsSubject?: string;
    natsUrl?: string;
    jwt?: string;
    nkeySeed?: string;
    /** Renova o JWT NATS escopado em sessões longas. */
    getFreshCredentials?: () => Promise<string>;
    /**
     * Bloco WebRTC da sessão (ausente quando a política não autorizou
     * processos). Preenchido, o request/response prefere o data channel.
     */
    webrtc?: RemoteSessionResponse['webrtc'];
    isLinux?: boolean;
}

type ProcessRow = ProcessInfo;
type SortKey = 'pid' | 'name' | 'user' | 'threads' | 'priorityBase' | 'cpuPercent' | 'memoryBytes' | 'ioReadBps' | 'ioWriteBps' | 'connections';

export function RemoteProcesses({ natsSubject, natsUrl, jwt, getFreshCredentials, webrtc, isLinux = false }: RemoteProcessesProps) {
    const [processes, setProcesses] = useState<ProcessRow[]>([]);
    const [loading, setLoading] = useState(false);
    const [busy, setBusy] = useState(false);
    const [search, setSearch] = useState('');
    const [sysInfo, setSysInfo] = useState<SystemInfo | null>(null);
    const [sortKey, setSortKey] = useState<SortKey>('cpuPercent');
    const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
    const [menu, setMenu] = useState<{ x: number; y: number; process?: ProcessRow } | null>(null);
    const [toast, setToast] = useState<string | null>(null);
    const errorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const stream = useProcessesStream({
        natsSubject: natsSubject ?? '',
        natsUrl: natsUrl ?? '',
        jwt: jwt ?? '',
        getFreshCredentials,
        webrtc,
    });

    const connected = stream.isConnected;

    const notify = useCallback((msg: string) => {
        setToast(msg);
        if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
        errorTimerRef.current = setTimeout(() => setToast(null), 4000);
    }, []);

    // `silent=true` é usado no auto-refresh: não toca em `loading` para
    // evitar a barra "Carregando..." (que desloca o cabeçalho) a cada ciclo.
    const loadProcesses = useCallback(async (silent = false) => {
        if (!stream.send) return;
        if (!silent) setLoading(true);
        try {
            const res = await stream.send('listProcesses');
            if (res.success) setProcesses(res.processes ?? []);
            else notify(`Erro ao listar processos: ${res.error ?? 'desconhecido'}`);
        } catch (e) {
            notify(`Falha ao listar processos: ${e instanceof Error ? e.message : String(e)}`);
        } finally {
            if (!silent) setLoading(false);
        }
    }, [stream.send, notify]);

    const loadSystemInfo = useCallback(async () => {
        if (!stream.send) return;
        try {
            const res = await stream.send('getSystemInfo');
            if (res.success && res.system) setSysInfo(res.system);
            // Falha silenciosa: o resumo é informativo, não bloqueia a listagem.
        } catch {
            /* informativo */
        }
    }, [stream.send]);

    // Carrega a lista ao conectar (aguarda proc.ready para evitar race)
    useEffect(() => {
        if (!connected) return;
        let fired = false;
        const load = () => {
            if (fired) return;
            fired = true;
            loadProcesses();
            loadSystemInfo();
        };
        const off = stream.onReady(() => load());
        // Fallback: se proc.ready não chegar, tenta mesmo assim (retry único).
        // O guard `fired` evita duplo fetch quando proc.ready chega antes do timeout.
        const fallback = setTimeout(load, 1200);
        return () => { off(); clearTimeout(fallback); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [connected]);

    // Auto-refresh: atualiza métricas (a CPU% usa janela deslizante no agente;
    // o refresh regular é necessário para popular valores reais e acompanhar).
    useEffect(() => {
        if (!connected) return;
        const timer = setTimeout(() => {
            loadProcesses(true);
            loadSystemInfo();
        }, 1500);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [connected, processes]);

    const runAction = useCallback(async (action: string, body: Record<string, unknown>, successMsg: string) => {
        if (!stream.send) return;
        setBusy(true);
        try {
            const res = await stream.send(action, body);
            if (res.success) {
                notify(successMsg);
                await loadProcesses(true);
            } else {
                notify(`Erro: ${res.error ?? 'desconhecido'}`);
            }
        } catch (e) {
            notify(`Falha na operação: ${e instanceof Error ? e.message : String(e)}`);
        } finally {
            setBusy(false);
            setMenu(null);
        }
    }, [stream.send, notify, loadProcesses]);

    useEffect(() => {
        if (!menu) return;
        const onDocClick = () => setMenu(null);
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(null); };
        document.addEventListener('click', onDocClick);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('click', onDocClick);
            document.removeEventListener('keydown', onKey);
        };
    }, [menu]);

    const openProcessMenu = useCallback((e: React.MouseEvent, p: ProcessRow) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY, process: p });
    }, []);

    const hasUserColumn = useMemo(() => processes.some((p) => Boolean(p.user?.trim())), [processes]);

    const filteredProcesses = useMemo(() => {
        const q = search.toLowerCase();
        const base = q
            ? processes.filter(p =>
                p.name.toLowerCase().includes(q)
                || (p.user ?? '').toLowerCase().includes(q)
                || (p.commandLine ?? '').toLowerCase().includes(q),
            )
            : processes;
        const sorted = [...base].sort((a, b) => {
            if (sortKey === 'name' || sortKey === 'user') {
                const av = a[sortKey] ?? '';
                const bv = b[sortKey] ?? '';
                return sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
            }
            const an = Number(a[sortKey]) || 0;
            const bn = Number(b[sortKey]) || 0;
            return sortDir === 'asc' ? an - bn : bn - an;
        });
        return sorted;
    }, [processes, search, sortKey, sortDir]);

    const toggleSort = useCallback((key: SortKey) => {
        if (key === sortKey) {
            setSortDir(d => (d === 'asc' ? 'desc' : 'asc'));
        } else {
            setSortKey(key);
            setSortDir('desc');
        }
    }, [sortKey]);

    // `widthClass` fixa a coluna (table-fixed); `tabular` deixa dígitos de largura
    // constante, evitando micro-oscilação do texto a cada refresh.
    const sortHeader = (key: SortKey, label: string, align: 'left' | 'right' = 'right', widthClass = '', tabular = false) => (
        <th className={`px-3 py-1.5 ${align === 'right' ? 'text-right' : 'text-left'} cursor-pointer select-none hover:text-foreground whitespace-nowrap ${widthClass} ${tabular ? 'tabular-nums' : ''}`} onClick={() => toggleSort(key)}>
            <span className={`inline-flex items-center gap-1 ${align === 'right' ? 'justify-end' : ''}`}>
                {label}
                {sortKey === key && <span>{sortDir === 'asc' ? '▲' : '▼'}</span>}
            </span>
        </th>
    );

    return (
        <div className="h-full flex flex-col min-h-0 bg-background" onContextMenu={(e) => e.preventDefault()}>
            {/* Barra de ações */}
            <div className="flex items-center gap-1 px-3 py-1.5 border-b border-border">
                <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                    <Icon name="monitoring" className="h-4 w-4 text-muted" aria-hidden />
                    Processos ({processes.length})
                </span>
                <div className="flex-1" />
                {sysInfo && (
                    <span className="hidden md:inline-flex items-center gap-3 text-[11px] text-muted">
                        <span>CPU {formatCpuPercent(sysInfo.cpuPercent)}</span>
                        <span>RAM {formatBytes(sysInfo.usedMemoryBytes)} / {formatBytes(sysInfo.totalMemoryBytes)}</span>
                    </span>
                )}
                <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filtrar..."
                    className="bg-surface border border-border rounded px-2 py-1 text-xs text-foreground placeholder-muted w-56"
                />
                <button
                    onClick={() => { loadProcesses(); loadSystemInfo(); }}
                    disabled={!connected || loading}
                    className="inline-flex items-center gap-1 px-2 py-1 bg-surface-hover hover:bg-border text-foreground rounded text-xs disabled:opacity-50"
                >
                    <Icon name="refresh" className="h-3.5 w-3.5" aria-hidden />
                    Atualizar
                </button>
            </div>

            {/* Corpo */}
            <div className="flex-1 overflow-auto min-h-0 relative">
                {!connected && (
                    <div className="p-6 text-center text-muted text-sm">
                        Aguardando conexão com o agente...
                    </div>
                )}
                {connected && loading && (
                    <div className="absolute top-0 left-0 right-0 z-10 px-3 py-1 text-xs text-muted-foreground bg-surface/90 border-b border-border pointer-events-none">
                        Carregando...
                    </div>
                )}
                {connected && (
                    <table className="w-full text-left text-xs table-fixed">
                        <thead className="sticky top-0 bg-surface text-muted-foreground">
                            <tr>
                                {sortHeader('pid', 'PID', 'left', 'w-16')}
                                {sortHeader('name', 'Nome', 'left')}
                                {hasUserColumn && sortHeader('user', 'Usuário', 'left', 'w-28')}
                                {sortHeader('cpuPercent', 'CPU', 'right', 'w-16', true)}
                                {sortHeader('memoryBytes', 'RAM', 'right', 'w-24', true)}
                                {sortHeader('ioReadBps', 'Leitura/s', 'right', 'w-28', true)}
                                {sortHeader('ioWriteBps', 'Escrita/s', 'right', 'w-28', true)}
                                {sortHeader('connections', 'Rede', 'right', 'w-20', true)}
                                {sortHeader('threads', 'Threads', 'right', 'w-20', true)}
                                {sortHeader('priorityBase', 'Prio', 'right', 'w-14', true)}
                            </tr>
                        </thead>
                        <tbody>
                            {filteredProcesses.map((p) => (
                                <tr
                                    key={p.pid}
                                    className="border-t border-border hover:bg-surface-hover cursor-context-menu"
                                    onContextMenu={(e) => openProcessMenu(e, p)}
                                >
                                    <td className="px-3 py-1 text-muted-foreground tabular-nums">{p.pid}</td>
                                    <td className="px-3 py-1 text-foreground font-mono min-w-0 truncate" title={p.commandLine ? `${p.name}\n${p.commandLine}` : p.name}>{p.name}</td>
                                    {hasUserColumn && (
                                        <td className="px-3 py-1 text-muted-foreground truncate" title={p.user ?? undefined}>{p.user?.trim() || '—'}</td>
                                    )}
                                    <td className="px-3 py-1 text-right text-warning tabular-nums">{formatCpuPercent(p.cpuPercent)}</td>
                                    <td className="px-3 py-1 text-right text-accent tabular-nums">{formatBytes(p.memoryBytes)}</td>
                                    <td className="px-3 py-1 text-right text-muted-foreground tabular-nums">{formatBytesPerSec(p.ioReadBps)}</td>
                                    <td className="px-3 py-1 text-right text-muted-foreground tabular-nums">{formatBytesPerSec(p.ioWriteBps)}</td>
                                    <td className="px-3 py-1 text-right text-muted-foreground tabular-nums">{formatConnections(p.connections)}</td>
                                    <td className="px-3 py-1 text-right text-muted-foreground tabular-nums">{p.threads}</td>
                                    <td className="px-3 py-1 text-right text-muted-foreground tabular-nums">{p.priorityBase}</td>
                                </tr>
                            ))}
                            {filteredProcesses.length === 0 && !loading && (
                                <tr><td colSpan={hasUserColumn ? 10 : 9} className="px-3 py-6 text-center text-muted">Nenhum processo encontrado</td></tr>
                            )}
                        </tbody>
                    </table>
                )}
            </div>

            {/* Menu de contexto */}
            {menu && (
                <div
                    className="fixed z-50 bg-surface border border-border-strong rounded shadow-lg py-1 text-xs"
                    style={{ left: menu.x, top: menu.y, minWidth: 180 }}
                    onClick={(e) => e.stopPropagation()}
                >
                    {menu.process && (
                        <>
                            <div className="px-3 py-1 text-muted-foreground border-b border-border truncate max-w-[16rem]" title={menu.process.name}>
                                {menu.process.name} ({menu.process.pid})
                            </div>
                            <button
                                className={`w-full text-left px-3 py-1.5 ${isLinux ? 'text-warning' : 'text-danger'} hover:bg-surface-hover disabled:opacity-50`}
                                disabled={busy}
                                onClick={() => runAction('killProcess', { pid: menu.process!.pid }, `Processo ${menu.process!.pid} encerrado`)}
                            >
                                {isLinux ? '⏹ Encerrar processo (SIGTERM)' : '⏹ Encerrar processo'}
                            </button>
                            {isLinux && (
                                <button
                                    className="w-full text-left px-3 py-1.5 text-danger hover:bg-surface-hover disabled:opacity-50"
                                    disabled={busy}
                                    onClick={() => runAction('killProcess', { pid: menu.process!.pid, force: true, signal: 'SIGKILL' }, `Processo ${menu.process!.pid} encerrado (SIGKILL)`)}
                                >
                                    ⚡ Forçar encerramento (SIGKILL)
                                </button>
                            )}
                        </>
                    )}
                </div>
            )}

            {/* Toast de feedback */}
            {toast && (
                <div className="fixed bottom-12 left-1/2 -translate-x-1/2 z-50 bg-surface border border-border-strong rounded px-4 py-2 text-xs text-foreground shadow-lg">
                    {toast}
                </div>
            )}
        </div>
    );
}