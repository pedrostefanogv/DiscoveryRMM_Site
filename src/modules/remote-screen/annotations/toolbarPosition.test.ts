import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ANNOTATION_TOOLBAR_MARGIN,
  ANNOTATION_TOOLBAR_POSITION_KEY,
  clampToolbarPosition,
  clearStoredToolbarPosition,
  readStoredToolbarPosition,
  storeToolbarPosition,
} from './toolbarPosition';

/** Container 1000x600 com barra 200x48 e margem 12. */
const BOUNDS = { width: 1000, height: 600, toolbarWidth: 200, toolbarHeight: 48 };

describe('clampToolbarPosition', () => {
  it('mantém a posição quando ela já está dentro dos limites', () => {
    expect(clampToolbarPosition({ x: 300, y: 200 }, BOUNDS)).toEqual({ x: 300, y: 200 });
  });

  it('traz a barra de volta quando ela sai pelos cantos', () => {
    // Limites: x em [12, 1000-200-12=788], y em [12, 600-48-12=540].
    expect(clampToolbarPosition({ x: 5000, y: 5000 }, BOUNDS)).toEqual({ x: 788, y: 540 });
    expect(clampToolbarPosition({ x: -500, y: -500 }, BOUNDS)).toEqual({ x: 12, y: 12 });
  });

  it('ancora na margem quando a barra é maior que o container', () => {
    const apertado = { width: 120, height: 40, toolbarWidth: 300, toolbarHeight: 90 };
    expect(clampToolbarPosition({ x: 60, y: 20 }, apertado)).toEqual({ x: 12, y: 12 });
    expect(clampToolbarPosition({ x: -9999, y: 9999 }, apertado)).toEqual({ x: 12, y: 12 });
  });

  it('devolve margin,margin quando o container não tem dimensão utilizável', () => {
    expect(
      clampToolbarPosition({ x: 40, y: 30 }, { width: 0, height: 0, toolbarWidth: 200, toolbarHeight: 48 }),
    ).toEqual({ x: 12, y: 12 });
    expect(
      clampToolbarPosition(
        { x: 40, y: 30 },
        { width: -100, height: -50, toolbarWidth: 200, toolbarHeight: 48 },
      ),
    ).toEqual({ x: 12, y: 12 });
  });

  it('nunca produz NaN/Infinity para entradas degeneradas', () => {
    const nan = clampToolbarPosition({ x: Number.NaN, y: Number.NaN }, BOUNDS);
    expect(nan).toEqual({ x: 12, y: 12 });
    expect(Number.isFinite(nan.x) && Number.isFinite(nan.y)).toBe(true);

    const infinito = clampToolbarPosition(
      { x: Number.POSITIVE_INFINITY, y: Number.NEGATIVE_INFINITY },
      BOUNDS,
    );
    expect(infinito).toEqual({ x: 12, y: 12 });

    // Dimensões do container/barra inválidas também não podem vazar NaN.
    const dimsInvalidas = clampToolbarPosition(
      { x: 100, y: 100 },
      {
        width: Number.NaN,
        height: Number.POSITIVE_INFINITY,
        toolbarWidth: Number.NaN,
        toolbarHeight: Number.NEGATIVE_INFINITY,
      },
    );
    expect(dimsInvalidas).toEqual({ x: 12, y: 12 });
  });

  it('respeita uma margem customizada', () => {
    expect(clampToolbarPosition({ x: 0, y: 0 }, BOUNDS, 24)).toEqual({ x: 24, y: 24 });
    // Margem inválida volta para o padrão do módulo.
    expect(clampToolbarPosition({ x: 0, y: 0 }, BOUNDS, Number.NaN).x).toBe(
      ANNOTATION_TOOLBAR_MARGIN,
    );
    expect(clampToolbarPosition({ x: 0, y: 0 }, BOUNDS, -5).x).toBe(ANNOTATION_TOOLBAR_MARGIN);
  });
});

