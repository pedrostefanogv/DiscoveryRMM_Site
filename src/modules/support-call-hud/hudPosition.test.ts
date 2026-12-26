import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SUPPORT_CALL_HUD_MARGIN,
  SUPPORT_CALL_HUD_STORAGE_KEY,
  SUPPORT_CALL_HUD_TOP_OFFSET,
  clampHudPosition,
  clearStoredHudPosition,
  defaultHudPosition,
  readStoredHudPosition,
  resolveHudPosition,
  storeHudPosition,
} from './hudPosition';

/** Contêiner 1000x600 e HUD 320x260: x ∈ [12, 668], y ∈ [12, 328]. */
const BOUNDS = { width: 1000, height: 600, hudWidth: 320, hudHeight: 260 };

describe('clampHudPosition e defaultHudPosition', () => {
  it('mantém uma posição que já cabe no contêiner', () => {
    expect(clampHudPosition({ x: 300, y: 200 }, BOUNDS)).toEqual({ x: 300, y: 200 });
  });

  it('traz de volta posições que saem pelos cantos', () => {
    expect(clampHudPosition({ x: 5000, y: 5000 }, BOUNDS)).toEqual({ x: 668, y: 328 });
    expect(clampHudPosition({ x: -500, y: -500 }, BOUNDS)).toEqual({ x: 12, y: 12 });
  });

  it('nasce no canto superior direito, abaixo do card de métricas e livre da barra de tarefas remota', () => {
    expect(defaultHudPosition(BOUNDS)).toEqual({ x: 668, y: SUPPORT_CALL_HUD_TOP_OFFSET });
  });

  it('ancora na margem se o HUD for maior que o contêiner', () => {
    const apertado = { width: 120, height: 80, hudWidth: 320, hudHeight: 260 };
    expect(clampHudPosition({ x: 600, y: 500 }, apertado)).toEqual({ x: 12, y: 12 });
    expect(defaultHudPosition(apertado)).toEqual({ x: 12, y: 12 });
  });

  it('nunca produz NaN/Infinity com dimensões ou coordenadas degeneradas', () => {
    expect(clampHudPosition({ x: Number.NaN, y: Number.NaN }, BOUNDS)).toEqual({ x: 12, y: 12 });
    expect(
      clampHudPosition({ x: Number.POSITIVE_INFINITY, y: Number.NEGATIVE_INFINITY }, BOUNDS),
    ).toEqual({ x: 12, y: 12 });
    expect(
      clampHudPosition(
        { x: 100, y: 100 },
        {
          width: Number.NaN,
          height: Number.POSITIVE_INFINITY,
          hudWidth: Number.NaN,
          hudHeight: Number.NEGATIVE_INFINITY,
        },
      ),
    ).toEqual({ x: 12, y: 12 });
    expect(
      defaultHudPosition({ width: 0, height: 0, hudWidth: 320, hudHeight: 260 }),
    ).toEqual({ x: 12, y: 12 });
  });

  it('respeita margem customizada e cai no padrão se ela for inválida', () => {
    expect(clampHudPosition({ x: 0, y: 0 }, BOUNDS, 24)).toEqual({ x: 24, y: 24 });
    expect(defaultHudPosition(BOUNDS, 24)).toEqual({ x: 656, y: SUPPORT_CALL_HUD_TOP_OFFSET });
    expect(clampHudPosition({ x: 0, y: 0 }, BOUNDS, Number.NaN).x).toBe(
      SUPPORT_CALL_HUD_MARGIN,
    );
    expect(clampHudPosition({ x: 0, y: 0 }, BOUNDS, -5).x).toBe(SUPPORT_CALL_HUD_MARGIN);
  });
});

