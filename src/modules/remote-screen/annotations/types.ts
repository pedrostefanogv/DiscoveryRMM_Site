export type RemoteAnnotationTool =
  | 'arrow'
  | 'ellipse'
  | 'rect'
  | 'freehand'
  | 'laser'
  // Etiqueta numerada: um selo circular com o número (texto em `text`).
  | 'number';

export type AnnotationTool = RemoteAnnotationTool | 'magnifier' | 'eraser';

export interface AnnotationPoint {
  x: number;
  y: number;
}

export interface AnnotationAddCommand {
  op: 'add';
  id: string;
  tool: RemoteAnnotationTool;
  color: string;
  width: number;
  ttlMs: number;
  points: AnnotationPoint[];
  /** Texto do selo (ferramenta 'number'): "1", "2", … */
  text?: string;
}

export interface AnnotationUndoCommand {
  op: 'undo';
  id?: string;
}

export interface AnnotationClearCommand {
  op: 'clear';
}

export interface AnnotationMagnifierCommand {
  op: 'magnifier';
  active: boolean;
  x?: number;
  y?: number;
  zoom?: number;
  radius?: number;
  pinned?: boolean;
}

export interface AnnotationLaserCommand {
  op: 'laser';
  active: boolean;
  x?: number;
  y?: number;
  color?: string;
  width?: number;
}

export type AnnotationCommand =
  | AnnotationAddCommand
  | AnnotationUndoCommand
  | AnnotationClearCommand
  | AnnotationMagnifierCommand
  | AnnotationLaserCommand;

export interface AnnotationSettings {
  tool: AnnotationTool;
  color: string;
  width: number;
  ttlMs: number;
  magnifierZoom: number;
  magnifierSize: number;
}

export const ANNOTATION_MAX_POINTS = 256;
export const ANNOTATION_LASER_TTL_MS = 3000;
export const ANNOTATION_MAGNIFIER_ZOOMS = [2, 3, 4] as const;
export const ANNOTATION_MAGNIFIER_MIN_ZOOM = 1.5;
export const ANNOTATION_MAGNIFIER_MAX_ZOOM = 5;
export const ANNOTATION_MAGNIFIER_SIZES = [
  { value: 160, label: 'Pequena', short: 'P' },
  { value: 220, label: 'Média', short: 'M' },
  { value: 280, label: 'Grande', short: 'G' },
] as const;

export const ANNOTATION_COLORS = [
  { value: '#FF3B30', label: 'Vermelho' },
  { value: '#FFCC00', label: 'Amarelo' },
  { value: '#34C759', label: 'Verde' },
  { value: '#0A84FF', label: 'Azul' },
  { value: '#FFFFFF', label: 'Branco' },
] as const;

export const ANNOTATION_WIDTHS = [
  { value: 3, label: 'Fina', short: 'P' },
  { value: 5, label: 'Média', short: 'M' },
  { value: 8, label: 'Grossa', short: 'G' },
] as const;

export const ANNOTATION_TTLS = [
  { value: 5000, label: '5s' },
  { value: 8000, label: '8s' },
  { value: 15000, label: '15s' },
  { value: 0, label: 'Fixo' },
] as const;

export const DEFAULT_ANNOTATION_SETTINGS: AnnotationSettings = {
  tool: 'arrow',
  color: '#FF3B30',
  width: 5,
  ttlMs: 8000,
  magnifierZoom: 2,
  magnifierSize: 220,
};

export function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}

export function normalizePoint(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
): AnnotationPoint {
  if (rect.width <= 0 || rect.height <= 0) {
    return { x: 0, y: 0 };
  }
  return {
    x: clamp01((clientX - rect.left) / rect.width),
    y: clamp01((clientY - rect.top) / rect.height),
  };
}

