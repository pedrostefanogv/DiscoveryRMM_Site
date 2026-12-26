// ─────────────────────────────────────────────────────────────────────────────
// POSIÇÃO DO HUD DE CHAMADA — regras puras, sem React.
//
// O HUD vive DENTRO da raiz da sessão remota (que é o elemento que entra em
// fullscreen). Este módulo só calcula onde ele cabe e guarda a preferência
// local; não conhece chamada, mídia nem sessão remota.
// ─────────────────────────────────────────────────────────────────────────────

/** Canto superior esquerdo do HUD, em px, relativo ao contêiner de limites. */
export interface HudPosition {
  x: number;
  y: number;
}

/** Tamanho do contêiner visível e tamanho REAL do HUD no momento da medida. */
export interface HudBounds {
  width: number;
  height: number;
  hudWidth: number;
  hudHeight: number;
}

/** Chave estável da preferência local do operador (não é dado de servidor). */
export const SUPPORT_CALL_HUD_STORAGE_KEY = 'discovery.supportCall.hudPosition';

/** Margem mínima entre o HUD e a borda do contêiner. */
export const SUPPORT_CALL_HUD_MARGIN = 12;

/**
 * Deslocamento vertical padrão no canto superior direito para não colidir com
 * o card de métricas da tela remota (`top-2 right-2`, ~36px de altura).
 */
export const SUPPORT_CALL_HUD_TOP_OFFSET = 52;

function safeMargin(margin: number): number {
  return Number.isFinite(margin) && margin >= 0 ? margin : SUPPORT_CALL_HUD_MARGIN;
}

function finiteSize(value: number, min = 0): number {
  return Number.isFinite(value) ? Math.max(min, value) : min;
}

/**
 * Limita a posição do HUD ao contêiner visível.
 *
 * - Dimensões inválidas/zeradas não podem produzir NaN ou coordenada negativa:
 *   o HUD ancora na margem.
 * - Se o HUD for maior que o contêiner, ancora na margem para a alça continuar
 *   alcançável (não existe posição em que ele caiba inteiro).
 * - A função não altera a posição desejada guardada pelo chamador: encolher e
 *   depois aumentar a janela devolve o lugar original.
 */
export function clampHudPosition(
  pos: HudPosition,
  bounds: HudBounds,
  margin: number = SUPPORT_CALL_HUD_MARGIN,
): HudPosition {
  const edge = safeMargin(margin);
  const containerW = finiteSize(bounds.width);
  const containerH = finiteSize(bounds.height);
  const hudW = finiteSize(bounds.hudWidth);
  const hudH = finiteSize(bounds.hudHeight);

  if (containerW <= 0 || containerH <= 0) return { x: edge, y: edge };

  const maxX = Math.max(edge, containerW - hudW - edge);
  const maxY = Math.max(edge, containerH - hudH - edge);
  const rawX = Number.isFinite(pos.x) ? pos.x : edge;
  const rawY = Number.isFinite(pos.y) ? pos.y : edge;

  return {
    x: Math.min(maxX, Math.max(edge, rawX)),
    y: Math.min(maxY, Math.max(edge, rawY)),
  };
}

/**
 * Posição inicial: canto superior direito, abaixo do card de métricas da tela
 * remota (para não sobrepor o overlay em `top-2 right-2`) e livre da barra de
 * tarefas remota. Em contêiner pequeno ou ainda não medido, respeita os limites.
 */
export function defaultHudPosition(
  bounds: HudBounds,
  margin: number = SUPPORT_CALL_HUD_MARGIN,
): HudPosition {
  const edge = safeMargin(margin);
  const containerW = finiteSize(bounds.width);
  const containerH = finiteSize(bounds.height);
  if (containerW <= 0 || containerH <= 0) return { x: edge, y: edge };

  const hudW = finiteSize(bounds.hudWidth);
  const hudH = finiteSize(bounds.hudHeight);
  const maxY = Math.max(edge, containerH - hudH - edge);
  const preferredY = Math.max(edge, SUPPORT_CALL_HUD_TOP_OFFSET);
  return {
    x: Math.max(edge, containerW - hudW - edge),
    y: Math.min(maxY, preferredY),
  };
}

/** Preferência guardada (se houver) aplicada ao contêiner ATUAL, sem perdê-la. */
export function resolveHudPosition(
  preferred: HudPosition | null | undefined,
  bounds: HudBounds,
  margin: number = SUPPORT_CALL_HUD_MARGIN,
): HudPosition {
  return preferred ? clampHudPosition(preferred, bounds, margin) : defaultHudPosition(bounds, margin);
}

function isUsablePosition(value: unknown): value is HudPosition {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { x?: unknown; y?: unknown };
  return (
    typeof candidate.x === 'number' &&
    Number.isFinite(candidate.x) &&
    typeof candidate.y === 'number' &&
    Number.isFinite(candidate.y)
  );
}

function getLocalStorage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage;
  } catch {
    // Acesso ao próprio getter pode lançar em iframe restrito/privado.
    return null;
  }
}

/**
 * Lê a preferência local. JSON corrompido, números não finitos ou storage
 * indisponível devolvem null — preferência de UI nunca derruba a chamada.
 */
export function readStoredHudPosition(
  storageKey: string = SUPPORT_CALL_HUD_STORAGE_KEY,
): HudPosition | null {
  try {
    const raw = getLocalStorage()?.getItem(storageKey);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isUsablePosition(parsed) ? { x: parsed.x, y: parsed.y } : null;
  } catch {
    return null;
  }
}

/** Grava a escolha do operador. Silencioso se o storage estiver indisponível. */
export function storeHudPosition(
  pos: HudPosition,
  storageKey: string = SUPPORT_CALL_HUD_STORAGE_KEY,
): void {
  if (!isUsablePosition(pos)) return;
  try {
    getLocalStorage()?.setItem(storageKey, JSON.stringify({ x: pos.x, y: pos.y }));
  } catch {
    /* cota cheia/modo privado: a chamada continua, só não lembra a posição */
  }
}

/**
 * Remove a preferência e volta ao canto padrão. Se removeItem falhar, grava um
 * marcador 'null' (lido como ausência) para a posição antiga não ressuscitar ao
 * recarregar — mesma armadilha já corrigida na barra de anotação.
 */
export function clearStoredHudPosition(
  storageKey: string = SUPPORT_CALL_HUD_STORAGE_KEY,
): void {
  const storage = getLocalStorage();
  if (!storage) return;
  try {
    storage.removeItem(storageKey);
  } catch {
    /* tentamos neutralizar o valor abaixo */
  }
  try {
    if (storage.getItem(storageKey) !== null) storage.setItem(storageKey, 'null');
  } catch {
    /* storage totalmente indisponível: a sessão atual ainda usa o padrão */
  }
}