describe('resolveHudPosition — preferência desejada não é destrutiva', () => {
  it('usa o canto padrão quando não há preferência', () => {
    expect(resolveHudPosition(null, BOUNDS)).toEqual({ x: 668, y: SUPPORT_CALL_HUD_TOP_OFFSET });
    expect(resolveHudPosition(undefined, BOUNDS)).toEqual({ x: 668, y: SUPPORT_CALL_HUD_TOP_OFFSET });
  });

  it('encolher e voltar a aumentar não prende o HUD no canto da janela menor', () => {
    const desejada = { x: 700, y: 500 };
    const pequena = { width: 400, height: 300, hudWidth: 320, hudHeight: 260 };
    expect(resolveHudPosition(desejada, pequena)).toEqual({ x: 68, y: 28 });
    // Partimos da preferência ORIGINAL, não do último resultado clampado.
    expect(resolveHudPosition(desejada, BOUNDS)).toEqual({ x: 668, y: 328 });
    // O caminho errado ficaria preso em 68/28:
    expect(resolveHudPosition({ x: 68, y: 28 }, BOUNDS)).not.toEqual({ x: 668, y: 328 });
  });

  it('é idempotente ao reaplicar o mesmo contêiner', () => {
    const uma = resolveHudPosition({ x: 700, y: 500 }, BOUNDS);
    expect(resolveHudPosition(uma, BOUNDS)).toEqual(uma);
  });
});

describe('persistência local da posição', () => {
  let store: Record<string, string>;

  beforeEach(() => {
    store = {};
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (key in store ? store[key] : null),
      setItem: (key: string, value: string) => {
        store[key] = value;
      },
      removeItem: (key: string) => {
        delete store[key];
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('faz round-trip store/read na chave documentada', () => {
    storeHudPosition({ x: 123, y: 45 });
    expect(store[SUPPORT_CALL_HUD_STORAGE_KEY]).toBe(JSON.stringify({ x: 123, y: 45 }));
    expect(readStoredHudPosition()).toEqual({ x: 123, y: 45 });
  });

  it('aceita uma chave alternativa sem tocar na chave padrão', () => {
    storeHudPosition({ x: 10, y: 20 }, 'minha-chave');
    expect(store['minha-chave']).toBe(JSON.stringify({ x: 10, y: 20 }));
    expect(store[SUPPORT_CALL_HUD_STORAGE_KEY]).toBeUndefined();
    expect(readStoredHudPosition('minha-chave')).toEqual({ x: 10, y: 20 });
  });

  it('devolve null para ausência, JSON corrompido e formas inválidas', () => {
    expect(readStoredHudPosition()).toBeNull();
    store[SUPPORT_CALL_HUD_STORAGE_KEY] = '{isso não é json';
    expect(readStoredHudPosition()).toBeNull();
    store[SUPPORT_CALL_HUD_STORAGE_KEY] = JSON.stringify({ x: '40', y: 30 });
    expect(readStoredHudPosition()).toBeNull();
    store[SUPPORT_CALL_HUD_STORAGE_KEY] = JSON.stringify({ x: 40 });
    expect(readStoredHudPosition()).toBeNull();
    store[SUPPORT_CALL_HUD_STORAGE_KEY] = 'null';
    expect(readStoredHudPosition()).toBeNull();
  });

  it('rejeita números não finitos e não os grava', () => {
    store[SUPPORT_CALL_HUD_STORAGE_KEY] = '{"x":1e999,"y":0}';
    expect(readStoredHudPosition()).toBeNull();
    storeHudPosition({ x: Number.NaN, y: 10 });
    expect(store[SUPPORT_CALL_HUD_STORAGE_KEY]).toBe('{"x":1e999,"y":0}');
  });

  it('clear remove a preferência', () => {
    storeHudPosition({ x: 10, y: 20 });
    clearStoredHudPosition();
    expect(readStoredHudPosition()).toBeNull();
    expect(store[SUPPORT_CALL_HUD_STORAGE_KEY]).toBeUndefined();
  });

  it('degrada com segurança quando o storage lança', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('storage bloqueado');
      },
      setItem: () => {
        throw new Error('cota cheia');
      },
      removeItem: () => {
        throw new Error('storage bloqueado');
      },
    });
    expect(() => storeHudPosition({ x: 10, y: 10 })).not.toThrow();
    expect(readStoredHudPosition()).toBeNull();
    expect(() => clearStoredHudPosition()).not.toThrow();
  });

  it('reset sobrevive a removeItem bloqueado e não ressuscita a posição antiga', () => {
    let backing: string | null = JSON.stringify({ x: 100, y: 100 });
    vi.stubGlobal('localStorage', {
      getItem: () => backing,
      setItem: (_key: string, value: string) => {
        backing = value;
      },
      removeItem: () => {
        throw new Error('storage bloqueado');
      },
    });

    expect(readStoredHudPosition()).toEqual({ x: 100, y: 100 });
    expect(() => clearStoredHudPosition()).not.toThrow();
    expect(readStoredHudPosition()).toBeNull();
  });
});
