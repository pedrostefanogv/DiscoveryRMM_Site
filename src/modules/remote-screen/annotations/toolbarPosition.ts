// ─────────────────────────────────────────────────────────────────────────────
// POSIÇÃO DA BARRA DE ANOTAÇÃO — módulo puro (sem React) que concentra o clamp
// e a persistência da posição da AnnotationToolbar.
//
// PORQUÊ: a barra nasce fixa em bottom-center do container do viewer, exatamente
// sobre a região inferior-central da tela remota — que é onde ficam justamente o
// menu Iniciar e a barra de tarefas do Windows. Quando o operador precisa anotar
// ali, a barra atrapalha. Com uma alça de arraste ele reposiciona a barra, e a
// posição escolhida é lembrada entre sessões (localStorage), para não ter que
// arrastar de novo a cada entrada no modo anotação.
//
// Este arquivo é separado do componente para poder ser testado sem jsdom pesado
// e para manter a regra de clamp num único lugar (o componente e o viewer usam a
// MESMA função, evitando dois clamps divergentes).
// ─────────────────────────────────────────────────────────────────────────────

/** Canto superior esquerdo da barra, em px, relativo ao container do viewer. */
export interface ToolbarPosition {
  x: number;
  y: number;
}

/** Chave de persistência (nome estável — não renomear sem migrar o storage). */
export const ANNOTATION_TOOLBAR_POSITION_KEY = 'discovery.remoteScreen.annotationToolbarPosition';

/** Margem padrão: a barra nunca encosta na borda do container. */
export const ANNOTATION_TOOLBAR_MARGIN = 12;

/** Medidas necessárias para o clamp: container (bounds) + tamanho real da barra. */
export interface ToolbarBounds {
  width: number;
  height: number;
  toolbarWidth: number;
  toolbarHeight: number;
}

/**
 * Clamp da posição da barra dentro do container do viewer.
 *
 * Regras (nenhuma delas pode produzir NaN/Infinity):
 * - Container sem dimensão utilizável (<= 0 ou não finito): devolve
 *   { margin, margin } — melhor ancorar na margem do que sumir da tela.
 * - Barra MAIOR que o container: não existe posição que caiba; ancoramos no
 *   canto da margem para a barra continuar alcançável (as demais ferramentas
 *   ficam visíveis e o operador ainda consegue arrastar de volta).
 * - Valores de entrada não finitos são tratados como "sem posição" (margem).
 */
export function clampToolbarPosition(
  pos: ToolbarPosition,
  bounds: ToolbarBounds,
  margin: number = ANNOTATION_TOOLBAR_MARGIN,
): ToolbarPosition {
  // margin só faz sentido finito e positivo; qualquer outro valor cai no default.
  const safeMargin = Number.isFinite(margin) && margin >= 0 ? margin : ANNOTATION_TOOLBAR_MARGIN;

  const containerW = Number.isFinite(bounds.width) ? bounds.width : 0;
  const containerH = Number.isFinite(bounds.height) ? bounds.height : 0;
  const toolbarW = Number.isFinite(bounds.toolbarWidth) ? Math.max(0, bounds.toolbarWidth) : 0;
  const toolbarH = Number.isFinite(bounds.toolbarHeight) ? Math.max(0, bounds.toolbarHeight) : 0;

  // Sem container medido (jsdom, layout ainda não calculado, container oculto):
  // não há como saber onde é "dentro" — ancora tudo na margem.
  if (containerW <= 0 || containerH <= 0) {
    return { x: safeMargin, y: safeMargin };
  }

  // Máximo permitido para o canto superior esquerdo. Quando a barra é maior que
  // o container, max < min; o Math.max(min, ...) garante que o resultado nunca
  // fique abaixo da margem (barra "ancorada" em vez de sair pela esquerda/topo).
  const maxX = Math.max(safeMargin, containerW - toolbarW - safeMargin);
  const maxY = Math.max(safeMargin, containerH - toolbarH - safeMargin);

  const rawX = Number.isFinite(pos.x) ? pos.x : safeMargin;
  const rawY = Number.isFinite(pos.y) ? pos.y : safeMargin;

  return {
    x: Math.min(maxX, Math.max(safeMargin, rawX)),
    y: Math.min(maxY, Math.max(safeMargin, rawY)),
  };
}

/** true se o valor é um {x,y} numérico e finito. */
function isUsablePosition(value: unknown): value is ToolbarPosition {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { x?: unknown; y?: unknown };
  return (
    typeof candidate.x === 'number' &&
    Number.isFinite(candidate.x) &&
    typeof candidate.y === 'number' &&
    Number.isFinite(candidate.y)
  );
}

/**
 * Lê a posição persistida. Devolve null quando: não há valor, o localStorage
 * está indisponível (modo privado/SSR/iframe sem permissão), o JSON está
 * corrompido ou os números não são finitos. Nunca lança — a barra de anotação
 * não pode derrubar a sessão remota por causa de uma preferência de UI.
 */
export function readStoredToolbarPosition(): ToolbarPosition | null {
  try {
    const raw = window.localStorage.getItem(ANNOTATION_TOOLBAR_POSITION_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    // 'null' é o marcador gravado por clearStoredToolbarPosition quando o
    // removeItem falha: significa explicitamente "sem preferência".
    if (!isUsablePosition(parsed)) return null;
    return { x: parsed.x, y: parsed.y };
  } catch {
    return null;
  }
}

/** Grava a posição. Silencioso de propósito: storage indisponível não é erro de app. */
export function storeToolbarPosition(pos: ToolbarPosition): void {
  if (!isUsablePosition(pos)) return;
  try {
    window.localStorage.setItem(
      ANNOTATION_TOOLBAR_POSITION_KEY,
      JSON.stringify({ x: pos.x, y: pos.y }),
    );
  } catch {
    /* storage indisponível (cota cheia / modo privado) — preferência é opcional */
  }
}

/**
 * Remove a preferência: a barra volta ao layout padrão (bottom-center).
 *
 * Se o `removeItem` falhar (storage bloqueado), GRAVAMOS um marcador explícito
 * de "sem preferência" em vez de só engolir o erro. Sem isso a chave antiga
 * sobrevivia: o operador resetava, via o layout padrão na sessão atual e, ao
 * recarregar a página, a posição velha RESSUSCITAVA — o reset parecia não ter
 * funcionado. O marcador é lido por readStoredToolbarPosition como null.
 */
export function clearStoredToolbarPosition(): void {
  try {
    window.localStorage.removeItem(ANNOTATION_TOOLBAR_POSITION_KEY);
  } catch {
    /* storage indisponível para remover — tentamos anular o valor abaixo */
  }

  // Confirma que a chave realmente saiu; se não saiu, sobrescreve com um
  // marcador que a leitura interpreta como ausência de preferência.
  try {
    if (window.localStorage.getItem(ANNOTATION_TOOLBAR_POSITION_KEY) !== null) {
      window.localStorage.setItem(ANNOTATION_TOOLBAR_POSITION_KEY, 'null');
    }
  } catch {
    /* storage totalmente indisponível: nada a fazer, a sessão segue no padrão */
  }
}