export function simplifyFreehandPoints(
  points: AnnotationPoint[],
  minDistNorm = 0.004,
  maxPoints = ANNOTATION_MAX_POINTS,
): AnnotationPoint[] {
  if (points.length <= 2) {
    return points.map((p) => ({ x: clamp01(p.x), y: clamp01(p.y) }));
  }

  const filtered: AnnotationPoint[] = [
    { x: clamp01(points[0].x), y: clamp01(points[0].y) },
  ];
  let last = filtered[0];

  for (let i = 1; i < points.length - 1; i++) {
    const pt = { x: clamp01(points[i].x), y: clamp01(points[i].y) };
    const dist = Math.hypot(pt.x - last.x, pt.y - last.y);
    if (dist >= minDistNorm) {
      filtered.push(pt);
      last = pt;
    }
  }

  const end = {
    x: clamp01(points[points.length - 1].x),
    y: clamp01(points[points.length - 1].y),
  };
  filtered.push(end);

  if (filtered.length <= maxPoints) {
    return filtered;
  }

  const downsampled: AnnotationPoint[] = [];
  const lastIdx = filtered.length - 1;
  for (let i = 0; i < maxPoints - 1; i++) {
    const idx = Math.floor((i * lastIdx) / (maxPoints - 1));
    downsampled.push(filtered[idx]);
  }
  downsampled.push(filtered[lastIdx]);
  return downsampled;
}

export function generateAnnotationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().slice(0, 8);
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function constrainShapePoint(
  tool: RemoteAnnotationTool,
  start: AnnotationPoint,
  current: AnnotationPoint,
  aspectRatio: number,
  shiftKey: boolean,
): AnnotationPoint {
  if (!shiftKey || tool === 'freehand' || tool === 'laser' || !Number.isFinite(aspectRatio) || aspectRatio <= 0) {
    return current;
  }

  const dxVis = (current.x - start.x) * aspectRatio;
  const dyVis = current.y - start.y;

  if (tool === 'rect' || tool === 'ellipse') {
    const side = Math.max(Math.abs(dxVis), Math.abs(dyVis));
    const signX = dxVis < 0 ? -1 : 1;
    const signY = dyVis < 0 ? -1 : 1;
    return {
      x: clamp01(start.x + (signX * side) / aspectRatio),
      y: clamp01(start.y + signY * side),
    };
  }

  // arrow: snap a ângulos múltiplos de 45°
  const dist = Math.hypot(dxVis, dyVis);
  if (dist < 1e-6) return current;
  const angle = Math.atan2(dyVis, dxVis);
  const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
  return {
    x: clamp01(start.x + (Math.cos(snapped) * dist) / aspectRatio),
    y: clamp01(start.y + Math.sin(snapped) * dist),
  };
}

export function buildAddAnnotationCommand(
  settings: Omit<AnnotationSettings, 'tool'> & { tool: RemoteAnnotationTool },
  points: AnnotationPoint[],
  id = generateAnnotationId(),
  text?: string,
): AnnotationAddCommand {
  const preparedPoints =
    settings.tool === 'freehand' || settings.tool === 'laser'
      ? simplifyFreehandPoints(points)
      : [
          { x: clamp01(points[0]?.x ?? 0), y: clamp01(points[0]?.y ?? 0) },
          {
            x: clamp01(points[points.length - 1]?.x ?? 0),
            y: clamp01(points[points.length - 1]?.y ?? 0),
          },
        ];

  return {
    op: 'add',
    id,
    tool: settings.tool,
    color: settings.color,
    width: settings.width,
    ttlMs: settings.tool === 'laser' ? ANNOTATION_LASER_TTL_MS : settings.ttlMs,
    points: preparedPoints,
    ...(text !== undefined ? { text } : {}),
  };
}

export function buildUndoAnnotationCommand(id?: string): AnnotationUndoCommand {
  return id ? { op: 'undo', id } : { op: 'undo' };
}

export function buildClearAnnotationsCommand(): AnnotationClearCommand {
  return { op: 'clear' };
}

export function buildMagnifierCommand(
  active: boolean,
  opts?: {
    x: number;
    y: number;
    zoom: number;
    radius: number;
    pinned: boolean;
  },
): AnnotationMagnifierCommand {
  if (!active || !opts) {
    return { op: 'magnifier', active: false };
  }
  const zoom = Number.isFinite(opts.zoom)
    ? Math.max(ANNOTATION_MAGNIFIER_MIN_ZOOM, Math.min(ANNOTATION_MAGNIFIER_MAX_ZOOM, opts.zoom))
    : DEFAULT_ANNOTATION_SETTINGS.magnifierZoom;
  const radius = Number.isFinite(opts.radius)
    ? Math.max(0.05, Math.min(0.45, opts.radius))
    : 0.15;
  return {
    op: 'magnifier',
    active: true,
    x: clamp01(opts.x),
    y: clamp01(opts.y),
    zoom,
    radius,
    pinned: Boolean(opts.pinned),
  };
}

