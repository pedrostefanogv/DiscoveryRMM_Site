import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from "@/components/ui";
import type { RemoteSessionResponse } from '@/api/remote-sessions';

import { useFilesStream, decodeFileData, type DriveInfo, type FilesResponse, type FilesReadyInfo } from './useFilesStream';
import { FileIcon } from './fileIcons';

interface FileEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  modTime: string;
  /** True se a entrada é um symlink/junction (atalho). O agent resolve o alvo no list. */
  isLink?: boolean;
  /** Alvo do link quando legível. */
  linkTarget?: string;
  /** True se o item tem atributo HIDDEN no Windows (linha/ícone esmaecidos). */
  isHidden?: boolean;
}

/** Rótulo amigável do tipo de unidade devolvido pelo agent. */
const DRIVE_TYPE_LABEL: Record<string, string> = {
  fixed: 'Disco local',
  removable: 'Removível',
  network: 'Unidade de rede',
  cdrom: 'CD/DVD',
  ramdisk: 'RAM disk',
  unknown: 'Unidade',
};

function driveTypeLabel(type?: string): string {
  return DRIVE_TYPE_LABEL[type ?? ''] ?? DRIVE_TYPE_LABEL.unknown;
}

interface RemoteFilesProps {
  sessionId: string;
  agentId: string;
  natsSubject?: string;
  natsUrl?: string;
  jwt?: string;
  nkeySeed?: string;
  getFreshCredentials?: () => Promise<string>;
  webrtc?: RemoteSessionResponse['webrtc'];
  isLinux?: boolean;
}