describe('persistência da posição da barra', () => {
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
      clear: () => {
        store = {};
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('faz round-trip de store/read usando a chave documentada', () => {
    storeToolbarPosition({ x: 123, y: 45 });
    expect(store[ANNOTATION_TOOLBAR_POSITION_KEY]).toBe(JSON.stringify({ x: 123, y: 45 }));
    expect(readStoredToolbarPosition()).toEqual({ x: 123, y: 45 });
  });

  it('devolve null quando não há nada gravado ou o JSON está corrompido', () => {
    expect(readStoredToolbarPosition()).toBeNull();

    store[ANNOTATION_TOOLBAR_POSITION_KEY] = '{isso não é json';
    expect(readStoredToolbarPosition()).toBeNull();

    store[ANNOTATION_TOOLBAR_POSITION_KEY] = JSON.stringify({ x: '40', y: 30 });
    expect(readStoredToolbarPosition()).toBeNull();

    store[ANNOTATION_TOOLBAR_POSITION_KEY] = JSON.stringify({ x: 40 });
    expect(readStoredToolbarPosition()).toBeNull();

    store[ANNOTATION_TOOLBAR_POSITION_KEY] = JSON.stringify({ x: null, y: null });
    expect(readStoredToolbarPosition()).toBeNull();
  });

  it('rejeita valores não finitos gravados por engano', () => {
    // JSON.stringify transforma NaN/Infinity em null — o parse precisa barrar.
    store[ANNOTATION_TOOLBAR_POSITION_KEY] = JSON.stringify({ x: Number.NaN, y: 10 });
    expect(readStoredToolbarPosition()).toBeNull();
    store[ANNOTATION_TOOLBAR_POSITION_KEY] = '{"x":1e999,"y":0}';
    expect(readStoredToolbarPosition()).toBeNull();
  });

  it('clearStoredToolbarPosition remove a preferência', () => {
    storeToolbarPosition({ x: 10, y: 20 });
    clearStoredToolbarPosition();
    expect(readStoredToolbarPosition()).toBeNull();
  });

  it('degrada com segurança quando o localStorage lança', () => {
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

    expect(() => storeToolbarPosition({ x: 10, y: 10 })).not.toThrow();
    expect(readStoredToolbarPosition()).toBeNull();
    expect(() => clearStoredToolbarPosition()).not.toThrow();
  });
});
/**
 * REGRESSÃO (defeito encontrado na revisão): a posição salva vale para o
 * container em que foi escolhida. Numa janela/resolução MENOR o canto salvo cai
 * fora da área visível e a barra fica inacessível — o operador não consegue nem
 * pegar a alça para trazê-la de volta. Estes casos travam o comportamento que o
 * viewer usa para reclampá-la ao container atual.
 */
describe('clampToolbarPosition — posição salva em tela maior reaplicada em tela menor', () => {
  it('traz de volta para dentro uma posição salva no limite de um monitor 1920x1080', () => {
    const salva = { x: 1608, y: 1020 }; // limite de 1920x1080 com barra 300x48
    const atual = { width: 800, height: 400, toolbarWidth: 300, toolbarHeight: 48 };
    // Limites: x em [12, 800-300-12=488], y em [12, 400-48-12=340].
    expect(clampToolbarPosition(salva, atual)).toEqual({ x: 488, y: 340 });
  });

  it('nunca devolve coordenada fora do container atual, em qualquer tamanho', () => {
    const salvas = [
      { x: 1608, y: 1020 },
      { x: 0, y: 0 },
      { x: 5000, y: 5000 },
    ];
    for (const tamanho of [
      { width: 800, height: 400 },
      { width: 320, height: 240 },
      { width: 3840, height: 2160 },
    ]) {
      const bounds = { ...tamanho, toolbarWidth: 300, toolbarHeight: 48 };
      for (const salva of salvas) {
        const pos = clampToolbarPosition(salva, bounds);
        expect(Number.isFinite(pos.x) && Number.isFinite(pos.y)).toBe(true);
        expect(pos.x).toBeGreaterThanOrEqual(ANNOTATION_TOOLBAR_MARGIN);
        expect(pos.y).toBeGreaterThanOrEqual(ANNOTATION_TOOLBAR_MARGIN);
        // Cabe inteira no container (ou fica ancorada na margem, se não couber).
        expect(pos.x).toBeLessThanOrEqual(
          Math.max(ANNOTATION_TOOLBAR_MARGIN, bounds.width - bounds.toolbarWidth - ANNOTATION_TOOLBAR_MARGIN),
        );
        expect(pos.y).toBeLessThanOrEqual(
          Math.max(ANNOTATION_TOOLBAR_MARGIN, bounds.height - bounds.toolbarHeight - ANNOTATION_TOOLBAR_MARGIN),
        );
      }
    }
  });

  it('mantém a barra alcançável mesmo num container menor que ela', () => {
    const salva = { x: 1608, y: 1020 };
    const minusculo = { width: 100, height: 80, toolbarWidth: 300, toolbarHeight: 48 };
    const pos = clampToolbarPosition(salva, minusculo);
    // A barra é MAIS LARGA que o container (300 > 100): não existe x que a caiba,
    // então ela ancora na margem esquerda — a alça continua pegável.
    expect(pos.x).toBe(ANNOTATION_TOOLBAR_MARGIN);
    // Na vertical ainda cabe: 80 - 48 - 12 = 20 (limite inferior).
    expect(pos.y).toBe(20);
    // E a margem nunca é violada (nem vira coordenada negativa).
    expect(pos.x).toBeGreaterThanOrEqual(ANNOTATION_TOOLBAR_MARGIN);
    expect(pos.y).toBeGreaterThanOrEqual(ANNOTATION_TOOLBAR_MARGIN);
  });
});

/**
 * REGRESSÃO (achado na auditoria adversarial): o clamp é NÃO-DESTRUTIVO.
 *
 * A posição DESEJADA pelo operador tem de sobreviver a um redimensionamento. Se
 * o viewer clampar o valor JÁ clampeado, encolher a janela e voltar a aumentar
 * deixa a barra presa no canto da janela pequena — a escolha original é perdida
 * para sempre. Estes casos travam a regra que o viewer implementa partindo da
 * INTENÇÃO (annotationToolbarDesiredRef), não do último valor renderizado.
 */
describe('clampToolbarPosition — clamp não-destrutivo (a intenção sobrevive ao resize)', () => {
  const GRANDE = { width: 1000, height: 600, toolbarWidth: 300, toolbarHeight: 48 };
  const PEQUENO = { width: 400, height: 300, toolbarWidth: 300, toolbarHeight: 48 };

  it('encolher e voltar a janela devolve a posição original, não o canto', () => {
    const desejada = { x: 700, y: 500 };

    // Ao encolher, a barra é trazida para dentro (limites 88 / 240).
    expect(clampToolbarPosition(desejada, PEQUENO)).toEqual({ x: 88, y: 240 });

    // Ao voltar, partimos da INTENÇÃO (não do valor encolhido): a barra retorna
    // ao lugar escolhido (re-clampada ao limite do container grande: 688 / 540).
    expect(clampToolbarPosition(desejada, GRANDE)).toEqual({ x: 688, y: 500 });

    // O caminho ERRADO (clampar o já clampado) deixaria a barra presa no canto:
    const preso = clampToolbarPosition(clampToolbarPosition(desejada, PEQUENO), GRANDE);
    expect(preso).toEqual({ x: 88, y: 240 });
    expect(preso).not.toEqual(clampToolbarPosition(desejada, GRANDE));
  });

  it('é idempotente: clampar duas vezes o mesmo alvo não muda o resultado', () => {
    const desejada = { x: 700, y: 500 };
    const uma = clampToolbarPosition(desejada, PEQUENO);
    expect(clampToolbarPosition(uma, PEQUENO)).toEqual(uma);
  });
});

/**
 * REGRESSÃO (achado na auditoria): reset com o storage bloqueado.
 *
 * Se o removeItem lançar, a chave antiga sobrevivia: o operador resetava, via o
 * layout padrão na sessão e, ao RECARREGAR, a posição velha ressuscitava — o
 * reset parecia não ter funcionado. clearStoredToolbarPosition agora confirma a
 * remoção e, se a chave resistir, grava um marcador que a leitura trata como
 * "sem preferência".
 */
describe('clearStoredToolbarPosition — reset sobrevive a storage bloqueado', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('não deixa a posição antiga ressuscitar quando removeItem falha', () => {
    window.localStorage.setItem(ANNOTATION_TOOLBAR_POSITION_KEY, JSON.stringify({ x: 100, y: 100 }));
    expect(readStoredToolbarPosition()).toEqual({ x: 100, y: 100 });

    vi.spyOn(window.localStorage, 'removeItem').mockImplementation(() => {
      throw new Error('storage bloqueado');
    });
    expect(() => clearStoredToolbarPosition()).not.toThrow();

    // A leitura seguinte (o que o F5 faria) NÃO pode devolver a posição antiga.
    expect(readStoredToolbarPosition()).toBeNull();
  });

  it('continua removendo a chave quando o storage funciona normalmente', () => {
    storeToolbarPosition({ x: 10, y: 20 });
    expect(readStoredToolbarPosition()).toEqual({ x: 10, y: 20 });
    clearStoredToolbarPosition();
    expect(window.localStorage.getItem(ANNOTATION_TOOLBAR_POSITION_KEY)).toBeNull();
    expect(readStoredToolbarPosition()).toBeNull();
  });
});