export function buildLaserCommand(
  active: boolean,
  opts?: {
    x: number;
    y: number;
    color: string;
    width: number;
  },
): AnnotationLaserCommand {
  if (!active || !opts) {
    return { op: 'laser', active: false };
  }
  return {
    op: 'laser',
    active: true,
    x: clamp01(opts.x),
    y: clamp01(opts.y),
    color: opts.color,
    width: opts.width,
  };
}

/**
 * Desenha o preview instantâneo (0ms) no canvas local do viewer enquanto o
 * operador está arrastando o ponteiro. Após soltar, o preview é limpo e o
 * traço oficial vem renderizado no frame do desktop remoto.
 */
export function drawPreviewShape(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  tool: RemoteAnnotationTool,
  color: string,
  strokeWidth: number,
  points: AnnotationPoint[],
  opacity = 1,
  text?: string,
): void {
  if (width <= 0 || height <= 0) return;
  if (tool === 'number') {
    // Selo numerado: círculo preenchido + número branco (igual ao overlay do
    // agente, para o preview local e o modo apresentação).
    if (points.length < 1) return;
    const cx = points[0].x * width;
    const cy = points[0].y * height;
    const r = Math.max(12, strokeWidth * 4.5);
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `bold ${Math.round(r * 1.2)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text ?? '', cx, cy + r * 0.05);
    ctx.restore();
    return;
  }
  if (points.length < 2) return;

  const p0 = { x: points[0].x * width, y: points[0].y * height };
  const pLast = {
    x: points[points.length - 1].x * width,
    y: points[points.length - 1].y * height,
  };

  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const drawPass = (passColor: string, passWidth: number, passAlpha?: number) => {
    ctx.save();
    if (passAlpha !== undefined) {
      ctx.globalAlpha = opacity * passAlpha;
    }
    ctx.strokeStyle = passColor;
    ctx.fillStyle = passColor;
    ctx.lineWidth = passWidth;

    switch (tool) {
      case 'rect': {
        const x = Math.min(p0.x, pLast.x);
        const y = Math.min(p0.y, pLast.y);
        const w = Math.abs(pLast.x - p0.x);
        const h = Math.abs(pLast.y - p0.y);
        ctx.strokeRect(x, y, w, h);
        break;
      }
      case 'ellipse': {
        const cx = (p0.x + pLast.x) / 2;
        const cy = (p0.y + pLast.y) / 2;
        const rx = Math.max(1, Math.abs(pLast.x - p0.x) / 2);
        const ry = Math.max(1, Math.abs(pLast.y - p0.y) / 2);
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
        break;
      }
      case 'arrow': {
        const dx = pLast.x - p0.x;
        const dy = pLast.y - p0.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 2) break;
        const ux = dx / dist;
        const uy = dy / dist;
        const px = -uy;
        const py = ux;

        // Geometria da ponta — antes gerava uma cabeça "achatada" e um halo
        // desproporcional:
        //
        //  1) headHalfW tinha piso FIXO de 9px, que dominava em traço fino
        //     (w=3 -> base 18px para um comprimento de 16px): a cabeça ficava
        //     mais larga do que longa;
        //  2) o triângulo era PREENCHIDO **e contornado** pelo mesmo passWidth;
        //     como a passada do halo é strokeWidth+3, o contorno engordava a
        //     cabeça em ~33-38% e, com lineJoin 'round', arredondava as pontas
        //     — era essa a "sombra estranha" e maior que o traço.
        //
        // Agora a cabeça tem proporção fixa comprimento:largura = 1.6:1 e é
        // desenhada só com fill (sem contorno).
        //
        // A geometria usa passWidth (e NÃO strokeWidth): cada passada precisa da
        // SUA própria cabeça para o halo ficar POR FORA da cor. Com o strokeWidth
        // externo, halo e cor calculariam o MESMO triângulo e o halo ficaria
        // escondido sob a cor — numa tela remota clara (Explorer branco) uma seta
        // branca/amarela ficaria sem contraste nenhum na ponta.
        const grow = Math.max(0, passWidth - strokeWidth) / 2;
        const headLen = Math.min(dist * 0.45, Math.max(12, strokeWidth * 5)) + grow;
        // Largura TOTAL = headLen / 1.6 (proporção 1.6:1), logo a metade é /2.
        // (Dividir a METADE por 1.6 — como estava — deixava a cabeça mais larga
        // que longa, reproduzindo o defeito original.)
        const headHalfW = headLen / 1.6 / 2;
        const baseX = pLast.x - ux * headLen;
        const baseY = pLast.y - uy * headLen;

        // O traço para na base da cabeça (não invade o triângulo, que é opaco).
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(baseX, baseY);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(pLast.x, pLast.y);
        ctx.lineTo(baseX + px * headHalfW, baseY + py * headHalfW);
        ctx.lineTo(baseX - px * headHalfW, baseY - py * headHalfW);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'freehand':
      case 'laser': {
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < points.length; i++) {
          ctx.lineTo(points[i].x * width, points[i].y * height);
        }
        ctx.stroke();
        break;
      }
    }
    ctx.restore();
  };

  if (tool === 'laser') {
    drawPass(color, strokeWidth + 10, 0.28);
    drawPass('rgba(0, 0, 0, 0.45)', strokeWidth + 3);
    drawPass(color, strokeWidth);
    drawPass('rgba(255, 255, 255, 0.85)', Math.max(1.5, strokeWidth * 0.4));
  } else {
    // Halo escuro sutil para contraste + traço colorido principal
    drawPass('rgba(0, 0, 0, 0.45)', strokeWidth + 3);
    drawPass(color, strokeWidth);
  }
  ctx.restore();
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - ax, py - ay);
  let t = ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Hit-test de uma forma para a borracha (clique na forma para removê-la).
 * Trabalha em coordenadas normalizadas com o X multiplicado pelo aspecto
 * (largura/altura), para a distância ser "fração da altura" nos dois eixos.
 * tolerance é a folga em fração da altura (0.02 = 2%).
 */
export function hitTestAnnotation(
  shape: Pick<AnnotationAddCommand, "tool" | "points">,
  pt: AnnotationPoint,
  aspectRatio: number,
  tolerance = 0.02,
): boolean {
  const pts = shape.points;
  if (!pts || pts.length === 0) return false;
  const aspect = aspectRatio > 0 && Number.isFinite(aspectRatio) ? aspectRatio : 1;
  const X = (p: AnnotationPoint) => p.x * aspect;
  const px = pt.x * aspect;
  const py = pt.y;
  const t = Math.max(0.005, tolerance);

  switch (shape.tool) {
    case "number":
      return Math.hypot(X(pts[0]) - px, pts[0].y - py) <= Math.max(t, 0.025);
    case "arrow": {
      if (pts.length < 2) return false;
      const a = pts[0];
      const b = pts[pts.length - 1];
      return distToSegment(px, py, X(a), a.y, X(b), b.y) <= t;
    }
    case "freehand": {
      for (let i = 1; i < pts.length; i++) {
        if (distToSegment(px, py, X(pts[i - 1]), pts[i - 1].y, X(pts[i]), pts[i].y) <= t) return true;
      }
      return false;
    }
    case "rect": {
      if (pts.length < 2) return false;
      const a = pts[0];
      const b = pts[pts.length - 1];
      const x0 = Math.min(X(a), X(b)) - t;
      const x1 = Math.max(X(a), X(b)) + t;
      const y0 = Math.min(a.y, b.y) - t;
      const y1 = Math.max(a.y, b.y) + t;
      return px >= x0 && px <= x1 && py >= y0 && py <= y1;
    }
    case "ellipse": {
      if (pts.length < 2) return false;
      const a = pts[0];
      const b = pts[pts.length - 1];
      const cx = (X(a) + X(b)) / 2;
      const cy = (a.y + b.y) / 2;
      const rx = Math.abs(X(b) - X(a)) / 2 + t;
      const ry = Math.abs(b.y - a.y) / 2 + t;
      if (rx <= 0 || ry <= 0) return false;
      const dx = (px - cx) / rx;
      const dy = (py - cy) / ry;
      return dx * dx + dy * dy <= 1;
    }
    default:
      return false;
  }
}