function formatSize(bytes: number): string {
  if (bytes === 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

// Chunk size para upload/download (256KB no NATS; 192KB no WebRTC para caber no teto SCTP com header 'DF')
const CHUNK_SIZE = 256 * 1024;
const WEBRTC_CHUNK_SIZE = 192 * 1024;
const TRANSFER_WINDOW = 4;

function formatSpeed(bps: number): string {
  if (!isFinite(bps) || bps <= 0) return '—';
  if (bps >= 1024 * 1024) return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
  if (bps >= 1024) return `${(bps / 1024).toFixed(1)} KB/s`;
  return `${bps.toFixed(0)} B/s`;
}

function formatEta(seconds: number | null): string {
  if (seconds == null || !isFinite(seconds) || seconds < 0) return '—';
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m ${sec}s`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}

let _transferSeq = 0;
function nextTransferId() { return `t${++_transferSeq}`; }

interface TransferState {
  id: string;
  kind: 'upload' | 'download';
  name: string;
  loadedBytes: number;
  totalBytes: number;
  speedBps: number;
  etaSeconds: number | null;
}

// Abstrações mínimas da File System Access API (showSaveFilePicker) para
// download em streaming — evita depender dos tipos globais do lib.dom.
interface FsWriter {
  write(chunk: Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}
interface FsFileHandle {
  createWritable(): Promise<{ getWriter(): FsWriter }>;
}

export default function RemoteFiles({
  sessionId: _sessionId,
  agentId: _agentId,
  natsSubject,
  natsUrl,
  jwt,
  nkeySeed,
  getFreshCredentials,
  webrtc,
  isLinux = false,
}: RemoteFilesProps) {
  const effectiveChunkSize = webrtc?.enabled ? WEBRTC_CHUNK_SIZE : CHUNK_SIZE;
  const initialRoot = isLinux ? '/' : 'C:\\';
  const [currentPath, setCurrentPath] = useState(initialRoot);
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null); // ação em andamento (feedback)
  const busyRef = useRef(false); // espelho síncrono de `busy` para o callback de progresso
  // Múltiplas transferências simultâneas (upload/download), cada uma com barra própria.
  const [transfers, setTransfers] = useState<Map<string, TransferState>>(new Map());
  const cancelTransfersRef = useRef<Set<string>>(new Set()); // ids cancelados em andamento
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set()); // múltipla seleção (paths)
  const [pathInput, setPathInput] = useState(initialRoot); // valor do input editável de caminho
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isRootPath = useRef<string | null>(null); // rootPath efetivo informado pelo agent
  const mountedRef = useRef(true); // evita setState após desmontar (timers de pós-transferência)
  const [modal, setModal] = useState<{
    title: string;
    message?: string;
    inputLabel?: string;
    inputValue?: string;
    confirmLabel?: string;
    danger?: boolean;
    onConfirm: (value?: string) => void;
  } | null>(null);
  const [modalInput, setModalInput] = useState('');

  // Unidades lógicas oferecidas pelo agent (C:, D:, ...). Vazio quando a
  // sessão tem sandbox em subpasta — nesse caso não há seletor de disco.
  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const [driveMenuOpen, setDriveMenuOpen] = useState(false);
  const driveMenuRef = useRef<HTMLDivElement | null>(null);

  const openPrompt = (title: string, inputLabel: string, initial: string, onConfirm: (value?: string) => void) => {
    setModalInput(initial);
    setModal({ title, inputLabel, inputValue: initial, confirmLabel: 'OK', onConfirm });
  };

  const openConfirm = (title: string, message: string, onConfirm: () => void) => {
    setModal({ title, message, confirmLabel: 'Confirmar', danger: true, onConfirm });
  };

  const closeModal = () => setModal(null);

  const submitModal = () => {
    if (!modal) return;
    const value = modal.inputLabel !== undefined ? modalInput : undefined;
    closeModal();
    modal.onConfirm(value);
  };

  const { isConnected, sendRequest, onReady, onProgress } = useFilesStream({
    natsSubject: natsSubject || '',
    natsUrl: natsUrl || '',
    jwt: jwt || '',
    nkeySeed,
    getFreshCredentials,
    webrtc,
  });

  // Atualiza a lista de unidades lógicas. Usada no files.ready, no fallback de
  // reconexão e ao abrir/manter o seletor de disco (cobre pendrive/hd externo
  // plugado depois do início da sessão). Falha é silenciosa: o seletor é
  // opcional e não deve poluir o banner de erro da listagem.
  const refreshDrives = useCallback(async () => {
    try {
      const resp = await sendRequest('drives', '');
      if (!resp.success) return;
      setDrives(Array.isArray(resp.drives) ? resp.drives : []);
    } catch { /* noop */ }
  }, [sendRequest]);

  // Progresso de operações longas (copy/move/zip/unzip) via files.progress.
  // O agent publica {requestId, loaded, total}; correlacionamos com a ação
  // em andamento (busy) e atualizamos a barra de transferência.
  const [opProgress, setOpProgress] = useState<{ loaded: number; total: number } | null>(null);

  useEffect(() => {
    const off = onProgress((info) => {
      // Usa busyRef (síncrono) em vez do estado busy para não perder os
      // primeiros eventos de progresso (race de render do React).
      if (!busyRef.current) return;
      const loaded = info.loaded ?? 0;
      const total = info.total ?? 0;
      if (total > 0) setOpProgress({ loaded, total });
    });
    return off;
  }, [onProgress]);

  // Marca o componente como desmontado no cleanup (evita warnings de setState).
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Monotonic counter para ignorar respostas de listagem desatualizadas
  // (navegação rápida entre pastas poderia sobrescrever a lista mais recente).
  const loadSeqRef = useRef(0);

  const loadFiles = useCallback(async (path: string, attempt = 1, seq?: number) => {
    // Requer conexão; NÃO exige isReady aqui (o files.ready pode ser perdido).
    if (!isConnected) return;
    // Reaproveita o seq no retry (mesma requisição) para que a resposta antiga
    // não sobrescreva a navegação mais recente.
    const mySeq = seq ?? ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const resp = await sendRequest('list', path);
      if (mySeq !== loadSeqRef.current) return; // resposta desatualizada — ignora
      if (resp.success) {
        setFiles(resp.entries ?? []);
      } else {
        setError(resp.error || 'Erro ao listar');
      }
      setLoading(false);
    } catch (err) {
      if (mySeq !== loadSeqRef.current) return; // desatualizada — ignora
      // Retry com backoff (evita perder o primeiro list por race de subscribe) —
      // mantém o loading ativo entre tentativas e aborta se o usuário já navegou.
      if (attempt < 3) {
        setTimeout(() => { if (mountedRef.current) loadFiles(path, attempt + 1, mySeq); }, 400 * attempt);
      } else {
        setError(`Erro ao listar: ${err instanceof Error ? err.message : String(err)}`);
        setLoading(false);
      }
    }
  }, [sendRequest, isConnected]);

  useEffect(() => {
    // Carrega assim que conecta (sem gate de isReady): o files.ready pode ser
    // perdido (NATS fire-and-forget), e o retry do loadFiles cobre a race de
    // subscribe. Isso torna a navegação imediata em vez de esperar 10s.
    if (isConnected) loadFiles(currentPath);
  }, [currentPath, isConnected, loadFiles]);

  // Fallback: se o agente já publicou files.ready antes do mount (reconexão),
  // o onReady garante o load mesmo sem o isReady ter sido observado.
  // Também usa o rootPath informado pelo agent como caminho inicial (em vez de
  // assumir C:\ fixo — o rootPath pode ser customizado no start da sessão).
  // O load em si é disparado pelo useEffect [currentPath, isConnected] acima.
  useEffect(() => {
    const off = onReady((info: FilesReadyInfo) => {
      // Ajusta o caminho inicial para o rootPath real do agent (uma vez).
      if (info?.rootPath) {
        const sep = info.rootPath.startsWith('/') ? '/' : '\\';
        const trimmed = info.rootPath.replace(/[\\/]+$/, '');
        isRootPath.current = trimmed ? trimmed + sep : sep;
        if (currentPath === initialRoot || currentPath === 'C:\\') {
          setCurrentPath(isRootPath.current); // dispara o load do caminho correto
        }
      }
      // Unidades lógicas para o seletor de disco. Campo ausente = agent
      // antigo (não mexe no que já existe); null/[] explícito = sessão sem
      // troca de disco (limpa para não oferecer unidade bloqueada).
      if (info && 'drives' in info) setDrives(Array.isArray(info.drives) ? info.drives : []);
    });
    return off;
  }, [onReady, currentPath, initialRoot]);

  // Fallback do seletor de disco: se o files.ready foi perdido (reconexão NATS),
  // consulta a ação "drives" assim que a conexão sobe.
  useEffect(() => {
    if (!isConnected) return;
    void refreshDrives();
  }, [isConnected, refreshDrives]);

  // Fecha o menu de discos ao clicar fora ou pressionar Esc.
  useEffect(() => {
    if (!driveMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (driveMenuRef.current && !driveMenuRef.current.contains(e.target as Node)) {
        setDriveMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setDriveMenuOpen(false); };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [driveMenuOpen]);

  const normalizePath = (p: string) => {
    const trimmed = p.replace(/[\\/]+$/, '');
    return p.startsWith('/') ? (trimmed || '/') : trimmed.toLowerCase();
  };

  // Raiz = final de volume Windows (C:\, D:\), raiz POSIX (/) OU o rootPath informado pelo agent.
  const isPosixPath = currentPath.startsWith('/');
  const isVolumeRoot = currentPath === '/' || /^[A-Za-z]:[\\/]$/.test(currentPath);
  const isRoot = isVolumeRoot || (isRootPath.current
    ? normalizePath(currentPath) === normalizePath(isRootPath.current)
    : false);

  // Unidade / ponto de montagem ativo (maior prefixo de d.root correspondente).
  const activeDrive = (() => {
    if (drives.length === 0) return null;
    if (isPosixPath) {
      const curNorm = currentPath.endsWith('/') ? currentPath : currentPath + '/';
      let best: DriveInfo | null = null;
      let bestLen = -1;
      for (const d of drives) {
        const rawRoot = (d.root || d.name || '').trim();
        if (!rawRoot.startsWith('/')) continue;
        const dRoot = rawRoot === '/' ? '/' : rawRoot.replace(/\/+$/, '') + '/';
        const matches = dRoot === '/'
          ? curNorm.startsWith('/')
          : curNorm === dRoot || curNorm.startsWith(dRoot);
        if (matches && dRoot.length > bestLen) {
          best = d;
          bestLen = dRoot.length;
        }
      }
      return best;
    }
    const curLower = currentPath.toLowerCase();
    let best: DriveInfo | null = null;
    let bestLen = -1;
    for (const d of drives) {
      const rawRoot = (d.root || d.name || '').trim().toLowerCase();
      if (!rawRoot) continue;
      const dRoot = rawRoot.endsWith('\\') || rawRoot.endsWith('/') ? rawRoot : rawRoot + '\\';
      if (curLower.startsWith(dRoot) && dRoot.length > bestLen) {
        best = d;
        bestLen = dRoot.length;
      }
    }
    return best;
  })();

  // Letra da unidade / ponto de montagem atual (para o botão do seletor de disco).
  const currentDrive = isPosixPath
    ? (activeDrive?.root || activeDrive?.name || '/')
    : (activeDrive?.name || currentPath.match(/^([A-Za-z]:)/)?.[1] || '');

  const goTo = (path: string) => {
    const usePosix = path.startsWith('/') || ((isPosixPath || isLinux) && !/^[A-Za-z]:/.test(path));
    const sep = usePosix ? '/' : '\\';
    const resolved = usePosix && !path.startsWith('/')
      ? (currentPath.endsWith('/') ? currentPath : currentPath + '/') + path.replace(/^\/+/, '')
      : path;
    setCurrentPath(resolved.endsWith('\\') || resolved.endsWith('/') ? resolved : resolved + sep);
  };

  const goUp = () => {
    // Já na raiz (volume, / ou rootPath custom) — não sobe.
    if (isRoot) return;
    if (currentPath.startsWith('/')) {
      const trimmed = currentPath.replace(/\/+$/, '');
      const idx = trimmed.lastIndexOf('/');
      setCurrentPath(idx <= 0 ? '/' : trimmed.slice(0, idx) + '/');
      return;
    }
    const trimmed = currentPath.replace(/[\\/]+$/, '');
    const parts = trimmed.split(/[\\/]/);
    parts.pop();
    if (parts.length === 0) return; // 'C:' — defensivo
    const parent = parts.length === 1 && /^[A-Za-z]:$/.test(parts[0])
      ? parts[0] + '\\' // 'C:' → 'C:\'
      : parts.join('\\') + '\\';
    setCurrentPath(parent);
  };

  const navigateTo = (dir: string) => {
    if (dir === '..') goUp();
    else goTo(dir);
  };

  // Sincroniza o input de caminho com o caminho efetivo.
  useEffect(() => {
    setPathInput(currentPath);
  }, [currentPath]);

  const submitPath = () => {
    const trimmed = pathInput.trim();
    if (!trimmed || trimmed === currentPath) {
      setPathInput(currentPath);
      return;
    }
    goTo(trimmed);
  };

  // ── Ações ──

  const runAction = async (label: string, fn: () => Promise<FilesResponse>) => {
    setBusy(label);
    busyRef.current = true;
    setError(null);
    setOpProgress(null);
    try {
      const resp = await fn();
      if (!resp.success) {
        setError(`${label}: ${resp.error || 'falha'}`);
        return false;
      }
      return true;
    } catch (err) {
      setError(`${label}: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    } finally {
      busyRef.current = false;
      setBusy(null);
      setOpProgress(null);
    }
  };

  const handleDownload = async (entry: FileEntry) => {
    if (entry.isDir) return;
    const tid = nextTransferId();
    setError(null);
    setBusy(`Download ${entry.name}`);

    const startedAt = performance.now();
    let loadedBytes = 0;
    let totalBytes = 0;
    let lastEmit = 0;
    let writer: FsWriter | null = null;
    let closed = false;
    const memoryChunks: Uint8Array[] = [];

    // Atualiza a barra de progresso com throttle (~150ms) — suficiente para
    // indicar o andamento sem custo de re-render por chunk.
    const emitProgress = (force = false) => {
      const now = performance.now();
      if (!force && now - lastEmit < 150) return;
      lastEmit = now;
      const elapsed = (now - startedAt) / 1000;
      const speedBps = elapsed > 0 ? loadedBytes / elapsed : 0;
      const etaSeconds = speedBps > 0 && totalBytes > 0 ? (totalBytes - loadedBytes) / speedBps : null;
      setTransfers((prev) => {
        const next = new Map(prev);
        next.set(tid, { id: tid, kind: 'download', name: entry.name, loadedBytes, totalBytes, speedBps, etaSeconds });
        return next;
      });
    };

    try {
      // File System Access API: grava direto em disco (sem limite de memória),
      // permitindo baixar arquivos grandes (1GB+) sem truncar em ~500MB.
      const picker = (window as unknown as { showSaveFilePicker?: (opts?: { suggestedName?: string }) => Promise<FsFileHandle> }).showSaveFilePicker;
      if (typeof picker === 'function') {
        try {
          const handle = await picker({ suggestedName: entry.name });
          writer = (await handle.createWritable()).getWriter();
        } catch (e) {
          if ((e as DOMException)?.name === 'AbortError') {
            setBusy(null); // usuário cancelou o diálogo de salvar
            return;
          }
          writer = null; // não suportado → fallback para blob em memória
        }
      }

      if (cancelTransfersRef.current.has(tid) || !mountedRef.current) {
        throw new Error('Download cancelado');
      }
      const firstResp = await sendRequest('get', entry.path, undefined, { chunkIndex: 0, chunkSize: effectiveChunkSize });
      if (!firstResp.success) {
        setError(`Download ${entry.name}: ${firstResp.error || 'falha'}`);
        return;
      }
      const firstBytes = decodeFileData(firstResp.data);
      totalBytes = firstResp.size ?? 0;
      const totalChunks = Math.max(1, firstResp.totalChunks ?? 1);

      if (firstBytes.length > 0) {
        loadedBytes += firstBytes.length;
        if (writer) {
          await writer.write(firstBytes);
        } else {
          memoryChunks.push(firstBytes);
        }
        emitProgress();
      }

      if (totalChunks > 1) {
        const buffered = new Map<number, Uint8Array>();
        let nextFetch = 1;
        let nextToWrite = 1;
        let flushQueue = Promise.resolve();
        let aborted = false;

        const enqueueFlush = () => {
          flushQueue = flushQueue.then(async () => {
            while (buffered.has(nextToWrite)) {
              const bytes = buffered.get(nextToWrite)!;
              buffered.delete(nextToWrite);
              nextToWrite++;
              if (bytes.length > 0) {
                loadedBytes += bytes.length;
                if (writer) {
                  await writer.write(bytes);
                } else {
                  memoryChunks.push(bytes);
                }
                emitProgress();
              }
            }
          });
          return flushQueue;
        };

        const workerCount = Math.min(TRANSFER_WINDOW, totalChunks - 1);
        await Promise.all(
          Array.from({ length: workerCount }, async () => {
            while (!aborted) {
              if (cancelTransfersRef.current.has(tid) || !mountedRef.current) {
                aborted = true;
                throw new Error('Download cancelado');
              }
              const chunkIdx = nextFetch++;
              if (chunkIdx >= totalChunks) return;
              const resp = await sendRequest('get', entry.path, undefined, { chunkIndex: chunkIdx, chunkSize: effectiveChunkSize });
              if (cancelTransfersRef.current.has(tid) || !mountedRef.current) {
                aborted = true;
                throw new Error('Download cancelado');
              }
              if (!resp.success) {
                aborted = true;
                throw new Error(resp.error || 'falha');
              }
              buffered.set(chunkIdx, decodeFileData(resp.data));
              await enqueueFlush();
            }
          }),
        );
        await flushQueue;
      }

      emitProgress(true);

      if (writer) {
        await writer.close();
        closed = true;
      } else {
        const blob = new Blob(memoryChunks.map((c) => c.slice().buffer as ArrayBuffer), { type: 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = entry.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }

      // Mantém a barra em 100% por um instante antes de limpar.
      setTimeout(() => {
        if (!mountedRef.current) return;
        setTransfers((prev) => { const next = new Map(prev); next.delete(tid); return next; });
      }, 800);
    } catch (err) {
      // Remove a barra da transferência cancelada/com erro.
      setTransfers((prev) => { const next = new Map(prev); next.delete(tid); return next; });
      if (!cancelTransfersRef.current.has(tid)) {
        setError(`Download ${entry.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    } finally {
      cancelTransfersRef.current.delete(tid);
      if (writer && !closed) {
        try { await writer.abort(); } catch { /* noop */ }
      }
      setBusy(null);
    }
  };

  const handleUpload = async (file: File) => {
    const targetPath = currentPath + file.name;
    const tid = nextTransferId();
    setError(null);
    setBusy(`Upload ${file.name}`);

    const totalChunks = Math.max(1, Math.ceil(file.size / effectiveChunkSize));
    const startedAt = performance.now();
    let loadedBytes = 0;
    let lastEmit = 0;

    const emitProgress = (force = false) => {
      const now = performance.now();
      if (!force && now - lastEmit < 150) return;
      lastEmit = now;
      const elapsed = (now - startedAt) / 1000;
      const speedBps = elapsed > 0 ? loadedBytes / elapsed : 0;
      const etaSeconds = speedBps > 0 ? (file.size - loadedBytes) / speedBps : null;
      setTransfers((prev) => {
        const next = new Map(prev);
        next.set(tid, { id: tid, kind: 'upload', name: file.name, loadedBytes, totalBytes: file.size, speedBps, etaSeconds });
        return next;
      });
    };

    try {
      const sendChunk = async (chunkIdx: number) => {
        if (cancelTransfersRef.current.has(tid) || !mountedRef.current) {
          throw new Error('Upload cancelado');
        }
        const start = chunkIdx * effectiveChunkSize;
        const end = Math.min(start + effectiveChunkSize, file.size);
        const chunk = new Uint8Array(await file.slice(start, end).arrayBuffer());
        const resp = await sendRequest('put', targetPath, chunk, { chunkIndex: chunkIdx, chunkSize: effectiveChunkSize, totalChunks });
        if (!resp.success) {
          throw new Error(resp.error || 'falha no upload');
        }
        loadedBytes += chunk.length;
        emitProgress();
      };

      // Chunk 0 primeiro para criar/truncar o .tmp no agent antes dos demais.
      await sendChunk(0);

      if (totalChunks > 2) {
        let nextIdx = 1;
        const lastMiddle = totalChunks - 2;
        let aborted = false;
        const workerCount = Math.min(TRANSFER_WINDOW, lastMiddle);
        await Promise.all(
          Array.from({ length: workerCount }, async () => {
            while (!aborted) {
              if (cancelTransfersRef.current.has(tid) || !mountedRef.current) {
                aborted = true;
                throw new Error('Upload cancelado');
              }
              const chunkIdx = nextIdx++;
              if (chunkIdx > lastMiddle) return;
              try {
                await sendChunk(chunkIdx);
              } catch (err) {
                aborted = true;
                throw err;
              }
            }
          }),
        );
      }

      // Último chunk somente após todos os anteriores (dispara os.Rename no agent).
      if (totalChunks > 1) {
        await sendChunk(totalChunks - 1);
      }

      emitProgress(true);
      setTimeout(() => {
        if (!mountedRef.current) return;
        setTransfers((prev) => { const next = new Map(prev); next.delete(tid); return next; });
      }, 800);
      if (isConnected) loadFiles(currentPath);
    } catch (err) {
      setTransfers((prev) => { const next = new Map(prev); next.delete(tid); return next; });
      // Em QUALQUER interrupção (cancelamento explícito, falha de rede/timeout,
      // ou erro do agente via resp.success=false), notifica o agente para apagar
      // o .tmp parcial que ficou no destino remoto. Fire-and-forget: não bloqueia
      // e ignora erro (o agente pode já ter limpado em outra via).
      sendRequest('delete', targetPath).catch(() => {});
      if (!cancelTransfersRef.current.has(tid)) {
        setError(`Upload ${file.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    } finally {
      cancelTransfersRef.current.delete(tid);
      setBusy(null);
    }
  };

  const handleRename = async (entry: FileEntry) => {
    openPrompt(
      `Renomear "${entry.name}"`,
      'Novo nome',
      entry.name,
      async (newName) => {
        if (!newName || newName === entry.name) return;
        const lastSep = Math.max(entry.path.lastIndexOf('/'), entry.path.lastIndexOf('\\'));
        const newPath = (lastSep >= 0 ? entry.path.slice(0, lastSep + 1) : '') + newName;
        const ok = await runAction(`Renomear ${entry.name}`, () => sendRequest('rename', entry.path, undefined, { newPath }));
        if (ok) loadFiles(currentPath);
      },
    );
  };

  const handleDelete = async (entry: FileEntry) => {
    openConfirm(
      `Apagar "${entry.name}"?`,
      entry.isDir ? 'Esta ação apagará a pasta e todo o seu conteúdo (recursivo).' : 'Esta ação apagará o arquivo permanentemente.',
      async () => {
        const ok = await runAction(`Apagar ${entry.name}`, () => sendRequest('delete', entry.path));
        if (ok) loadFiles(currentPath);
      },
    );
  };

  const handleMkdir = async () => {
    openPrompt('Nova pasta', 'Nome da nova pasta', '', async (name) => {
      if (!name) return;
      const ok = await runAction(`Criar pasta ${name}`, () => sendRequest('mkdir', currentPath + name));
      if (ok) loadFiles(currentPath);
    });
  };

  const handleRefresh = () => {
    loadFiles(currentPath);
    void refreshDrives(); // ex.: pendrive plugado depois do início da sessão
  };

  // ── Clipboard (copiar/recortar/colar) ──
  const [clipboard, setClipboard] = useState<{ path: string; cut: boolean; paths?: string[] } | null>(null);

  const handleCopy = (entry: FileEntry) => {
    setClipboard({ path: entry.path, cut: false, paths: [entry.path] });
    setError(null);
  };

  const handleCut = (entry: FileEntry) => {
    setClipboard({ path: entry.path, cut: true, paths: [entry.path] });
    setError(null);
  };

  const handlePaste = async () => {
    if (!clipboard) return;
    const paths = clipboard.paths ?? [clipboard.path];
    if (paths.some((src) => {
      const name = src.split(/[\\/]/).pop() || '';
      return src === currentPath + name;
    })) {
      setError('Origem e destino são o mesmo caminho.');
      return;
    }
    const results = await Promise.allSettled(
      paths.map((src) => {
        const name = src.split(/[\\/]/).pop() || '';
        const dest = currentPath + name;
        return runAction(
          `${clipboard.cut ? 'Mover' : 'Copiar'} ${name}`,
          () => sendRequest(clipboard.cut ? 'move' : 'copy', src, undefined, { newPath: dest }),
        );
      }),
    );
    const anyOk = results.some((r) => r.status === 'fulfilled' && r.value === true);
    if (anyOk) {
      setClipboard(null);
      loadFiles(currentPath);
    }
  };

  const handleZip = async (entry: FileEntry) => {
    const name = entry.name + '.zip';
    const ok = await runAction(`Compactar ${entry.name}`, () =>
      sendRequest('zip', entry.path, undefined, { newPath: currentPath + name, paths: [entry.path] }),
    );
    if (ok) loadFiles(currentPath);
  };

  // Compacta múltiplos itens selecionados em um único .zip.
  const handleZipSelection = async () => {
    if (selectedPaths.size === 0) return;
    const list = [...selectedPaths];
    // Nome do zip: usa o primeiro item ou "selecao".
    const first = list[0].split(/[\\/]/).pop() || 'selecao';
    const zipName = first.replace(/\.[^.]+$/, '') + '.zip';
    const ok = await runAction(`Compactar ${list.length} item(ns)`, () =>
      sendRequest('zip', list[0], undefined, { newPath: currentPath + zipName, paths: list }),
    );
    if (ok) {
      clearSelection();
      loadFiles(currentPath);
    }
  };

  const handleUnzip = async (entry: FileEntry) => {
    if (entry.isDir) return;
    const base = entry.name.replace(/\.zip$/i, '') || 'extraido';
    const dest = currentPath + base;
    const ok = await runAction(`Descompactar ${entry.name}`, () =>
      sendRequest('unzip', entry.path, undefined, { newPath: dest }),
    );
    if (ok) loadFiles(currentPath);
  };

  // ── Múltipla seleção ──
  const isSelected = (path: string) => selectedPaths.has(path);

  const toggleSelect = (entry: FileEntry, additive: boolean) => {
    setSelectedPaths((prev) => {
      const next = additive ? new Set(prev) : new Set<string>();
      if (next.has(entry.path)) next.delete(entry.path);
      else next.add(entry.path);
      return next;
    });
  };

  const handleRowClick = (f: FileEntry, e: React.MouseEvent) => {
    // Atalho (junction/symlink): o agent já resolveu o alvo no list — isDir
    // reflete o tipo real. Diretório navega; arquivo de link navega para a
    // pasta contida no alvo (comportamento do Explorer ao "abrir" o atalho).
    if (f.isLink && !f.isDir) {
      const target = f.linkTarget?.trim();
      if (target) {
        // Se o alvo aponta para um arquivo (tem extensão), navega para a pasta pai.
        const looksLikeFile = /\.[A-Za-z0-9]+$/.test(target);
        const rawDir = looksLikeFile
          ? target.replace(/[\\/][^\\/]+$/, '')
          : target;
        const dir = looksLikeFile && !rawDir && target.startsWith('/') ? '/' : rawDir;
        if (dir && /^([A-Za-z]:[\\/]|\/)/.test(dir)) {
          setSelectedPaths(new Set());
          goTo(dir);
          return;
        }
      }
    }
    if (f.isDir) {
      // Clique simples em pasta sempre navega (com Ctrl/Shift ainda seleciona,
      // mas navegação é a ação natural — mantém UX de explorador simples).
      if (e.ctrlKey || e.metaKey || e.shiftKey) {
        toggleSelect(f, true);
      } else {
        setSelectedPaths(new Set());
        navigateTo(f.path);
      }
      return;
    }
    // Arquivo: Ctrl/⌘ alterna; Shift adiciona; clique simples seleciona só este.
    toggleSelect(f, e.ctrlKey || e.metaKey || e.shiftKey);
  };

  const clearSelection = () => setSelectedPaths(new Set());

  const handleCopySelection = () => {
    if (selectedPaths.size === 0) return;
    // Clipboard multi-item: guarda a lista de paths.
    setClipboard({ path: [...selectedPaths][0], cut: false, paths: [...selectedPaths] });
    setError(null);
  };

  const handleCutSelection = () => {
    if (selectedPaths.size === 0) return;
    setClipboard({ path: [...selectedPaths][0], cut: true, paths: [...selectedPaths] });
    setError(null);
  };

  const handleDeleteSelection = () => {
    if (selectedPaths.size === 0) return;
    const list = [...selectedPaths];
    openConfirm(
      `Apagar ${list.length} item(ns)?`,
      'Estes itens serão apagados permanentemente.',
      async () => {
        let ok = false;
        for (const p of list) {
          ok = await runAction(`Apagar`, () => sendRequest('delete', p)) || ok;
        }
        if (ok) {
          clearSelection();
          loadFiles(currentPath);
        }
      },
    );
  };

  // ── Menu de contexto (clique direito) ──
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; entry: FileEntry | null } | null>(null);
  const [ctxPos, setCtxPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const ctxMenuRef = useRef<HTMLDivElement | null>(null);

  const openContextMenu = (e: React.MouseEvent, entry: FileEntry | null) => {
    e.preventDefault();
    e.stopPropagation();
    // Clique direito em um item não selecionado: seleciona só ele (contexto
    // natural). Se já está na seleção múltipla, preserva a seleção.
    if (entry && !selectedPaths.has(entry.path)) {
      setSelectedPaths(new Set([entry.path]));
    }
    setCtxMenu({ x: e.clientX, y: e.clientY, entry });
    setCtxPos({ left: e.clientX, top: e.clientY });
  };

  // Reposiciona o menu se ele estourar os limites da viewport.
  useLayoutEffect(() => {
    if (!ctxMenu) return;
    const el = ctxMenuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const margin = 8;
    let left = ctxMenu.x;
    let top = ctxMenu.y;
    if (left + rect.width + margin > window.innerWidth) {
      left = Math.max(margin, window.innerWidth - rect.width - margin);
    }
    if (top + rect.height + margin > window.innerHeight) {
      top = Math.max(margin, window.innerHeight - rect.height - margin);
    }
    if (left !== ctxPos.left || top !== ctxPos.top) setCtxPos({ left, top });
  }, [ctxMenu, ctxPos.left, ctxPos.top]);

  // Fecha o menu ao clicar fora ou pressionar Esc.
  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setCtxMenu(null); };
    window.addEventListener('click', close);
    window.addEventListener('contextmenu', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('contextmenu', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [ctxMenu]);

  const runCtx = (fn: () => void) => {
    setCtxMenu(null);
    fn();
  };

  return (
    <div className="flex flex-col h-full bg-background text-foreground">
      {/* Toolbar */}
      <div className="flex items-center gap-1 px-3 py-1 bg-surface border-b border-border text-xs">
        <FileIcon isDir />
        <input
          value={pathInput}
          onChange={(e) => setPathInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submitPath();
            if (e.key === 'Escape') setPathInput(currentPath);
          }}
          onBlur={() => setPathInput(currentPath)}
          spellCheck={false}
          className="flex-1 min-w-0 bg-transparent font-mono text-foreground text-xs px-1 py-0.5 rounded border border-transparent focus:border-accent focus:outline-none"
          title="Caminho atual — pressione Enter para navegar"
        />
        {/* Seletor de disco: só aparece quando o agent oferece outras unidades
            (rootPath em raiz de volume). Sem ele, o operador precisaria digitar
            D:\ na mão — e o sandbox bloqueava. */}
        {drives.length > 0 && (
          <div className="relative" ref={driveMenuRef}>
            <button
              className="inline-flex items-center gap-1 px-2 py-1 bg-surface-hover text-muted-foreground rounded hover:bg-border hover:text-foreground disabled:opacity-50"
              onClick={() => {
                setDriveMenuOpen((open) => !open);
                void refreshDrives();
              }}
              disabled={!isConnected}
              title="Selecionar disco"
              aria-label="Selecionar disco"
              aria-haspopup="menu"
              aria-expanded={driveMenuOpen}
            >
              <Icon name="storage" className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="font-mono">{currentDrive || 'Disco'}</span>
              <Icon name="expand_more" className="h-3 w-3" aria-hidden="true" />
            </button>
            {driveMenuOpen && (
              <div
                role="menu"
                aria-label="Discos disponíveis"
                className="absolute right-0 top-full mt-1 z-50 w-72 max-h-80 overflow-y-auto bg-surface border border-border rounded-lg shadow-xl py-1 text-xs"
              >
                {drives.map((d) => {
                  const isCurrent = activeDrive
                    ? (activeDrive.root || activeDrive.name) === (d.root || d.name)
                    : (!isPosixPath && currentDrive.toLowerCase() === d.name.toLowerCase());
                  return (
                    <button
                      key={d.root || d.name}
                      role="menuitem"
                      aria-current={isCurrent ? 'true' : undefined}
                      disabled={!d.ready}
                      onClick={() => {
                        setDriveMenuOpen(false);
                        setSelectedPaths(new Set());
                        goTo(d.root);
                      }}
                      className={`w-full px-3 py-1.5 text-left hover:bg-surface-hover disabled:opacity-50 disabled:cursor-not-allowed ${isCurrent ? 'bg-surface-hover' : ''}`}
                      title={d.ready ? `Abrir ${d.root}` : `${d.root} sem mídia`}
                    >
                      <span className="flex items-center gap-2">
                        <Icon name="storage" className={`h-3.5 w-3.5 shrink-0 ${isCurrent ? 'text-accent' : 'text-muted-foreground'}`} aria-hidden="true" />
                        <span className={`font-mono ${isCurrent ? 'text-accent' : 'text-foreground'}`}>{d.root}</span>
                        <span className="min-w-0 flex-1 truncate text-muted-foreground">
                          {d.label || driveTypeLabel(d.type)}
                        </span>
                      </span>
                      <span className="mt-0.5 ml-5 block text-[11px] text-muted">
                        {d.ready
                          ? `${driveTypeLabel(d.type)}${typeof d.freeBytes === 'number' && d.freeBytes > 0 ? ` · ${formatSize(d.freeBytes)} livres` : ''}`
                          : 'sem mídia'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
        <button
          className="inline-flex items-center justify-center px-2 py-1 bg-surface-hover text-muted-foreground rounded hover:bg-border hover:text-foreground disabled:opacity-50"
          onClick={handleRefresh}
          disabled={loading || !isConnected}
          title="Atualizar"
          aria-label="Atualizar"
        >
          <Icon name="refresh" className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          className="inline-flex items-center gap-1 px-2 py-1 bg-surface-hover text-muted-foreground rounded hover:bg-border hover:text-foreground disabled:opacity-50"
          onClick={handleMkdir}
          disabled={busy !== null || !isConnected}
          title="Nova pasta"
        >
          <Icon name="create_new_folder" className="h-3.5 w-3.5" aria-hidden="true" />
          Pasta
        </button>
        <button
          className="inline-flex items-center gap-1 px-2 py-1 bg-surface-hover text-muted-foreground rounded hover:bg-border hover:text-foreground disabled:opacity-50"
          onClick={() => fileInputRef.current?.click()}
          disabled={busy !== null || !isConnected}
          title="Enviar arquivo para o PC remoto"
        >
          <Icon name="upload" className="h-3.5 w-3.5" aria-hidden="true" />
          Upload
        </button>
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleUpload(f);
            e.target.value = '';
          }}
        />
        {clipboard && (
          <button
            className="inline-flex items-center gap-1 px-2 py-1 bg-accent/20 text-accent rounded hover:bg-accent/30 disabled:opacity-50"
            onClick={handlePaste}
            disabled={busy !== null || !isConnected}
            title={`Colar ${clipboard.cut ? '(recortado)' : '(copiado)'}: ${clipboard.path}`}
          >
            <Icon name="content_paste" className="h-3.5 w-3.5" aria-hidden="true" />
            Colar {clipboard.cut ? '(mover)' : ''}
          </button>
        )}
      </div>

      {/* Status / error banner */}
      {busy && transfers.size === 0 && !opProgress && (
        <div className="px-3 py-1.5 bg-accent/20 text-accent text-xs">{busy}...</div>
      )}
      {transfers.size > 0 && (
        <div className="border-b border-border">
          {[...transfers.values()].map((t) => (
            <TransferProgressBar
              key={t.id}
              transfer={t}
              onCancel={() => { cancelTransfersRef.current.add(t.id); }}
            />
          ))}
        </div>
      )}
      {opProgress && transfers.size === 0 && (
        <OperationProgressBar label={busy ?? 'Operação'} progress={opProgress} />
      )}
      {error && (
        <div className="px-3 py-1.5 bg-danger/20 text-danger text-xs">{error}</div>
      )}
      {!isConnected && (
        <div className="px-3 py-1.5 bg-warning/20 text-warning text-xs">
          Conectando ao agent... (aguardando NATS)
        </div>
      )}

      {/* File list */}
      <div
        className="flex-1 min-h-0 overflow-auto"
        onContextMenu={(e) => openContextMenu(e, null)}
      >
        {loading ? (
          <div className="flex items-center justify-center h-full text-muted text-sm">Carregando...</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface text-muted text-xs uppercase">
              <tr>
                <th className="text-left px-3 py-1.5 w-8"></th>
                <th className="text-left px-3 py-1.5">Nome</th>
                <th className="text-right px-3 py-1.5 w-24">Tamanho</th>
                <th className="text-right px-3 py-1.5 w-40">Modificado</th>
              </tr>
            </thead>
            <tbody>
              {!isRoot && (
                <tr
                  className="hover:bg-surface-hover cursor-pointer border-b border-border"
                  onClick={() => navigateTo('..')}
                  onContextMenu={(e) => openContextMenu(e, null)}
                >
                  <td className="px-3 py-1.5"><FileIcon parent /></td>
                  <td className="px-3 py-1.5 text-muted-foreground">..</td>
                  <td></td><td></td>
                </tr>
              )}
              {files.map((f) => (
                <tr
                  key={f.path || f.name}
                  className={`hover:bg-surface-hover border-b border-border ${f.isDir ? 'cursor-pointer' : 'cursor-default'} ${isSelected(f.path) ? 'bg-surface-hover' : ''} ${f.isHidden ? 'opacity-70' : ''}`}
                  onClick={(e) => handleRowClick(f, e)}
                  onContextMenu={(e) => openContextMenu(e, f)}
                >
                  <td className="px-3 py-1.5 whitespace-nowrap"><FileIcon name={f.name} isDir={f.isDir} isLink={f.isLink} isHidden={f.isHidden} /></td>
                  <td className="px-3 py-1.5 font-mono whitespace-nowrap" title={f.isLink && f.linkTarget ? `${f.name} → ${f.linkTarget}` : f.isHidden ? `${f.name} (oculto)` : f.name}>
                    {f.name}
                    {f.isHidden && (
                      <span
                        className="ml-2 px-1.5 py-0.5 rounded bg-surface-hover text-muted text-[11px] align-middle inline-block"
                        title="Item oculto"
                      >
                        oculto
                      </span>
                    )}
                    {f.isLink && f.linkTarget && (
                      <span
                        className="ml-2 px-1.5 py-0.5 rounded bg-surface-hover text-muted-foreground text-[11px] align-middle inline-block max-w-[40ch] overflow-hidden text-ellipsis whitespace-nowrap"
                        title={`Atalho para: ${f.linkTarget}`}
                      >
                        ↗ {f.linkTarget}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-right text-muted font-mono text-xs">{f.isDir ? '—' : formatSize(f.size)}</td>
                  <td className="px-3 py-1.5 text-right text-muted text-xs">{f.modTime.slice(0, 10)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Menu de contexto (clique direito) */}
      {ctxMenu && (
        <div
          ref={ctxMenuRef}
          className="fixed z-50 min-w-[180px] max-w-[280px] bg-surface border border-border rounded-lg shadow-xl py-1 text-xs overflow-y-auto"
          style={{ left: ctxPos.left, top: ctxPos.top, maxHeight: '90vh' }}
          onClick={(e) => e.stopPropagation()}
        >
          {ctxMenu.entry && (
            <>
              {selectedPaths.size <= 1 && !ctxMenu.entry.isDir && (
                <button
                  className="inline-flex items-center gap-2 w-full px-3 py-1.5 text-foreground hover:bg-surface-hover"
                  onClick={() => runCtx(() => handleDownload(ctxMenu.entry!))}
                >
                  <Icon name="download" className="h-3.5 w-3.5" aria-hidden="true" />
                  Baixar
                </button>
              )}
              <button
                className="inline-flex items-center gap-2 w-full px-3 py-1.5 text-foreground hover:bg-surface-hover"
                onClick={() => runCtx(() => { selectedPaths.size > 1 ? handleCopySelection() : handleCopy(ctxMenu.entry!); })}
              >
                <Icon name="content_copy" className="h-3.5 w-3.5" aria-hidden="true" />
                {selectedPaths.size > 1 ? `Copiar (${selectedPaths.size})` : 'Copiar'}
              </button>
              <button
                className="inline-flex items-center gap-2 w-full px-3 py-1.5 text-foreground hover:bg-surface-hover"
                onClick={() => runCtx(() => { selectedPaths.size > 1 ? handleCutSelection() : handleCut(ctxMenu.entry!); })}
              >
                <Icon name="content_cut" className="h-3.5 w-3.5" aria-hidden="true" />
                {selectedPaths.size > 1 ? `Recortar (${selectedPaths.size})` : 'Recortar'}
              </button>
              {selectedPaths.size <= 1 && (
                <>
                  <button
                    className="inline-flex items-center gap-2 w-full px-3 py-1.5 text-foreground hover:bg-surface-hover"
                    onClick={() => runCtx(() => handleRename(ctxMenu.entry!))}
                  >
                    <Icon name="edit" className="h-3.5 w-3.5" aria-hidden="true" />
                    Renomear
                  </button>
                  {!ctxMenu.entry.isDir && ctxMenu.entry.name.toLowerCase().endsWith('.zip') && (
                    <button
                      className="inline-flex items-center gap-2 w-full px-3 py-1.5 text-foreground hover:bg-surface-hover"
                      onClick={() => runCtx(() => handleUnzip(ctxMenu.entry!))}
                    >
                      <Icon name="all_inbox" className="h-3.5 w-3.5" aria-hidden="true" />
                      Descompactar
                    </button>
                  )}
                </>
              )}
              <button
                className="inline-flex items-center gap-2 w-full px-3 py-1.5 text-foreground hover:bg-surface-hover"
                onClick={() => runCtx(() => { selectedPaths.size > 1 ? handleZipSelection() : handleZip(ctxMenu.entry!); })}
              >
                <Icon name="folder_zip" className="h-3.5 w-3.5" aria-hidden="true" />
                {selectedPaths.size > 1 ? `Compactar (${selectedPaths.size})` : 'Compactar (.zip)'}
              </button>
              <div className="my-1 border-t border-border" />
              <button
                className="inline-flex items-center gap-2 w-full px-3 py-1.5 text-danger hover:bg-danger/20"
                onClick={() => runCtx(() => { selectedPaths.size > 1 ? handleDeleteSelection() : handleDelete(ctxMenu.entry!); })}
              >
                <Icon name="delete" className="h-3.5 w-3.5" aria-hidden="true" />
                {selectedPaths.size > 1 ? `Apagar (${selectedPaths.size})` : 'Apagar'}
              </button>
            </>
          )}
          {!ctxMenu.entry && (
            <>
              <button
                className="inline-flex items-center gap-2 w-full px-3 py-1.5 text-foreground hover:bg-surface-hover"
                onClick={() => runCtx(handleMkdir)}
              >
                <Icon name="create_new_folder" className="h-3.5 w-3.5" aria-hidden="true" />
                Nova pasta
              </button>
              <button
                className="inline-flex items-center gap-2 w-full px-3 py-1.5 text-foreground hover:bg-surface-hover"
                onClick={() => runCtx(() => fileInputRef.current?.click())}
              >
                <Icon name="upload" className="h-3.5 w-3.5" aria-hidden="true" />
                Upload
              </button>
              <button
                className="inline-flex items-center gap-2 w-full px-3 py-1.5 text-foreground hover:bg-surface-hover"
                onClick={() => runCtx(handleRefresh)}
              >
                <Icon name="refresh" className="h-3.5 w-3.5" aria-hidden="true" />
                Atualizar
              </button>
              {clipboard && (
                <button
                  className="inline-flex items-center gap-2 w-full px-3 py-1.5 text-accent hover:bg-surface-hover"
                  onClick={() => runCtx(handlePaste)}
                >
                  <Icon name="content_paste" className="h-3.5 w-3.5" aria-hidden="true" />
                  Colar {clipboard.cut ? '(mover)' : ''}
                </button>
              )}
            </>
          )}
        </div>
      )}

      {/* Modal inline (prompt/confirm) */}
      {modal && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-overlay" onClick={closeModal}>
          <div
            className="bg-surface border border-border rounded-lg shadow-xl w-96 max-w-[90%] p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-semibold text-foreground mb-2">{modal.title}</h3>
            {modal.message && <p className="text-xs text-muted-foreground mb-3">{modal.message}</p>}
            {modal.inputLabel !== undefined && (
              <label className="block text-xs text-muted-foreground mb-1">{modal.inputLabel}</label>
            )}
            {modal.inputLabel !== undefined && (
              <input
                autoFocus
                value={modalInput}
                onChange={(e) => setModalInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') submitModal(); if (e.key === 'Escape') closeModal(); }}
                className="w-full bg-surface border border-border rounded px-2 py-1.5 text-sm text-foreground mb-3 focus:outline-none focus:border-accent"
              />
            )}
            <div className="flex justify-end gap-2">
              <button
                className="px-3 py-1.5 rounded text-xs bg-surface-hover text-foreground hover:bg-border"
                onClick={closeModal}
              >
                Cancelar
              </button>
              <button
                className={`px-3 py-1.5 rounded text-xs font-medium ${modal.danger ? 'bg-danger text-white hover:bg-danger/80' : 'bg-accent text-white hover:bg-accent/80'}`}
                onClick={submitModal}
              >
                {modal.confirmLabel ?? 'OK'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Barra de progresso de transferência (upload/download) com percentual,
// velocidade média e tempo estimado de conclusão.
function TransferProgressBar({ transfer, onCancel }: { transfer: TransferState; onCancel: () => void }) {
  const pct = transfer.totalBytes > 0
    ? Math.min(100, (transfer.loadedBytes / transfer.totalBytes) * 100)
    : 0;
  const isUpload = transfer.kind === 'upload';
  return (
    <div className="px-3 py-2 bg-surface border-b border-border text-xs">
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className="flex min-w-0 items-center gap-1 text-foreground">
          {isUpload ? <Icon name="arrow_upward" className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <Icon name="arrow_downward" className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
          <span className="truncate">{transfer.name}</span>
        </span>
        <span className="text-muted-foreground whitespace-nowrap">
          {formatSize(transfer.loadedBytes)} / {formatSize(transfer.totalBytes)} ({pct.toFixed(0)}%)
        </span>
        <button
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-danger/70 hover:bg-danger text-white disabled:opacity-50"
          onClick={onCancel}
          title={`Cancelar ${isUpload ? 'upload' : 'download'}`}
        >
          <Icon name="close" className="h-3.5 w-3.5" aria-hidden="true" />
          Cancelar
        </button>
      </div>
      <div className="w-full h-2 bg-surface-hover rounded overflow-hidden">
        <div
          className={`h-full transition-[width] duration-150 ease-linear ${isUpload ? 'bg-accent' : 'bg-success'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="flex items-center justify-between mt-1 text-muted">
        <span>{formatSpeed(transfer.speedBps)}</span>
        <span>Restante: {formatEta(transfer.etaSeconds)}</span>
      </div>
    </div>
  );
}

// Barra de progresso de operações longas no agent (copy/move/zip/unzip),
// alimentada pelos eventos files.progress.
function OperationProgressBar({ label, progress }: { label: string; progress: { loaded: number; total: number } }) {
  const pct = progress.total > 0
    ? Math.min(100, (progress.loaded / progress.total) * 100)
    : 0;
  return (
    <div className="px-3 py-2 bg-surface border-b border-border text-xs">
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className="text-foreground truncate">{label}</span>
        <span className="text-muted-foreground whitespace-nowrap">
          {formatSize(progress.loaded)} / {formatSize(progress.total)} ({pct.toFixed(0)}%)
        </span>
      </div>
      <div className="w-full h-2 bg-surface-hover rounded overflow-hidden">
        <div
          className="h-full transition-[width] duration-150 ease-linear bg-primary"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
